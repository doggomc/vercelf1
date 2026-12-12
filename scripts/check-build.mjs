import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'));
const root = manifest['index.html'];
/* The cockpit is its own document now. Its bundle is not part of the startup
   budget — a visitor reading the schedule must not pay for a video player. */
const cockpit = manifest['cockpit.html'];
assert(cockpit, 'cockpit.html must be a build entry');

// These pages use the same hashed navigation/guard/counter bundle; avoid
// accidentally reintroducing separate cold-load requests for the bootstraps.
const sharedShell = Object.entries(manifest).find(([, entry]) => /^bundles\/shared-shell-.*\.js$/.test(entry.file))?.[0];
assert(sharedShell, 'shared shell chunk missing');
for (const page of ['index.html', 'cockpit.html', 'schedule.html', 'drivers.html']) {
  assert((manifest[page]?.imports || []).includes(sharedShell), `${page} must use the shared shell chunk`);
}
assert(!Object.values(manifest).some(entry => /^bundles\/(?:viewer-counter|interaction-guard)-.*\.js$/.test(entry.file)), 'counter and interaction guard should not be separate chunks');

const startup = new Set();
function collect(key) {
  const entry = manifest[key];
  assert(entry, `Missing manifest entry: ${key}`);
  if (entry.file.endsWith('.js')) startup.add(entry.file);
  for (const dependency of entry.imports || []) collect(dependency);
}
collect('index.html');
const bytes = file => readFileSync(`dist/${file}`);
const gzip = file => gzipSync(bytes(file)).length;
/* Every stylesheet a page loads: its own and those of the chunks it imports. A stylesheet shared
   between entries is listed on the chunk that imports it, not on the entry itself, so reading the
   entry alone reports nothing for a page whose styles moved into a shared chunk. */
function collectCss(key, into = new Set()) {
  const entry = manifest[key];
  assert(entry, `Missing manifest entry: ${key}`);
  for (const file of entry.css || []) into.add(file);
  for (const dependency of entry.imports || []) collectCss(dependency, into);
  return into;
}
const initialJs = [...startup].reduce((sum, file) => sum + gzip(file), 0);
/* Measured, not guessed: print it so a feature that eats the budget is obvious in the log. */
const BUDGET = 26 * 1024 + 128;
console.log(`startup gzip: ${initialJs} B of ${BUDGET}`);
/* Was 24 KiB with 4 B to spare, which meant every round paid for a feature with cockpit copy.
   Raised to 25 KiB once by decision (round 11) so editing a chip name does not cost a visitor a
   sentence of help text. Round 29 adds 64 B for the multi-viewer's entry point — one listener, one
   lazy import, one ?mv=1 check; the grid itself (9 tiles, layouts, picker) is a lazy chunk. Still a
   hard gate: raise it consciously, not casually. Round 33b adds 128 B for theater mode — one toggle,
   one Escape handler, one aria-pressed write; the mode itself is CSS. */
assert(initialJs < BUDGET, `Startup JS exceeds ${BUDGET} B gzip budget: ${initialJs}`);
/* Every page except the cockpit is a thin shell. If a page bundle climbs past this,
   markup has been pasted into a page that should be composing from data. */
/* One-time notice bootstrap adds a small shared guard; its UI stays lazy. */
// Account for the small, lazy session-context hook on the existing counter.
// Shared navigation maps detail pages to their parent tabs.
const SHELL_BUDGET = 6 * 1024 + 896;
const pageGzip = (page) => {
  const entry = manifest[page];
  assert(entry, `missing entry ${page}`);
  const pageJs = [entry.file, ...(entry.imports || []).map(key => manifest[key]?.file).filter(Boolean)]
    .filter(file => file.endsWith('.js'));
  return pageJs.reduce((sum, file) => sum + gzip(file), 0);
};
/* Standings, Schedule and Live timing are measured separately below; the rest of these pages are shells. */
for (const page of ['drivers.html', 'teams.html']) {
  const size = pageGzip(page);
  assert(size < SHELL_BUDGET, `${page} ships ${size} B gzip — over the ${SHELL_BUDGET} B shell budget`);
}
/* Live timing speaks F1's SignalR Core WebSocket protocol and OpenF1's REST feed
   for off-session / blocked-network fallback, plus tower, race control & radio UI. */
// Session tabs, resilient session loading and changed-value motion add small lazy hooks.
// Race control sorts every message into one of 22 kinds (flag, safety car, stewards, track
// limits…) so each can be coloured and labelled; that table took the page from 17,585 B.
const LIVE_TIMING_BUDGET = 18 * 1024 + 512;
const liveTimingSize = pageGzip('live-timing.html');
console.log(`live-timing gzip: ${liveTimingSize} B of ${LIVE_TIMING_BUDGET}`);
assert(liveTimingSize < LIVE_TIMING_BUDGET, `live-timing.html ships ${liveTimingSize} B gzip — over the ${LIVE_TIMING_BUDGET} B budget`);
/* Schedule embeds the 23-round five-session calendar (~2.5 KiB gzip with weekend
   helpers), fetches live race winners, ticks a live countdown, and opens per-round
   session drawers + calendar feed links (~7 KiB page work + ~2.5 KiB calendar). */
