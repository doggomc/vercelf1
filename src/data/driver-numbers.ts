/* The number a driver races under in a season the feed has no standings for. The feed's own
   record of a driver holds the number he is known by today, not the one a season that has not
   started will give him, so the numbers the site knows for such a season are kept here. */
const SEASON_NUMBERS: Record<number, Record<string, string>> = {
  /* Lando Norris carried the champion's 1 through 2026; he is not the champion any more. */
  2027: { norris: '4' },
};

/** That number, or '' when the site does not know it for that season. */
export const seasonNumber = (season: number, driverId: string): string => SEASON_NUMBERS[season]?.[driverId] ?? '';
