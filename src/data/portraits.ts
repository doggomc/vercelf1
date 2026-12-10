/* The one rule that turns a driver's portrait file into a CDN URL.
   Deliberately separate from the portrait map itself: the standings page needs
   a head-and-shoulders crop and a leader card's cut-out, but not the 24-entry
   map it would otherwise carry to build two URLs. */
import { SITE_SEASON } from '../season';
import { cdnImage } from './cdn-local';

const PORTRAIT_BASE = 'https://media.formula1.com/image/upload';
/* The CDN keeps one folder per season, named after the year, so the season on show chooses the
   folder. A driver the season's folder does not hold (a stand-in who has left, say) gets the
   season's fallback silhouette, which the CDN substitutes for a missing file. */
const FALLBACK_FILE = `common/f1/${SITE_SEASON}/fallback/driver/${SITE_SEASON}fallbackdriverright.webp`;
const FALLBACK = `d_common:f1:${SITE_SEASON}:fallback:driver:${SITE_SEASON}fallbackdriverright.webp`;

/** Jolpica's driverIds that differ from the portrait's own file key. */
export const PORTRAIT_ALIAS: Record<string, string> = {
  max_verstappen: 'verstappen',
  arvid_lindblad: 'lindblad',
  ryo_hirakawa: 'hirakawa',
};

/** Where the file for a driverId lives — `<team>/<code>` inside the season's folder — or null
 *  when the map has no entry. */
export type PortraitLookup = (driverId: string) => string | null;

/* The file itself is named after the season, the team and the code: 2027mercedesgeorus01right.webp. */
const filePath = (file: string) => {
  const [team, code] = file.split('/');
  return `common/f1/${SITE_SEASON}/${file}/${SITE_SEASON}${team}${code}right.webp`;
};

/** A head-and-shoulders crop for a table row or chip. The CDN crops to the face. */
export function headshotWith(lookup: PortraitLookup, driverId: string, size: 64 | 96 = 64): string {
  const file = lookup(driverId);
  const base = `${PORTRAIT_BASE}/c_thumb,g_face,z_0.9,w_${size},h_${size}/q_auto`;
  return cdnImage(file ? `${base}/${FALLBACK}/v1740000001/${filePath(file)}` : `${base}/v1740000001/${FALLBACK_FILE}`);
}

/** A cut-out from a named season's folder, for a `<team>/<code>` that season's map records.
 *  The same file rule as the season on show, with that season's own fallback silhouette. */
export function portraitOfSeason(file: string, season: number, width: 320 | 440 | 600): string {
  const [team, code] = file.split('/');
  const fallback = `d_common:f1:${season}:fallback:driver:${season}fallbackdriverright.webp`;
  return cdnImage(`${PORTRAIT_BASE}/c_lfill,w_${width}/q_auto/${fallback}/v1740000001/common/f1/${season}/${file}/${season}${team}${code}right.webp`);
}

/** A cut-out portrait at a render width. */
export function portraitWith(lookup: PortraitLookup, driverId: string, width: 320 | 440 | 600): string {
  const file = lookup(driverId);
  return cdnImage(file
    ? `${PORTRAIT_BASE}/c_lfill,w_${width}/q_auto/${FALLBACK}/v1740000001/${filePath(file)}`
    : `${PORTRAIT_BASE}/c_lfill,w_${width}/q_auto/v1740000001/${FALLBACK_FILE}`);
}
