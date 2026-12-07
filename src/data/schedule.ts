/* The calendar the site shows: the active season's. Every page and script that imports `schedule`
   gets that one season only, so no page ships a calendar it does not show; `schedules.ts` holds
   every season for the replay archive.
   The calendar does not import the site config (that would put the config chunk on pages that
   only need the calendar), so it names its season itself. SCHEDULE_SEASON must be the season
   config.ts exports as SITE_SEASON, and the file imported below must be that season's calendar:
   tests/season-2027.test.ts fails if they do not agree.
   The same file carries the season's pre-season testing as `rawTesting<season>` (null when it has
   none), so a season without testing ships no testing data. */
import { rawSchedule2026 as rawActiveSeason, rawTesting2026 as rawActiveTesting } from './schedule-2026';

/** `windowMs` is set only for a session that is not part of a race weekend, such as a testing day. */
export type RawSession = { slug: string; name: string; start: string; windowMs?: number };
export type RawEvent = {
  round: number; slug: string; name: string; circuit: string; locality: string; country: string;
  sprint: boolean; tz: string; sessions: RawSession[];
  /* Jolpica's circuit key and the circuit's coordinates. Only a season fetched from the API
     carries them: the site's own calendars name their circuits but do not key them. */
  circuitId?: string; lat?: number; long?: number;
};
export type RaceEvent = Omit<RawEvent, 'sessions'> & { season: number; sessions: Array<RawSession & { ts: number }> };
export type Session = RaceEvent['sessions'][number];

export const withTimes = (season: number, events: RawEvent[]): RaceEvent[] =>
  events.map(event => ({ ...event, season, sessions: event.sessions.map(session => ({ ...session, ts: Date.parse(session.start) })) }));

/** The season `schedule` belongs to. */
export const SCHEDULE_SEASON: number = 2026;

/** The calendar every page shows: the active season's. */
export const schedule: RaceEvent[] = withTimes(SCHEDULE_SEASON, rawActiveSeason);

/** The pre-season testing of the season on show, or null when it has none. */
export const activeTesting: RawEvent | null = rawActiveTesting;
