import { initShell } from '../ui/shell';
import { haasBrazilLineup } from '../data/driver-lineup';
/* Every page except the cockpit carries the open-page counter in its header. */
import '../viewer-counter';
import { displayName } from '../data/driver-facts';
import { NATIONALITY_FLAG } from '../data/driver-flags';
import { portrait } from '../data/driver-portraits';
import { TEAM_CAR, TEAM_HEX, TEAM_LOGO } from '../data/teams';
import { TEAM_PROFILES, findTeamByConstructorId, findTeamBySlug, type TeamProfileFacts } from '../data/team-facts';
import { SITE_SEASON } from '../config';
import { FIRST_SEASON } from '../data/seasons';
import { loadStandings } from './driver-standings';
import { driverSlug, teamName, teamSlug, type StandingRow } from './driver-core';
import { loadTeamSeason } from './team-season';
import {
  $, driverCardHtml, lineupLine, loadConstructorStandings, miniRowsHtml, paintIdentity, paintSeasonData,
  setText, show, type CardDriver, type Entry,
} from './team-view';

initShell();
/* The season switcher as the branded dropdown: a chunk of its own, fetched at once. The native
   list it replaces is kept out of sight until it is in place. */
import('../ui/season-select');

type TeamIndex = typeof import('./team-seasons');

/* The URL is the only input: /teams/mercedes/ is that team in the season on show,
   /teams/sauber/2015/ is that team under the name it raced under in 2015. A third part that is
   not a year is no page at all, so it gets year 0. */
function routeFromLocation(): { slug: string; year: number; named: boolean } {
  const parts = location.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'teams' || !parts[1]) return { slug: '', year: SITE_SEASON, named: false };
  const slug = decodeURIComponent(parts[1]);
  if (!parts[2]) return { slug, year: SITE_SEASON, named: false };
  return { slug, year: /^\d{4}$/.test(parts[2]) ? Number(parts[2]) : 0, named: true };
}

/* The list of seasons, with the switcher that is filled from it: fetched when the page needs to
   know whether it exists at all, and on the season on show for the switcher alone. */
const loadIndex = (): Promise<TeamIndex | null> => import('./team-seasons').catch(() => null);

/** No page of that season matches the address: say so plainly rather than render an empty shell. */
function notFound(index: TeamIndex | null, slug: string, year: number): void {
  setText('tpCrumb', 'Constructor not found');
  setText('tpEntry', year ? `${year} Formula 1 season` : 'Formula 1');
  setText('tpName', 'Constructor not found');
  setText('tpAboutName', 'this constructor');
  /* An address of a season the site does not offer (an old link) is answered the same way. */
  const gone = year > 0 && year < FIRST_SEASON;
  setText('tpResultsNote', gone
    ? `The site has no ${year} constructor pages: it starts at ${FIRST_SEASON}.`
    : `No ${year ? `${year} ` : ''}constructor matches “${slug}”.`);
  const car = $('tpCar');
  if (car) car.hidden = true;
  const logoBox = $('tpLogoBox');
  if (logoBox) logoBox.hidden = true;
  const driversSection = $('tpDriversSection');
  if (driversSection) driversSection.hidden = true;
  const grid = $('tpDriversGrid');
  if (grid) {
    grid.removeAttribute('aria-busy');
    grid.innerHTML = '';
  }
  /* The way back is the teams list of the season that was asked for, where the list has one: the
     oldest season for an address older than the site, and the season on show for anything else. */
  const gridYear = year > 0 && year < FIRST_SEASON
    ? FIRST_SEASON
    : year >= FIRST_SEASON && year <= SITE_SEASON + 1 ? year : SITE_SEASON;
  const gridHref = gridYear === SITE_SEASON ? '/teams' : `/teams?season=${gridYear}`;
  const body = $('tpResultsBody');
  if (body) {
    body.removeAttribute('aria-busy');
    body.innerHTML = `<tr><td colspan="4" class="dp-empty">Pick a constructor from the <a href="${gridHref}">${gridYear} teams</a>.</td></tr>`;
  }
  /* A team the site does have pages for keeps its switcher, so the way back is one choice away. */
  const lineage = index?.teamLineageOfSlug(slug);
  if (index && lineage) index.paintTeamSeasons(lineage, null);
  /* The page itself is a real 404 in spirit even though the host serves the file,
     so nothing should index it and the title must say what happened. */
  document.title = 'Constructor not found — FreeF1';
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex';
  document.head.append(robots);
}

function entryOfProfile(profile: TeamProfileFacts): Entry {
  return {
    slug: profile.slug,
    season: SITE_SEASON,
    name: profile.name,
    constructorId: profile.constructorId,
    entryName: profile.entryName,
    powerUnit: profile.powerUnit,
    base: profile.base,
    firstSeason: profile.firstSeason,
    titles: profile.titles,
    color: profile.color,
    logo: TEAM_LOGO(profile.logo, 160),
    car: {
      src: TEAM_CAR(profile.logo, 960),
      srcset: `${TEAM_CAR(profile.logo, 480)} 480w, ${TEAM_CAR(profile.logo, 960)} 960w`,
      width: 960,
      height: 211,
      photo: false,
    },
  };
}

