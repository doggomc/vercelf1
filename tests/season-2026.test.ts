import { describe, expect, it, vi } from 'vitest';
import { SITE_SEASON } from '../src/config';

/* The 2026 calendar ran 23 rounds; SEASON_ROUNDS counts the season on show, 2027's 24. */
const ROUNDS_2026 = 23;
import { SEASON_2026 } from '../src/data/season-2026';
import { SEASON_2026_RESULTS } from '../src/data/season-2026-results';
import { loadProgression } from '../src/features/standings-progression';

/* Every classified result of the season, race and sprint. */
const all = [...SEASON_2026_RESULTS.results, ...SEASON_2026_RESULTS.sprints];
/* The points a driver (column 1) or a constructor (column 2) scored in them. */
const sum = (column: 1 | 2, key: string) => all.reduce((total, row) => total + (row[column] === key ? row[3] : 0), 0);

describe('the baked 2026 season', () => {
  it('is the season before the one on show, complete to its last round', () => {
    expect(SITE_SEASON).toBe(2027);
    expect(SEASON_2026.season).toBe(2026);
    expect(SEASON_2026.round).toBe(ROUNDS_2026);
    expect(SEASON_2026.winners.map((winner) => winner.round)).toEqual(Array.from({ length: ROUNDS_2026 }, (_, index) => index + 1));
  });

  it('adds up: every total in the standings is the sum of the results it is baked from', () => {
    for (const row of SEASON_2026.drivers) {
      expect(sum(1, row.Driver.driverId), row.Driver.driverId).toBeCloseTo(Number(row.points), 3);
    }
    for (const row of SEASON_2026.constructors) {
      expect(sum(2, row.Constructor.constructorId), row.Constructor.constructorId).toBeCloseTo(Number(row.points), 3);
    }
  });

  it('names the winner of every round: the driver who scored most in that race', () => {
    for (const { round, Driver } of SEASON_2026.winners) {
      const race = SEASON_2026_RESULTS.results.filter((row) => row[0] === round);
      const winner = race.find((row) => row[1] === Driver.driverId);
      expect(winner, `round ${round}`).toBeDefined();
      expect(winner![3], `round ${round}`).toBe(Math.max(...race.map((row) => row[3])));
    }
  });

  it('draws the points progression without asking the API', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    try {
      const data = await loadProgression(2026);
      expect(fetch).not.toHaveBeenCalled();
      expect(data.rounds).toHaveLength(ROUNDS_2026);
      expect(data.drivers[0].values.at(-1)).toBe(Number(SEASON_2026.drivers[0].points));
      expect(data.constructors[0].values.at(-1)).toBe(Number(SEASON_2026.constructors[0].points));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
