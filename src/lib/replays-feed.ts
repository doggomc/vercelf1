import { loadSchedules, scheduleFor, SEASONS } from '../data/schedules';
import { REPLAY_ROUNDS, type ReplayRound } from '../data/replay-rounds';
/* Every series the replay archive lists. `general` is F1 Academy, the name RacingLap gives it. */
export type Series = 'f1' | 'f2' | 'f3' | 'supercup' | 'general' | 'nascar' | 'indycar' | 'motogp' | 'formulae' | 'wrc' | 'wsbk' | 'dtm';
export type Session = { key: string; name: string; startsAt: string; replay: { id: string; publishedAt: string; sources: { label: string; url: string }[] } };
export type Event = { id: string; title: string; series: Series; season: number; round: number; circuit: string; country: string; sessions: Session[] };
export type Weekend = { season: number; round: number; circuit: string; country: string; events: Event[] };
export const seriesNames: Record<Series, string> = { f1: 'F1', f2: 'F2', f3: 'F3', supercup: 'Supercup', general: 'F1 Academy', nascar: 'NASCAR', indycar: 'IndyCar', motogp: 'MotoGP', formulae: 'Formula E', wrc: 'WRC', wsbk: 'WSBK', dtm: 'DTM' };
/** The order every switcher lists the series in: F1, the series that share its weekends, then the rest. */
export const SERIES_ORDER: Series[] = ['f1', 'f2', 'f3', 'general', 'supercup', 'nascar', 'indycar', 'motogp', 'formulae', 'wrc', 'wsbk', 'dtm'];
const flags: Record<string, string> = { Brazil:'br', Mexico:'mx', 'United States':'us', Singapore:'sg', Malaysia:'my', Azerbaijan:'az', Spain:'es', Italy:'it', Australia:'au', China:'cn', Japan:'jp', Bahrain:'bh', 'Saudi Arabia':'sa', Monaco:'mc', Canada:'ca', Austria:'at', 'United Kingdom':'gb', Belgium:'be', Hungary:'hu', Netherlands:'nl', Qatar:'qa', 'United Arab Emirates':'ae', Russia:'ru', France:'fr', Germany:'de', Portugal:'pt', Turkey:'tr' };
export function weekendTitle(w: Weekend): string {
  const preferred = w.events.find(e => e.series === 'f1') || w.events[0];
  return preferred?.title?.replace(/^(?:Formula [123]|F1 Academy|Porsche Supercup)\s+/i, '') || w.circuit || `${w.country} Grand Prix`;
}
export const flagFor = (country: string): string => flags[country] || '';
export function groupWeekends(events: Event[]): Weekend[] {
  const groups = new Map<string, Weekend>();
  for (const e of events) {
    if (!e || !seriesNames[e.series] || !Number.isFinite(e.season) || !Number.isFinite(e.round) || !Array.isArray(e.sessions)) continue;
    const sessions = e.sessions.filter(s => s && typeof s.key === 'string' && typeof s.name === 'string' && s.replay && Array.isArray(s.replay.sources) && s.replay.sources.some(source => safeSource(source.url)));
    if (!sessions.length) continue;
    // The rounds of the calendar share a weekend whatever series they hold; a weekend of its own
    // belongs to one series, so two series that race on the same day stay two weekends.
    const key = `${e.season}:${e.round}:${String(e.circuit).toLowerCase()}${CALENDAR_SERIES.includes(e.series) && e.country !== '' ? '' : `:${e.series}`}`;
    if (!groups.has(key)) groups.set(key, { season:e.season, round:e.round, circuit:e.circuit, country:e.country, events:[] });
    groups.get(key)!.events.push({ ...e, sessions });
  }
  // Newest season first. Within it the Grand Prix weekends come first, newest round first; what is
  // not a round of the calendar — a test, a series that races elsewhere — follows.
  return [...groups.values()].sort((a,b) => b.season-a.season || Number(onCalendar(b))-Number(onCalendar(a)) || b.round-a.round);
}
const FILEMOON_HOSTS = new Set(['filemoon.to', 'filemoon.sx', 'bysesukior.com', 'bysesayeveum.com']);
const VK_HOSTS = new Set(['vkvideo.ru', 'vk.com']);
/* vk.com serves the old embed page, which no longer plays; the same video plays from vkvideo.ru. */
const VK_EMBED_HOST = 'vkvideo.ru';
const VK_PARAMS = new Set(['oid', 'id', 'hash', 'hd']);
export function safeSource(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return null;
    if (u.hostname === 'ok.ru' && /^\/videoembed\/\d{1,30}$/.test(u.pathname)) {
      const clean = new URL(`https://ok.ru${u.pathname}`);
      clean.searchParams.set('nochat', '1');
      return clean.href;
    }
    if (u.hostname === 'weellz.live' && u.pathname === '/replay' && [...u.searchParams.keys()].length === 1 && /^[\w-]{1,120}$/.test(u.searchParams.get('id') || '')) return u.href;
    if (FILEMOON_HOSTS.has(u.hostname)) {
      const id = u.pathname.match(/^\/e\/([a-z0-9]{8,20})(?:\/[^/]*)?$/)?.[1];
      if (id) return `https://${u.hostname}/e/${id}`;
    }
    if (VK_HOSTS.has(u.hostname) && u.pathname === '/video_ext.php') {
      const oid = u.searchParams.get('oid') || '';
      const id = u.searchParams.get('id') || '';
      const hash = u.searchParams.get('hash') || '';
      const hd = u.searchParams.get('hd') || '';
      if ([...u.searchParams.keys()].some((key) => !VK_PARAMS.has(key))) return null;
      if (!/^-?\d{1,20}$/.test(oid) || !/^\d{1,20}$/.test(id)) return null;
      if (hash && !/^[a-f0-9]{8,40}$/i.test(hash)) return null;
      if (hd && !/^\d{1,2}$/.test(hd)) return null;
      const clean = new URL(`https://${VK_EMBED_HOST}/video_ext.php`);
      clean.searchParams.set('oid', oid);
      clean.searchParams.set('id', id);
      if (hash) clean.searchParams.set('hash', hash);
      if (hd) clean.searchParams.set('hd', hd);
      return clean.href;
    }
    return null;
  } catch { return null; }
}