function currentCard(row: StandingRow): CardDriver {
  const driver = row.Driver;
  return {
    driverId: driver.driverId,
    givenName: driver.givenName,
    familyName: driver.familyName,
    nationality: driver.nationality,
    number: driver.permanentNumber ?? driver.code ?? '',
    standing: `P${row.position} · ${row.points} pts`,
    label: `P${row.position}, ${row.points} points`,
    flag: NATIONALITY_FLAG[driver.nationality ?? ''] ?? '',
    href: `/drivers/${driverSlug(driver)}/`,
    photo: { src: portrait(driver.driverId, 320), width: 320, height: 920, kind: 'cutout' },
  };
}

/** The season on show: the grid's own roster for identity, the feed for everything that moves. */
async function paintCurrent(profile: TeamProfileFacts, entry: Entry): Promise<void> {
  const [constructorsRes, driversRes, seasonRes] = await Promise.allSettled([
    loadConstructorStandings(SITE_SEASON),
    loadStandings(),
    loadTeamSeason(profile.constructorId),
  ]);

  const constructors = constructorsRes.status === 'fulfilled' ? constructorsRes.value : null;
  const driverStandings = driversRes.status === 'fulfilled' ? driversRes.value.rows : null;
  const season = seasonRes.status === 'fulfilled' ? seasonRes.value : null;
  const standingRow = constructors?.find((row) => row.Constructor.constructorId === profile.constructorId) ?? null;

  if (constructors) {
    show('tpStandingsMini', miniRowsHtml(constructors.map((row) => {
      const team = findTeamByConstructorId(row.Constructor.constructorId, row.Constructor.name);
      const slug = team?.slug ?? teamSlug(row.Constructor.name);
      return {
        position: row.position,
        points: row.points,
        active: slug === profile.slug,
        name: team?.name ?? teamName(row.Constructor.name),
        href: `/teams/${slug}/`,
        color: team?.color ?? TEAM_HEX[row.Constructor.name] ?? '#7e8188',
        logo: team?.logo ? TEAM_LOGO(team.logo, 64) : '',
      };
    })));
  } else {
    show('tpStandingsMini', miniRowsHtml(TEAM_PROFILES.map((team, i) => ({
      position: String(i + 1),
      points: '—',
      active: team.slug === profile.slug,
      name: team.name,
      href: `/teams/${team.slug}/`,
      color: team.color,
      logo: TEAM_LOGO(team.logo, 64),
    }))));
  }

  const eligibleDrivers = (driverStandings ?? []).filter((row) => {
    const c = row.Constructors?.[0];
    return c && (c.constructorId === profile.constructorId || teamSlug(c.name) === profile.slug);
  });
  const isHaas2026 = SITE_SEASON === 2026 && profile.constructorId === 'haas';
  const teamDrivers = isHaas2026 ? haasBrazilLineup(eligibleDrivers) : eligibleDrivers.slice(0, 2);
  if (isHaas2026) setText('tpDriversTitle', 'São Paulo 2026 lineup');

  const driversGrid = $('tpDriversGrid');
  if (driversGrid) {
    driversGrid.removeAttribute('aria-busy');
    driversGrid.innerHTML = teamDrivers.length
      ? teamDrivers.map((row) => driverCardHtml(currentCard(row), profile.name, profile.color)).join('') + (isHaas2026 && teamDrivers.length < 2 ? '<p class="dp-muted">A confirmed driver is not yet available in the standings.</p>' : '')
      : '<p class="dp-muted">Driver standings are unavailable right now.</p>';
  }

  const driverNames = teamDrivers.map((r) => displayName(r.Driver.givenName, r.Driver.familyName));
  paintSeasonData(entry, 'current', {
    standingRow,
    season,
    lineup: isHaas2026 && driverNames.length === 2
      ? `${driverNames[0]} and ${driverNames[1]} were named for the 2026 São Paulo Grand Prix; later rounds may differ.`
      : lineupLine(driverNames, SITE_SEASON, false),
  });
}

async function paint(): Promise<void> {
  const route = routeFromLocation();
  if (!route.slug) { location.replace('/teams'); return; }
  const { slug, year } = route;

  /* The season on show paints at once from the roster the site already carries; its switcher
     arrives with the list of seasons, which nothing else on the page waits for. */
  const profile = findTeamBySlug(slug);
  if (profile && year === SITE_SEASON) {
    /* The season on show has one address: one that names it is corrected in place. (The build
       writes no page there, so only the dev server serves this; the hosts answer 404.) */
    if (route.named) history.replaceState(null, '', `/teams/${slug}/`);
    const entry = entryOfProfile(profile);
    paintIdentity(entry);
    void loadIndex().then((index) => {
      const page = index?.findTeamPage(slug, year);
      if (index && page) index.paintTeamSeasons(page.lineage, page);
    });
    await paintCurrent(profile, entry);
    return;
  }

  /* Any other season is known only from the index, which says whether the page exists at all. */
  const index = await loadIndex();
  const page = index?.findTeamPage(slug, year) ?? null;
  if (!index || !page) { notFound(index, slug, year); return; }
  index.paintTeamSeasons(page.lineage, page);
  const profiles = year > SITE_SEASON ? await import('../data/profiles').catch(() => null) : null;
  const { paintSeasonPage } = await import('./team-past');
  await paintSeasonPage(page, index, profiles);
}

void paint();
