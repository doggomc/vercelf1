/* What the season switcher on /drivers does once the visitor touches it. The page itself carries
   only the list of seasons; this is fetched on demand, so a visitor who never leaves the season
   on show downloads none of it.

   A past season's standings come from Jolpica — one request per season, kept for the rest of the
   visit — and are drawn with the same cards the page paints first, in that era's team colours.
   The photographs are the site's own: each driver's and each constructor's car for that season,
   served from this origin, with the maps that name them fetched only once a past season is
   actually on the page. */
import { SITE_SEASON } from '../config';
import { constructorColor } from '../data/past-teams';
import { nationalityFlag } from '../data/past-driver-flags';
import { esc, loadStandings, type StandingRow } from './driver-core';
import type { CardRenderer } from './drivers-card';
import type { PastCar } from '../data/past-photos';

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
      <p class="photo-note">Driver and car photographs are by <a href="/credits">Wikimedia Commons contributors</a>, used under the licences on that page.</p>`
    : '';
  host.hidden = !cards;
}

/** Put each driver's photograph in the card the page drew. The page's own renderer knows one
 *  kind of portrait, so the picture is swapped in afterwards rather than taught to every
 *  caller; a driver the site has no photograph of keeps the portrait he already had. */
function paintPhotos(grid: HTMLElement, rows: StandingRow[], photo: (id: string | null | undefined) => string | null): void {
  grid.querySelectorAll<HTMLImageElement>('.driver-portrait img').forEach((img, index) => {
    const src = photo(rows[index]?.Driver.driverId);
    if (!src) return;
    img.src = src;
    img.width = 400;
    img.height = 500;
    img.loading = 'lazy';
    img.parentElement?.classList.add('is-photo');
  });
}

/** Put one season on the page. The page itself has already marked the switcher busy and keeps
 *  the season to fall back to, so this only has to paint — and to say so when it cannot. It draws
 *  with the page's own `card`, handed over rather than imported: a chunk that imports the page's
 *  entry chunk would make the browser fetch the page's stylesheet with it, and the page has it. */
export async function showSeason(season: number, showCurrent: () => void, card: CardRenderer): Promise<void> {
  const grid = $('driverGrid');
  if (!grid) return;
  put('drSeasonNote', `Loading ${season}…`);
  grid.setAttribute('aria-busy', 'true');
  try {
    if (season === SITE_SEASON) {
      showCurrent();
      paintCars(season, [], () => null);
    } else {
      const [{ rows, round }, { pastCar, pastDriverPhoto }, { pastDriverHref }] = await Promise.all([
        loadStandings(season), import('../data/past-photos'), import('../data/past-driver-seasons'),
      ]);
      /* Every driver of a past season has a page of his own for that season, so every card is a link. */
      grid.innerHTML = rows.map((row, index) => card(row, index, constructorColor(row.Constructors?.[0]?.name),
        pastDriverHref(`${row.Driver.givenName} ${row.Driver.familyName}`, season), nationalityFlag(row.Driver.nationality))).join('');
      paintPhotos(grid, rows, pastDriverPhoto);
      paintCars(season, rows, pastCar);
      grid.removeAttribute('aria-busy');
      put('driversStatus', `${rows.length} drivers · final standings after round ${round} · ordered by championship position`);
    }
    label(season);
    put('drSeasonNote', '');
    const url = new URL(location.href);
    if (season === SITE_SEASON) url.searchParams.delete('season'); else url.searchParams.set('season', String(season));
    history.replaceState(null, '', url);
  } catch (error) {
    grid.removeAttribute('aria-busy');
    throw error;
  }
}
