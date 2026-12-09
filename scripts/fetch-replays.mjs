#!/usr/bin/env node
/**
 * Builds src/data/replays.json — the race replay index — and src/data/replays-browser.json, the
 * cut of it the site ships.
 *
 * fullraces.com publishes one page per session (or per weekend, with one caption per session) and
 * embeds ok.ru players on each page. There is no API, and their Cloudflare edge refuses Node's TLS
 * fingerprint (both `fetch` and `node:https` get 403 while `curl` gets 200), which is why this
 * script shells out to curl when it is available. That also means the scrape has to happen at build
 * time, not in the browser: the site cannot fetch fullraces directly (CORS) and the backend cannot
 * fetch it either.
 *
 * What is indexed: every category the sitemap holds — Formula 1 (2015 onward, the seasons the site
 * bakes), Formula 2, Formula 3, F1 Academy, NASCAR, IndyCar, MotoGP, Formula E, WRC, WSBK and DTM.
 * Of each page only the ok.ru players are kept: they are the one embed the site allows
 * (safeSource in src/lib/replays-feed.ts). A page whose players are all on other hosts stays in
 * the index without players, so it is not fetched again on every run.
 *
 * Run:
 *   npm run replays            # refresh the index, fetch the pages we have not fetched yet
 *   npm run replays -- --all   # also re-fetch every page (slow)
 *   npm run replays -- --sitemap-only   # just refresh the list of pages
 *   npm run replays -- --health [--prune]   # check the ok.ru players for dead embeds
 *   REPLAYS_MAX_PAGES=2000 npm run replays   # raise the cap on pages fetched per run (default 160)
 *   npm run replays -- --slug <slug> [--slug <slug> …]   # re-fetch named pages, whatever their age
 *   npm run replays -- --resolve-shared   # keep every ok.ru video two pages carry on the page it belongs to
 *
 * The index is a snapshot: a session published after the last run is looked up in the browser by
 * src/lib/okru-detect.ts, which reads the same pages through a public reader. Run this script
 * anyway to keep the snapshot (and the offline archive) current.
 *
 * Politeness: one request at a time, a 1.2 s gap, a browser User-Agent and a hard cap on pages
 * per run. fullraces' robots.txt allows crawling (User-agent: * / Allow: /), and players are never
 * copied or re-hosted — the site embeds their ok.ru player, exactly like the source page does.
 */
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../src/data/replays.json');
const BROWSER_OUT = resolve(here, '../src/data/replays-browser.json');

const SITEMAP = 'https://fullraces.com/sitemap-publ.xml';
const BASE = 'https://fullraces.com/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DELAY_MS = 1200;
const MAX_PAGES_PER_RUN = Number(process.env.REPLAYS_MAX_PAGES || 160);
/* The seasons the site bakes a calendar for; an older F1 post could not be placed on a round. */
const FIRST_F1_SEASON = 2015;

const MONTHS = { jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11 };
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* Which category a slug belongs to. The first rule that matches wins, so the specific ones
   (F1 Academy, Formula 2/3/E) come before Formula 1. */
const SERIES_RULES = [
  ['general', /(?:^|-)f1-academy(?:-|$)/],
  ['f2', /(?:^|-)f2(?:-|$)|formula-2/],
  ['f3', /(?:^|-)f3(?:-|$)|formula-3/],
  ['formulae', /formula-e/],
  ['nascar', /nascar/],
  ['indycar', /indycar/],
  ['wrc', /(?:^|-)wrc(?:-|$)|rally/],
  ['wsbk', /wsbk|superbike/],
  ['motogp', /motogp/],
  ['dtm', /(?:^|-)dtm(?:-|$)/],
  ['f1', /(?:^|-)f1(?:-|$)|formula-1|formula_1|formula-one|formula1/],
];

/* How a session is named at the start of an F1 slug: [prefix, our key, our name]. Longest first,
   so "sprint-qualifying" wins over "sprint". Only Formula 1 puts the session in the slug; every
   other category names its sessions in a caption above each player. */
const SESSIONS = [
  ['sprint-qualifying', 'sprint-qualifying', 'Sprint Qualifying'],
  ['sprint-shootout', 'sprint-qualifying', 'Sprint Qualifying'],
  ['spint-qualifying', 'sprint-qualifying', 'Sprint Qualifying'],
  ['sprint', 'sprint', 'Sprint'],
  ['qualifying', 'qualifying', 'Qualifying'],
  ['qualification', 'qualifying', 'Qualifying'],
  ['race', 'race', 'Race'],
  ['1st-practice', 'fp1', 'Practice 1'],
  ['2nd-practice', 'fp2', 'Practice 2'],
  ['3rd-practice', 'fp3', 'Practice 3'],
  ['practice-1', 'fp1', 'Practice 1'],
  ['practice-2', 'fp2', 'Practice 2'],
  ['practice-3', 'fp3', 'Practice 3'],
  ['practice', 'fp1', 'Practice 1'],
  ['pre-race-show', 'pre-race-show', 'Pre-Race Show'],
  ['pre-race', 'pre-race', 'Pre-Race'],
  ['post-race-show', 'post-race-show', 'Post-Race Show'],
  ['post-race-chequered-flag', 'post-race-show', 'Post-Race Show'],
  ['checkered-flag-post-race', 'post-race-show', 'Post-Race Show'],
  ['grand-prix-sunday', 'grand-prix-sunday', 'Grand Prix Sunday'],
  ['paddock-uncut', 'paddock-uncut', 'Paddock Uncut'],
  ['f1-show', 'f1-show', 'The F1 Show'],
  ['wrap-up-show', 'wrap-up-show', 'Wrap-Up Show'],
  ['drivers-press-conference', 'drivers-press-conference', 'Drivers Press Conference'],
  ['team-principals-press-conference', 'team-principals-press-conference', 'Team Principals Press Conference'],
  ['teds-qualifying-notebook', 'teds-qualifying-notebook', "Ted's Qualifying Notebook"],
  ['teds-notebook', 'teds-notebook', "Ted's Notebook"],
  ['barcelona-shakedown-day-4', 'barcelona-shakedown-4', 'Shakedown Day 4'],
  ['barcelona-shakedown-day-3', 'barcelona-shakedown-3', 'Shakedown Day 3'],
  ['barcelona-shakedown-day-2', 'barcelona-shakedown-2', 'Shakedown Day 2'],
  ['barcelona-shakedown-day-1', 'barcelona-shakedown-1', 'Shakedown Day 1'],
  ['barcelona-shakedown', 'barcelona-shakedown', 'Shakedown'],
];

/* The archive lists every page Formula 1 publishes: the sessions of a race weekend, the shows
   around it (paddock uncut, press conferences, the pre-race and post-race shows) and the test days
   between rounds. A page that names no session at all is kept under "session". */
