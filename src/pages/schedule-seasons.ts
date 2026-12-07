/* Past seasons for /schedule. The page opens on the season the site shows; any season from 2006
   is fetched from Jolpica the first time it is chosen — one request per season — and kept for the
   rest of the visit, so the page never ships a calendar it is not showing.
   This file is the data: the UI that puts a season on the page is schedule-seasons-ui.ts. */
import { JOLPI, SITE_SEASON } from '../config';
import { withTimes, type RaceEvent, type RawEvent } from '../data/schedule';
import { slugify } from '../data/slugs';

/** The oldest season the switcher offers. */
export const FIRST_SEASON = 2006;

/** Every season the switcher offers, newest first: the season on show, then the past ones. */
export const seasonOptions = (current: number = SITE_SEASON): number[] =>
  Array.from({ length: current - FIRST_SEASON + 1 }, (_, index) => current - index);

type ApiSession = { date?: string; time?: string };
type ApiRace = {
  round?: string;
  raceName?: string;
  date?: string;
  time?: string;
  Circuit?: { circuitId?: string; circuitName?: string; Location?: { lat?: string; long?: string; locality?: string; country?: string } };
  FirstPractice?: ApiSession;
  SecondPractice?: ApiSession;
  ThirdPractice?: ApiSession;
  Qualifying?: ApiSession;
  Sprint?: ApiSession;
  SprintQualifying?: ApiSession;
};
export type ApiSeason = { MRData?: { RaceTable?: { Races?: ApiRace[] } } };
export type SeasonView = { season: number; events: RaceEvent[]; flags: string[] };

/* Jolpica's session keys, with the slug and name the site's own calendars use. */
const SESSION_KEYS = ['FirstPractice', 'SecondPractice', 'ThirdPractice', 'Qualifying', 'SprintQualifying', 'Sprint'] as const;
const SESSION_NAMES: Record<(typeof SESSION_KEYS)[number], [slug: string, name: string]> = {
  FirstPractice: ['fp1', 'Practice 1'],
  SecondPractice: ['fp2', 'Practice 2'],
  ThirdPractice: ['fp3', 'Practice 3'],
  Qualifying: ['qualifying', 'Qualifying'],
  SprintQualifying: ['sprint-qualifying', 'Sprint Qualifying'],
  Sprint: ['sprint', 'Sprint'],
};

/* Host flags of the countries that have held a Grand Prix since 2006; every code is in
   assets/flags. A country that is not listed simply has no flag. */
const COUNTRY_FLAGS: Record<string, string> = {
  Australia: 'au', Austria: 'at', Azerbaijan: 'az', Bahrain: 'bh', Belgium: 'be', Brazil: 'br',
  Canada: 'ca', China: 'cn', France: 'fr', Germany: 'de', Hungary: 'hu', India: 'in', Italy: 'it',
  Japan: 'jp', Korea: 'kr', Malaysia: 'my', Mexico: 'mx', Monaco: 'mc', Netherlands: 'nl',
  Portugal: 'pt', Qatar: 'qa', Russia: 'ru', 'Saudi Arabia': 'sa', Singapore: 'sg', Spain: 'es',
  Turkey: 'tr', UAE: 'ae', UK: 'gb', USA: 'us',
};

/** A session with a start time is an instant; one with only a date keeps that date, unshifted. */
const startOf = (session: ApiSession): string =>
  session.time ? `${session.date}T${session.time.endsWith('Z') ? session.time : `${session.time}Z`}` : String(session.date);

function toEvent(race: ApiRace): RawEvent {
  const sessions = SESSION_KEYS.flatMap((key) => {
    const session = race[key];
    if (!session?.date) return [];
    const [slug, name] = SESSION_NAMES[key];
    return [{ slug, name, start: startOf(session) }];
  });
  sessions.push({ slug: 'race', name: 'Race', start: startOf(race) });
  /* The weekend order differs by era (2021 qualified on Friday, 2025 sprints on Saturday), so the
     sessions are laid out by start; same-day sessions without a time keep the order above. */
  sessions.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return {
    round: Number(race.round),
    slug: slugify(race.raceName ?? ''),
    name: race.raceName ?? 'Grand Prix',
    circuit: race.Circuit?.circuitName ?? '',
    locality: race.Circuit?.Location?.locality ?? '',
    country: race.Circuit?.Location?.country ?? '',
    sprint: Boolean(race.Sprint),
    /* Jolpica gives no circuit time zone. /schedule shows every session in the viewer's own, so a
       past season needs none; the field stays empty rather than guess one. */
    tz: '',
    /* The circuit's key, for its thumbnail (src/data/circuit-art.ts), and its coordinates, for
       the weather the weekend actually had on its Grand Prix page. */
    circuitId: race.Circuit?.circuitId ?? '',
    lat: Number(race.Circuit?.Location?.lat),
    long: Number(race.Circuit?.Location?.long),
    sessions,
  };
}

/** The rounds of one season from a Jolpica season response, with their host flags. */
export function seasonView(season: number, data: ApiSeason): SeasonView {
  const events = (data?.MRData?.RaceTable?.Races ?? [])
    .filter(race => race.date && Number.isFinite(Number(race.round)))
    .map(toEvent)
    .sort((a, b) => a.round - b.round);
  return { season, events: withTimes(season, events), flags: events.map(event => COUNTRY_FLAGS[event.country] ?? '') };
}

const fetchSeason = (url: string): Promise<ApiSeason> =>
  fetch(url, { headers: { accept: 'application/json' } })
    .then(res => (res.ok ? res.json() as Promise<ApiSeason> : Promise.reject(new Error(`HTTP ${res.status}`))));

const loaded = new Map<number, SeasonView>();

/** One request per season: it is fetched the first time it is chosen, then kept for the visit.
 *  A failed request is not kept, so the visitor can try again. */
export async function loadSeason(season: number, fetchJson: (url: string) => Promise<ApiSeason> = fetchSeason): Promise<SeasonView> {
  const cached = loaded.get(season);
  if (cached) return cached;
  const view = seasonView(season, await fetchJson(`${JOLPI}/${season}.json?limit=100`));
  if (view.events.length === 0) throw new Error(`No calendar for ${season}`);
  loaded.set(season, view);
  return view;
}