/* What the script writes into replays-browser.json. The series is checked here, not trusted. */
type FullRacesItem = { slug: string; series: string; season: number; sessionKey: string; session?: string; event: string; date: string | null; players: { provider: string; url: string }[] };
const SESSION_NAMES: Record<string, string> = {
  fp1: 'Practice 1', fp2: 'Practice 2', fp3: 'Practice 3', 'sprint-qualifying': 'Sprint Qualifying', sprint: 'Sprint', qualifying: 'Qualifying', race: 'Race',
  practice: 'Practice', feature: 'Feature Race', 'race-1': 'Race 1', 'race-2': 'Race 2', 'race-3': 'Race 3',
};
/* The series that race on a Formula 1 weekend: their posts are placed on the F1 calendar, so they
   share its weekend card. Everything else is a weekend of its own. */
export const CALENDAR_SERIES: Series[] = ['f1', 'f2', 'f3', 'general', 'supercup'];
/** True for a weekend that sits on a round of the Formula 1 calendar — the round names its
 *  country — whatever series it holds. */
export const onCalendar = (w: Weekend) => w.events.some(e => CALENDAR_SERIES.includes(e.series) && e.country !== '');
/* What Formula 1 publishes around its sessions: the shows of a race weekend and the test days
   between rounds. They follow the race in a weekend's list. The script that builds the index has
   its own table of the same keys; tests/replay-index.test.ts keeps the two in step. */
