/* The official logo and car render of a constructor in a season, on the F1 media CDN. The CDN
   keeps one folder per season, named after the year, so a page of any season reads the same rule
   with that season's year. `folder` is the constructor's folder in that season: the season on
   show takes it from the grid's own roster, another season from src/data/past-team-seasons.json. */
import { cdnImage } from './cdn-local';

const BASE = 'https://media.formula1.com/image/upload';

export const teamLogoOf = (season: number, folder: string, w: number) =>
  cdnImage(`${BASE}/c_lfill,w_${w}/q_auto/v1740000001/common/f1/${season}/${folder}/${season}${folder}logowhite.webp`);

export const teamCarOf = (season: number, folder: string, w: number) =>
  cdnImage(`${BASE}/c_lfill,w_${w}/q_auto/v1740000001/common/f1/${season}/${folder}/${season}${folder}carright.webp`);
