/* Season detail for one driver: every round finished, the sprints, the totals the
   stat cards print, and the teammate head-to-head. Profile-page only, so a card
   on the grid never downloads it. */

import { SITE_SEASON } from '../config';
import { haasSeasonRole } from '../data/driver-lineup';
import type { BakedResult, BakedRound } from '../data/season-results';
import { ordinal, type DriverRef, type StandingRow } from './driver-core';

export type SeasonRow = {
  round: string;
  raceName: string;
  circuitId: string;
  date: string;
  position: string;
  positionText: string;
  grid: string;
  points: string;
  status: string;
};

export type Season = {
  rows: SeasonRow[];
  sprints: SeasonRow[];
  round: string;
};

/** One driver, the whole season: finishes and sprints, keyed by round. */
const seasonCache = new Map<string, Promise<Season>>();

function toRow(round: BakedRound | undefined, row: BakedResult): SeasonRow {
  return {
    round: String(row[0]),
    raceName: round?.[1] ?? '',
    circuitId: round?.[2] ?? '',
    date: round?.[3] ?? '',
    position: String(row[5]),
    positionText: row[6],
    grid: String(row[4]),
    points: String(row[3]),
    status: row[7],
  };
}

export function loadSeason(driverId: string, season: number = SITE_SEASON, withSprints = true): Promise<Season> {
  const key = `${season}:${driverId}:${withSprints ? 1 : 0}`;
  const hit = seasonCache.get(key);
  if (hit) return hit;
  /* Every season the site has finished is baked in (src/data/season-<year>-results.json), so a
     season is read from the site and never from the feed. A season that is not baked has no
     results to show, and a failed read is not kept: the next call tries again. */
  const promise = import('../data/baked-seasons')
    .then((module) => module.bakedResults(season))
    .then((baked) => {
      if (!baked) throw new Error(`The ${season} season is not baked into the site`);
      const rounds = new Map(baked.races.map((round) => [round[0], round]));
      const read = (rows: BakedResult[]) => rows.filter((row) => row[1] === driverId).map((row) => toRow(rounds.get(row[0]), row));
      const byRound = (a: SeasonRow, b: SeasonRow) => Number(a.round) - Number(b.round);
      const rows = read(baked.results).sort(byRound);
      const sprintRows = withSprints ? read(baked.sprints).sort(byRound) : [];
      const lastRound = Math.max(0, ...rows.map((row) => Number(row.round)), ...sprintRows.map((row) => Number(row.round)));
      return { rows, sprints: sprintRows, round: String(lastRound) };
    })
    .catch((error) => { seasonCache.delete(key); throw error; });
  seasonCache.set(key, promise);
  return promise;
}

/** Totals for the stat cards. Counted from the results, never estimated. */
export type SeasonStats = {
  starts: number; wins: number; sprintWins: number; podiums: number;
  poles: number; bestFinish: string; bestFinishText: string;
  pointsFinishes: number;
};

export function seasonStats(season: Season): SeasonStats {
  const finished = season.rows;
  const wins = finished.filter((row) => row.position === '1').length;
  const best = finished.reduce<SeasonRow | null>((best, row) => {
    if (Number(row.position) <= 0) return best;
    return !best || Number(row.position) < Number(best.position) ? row : best;
  }, null);
  return {
    starts: finished.length,
    wins,
    sprintWins: season.sprints.filter((row) => row.position === '1').length,
    podiums: finished.filter((row) => Number(row.position) > 0 && Number(row.position) <= 3).length,
    poles: finished.filter((row) => row.grid === '1').length,
    bestFinish: best?.position ?? '\u2014',
    bestFinishText: best ? ordinal(Number(best.position)) : '\u2014',
    pointsFinishes: finished.filter((row) => Number(row.points) > 0).length,
  };
}

/**
 * The teammate is the other driver in the same constructor this season. Their
 * head-to-head is read from the two results sets, so it needs no extra request.
 */
export function teammateOf(rows: StandingRow[], driver: DriverRef, season: number = SITE_SEASON): StandingRow | null {
  const mine = rows.find((row) => row.Driver.driverId === driver.driverId);
  const team = mine?.Constructors?.[0]?.name;
  if (!team) return null;
  if (season === SITE_SEASON && SITE_SEASON === 2026 && mine?.Constructors?.[0]?.constructorId === 'haas') {
    const role = haasSeasonRole(driver.driverId);
    const target = role === 'brazil-entry' && driver.driverId === 'bearman' ? 'rafael_camara'
      : role === 'brazil-entry' || role === 'former' || role === 'mexico-stand-in' ? 'bearman' : null;
    return target ? rows.find(row => row.Driver.driverId === target && row.Constructors?.[0]?.constructorId === 'haas') ?? null : null;
  }
  return rows.find((row) => row.Driver.driverId !== driver.driverId && row.Constructors?.[0]?.name === team) ?? null;
}

/** Rounds both drivers finished, and who came out ahead in each. */
export function teammateBattle(mine: Season, theirs: Season): { shared: number; ahead: number; behind: number } {
  const byRound = new Map(theirs.rows.map((row) => [row.round, Number(row.position)]));
  let shared = 0, ahead = 0, behind = 0;
  for (const row of mine.rows) {
    const other = byRound.get(row.round);
    if (other === undefined) continue;
    const minePos = Number(row.position);
    if (!minePos || !other) continue;
    shared += 1;
    if (minePos < other) ahead += 1;
    else if (minePos > other) behind += 1;
  }
  return { shared, ahead, behind };
}