export const F1_EXTRA_SESSIONS = ['pre-race-show', 'pre-race', 'grand-prix-sunday', 'post-race-show', 'wrap-up-show', 'f1-show', 'paddock-uncut', 'drivers-press-conference', 'team-principals-press-conference', 'teds-qualifying-notebook', 'teds-notebook', 'barcelona-shakedown', 'barcelona-shakedown-1', 'barcelona-shakedown-2', 'barcelona-shakedown-3', 'barcelona-shakedown-4', 'session', 'morning-session', 'evening-session'];
/* Words that say nothing about which round a post is: "Grand Prix", the series, the kind of page. */
const STOP_WORDS = new Set(['grand', 'gp', 'formula', 'f1', 'f2', 'f3', 'the', 'of', 'race', 'replay', 'full', 'one', '1', '2', '3', 'championship', 'world', 'series', 'international', 'circuit', 'autodromo', 'arena', 'park', 'ring', 'speedway', 'raceway', 'airfield', 'street', 'test', 'testing', 'day', 'season', 'review', 'show', 'and', 'at', 'de', 'do', 'da', 'united']);
/* The same place under two names, so "Spain Grand Prix" finds the Spanish Grand Prix. */
const ALIASES: Record<string, string> = {
  spanish: 'spain', french: 'france', british: 'britain', dutch: 'netherlands', holland: 'netherlands', italian: 'italy', german: 'germany',
  russian: 'russia', portuguese: 'portugal', turkish: 'turkey', hungarian: 'hungary', belgian: 'belgium', japanese: 'japan', chinese: 'china',
  canadian: 'canada', australian: 'australia', austrian: 'austria', brazilian: 'brazil', mexican: 'mexico', malaysian: 'malaysia', indian: 'india',
  korean: 'korea', european: 'europe', american: 'america', americas: 'america', arabian: 'arabia', arab: 'arabia', emirates: 'arabia', usa: 'united states',
  monte: 'monaco', silverstone: 'britain',
};
const words = (text: string): string[] => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
  .flatMap(word => (Object.hasOwn(ALIASES, word) ? ALIASES[word].split(' ') : [word])).filter(word => word && !STOP_WORDS.has(word));
const sameWord = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));
/** How many of the words that name a post name a round. */
const nameScore = (a: string, b: string) => words(a).filter(word => words(b).some(other => sameWord(word, other))).length;
/** The round a post belongs to: the one held within five days of any of its sessions. A post that
 *  carries no date at all is placed by name, and only when a single round fits it. A post that
 *  does carry a date is never placed by name: a test at Bahrain is not the Bahrain Grand Prix. */
function matchRound(rounds: ReplayRound[], title: string, dates: string[]): ReplayRound | null {
  if (!rounds.length) return null;
  const times = dates.map(date => Date.parse(`${date}T12:00:00Z`)).filter(Number.isFinite);
  if (times.length) {
    let best: ReplayRound | null = null, bestDelta = Infinity;
    for (const round of rounds) {
      const time = Date.parse(`${round.date}T12:00:00Z`);
      if (!Number.isFinite(time)) continue;
      const delta = Math.min(...times.map(value => Math.abs(value - time)));
      if (delta < bestDelta) { best = round; bestDelta = delta; }
    }
    return best && bestDelta <= 5 * 86400000 ? best : null;
  }
  const scored = rounds.map(round => ({ round, score: nameScore(title, round.name) })).sort((a, b) => b.score - a.score);
  return scored[0] && scored[0].score > 0 && (!scored[1] || scored[0].score > scored[1].score) ? scored[0].round : null;
}
const countryName = (country: string) => (country === 'USA' ? 'United States' : country === 'UK' ? 'United Kingdom' : country === 'UAE' ? 'United Arab Emirates' : country);
/** The rounds of a season: its own calendar for the seasons the site shows, the baked table for
 *  the seasons it has finished. */
