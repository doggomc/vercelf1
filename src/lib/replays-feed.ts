import { loadSchedules, scheduleFor, SEASONS } from '../data/schedules';
export type Series = 'f1' | 'f2' | 'f3' | 'supercup' | 'general';
export type Session = { key: string; name: string; startsAt: string; replay: { id: string; publishedAt: string; sources: { label: string; url: string }[] } };
export type Event = { id: string; title: string; series: Series; season: number; round: number; circuit: string; country: string; sessions: Session[] };
export type Weekend = { season: number; round: number; circuit: string; country: string; events: Event[] };
export const seriesNames: Record<Series, string> = { f1: 'F1', f2: 'F2', f3: 'F3', supercup: 'Supercup', general: 'F1 Academy' };
const flags: Record<string, string> = { Brazil:'br', Mexico:'mx', 'United States':'us', Singapore:'sg', Malaysia:'my', Azerbaijan:'az', Spain:'es', Italy:'it', Australia:'au', China:'cn', Japan:'jp', Bahrain:'bh', 'Saudi Arabia':'sa', Monaco:'mc', Canada:'ca', Austria:'at', 'United Kingdom':'gb', Belgium:'be', Hungary:'hu', Netherlands:'nl', Qatar:'qa', 'United Arab Emirates':'ae' };
export function weekendTitle(w: Weekend): string {
  const preferred = w.events.find(e => e.series === 'f1') || w.events[0];
  return preferred?.title?.replace(/^(?:Formula [123]|F1 Academy|Porsche Supercup)\s+/i, '') || `${w.country} Grand Prix`;
}
export const flagFor = (country: string): string => flags[country] || '';
export function groupWeekends(events: Event[]): Weekend[] {
  const groups = new Map<string, Weekend>();
  for (const e of events) {
    if (!e || !seriesNames[e.series] || !Number.isFinite(e.season) || !Number.isFinite(e.round) || !Array.isArray(e.sessions)) continue;
    const sessions = e.sessions.filter(s => s && typeof s.key === 'string' && typeof s.name === 'string' && s.replay && Array.isArray(s.replay.sources) && s.replay.sources.some(source => safeSource(source.url)));
    if (!sessions.length) continue;
    const key = `${e.season}:${e.round}:${String(e.circuit).toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { season:e.season, round:e.round, circuit:e.circuit, country:e.country, events:[] });
    groups.get(key)!.events.push({ ...e, sessions });
  }
  return [...groups.values()].sort((a,b) => b.season-a.season || b.round-a.round);
}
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
    return null;
  } catch { return null; }
}

type FullRacesItem = {slug: string; season: number; sessionKey: string; event: string; date: string | null; players: {provider:string;url:string}[]};
const SESSIONS: Record<string, [string,string]> = {
  '1st-practice':['fp1','Practice 1'], '2nd-practice':['fp2','Practice 2'], '3rd-practice':['fp3','Practice 3'],
  'practice-1':['fp1','Practice 1'], 'practice-2':['fp2','Practice 2'], 'practice-3':['fp3','Practice 3'],
  'sprint-qualifying':['sprint-qualifying','Sprint Qualifying'], 'spint-qualifying':['sprint-qualifying','Sprint Qualifying'], 'sprint-shootout':['sprint-qualifying','Sprint Qualifying'],
  practice:['fp1','Practice 1'], sprint:['sprint','Sprint'], qualifying:['qualifying','Qualifying'], race:['race','Race'],
};
const EVENTS_2025: Array<[string,string,string,string]> = [
  ['australia','Australian','Albert Park','Australia'],['china','Chinese','Shanghai','China'],['japan','Japanese','Suzuka','Japan'],['bahrain','Bahrain','Sakhir','Bahrain'],['saudi','Saudi Arabian','Jeddah','Saudi Arabia'],['miami','Miami','Miami','United States'],['emilia','Emilia Romagna','Imola','Italy'],['monaco','Monaco','Monaco','Monaco'],['spain','Spanish','Barcelona','Spain'],['canad','Canadian','Montreal','Canada'],['austria','Austrian','Spielberg','Austria'],['brit','British','Silverstone','United Kingdom'],['belgi','Belgian','Spa','Belgium'],['hungar','Hungarian','Budapest','Hungary'],['dutch','Dutch','Zandvoort','Netherlands'],['ital','Italian','Monza','Italy'],['azerbaijan','Azerbaijan','Baku','Azerbaijan'],['singapore','Singapore','Singapore','Singapore'],['united states','United States','Austin','United States'],['mexico','Mexico City','Mexico City','Mexico'],['sao paulo','São Paulo','Interlagos','Brazil'],['las vegas','Las Vegas','Las Vegas','United States'],['qatar','Qatar','Lusail','Qatar'],['abu dhabi','Abu Dhabi','Yas Marina','United Arab Emirates'],
];
/** Convert the committed FullRaces index to the existing replay cockpit model. */
export function fullRacesEvents(items: FullRacesItem[]): Event[] {
  const events = new Map<string, Event>();
  for (const item of items) {
    if (!item || !SESSIONS[item.sessionKey] || !Array.isArray(item.players) || !/^[a-z0-9-]{5,180}$/.test(item.slug)) continue;
    const players = item.players.flatMap(p => { const url = safeSource(p?.url); return url && new URL(url).hostname === 'ok.ru' ? [{label:String(p.provider || 'OK.ru').slice(0,80),url}] : []; });
    if (!players.length || !item.date) continue;
    let round = 0, title = item.event, circuit = '', country = '';
    if (scheduleFor(item.season).length) {
      const time = Date.parse(item.date + 'T12:00:00Z');
      const choices = scheduleFor(item.season).map(e => ({e, delta:Math.abs(time - (e.sessions.find(s => s.slug === 'race')?.ts || 0))})).sort((a,b) => a.delta-b.delta);
      if (!Number.isFinite(time) || !choices[0] || choices[0].delta > 5*86400000) continue;
      const e = choices[0].e; round = e.round; circuit = e.locality; country = e.country === 'USA' ? 'United States' : e.country === 'UK' ? 'United Kingdom' : e.country === 'UAE' ? 'United Arab Emirates' : e.country;
    } else if (item.season === 2025) {
      const name = item.event.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      const index = EVENTS_2025.findIndex(([match]) => name.includes(match));
      if (index < 0) continue;
      round = index + 1; circuit = EVENTS_2025[index][2]; country = EVENTS_2025[index][3];
    } else continue;
    if (!title) continue;
    const id = `fullraces-${item.season}-${round}`, [key, name] = SESSIONS[item.sessionKey];
    if (!events.has(id)) events.set(id,{id,title,series:'f1',season:item.season,round,circuit,country,sessions:[]});
    const event = events.get(id)!;
    const previous = event.sessions.find(s => s.key === key);
    if (previous) { for (const p of players) if (!previous.replay.sources.some(x => x.url === p.url)) previous.replay.sources.push(p); }
    else event.sessions.push({key,name,startsAt:item.date,replay:{id:item.slug,publishedAt:item.date,sources:players}});
  }
  const rank = ['fp1','fp2','fp3','sprint-qualifying','sprint','qualifying','race'];
  for (const event of events.values()) event.sessions.sort((a,b) => rank.indexOf(a.key)-rank.indexOf(b.key));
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
  f1: ['fp1','fp2','fp3','sprint-qualifying','sprint','qualifying','race'],
  f2: ['practice','qualifying','sprint','feature','feature-1','feature-2'],
  f3: ['practice','qualifying','sprint','feature','feature-1','feature-2'],
  general: ['practice','qualifying','race-1','race-2','race-3'],
  supercup: ['qualifying','race']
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
  const weekends = groupWeekends(mergeRacingLap(fullRacesEvents(data.items as FullRacesItem[]), [...latest.values()]));
  if (!weekends.length) throw new Error('FullRaces index unavailable');
  return weekends;
}
export function replayHref(event: Event, session: Session): string {
  return `/replay-cockpit?${new URLSearchParams({ e:event.id, s:session.key })}`;
}
