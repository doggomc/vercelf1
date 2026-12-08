import { onCalendar, weekendTitle, type Series, type Weekend } from './replays-feed';
import { REPLAY_VENUE_ART, REPLAY_VENUE_BY_LOCALITY, REPLAY_VENUE_BY_TITLE } from '../data/replay-venue-art';

/* Circuit art exists per season and round. 2026 art sits at the top level; a later season's art
   goes in a folder of its own. The 2027 set shows each circuit as it last raced, until the 2027
   weekends give it its own photo (see SEASON-2027.md). */
const CIRCUIT_ART_ROUNDS: Record<number, number> = { 2026: 23, 2027: 24 };
const hasCircuitArt = (season: number, round: number) => round >= 1 && round <= (CIRCUIT_ART_ROUNDS[season] ?? 0);
/* The one set of circuit photographs was shot for 2026. A round of an older season shows the
   picture of the circuit it was held at, under the name that circuit races under in 2026. Madrid
   is left out on purpose: the Spanish Grand Prix of 2015-2025 was the one at Barcelona, and the
   Bahrain Grand Prix of those years was not the 2026 one. */
const ART_2026: Record<string, number> = {
  'Australian Grand Prix': 1, 'Chinese Grand Prix': 2, 'Japanese Grand Prix': 3, 'Miami Grand Prix': 4, 'Canadian Grand Prix': 5,
  'Monaco Grand Prix': 6, 'Barcelona-Catalunya Grand Prix': 7, 'Austrian Grand Prix': 8, 'British Grand Prix': 9, 'Belgian Grand Prix': 10,
  'Hungarian Grand Prix': 11, 'Dutch Grand Prix': 12, 'Italian Grand Prix': 13, 'Azerbaijan Grand Prix': 15, 'Singapore Grand Prix': 17,
  'United States Grand Prix': 18, 'Mexico City Grand Prix': 19, 'Brazilian Grand Prix': 20, 'Las Vegas Grand Prix': 21, 'Qatar Grand Prix': 22, 'Abu Dhabi Grand Prix': 23,
};
/* The same circuit under the name an older season gave it. */
const ART_ALIASES: Record<string, string> = {
  'Spanish Grand Prix': 'Barcelona-Catalunya Grand Prix', 'São Paulo Grand Prix': 'Brazilian Grand Prix', 'Mexican Grand Prix': 'Mexico City Grand Prix',
  'Styrian Grand Prix': 'Austrian Grand Prix', '70th Anniversary Grand Prix': 'British Grand Prix', 'Tuscan Grand Prix': 'Italian Grand Prix', 'European Grand Prix': 'Azerbaijan Grand Prix',
};
/* Every other place a replay weekend is held at has a photograph of its own, named by venue
   (scripts/data/replay-venues.json). A weekend whose place is not known still gets a picture: the
   one of its series. */
const SERIES_ART: Record<Series, string> = {
  f1: 'series-f1', f2: 'series-f1', f3: 'series-f1', general: 'series-f1', supercup: 'series-f1', nascar: 'series-nascar', indycar: 'series-indycar',
  motogp: 'series-motogp', formulae: 'series-formulae', wrc: 'series-wrc', wsbk: 'series-wsbk', dtm: 'series-dtm',
};
const circuitArt = (season: number, round: number) => `/assets/replay-circuits${season === 2026 ? '' : `/${season}`}/${round}`;

/** The photograph of a replay weekend: the 16:9 files without the width and the extension. */
export function artFor(w: Weekend): string | null {
  if (onCalendar(w)) {
    if (hasCircuitArt(w.season, w.round)) return circuitArt(w.season, w.round);
    const title = weekendTitle(w);
    const round = ART_2026[ART_ALIASES[title] ?? title];
    if (round) return circuitArt(2026, round);
  }
  // A Grand Prix weekend is named by the locality its calendar gives it; any other weekend by its title.
  const venue: Record<string, string | undefined> = onCalendar(w) ? REPLAY_VENUE_BY_LOCALITY : REPLAY_VENUE_BY_TITLE;
  const art: Record<string, string | undefined> = REPLAY_VENUE_ART;
  const series = w.events[0]?.series;
  return art[venue[onCalendar(w) ? w.circuit : weekendTitle(w)] ?? ''] ?? (series ? art[SERIES_ART[series]] : undefined) ?? null;
}
