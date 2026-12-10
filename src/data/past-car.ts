/* The picture of a car on a page of a season before the one on show: the site's credited
   photograph where it has one (src/data/past-photos.ts, written by scripts/past-photos.py), and
   the library's own render for the newest past season, which became past before every one of its
   cars had a photograph (src/data/past-cars-2026.ts). */
import { teamCarOf } from './team-art';
import { PAST_CAR_CDN } from './past-cars-2026';
import { PAST_CAR, type PastCar } from './past-photos';

export const pastCar = (season: number, constructorId: string | null | undefined): PastCar | null => {
  const hit = constructorId ? PAST_CAR[season]?.[constructorId] : undefined;
  if (hit) return { chassis: hit[0], src: `/assets/past-cars/${season}/${hit[1]}.webp` };
  const cdn = constructorId ? PAST_CAR_CDN[season]?.[constructorId] : undefined;
  return cdn ? { chassis: cdn[0], src: teamCarOf(season, cdn[1], 480) } : null;
};