export const F1_SESSION_KEYS = [...new Set([...SESSIONS.map(([, key]) => key), 'session', 'morning-session', 'evening-session'])];
const BROWSER_F1_SESSIONS = new Set(F1_SESSION_KEYS);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  try {
    const { stdout } = await run('curl', ['-fsSL', '--max-time', '25', '-A', UA, url], { maxBuffer: 32 * 1024 * 1024 });
    if (stdout && stdout.length > 200) return stdout;
  } catch { /* fall through to fetch */ }
  const response = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' } });
  if (!response.ok) throw new Error(`${url} -> ${response.status}`);
  return response.text();
}

// Update RacingLap alongside FullRaces, retaining known feeds if its API is unavailable
// or temporarily omits an older session.
async function refreshRacingLap() {
  const path = resolve(here, '../src/data/racinglap-replays.json');
  const source = 'https://racinglap.net/api/v1/replays.json';
  try {
    const data = JSON.parse(await get(source));
    if (!Array.isArray(data.replays) || !data.replays.length) throw new Error('empty or invalid catalogue');
    const previous = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).items : [];
    // RacingLap's series keys, and the session types it publishes for each: [our key, its name].
    const supportTypes = (prefix) => ({ [`${prefix}-practice`]:['practice','Practice'], [`${prefix}-qualifying`]:['qualifying','Qualifying'], [`${prefix}-sprint`]:['sprint','Sprint Race'], [`${prefix}-feature`]:['feature','Feature Race'], [`${prefix}-feature-race-1`]:['feature-1','Feature Race 1'], [`${prefix}-feature-race-2`]:['feature-2','Feature Race 2'] });
    const series = { f1:'f1', f2:'f2', f3:'f3', f1a:'general', psc:'supercup' };
    const types = {
      f1: { fp1:['fp1','Practice 1'], fp2:['fp2','Practice 2'], fp3:['fp3','Practice 3'], race:['race','Race'], qualifying:['qualifying','Qualifying'], sprint:['sprint','Sprint'], shootout:['sprint-qualifying','Sprint Qualifying'], 'sprint-qualifying':['sprint-qualifying','Sprint Qualifying'] },
      f2: supportTypes('f2'), f3: supportTypes('f3'),
      f1a: { 'f1a-practice':['practice','Practice'], 'f1a-qualifying':['qualifying','Qualifying'], 'f1a-race-1':['race-1','Race 1'], 'f1a-race-2':['race-2','Race 2'], 'f1a-race-3':['race-3','Race 3'] },
      psc: { 'psc-qualifying':['qualifying','Qualifying'], 'psc-race':['race','Race'] }
    };
    const isoDate = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) && Number.isFinite(Date.parse(value)) ? value : '');
    const entries = new Map(previous.map(item => [`${item.series}:${item.season}:${item.round}:${item.key}`, item]));
    for (const replay of data.replays) {
      const seriesKey = replay.series?.key, session = Object.hasOwn(types, seriesKey) && Object.hasOwn(types[seriesKey], replay.type) ? types[seriesKey][replay.type] : null;
      if (!Object.hasOwn(series, seriesKey) || !session || replay.year !== 2026 || !Number.isInteger(replay.round) || !/^[\w-]+$/.test(replay.id || '') || !Array.isArray(replay.feeds)) continue;
      const sources = replay.feeds.flatMap(feed => {
        try {
          const url = new URL(feed.embed);
          if (url.protocol !== 'https:' || url.hostname !== 'weellz.live' || url.port || url.username || url.password || url.hash || url.pathname !== '/replay' || !/^[\w-]+$/.test(url.searchParams.get('id') || '')) return [];
          return [{ label: `RacingLap · ${String(feed.name || 'International Feed').slice(0, 60)}`, url: url.href }];
        } catch { return []; }
      });
      if (sources.length) entries.set(`${series[seriesKey]}:${replay.year}:${replay.round}:${session[0]}`, {series:series[seriesKey], season:replay.year, round:replay.round, key:session[0], name:session[1], id:replay.id, date:isoDate(replay.date), sources});
    }
    writeFileSync(path, JSON.stringify({source, items:[...entries.values()].sort((a,b) => b.season-a.season || b.round-a.round)}, null, 2) + '\n');
    console.log(`RacingLap: ${entries.size} sessions indexed`);
  } catch (error) { console.warn(`RacingLap refresh failed; keeping existing index: ${error.message}`); }
}

/** The category a slug belongs to, or null for a page that is not a replay. */
export function seriesFromSlug(slug) {
  for (const [series, rule] of SERIES_RULES) if (rule.test(slug)) return series;
  return null;
}

/** The season a slug belongs to: its last four-digit year. */
export function seasonFromSlug(slug) {
  const years = [...slug.matchAll(/(?:^|-)((?:19|20)\d{2})(?=-|$)/g)].map((match) => Number(match[1]));
  return years.length ? years[years.length - 1] : null;
}

