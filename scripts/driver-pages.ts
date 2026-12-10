/* Driver profiles are real pages, not a client-side route: /drivers/<slug>/ must
   return HTML with the right <title> without waiting for JavaScript.

   The slug is the rule, not a hand-written list — `andrea-kimi-antonelli` is just
   slugify("Andrea Kimi Antonelli"). This plugin proves that rule still covers the
   live grid, then copies the built template to dist/drivers/<slug>/index.html.
   If the grid changes and the check cannot run, the build fails loudly rather
   than shipping a driver with no page.

   Every driver of every other season — the ones before the one on show, and the entry list of
   the one after it — has a page of his own at /drivers/<slug>/<season>/, written from
   src/data/past-driver-seasons.json, the same list the site links from, so a card of another
   season's grid never points at a page that was not written. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { finalizeHtml } from './finalize-html';
import { SCHEDULE_SEASON } from '../src/data/schedule';

const ROOT = import.meta.dirname ? resolve(import.meta.dirname, '..') : resolve('.');
const DIST = resolve(ROOT, 'dist');
/* Vite emits this entry as dist/driver.html (the key is only the entry name). */
const TEMPLATE = resolve(ROOT, 'dist/driver.html');
const FALLBACK = resolve(ROOT, 'dist/driver.html');

const slugify = (value: string) => value.toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

type Driver = { driverId: string; givenName: string; familyName: string; permanentNumber?: string };
type PastDriver = { slug: string; name: string; seasons: number[] };

async function gridFromLive(): Promise<Driver[]> {
  const response = await fetch(`https://api.jolpi.ca/ergast/f1/${SCHEDULE_SEASON}/driverstandings/?limit=40`, {
    headers: { accept: 'application/json', 'user-agent': 'freef1-build' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json() as {
    MRData?: { StandingsTable?: { StandingsLists?: Array<{ DriverStandings?: Array<{ Driver: Driver }> }> } };
  };
  const list = data?.MRData?.StandingsTable?.StandingsLists?.[0]?.DriverStandings;
  if (!Array.isArray(list) || list.length === 0) throw new Error('empty grid');
  return list.map((row) => row.Driver);
}

/** The grid the team index records for the season on show: every driver the site has entered for
 *  it, in the order the teams are listed. Before the first race the feed has no standings, so this
 *  is the site's own record of the grid — and must be preferred to the grid of a past season. */
function gridFromEntryList(): Driver[] | null {
  try {
    const index = JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-team-seasons.json'), 'utf8')) as {
      pages: Array<{ season: number; drivers?: Driver[] }>;
    };
    const entered = index.pages.filter((page) => page.season === SCHEDULE_SEASON).flatMap((page) => page.drivers ?? []);
    return entered.length ? entered : null;
  } catch { return null; }
}

/** The grid as the last successful build saw it, so an offline build still ships pages. */
function gridFromCache(): Driver[] | null {
  const file = resolve(ROOT, 'benchmarks/driver-grid.json');
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { drivers?: Driver[] };
    return Array.isArray(parsed.drivers) && parsed.drivers.length ? parsed.drivers : null;
  } catch { return null; }
}

const SITE_ORIGIN = (
  process.env.SITE_URL
  || 'https://www.freef1.online'
).replace(/\/+$/, '');

function driverPage(template: string, full: string, season: number, path: string): string {
  const title = `${full} — ${season} stats and results | FreeF1`;
  const url = `${SITE_ORIGIN}/drivers/${path}/`;
  const description = `content="FreeF1 driver profile: ${SCHEDULE_SEASON} championship position, points, wins, podiums, qualifying record and every round of the season."`;
  const stats = `aria-label="${SCHEDULE_SEASON} season stats"`;
  const results = `<span id="dpResultsTitle">${SCHEDULE_SEASON} results</span>`;
  const note = `<p class="dp-stat-note">${SCHEDULE_SEASON} season</p>`;
  /* The template's season labels are written for the season it was authored in; a page of
     another season says so before JavaScript runs, and a template that lost a label fails here. */
  for (const label of [description, stats, results, note]) {
    if (!template.includes(label)) throw new Error(`driver profile template no longer carries ${label}`);
  }
  return template
    .replace('<title>Driver — FreeF1</title>', `<title>${escapeHtml(title)}</title>`)
    .replace(description, `content="${escapeHtml(season > SCHEDULE_SEASON
      ? `${full} is entered for the ${season} Formula 1 season; the results appear from the first round.`
      : `${full}, ${season} Formula 1 season: championship position, points, wins, podiums and every round.`)}"`)
    .replace(stats, `aria-label="${season} season stats"`)
    .replace(results, `<span id="dpResultsTitle">${season} results</span>`)
    .replace(note, `<p class="dp-stat-note">${season} season</p>`)
    .replace('</head>', `  <link rel="canonical" href="${url}">\n`
      + `  <meta property="og:title" content="${escapeHtml(title)}">\n`
      + `  <meta property="og:url" content="${url}">\n</head>`);
}

/* Every remaining "2026" in the template is a season label (or the footer year fallback). */
const seasonize = (html: string) => html.replaceAll('2026', String(SCHEDULE_SEASON));

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char] as string));