const roundsFor = (season: number): ReplayRound[] => {
  const schedule = scheduleFor(season);
  if (schedule.length) return schedule.map(event => ({ round: event.round, name: event.name, locality: event.locality, country: countryName(event.country), date: event.sessions.find(session => session.slug === 'race')?.start.slice(0, 10) ?? '' }));
  return Object.hasOwn(REPLAY_ROUNDS, season) ? REPLAY_ROUNDS[season] : [];
};
const isSeries = (value: unknown): value is Series => typeof value === 'string' && Object.hasOwn(seriesNames, value);
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`));
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (date: string) => `${MONTH_NAMES[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`;
/* A post is one page: one session for most of them, a whole weekend for the rest. */
type Post = { series: Series; season: number; title: string; dates: string[]; sessions: Array<{ key: string; name: string; date: string; slug: string; players: { label: string; url: string }[] }> };

/** Convert the committed FullRaces index to the existing replay cockpit model. */
const FEED_RANK: Record<string, number> = { 'ok.ru': 0, 'vkvideo.ru': 1, 'weellz.live': 3 };
const feedRank = (url: string) => { const host = new URL(url).hostname; return host in FEED_RANK ? FEED_RANK[host] : 2; };

export function fullRacesEvents(items: FullRacesItem[]): Event[] {
  const posts = new Map<string, Post>();
  for (const item of items) {
    if (!item || !isSeries(item.series) || !/^[a-z0-9-]{5,180}$/.test(item.slug) || !Number.isInteger(item.season) || item.season < 2000 || item.season > 2100 || !Array.isArray(item.players)) continue;
    // Formula 1 publishes what its slug names; the other series publish whatever their page names.
    const key = typeof item.sessionKey === 'string' ? item.sessionKey : '';
    if (!key || (item.series === 'f1' ? sessionRank('f1', key) > 98 && !F1_EXTRA_SESSIONS.includes(key) : !/^[a-z0-9][a-z0-9-]{0,23}$/.test(key))) continue;
    const players = item.players.flatMap(p => { const url = safeSource(p?.url); return url ? [{ label: String(p.provider || 'OK.ru').slice(0, 80), url }] : []; });
    // The feed that leads is the one whose host the visitor is least likely to be warned about:
    // ok.ru, then VK Video, then FileMoon, whose player loads a domain Google lists as dangerous.
    players.sort((a, b) => feedRank(a.url) - feedRank(b.url));
    const title = String(item.event || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!players.length || !title) continue;
    const date = isDate(item.date) ? item.date : '';
    if (!posts.has(item.slug)) posts.set(item.slug, { series: item.series, season: item.season, title, dates: [], sessions: [] });
    const post = posts.get(item.slug)!;
    if (date && !post.dates.includes(date)) post.dates.push(date);
    post.sessions.push({ key, name: typeof item.session === 'string' && item.session.trim() && item.session.length <= 40 ? item.session.trim() : own(SESSION_NAMES, key) ?? key, date, slug: item.slug, players });
  }

  const events = new Map<string, Event>();
  const loose = new Map<string, Post[]>();
  const addSession = (event: Event, session: Post['sessions'][number]) => {
    const previous = event.sessions.find(s => s.key === session.key);
    if (previous) {
      for (const p of session.players) if (!previous.replay.sources.some(x => x.url === p.url)) previous.replay.sources.push(p);
      // A page that carries no date takes the day of the page it shares its session with.
      if (!previous.startsAt && session.date) { previous.startsAt = session.date; previous.replay.publishedAt = session.date; }
      return;
    }
    event.sessions.push({ key: session.key, name: session.name, startsAt: session.date, replay: { id: session.slug, publishedAt: session.date, sources: [...session.players] } });
  };
  for (const post of posts.values()) {
    const round = CALENDAR_SERIES.includes(post.series) ? matchRound(roundsFor(post.season), post.title, post.dates) : null;
    if (round) {
      // F1 keeps the id the cockpit links use; a support series gets one of its own on the same weekend.
      const id = post.series === 'f1' ? `fullraces-${post.season}-${round.round}` : `fullraces-${post.series}-${post.season}-${round.round}`;
      if (!events.has(id)) events.set(id, { id, title: round.name, series: post.series, season: post.season, round: round.round, circuit: round.locality, country: round.country, sessions: [] });
      for (const session of post.sessions) addSession(events.get(id)!, session);
    } else {
      // A weekend of its own: a series that does not share the F1 calendar, or a page that is not
      // part of a Grand Prix (a test, a season review).
      const key = `${post.series}:${post.season}`;
      if (!loose.has(key)) loose.set(key, []);
      loose.get(key)!.push(post);
    }
  }
  const firstDate = (posts: Post[]) => posts.flatMap(post => post.dates).sort()[0] || '';
  for (const [key, group] of loose) {
    const [series, season] = [key.split(':')[0] as Series, Number(key.split(':')[1])];
    // Pages that name the same event within ten days of each other are one weekend: the sessions of
    // a Grand Prix published one page each, the days of a test, a double-header's two races. The same
    // name months apart is two rounds that happen to share it (two NASCAR races called Cook Out 400).
    const weekends: Post[][] = [];
    for (const post of group) {
      const start = firstDate([post]);
      const home = weekends.find(posts => {
        if (posts[0].title.toLowerCase() !== post.title.toLowerCase()) return false;
        const began = firstDate(posts);
        return !start || !began || Math.abs(Date.parse(start) - Date.parse(began)) <= 10 * 86400000;
      });
      if (home) home.push(post); else weekends.push([post]);
    }
    const ordered = weekends.sort((a, b) => (firstDate(a) || '9999').localeCompare(firstDate(b) || '9999') || a[0].title.localeCompare(b[0].title));
    // A calendar series that could not be placed starts after the calendar's last round.
    const base = CALENDAR_SERIES.includes(series) ? Math.max(0, ...roundsFor(season).map(round => round.round)) : 0;
    ordered.forEach((posts, index) => {
      const start = firstDate(posts);
      const event: Event = { id: `fullraces-${series}-${season}-${base + index + 1}`, title: posts[0].title, series, season, round: base + index + 1, circuit: start ? shortDate(start) : seriesNames[series], country: '', sessions: [] };
      // Two pages that carry the same session on different days are two sessions — the two races of
      // a double-header — not two copies of one.
      const days = new Map<string, Set<string>>();
      for (const post of posts) for (const session of post.sessions) {
        if (!days.has(session.key)) days.set(session.key, new Set());
        if (session.date) days.get(session.key)!.add(session.date);
      }
      const seen = new Map<string, number>();
      const sessions = posts.flatMap(post => post.sessions).sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key)).map(session => {
        if ((days.get(session.key)?.size || 0) < 2) return session;
        const n = (seen.get(session.key) || 0) + 1;
        seen.set(session.key, n);
        return { ...session, key: `${session.key}-${n}`, name: `${session.name} ${n}` };
      });
      for (const session of sessions) addSession(event, session);
      events.set(event.id, event);
    });
  }
  // Known sessions in the order they happen; everything else — a rally's days, a weekend's shows —
  // by the day it was held.
  for (const event of events.values()) event.sessions.sort((a, b) => sessionRank(event.series, a.key) - sessionRank(event.series, b.key) || a.startsAt.localeCompare(b.startsAt) || a.key.localeCompare(b.key));
  return [...events.values()];
}
export type RacingLapItem = {series:Series; season:number; round:number; key:string; name:string; id:string; date:string; sources:{label:string;url:string}[]};
/* RacingLap's series keys, and the session types it publishes for each: [our key, its name]. */
const RACINGLAP_SERIES: Record<string, Series> = {f1:'f1', f2:'f2', f3:'f3', f1a:'general', psc:'supercup'};
const supportTypes = (prefix: string): Record<string,[string,string]> => ({
  [`${prefix}-practice`]:['practice','Practice'], [`${prefix}-qualifying`]:['qualifying','Qualifying'], [`${prefix}-sprint`]:['sprint','Sprint Race'],
  [`${prefix}-feature`]:['feature','Feature Race'], [`${prefix}-feature-race-1`]:['feature-1','Feature Race 1'], [`${prefix}-feature-race-2`]:['feature-2','Feature Race 2']
});
const RACINGLAP_TYPES: Record<string, Record<string,[string,string]>> = {
  f1: {fp1:['fp1','Practice 1'], fp2:['fp2','Practice 2'], fp3:['fp3','Practice 3'], race:['race','Race'], qualifying:['qualifying','Qualifying'], sprint:['sprint','Sprint'], shootout:['sprint-qualifying','Sprint Qualifying'], 'sprint-qualifying':['sprint-qualifying','Sprint Qualifying']},
  f2: supportTypes('f2'), f3: supportTypes('f3'),
  f1a: {'f1a-practice':['practice','Practice'], 'f1a-qualifying':['qualifying','Qualifying'], 'f1a-race-1':['race-1','Race 1'], 'f1a-race-2':['race-2','Race 2'], 'f1a-race-3':['race-3','Race 3']},
  psc: {'psc-qualifying':['qualifying','Qualifying'], 'psc-race':['race','Race']}
};
/* The order a weekend's sessions happen in, per series. */
const SESSION_ORDER: Record<Series, string[]> = {
  f1: ['fp1','fp2','fp3','sprint-qualifying','sprint','qualifying','race','morning-session','evening-session'],
  f2: ['practice','qualifying','sprint','feature','feature-1','feature-2'],
  f3: ['practice','qualifying','sprint','feature','feature-1','feature-2'],
  general: ['practice','qualifying','race-1','race-2','race-3'],
  supercup: ['qualifying','race'],
  nascar: ['practice','qualifying','race'],
  indycar: ['practice','qualifying','race-1','race-2','race'],
  motogp: ['fp1','fp2','fp3','qualifying','sprint','race','moto2-fp1','moto2-qualifying','moto2-race','moto3-fp1','moto3-qualifying','moto3-race'],
  formulae: ['practice','qualifying','race'],
  wrc: ['shakedown','rally'],
  wsbk: ['practice','qualifying','superpole','race-1','race-2'],
  dtm: ['practice','qualifying','race-1','race-2'],
};
/* A lookup that never reaches an inherited property, whatever the provider sends. */
const own = <T>(table: Record<string, T>, key: unknown): T | undefined => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined);
const sessionRank = (series: Series, key: string) => { const order = own(SESSION_ORDER, series); const rank = order ? order.indexOf(key) : -1; return rank < 0 ? 99 : rank; };
const isoDate = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) && Number.isFinite(Date.parse(value)) ? value : '');
/** Merge RacingLap feeds into the weekend and series they belong to, without changing existing event links. */
export function mergeRacingLap(events: Event[], items: RacingLapItem[]): Event[] {
  const result = events.map(e => ({...e, sessions:e.sessions.map(s => ({...s, replay:{...s.replay, sources:[...s.replay.sources]}}))}));
  for (const item of items) {
    if (!SEASONS.includes(item.season) || !Number.isInteger(item.round) || !Object.hasOwn(seriesNames, item.series) || sessionRank(item.series, item.key) > 98 || typeof item.name !== 'string' || !item.name || item.name.length > 40 || !/^[\w-]+$/.test(item.id) || !Array.isArray(item.sources)) continue;
    const scheduled = scheduleFor(item.season).find(s => s.round === item.round);
    if (!scheduled) continue;
    const sources = item.sources.flatMap(s => { const url = safeSource(s?.url); return url && new URL(url).hostname === 'weellz.live' ? [{label:String(s.label || 'RacingLap').replace(/^Weellz(?=\s*·|$)/i, 'RacingLap').slice(0,80),url}] : []; });
    if (!sources.length) continue;
    let event = result.find(e => e.season === item.season && e.round === item.round && e.series === item.series);
    if (!event) {
      // F1 keeps the id the FullRaces index uses; the support series get one of their own.
      event = {id:item.series === 'f1' ? `fullraces-${item.season}-${item.round}` : `racinglap-${item.series}-${item.season}-${item.round}`, title:scheduled.name, series:item.series,season:item.season,round:item.round,circuit:scheduled.locality,country:scheduled.country === 'USA' ? 'United States' : scheduled.country === 'UK' ? 'United Kingdom' : scheduled.country === 'UAE' ? 'United Arab Emirates' : scheduled.country,sessions:[]};
      result.push(event);
    }
    let session = event.sessions.find(s => s.key === item.key);
    if (!session && /-\d$/.test(item.key)) {
      /* A weekend with two races of one kind: RacingLap numbers them, the archive files both under
         the one name. The one held on the same day is the same race, under the numbered name. */
      const base = item.key.replace(/-\d$/, '');
      const twin = event.sessions.find(s => s.key === base && s.startsAt && item.date.startsWith(s.startsAt));
      if (twin) { twin.key = item.key; twin.name = item.name; session = twin; }
    }
    if (!session) {
      // F1 sessions take the scheduled start; the support series are not on our schedule.
      const date = (item.series === 'f1' && scheduled.sessions.find(s => s.slug === item.key)?.start) || isoDate(item.date);
      session = {key:item.key,name:item.name,startsAt:date,replay:{id:item.id,publishedAt:date,sources:[]}};
      event.sessions.push(session);
    }
    // ok.ru leads: RacingLap's feeds follow as the backup, and only where they are not there yet.
    for (const source of sources) if (!session.replay.sources.some(s => s.url === source.url)) session.replay.sources.push(source);
  }
  for (const event of result) event.sessions.sort((a,b) => sessionRank(event.series, a.key) - sessionRank(event.series, b.key));
  return result;
}
const RACINGLAP_URL = 'https://racinglap.net/api/v1/replays.json';
const RACINGLAP_CACHE_KEY = 'freef1-racinglap-replays-v1';
const RACINGLAP_CACHE_MS = 5 * 60_000;
/** Convert only explicitly supported sessions of every series, and safe replay player URLs. */
export function parseRacingLapReplays(value: unknown): RacingLapItem[] {
  const data = value as any;
  if (!data || data.api !== 'racinglap' || data.version !== 1 || !Array.isArray(data.replays) || data.replays.length > 1000) throw new Error('Invalid RacingLap catalogue');
  return data.replays.flatMap((row: any) => {
    const series = own(RACINGLAP_SERIES, row?.series?.key), types = own(RACINGLAP_TYPES, row?.series?.key), type = types && own(types, row?.type);
    if (!series || !type || !SEASONS.includes(row.year) || !Number.isInteger(row.round) || row.round < 1 || row.round > 24 || typeof row.id !== 'string' || !/^[\w-]{1,120}$/.test(row.id) || !Array.isArray(row.feeds)) return [];
    const sources: RacingLapItem['sources'] = [], seen = new Set<string>();
    for (const feed of row.feeds.slice(0, 50)) {
      if (typeof feed?.name !== 'string' || !feed.name.trim() || typeof feed.embed !== 'string') continue;
      const url = safeSource(feed.embed);
      if (!url || new URL(url).hostname !== 'weellz.live' || seen.has(url)) continue;
      seen.add(url); sources.push({label:`RacingLap · ${feed.name.trim().slice(0,60)}`,url});
    }
    return sources.length ? [{series,season:row.year,round:row.round,key:type[0],name:type[1],id:row.id,date:isoDate(row.date),sources}] : [];
  });
}
async function freshRacingLap(signal?: AbortSignal): Promise<RacingLapItem[]> {
  try {
    const cache = JSON.parse(localStorage.getItem(RACINGLAP_CACHE_KEY) || 'null');
    if (cache && Date.now() - cache.at >= 0 && Date.now() - cache.at < RACINGLAP_CACHE_MS) return parseRacingLapReplays(cache.data);
  } catch { /* Storage is optional. */ }
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, {once:true});
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(abort, 6000);
  try {
    const response = await fetch(RACINGLAP_URL, {signal:controller.signal, headers:{Accept:'application/json'}, credentials:'omit'});
    if (!response.ok) throw new Error('RacingLap unavailable');
    const text = await response.text();
    if (text.length > 3_000_000) throw new Error('RacingLap catalogue too large');
    const data = JSON.parse(text), entries = parseRacingLapReplays(data);
    try { localStorage.setItem(RACINGLAP_CACHE_KEY, JSON.stringify({at:Date.now(),data})); } catch { /* Storage is optional. */ }
    return entries;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
export async function fetchWeekends(signal?: AbortSignal): Promise<Weekend[]> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const { default: data } = await import('../data/replays-browser.json');
  let live: RacingLapItem[] = [];
  try { live = await freshRacingLap(signal); } catch { /* Always retain the bundled archive if the provider is down. */ }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  // Older seasons are fetched only when the archive actually holds sessions from them.
  await loadSchedules([...(data.items as FullRacesItem[]), ...live].map(item => item?.season));
  // Fresh catalogue replaces the bundled copy of the same session. Older
  // bundled sessions remain available if the provider no longer lists them.
  const slot = (item: RacingLapItem) => `${item.series}:${item.season}:${item.round}:${item.key}`;
  const latest = new Map((data.racinglap as RacingLapItem[]).map(item => [slot(item),item]));
  for (const item of live) latest.set(slot(item),item);
  const weekends = groupWeekends(mergeRacingLap(fullRacesEvents(data.items), [...latest.values()]));
  if (!weekends.length) throw new Error('FullRaces index unavailable');
  return weekends;
}
export function replayHref(event: Event, session: Session): string {
  return `/replay-cockpit?${new URLSearchParams({ e:event.id, s:session.key })}`;
}
