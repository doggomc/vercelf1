import { describe, expect, it } from 'vitest';
import { SCHEDULE_SEASON } from '../src/data/schedule';
import { calendar, findNextSession, sessionWindowMs, winterBreakSeason } from '../src/services/weekend';

/* The calendar on show: the rounds of the active season, preceded by its testing days when it has any. */
const first = calendar[0].sessions[0];
const lastEvent = calendar[calendar.length - 1];
const last = lastEvent.sessions[lastEvent.sessions.length - 1];
const seasonEnd = last.ts + sessionWindowMs(last);

describe('winter break', () => {
  it('waits for the season on show before its first session', () => {
    expect(winterBreakSeason(first.ts - 1)).toBe(SCHEDULE_SEASON);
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
