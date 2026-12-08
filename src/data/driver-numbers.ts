/* The number a driver races under in each season. The feed's own record of a driver holds the
   number he is known by today, so a page of another season would show that one number for every
   season he raced: this list is the number each race entry actually carried.
   src/data/driver-numbers.json is written by scripts/driver-numbers.py from the race results of
   every finished season; the numbers of a season that has not started are kept here by hand, as
   no race has carried them yet. */
import index from './driver-numbers.json';

type SeasonNumbers = Record<string, Record<string, string>>;

const SEASONS = index.seasons as SeasonNumbers;
/* season -> constructorId -> driverId -> number, for a driver who changed teams during a season
   and carried a different number for the team he left. */
const TEAMS = index.teams as Record<string, Record<string, Record<string, string>>>;

/* Numbers of a season the feed has no results for. */
const UPCOMING: SeasonNumbers = {
  /* Lando Norris carried the champion's 1 through 2026; he is not the champion any more. */
  2027: { norris: '4' },
};

/** The number he raced under in that season, or '' when the site does not know it. A team page
 *  asks with the team it is about: a driver who changed teams during a season can have carried
 *  a different number for each. */
export const seasonNumber = (season: number, driverId: string, constructorId = ''): string =>
  TEAMS[season]?.[constructorId]?.[driverId] ?? SEASONS[season]?.[driverId] ?? UPCOMING[season]?.[driverId] ?? '';
