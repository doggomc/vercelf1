/* Everything a past season's grid needs once the visitor asks for that season, in one chunk:
   each driver's official cut-out of that season where the library has one and the site's own
   photograph where it has none, each constructor's car, and the link to each driver's page of
   that season. The page's own card renderer knows one kind of portrait, so the picture is
   swapped into the card it already drew rather than taught to every caller, and a driver with
   neither picture keeps the portrait the card was drawn with. */
import { seasonNumber } from '../data/driver-numbers';
import { pastDriverHref } from '../data/past-driver-seasons';
import { pastDriverPhoto } from '../data/past-photos';
import { pastCar } from '../data/past-car';
import { pastPortraitOf } from '../data/past-portraits';
import type { StandingRow } from './driver-core';

export { pastCar, pastDriverPhoto, pastDriverHref };

/** The season's rows with the number each driver raced under in it. The feed's record of a
 *  driver holds the number he is known by today, so every season of his would show that one. */
export function numberedRows(rows: StandingRow[], season: number): StandingRow[] {
  return rows.map((row) => ({ ...row, Driver: { ...row.Driver, permanentNumber: seasonNumber(season, row.Driver.driverId) } }));
}

export function paintPortraits(grid: HTMLElement, rows: StandingRow[], season: number,
  photo: (id: string | null | undefined) => string | null): void {
  grid.querySelectorAll<HTMLImageElement>('.driver-portrait img').forEach((img, index) => {
    const id = rows[index]?.Driver.driverId;
    const official = pastPortraitOf(id, season, 440);
    const well = img.parentElement;
    if (official) {
      img.src = official.src;
      img.width = 600;
      img.height = official.square ? 600 : 1875;
      if (official.square) well?.classList.add('is-square');
    } else {
      const src = photo(id);
      if (!src) return;
      img.src = src;
      img.width = 400;
      img.height = 500;
      well?.classList.add('is-photo');
    }
    img.loading = 'lazy';
  });
}