function iso(year, month, day) {
  const value = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

/** A date written in words in a slug ("december-6-2026", "may-23-24-2026"), or null. */
export function dateFromSlug(slug) {
  const month = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
  // "july-30-august-2-2026" is read from its first day, like "may-23-24-2026".
  const words = slug.match(new RegExp(`-(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*-(\\d{1,2})(?:-\\d{1,2})?(?:-${month}-\\d{1,2})?-(\\d{4})(?:$|-)`));
  if (!words || !Object.hasOwn(MONTHS, words[1])) return null;
  return iso(words[3], MONTHS[words[1]], words[2]);
}

/** A date written in figures in a slug ("13-11-2022"). Day first unless that cannot be a day;
 *  when both readings are possible the page's own date decides (see pageDate). */
export function numericDateFromSlug(slug) {
  const figures = [...slug.matchAll(/(?:^|-)(\d{1,2})-(\d{1,2})-(\d{4})(?:$|-)/g)].pop();
  if (!figures) return null;
  const first = Number(figures[1]), second = Number(figures[2]);
  // Only one reading can be right when one of the two is past the twelfth; when both can be either
  // the page's own date decides (see pageDate) and this is the fallback.
  if (first > 12 && second > 12) return null;
  return second > 12 ? iso(figures[3], first - 1, second) : iso(figures[3], second - 1, first);
}

/** A date written in words in a caption or a title ("December 6, 2026", "6 December 2026", the
 *  first day of "July 22-23, 2023"), or in figures when only one reading is possible ("24.09.2023"). */
export function dateFromText(text) {
  const value = String(text || '');
  let match = value.match(/\b([A-Za-z]{3,9})\.?,?\s+(\d{1,2})(?:st|nd|rd|th)?(?:[-–]\d{1,2})?,?\s+((?:19|20)\d{2})\b/);
  if (match && Object.hasOwn(MONTHS, match[1].toLowerCase())) return iso(match[3], MONTHS[match[1].toLowerCase()], match[2]);
  match = value.match(/\b(\d{1,2})(?:st|nd|rd|th)?(?:[-–]\d{1,2})?\s+([A-Za-z]{3,9})\.?,?\s+((?:19|20)\d{2})\b/);
  if (match && Object.hasOwn(MONTHS, match[2].toLowerCase())) return iso(match[3], MONTHS[match[2].toLowerCase()], match[1]);
  match = value.match(/\b(\d{1,2})[./](\d{1,2})[./]((?:19|20)\d{2})\b/);
  if (!match) return null;
  const first = Number(match[1]), second = Number(match[2]);
  if (first > 12 && second <= 12) return iso(match[3], second - 1, first);
  if (second > 12 && first <= 12) return iso(match[3], first - 1, second);
  return null;
}

const decodeEntities = (text) => text.replace(/&(nbsp|amp|quot|apos|#39|lt|gt);/gi, (entity) => ({ '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&lt;': '<', '&gt;': '>' })[entity.toLowerCase()] ?? entity);
const shortDate = (date) => { const [, month, day] = date.split('-'); return `${MONTH_NAMES[Number(month) - 1]} ${Number(day)}`; };
const SMALL_WORDS = new Set(['of', 'the', 'de', 'da', 'do', 'at', 'and']);
const ACRONYMS = new Set(['gp', 'f1', 'f2', 'f3', 'uk', 'us', 'tv', 'hd', 'wrc', 'dtm', 'wsbk']);
const titleCase = (text) => text.split('-').filter(Boolean)
  .map((word, index) => (index > 0 && SMALL_WORDS.has(word) ? word : ACRONYMS.has(word) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)))
  .join(' ').replace(/\bE(?:[- ])?Prix\b/gi, 'ePrix').replace(/\bUsa\b/g, 'USA');

/* The category token a slug can open with, for the pages that name the session after it
   ("motogp-sprint-thai-gp-…", "f1-practice-1-chinese-…"). */
const SERIES_PREFIX = /^(?:f1-academy|formula-[23e]|f[123]|nascar|indycar|motogp|wrc|wsbk|dtm)-/;

/** The session a slug names: before the category ("race-f1-2026-…", "race-motogp-…") or right
 *  after it ("f1-practice-1-chinese-…", "motogp-sprint-thai-gp-…"). Formula 1 always names it;
 *  the other categories usually leave it to the caption above each player. */
export function sessionFromSlug(slug) {
  for (const [prefix, key, name] of SESSIONS) if (slug.startsWith(prefix + '-')) return { prefix: prefix + '-', key, name };
  const inner = slug.match(SERIES_PREFIX);
  if (!inner) return null;
  const found = sessionFromSlug(slug.slice(inner[0].length));
  return found ? { prefix: inner[0] + found.prefix, key: found.key, name: found.name } : null;
}

/** The event a slug names, without its category, its session, its date or "full race replay". */
export function eventFromSlug(slug) {
  const current = slug.match(/-f1-\d{4}-(.+?)-full-/);
  if (current) return titleCase(current[1]);
  if (/^barcelona-shakedown/.test(slug)) return 'Barcelona Shakedown';
  // "motogp-valencia-spain-gp-grand-prix-of-valencia-2026-…" names its round twice.
  const twice = slug.match(/^motogp-(.+?)(?:-[a-z]+)?-?gp-grand-prix-of-\1(?:-|$)/);
  if (twice) return titleCase(`${twice[1]}-gp`);
  // "motogp-italygp-grand-prix-of-italy-2026-…" and "motogp-japanese-gp-grand-prix-of-japan-2026-…" too.
  const motogp = slug.match(/^motogp-(.+?)gp-grand-prix-of-/);
  if (motogp) return titleCase(`${motogp[1]}-gp`);
  // "motogp-of-barcelona-full-race-replay-…" is the Grand Prix of Barcelona.
  const of = slug.match(/^motogp-of-(.+?)(?:-grand-prix)?-full-/);
  if (of) return titleCase(`grand-prix-of-${of[1]}`);
  let text = slug;
  const session = sessionFromSlug(text);
  if (session) text = text.slice(session.prefix.length);
  return titleCase(text
    .replace(/^\d{4}-\d{1,2}-\d{1,2}-/, '')
    .replace(/^\d{4}-/, '')
    .replace(/(?:^|-)(?:f1-academy|formula-[1234e]|f[123]|nascar|indycar|motogp|wrc|wsbk|dtm)(?=-|$)/g, '-')
    .replace(/-full-(?:race-?replay|show-?replay|replay).*$/, '')
    .replace(/(?:^|-)\d{1,2}-\d{1,2}-\d{4}(?=-|$)/g, '-')
    .replace(/(?:^|-)(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*-\d{1,2}(?:-\d{1,2})?-\d{4}(?=-|$)/g, '-')
    .replace(/(?:^|-)(?:19|20)\d{2}(?=-|$)/g, '-')
    // "wsbk-australia-race-one-two-full-race-replay-…" is the Australian round.
    .replace(/-race-(?:one|two|three)(?:-(?:one|two|three))*$/, '')
    .replace(/^-+|-+$/g, ''));
}

/** What the slug alone says about a page. `named` is true when the slug itself names the session:
 *  always for Formula 1, and for the few pages of other categories that do ("motogp-sprint-thai-gp-…"). */
export function metaFromSlug(slug) {
  const series = seriesFromSlug(slug);
  const session = sessionFromSlug(slug);
  // A page that names no session is the race, unless it is an F1 page that is not a Grand Prix
  // (a test, a show or a season review).
  const whole = series === 'f1' && !/grand-prix|prix/.test(slug) ? ['session', 'Session'] : ['race', 'Race'];
  const event = eventFromSlug(slug);
  return {
    slug,
    url: BASE + slug,
    series,
    season: seasonFromSlug(slug),
    session: session ? session.name : whole[1],
    sessionKey: session ? session.key : whole[0],
    named: Boolean(session),
    event: event || (session ? session.name : 'Replay'),
    date: dateFromSlug(slug),
    numericDate: numericDateFromSlug(slug),
  };
}

/** Every replay page in the sitemap: a post has a category and "replay" in its slug, which leaves
 *  out the category pages and the archive's own menus. Formula 1 is kept from 2015, the seasons the
 *  site bakes. A page of another category whose slug carries no year at all is kept too; the page
 *  itself has to say which season it belongs to. */
export function slugsFromSitemap(xml) {
  const out = new Set();
  for (const match of xml.matchAll(/<loc>\s*(https:\/\/fullraces\.com\/[^<\s]+)\s*<\/loc>/g)) {
    const slug = match[1].slice(BASE.length).replace(/\/+$/, '');
    if (!/^[a-z0-9][a-z0-9-]{4,160}$/.test(slug) || !/replay/.test(slug)) continue;
    const series = seriesFromSlug(slug), season = seasonFromSlug(slug);
    if (!series || (series === 'f1' && (season === null || season < FIRST_F1_SEASON))) continue;
    out.add(slug);
  }
  return [...out];
}

/* Each page marks its players up as "<strong>OK - F1TV</strong>" followed by the iframe, and can
   carry more than one (F1TV and Sky are both common), so the caption nearest before each iframe
   becomes the provider name. A weekend page names its sessions the same way — "<strong>Feature
   Race - December 6, 2026</strong>" above the provider caption — so the caption before that is
   what tells the sessions of one page apart. */
const BRANDS = ['F1TV', 'SkySports', 'Sky Sports', 'Sky', 'Viaplay', 'DAZN', 'ESPN', 'TSN', 'Canal+', 'Ziggo', 'ORF', 'RTL', 'Movistar', 'ServusTV', 'Sport1', 'SRF', 'V Sport', 'Viasat', 'Now TV', 'Optus', 'Fox Sports'];
const PROVIDER_WORDS = new Set(['ok', 'ru', 'okru', 'server', 'dm', 'dailymotion', 'filemoon', 'vk', 'vkvideo', 'youtube', 'youtu', 'be', 'vidmoly', 'dood', 'doodstream', 'streamtape', 'voe', 'luluvdoo', 'luluvid', 'bysesukior', 'mail', 'my', 'videa', 'hd', 'sd', 'full', 'replay',
  ...BRANDS.map((brand) => brand.toLowerCase().replace(/[^a-z0-9+]/g, ''))]);

/** True for a caption that only names a provider or a server ("OK - F1TV", "Server #2", "1080p"). */
export function isProviderCaption(raw) {
  const words = String(raw || '').toLowerCase().replace(/&nbsp;/g, ' ').replace(/[^a-z0-9+]+/g, ' ').trim().split(' ').filter(Boolean);
  return words.length > 0 && words.every((word) => PROVIDER_WORDS.has(word) || /^\d{1,4}p?$/.test(word));
}

/* Captions on these pages are inconsistent: "OK - F1TV", "Server #1", ".RU 1080p", "Only Race".
   All a viewer needs is which broadcaster a feed is, so pull the brand out of the caption and
   keep the resolution when it is stated; anything unrecognised becomes "OK.ru". */
export function normalizeProvider(raw) {
  const label = String(raw || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/^OK\s*[-–—:]?\s*/i, '')
    .replace(/\s*[-–—:]\s*OK\s*$/i, '')
    .replace(/^\.RU\s*/i, '')
    .replace(/^[-–—:.\s]+/, '')
    .replace(/[-–—:.\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const squash = (value) => value.toLowerCase().replace(/[^a-z0-9+]/g, '');
  const brand = BRANDS.find((name) => squash(label).includes(squash(name)));
  const quality = (label.match(/\b(2160p|1440p|1080p|720p|540p|480p)\b/i) || [])[1];
  if (brand) return quality ? `${brand} ${quality.toLowerCase()}` : brand;
  if (quality) return `OK.ru ${quality.toLowerCase()}`;
  return 'OK.ru';
}

/** The session a caption names: its key, its name and the day it was held. */
export function sessionFromCaption(raw, series) {
  const text = String(raw || '').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
  const date = dateFromText(text);
  const name = text
    .replace(/(?:\s*[-–—:,.]?\s*\b(?:server\s*#?\s*\d*|ok\.?ru|ok|dm|dailymotion|filemoon|vk(?:video)?|youtube|vidmoly|dood(?:stream)?|streamtape|voe|luluvdoo|luluvid|bysesukior)\b\.?)+$/i, '')
    .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}\b/g, ' ')
    .replace(/\b[A-Za-z]{3,9}\.?,?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b/g, ' ')
    .replace(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s\-–—:,.#]+/, '').replace(/[\s\-–—:,.#]+$/, '');
  const words = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const classMatch = /^(moto[23])\b/.exec(words);
  const cls = classMatch ? classMatch[1] : '';
  const body = words.replace(/^moto(?:gp|[23])\b/, '').trim();
  // A caption that is nothing but a day is one day of a rally, or the page repeating its own date.
  if (!words) return series === 'wrc' && date ? { key: `rally-${date}`, name: `Rally · ${shortDate(date)}`, date, known: true } : { key: 'session', name: 'Session', date, known: false };
  // "Moto2" on its own is that class's race.
  if (cls && !body) return { key: `${cls}-race`, name: `${cls[0].toUpperCase()}${cls.slice(1)} Race`, date, known: true };
  // The support series call their sessions Practice, Sprint Race and Feature Race.
  const support = series === 'f2' || series === 'f3' || series === 'general';
  const practice = support ? ['practice', 'Practice'] : ['fp1', 'Practice 1'];
  const sprint = support ? 'Sprint Race' : 'Sprint';
  const rules = [
    [/sprint (?:qualifying|shootout)/, 'sprint-qualifying', 'Sprint Qualifying'],
    [/sprint/, 'sprint', sprint],
    [/feature/, 'feature', 'Feature Race'],
    [/qualif/, 'qualifying', 'Qualifying'],
    [/practice (?:3|three)\b|3rd practice|third practice|^fp3$/, 'fp3', 'Practice 3'],
    [/practice (?:2|two)\b|2nd practice|second practice|^fp2$/, 'fp2', 'Practice 2'],
    [/practice (?:1|one)\b|1st practice|first practice|^practice$|^fp1$/, practice[0], practice[1]],
    [/warm ?up/, 'warmup', 'Warm Up'],
    [/superpole/, 'superpole', 'Superpole'],
    [/shakedown/, 'shakedown', 'Shakedown'],
    [/race (?:one|1)\b/, 'race-1', 'Race 1'],
    [/race (?:two|2)\b/, 'race-2', 'Race 2'],
    [/race (?:three|3)\b/, 'race-3', 'Race 3'],
    [/race/, 'race', 'Race'],
    // "MotoGP Australian GP Grand Prix" is the race.
    [/grand prix|\bgp\b/, 'race', 'Race'],
    [/rally/, 'rally', 'Rally'],
  ];
  for (const [rule, key, label] of rules) {
    if (!rule.test(body)) continue;
    // A rally is one session per day, so its day is part of the key.
    if (key === 'rally') return { key: date ? `rally-${date}` : 'rally', name: date ? `Rally · ${shortDate(date)}` : 'Rally', date, known: true };
    return { key: cls ? `${cls}-${key}` : key, name: cls ? `${cls[0].toUpperCase()}${cls.slice(1)} ${label}` : label, date, known: true };
  }
  return { key: words.replace(/\s+/g, '-').slice(0, 24) || 'session', name: name.slice(0, 40) || 'Session', date, known: false };
}

/** "Part 2" — a long race is published in parts, each with a player of its own. */
const partOf = (text) => /^(?:part|pt)\s*(\d{1,2})$/i.exec(String(text || '').trim());

/** Every ok.ru player of a page, in page order, with the caption above it split into the session
 *  it belongs to, the part it is and the provider it is. */
export function playersFromPage(html) {
  const start = html.indexOf('fullstory block_elem');
  const content = start >= 0 ? html.slice(start) : html;
  const captions = [...content.matchAll(/<strong[^>]*>([\s\S]{1,200}?)<\/strong>/gi)]
    .map((match) => ({ at: match.index, text: decodeEntities(match[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim() }))
    .filter((caption) => caption.text);
  const players = [];
  const seen = new Set();
  for (const match of content.matchAll(/<(?:iframe[^>]*?src|a[^>]*?href)=["']([^"']+)["']/gi)) {
    const raw = match[1].trim().replace(/&amp;/gi, '&');
    let parsed;
    try { parsed = new URL(raw.startsWith('//') ? 'https:' + raw : raw); } catch { continue; }
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'ok.ru' || !/^\/videoembed\/\d+$/.test(parsed.pathname)) continue;
    if (seen.has(parsed.pathname)) continue;
    seen.add(parsed.pathname);
    const before = captions.filter((caption) => caption.at < match.index);
    const last = before[before.length - 1];
    let provider = '', session = '', part = '';
    if (last) {
      /* The caption nearest above a player is its provider when it names one, then its part when
         the page numbers its parts, then the session: the nearest caption that names neither. */
      let i = before.length - 1;
      if (isProviderCaption(before[i].text)) { provider = before[i].text; i -= 1; }
      if (i >= 0 && partOf(before[i].text)) { part = `Part ${partOf(before[i].text)[1]}`; i -= 1; }
      for (; i >= 0; i--) if (!isProviderCaption(before[i].text) && !partOf(before[i].text)) { session = before[i].text; break; }
    }
    players.push({ provider: normalizeProvider(provider), url: parsed.href, session, part, at: match.index });
  }
  /* A part the page links to instead of embedding it — the "Race Link" above the parts. When one
     player sits above the parts and one part has no player under it, that player is that part. */
  const numbered = captions.filter((caption) => partOf(caption.text));
  const firstPart = numbered[0];
  const carried = players.filter((player) => player.part);
  if (firstPart && carried.length) {
    const firstCarried = Math.min(...carried.map((player) => player.at));
    const carriedParts = new Set(carried.map((player) => player.part));
    const open = numbered.filter((caption) => caption.at < firstCarried && !carriedParts.has(`Part ${partOf(caption.text)[1]}`)).map((caption) => `Part ${partOf(caption.text)[1]}`);
    const linked = players.filter((player) => !player.part && player.at < firstPart.at);
    if (linked.length && linked.length === open.length) linked.forEach((player, index) => { player.part = open[index]; });
  }
  return players.map(({ at, ...player }) => player);
}

/** The date a page states in words, in a caption or in its title. A slug's figures can be read
 *  either way round ("05-01-2022" is May 1 for IndyCar and 1 May for Formula 1), so a page that
 *  has a date in words is taken at its word. */
export function pageDate(html) {
  const start = html.indexOf('fullstory block_elem');
  const content = start >= 0 ? html.slice(start) : html;
  for (const match of content.matchAll(/<strong[^>]*>([\s\S]{1,200}?)<\/strong>/gi)) {
    const date = dateFromText(decodeEntities(match[1].replace(/<[^>]*>/g, ' ')));
    if (date) return date;
  }
  return dateFromText(decodeEntities((html.match(/<title>([^<]*)<\/title>/) || [])[1] || ''));
}

/** The session a player's caption names on a given page. "January 22" on a page of 2026 is the
 *  twenty-second of January 2026: a caption that leaves the year out takes the page's. */
function captionSession(raw, base) {
  const found = sessionFromCaption(raw, base.series);
  if (found.known || !Number.isInteger(base.season)) return found;
  const day = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?$/.exec(found.name);
  if (!day || MONTHS[day[1].toLowerCase()] === undefined) return found;
  const date = iso(base.season, MONTHS[day[1].toLowerCase()], Number(day[2]));
  return date ? { ...sessionFromCaption(`${day[1]} ${day[2]}, ${base.season}`, base.series), date } : found;
}

/** One index item per session of a page. A page that names its session in the slug keeps that
 *  session for every player; otherwise the caption above each player decides. */
export function itemsFromPlayers(base, players, fetchedAt, stated = null) {
  // A slug without a year is dated by its page, which is also what says which season it belongs to.
  const season = base.season ?? (stated ? Number(stated.slice(0, 4)) : null);
  const item = (session, sessionKey, date, list) => ({ slug: base.slug, url: base.url, series: base.series, season, session, sessionKey, event: base.event, date, players: list, fetchedAt });
  const date = base.date || stated || base.numericDate || null;
  if (!players.length) return [item(base.session, base.sessionKey, date, [])];
  const items = new Map();
  for (const player of players) {
    // Formula 1 publishes what its slug names; the other categories publish whatever their page
    // names, even when the slug names a session too ("race-motogp-…" holds three classes' races).
    const read = (base.series !== 'f1' || !base.named) && player.session ? captionSession(player.session, base) : null;
    /* A part is another player of the session the page names above it; when that is not a session
       the table knows, the page is publishing parts of the session its slug names. */
    const caption = player.part && read && !read.known ? { key: base.sessionKey, name: base.session, date: null, known: true } : read;
    const key = caption ? caption.key : base.sessionKey;
    // Players under one caption are one session; two captions that read alike are kept apart by
    // their own words until the page is known to name no session at all.
    const id = caption && !caption.known ? `${key}|${player.session}` : key;
    if (!items.has(id)) items.set(id, { ...item(caption ? caption.name : base.session, key, caption?.date || date, []), known: caption ? caption.known : true, caption: caption ? player.session : '' });
    // The part is what tells the players of this session apart, so it leads the label.
    const label = player.part ? (player.provider && player.provider !== 'OK.ru' ? `${player.provider} · ${player.part}` : player.part) : player.provider;
    items.get(id).players.push({ provider: label, url: player.url });
  }
  let list = [...items.values()];
  /* A page that names no session in words the table knows is naming its own: the slug's session,
     once — or once per caption when it has several, which is a double-header's two races, in the
     order they were held. */
  if (list.every((entry) => !entry.known)) {
    const groups = new Map();
    for (const entry of list) {
      if (!groups.has(entry.caption)) groups.set(entry.caption, { date: entry.date, players: [] });
      groups.get(entry.caption).players.push(...entry.players);
    }
    const ordered = [...groups.values()].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.players[0].url.localeCompare(b.players[0].url));
    list = ordered.map((group, index) => ({ ...item(ordered.length > 1 ? `${base.session} ${index + 1}` : base.session, ordered.length > 1 ? `${base.sessionKey}-${index + 1}` : base.sessionKey, group.date, group.players), known: true, caption: '' }));
  }
  return list.map(({ known, caption, ...rest }) => rest);
}

/** The cut of the index the site ships: the sessions with an ok.ru player, players only. */
function writeBrowserIndex(items) {
  const compact = items
    .filter((item) => item.players?.some((player) => /^https:\/\/ok\.ru\/videoembed\/\d+/.test(player.url)) && (item.series !== 'f1' || BROWSER_F1_SESSIONS.has(item.sessionKey)))
    .map(({ slug, series, season, sessionKey, session, event, date, players }) => ({ slug, series, season, sessionKey, session, event, date, players: players.filter((player) => /^https:\/\/ok\.ru\/videoembed\/\d+/.test(player.url)) }));
  const racinglapPath = resolve(here, '../src/data/racinglap-replays.json');
  const racinglap = existsSync(racinglapPath) ? JSON.parse(readFileSync(racinglapPath, 'utf8')).items : [];
  writeFileSync(BROWSER_OUT, JSON.stringify({ items: compact, racinglap }));
}

/* An ok.ru embed answers 200 for a video it has blocked or deleted: the shell is the same page to
   the byte and only the player is told, so the embed's own markup says nothing about it. The
   public page for the id does: it is titled with the video and shows its preview while the video
   is up, and is the site's own page with its logo once the video is gone. */
const OK_SITE_TITLE = 'Одноклассники';

/** The first bytes of a page, without waiting for the rest: the head is all a liveness check reads. */
function head(url, bytes = 16384) {
  return new Promise((resolve, reject) => {
    const child = spawn('curl', ['-fsSL', '--compressed', '--max-time', '25', '-A', UA, url], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      child.kill();
      if (error) reject(error); else resolve(out);
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { out += chunk; if (out.length >= bytes) finish(); });
    child.on('error', finish);
    child.on('close', (code) => (code === 0 ? finish() : finish(new Error(`${url} -> curl ${code}`))));
  });
}

/** What the head of an ok.ru video page says: 'alive', 'dead' or 'unknown'. */
export function okPageState(html) {
  const title = decodeEntities((html.match(/<title>([^<]*)<\/title>/) || [])[1] || '').trim();
  const image = (html.match(/<meta property="og:image" content="([^"]*)"/) || [])[1] || '';
  if (!title) return 'unknown';
  // A video titled like the site itself is still a video when it shows its own preview.
  if (title !== OK_SITE_TITLE || /videoPreview|iv\.okcdn\.ru\/i\?/.test(image)) return 'alive';
  return /ok_logo/.test(image) ? 'dead' : 'unknown';
}

/** What ok.ru says about a player: 'alive', 'dead' (blocked or removed) or 'unknown' (not
 *  answered — ok.ru sends an anonymous visitor off to its login flow now and then, and a network
 *  error looks the same). Only 'dead' may remove a player. */
export async function okEmbedAlive(url, { tries = 3 } = {}) {
  const id = (url.match(/videoembed\/(\d+)/) || [])[1];
  if (!id) return 'alive';
  for (let attempt = 1; attempt <= tries; attempt++) {
    let html = '';
    try {
      html = await head(`https://ok.ru/video/${id}`);
    } catch { /* answered on the next try */ }
    const state = okPageState(html);
    if (state !== 'unknown') return state;
    if (attempt < tries) await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
  return 'unknown';
}

/* One ok.ru video belongs to one page. A page that carries a video another page already has plays
   the wrong race — fullraces pasted the 2018 Italian Grand Prix onto its 2018 Singapore page — so
   the index keeps a shared video on the page it is really of: the one the video's own title names.
   A video whose uploader gave it no title is decided by hand, in scripts/okru-shared-owners.json.
   A shared video that can be decided neither way is dropped from every page, because a wrong race
   is worse than none. */
const SHARED_OWNERS = resolve(here, 'okru-shared-owners.json');
/* Words every page of a series carries, which tell two of its pages apart only by their absence:
   what counts is whether the words that are left of an event name are the ones the title uses. */
const TITLE_STOP_WORDS = new Set(['grand', 'prix', 'race', 'replay', 'full', 'series', 'cup', 'championship', 'world', 'racing', 'rally', 'the', 'and', 'for', 'of', 'gp', 'f1', 'f2', 'f3', 'nascar', 'indycar', 'motogp', 'wrc', 'wsbk', 'dtm', 'formula']);

/** The title ok.ru gives a video, without the Russian words it wraps it in. */
export function okruTitle(html) {
  const raw = decodeEntities((String(html || '').match(/<title>([^<]*)<\/title>/) || [])[1] || '').trim();
  // The wrapper is written with guillemets or with straight quotes, depending on the response.
  return (raw.match(/«([^»]*)»/) || raw.match(/"([^"]*)"/) || [])[1]?.trim() || raw;
}

/** The page a video several pages carry belongs to, by the words of its title. `claims` is one
 *  `{ id, slug, event, season }` per page that carries it; `owners` maps an id to the slug that
 *  was checked by hand. Null when the title names none of the pages and no check says which it is. */
export function sharedVideoOwner(claims, title, owners = {}) {
  const words = new Set(String(title || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const scored = claims.map((claim) => {
    const event = String(claim.event || '').toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && !TITLE_STOP_WORDS.has(word));
    const named = new Set(event.filter((word) => words.has(word))).size;
    const year = Number.isInteger(claim.season) && words.has(String(claim.season)) ? 1 : 0;
    return { slug: claim.slug, score: named + year };
  });
  const best = Math.max(0, ...scored.map((entry) => entry.score));
  const winners = scored.filter((entry) => entry.score === best);
  if (best > 0 && winners.length === 1) return { slug: winners[0].slug, why: 'its title names that page' };
  const checked = claims.filter((claim) => owners[claim.id] === claim.slug);
  return checked.length === 1 ? { slug: checked[0].slug, why: 'checked by hand' } : null;
}

/** The pages checked by hand for the videos ok.ru gives no title to: `{ id: slug }`. */
export function readSharedOwners() {
  if (!existsSync(SHARED_OWNERS)) return {};
  return Object.fromEntries(Object.entries(JSON.parse(readFileSync(SHARED_OWNERS, 'utf8'))).map(([id, entry]) => [id, typeof entry === 'string' ? entry : entry.slug]));
}

/* ok.ru players the source no longer embeds but that are still up, read back from the Wayback
   Machine: scripts/data/okru-recovered.json holds, per page, the sessions with their players.
   They are merged into the index on every run, so a page that drops its ok.ru embed again does
   not lose its rounds. */
const RECOVERED = resolve(here, 'data/okru-recovered.json');
function readRecovered() {
  try { return JSON.parse(readFileSync(RECOVERED, 'utf8')); } catch { return {}; }
}
function writeRecovered(recovered) {
  writeFileSync(RECOVERED, JSON.stringify(recovered, null, 1) + '\n');
}
export function mergeRecovered(items, recovered) {
  const out = items.map((item) => ({ ...item, players: [...(item.players || [])] }));
  const index = new Map();
  out.forEach((item, at) => { const key = `${item.slug}|${item.sessionKey}`; if (!index.has(key)) index.set(key, at); });
  let added = 0;
  for (const sessions of Object.values(recovered || {})) {
    for (const session of sessions) {
      const players = (session.players || [])
        .filter((player) => player && /^https:\/\/ok\.ru\/videoembed\/\d{1,30}$/.test(String(player.url)))
        .map((player) => ({ provider: String(player.provider || 'OK.ru').slice(0, 80), url: String(player.url) }));
      // A session the source never said a season for is left out, as it is when the source lists it.
      if (!players.length || !Number.isInteger(session.season) || !/^[a-z0-9-]{5,180}$/.test(String(session.slug))) continue;
      const key = `${session.slug}|${session.sessionKey}`;
      const at = index.get(key);
      if (at === undefined) {
        index.set(key, out.length);
        out.push({ slug: session.slug, url: session.url, series: session.series, season: session.season, session: session.session, sessionKey: session.sessionKey, event: session.event, date: session.date ?? null, players, fetchedAt: null });
        added += players.length;
        continue;
      }
      const have = new Set(out[at].players.map((player) => player.url));
      for (const player of players) if (!have.has(player.url)) { out[at].players.push(player); have.add(player.url); added += 1; }
    }
  }
  return { items: out, added };
}

/** Keeps every ok.ru video on one page: the items with the copies of a shared video removed from
 *  the pages it does not belong to, and how many copies were removed. */
export async function resolveSharedVideos(items, { titleOf = (id) => get(`https://ok.ru/videoembed/${id}?nochat=1`), owners = {}, log = () => {} } = {}) {
  const idOf = (player) => (String(player?.url || '').match(/ok\.ru\/videoembed\/(\d+)/) || [])[1];
  const claims = new Map();
  for (const item of items) {
    for (const player of item.players || []) {
      const id = idOf(player);
      if (!id) continue;
      if (!claims.has(id)) claims.set(id, new Map());
      const pages = claims.get(id);
      if (!pages.has(item.slug)) pages.set(item.slug, { id, slug: item.slug, event: item.event, season: item.season });
    }
  }
  const owner = new Map();
  for (const [id, pages] of claims) {
    if (pages.size < 2) continue;
    const list = [...pages.values()];
    let title = '';
    try { title = okruTitle(await titleOf(id)); } catch { /* ok.ru having a bad day is no reason to fail the run */ }
    const found = sharedVideoOwner(list, title, owners);
    owner.set(id, found);
    const shown = title || 'untitled';
    log(found
      ? `shared video ${id} ("${shown}") stays on ${found.slug}: ${found.why}`
      : `shared video ${id} ("${shown}") is carried by ${list.map((claim) => claim.slug).join(', ')} and belongs to none of them that can be told — dropped; name its page in scripts/okru-shared-owners.json`);
  }
  if (!owner.size) return { items, dropped: 0 };
  let dropped = 0;
  const kept = items.map((item) => {
    const players = (item.players || []).filter((player) => { const id = idOf(player); return !id || !owner.has(id) || owner.get(id)?.slug === item.slug; });
    dropped += (item.players || []).length - players.length;
    return players.length === (item.players || []).length ? item : { ...item, players };
  });
  return { items: kept, dropped };
}

async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const named = argv.flatMap((arg, index) => (arg === '--slug' ? [argv[index + 1]] : []));
  const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { items: [] };
  const previous = new Map();
  for (const item of (existing.items || [])) {
    const list = previous.get(item.slug) || [];
    list.push(item);
    previous.set(item.slug, list);
  }

  if (args.has('--health')) {
    /* Report (and optionally prune) players that ok.ru has taken down. */
    const prune = args.has('--prune');
    const pruned = new Set();
    /* One id is asked about once, however many players carry it. */
    const targets = new Map();
    for (const item of (existing.items || [])) for (const player of item.players || []) if (/ok\.ru/.test(player.url)) targets.set(player.url, { item, player });
    const queue = [...targets.values()];
    /* ok.ru answers a burst with its login flow instead of the page, so the requests are spaced
       out whatever the number of workers. */
    const workers = Math.max(1, Number(process.env.REPLAYS_HEALTH_WORKERS || 2));
    const spacing = Math.max(0, Number(process.env.REPLAYS_HEALTH_SPACING_MS || 900));
    let checked = 0;
    let dead = 0;
    let unknown = 0;
    const unknownUrls = [];
    let next = 0;
    let slot = Date.now();
    const worker = async () => {
      while (next < queue.length) {
        const { item, player } = queue[next++];
        const wait = slot - Date.now();
        slot = Math.max(Date.now(), slot) + spacing;
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        checked += 1;
        const state = await okEmbedAlive(player.url);
        if (state === 'dead') {
          dead += 1;
          pruned.add(player.url);
          console.log(`  dead  ${item.season} ${item.event} ${item.session}  ${player.provider}  ${player.url}`);
        } else if (state === 'unknown') {
          unknown += 1;
          unknownUrls.push(player.url);
        }
        if (checked % 25 === 0) process.stdout.write(`\r  ${checked}/${queue.length} checked, ${dead} dead, ${unknown} not answered   `);
      }
    };
    await Promise.all(Array.from({ length: workers }, worker));
    if (queue.length) process.stdout.write('\n');
    console.log(`health: ${queue.length} ok.ru players, ${dead} dead, ${unknown} not answered`);
    for (const url of unknownUrls) console.log(`  unknown  ${url}`);
    if (prune) {
      for (const item of (existing.items || [])) item.players = (item.players || []).filter((player) => !pruned.has(player.url));
      existing.generatedAt = new Date().toISOString();
      existing.withPlayers = (existing.items || []).filter((item) => item.players.length).length;
      writeFileSync(OUT, JSON.stringify(existing) + '\n');
      writeBrowserIndex(existing.items || []);
      /* A recovered player that has died is dropped from the recovery file too, or the next run
         would put it back. */
      if (pruned.size) {
        const recovered = readRecovered();
        for (const [slug, sessions] of Object.entries(recovered)) {
          const kept = sessions.map((session) => ({ ...session, players: (session.players || []).filter((player) => !pruned.has(player.url)) })).filter((session) => session.players.length);
          if (kept.length) recovered[slug] = kept; else delete recovered[slug];
        }
        writeRecovered(recovered);
      }
    }
    console.log(`health: ${checked} ok.ru player(s) checked, ${dead} dead${prune ? ' and pruned' : ' (report only)'}`);
    return;
  }

  if (args.has('--relabel')) {
    let changed = 0;
    for (const item of (existing.items || [])) {
      for (const player of item.players || []) {
        // "Part 2" (or "Sky Sports · Part 2") names the part, not a broadcaster: leave it be.
        const next = /(?:^|\s·\s)Part\s\d{1,2}$/.test(String(player.provider || '')) ? player.provider : normalizeProvider(player.provider);
        if (next !== player.provider) { player.provider = next; changed += 1; }
      }
    }
    existing.generatedAt = new Date().toISOString();
    writeFileSync(OUT, JSON.stringify(existing) + '\n');
    writeBrowserIndex(existing.items || []);
    console.log(`relabelled ${changed} provider name(s)`);
    return;
  }

  if (args.has('--resolve-shared')) {
    const { items, dropped } = await resolveSharedVideos(existing.items || [], { owners: readSharedOwners(), log: console.log });
    existing.generatedAt = new Date().toISOString();
    existing.items = items;
    existing.count = items.length;
    existing.withPlayers = items.filter((item) => item.players.length).length;
    writeFileSync(OUT, JSON.stringify(existing) + '\n');
    writeBrowserIndex(items);
    console.log(`shared videos resolved: ${dropped} copy/copies removed; ${existing.count} sessions, ${existing.withPlayers} with players`);
    return;
  }

  console.log('fetching sitemap…');
  const xml = await get(SITEMAP);
  const slugs = [...new Set([...slugsFromSitemap(xml), ...named])];
  console.log(`sitemap: ${slugs.length} replay pages`);
  if (!slugs.length) throw new Error('Sitemap yielded no replay sessions; retaining existing index');

  const now = new Date().toISOString();
  /* One post per slug. Until a post is fetched it is one session: what its slug says. */
  const knownItems = (slug, base) => (previous.get(slug) || []).map((item) => ({
    ...base,
    season: base.season ?? item.season ?? null,
    // A session a Formula 1 slug names is re-read from it; one that came from a caption is kept,
    // with the day the caption gave it. A named page whose slug carries no day keeps its page's.
    ...(base.series === 'f1' && base.named ? { date: base.date || base.numericDate || item.date || null } : { session: item.session, sessionKey: item.sessionKey, date: item.date }),
    players: item.players || [],
    fetchedAt: item.fetchedAt || null,
  }));
  const posts = slugs.map((slug) => {
    const base = metaFromSlug(slug);
    const known = previous.get(slug) || [];
    return { slug, base, items: known.length ? knownItems(slug, base) : null, fetchedAt: known[0]?.fetchedAt || null };
  });

  // Retain previously indexed sessions if the source sitemap temporarily drops them.
  const indexed = new Set(slugs);
  for (const [slug, items] of previous) if (!indexed.has(slug)) posts.push({ slug, base: metaFromSlug(slug), items: knownItems(slug, metaFromSlug(slug)), fetchedAt: items[0]?.fetchedAt || null });

  let fetched = 0;
  if (!args.has('--sitemap-only')) {
    const fetchAll = args.has('--all');
    const pending = posts
      .filter((post) => {
        if (named.length) return named.includes(post.slug);
        if (fetchAll) return true;
        if (!post.fetchedAt) return true;
        const age = Date.now() - Date.parse(post.base.date || '');
        return Number.isFinite(age) && age >= -86400000 && age < 30 * 86400000 && Date.now() - Date.parse(post.fetchedAt) > 12 * 3600000;
      })
      .sort((a, b) => String(b.base.date || '').localeCompare(String(a.base.date || '')))
      .slice(0, MAX_PAGES_PER_RUN);
    console.log(`pages to fetch: ${pending.length}${!named.length && pending.length === MAX_PAGES_PER_RUN ? ' (capped, re-run for more)' : ''}`);
    for (const slug of named) if (!posts.some((post) => post.slug === slug)) console.warn(`  not a replay page in the sitemap: ${slug}`);
    for (const post of pending) {
      try {
        const html = await get(BASE + post.slug);
        post.items = itemsFromPlayers(post.base, playersFromPage(html), new Date().toISOString(), pageDate(html));
        fetched++;
        const found = post.items.reduce((sum, item) => sum + item.players.length, 0);
        process.stdout.write(`\r  ${fetched}/${pending.length} ${post.base.date || ''} ${post.base.series} ${post.base.event} ${found} player(s)          `);
      } catch (error) {
        process.stdout.write(`\r  ${fetched}/${pending.length} failed ${post.slug.slice(0, 40)} (${error.message})          \n`);
      }
      await sleep(DELAY_MS);
    }
    if (pending.length) process.stdout.write('\n');
  }

  // A page that never said which season it belongs to is left out, and looked at again next run.
  const crawled = posts.flatMap((post) => post.items || itemsFromPlayers(post.base, [], post.fetchedAt)).filter((item) => Number.isInteger(item.season));
  /* Rounds the source stopped embedding but ok.ru still serves come back first, so a video two
     pages carry is judged with every player the index has. */
  const recovered = mergeRecovered(crawled, readRecovered());
  if (recovered.added) console.log(`recovered ok.ru players: ${recovered.added}`);
  /* A video two pages carry is kept on the page it is really of. */
  const items = (await resolveSharedVideos(recovered.items, { owners: readSharedOwners(), log: console.log })).items;
  const seasons = [...new Set(items.map((item) => item.season).filter(Boolean))].sort((a, b) => b - a);
  const series = [...new Set(items.map((item) => item.series).filter(Boolean))].sort();
  items.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || a.slug.localeCompare(b.slug) || a.session.localeCompare(b.session));
  const payload = {
    generatedAt: now,
    source: 'https://fullraces.com',
    seasons,
    series,
    count: items.length,
    withPlayers: items.filter((item) => item.players.length).length,
    items
  };
  mkdirSync(dirname(OUT), { recursive: true });
  await refreshRacingLap();
  writeBrowserIndex(items);
  writeFileSync(OUT, JSON.stringify(payload) + '\n');
  console.log(`wrote ${OUT}`);
  console.log(`sessions: ${payload.count} | with players: ${payload.withPlayers} | seasons: ${seasons.join(', ')}`);
  console.log(`categories: ${series.join(', ')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('replay index failed:', error.message);
    // Never break a build because a third-party site had a bad day: keep the committed file.
    process.exit(existsSync(OUT) ? 0 : 1);
  });
}
