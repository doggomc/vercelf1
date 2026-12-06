/* The calendar the site shows: the active season's. Every page and script that imports `schedule`
   gets that one season only, so no page ships a calendar it does not show; `schedules.ts` holds
   every season for the replay archive.
   The calendar does not import the site config (that would put the config chunk on pages that
   only need the calendar), so it names its season itself. SCHEDULE_SEASON must be the season
   config.ts exports as SITE_SEASON, and the file imported below must be that season's calendar:
   tests/season-2027.test.ts fails if they do not agree. */
import { rawSchedule2026 as rawActiveSeason } from './schedule-2026';

export type RawSession = { slug: string; name: string; start: string };
export type RawEvent = {
  round: number; slug: string; name: string; circuit: string; locality: string; country: string;
  sprint: boolean; tz: string; sessions: RawSession[];
};
export type RaceEvent = Omit<RawEvent, 'sessions'> & { season: number; sessions: Array<RawSession & { ts: number }> };
export type Session = RaceEvent['sessions'][number];

export const withTimes = (season: number, events: RawEvent[]): RaceEvent[] =>
  events.map(event => ({ ...event, season, sessions: event.sessions.map(session => ({ ...session, ts: Date.parse(session.start) })) }));

/** The season `schedule` belongs to. */
export const SCHEDULE_SEASON: number = 2026;

/** The calendar every page shows: the active season's. */
export const schedule: RaceEvent[] = withTimes(SCHEDULE_SEASON, rawActiveSeason);
