/* Every classified result of the 2026 season, baked in by scripts/bake-season.mjs, with the
   season's rounds and qualifying times: one row per result. The standings page's points
   progression is drawn from these instead of paging through the API, and is checked against the
   baked standings it is shown beside. Loaded only when the charts come into view.

   The row types describe every baked season's results file; they live in ./season-results. */
import rows from './season-2026-results.json';
import type { BakedSeasonResults } from './season-results';

export type { BakedResult } from './season-results';

/** The rows are read as the lists they hold: the JSON's own type is a list of numbers and
 *  strings, which says nothing about their order. */
export const SEASON_2026_RESULTS = rows as unknown as BakedSeasonResults;
