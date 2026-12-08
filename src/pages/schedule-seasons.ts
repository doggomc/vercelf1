/* The other seasons of /schedule. The page opens on the season the site shows; any season from
   2015 is loaded the first time it is chosen and kept for the rest of the visit, so the page
   never ships a calendar it is not showing. A season the site has finished is read from the
   calendar baked into it (src/data/season-<year>-calendar.json); a season that has not started
   is asked of Jolpica, which has no calendar for it until it publishes one, and until then the
   calendar the site already holds for that season is shown instead.
   This file is the data: the UI that puts a season on the page is schedule-seasons-ui.ts. */
import { JOLPI } from '../config';
import { withTimes, type RaceEvent, type RawEvent } from '../data/schedule';
import { loadSchedules, scheduleFor } from '../data/schedules';
import { slugify } from '../data/slugs';
import type { PastSessionStarts } from '../data/past-session-times';
import { roundFlagCode } from './schedule-format';

/* The list of seasons is shared with the Drivers page's own switcher. */
export { FIRST_SEASON, seasonOptions } from '../data/seasons';

/* Jolpica lists the practice and qualifying sessions of these seasons with a date and no clock
   (and its 2020 Eifel and Portuguese race times are an hour out), so the exact starts come from
   the committed table in src/data/past-session-times.ts, loaded only for these seasons. */
const TIMED_SEASONS = new Set([2018, 2019, 2020, 2021]);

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

/* Host flags of the countries that have held a Grand Prix since 2015; every code is in
   assets/flags. A country that is not listed simply has no flag. */
const COUNTRY_FLAGS: Record<string, string> = {
  Australia: 'au', Austria: 'at', Azerbaijan: 'az', Bahrain: 'bh', Belgium: 'be', Brazil: 'br',
  Canada: 'ca', China: 'cn', France: 'fr', Germany: 'de', Hungary: 'hu', Italy: 'it',
  Japan: 'jp', Malaysia: 'my', Mexico: 'mx', Monaco: 'mc', Netherlands: 'nl',
  Portugal: 'pt', Qatar: 'qa', Russia: 'ru', 'Saudi Arabia': 'sa', Singapore: 'sg', Spain: 'es',
  Turkey: 'tr', UAE: 'ae', UK: 'gb', USA: 'us',
};

/** A session with a start time is an instant; one with only a date keeps that date, unshifted. */
const startOf = (session: ApiSession): string =>
  session.time ? `${session.date}T${session.time.endsWith('Z') ? session.time : `${session.time}Z`}` : String(session.date);

const SESSION_LABEL: Record<string, string> = { race: 'Race' };
for (const [slug, name] of Object.values(SESSION_NAMES)) SESSION_LABEL[slug] = name;

/** The committed table's word for a round, where it has one: session slug -> ISO start, or null for
 *  a session the weekend did not have (Imola 2020 ran a single practice session). */
function withExactTimes(sessions: RawEvent['sessions'], exact?: PastSessionStarts): RawEvent['sessions'] {
  if (!exact) return sessions;
  const timed = sessions.filter(session => !(session.slug in exact));
  for (const [slug, start] of Object.entries(exact)) {
    if (start) timed.push({ slug, name: SESSION_LABEL[slug] ?? slug, start });
  }
  return timed;
}

function toEvent(race: ApiRace, exact?: PastSessionStarts): RawEvent {
  const sessions = SESSION_KEYS.flatMap((key) => {
    const session = race[key];
    if (!session?.date) return [];
    const [slug, name] = SESSION_NAMES[key];
    return [{ slug, name, start: startOf(session) }];
  });
  sessions.push({ slug: 'race', name: 'Race', start: startOf(race) });
  /* The weekend order differs by era (2021 qualified on Friday, 2025 sprints on Saturday), so the
     sessions are laid out by start; same-day sessions without a time keep the order above. */
  const timed = withExactTimes(sessions, exact);
  timed.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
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
    sessions: timed,
  };
}

/** The rounds of one season from a Jolpica season response, with their host flags. `exact` is the
 *  committed table of session starts for the seasons Jolpica times incompletely. */
export function seasonView(season: number, data: ApiSeason, exact?: Record<number, PastSessionStarts>): SeasonView {
  const events = (data?.MRData?.RaceTable?.Races ?? [])
    .filter(race => race.date && Number.isFinite(Number(race.round)))
    .map(race => toEvent(race, exact?.[Number(race.round)]))
    .sort((a, b) => a.round - b.round);
  return { season, events: withTimes(season, events), flags: events.map(event => COUNTRY_FLAGS[event.country] ?? '') };
}

const fetchSeason = (url: string): Promise<ApiSeason> =>
  fetch(url, { headers: { accept: 'application/json' } })
    .then(res => (res.ok ? res.json() as Promise<ApiSeason> : Promise.reject(new Error(`HTTP ${res.status}`))));

const loaded = new Map<number, SeasonView>();

/** The rounds of a season from the calendar file the site holds for it, or null when it holds
 *  none: the season the feed has not published yet, with its host flags. */
async function ownCalendar(season: number): Promise<SeasonView | null> {
  await loadSchedules([season]);
  const events = scheduleFor(season);
  return events.length ? { season, events, flags: events.map((event) => roundFlagCode(event.round, season)) } : null;
}

/** One season, loaded the first time it is chosen and then kept for the visit: from the site for
 *  a finished season, from the feed for any other. A season the feed has no calendar for falls
 *  back to the site's own file for it; a season it has neither for fails, and is not kept, so
 *  the visitor can try again. */
export async function loadSeason(season: number, fetchJson: (url: string) => Promise<ApiSeason> = fetchSeason): Promise<SeasonView> {
  const cached = loaded.get(season);
  if (cached) return cached;
  let view: SeasonView;
  try {
    const { bakedCalendar } = await import('../data/baked-seasons');
    const data = (await bakedCalendar(season)) ?? await fetchJson(`${JOLPI}/${season}.json?limit=100`);
    const exact = TIMED_SEASONS.has(season) ? (await import('../data/past-session-times')).PAST_SESSION_TIMES[season] : undefined;
    view = seasonView(season, data, exact);
    if (view.events.length === 0) throw new Error(`No calendar for ${season}`);
  } catch (error) {
    const own = await ownCalendar(season);
    if (!own) throw error;
    view = own;
  }
  loaded.set(season, view);
  return view;
}
