/* What the season switcher on /teams does once the visitor touches it. The page itself carries
   only the list of seasons; this is fetched on demand, so a visitor who never leaves the season
   on show downloads none of it.

   A finished season's constructors are the ones the index says have a page in that season, in the
   order of that season's final standings, each with the drivers the standings place at the team.
   The season after the one on show asks the feed for its standings as well: until the first race
   it has none, and the grid is the index's entry list with the drivers the index records. The car
   and the drivers' faces are that season's own: the library's render where the season has a folder
   and a photograph of the car where it has none, and each driver's portrait of that season. A
   season that has not raced has no car to show, so a solid grey car in the shape of the renders
   stands in. The logo is the one the team carries today, on every season alike. */
import { SITE_SEASON } from '../config';
import { displayName } from '../data/driver-facts';
import { DRIVER_PORTRAIT, headshot } from '../data/driver-portraits';
import { pastFaceOf, seasonFace } from '../data/past-portraits';
import { PORTRAIT_ALIAS } from '../data/portraits';
import { findTeamPageByConstructor, teamPageHref, teamSeasonPages, type TeamPage } from '../data/past-team-seasons';
import { teamSeasonCar, teamSeasonColor, teamSeasonLogo } from '../data/team-look';
import { loadStandings } from './driver-standings';

import { loadConstructorStandings } from './team-view';
import { tilesIn, tilesOut } from '../ui/tile-swap';
import type { TeamCard, TeamCardRenderer } from './teams-card';

const $ = (id: string) => document.getElementById(id);
/** Write text only when it changes. */
const put = (id: string, text: string): void => {
  const node = $(id);
  if (node && node.textContent !== text) node.textContent = text;
};

/** The page's own words for the season on show, captured before the first change. */
let own: { title: string; season: string; head: string; lede: string } | null = null;

function label(season: number, count: number, placed: boolean): void {
  own ??= {
    title: document.title,
    season: $('teamsEyebrow')?.textContent ?? '',
    head: $('teamsTitle')?.textContent ?? '',
    lede: $('teamsLede')?.textContent ?? '',
  };
  const other = season !== SITE_SEASON;
  document.title = other ? `${season} Teams — FreeF1` : own.title;
  put('teamsEyebrow', other ? `${season} season` : own.season);
  put('teamsTitle', other ? `F1 teams ${season}` : own.head);
  put('teamsLede', !other ? own.lede
    : season < SITE_SEASON ? `All ${count} constructors of the ${season} season, ordered by the final standings.`
    : placed ? `All ${count} constructors of the ${season} season, ordered by the standings.`
    : `All ${count} constructors entered for the ${season} season. The season has not started yet.`);
  $('teamsSection')?.setAttribute('aria-label', other ? `${season} teams` : 'Teams');
}

type ConstructorRow = { position: string; points: string; Constructor: { constructorId: string } };
type DriverRow = {
  Driver: { driverId: string; givenName: string; familyName: string };
  Constructors?: Array<{ constructorId: string }>;
};

/** The face beside a driver's name on a card: that season's own where the site has a portrait of
 *  him for it. A season that has not started has none yet, so his file in that season's folder is
 *  asked for, and a driver the grid's portrait map does not hold keeps the headshot he has now. */
function faceOf(driverId: string, season: number): string {
  /* A finished season has portraits of its own; a season that has not raced yet — the season on
     show before its first round, or the one after it — reads the faces from that season's folder. */
  if (season < SITE_SEASON) return pastFaceOf(driverId, season);
  const file = DRIVER_PORTRAIT[PORTRAIT_ALIAS[driverId] ?? driverId];
  return file ? seasonFace(season, file) : headshot(driverId, 64);
}

