/* What the season switcher on /teams does once the visitor touches it. The page itself carries
   only the list of seasons; this is fetched on demand, so a visitor who never leaves the season
   on show downloads none of it.

   A finished season's constructors are the ones the index says have a page in that season, in the
   order of that season's final standings, each with the drivers the standings place at the team.
   The season after the one on show has no standings yet, so its grid is the index's entry list
   with the drivers the index records. The car and the drivers' faces are that season's own: the
   library's render where the season has a folder and a photograph of the car where it has none,
   and each driver's portrait of that season. The logo is the one the team carries today, on every
   season alike. */
import { SITE_SEASON } from '../config';
import { displayName } from '../data/driver-facts';
import { DRIVER_PORTRAIT, headshot } from '../data/driver-portraits';
import { pastFaceOf, seasonFace } from '../data/past-portraits';
import { PORTRAIT_ALIAS } from '../data/portraits';
import { findTeamPageByConstructor, teamPageHref, teamSeasonPages, type TeamPage } from '../data/past-team-seasons';
import { teamSeasonCar, teamSeasonColor, teamSeasonLogo } from '../data/team-look';
import { loadStandings } from './driver-core';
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

function label(season: number, count: number): void {
  own ??= {
    title: document.title,
    season: $('teamsEyebrow')?.textContent ?? '',
    head: $('teamsTitle')?.textContent ?? '',
    lede: $('teamsLede')?.textContent ?? '',
  };
  const past = season !== SITE_SEASON;
  document.title = past ? `${season} Teams — FreeF1` : own.title;
  put('teamsEyebrow', past ? `${season} season` : own.season);
  put('teamsTitle', past ? `F1 teams ${season}` : own.head);
  put('teamsLede', past
    ? season > SITE_SEASON
      ? `All ${count} constructors entered for the ${season} season. The season has not started yet.`
      : `All ${count} constructors of the ${season} season, ordered by the final standings.`
    : own.lede);
  $('teamsSection')?.setAttribute('aria-label', past ? `${season} teams` : 'Teams');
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
  if (season <= SITE_SEASON) return pastFaceOf(driverId, season);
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
  const byConstructor = new Map<string, DriverRow[]>();
  for (const row of drivers ?? []) {
    for (const team of row.Constructors ?? []) {
      const at = byConstructor.get(team.constructorId);
      if (at) at.push(row); else byConstructor.set(team.constructorId, [row]);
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
      car: car ? { src: car.src, alt: `${page.name} ${season} car`, width: car.width, height: car.height, photo: car.photo } : null,
      position,
      meta: position ? `P${position} · ${points} pts` : `${season} constructor`,
      drivers: (season > SITE_SEASON
        ? (page.drivers ?? []).map((driver) => ({ driverId: driver.driverId, givenName: driver.givenName, familyName: driver.familyName }))
        : (byConstructor.get(page.constructorId) ?? []).slice(0, 2).map((row) => row.Driver)
      ).map((driver) => ({
        name: displayName(driver.givenName, driver.familyName),
        face: faceOf(driver.driverId, season),
      })),
    };
  });
}

async function loadSeason(season: number): Promise<TeamCard[]> {
  /* A season that has not started asks the feed for nothing. */
  if (season > SITE_SEASON) return seasonCards(season, null, null);
  const [constructors, { rows }] = await Promise.all([loadConstructorStandings(season), loadStandings(season)]);
  return seasonCards(season, constructors, rows);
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
    }
    /* The new tiles turn in behind the ones that have gone. */
    void tilesIn(grid);
    label(season, count);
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
