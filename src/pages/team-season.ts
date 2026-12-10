/* Season results and statistics for one constructor in one season: wins, podiums, poles,
   1-2 finishes and per-round weekend points (race + sprint). Loaded only on
   /teams/<slug>/ and /teams/<slug>/<season>/ so the /teams grid stays lightweight. */

import { SITE_SEASON } from '../config';
import type { BakedSeason } from '../data/season-2026';
import type { BakedResult } from '../data/season-results';

export type CarEntryResult = {
  driverId: string;
  code: string;
  familyName: string;
  position: string;
  positionText: string;
  grid: string;
  points: string;
  status: string;
};

export type TeamRaceRound = {
  round: string;
  raceName: string;
  circuitId: string;
  date: string;
  results: CarEntryResult[];
};

export type TeamSeason = {
  races: TeamRaceRound[];
  sprints: TeamRaceRound[];
  round: string;
};

type DriverRecord = BakedSeason['drivers'][number]['Driver'];

/* One entry per constructor and season, so a page that switches season asks again. */
const cache = new Map<string, Promise<TeamSeason>>();

function mapEntry(driver: DriverRecord | undefined, row: BakedResult): CarEntryResult {
  return {
    driverId: row[1],
    code: driver?.code || driver?.familyName?.slice(0, 3).toUpperCase() || '\u2014',
    familyName: driver?.familyName ?? '',
    position: String(row[5]),
    positionText: row[6],
    grid: String(row[4]),
    points: String(row[3]),
    status: row[7],
  };
}

export function loadTeamSeason(constructorId: string, season: number = SITE_SEASON): Promise<TeamSeason> {
  const key = `${season}/${constructorId}`;
  const hit = cache.get(key);
  if (hit) return hit;
  /* Every season the site has finished is baked in (src/data/season-<year>-results.json), so a
     season is read from the site and never from the feed: a season whose rows cannot be read is
     a failed season, not a season without rounds, and the page says so rather than count zero
     podiums. A failed read is not kept: the next call tries again. */
  const promise = import('../data/baked-seasons')
    .then((module) => Promise.all([module.bakedSeason(season), module.bakedResults(season)]))
    .then(([standings, baked]) => {
      /* The season on show has no results until its first race: it has a season with no rounds,
         not a failed read. */
      if (season === SITE_SEASON && !baked) return { races: [], sprints: [], round: '0' };
      if (!standings || !baked) throw new Error(`The ${season} season is not baked into the site`);
      const rounds = new Map(baked.races.map((round) => [round[0], round]));
      const driverOf = new Map(standings.drivers.map((row) => [row.Driver.driverId, row.Driver]));
      /* The team's cars of each kind, round by round, in the order the feed lists a race. */
      const read = (rows: BakedResult[]): TeamRaceRound[] => {
        const byRound = new Map<number, BakedResult[]>();
        for (const row of rows) {
          if (row[2] !== constructorId) continue;
          const cars = byRound.get(row[0]);
          if (cars) cars.push(row); else byRound.set(row[0], [row]);
        }
        return [...byRound].sort((a, b) => a[0] - b[0]).map(([number, cars]) => {
          const round = rounds.get(number);
          return {
            round: String(number),
            raceName: round?.[1] ?? '',
            circuitId: round?.[2] ?? '',
            date: round?.[3] ?? '',
            results: cars.map((car) => mapEntry(driverOf.get(car[1]), car)),
          };
        });
      };
      const races = read(baked.results);
      const sprints = read(baked.sprints);
      const lastRound = Math.max(0, ...races.map((r) => Number(r.round)), ...sprints.map((r) => Number(r.round)));
      return { races, sprints, round: String(lastRound) };
    })
    .catch((error) => { cache.delete(key); throw error; });
  cache.set(key, promise);
  return promise;
}

export type TeamSeasonStats = {
  rounds: number;
  wins: number;
  sprintWins: number;
  podiums: number;
  poles: number;
  oneTwos: number;
};

export function teamSeasonStats(season: TeamSeason): TeamSeasonStats {
  let wins = 0;
  let podiums = 0;
  let poles = 0;
  let oneTwos = 0;

  for (const race of season.races) {
    let hasP1 = false;
    let hasP2 = false;
    for (const car of race.results) {
      const pos = Number(car.position);
      if (car.position === '1') { wins += 1; hasP1 = true; }
      if (car.position === '2') hasP2 = true;
      if (pos >= 1 && pos <= 3) podiums += 1;
      if (car.grid === '1') poles += 1;
    }
    if (hasP1 && hasP2) oneTwos += 1;
  }

  const sprintWins = season.sprints.reduce(
    (sum, race) => sum + race.results.filter((car) => car.position === '1').length,
    0,
  );

  return {
    rounds: season.races.length,
    wins,
    sprintWins,
    podiums,
    poles,
    oneTwos,
  };
}

export function carFinishToken(car: CarEntryResult): string {
  const txt = car.positionText;
  if (txt === 'D') return `${car.code} DSQ`;
  if (txt === 'W' || txt === 'F') return `${car.code} DNS`;
  if (txt === 'R' || (car.status && !/^(Finished|\+\d+ Laps?)$/.test(car.status) && !/^\d+$/.test(txt))) {
    return `${car.code} DNF`;
  }
  if (/^\d+$/.test(txt || car.position)) return `${car.code} P${txt || car.position}`;
  return `${car.code} ${txt || car.position || '—'}`;
}

export type TeamRoundRow = {
  round: string;
  raceName: string;
  circuitId: string;
  finishes: string;
  points: number;
  won: boolean;
};

export function teamRoundRows(season: TeamSeason): TeamRoundRow[] {
  const sprintByRound = new Map<string, TeamRaceRound>(season.sprints.map((s) => [s.round, s]));
  return season.races.map((race) => {
    const ordered = [...race.results].sort((a, b) => {
      const pa = /^\d+$/.test(a.positionText) ? Number(a.position) : 999;
      const pb = /^\d+$/.test(b.positionText) ? Number(b.position) : 999;
      return pa - pb;
    });
    const finishes = ordered.map(carFinishToken).join(' · ');
    const racePts = race.results.reduce((sum, car) => sum + (Number(car.points) || 0), 0);
    const sprintPts = (sprintByRound.get(race.round)?.results ?? []).reduce((sum, car) => sum + (Number(car.points) || 0), 0);
    return {
      round: race.round,
      raceName: race.raceName,
      circuitId: race.circuitId,
      finishes,
      points: racePts + sprintPts,
      won: race.results.some((car) => car.position === '1'),
    };
  });
}
