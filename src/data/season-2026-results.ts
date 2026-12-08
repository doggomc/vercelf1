/* Every classified result of the 2026 season, baked in by scripts/bake-season.mjs: one row per
   result, [round, driverId, constructorId, points]. The standings page's points progression is
   drawn from these instead of paging through the API, and is checked against the baked standings
   it is shown beside. Loaded only when the charts come into view. */
import rows from './season-2026-results.json';

export type BakedResult = [round: number, driverId: string, constructorId: string, points: number];

/** The rows are read as the four values they hold: the JSON's own type is a list of numbers and
 *  strings, which says nothing about their order. */
export const SEASON_2026_RESULTS = rows as { results: BakedResult[]; sprints: BakedResult[] };
