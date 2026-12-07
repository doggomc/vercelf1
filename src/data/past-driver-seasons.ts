/* The driver pages of the seasons before the one on show: which driver has a page in which
   season. The list is src/data/past-driver-seasons.json, written by
   scripts/past-driver-seasons.py from Jolpica's final standings; scripts/driver-pages.ts writes
   one page per driver and season from the same list, so a link here never points at a page the
   build did not write. Loaded only by the pages that link or switch to a past season. */
import index from './past-driver-seasons.json';
import { slugify } from './slugs';

type Entry = { slug: string; name: string; seasons: number[] };

const bySlug = new Map<string, number[]>((index.drivers as Entry[]).map(driver => [driver.slug, driver.seasons]));

/** The past seasons a driver has a page for, oldest first. */
export const pastDriverSeasons = (slug: string): number[] => bySlug.get(slug) ?? [];

/** The address of a driver's page for a past season, or null when the build wrote none.
 *  A name that ends in "Jr." is tried without it as well: the winners of past seasons are
 *  recorded from a second source (src/data/past-winners.ts) that keeps the suffix where
 *  Jolpica's standings, and so the index, do not. */
export const pastDriverHref = (fullName: string, season: number): string | null => {
  for (const name of [fullName, fullName.replace(/\s+jr\.?$/i, '')]) {
    const slug = slugify(name);
    if (bySlug.get(slug)?.includes(season)) return `/drivers/${slug}/${season}/`;
  }
  return null;
};
