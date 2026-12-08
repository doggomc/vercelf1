/**
 * Finds the ok.ru players of a session the bundled replay index does not know yet.
 *
 * fullraces.com publishes one page per session and embeds ok.ru players on it, but it sends no
 * CORS header and its edge refuses non-browser TLS fingerprints, so a page cannot read it
 * directly. The public Jina reader fetches it on our behalf and answers with a permissive CORS
 * header. Whatever it returns is untrusted: only ok.ru embed ids survive `safeSource`, and the
 * result is cached so a session costs at most one sitemap read and one page read per day.
 *
 * The lookup is an enhancement, never a dependency: when the reader is slow or down the caller
 * keeps the sources it already has (RacingLap), exactly as before.
 */
import { safeSource, type Event, type Session } from './replays-feed';

export type OkruPlayer = { label: string; url: string };

const READER = 'https://r.jina.ai/';
const SITEMAP = 'https://fullraces.com/sitemap-publ.xml';
const CACHE_KEY = 'freef1-okru-detect-v1';
const REQUEST_TIMEOUT_MS = 8000;
const MAX_ANSWER_BYTES = 1_500_000;
const SITEMAP_TTL_MS = 60 * 60_000;
const FOUND_TTL_MS = 24 * 3600_000;
const EMPTY_TTL_MS = 30 * 60_000;
const MAX_CACHED_PAGES = 80;

/* How each of our session keys starts a fullraces slug. The season has to follow the prefix, so
   "sprint" never claims "sprint-qualifying". */
const PREFIXES: Record<string, string[]> = {
  fp1: ['1st-practice', 'practice-1'], fp2: ['2nd-practice', 'practice-2'], fp3: ['3rd-practice', 'practice-3'],
  'sprint-qualifying': ['sprint-qualifying', 'sprint-shootout', 'spint-qualifying'],
  sprint: ['sprint'], qualifying: ['qualifying'], race: ['race']
};
const MONTHS: Record<string, number> = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
const DAY_MS = 86_400_000;

/** The F1 slugs in a fullraces sitemap, whatever the reader made of its markup. A session finds its
    own page by prefix and date, so shows and press conferences stay in the list harmlessly. */
export function fullRacesSlugs(text: string): string[] {
  const out = new Set<string>();
  for (const match of text.matchAll(/fullraces\.com\/([a-z0-9][a-z0-9-]{4,160})/g)) {
    if (/-f1-\d{4}-/.test(match[1])) out.add(match[1]);
  }
  return [...out];
}

function slugDay(slug: string): number | null {
  const match = slug.match(/-([a-z]+)-(\d{1,2})-(\d{4})(?:$|-)/);
  const month = match && MONTHS[match[1]];
  if (month === undefined) return null;
  const time = Date.parse(`${match![3]}-${String(month + 1).padStart(2, '0')}-${match![2].padStart(2, '0')}T00:00:00Z`);
  return Number.isFinite(time) ? Math.round(time / DAY_MS) : null;
}

/** The one slug that belongs to a session: its prefix, its season and a date within a day of it. */
export function slugForSession(slugs: string[], season: number, sessionKey: string, startsAt: string): string | null {
  const prefixes = Object.hasOwn(PREFIXES, sessionKey) ? PREFIXES[sessionKey] : null;
  const time = Date.parse(startsAt);
  if (!prefixes || !Number.isFinite(time)) return null;
  const day = Math.round(time / DAY_MS);
  let best: string | null = null, bestDelta = 9, bestLength = 0;
  for (const slug of slugs) {
    if (!prefixes.some(prefix => slug.startsWith(`${prefix}-f1-${season}-`))) continue;
    const date = slugDay(slug);
    if (date === null) continue;
    const delta = Math.abs(date - day);
    if (delta > 1 || (delta === bestDelta && best && slug.length >= bestLength)) continue;
    best = slug; bestDelta = delta; bestLength = slug.length;
  }
  return best;
}

const BRANDS = ['F1TV', 'SkySports', 'Sky Sports', 'Sky', 'Viaplay', 'DAZN', 'ESPN', 'TSN', 'Canal+', 'Ziggo', 'ORF', 'RTL', 'Movistar', 'ServusTV', 'Sport1', 'SRF', 'V Sport', 'Viasat', 'Now TV', 'Optus', 'Fox Sports'];
/* The caption above a player reads "<strong>OK - F1TV</strong>", so keep the broadcaster and the
   resolution when one is stated; anything unrecognised becomes "OK.ru". */
function normalizeProvider(raw: string): string {
  const label = raw.replace(/&nbsp;/gi, ' ').replace(/^OK\s*[-–—:]?\s*/i, '').replace(/\s*[-–—:]\s*OK\s*$/i, '').replace(/^\.RU\s*/i, '').replace(/^[-–—:.\s]+/, '').replace(/[-–—:.\s]+$/, '').replace(/\s+/g, ' ').trim();
  const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9+]/g, '');
  const brand = BRANDS.find(name => squash(label).includes(squash(name)));
  const quality = (label.match(/\b(2160p|1440p|1080p|720p|540p|480p)\b/i) || [])[1];
  if (brand) return quality ? `${brand} ${quality.toLowerCase()}` : brand;
  return quality ? `OK.ru ${quality.toLowerCase()}` : 'OK.ru';
}