// Round cards now link to dedicated GP pages while retaining the quick timetable.
// The featured current/next round reuses the calendar card and synchronizes its timetable.
// Viewport-aware circuit loading keeps offscreen image requests down.
// Raised by 192 B for the season's pre-season testing days, which every page that shows the next
// session now carries: the 2027 dry run (24 rounds and four test days) measures 11,642 B.
const SCHEDULE_BUDGET = 11 * 1024 + 512;
const scheduleSize = pageGzip('schedule.html');
console.log(`schedule gzip: ${scheduleSize} B of ${SCHEDULE_BUDGET}`);
assert(scheduleSize < SCHEDULE_BUDGET, `schedule.html ships ${scheduleSize} B gzip — over the ${SCHEDULE_BUDGET} B budget`);
assert(existsSync('dist/calendar/f1.ics'), 'dist/calendar/f1.ics missing');
assert(manifest['src/features/session-island.ts']?.file?.startsWith('bundles/'), 'versioned session island script missing');
for (const page of ['index.html', 'cockpit.html', 'schedule.html', 'standings.html', 'drivers.html', 'driver.html', 'teams.html', 'team.html', 'other.html', 'other-streams.html', 'replays.html', 'live-timing.html', 'learn-more.html', 'learn-more/ads-popups.html', 'learn-more/data-sources.html', 'learn-more/credits.html', 'learn-more/help-tickets.html', 'help.html', '404.html']) {
  const html = readFileSync(`dist/${page}`, 'utf8');
  assert(html.includes('<div class=\"session-island-slot\"></div>'), `${page} must reserve island space in initial HTML`);
}

