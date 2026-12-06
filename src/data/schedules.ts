/* Every season the site knows, oldest first. The active season's calendar is always loaded
   (./schedule); the others are fetched on demand by loadSchedules(), so a page that shows one
   calendar never ships the rest. Only the replay archive needs them.
   ./schedule holds the season the site shows; SCHEDULE_SEASON there names it. */
import { schedule, withTimes, SCHEDULE_SEASON, type RaceEvent, type RawEvent } from './schedule';

const raw: Record<number, () => Promise<RawEvent[]>> = {
  2026: () => import('./schedule-2026').then(module => module.rawSchedule2026),
  2027: () => import('./schedule-2027').then(module => module.rawSchedule2027),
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
    .map(async season => { loaded[season] = withTimes(season, await raw[season]()); }));
}
