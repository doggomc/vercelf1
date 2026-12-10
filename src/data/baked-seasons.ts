/* Every season the site has finished, baked in by scripts/bake-season.mjs so its pages load
   without the API: the standings and the winner of every round, every race, sprint and
   qualifying result, and — for a season the site holds no calendar file of its own for — its
   weekends.

   The files are loaded one season at a time, on demand, so a page downloads only the season it
   shows and none of them is part of a page's first load. tests/baked-seasons.test.ts fails if a
   season the switchers offer is missing here, or if its files disagree with each other. */
import type { BakedSeason } from './season-2026';
import type { BakedSeasonResults } from './season-results';

type Session = { date?: string; time?: string };
export type BakedWeekend = {
  round: string;
  raceName: string;
  date: string;
  time?: string;
  Circuit: { circuitId?: string; circuitName?: string; Location: { lat?: string; long?: string; locality?: string; country?: string } };
  FirstPractice?: Session;
  SecondPractice?: Session;
  ThirdPractice?: Session;
  Qualifying?: Session;
  SprintQualifying?: Session;
  Sprint?: Session;
};
/** A season's weekends in the shape the feed sends its calendar in. */
export type BakedCalendar = { MRData: { RaceTable: { Races: BakedWeekend[] } } };

/* One entry per season and file. A JSON file is imported directly; 2026 is imported through the
   modules the pages already load it from, so the build holds one copy of it. */
const standings: Record<number, () => Promise<BakedSeason>> = {
  2015: () => import('./season-2015.json').then((module) => module.default as unknown as BakedSeason),
  2016: () => import('./season-2016.json').then((module) => module.default as unknown as BakedSeason),
  2017: () => import('./season-2017.json').then((module) => module.default as unknown as BakedSeason),
  2018: () => import('./season-2018.json').then((module) => module.default as unknown as BakedSeason),
  2019: () => import('./season-2019.json').then((module) => module.default as unknown as BakedSeason),
  2020: () => import('./season-2020.json').then((module) => module.default as unknown as BakedSeason),
  2021: () => import('./season-2021.json').then((module) => module.default as unknown as BakedSeason),
  2022: () => import('./season-2022.json').then((module) => module.default as unknown as BakedSeason),
  2023: () => import('./season-2023.json').then((module) => module.default as unknown as BakedSeason),
  2024: () => import('./season-2024.json').then((module) => module.default as unknown as BakedSeason),
  2025: () => import('./season-2025.json').then((module) => module.default as unknown as BakedSeason),
  2026: () => import('./season-2026').then((module) => module.SEASON_2026),
};
const results: Record<number, () => Promise<BakedSeasonResults>> = {
  2015: () => import('./season-2015-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2016: () => import('./season-2016-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2017: () => import('./season-2017-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2018: () => import('./season-2018-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2019: () => import('./season-2019-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2020: () => import('./season-2020-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2021: () => import('./season-2021-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2022: () => import('./season-2022-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2023: () => import('./season-2023-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2024: () => import('./season-2024-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2025: () => import('./season-2025-results.json').then((module) => module.default as unknown as BakedSeasonResults),
  2026: () => import('./season-2026-results').then((module) => module.SEASON_2026_RESULTS),
};
const calendars: Record<number, () => Promise<BakedCalendar>> = {
  2015: () => import('./season-2015-calendar.json').then((module) => module.default),
  2016: () => import('./season-2016-calendar.json').then((module) => module.default),
  2017: () => import('./season-2017-calendar.json').then((module) => module.default),
  2018: () => import('./season-2018-calendar.json').then((module) => module.default),
  2019: () => import('./season-2019-calendar.json').then((module) => module.default),
  2020: () => import('./season-2020-calendar.json').then((module) => module.default),
  2021: () => import('./season-2021-calendar.json').then((module) => module.default),
  2022: () => import('./season-2022-calendar.json').then((module) => module.default),
  2023: () => import('./season-2023-calendar.json').then((module) => module.default),
  2024: () => import('./season-2024-calendar.json').then((module) => module.default),
  2025: () => import('./season-2025-calendar.json').then((module) => module.default),
  2026: () => import('./season-2026-calendar.json').then((module) => module.default),
};

/** Every season the site holds, oldest first. */
export const BAKED_SEASONS: readonly number[] = Object.keys(standings).map(Number).sort((a, b) => a - b);

export const isBaked = (season: number): boolean => Object.hasOwn(standings, season);

const loaded = new Map<string, Promise<unknown>>();
/** A season's file is fetched once per visit. A failed fetch is not kept, so it can be tried again. */
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  let pending = loaded.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = load().catch((error: unknown) => { loaded.delete(key); throw error; });
    loaded.set(key, pending);
  }
  return pending;
}

/** A season's standings and winners, or null for a season the site does not hold. */
export function bakedSeason(season: number): Promise<BakedSeason | null> {
  const load = standings[season];
  return load ? once(`standings ${season}`, load) : Promise.resolve(null);
}

/** A season's rounds and every race, sprint and qualifying row, or null for a season the site
 *  does not hold. */
export function bakedResults(season: number): Promise<BakedSeasonResults | null> {
  const load = results[season];
  return load ? once(`results ${season}`, load) : Promise.resolve(null);
}

/** A season's weekends, or null for a season the site does not hold (the season on show and the
 *  one after it have calendar files of their own, and need none here). */
export function bakedCalendar(season: number): Promise<BakedCalendar | null> {
  const load = calendars[season];
  return load ? once(`calendar ${season}`, load) : Promise.resolve(null);
}

/** A row in the shape the feed sends one in, so a page draws baked and fetched rows with the
 *  same code. The names come from the season's standings, which hold every driver who raced. */
export type BakedRoundRow = {
  position: string | null;
  positionText?: string;
  grid?: string;
  points?: string;
  status?: string;
  Q1?: string;
  Q2?: string;
  Q3?: string;
  Time?: { time: string };
  Driver: { driverId: string; givenName: string; familyName: string };
  Constructor: { constructorId: string; name: string };
};

/** The rows of one round: null for a season the site does not hold, [] when it holds none. */
export async function bakedRound(season: number, round: number, kind: 'results' | 'sprint' | 'qualifying'): Promise<BakedRoundRow[] | null> {
  const [table, rows] = await Promise.all([bakedSeason(season), bakedResults(season)]);
  if (!table || !rows) return null;
  const driverOf = new Map(table.drivers.map((row) => [row.Driver.driverId, row.Driver]));
  const constructorOf = new Map(table.constructors.map((row) => [row.Constructor.constructorId, row.Constructor]));
  const who = (driverId: string, constructorId: string) => ({
    Driver: driverOf.get(driverId) ?? { driverId, givenName: '', familyName: '' },
    Constructor: constructorOf.get(constructorId) ?? { constructorId, name: '' },
  });
  if (kind === 'qualifying') {
    return rows.qualifying.filter((row) => row[0] === round).map(([, driverId, constructorId, position, Q1, Q2, Q3]) => ({
      position: position === null ? null : String(position), Q1, Q2, Q3, ...who(driverId, constructorId),
    }));
  }
  return rows[kind === 'sprint' ? 'sprints' : 'results'].filter((row) => row[0] === round).map(([, driverId, constructorId, points, grid, place, positionText, status, time]) => ({
    position: String(place), positionText, grid: String(grid), points: String(points), status,
    ...(time ? { Time: { time } } : {}), ...who(driverId, constructorId),
  }));
}
