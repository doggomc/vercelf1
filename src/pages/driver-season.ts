/* Season detail for one driver: every round finished, the sprints, the totals the
   stat cards print, and the teammate head-to-head. Profile-page only, so a card
   on the grid never downloads it. */

import { JOLPI, SITE_SEASON } from '../config';
import { haasSeasonRole } from '../data/driver-lineup';
import { fetchJson } from '../services/api';
import { withRetry } from '../services/retry';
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
  laps: string;
};

export type Season = {
  rows: SeasonRow[];
  sprints: SeasonRow[];
  round: string;
};

type RawResult = {
  position: string; positionText: string; grid: string; points: string;
  status: string; laps: string; Driver: { driverId: string };
};
type RawRace = {
  round: string; raceName: string; date: string;
  Circuit?: { circuitId?: string };
  Results?: RawResult[];
  SprintResults?: RawResult[];
};
type RawRaces = { MRData?: { RaceTable?: { Races?: RawRace[] } } };

/** One driver, the whole season: finishes and sprints, keyed by round. */
const seasonCache = new Map<string, Promise<Season>>();

/** The first season the feed records a sprint for; an earlier season is asked for results only. */
const FIRST_SPRINT_SEASON = 2021;

function toRow(race: RawRace, result: RawResult): SeasonRow {
  return {
    round: race.round,
    raceName: race.raceName,
    circuitId: race.Circuit?.circuitId ?? '',
    date: race.date,
    /* Every feed names the place twice; the text is the one that is always there. */
    position: result.position ?? result.positionText ?? '',
    positionText: result.positionText ?? result.position ?? '',
    grid: result.grid,
    points: result.points,
    status: result.status,
    laps: result.laps,
  };
}

export function loadSeason(driverId: string, season: number = SITE_SEASON, withSprints = true): Promise<Season> {
  const key = `${season}:${driverId}:${withSprints ? 1 : 0}`;
  const hit = seasonCache.get(key);
  if (hit) return hit;
  /* The results are the page's table and three of its stat cards, so a request that fails is
     tried again and then thrown: a season with no rounds yet is an answer, a failed request is not. */
  const results = withRetry(() => fetchJson<RawRaces>(`${JOLPI}/${season}/drivers/${driverId}/results.json`));
  /* A sprint that fails to load costs its column, not the page. */
  const sprints = withSprints && season >= FIRST_SPRINT_SEASON
    ? fetchJson<RawRaces>(`${JOLPI}/${season}/drivers/${driverId}/sprint.json`).catch(() => null)
    : Promise.resolve(null);
  const promise = Promise.all([results, sprints]).then(([raceData, sprintData]) => {
    const read = (data: RawRaces | null, kind: 'Results' | 'SprintResults') =>
      (data?.MRData?.RaceTable?.Races ?? []).flatMap((race) =>
        (race[kind] ?? []).filter((result) => result.Driver?.driverId).map((result) => toRow(race, result)));
    const rows = read(raceData, 'Results').sort((a, b) => Number(a.round) - Number(b.round));
    const sprintRows = read(sprintData, 'SprintResults').sort((a, b) => Number(a.round) - Number(b.round));
    const lastRound = Math.max(0, ...rows.map((row) => Number(row.round)), ...sprintRows.map((row) => Number(row.round)));
    return { rows, sprints: sprintRows, round: String(lastRound) };
  }).catch((error) => { seasonCache.delete(key); throw error; });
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
