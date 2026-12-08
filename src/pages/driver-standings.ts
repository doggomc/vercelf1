/* The drivers' championship of a season. Every season the site has finished is baked into the
   site and read from there; a season that is not baked — one that has not started — is read
   from Jolpica. */
import { JOLPI, SITE_SEASON } from '../config';
import type { StandingRow } from './driver-core';

type RawStanding = { MRData?: { StandingsTable?: { StandingsLists?: Array<{ round?: string; DriverStandings?: StandingRow[] }> } } };

/** The championship, ordered. Seasonal, so each season's table is cached for the life of the page. */
const standingsPromises = new Map<number, Promise<{ rows: StandingRow[]; round: string }>>();

/** A plain fetch, deduped for the page's lifetime. The championship is one small request, so it
 *  deliberately does not drag in the localStorage response cache the cockpit's features share. */
async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json() as T;
}

/** The standings of a season: the one on show by default, another season's final table when a
 *  page's switcher asks for it. A failed request is not kept, so it can be tried again. */
export function loadStandings(season: number = SITE_SEASON): Promise<{ rows: StandingRow[]; round: string }> {
  let pending = standingsPromises.get(season);
  if (!pending) {
    pending = (async () => {
      const { bakedSeason } = await import('../data/baked-seasons');
      const baked = await bakedSeason(season);
      if (baked) return { rows: baked.drivers, round: String(baked.round) };
      const data = await fetchJson<RawStanding>(`${JOLPI}/${season}/driverstandings/?limit=40`);
      const list = data?.MRData?.StandingsTable?.StandingsLists?.[0];
      const rows = list?.DriverStandings;
      if (!Array.isArray(rows) || rows.length === 0) throw new Error('Empty standings');
      return { rows, round: String(list?.round ?? '') };
    })().catch((error: unknown) => { standingsPromises.delete(season); throw error; });
    standingsPromises.set(season, pending);
  }
  return pending;
}