/** The cards of one season, in the order the page shows them. */
export function seasonCards(season: number, constructors: ConstructorRow[] | null, drivers: DriverRow[] | null): TeamCard[] {
  const pages = teamSeasonPages(season);
  if (!pages.length) throw new Error(`No constructors are recorded for ${season}`);

  /* The standings decide the order; a team the standings do not place keeps the index's order
     after them. */
  const ordered: Array<{ page: TeamPage; position: string; points: string }> = [];
  const placed = new Set<TeamPage>();
  for (const row of constructors ?? []) {
    const page = findTeamPageByConstructor(row.Constructor.constructorId, season);
    if (page && !placed.has(page)) {
      placed.add(page);
      ordered.push({ page, position: row.position, points: row.points });
    }
  }
  for (const page of pages) if (!placed.has(page)) ordered.push({ page, position: '', points: '' });

  /* A driver who changed teams is placed at each of them, in championship order, so a card
     shows the two best-placed drivers who raced for that team. */
  const byPage = new Map<TeamPage, DriverRow[]>();
  for (const row of drivers ?? []) {
    for (const team of row.Constructors ?? []) {
      const at = findTeamPageByConstructor(team.constructorId, season);
      if (!at) continue;
      const placed = byPage.get(at);
      if (placed) placed.push(row); else byPage.set(at, [row]);
    }
  }

  return ordered.map(({ page, position, points }) => {
    const logo = teamSeasonLogo(page, 96);
    const car = teamSeasonCar(page, 480);
    return {
      name: page.name,
      href: teamPageHref(page),
      color: teamSeasonColor(page),
      logo,
      car: car ? { src: car.src, alt: car.placeholder ? `The ${season} car has not been revealed yet` : `${page.name} ${season} car`, width: car.width, height: car.height, photo: car.photo } : null,
      position,
      meta: position ? `P${position} · ${points} pts` : `${season} constructor`,
      /* The drivers the standings place at the team; a season the feed has not placed yet keeps
         the entry list the index records. */
      drivers: (byPage.get(page)?.slice(0, 2).map((row) => row.Driver) ?? page.drivers ?? []).map((driver) => ({
        name: displayName(driver.givenName, driver.familyName),
        face: faceOf(driver.driverId, season),
      })),
    };
  });
}

async function loadSeason(season: number): Promise<TeamCard[]> {
  /* A finished season is the feed's final standings; when they cannot be read the switcher says so. */
  if (season <= SITE_SEASON) {
    const [constructors, { rows }] = await Promise.all([loadConstructorStandings(season), loadStandings(season)]);
    return seasonCards(season, constructors, rows);
  }
  /* The season after the one on show is asked for in the same way: its standings do not exist
     until its first race, and until then the grid is the index's entry list. */
  const [constructors, drivers] = await Promise.all([
    loadConstructorStandings(season).catch(() => null),
    loadStandings(season).then(({ rows }) => rows).catch(() => null),
  ]);
  return seasonCards(season, constructors, drivers);
}

/** Put one season on the page. The page itself has already marked the switcher busy and keeps
 *  the season to fall back to, so this only has to paint — and to say so when it cannot. It draws
 *  with the page's own renderer, handed over rather than imported: a chunk that imports the page's
 *  entry chunk would make the browser fetch the page's stylesheet with it, and the page has it. */
export async function showSeason(season: number, showCurrent: () => void | Promise<void>, render: TeamCardRenderer): Promise<void> {
  const grid = $('teamList');
  if (!grid) return;
  put('tmSeasonNote', `Loading ${season}…`);
  grid.setAttribute('aria-busy', 'true');
  /* The tiles on screen turn away while the season is fetched. */
  const gone = tilesOut(grid);
  try {
    let count = 0;
    let placed = true;
    if (season === SITE_SEASON) {
      await gone;
      await showCurrent();
      count = grid.childElementCount;
    } else {
      const cards = await loadSeason(season);
      await gone;
      grid.innerHTML = render(cards);
      grid.removeAttribute('aria-busy');
      count = cards.length;
      placed = cards.some((card) => card.position !== '');
    }
    /* The new tiles turn in behind the ones that have gone. */
    void tilesIn(grid);
    label(season, count, placed);
    put('tmSeasonNote', '');
    const url = new URL(location.href);
    if (season === SITE_SEASON) url.searchParams.delete('season'); else url.searchParams.set('season', String(season));
    history.replaceState(null, '', url);
  } catch (error) {
    grid.removeAttribute('aria-busy');
    /* The season could not be shown: the tiles that were turning away turn back. */
    void tilesIn(grid);
    throw error;
  }
}