for (const page of ['index.html', 'cockpit.html', 'help.html', '404.html']) {
  const html = readFileSync(`dist/${page}`, 'utf8');
  const styles = [...html.matchAll(/href="\/([^"]+\.css)"/g)].map(match => match[1]);
  assert(styles.some(file => readFileSync(`dist/${file}`, 'utf8').includes('.session-island-slot')), `${page} must include session island styles`);
}
assert(existsSync('dist/grand-prix.html'), 'Grand Prix template missing');
assert(readFileSync('dist/grand-prix.html', 'utf8').includes('<div class="session-island-slot"></div>'), 'Grand Prix pages must reserve island space');
const ACTIVE_SEASON = Number(/SCHEDULE_SEASON(?:\s*:\s*number)?\s*=\s*(\d{4})/.exec(readFileSync('src/data/schedule.ts', 'utf8'))?.[1] ?? 2026);
/* Rounds start at 1; the pre-season testing in the same file is round 0 and has no page. */
const ROUNDS = (readFileSync(`src/data/schedule-${ACTIVE_SEASON}.ts`, 'utf8').match(/\{round:[1-9]\d*,/g) ?? []).length;
const SEASON_ROUNDS = Number(/SEASON_ROUNDS(?:\s*:\s*number)?\s*=\s*(\d+)/.exec(readFileSync('src/config.ts', 'utf8'))?.[1]);
assert.equal(SEASON_ROUNDS, ROUNDS, `SEASON_ROUNDS in src/config.ts (${SEASON_ROUNDS}) is not the ${ACTIVE_SEASON} calendar's ${ROUNDS} rounds`);
const { readdirSync } = await import('node:fs');
/* Every season the switcher offers has its pages, and every one of them opens: each carries its
   own canonical, none is noindex, and none is redirected away at the edge. The build fails
   rather than publish a card that links to a weekend that cannot be opened. */
const FIRST_SEASON = Number(/FIRST_SEASON\s*=\s*(\d{4})/.exec(readFileSync('src/data/seasons.ts', 'utf8'))?.[1]);
const gpSeasons = readdirSync('dist/grand-prix').map(Number).sort((a, b) => a - b);
/* Every season from the first the site holds, through the one on show, to the one still to come.
   The season ahead has pages because its calendar exists; a season with no calendar file has
   none, so the run stays unbroken only where the site has something to say. */
const LAST_SEASON = ACTIVE_SEASON + 1;
const upcomingHasCalendar = existsSync(`src/data/schedule-${LAST_SEASON}.ts`);
const lastSeason = upcomingHasCalendar ? LAST_SEASON : ACTIVE_SEASON;
assert.deepEqual(gpSeasons, Array.from({ length: lastSeason - FIRST_SEASON + 1 }, (_, index) => FIRST_SEASON + index),
  `dist/grand-prix must hold every season from ${FIRST_SEASON} to ${lastSeason}, and no other`);
const sitemap = readFileSync('dist/sitemap.xml', 'utf8');
const redirects = JSON.parse(readFileSync('vercel.json', 'utf8')).redirects ?? [];
let gpPages = 0;
for (const season of gpSeasons) {
  const slugs = readdirSync(`dist/grand-prix/${season}`);
  if (season === ACTIVE_SEASON) assert.equal(slugs.length, ROUNDS, `all ${ROUNDS} Grand Prix pages must be generated`);
  if (season === LAST_SEASON) assert.equal(slugs.length, (readFileSync(`src/data/schedule-${season}.ts`, 'utf8').match(/\{round:[1-9]\d*,/g) ?? []).length, `all of ${season}'s rounds must have a page`);
  assert.equal(sitemap.split(`/grand-prix/${season}/`).length - 1, slugs.length, `the sitemap lists a different number of ${season} Grand Prix pages than the build wrote`);
  for (const slug of slugs) {
    const html = readFileSync(`dist/grand-prix/${season}/${slug}/index.html`, 'utf8');
    assert(html.includes(`/grand-prix/${season}/${slug}/`), `missing Grand Prix canonical: ${season}/${slug}`);
    assert(!html.includes('name="robots" content="noindex'), `Grand Prix page ${season}/${slug} is noindex`);
  }
  gpPages += slugs.length;
}
assert(!redirects.some(rule => String(rule.source).startsWith('/grand-prix/')), 'vercel.json must not redirect any grand-prix page away');
// Every season has its own written pages, so no host rule may send a grand-prix address to the template either.
const hostRules = existsSync('dist/_redirects') ? readFileSync('dist/_redirects', 'utf8').split('\n') : [];
assert(!hostRules.some(line => line.trim().startsWith('/grand-prix/')), '_redirects must not rewrite any grand-prix page to the template');
console.log(`grand prix pages: ${gpPages} in ${gpSeasons.length} seasons, ${FIRST_SEASON}-${lastSeason}`);
const circuitDir = ACTIVE_SEASON === 2026 ? 'dist/assets/circuits' : `dist/assets/circuits/${ACTIVE_SEASON}`;
assert(existsSync(`${circuitDir}/1.webp`) && existsSync(`${circuitDir}/${ROUNDS}.webp`), `circuit thumbnails missing in ${circuitDir}/`);
/* The static pages name the season in their titles, headings and counts; scripts/season-html.ts
   rewrites those from the calendar. Prove the built pages show the active season and no other. */
const SPRINTS = (readFileSync(`src/data/schedule-${ACTIVE_SEASON}.ts`, 'utf8').match(/sprint:true/g) ?? []).length;
const page = name => readFileSync(`dist/${name}`, 'utf8');
assert(page('schedule.html').includes(`<title>F1 Schedule ${ACTIVE_SEASON} — FreeF1</title>`), 'schedule.html must title the active season');
assert(page('schedule.html').includes(`${ROUNDS} rounds · ${SPRINTS} sprint weekends`), 'schedule.html must count the active season\'s rounds and sprint weekends');
assert(page('index.html').includes(`All ${ROUNDS} rounds`), 'index.html must count the active season\'s rounds');
for (const name of ['drivers.html', 'teams.html', 'standings.html']) {
  const label = name.replace('.html', '');
  assert(page(name).includes(`<title>${ACTIVE_SEASON} ${label[0].toUpperCase()}${label.slice(1)} — FreeF1</title>`), `${name} must title the active season`);
  assert(page(name).includes(`F1 ${label} ${ACTIVE_SEASON}`), `${name} must head the active season`);
}
assert(page('cockpit.html').includes(`the ${ACTIVE_SEASON} grid and championship standings`), 'cockpit.html must describe the active season');
/* Outside the footer's year fallback, a season page names no other year. (Styles and scripts are
   left out: the inlined font faces list Unicode ranges such as U+2000-206F.) */
for (const name of ['schedule.html', 'drivers.html', 'teams.html', 'standings.html']) {
  const text = page(name)
    .replaceAll(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '')
    .replaceAll(/<span id="year">\d{4}<\/span>/g, '');
  const years = [...new Set(text.match(/\b20\d{2}\b/g) ?? [])];
  assert(years.length === 1 && Number(years[0]) === ACTIVE_SEASON, `${name} names a year other than the active season: ${years.join(', ')}`);
}
/* Standings stopped being a thin shell when it took on the leaders, the pills and
   two live tables: it fetches both championships, caches each, paints the two
   leader cards, and has an error state. That is a page of work, so it gets its
   own allowance rather than forcing the shell budget up for everyone else. */
/* Raised by 64 B, once: the preload helper in the shared shell now resolves a lazy chunk's
   stylesheet against the module's own URL rather than the page, so an offloaded asset origin is
   not asked for it through the document's host. Every page that imports the shell pays it. */
/* Raised to 9 KiB: the page names its canonical host with the www prefix, four bytes longer in each of two tags. */
const STANDINGS_BUDGET = 9 * 1024;
const standingsSize = pageGzip('standings.html');
console.log(`standings gzip: ${standingsSize} B of ${STANDINGS_BUDGET}`);
assert(standingsSize < STANDINGS_BUDGET, `standings.html ships ${standingsSize} B gzip — over the ${STANDINGS_BUDGET} B budget`);
/* A driver profile is a page of work, not a thin shell: the season's results, the
   sprint rounds, the teammate comparison and the career line are all fetched and
   formatted here. It gets its own budget so the cockpit's budget does not have to
   absorb it either. */
const PROFILE_BUDGET = 14 * 1024 + 768;
const profileSize = pageGzip('driver.html');
console.log(`driver profile gzip: ${profileSize} B of ${PROFILE_BUDGET}`);
assert(profileSize < PROFILE_BUDGET, `driver.html ships ${profileSize} B gzip — over the ${PROFILE_BUDGET} B profile budget`);
const teamProfileSize = pageGzip('team.html');
console.log(`team profile gzip: ${teamProfileSize} B of ${PROFILE_BUDGET}`);
assert(teamProfileSize < PROFILE_BUDGET, `team.html ships ${teamProfileSize} B gzip — over the ${PROFILE_BUDGET} B profile budget`);
/* The replay archive is a chunk of its own, fetched only by the replay pages: every session of
   every series that has a player the cockpit can embed. It is data, so it is measured on its own
   rather than against a page's budget. It grows with the archive; when it passes this, the cut
   the site ships (scripts/fetch-replays.mjs, writeBrowserIndex) has to get tighter. */
const ARCHIVE_BUDGET = 40 * 1024;
const archive = manifest['src/data/replays-browser.json'];
assert(archive?.isDynamicEntry, 'the replay archive must stay a chunk of its own');
assert(!startup.has(archive.file), 'the replay archive leaked into the startup bundle');
const archiveSize = gzip(archive.file);
console.log(`replay archive gzip: ${archiveSize} B of ${ARCHIVE_BUDGET}`);
assert(archiveSize < ARCHIVE_BUDGET, `the replay archive ships ${archiveSize} B gzip — over the ${ARCHIVE_BUDGET} B budget`);

/* championship was retired with the grid: /standings and /drivers are whole pages
   with their own small bundles now, not a lazily-opened panel. */
const optional = ['results', 'race-times', 'radio', 'diagnostics', 'multiviewer'];
for (const feature of optional) {
  const entry = manifest[`src/features/${feature}.ts`];
  assert(entry?.isDynamicEntry, `${feature} must stay lazy`);
  assert(!startup.has(entry.file), `${feature} leaked into the startup bundle`);
}
const PAGES = ['index.html', 'cockpit.html', 'schedule.html', 'standings.html', 'drivers.html', 'teams.html', 'other.html', 'other-streams.html', 'private-cockpit.html', 'replays.html', 'replay-cockpit.html', 'live-timing.html', 'learn-more.html', 'learn-more/ads-popups.html', 'learn-more/data-sources.html', 'learn-more/credits.html', 'learn-more/help-tickets.html', 'help.html', 'credits.html', 'maintenance.html', '404.html', 'beertjie.html'];

/* The origin the profiles are written with: the same rule scripts/driver-pages.ts follows. */
const SITE_ORIGIN = (
  process.env.SITE_URL
  || 'https://www.freef1.online'
).replace(/\/+$/, '');
/* Driver profiles are real pages under dist/drivers/<slug>/. The build knows the
   grid from benchmarks/driver-grid.json, so every one of them must exist, carry
   its own title and canonical, and load only built assets. */
const grid = JSON.parse(readFileSync('benchmarks/driver-grid.json', 'utf8')).drivers;
const slugify = (value) => value.toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
assert(grid.length > 0, 'the cached driver grid must not be empty');
for (const driver of grid) {
  const file = `dist/drivers/${slugify(`${driver.givenName} ${driver.familyName}`)}/index.html`;
  assert(existsSync(file), `missing driver profile: ${file}`);
  const html = readFileSync(file, 'utf8');
  assert(html.includes(`${driver.familyName}`), `${file} does not name its driver`);
  assert(new RegExp(`<title>[^<]*— ${ACTIVE_SEASON} stats and results \\| FreeF1</title>`).test(html), `${file} has no driver-specific title`);
  assert(html.includes('/drivers/') && html.includes('rel="canonical"'), `${file} has no canonical URL`);
  assert(!html.includes('/src/'), `Unbuilt source reference in ${file}`);
  /* Profiles are public pages; only the not-found state marks itself noindex at
     runtime. A noindex baked into every profile would hide the whole section. */
  assert(!/<meta name="robots" content="noindex">/.test(html), `${file} is noindex; driver profiles must be indexable`);
  assert(html.includes(`href="${SITE_ORIGIN}/drivers/${slugify(`${driver.givenName} ${driver.familyName}`)}/"`), `${file} has the wrong canonical`);
}

/* Every driver of every season but the one on show has a page of his own under
   dist/drivers/<slug>/<season>/, written from the same list the site links from: every finished
   season, and the entry list of the season after the one on show. Each must carry its own title
   and canonical, and no page of another season may claim the address of the season on show. */
const pastDrivers = JSON.parse(readFileSync('src/data/past-driver-seasons.json', 'utf8')).drivers;
assert(pastDrivers.length > 0 && pastDrivers.every((driver) => /^[a-z0-9-]+$/.test(driver.slug) && driver.seasons.length > 0), 'the past driver index is empty or malformed');
const pastSeasons = [...new Set(pastDrivers.flatMap((driver) => driver.seasons))].sort((a, b) => a - b);
assert.equal(pastSeasons[0], FIRST_SEASON, `the past driver index starts at ${pastSeasons[0]}, not ${FIRST_SEASON}`);
assert.deepEqual(pastSeasons.filter((season) => season < ACTIVE_SEASON),
  Array.from({ length: ACTIVE_SEASON - FIRST_SEASON }, (_, index) => FIRST_SEASON + index),
  `the driver index must hold every season from ${FIRST_SEASON} to ${ACTIVE_SEASON - 1}: the season the site has just left needs its driver pages — run python3 scripts/past-driver-seasons.py`);
assert(pastSeasons.every((season) => season < ACTIVE_SEASON || season === ACTIVE_SEASON + 1),
  `the driver index holds a season the site does not offer: ${pastSeasons.join(', ')}`);
let pastPages = 0;
for (const driver of pastDrivers) {
  for (const season of driver.seasons) {
    const file = `dist/drivers/${driver.slug}/${season}/index.html`;
    assert(existsSync(file), `missing past driver page: ${file}`);
    const html = readFileSync(file, 'utf8');
    assert(html.includes(`<title>${driver.name} — ${season} stats and results | FreeF1</title>`), `${file} has no season-specific title`);
    assert(html.includes(`href="${SITE_ORIGIN}/drivers/${driver.slug}/${season}/"`), `${file} has the wrong canonical`);
    assert(html.includes(`<span id="dpResultsTitle">${season} results</span>`), `${file} does not name its season`);
    assert(!html.includes(`<span id="dpResultsTitle">${ACTIVE_SEASON} results</span>`), `${file} still says ${ACTIVE_SEASON}`);
    assert(html.includes(`<p class="dp-stat-note">${season} season</p>`), `${file} does not name its season under the championship`);
    assert(!html.includes(`<p class="dp-stat-note">${ACTIVE_SEASON} season</p>`), `${file} still says ${ACTIVE_SEASON} under the championship`);
    assert(!html.includes('/src/'), `Unbuilt source reference in ${file}`);
    assert(!/<meta name="robots" content="noindex">/.test(html), `${file} is noindex; past driver pages must be indexable`);
    pastPages += 1;
  }
}
console.log(`driver pages of other seasons: ${pastPages} for ${pastSeasons.join(', ')}`);
for (const driver of pastDrivers) {
  for (const season of driver.seasons) {
    assert(sitemap.includes(`<loc>${SITE_ORIGIN}/drivers/${driver.slug}/${season}/</loc>`), `sitemap has no entry for /drivers/${driver.slug}/${season}/`);
  }
}
const TEAM_SLUGS = ['mercedes', 'ferrari', 'red-bull-racing', 'mclaren', 'racing-bulls', 'alpine', 'haas', 'audi', 'williams', 'aston-martin', 'cadillac'];
for (const slug of TEAM_SLUGS) {
  const file = `dist/teams/${slug}/index.html`;
  assert(existsSync(file), `missing constructor profile: ${file}`);
  const html = readFileSync(file, 'utf8');
  assert(new RegExp(`<title>[^<]*— ${ACTIVE_SEASON} drivers, car and results \\| FreeF1</title>`).test(html), `${file} has no constructor-specific title`);
  assert(html.includes(`teams/${slug}/`) && html.includes('rel="canonical"'), `${file} has no canonical URL`);
  assert(!html.includes('/src/'), `Unbuilt source reference in ${file}`);
  assert(!/<meta name="robots" content="noindex">/.test(html), `${file} is noindex; constructor profiles must be indexable`);
  assert(sitemap.includes(`<loc>${SITE_ORIGIN}/teams/${slug}/</loc>`), `sitemap has no entry for /teams/${slug}/`);
}
/* Every team of every season the site offers has a page of its own under
   dist/teams/<slug>/<season>/, written from the same list the site links from. Each must carry its
   own title and canonical and name its season, and none may claim the season on show. */
const teamIndex = JSON.parse(readFileSync('src/data/past-team-seasons.json', 'utf8'));
const teamPages = teamIndex.pages;
assert(Array.isArray(teamPages) && teamPages.length > 0, 'the team index is empty');
const teamSeasons = [...new Set(teamPages.map((page) => page.season))].sort((a, b) => a - b);
assert.equal(teamSeasons[0], FIRST_SEASON, `the team index starts at ${teamSeasons[0]}, not ${FIRST_SEASON}`);
assert(teamSeasons.at(-1) <= ACTIVE_SEASON + 1, `the team index reaches ${teamSeasons.at(-1)}: no page may be written for a season more than one ahead of ${ACTIVE_SEASON}`);
for (let season = FIRST_SEASON; season <= ACTIVE_SEASON; season += 1) {
  assert(teamPages.filter((page) => page.season === season).length >= 10, `the team index lists fewer than ten teams for ${season}`);
}
assert.deepEqual(teamPages.filter((page) => page.season === ACTIVE_SEASON).map((page) => page.slug).sort(), [...TEAM_SLUGS].sort(),
  `the team index's ${ACTIVE_SEASON} teams are not the grid's: run python3 scripts/past-team-seasons.py`);
let seasonTeamPages = 0;
for (const page of teamPages) {
  if (page.season === ACTIVE_SEASON) continue;
  const file = `dist/teams/${page.slug}/${page.season}/index.html`;
  assert(existsSync(file), `missing team page: ${file}`);
  const html = readFileSync(file, 'utf8');
  assert(html.includes(`<title>${page.name} — ${page.season} drivers, car and results | FreeF1</title>`), `${file} has no season-specific title`);
  assert(html.includes(`href="${SITE_ORIGIN}/teams/${page.slug}/${page.season}/"`), `${file} has the wrong canonical`);
  assert(html.includes(`<span>${page.season} drivers</span>`) && html.includes(`<span>${page.season} results</span>`), `${file} does not name its season`);
  assert(!html.includes(`<span>${ACTIVE_SEASON} drivers</span>`) && !html.includes(`<span>${ACTIVE_SEASON} results</span>`), `${file} still says ${ACTIVE_SEASON}`);
  assert(html.includes(`aria-label="${page.season} constructor stats"`), `${file} does not name its season over the stats`);
  assert(!html.includes('/src/'), `Unbuilt source reference in ${file}`);
  assert(!/<meta name="robots" content="noindex">/.test(html), `${file} is noindex; team pages must be indexable`);
  assert(sitemap.includes(`<loc>${SITE_ORIGIN}/teams/${page.slug}/${page.season}/</loc>`), `sitemap has no entry for /teams/${page.slug}/${page.season}/`);
  seasonTeamPages += 1;
}
console.log(`team pages: ${TEAM_SLUGS.length} for ${ACTIVE_SEASON}, ${seasonTeamPages} for the other seasons`);
/* The lists a page of another season needs — which team has a page in which season, and the page
   code itself — are fetched only when such a season is asked for. */
for (const module of ['src/pages/team-seasons.ts', 'src/pages/team-past.ts', 'src/pages/teams-seasons.ts']) {
  assert(manifest[module]?.isDynamicEntry, `${module} must be loaded on demand`);
}
for (const [key] of Object.entries(manifest)) {
  if (!key.endsWith('.html')) continue;
  const seen = new Set();
  const walk = (name) => { if (seen.has(name)) return; seen.add(name); for (const next of manifest[name]?.imports ?? []) walk(next); };
  walk(key);
  for (const module of ['src/pages/team-seasons.ts', 'src/pages/team-past.ts']) {
    assert(!seen.has(module), `${key} loads ${module} before a season is asked for`);
  }
}
assert(existsSync('dist/assets/flags/it-40.png'), 'flags are self-hosted; assets/flags is missing from dist');
/* The grey car that stands in for a season whose car has not been revealed is published at both
   widths the pages ask for. */
for (const width of [480, 960]) {
  assert(existsSync(`dist/assets/car-placeholder-${width}.webp`), `the grey car that stands in for an unrevealed season is missing from dist: assets/car-placeholder-${width}.webp`);
}
/* Every past-season photograph the maps name is published, and no page fetches the maps or the
   credits before a visitor asks for a past season or opens the credits page. */
const photoMaps = readFileSync('src/data/past-photos.ts', 'utf8');
const driverPhotos = [...photoMaps.matchAll(/^ {2}([a-z0-9_]+): 1,$/gm)].map(match => `dist/assets/past-drivers/${match[1]}.webp`);
const carPhotos = [];
for (const [, year, block] of photoMaps.matchAll(/^ {2}(\d{4}): \{\n([\s\S]*?)^ {2}\},$/gm)) {
  for (const match of block.matchAll(/^ {4}[a-z0-9_]+: \["[^"]*", "([a-z0-9_]+)"\],$/gm)) carPhotos.push(`dist/assets/past-cars/${year}/${match[1]}.webp`);
}
/* The maps must name exactly the drivers the past driver index lists and hold a car for every
   season before the one on show, so a generator that wrote nothing, or wrote the seasons the
   site no longer offers, fails here. */
const carSeasons = [...photoMaps.matchAll(/^ {2}(\d{4}): \{\n/gm)].map(match => Number(match[1]));
assert.deepEqual(carSeasons, Array.from({ length: ACTIVE_SEASON - FIRST_SEASON }, (_, index) => FIRST_SEASON + index),
  `the past-season car photos hold ${carSeasons.join(', ')}; they must hold exactly the seasons from ${FIRST_SEASON} to ${ACTIVE_SEASON - 1}`);
/* The two drivers who only have a page of the season after the one on show have no past season
   to have a photograph of, so the photographs name the drivers with a page of an earlier one. */
const driversWithPastPage = pastDrivers.filter((driver) => driver.seasons.some((season) => season < ACTIVE_SEASON));
assert.equal(driverPhotos.length, driversWithPastPage.length,
  `the past-season driver photos name ${driverPhotos.length} drivers; ${driversWithPastPage.length} drivers have a page of a season before ${ACTIVE_SEASON}`);
assert(carPhotos.length >= 10 * carSeasons.length, `the past-season car photos look empty: ${carPhotos.length} cars in ${carSeasons.length} seasons`);
for (const file of [...driverPhotos, ...carPhotos]) assert(existsSync(file), `missing past-season photograph: ${file}`);
assert(manifest['src/data/past-photos.ts'] && manifest['src/data/past-photo-credits.ts'], 'the past-season photo maps must be chunks of their own');
for (const [key] of Object.entries(manifest)) {
  if (!key.endsWith('.html')) continue;
  const seen = new Set();
  const walk = (name) => { if (seen.has(name)) return; seen.add(name); for (const next of manifest[name]?.imports ?? []) walk(next); };
  walk(key);
  assert(!seen.has('src/data/past-photos.ts') && !seen.has('src/data/past-photo-credits.ts'), `${key} loads past-season photos before they are asked for`);
}
console.log(`past-season photographs: ${driverPhotos.length} drivers, ${carPhotos.length} cars, none in a page's first load`);
/* The studio portraits of 2015-2017, which this site cuts out and publishes: every file the
   portraits module names is in the build, the cut-out and the head alike, and the module is
   fetched only when a past season is on the page. */
const portraitModule = readFileSync('src/data/past-portraits.ts', 'utf8');
const studioBlock = portraitModule.match(/const STUDIO_PORTRAIT[^{]*\{([\s\S]*?)\n\};/)?.[1] ?? '';
const studioFiles = [...studioBlock.matchAll(/^ {2}"(\d{4})": \{\n([\s\S]*?)^ {2}\},?$/gm)]
  .flatMap(([, year, drivers]) => [...drivers.matchAll(/^ {4}"([a-z0-9_]+)": "([a-z0-9_]+)",?$/gm)]
    .flatMap(([, id, file]) => [`dist/assets/past-portraits/${year}/${file}.webp`, `dist/assets/past-portraits/${year}/${file}-head.webp`]));
assert(studioFiles.length >= 2 * 3 * 10, `the studio portraits look empty: ${studioFiles.length} files named`);
for (const file of studioFiles) assert(existsSync(file), `missing studio portrait: ${file}`);
assert(manifest['src/data/past-portraits.ts'], 'the past-season portraits must be a chunk of their own');
for (const [key] of Object.entries(manifest)) {
  if (!key.endsWith('.html')) continue;
  const seen = new Set();
  const walk = (name) => { if (seen.has(name)) return; seen.add(name); for (const next of manifest[name]?.imports ?? []) walk(next); };
  walk(key);
  assert(!seen.has('src/data/past-portraits.ts'), `${key} loads past-season portraits before they are asked for`);
}
console.log(`studio portraits: ${studioFiles.length / 2} cut-outs with their heads, none in a page's first load`);
/* The racing number falls back to Archivo without a word if this file is absent. */
assert(existsSync('dist/assets/fonts/ZenDots-latin.woff2'), 'the Zen Dots face for racing numbers is missing from dist');
assert(readFileSync('dist/fonts.css', 'utf8').includes("font-family: 'Zen Dots'"), 'fonts.css no longer declares Zen Dots');
// Every preloaded font must exactly match a CSS URL to avoid a second download.
const htmlFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return ['assets', 'bundles', 'font-cache'].includes(entry.name) ? [] : htmlFiles(path);
  return entry.name.endsWith('.html') ? [path] : [];
});
for (const file of htmlFiles('dist')) {
  const html = readFileSync(file, 'utf8');
  const css = html.match(/<style data-freef1-fonts>([\s\S]*?)<\/style>/)?.[1];
  assert(css, `${file} is missing its inline font declarations`);
  assert(html.includes('href="data:image/svg+xml;base64,'), `${file} is missing its inline favicon`);
  for (const match of html.matchAll(/href="(\/font-cache\/[^" ]+\.woff2)"/g)) {
    assert(existsSync(`dist${match[1]}`), `${file} has a missing preloaded font`);
    assert(css.includes(match[1]), `${file} font preload and stylesheet disagree`);
  }
}

for (const page of PAGES) {
  const html = readFileSync(`dist/${page}`, 'utf8');
  assert(!html.includes('/src/'), `Unbuilt source reference in ${page}`);
  for (const match of html.matchAll(/(?:src|href)="(\/[^"?#]+)(?:\?[^"#]*)?"/g)) {
    const path = match[1];
    if (/\.(js|css|woff2|png|svg|jpg|webp|html)$/.test(path)) assert(existsSync(`dist${path}`), `Missing local asset ${path}`);
  }
}
/* A page fetches nothing from its own origin but itself: fonts, icons and the seasonal layer are
   inlined or content-addressed by scripts/finalize-html.ts, and every other asset is one the
   static offload can point at another origin. */
for (const file of htmlFiles('dist')) {
  const html = readFileSync(file, 'utf8');
  for (const ref of ['/fonts.css', '/seasonal-brand.js', '/christmas-theme.css', '/christmas-hat.svg', '/assets/fonts/']) {
    assert(!html.includes(ref), `${file} still loads ${ref} from its own origin`);
  }
  /* The seasonal layer is in the stylesheet the page loads, or inline where it loads none. */
  const seasonal = html.includes('data-freef1-seasonal') || [...html.matchAll(/<link\b[^>]*>/g)].some((match) => {
    const href = /rel="stylesheet"/.test(match[0]) && /href="(\/bundles\/[^"]+\.css)"/.exec(match[0])?.[1];
    return href && readFileSync(`dist${href}`, 'utf8').includes('/* freef1-seasonal */');
  });
  assert(seasonal, `${file} has no seasonal layer`);
}
const vercelCfg = JSON.parse(readFileSync('vercel.json', 'utf8'));
assert(vercelCfg.outputDirectory === 'dist' && vercelCfg.cleanUrls === true, 'vercel.json must serve clean URLs');
assert(!vercelCfg.redirects?.some(r => /\.html(?:$|[?#])/.test(r.destination)), 'Clean routes must not redirect to HTML URLs');
assert(vercelCfg.rewrites?.some(r => r.source === '/info' && r.destination === '/'), 'vercel.json missing /info rewrite');
assert(vercelCfg.rewrites?.some(r => r.source === '/discord' && r.destination === '/'), 'vercel.json missing /discord rewrite');
assert(!vercelCfg.rewrites?.some(r => r.source === '/(.*)' && r.destination === '/index.html'), 'Do not turn missing pages into successful SPA responses');
const bundleHdr = vercelCfg.headers?.find(h => h.source === '/bundles/:path*');
assert(bundleHdr?.headers?.some(h => h.key === 'Cache-Control' && h.value.includes('immutable')), 'vercel.json missing immutable /bundles cache rule');
const rootCsp = vercelCfg.headers?.find(h => h.source === '/(.*)')?.headers?.find(h => h.key === 'Content-Security-Policy')?.value || '';
assert(rootCsp.includes('https://admin.freef1.online'), 'vercel.json CSP missing admin backend');
assert(existsSync('dist/.well-known/discord'));
const baseline = JSON.parse(readFileSync('benchmarks/baseline.json', 'utf8'));
const report = {
  baselineCommit: baseline.commit,
  baselineStartupJsGzipBytes: baseline.startupJsGzipBytes,
  startupJsReductionPercent: Number(((1 - initialJs / baseline.startupJsGzipBytes) * 100).toFixed(1)),
  baselineAppCssGzipBytes: baseline.appCssGzipBytes,
  startupJsGzipBytes: initialJs,
  startupJsFiles: [...startup],
  initialCssGzipBytes: [...collectCss('index.html')].reduce((sum, file) => sum + gzip(file), 0),
  cockpitJsGzipBytes: gzip(cockpit.file),
  cockpitCssGzipBytes: [...collectCss('cockpit.html')].reduce((sum, file) => sum + gzip(file), 0),
  lazyFeatures: Object.fromEntries(optional.map(name => [name, { gzipBytes: gzip(manifest[`src/features/${name}.ts`].file) }])),
};
writeFileSync('performance.json', JSON.stringify(report, null, 2) + '\n');
console.log(`Build verified: ${(initialJs / 1024).toFixed(1)} KiB initial JS gzip; all optional features split; assets and Vercel rules present.`);
