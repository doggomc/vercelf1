import { JOLPI, SITE_SEASON } from '../config';

// The table and progression graphs share both in-flight and recent responses.
const cache = new Map<string, { expires: number; request: Promise<any> }>();
/** One championship table of a season: the one on show by default, another season's when a page
 *  switches to it. Every season the site has finished is baked into the site and answered from
 *  there, in the shape the feed answers in; a season that is not baked is read from Jolpica. */
export function fetchStandings(endpoint: 'driverstandings' | 'constructorstandings', season: number = SITE_SEASON): Promise<any> {
  const key = `${season}/${endpoint}`;
  const existing = cache.get(key);
  if (existing && existing.expires > Date.now()) return existing.request;
  const request = (async () => {
    const { bakedSeason } = await import('../data/baked-seasons');
    const baked = await bakedSeason(season);
    if (baked) {
      const drivers = endpoint === 'driverstandings';
      const rows = drivers ? baked.drivers : baked.constructors;
      return { MRData: { StandingsTable: { StandingsLists: [{ round: String(baked.round), [drivers ? 'DriverStandings' : 'ConstructorStandings']: rows }] } } };
    }
    const response = await fetch(`${JOLPI}/${season}/${endpoint}/?limit=100`, {
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })().catch(error => { if (cache.get(key)?.request === request) cache.delete(key); throw error; });
  cache.set(key, { expires: Date.now() + 60_000, request });
  return request;
}
