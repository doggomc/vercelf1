import { beforeAll, describe, expect, it } from 'vitest';
import { activeTesting, schedule, SCHEDULE_SEASON, withTimes, type RaceEvent } from '../src/data/schedule';
import { rawTesting2027 } from '../src/data/schedule-2027';
import { loadSchedules, loadTesting, scheduleFor, SEASONS } from '../src/data/schedules';
import {
  calendar, findFocusEvent, findLastSession, findLiveSession, findNextSession, sessionWindowMs, winterBreakSeason,
} from '../src/services/weekend';
import { inScheduledSessionWindow } from '../src/features/session-display-state';

const HOUR = 3600_000;
const at = (iso: string) => Date.parse(iso);
/* The 2027 calendar, whatever season is on show: the days the home page and the cockpit will
   run on once the site moves to 2027. */
let cal27: RaceEvent[] = [];
/* The same shape the site gives the season's testing: one event before round 1. */
const testing27 = () => withTimes(2027, [rawTesting2027])[0];
beforeAll(async () => { await loadSchedules(SEASONS); cal27 = [testing27(), ...scheduleFor(2027)]; });

describe('pre-season testing', () => {
  /* Official listing: formula1.com/en/racing/2027/pre-season-testing, four days at Sakhir. */
  it('has the official 2027 days in Bahrain: 24–27 February, 04:00–12:00 UTC', () => {
    const testing = testing27();
    expect(testing).toMatchObject({
      season: 2027, round: 0, slug: 'pre-season-testing', name: 'Pre-season testing',
      circuit: 'Bahrain International Circuit', locality: 'Sakhir', country: 'Bahrain', tz: 'Asia/Bahrain', sprint: false,
    });
    expect(testing?.sessions.map(s => [s.slug, s.name, s.start, s.ts])).toEqual([
      ['day-1', 'Day 1', '2027-02-24T04:00:00Z', at('2027-02-24T04:00:00Z')],
      ['day-2', 'Day 2', '2027-02-25T04:00:00Z', at('2027-02-25T04:00:00Z')],
      ['day-3', 'Day 3', '2027-02-26T04:00:00Z', at('2027-02-26T04:00:00Z')],
      ['day-4', 'Day 4', '2027-02-27T04:00:00Z', at('2027-02-27T04:00:00Z')],
    ]);
    // A test day is on air for its full eight hours, not the 75 minutes of a practice session.
    for (const session of testing?.sessions ?? []) {
      expect(sessionWindowMs(session)).toBe(8 * HOUR);
      expect(inScheduledSessionWindow(session, session.ts + 8 * HOUR - 1)).toBe(true);
      expect(inScheduledSessionWindow(session, session.ts + 8 * HOUR)).toBe(false);
      expect(inScheduledSessionWindow(session, session.ts - 1)).toBe(false);
    }
  });

  it('is one event before round 1, never overlapping it', () => {
    const testing = testing27();
    const first = scheduleFor(2027)[0];
    expect(testing.sessions[0].ts).toBeLessThan(first.sessions[0].ts);
    const lastDay = testing.sessions[testing.sessions.length - 1];
    expect(lastDay.ts + sessionWindowMs(lastDay)).toBeLessThan(first.sessions[0].ts);
    expect(first.round).toBe(1);
  });

  it('belongs only to the season on show', () => {
    // The season on show carries its own testing, so a season without any ships none.
    if (SCHEDULE_SEASON === 2026) {
      expect(activeTesting).toBeNull();
      expect(calendar).toBe(schedule);
    } else {
      expect(calendar[0].round).toBe(0);
      expect(calendar.slice(1)).toEqual(schedule);
    }
    // Whatever season is active, the calendar is that season's rounds plus its testing days.
    const testing = activeTesting ? withTimes(SCHEDULE_SEASON, [activeTesting])[0] : null;
    expect(calendar).toEqual(testing ? [testing, ...schedule] : schedule);
  });

  const day = (n: number) => cal27[0].sessions[n - 1];

  it('runs before the season: the hero names the test from the start, there is no year to wait for', () => {
    expect(winterBreakSeason(day(1).ts - 1, cal27)).toBe(0);
    expect(findNextSession(day(1).ts - 1, cal27)).toEqual({ event: cal27[0], session: day(1) });
    expect(winterBreakSeason(day(1).ts, cal27)).toBe(0);
    expect(findLiveSession(day(1).ts, cal27)).toEqual({ event: cal27[0], session: day(1) });
    expect(findFocusEvent(day(1).ts, cal27)).toBe(cal27[0]);
  });

  it('keeps each day live for its eight hours, then moves to the next one', () => {
    expect(findLiveSession(day(1).ts + 8 * HOUR - 1, cal27)).toEqual({ event: cal27[0], session: day(1) });
    expect(findLiveSession(day(1).ts + 8 * HOUR, cal27)).toBeNull();
    expect(findNextSession(day(1).ts + 8 * HOUR, cal27)).toEqual({ event: cal27[0], session: day(2) });
    expect(findLiveSession(day(4).ts + 4 * HOUR, cal27)).toEqual({ event: cal27[0], session: day(4) });
  });

  it('loads on demand for a season the site is not showing, and is null when there are none', async () => {
    const testing = await loadTesting(2027);
    expect(testing?.season).toBe(2027);
    expect(testing?.sessions.map(s => s.name)).toEqual(['Day 1', 'Day 2', 'Day 3', 'Day 4']);
    // The home page asks for the next season's testing between two seasons.
    await expect(loadTesting(2026)).resolves.toBeNull();
    await expect(loadTesting(2028)).resolves.toBeNull();
  });

  it('hands over to round 1 when the last test day is over', () => {
    const end = day(4).ts + 8 * HOUR;
    const fp1 = cal27[1].sessions[0];
    expect(findNextSession(end, cal27)).toEqual({ event: cal27[1], session: fp1 });
    expect(findFocusEvent(end, cal27)).toBe(cal27[1]);
    expect(winterBreakSeason(end, cal27)).toBe(0);
    expect(findLastSession(end, cal27)).toEqual({ event: cal27[0], session: day(4) });
    // And the season still ends the same way: the break starts when the last race is over.
    const last = cal27[cal27.length - 1].sessions[cal27[cal27.length - 1].sessions.length - 1];
    expect(winterBreakSeason(last.ts + sessionWindowMs(last), cal27)).toBe(SCHEDULE_SEASON + 1);
  });
});