function providerFromCaption(before: string): string {
  const strongs = [...before.matchAll(/<strong[^>]*>([\s\S]{1,80}?)<\/strong>/gi)];
  if (!strongs.length) return '';
  return normalizeProvider(strongs[strongs.length - 1][1].replace(/<[^>]*>/g, ' '));
}

/* ok.ru videos that fullraces pasted onto the page of another race as well: the 2018 Italian Grand
   Prix race sits on the 2018 Singapore page, the 2020 Belgian Grand Prix race on the 2020 Italian
   page. The crawl keeps such a video only on the page that owns it (scripts/fetch-replays.mjs);
   a page read here cannot tell the owner from the borrower, so it is never offered. */
const BORROWED = new Set(['3579919206945', '2607898888941']);
const isBorrowed = (url: string) => BORROWED.has(new URL(url).pathname.split('/').pop() || '');

/** Every ok.ru embed of a fullraces page, in page order, labelled by the caption above it. */
export function okruPlayersFromPage(html: string): OkruPlayer[] {
  const players: OkruPlayer[] = [], seen = new Set<string>();
  for (const match of html.matchAll(/<(?:iframe[^>]*?src|a[^>]*?href)=["']([^"']+)["']/gi)) {
    const raw = match[1].trim().replace(/&amp;/gi, '&');
    const url = safeSource(raw.startsWith('//') ? `https:${raw}` : raw);
    if (!url || new URL(url).hostname !== 'ok.ru' || seen.has(url) || isBorrowed(url)) continue;
    seen.add(url);
    players.push({ label: providerFromCaption(html.slice(Math.max(0, match.index - 700), match.index)) || 'OK.ru', url });
  }
  return players;
}

type Stored = { sitemap?: { at: number; slugs: string[] }; pages?: Record<string, { at: number; players: OkruPlayer[] }> };
const storage = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
function readStore(): Stored {
  try {
    const raw = storage()?.getItem(CACHE_KEY);
    const value = raw ? JSON.parse(raw) : null;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Stored : {};
  } catch { return {}; }
}
function writeStore(store: Stored): void {
  // Keep the store small: the oldest pages leave first.
  const pages = Object.entries(store.pages || {}).sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0, MAX_CACHED_PAGES);
  try { storage()?.setItem(CACHE_KEY, JSON.stringify({ ...store, pages: Object.fromEntries(pages) })); } catch { /* Storage is optional. */ }
}
/* Whatever is in storage was written by a script we do not control, so it is validated again. */
function trustedPlayers(value: unknown): OkruPlayer[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap(player => {
    const url = typeof player?.url === 'string' ? safeSource(player.url) : null;
    return url && new URL(url).hostname === 'ok.ru' && !isBorrowed(url) ? [{ label: String(player.label || 'OK.ru').slice(0, 80), url }] : [];
  });
}
const fresh = (at: unknown, ttl: number) => typeof at === 'number' && Number.isFinite(at) && Date.now() - at >= 0 && Date.now() - at < ttl;
const isSlug = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{4,160}$/.test(value);

async function read(url: string, html: boolean, signal?: AbortSignal): Promise<string> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(READER + url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', headers: html ? { 'X-Return-Format': 'html' } : {} });
    if (!response.ok) throw new Error('Replay reader unavailable');
    const text = await response.text();
    if (text.length > MAX_ANSWER_BYTES) throw new Error('Replay reader answer too large');
    return text;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

async function playersOf(slug: string, store: Stored, signal?: AbortSignal): Promise<OkruPlayer[]> {
  const cached = store.pages?.[slug];
  if (cached && fresh(cached.at, cached.players?.length ? FOUND_TTL_MS : EMPTY_TTL_MS)) return trustedPlayers(cached.players);
  const players = okruPlayersFromPage(await read(`https://fullraces.com/${slug}`, true, signal));
  store.pages = { ...store.pages, [slug]: { at: Date.now(), players } };
  writeStore(store);
  return players;
}

/**
 * The ok.ru players fullraces publishes for a session, or an empty list when it has none.
 * Returns immediately for anything that is not an F1 session, so nothing is fetched for it.
 */
export async function detectOkru(event: Event, session: Session, signal?: AbortSignal): Promise<OkruPlayer[]> {
  if (event.series !== 'f1' || !Object.hasOwn(PREFIXES, session.key) || signal?.aborted) return [];
  const store = readStore();
  let slugs: string[];
  if (store.sitemap && fresh(store.sitemap.at, SITEMAP_TTL_MS) && Array.isArray(store.sitemap.slugs)) slugs = store.sitemap.slugs.filter(isSlug);
  else {
    slugs = fullRacesSlugs(await read(SITEMAP, false, signal));
    if (slugs.length < 20) throw new Error('Replay sitemap unavailable');
    store.sitemap = { at: Date.now(), slugs };
    writeStore(store);
  }
  // The slug is resolved against the sitemap every time, so a page that moved is picked up with it.
  const slug = slugForSession(slugs, event.season, session.key, session.startsAt);
  return slug ? playersOf(slug, store, signal) : [];
}
