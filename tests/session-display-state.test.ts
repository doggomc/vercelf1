import { describe, expect, it } from 'vitest';
import { inScheduledSessionWindow } from '../src/features/session-display-state';
describe('estimated session display window', () => {
  it('does not call a race live before its start or after its estimated end', () => {
    const race = {slug: 'race', ts: 1_000_000_000};
    expect(inScheduledSessionWindow(race, race.ts - 1)).toBe(false);
    expect(inScheduledSessionWindow(race, race.ts)).toBe(true);
    expect(inScheduledSessionWindow(race, race.ts + 2 * 60 * 60_000)).toBe(false);
    expect(inScheduledSessionWindow(race, race.ts + 4 * 60 * 60_000)).toBe(false);
  });
  it('bounds practice and qualifying without changing playback windows', () => {
    const session = {slug: 'qualifying', ts: 1_000_000_000};
    expect(inScheduledSessionWindow(session, session.ts + 60 * 60_000)).toBe(true);
    expect(inScheduledSessionWindow(session, session.ts + 75 * 60_000)).toBe(false);
  });
});
