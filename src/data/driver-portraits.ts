/* The grid as the Drivers page and the driver profiles need it.
   Everything here is either a fact the calendar already knows (the circuit a round
   is run at, the country whose flag flies over it) or a fixed sports fact (the
   country a team is licensed in, the colours it races in). No biography is invented:
   profiles are assembled from the championship and result tables the backend serves.

   Each portrait is the driver's `<team>/<code>` on the CDN. The team folder and the code
   are the same in every season the driver races in; the year in the path and in the file
   name comes from the season on show (see portraits.ts), so one map serves them all. */

export const DRIVER_PORTRAIT: Record<string, string> = {
  antonelli: 'mercedes/andant01',
  russell: 'mercedes/georus01',
  leclerc: 'ferrari/chalec01',
  hamilton: 'ferrari/lewham01',
  norris: 'mclaren/lannor01',
  piastri: 'mclaren/oscpia01',
  verstappen: 'redbullracing/maxver01',
  hadjar: 'redbullracing/isahad01',
  lawson: 'racingbulls/lialaw01',
  lindblad: 'racingbulls/arvlin01',
  tsunoda: 'racingbulls/yuktsu01',
  gasly: 'alpine/piegas01',
  colapinto: 'alpine/fracol01',
  ocon: 'haasf1team/estoco01',
  bearman: 'haasf1team/olibea01',
  rafael_camara: 'haas/rafcam01',
  hirakawa: 'haasf1team/ryohir01',
  hulkenberg: 'audi/nichul01',
  bortoleto: 'audi/gabbor01',
  sainz: 'williams/carsai01',
  albon: 'williams/alealb01',
  alonso: 'astonmartin/feralo01',
  stroll: 'astonmartin/lanstr01',
  perez: 'cadillac/serper01',
  bottas: 'cadillac/valbot01',
};

import { PORTRAIT_ALIAS, headshotWith, portraitWith, type PortraitLookup } from './portraits';

/* The map is only for the pages that need many portraits (the grid, a profile).
   A page that needs one or two binds the rule to this map instead of shipping it. */
const lookup: PortraitLookup = (driverId) => {
  const key = PORTRAIT_ALIAS[driverId] ?? driverId;
  return DRIVER_PORTRAIT[key] ?? null;
};

export const portrait = (driverId: string | null, width: 320 | 440 | 600) =>
  portraitWith(driverId ? lookup : () => null, driverId ?? '', width);

/** The cut-out a grid card asks for once its map has landed. */
export const portraitOf = portrait;

export const headshot = (driverId: string | null, size: 64 | 96 = 64) =>
  headshotWith(driverId ? lookup : () => null, driverId ?? '', size);

/** Whether the map holds a portrait for a driver. A table of an older season leaves the image out
 *  for anyone it does not know, rather than repeat the CDN's silhouette on every row. */
export const hasPortrait = (driverId: string | null) => Boolean(driverId && lookup(driverId));
