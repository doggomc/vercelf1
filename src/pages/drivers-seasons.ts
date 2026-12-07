/* What the season switcher on /drivers does once the visitor touches it. The page itself carries
   only the list of seasons; this is fetched on demand, so a visitor who never leaves the season
   on show downloads none of it.

   A past season's standings come from Jolpica — one request per season, kept for the rest of the
   visit — and are drawn with the same cards the page paints first, in that era's team colours.
   The pictures are that season's own: each driver's official cut-out and each constructor's car,
   with the maps that name them fetched only once a past season is actually on the page. */
import { SITE_SEASON } from '../config';
import { constructorColor } from '../data/past-teams';
import { nationalityFlag } from '../data/past-driver-flags';
import { esc, loadStandings, type StandingRow } from './driver-core';
import type { CardRenderer } from './drivers-card';
import type { PastCar } from '../data/past-photos';
import { tilesIn, tilesOut } from '../ui/tile-swap';

const $ = (id: string) => document.getElementById(id);
/** Write text only when it changes. */
const put = (id: string, text: string): void => {
  const node = $(id);
  if (node && node.textContent !== text) node.textContent = text;
};

/** The page's own words for the season on show, captured before the first change. */
let own: { title: string; season: string; head: string; lede: string } | null = null;

function label(season: number): void {
  own ??= {
    title: document.title,
    season: $('drSeasonLabel')?.textContent ?? '',
    head: $('drTitle')?.textContent ?? '',
    lede: $('drLede')?.textContent ?? '',
  };
  const past = season !== SITE_SEASON;
  document.title = past ? `${season} Drivers — FreeF1` : own.title;
  put('drSeasonLabel', past ? `${season} season` : own.season);
  put('drTitle', past ? `F1 drivers ${season}` : own.head);
  put('drLede', past ? `Drivers in the ${season} championship, ordered by the final standings.` : own.lede);
  $('driversSection')?.setAttribute('aria-label', past ? `${season} drivers` : 'Drivers');
}

/** The cars of a season, one card per constructor, in the order the standings introduce them.
 *  A team that raced under two names in one season has one car, so a car is drawn once. */
export function carCards(season: number, rows: StandingRow[], car: (season: number, id: string) => PastCar | null): string {
  const seen = new Set<string>();
  const cards: string[] = [];
  for (const row of rows) {
    for (const team of row.Constructors ?? []) {
      const hit = car(season, team.constructorId);
      if (!hit || seen.has(hit.src)) continue;
      seen.add(hit.src);
      cards.push(`<figure class="car-card">
        <img src="${esc(hit.src)}" alt="${esc(`${team.name} ${hit.chassis}`)}" width="480" height="270" loading="lazy" decoding="async">
        <figcaption><span class="car-team"><span class="driver-swatch" aria-hidden="true" style="background:${esc(constructorColor(team.name))}"></span>${esc(team.name)}</span><span class="car-chassis">${esc(hit.chassis)}</span></figcaption>
      </figure>`);
    }
  }
  return cards.join('');
}

/** Everything below the grid that belongs to a past season: its cars and the line that credits
 *  the photographs. The season on show has neither, so the block is emptied and hidden. */
function paintCars(season: number, rows: StandingRow[], car: (season: number, id: string) => PastCar | null): void {
  const host = $('drPast');
  if (!host) return;
  const cards = carCards(season, rows, car);
  host.innerHTML = cards
    ? `<h2 class="car-title">Cars of the ${season} season</h2>
      <div class="car-grid">${cards}</div>
      <p class="photo-note">Car photographs are by <a href="/credits">Wikimedia Commons contributors</a>, used under the licences on that page.</p>`
    : '';
  host.hidden = !cards;
}

/** Put one season on the page. The page itself has already marked the switcher busy and keeps
 *  the season to fall back to, so this only has to paint — and to say so when it cannot. It draws
 *  with the page's own `card`, handed over rather than imported: a chunk that imports the page's
 *  entry chunk would make the browser fetch the page's stylesheet with it, and the page has it. */
export async function showSeason(season: number, showCurrent: () => void | Promise<void>, card: CardRenderer): Promise<void> {
  const grid = $('driverGrid');
  if (!grid) return;
  const cars = () => $('drPast')?.querySelector<HTMLElement>('.car-grid') ?? null;
  put('drSeasonNote', `Loading ${season}…`);
  grid.setAttribute('aria-busy', 'true');
  /* The tiles on screen turn away while the season is fetched. */
  const gone = Promise.all([tilesOut(grid), tilesOut(cars())]);
  try {
    if (season === SITE_SEASON) {
      await gone;
      await showCurrent();
      paintCars(season, [], () => null);
    } else {
      const [{ rows, round }, { pastCar, pastDriverPhoto, pastDriverHref, paintPortraits }] = await Promise.all([
        loadStandings(season), import('./drivers-past'),
      ]);
      await gone;
      /* Every driver of a past season has a page of his own for that season, so every card is a link. */
      grid.innerHTML = rows.map((row, index) => card(row, index, constructorColor(row.Constructors?.[0]?.name),
        pastDriverHref(`${row.Driver.givenName} ${row.Driver.familyName}`, season), nationalityFlag(row.Driver.nationality))).join('');
      paintPortraits(grid, rows, season, pastDriverPhoto);
      paintCars(season, rows, pastCar);
      grid.removeAttribute('aria-busy');
      put('driversStatus', `${rows.length} drivers · final standings after round ${round} · ordered by championship position`);
    }
    /* The new tiles turn in behind the ones that have gone. */
    void tilesIn(grid);
    void tilesIn(cars());
    label(season);
    put('drSeasonNote', '');
    const url = new URL(location.href);
    if (season === SITE_SEASON) url.searchParams.delete('season'); else url.searchParams.set('season', String(season));
    history.replaceState(null, '', url);
  } catch (error) {
    grid.removeAttribute('aria-busy');
    /* The season could not be shown: the tiles that were turning away turn back. */
    void tilesIn(grid);
    void tilesIn(cars());
    throw error;
  }
}
