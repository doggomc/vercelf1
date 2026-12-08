/* The shape of a baked season's results file (src/data/season-<year>-results.json), written by
   scripts/bake-season.mjs. Every row is a list, which keeps the file small; the positions in the
   lists are the order of the values in the file. */

export type BakedRound = [round: number, raceName: string, circuitId: string, date: string];

/** A race or sprint result. `position` is the place the feed lists the car in (a retired car
 *  keeps the place it is listed at); `positionText` is what the feed prints for it ('7', or 'R',
 *  'W', 'D', 'N', 'F'); `time` is the finishing time or gap, empty for a car given none. */
export type BakedResult = [
  round: number, driverId: string, constructorId: string, points: number, grid: number,
  position: number, positionText: string, status: string, time: string,
];

/** A qualifying time. `position` is null for a driver who set none. */
export type BakedQualifying = [
  round: number, driverId: string, constructorId: string, position: number | null,
  Q1: string, Q2: string, Q3: string,
];

export type BakedSeasonResults = {
  races: BakedRound[];
  results: BakedResult[];
  sprints: BakedResult[];
  qualifying: BakedQualifying[];
};
