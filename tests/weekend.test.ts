import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SCHEDULE_SEASON, withTimes } from '../src/data/schedule';
import { rawTesting2027 } from '../src/data/schedule-2027';
import { calendar, findNextSession, sessionWindowMs, winterBreakSeason } from '../src/services/weekend';

/* The calendar on show: the rounds of the active season, preceded by its testing days when it has any. */
const first = calendar[0].sessions[0];
const lastEvent = calendar[calendar.length - 1];
const last = lastEvent.sessions[lastEvent.sessions.length - 1];
const seasonEnd = last.ts + sessionWindowMs(last);

describe('winter break', () => {
  it('waits for the season on show before its first session, unless it opens with testing', () => {
    // 2026 opens with a race, so the hero announces the season's pre-testing while it waits. A
    // season that opens with its test days is already here, so there is no break to show.
    expect(winterBreakSeason(first.ts - 1)).toBe(calendar[0].round === 0 ? 0 : SCHEDULE_SEASON);
  });

  it('labels the break as Pre-Season Testing', () => {
    const home = readFileSync(new URL('../src/pages/home.ts', import.meta.url), 'utf8');
    expect(home).toContain("wrapWords('Pre-Season')");
    expect(home).toContain("wrapWords('Testing')");
    expect(home).toContain("document.title = 'Pre-Season Testing — FreeF1'");
    expect(home).not.toContain('Season Pre-Testing');
    expect(home).not.toContain('Season Pre-Season Testing');
  });

  it('is not the break while the season runs: live, between sessions, or in the last minutes', () => {
    expect(winterBreakSeason(first.ts)).toBe(0);
    expect(winterBreakSeason(last.ts)).toBe(0);
    expect(winterBreakSeason(seasonEnd - 1)).toBe(0);
    expect(findNextSession(seasonEnd - 1)).not.toBeNull();
  });

  it('looks forward to the next season the moment the last session is over', () => {
    expect(winterBreakSeason(seasonEnd)).toBe(SCHEDULE_SEASON + 1);
    expect(findNextSession(seasonEnd)).toBeNull();
  });
});

/* A season that opens with pre-season testing, as 2027 does. The site is already on it, so there
   is no year to wait for: the hero names the test from the moment the switch is made. */
describe('before a season that opens with testing', () => {
  const testing = withTimes(2027, [rawTesting2027])[0];
  const day1 = testing.sessions[0];

  it('is not the winter break: the first test day is simply the next session', () => {
    expect(winterBreakSeason(day1.ts - 1, [testing])).toBe(0);
    expect(findNextSession(day1.ts - 1, [testing])).toEqual({ event: testing, session: day1 });
  });

  it('still ends the season the same way', () => {
    const lastDay = testing.sessions[testing.sessions.length - 1];
    expect(winterBreakSeason(lastDay.ts + sessionWindowMs(lastDay), [testing])).toBe(SCHEDULE_SEASON + 1);
  });
});
