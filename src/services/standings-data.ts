import { JOLPI, SITE_SEASON } from '../config';

// The table and progression graphs share both in-flight and recent responses.
const cache = new Map<string, { expires: number; request: Promise<any> }>();
/** One championship table of a season: the one on show by default, another season's when a page
 *  switches to it. */
export function fetchStandings(endpoint: 'driverstandings' | 'constructorstandings', season: number = SITE_SEASON): Promise<any> {
  const key = `${season}/${endpoint}`;
  const existing = cache.get(key);
  if (existing && existing.expires > Date.now()) return existing.request;
  const request = fetch(`${JOLPI}/${season}/${endpoint}/?limit=100`, {
    headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000),
  }).then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }).catch(error => { if (cache.get(key)?.request === request) cache.delete(key); throw error; });
  cache.set(key, { expires: Date.now() + 60_000, request });
  return request;
}
