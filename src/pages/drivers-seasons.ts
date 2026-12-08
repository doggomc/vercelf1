/* What the season switcher on /drivers does once the visitor touches it. The page itself carries
   only the list of seasons; this is fetched on demand, so a visitor who never leaves the season
   on show downloads none of it.

   A past season's standings come from Jolpica — one request per season, kept for the rest of the
   visit — and are drawn with the same cards the page paints first, in that era's team colours.
   The pictures are that season's own: each driver's official cut-out and each constructor's car,
   with the maps that name them fetched only once a past season is actually on the page.

   The season after the one on show is live: it asks the feed for its standings and shows them
   from the first race on. Until then the feed has none, and the grid is the entry list the team
   index records, in the pictures that season's folder already holds. Either way a card opens
   that driver's page of that season, so a visitor who picks a season stays in it. */
import { SITE_SEASON } from '../config';
import { NATIONALITY_FLAG } from '../data/driver-flags';
import { DRIVER_PORTRAIT } from '../data/driver-portraits';
import { constructorColor } from '../data/past-teams';
import { nationalityFlag } from '../data/past-driver-flags';
import { PORTRAIT_ALIAS, portraitOfSeason } from '../data/portraits';
import { SEASON_FLAGS } from '../data/season-flags';
import { loadStandings } from './driver-standings';
import { driverSlug, esc, type StandingRow } from './driver-core';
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

function label(season: number, placed: boolean): void {
  own ??= {
    title: document.title,
    season: $('drSeasonLabel')?.textContent ?? '',
    head: $('drTitle')?.textContent ?? '',
    lede: $('drLede')?.textContent ?? '',
  };
  const other = season !== SITE_SEASON;
  document.title = other ? `${season} Drivers — FreeF1` : own.title;
  put('drSeasonLabel', other ? `${season} season` : own.season);
  put('drTitle', other ? `F1 drivers ${season}` : own.head);
  put('drLede', !other ? own.lede
    : season < SITE_SEASON ? `Drivers in the ${season} championship, ordered by the final standings.`
    : placed ? `Drivers in the ${season} championship, ordered by the current standings.`
    : `Drivers entered for the ${season} season. The season has not started yet.`);
  $('driversSection')?.setAttribute('aria-label', other ? `${season} drivers` : 'Drivers');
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

/** The season after the one on show: the feed's standings once it has them, and the entry list
 *  the team index records until then. Returns whether the feed placed the drivers. The portraits
 *  are the cut-outs of that season's own folder, swapped into the cards once they are drawn. */
async function showFuture(season: number, card: CardRenderer): Promise<boolean> {
  const grid = $('driverGrid');
  if (!grid) return false;
  const [{ pastDriverHref }, { teamSeasonPages }, { teamSeasonColor }, { seasonNumber }] = await Promise.all([
    import('../data/past-driver-seasons'), import('../data/past-team-seasons'), import('../data/team-look'), import('../data/driver-numbers'),
  ]);
  /* A driver the index has no page of that season for is a card, not a link to a page the build
     never wrote. */
  const hrefOf = (driver: { givenName: string; familyName: string }) =>
    pastDriverHref(`${driver.givenName} ${driver.familyName}`, season);
  /* The feed names a driver by the number he is known by today; where the site knows the number
     he races under in this season, that is the one the card shows, and the feed's own stands
     for the rest once the season has started. */
  const numbered = (row: StandingRow): StandingRow => {
    const number = seasonNumber(season, row.Driver.driverId);
    return number ? { ...row, Driver: { ...row.Driver, permanentNumber: number } } : row;
  };
  const standings = await loadStandings(season).catch(() => null);
  let ids: string[];
  if (standings) {
    const { rows, round } = standings;
    ids = rows.map((row) => row.Driver.driverId);
    const rounds = SEASON_FLAGS[season]?.length;
    grid.innerHTML = rows.map((row, index) => card(numbered(row), index, constructorColor(row.Constructors?.[0]?.name),
      hrefOf(row.Driver), NATIONALITY_FLAG[row.Driver.nationality ?? ''] ?? '')).join('');
    put('driversStatus', `${rows.length} drivers · after round ${round}${rounds ? ` of ${rounds}` : ''} · ordered by championship position`);
  } else {
    const entered = teamSeasonPages(season).flatMap((page) => (page.drivers ?? []).map((driver) => ({ page, driver })));
    ids = entered.map(({ driver }) => driver.driverId);
    grid.innerHTML = entered.map(({ page, driver }, index) => card(
      numbered({ position: '', points: '', wins: '0', Driver: driver, Constructors: [{ name: page.name, constructorId: page.constructorId }] }),
      index, teamSeasonColor(page), hrefOf(driver), NATIONALITY_FLAG[driver.nationality ?? ''] ?? '', `${season} driver`)).join('');
    put('driversStatus', `${entered.length} drivers · ${season} entry list · the standings appear after the first round`);
  }
  grid.querySelectorAll<HTMLImageElement>('.driver-portrait img').forEach((img, index) => {
    const id = ids[index];
    const file = id ? DRIVER_PORTRAIT[PORTRAIT_ALIAS[id] ?? id] : undefined;
    if (file) { img.src = portraitOfSeason(file, season, 440); img.width = 600; img.height = 1875; }
    img.loading = 'lazy';
  });
  return Boolean(standings);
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
  let placed = true;
  try {
    if (season === SITE_SEASON) {
      await gone;
      await showCurrent();
      paintCars(season, [], () => null);
    } else if (season > SITE_SEASON) {
      [placed] = await Promise.all([showFuture(season, card), gone]);
      /* A season that has not raced has no cars of its own to show. */
      paintCars(season, [], () => null);
    } else {
      const [{ rows, round }, { numberedRows, pastCar, pastDriverPhoto, pastDriverHref, paintPortraits }] = await Promise.all([
        loadStandings(season), import('./drivers-past'),
      ]);
      await gone;
      /* Every driver of a past season has a page of his own for that season, so every card is a link. */
      grid.innerHTML = numberedRows(rows, season).map((row, index) => card(row, index, constructorColor(row.Constructors?.[0]?.name),
        pastDriverHref(`${row.Driver.givenName} ${row.Driver.familyName}`, season), nationalityFlag(row.Driver.nationality))).join('');
      paintPortraits(grid, rows, season, pastDriverPhoto);
      paintCars(season, rows, pastCar);
      grid.removeAttribute('aria-busy');
      put('driversStatus', `${rows.length} drivers · final standings after round ${round} · ordered by championship position`);
    }
    /* The new tiles turn in behind the ones that have gone. */
    void tilesIn(grid);
    void tilesIn(cars());
    label(season, placed);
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
