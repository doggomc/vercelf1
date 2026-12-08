import { initShell } from '../ui/shell';
/* Every page except the cockpit carries the open-page counter in its header. */
import '../viewer-counter';
import { TEAM_ALIAS, TEAM_CAR, TEAM_HEX, TEAM_LOGO, teams } from '../data/teams';
import { headshot } from '../data/driver-portraits';
import { slugify } from '../data/slugs';
import { JOLPI, SITE_SEASON } from '../config';
import { teamCards, type TeamCard } from './teams-card';

initShell();

/** The oldest season the list offers. It is the site's own FIRST_SEASON (src/data/seasons.ts),
 *  written out here because importing that module would add it to the page's shell, which has no
 *  room to spare; a test keeps the two in step. */
const FIRST_SEASON = 2015;

const list = document.getElementById('teamList');
const select = document.getElementById('tmSeason') as HTMLSelectElement | null;
const note = document.getElementById('tmSeasonNote');

/** The season the visitor asked for, and the season the grid is showing. A standings request that
 *  comes back after the visitor has moved on paints nothing. */
let wanted = SITE_SEASON;
let shown = SITE_SEASON;

/* The local roster is the source of truth for names, colours, cars and logos;
   the API supplies live championship positions, points and current drivers. */
type ApiConstructor = {
  position: string; points: string; wins: string;
  Constructor: { name: string; constructorId: string };
};

type ApiDriver = {
  Driver: { driverId: string; givenName: string; familyName: string };
  Constructors?: Array<{ name: string; constructorId: string }>;
};

type DriverChip = { driverId: string; name: string };
type TeamFacts = { position: string; points: string; drivers: DriverChip[] };

function rosterId(apiName: string, constructorId: string): string {
  const byName = TEAM_ALIAS[apiName.toLowerCase() as keyof typeof TEAM_ALIAS];
  if (byName) return byName;
  const spaced = constructorId.replace(/_/g, ' ');
  return TEAM_ALIAS[spaced as keyof typeof TEAM_ALIAS] || constructorId.replace(/_/g, '');
}

function paint(constructors: ApiConstructor[] | null, drivers: ApiDriver[] | null): void {
  if (!list || wanted !== SITE_SEASON) return;
  const byId = new Map<string, TeamFacts>();
  for (const row of constructors ?? []) {
    const id = rosterId(row.Constructor.name, row.Constructor.constructorId);
    byId.set(id, { position: row.position, points: row.points, drivers: [] });
  }
  for (const row of drivers ?? []) {
    const team = row.Constructors?.[0];
    if (!team) continue;
    const id = rosterId(team.name, team.constructorId);
    const facts = byId.get(id);
    const name = `${row.Driver.givenName} ${row.Driver.familyName}`.replace(/\s+/g, ' ').trim();
    if (facts && !facts.drivers.some((d) => d.driverId === row.Driver.driverId)) {
      facts.drivers.push({ driverId: row.Driver.driverId, name });
    }
  }

  /* Championship order first, then anyone the API has not placed yet. */
  const roster = teams.filter((team) => team.id !== 'default').sort((a, b) => {
    const pa = Number(byId.get(a.id)?.position ?? 999);
    const pb = Number(byId.get(b.id)?.position ?? 999);
    return pa - pb;
  });

  list.innerHTML = teamCards(roster.map((team): TeamCard => {
    const info = byId.get(team.id);
    return {
      name: team.name,
      href: `/teams/${slugify(team.name)}/`,
      color: TEAM_HEX[team.name as keyof typeof TEAM_HEX] || team.color,
      logo: team.logo ? TEAM_LOGO(team.logo, 96) : '',
      car: team.logo
        ? { src: TEAM_CAR(team.logo, 480), alt: `${team.name} ${SITE_SEASON} car`, width: 480, height: 106 }
        : null,
      position: info?.position ?? '',
      meta: info ? `P${info.position} · ${info.points} pts` : `${SITE_SEASON} constructor`,
      /* Top two scoring drivers represent the full-time race seats on the card. */
      drivers: (info?.drivers.slice(0, 2) ?? []).map((driver) => ({ name: driver.name, face: headshot(driver.driverId, 64) })),
    };
  }));
  list.removeAttribute('aria-busy');
}

/** The season on show: the grid's own roster for names, colours, cars and logos, and the feed for
 *  what moves. The season switcher calls this again when the visitor comes back to it. */
async function showCurrent(): Promise<void> {
  const get = async (path: string) => {
    const response = await fetch(`${JOLPI}/${SITE_SEASON}/${path}`, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };
  try {
    const [constructors, drivers] = await Promise.all([
      get('constructorstandings/?limit=20'),
      get('driverstandings/?limit=40'),
    ]);
    const constructorRows = constructors?.MRData?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings;
    const driverRows = drivers?.MRData?.StandingsTable?.StandingsLists?.[0]?.DriverStandings;
    paint(
      Array.isArray(constructorRows) ? constructorRows as ApiConstructor[] : null,
      Array.isArray(driverRows) ? driverRows as ApiDriver[] : null,
    );
  } catch {
    /* Offline fallback: render the local 11-constructor roster with logos and cars. */
    paint(null, null);
  }
}

void showCurrent();

/* The season switcher. The page itself carries only the list of seasons; the code that draws
   another season's grid is fetched the first time the switcher is touched, so a visitor who never
   leaves the season on show downloads none of it. */
const wrap = document.getElementById('tmSeasonWrap');
if (wrap && select) {
  /* A load that failed is not remembered, so the next change asks again. */
  const loadSeasons = () => import('./teams-seasons');
  const choose = (season: number): void => {
    if (season === wanted) return;
    wanted = season;
    select.disabled = true;
    loadSeasons().then(({ showSeason }) => showSeason(season, showCurrent, teamCards)).then(() => {
      shown = season;
    }).catch(() => {
      /* The season could not be shown: the page keeps the one it was showing. */
      wanted = shown;
      select.value = String(shown);
      if (note) note.textContent = `The ${season} teams could not be loaded — try again.`;
      /* A season asked for in the address may have failed before the season on show had painted:
         the standings that arrived in the meantime were put aside, so they are asked for again. */
      if (list && !list.childElementCount) void showCurrent();
    }).finally(() => { select.disabled = false; });
  };
  /* The season after the one on show, the season on show, and every season back to the first. */
  for (let season = SITE_SEASON + 1; season >= FIRST_SEASON; season--) select.add(new Option(String(season), String(season)));
  /* The newest season is the first option, and a select opens on its first option: the grid on
     show is the season on show. */
  select.value = String(SITE_SEASON);
  select.addEventListener('change', () => choose(Number(select.value)));
  /* Fetch the code while the visitor is still reaching for the list (a keyboard or a change of
     mind fetches it on the first change instead). */
  wrap.addEventListener('pointerenter', () => { loadSeasons().catch(() => { /* the change handler reports it */ }); }, { once: true });
  wrap.hidden = false;
  /* The branded dropdown is a chunk of its own, fetched at once: it is the switcher itself that
     it replaces, so the native list is not on show while it arrives. If it never does, the
     stylesheet brings the native list back. */
  import('../ui/season-select');

  /* A link to another season opens on it; anything else opens on the season the site shows. */
  const asked = Number(new URLSearchParams(location.search).get('season'));
  if (asked >= FIRST_SEASON && asked <= SITE_SEASON + 1 && asked !== SITE_SEASON) {
    select.value = String(asked);
    choose(asked);
  }
}
