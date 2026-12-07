/* Every season the site knows, oldest first. The active season's calendar is always loaded
   (./schedule); the others are fetched on demand by loadSchedules(), so a page that shows one
   calendar never ships the rest. The replay archive needs the rounds of an older season, and the
   home page needs the next season's pre-season testing between two seasons.
   ./schedule holds the season the site shows; SCHEDULE_SEASON there names it. */
import { schedule, withTimes, SCHEDULE_SEASON, type RaceEvent, type RawEvent } from './schedule';

type SeasonModule = { [key: `rawSchedule${number}`]: RawEvent[]; [key: `rawTesting${number}`]: RawEvent | null };

const raw: Record<number, () => Promise<SeasonModule>> = {
  2026: () => import('./schedule-2026'),
  2027: () => import('./schedule-2027'),
};

/** Every known season, oldest first. */
export const SEASONS = Object.keys(raw).map(Number).sort((a, b) => a - b);

const loaded: Record<number, RaceEvent[]> = { [SCHEDULE_SEASON]: schedule };

/** The calendar of a season, or `[]` until loadSchedules() has fetched it. */
export const scheduleFor = (season: number): RaceEvent[] => (Object.hasOwn(loaded, season) ? loaded[season] : []);

/** Fetch the calendars of the given seasons, once each; unknown seasons are skipped. */
export async function loadSchedules(seasons: Iterable<number>): Promise<void> {
  await Promise.all([...new Set(seasons)]
    .filter(season => season !== SCHEDULE_SEASON && Object.hasOwn(raw, season) && !Object.hasOwn(loaded, season))
    .map(async season => { loaded[season] = withTimes(season, (await raw[season]())[`rawSchedule${season}`]); }));
}

/** The pre-season testing of a season the site is not showing, as one event shaped like a round;
 *  null when that season is unknown or has no test days. */
export async function loadTesting(season: number): Promise<RaceEvent | null> {
  if (!Object.hasOwn(raw, season)) return null;
  const testing = (await raw[season]())[`rawTesting${season}`];
  return testing ? withTimes(season, [testing])[0] : null;
}