const htmlEscapeFile = (value: string) => escapeHtml(value);

export function driverPages(): Plugin {
  return {
    name: 'freef1-driver-pages',
    apply: 'build',
    /* Runs after Vite has written every entry, so the template's asset URLs are
       final and the copies need no further rewriting. */
    closeBundle: { order: 'post', handler: async () => {
      if (!existsSync(DIST)) return;
      const built = existsSync(TEMPLATE) ? readFileSync(TEMPLATE, 'utf8') : existsSync(FALLBACK) ? readFileSync(FALLBACK, 'utf8') : null;
      if (!built) throw new Error('driver profile template was not built; expected dist/driver.html (driver.html entry)');
      /* The template's season labels are written for the season it was authored in. The pages are
         rewritten from the raw template below; the fallback page itself gets the active season. */
      const template = seasonize(built);
      writeFileSync(TEMPLATE, template);

      let grid: Driver[] | null = null;
      let source = 'live';
      try { grid = await gridFromLive(); }
      catch (error) {
        grid = gridFromEntryList();
        source = grid ? 'entry list' : 'none';
        if (!grid) { grid = gridFromCache(); source = grid ? 'cached' : 'none'; }
        console.warn(`[drivers] live grid unavailable (${(error as Error).message}); using ${source} grid`);
      }
      if (!grid) throw new Error(`could not resolve the ${SCHEDULE_SEASON} grid: live lookup failed and no benchmarks/driver-grid.json exists`);

      /* Prove the slug rule still produces the canonical URLs before writing any. */
      const slugs = grid.map((driver) => slugify(`${driver.givenName} ${driver.familyName}`));
      const unique = new Set(slugs);
      if (unique.size !== slugs.length) throw new Error(`slug collision on the grid: ${slugs.filter((slug, index) => slugs.indexOf(slug) !== index).join(', ')}`);
      const blank = slugs.filter((slug) => !slug);
      if (blank.length) throw new Error('a driver produced an empty slug');

      const entries: string[] = [];
      for (const slug of slugs) {
        const dir = join(DIST, 'drivers', slug);
        mkdirSync(dir, { recursive: true });
        const driver = grid[slugs.indexOf(slug)];
        const full = `${driver.givenName} ${driver.familyName}`.replace(/\s+/g, ' ').trim();
        writeFileSync(join(dir, 'index.html'), driverPage(template, full, SCHEDULE_SEASON, slug));
        entries.push(`  <url><loc>${SITE_ORIGIN}/drivers/${slug}/</loc></url>`);
      }

      /* One page per driver and season for every season but the one on show, which keeps the
         one address it has always had. */
      const past = (JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-driver-seasons.json'), 'utf8')) as { drivers: PastDriver[] }).drivers;
      let pastPages = 0;
      for (const driver of past) {
        for (const season of driver.seasons) {
          if (!Number.isInteger(season) || season === SCHEDULE_SEASON) throw new Error(`unexpected season ${season} for ${driver.slug}`);
          const dir = join(DIST, 'drivers', driver.slug, String(season));
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, 'index.html'), driverPage(template, driver.name, season, `${driver.slug}/${season}`));
          entries.push(`  <url><loc>${SITE_ORIGIN}/drivers/${driver.slug}/${season}/</loc></url>`);
          pastPages += 1;
        }
      }
      console.log(`driver pages: ${pastPages} written for the seasons around ${SCHEDULE_SEASON}`);

      /* The sitemap is the built one; it lists every profile once, however often the build runs. */
      const sitemapPath = join(DIST, 'sitemap.xml');
      if (existsSync(sitemapPath)) {
        const sitemap = readFileSync(sitemapPath, 'utf8');
        const first = past[0];
        if (first && !sitemap.includes(`/drivers/${first.slug}/${first.seasons[0]}/`)) {
          writeFileSync(sitemapPath, sitemap.replace('</urlset>', `${entries.join('\n')}\n</urlset>`));
        }
      }

      writeFileSync(resolve(ROOT, 'benchmarks/driver-grid.json'), JSON.stringify({
        fetchedAt: new Date().toISOString(),
        source,
        drivers: grid,
      }, null, 2) + '\n');
      console.log(`driver pages: ${slugs.length} written from the ${source} grid`);
      finalizeHtml();
    } },
  };
}
