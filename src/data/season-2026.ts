/* The 2026 season as the site shows it: the final standings and the winner of every round, baked
   in by scripts/bake-season.mjs so the Drivers, Teams, Schedule and Standings pages load without
   asking the API. Every page that shows the season imports this on demand, so it is a chunk of
   its own that a visitor downloads once and the browser caches; re-run the script to refresh it
   and commit the JSON.

   The rows keep the feed's own shape, trimmed to the fields the pages read, so a baked row and a
   row the API sends are the same thing to every renderer. */
import baked from './season-2026.json';

export type BakedDriverRow = {
  position: string;
  positionText?: string;
  points: string;
  wins: string;
  Driver: {
    driverId: string;
    givenName: string;
    familyName: string;
    permanentNumber?: string;
    code?: string;
    nationality?: string;
  };
  Constructors: Array<{ name: string; constructorId: string }>;
};

export type BakedConstructorRow = {
  position: string;
  points: string;
  wins: string;
  Constructor: { name: string; constructorId: string };
};

export type BakedWinner = {
  round: number;
  Driver: { driverId: string; givenName: string; familyName: string };
  Constructor: { name: string; constructorId: string };
};

export type BakedSeason = {
  season: number;
  /** The last round the standings include. */
  round: number;
  bakedAt: string;
  drivers: BakedDriverRow[];
  constructors: BakedConstructorRow[];
  winners: BakedWinner[];
};

export const SEASON_2026: BakedSeason = baked;
