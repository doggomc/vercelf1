import { initShell } from '../ui/shell';
/* Every page except the cockpit carries the open-page counter in its header. */
import '../viewer-counter';
import { SEASON_ROUNDS, SITE_SEASON } from '../config';
import { fetchStandings } from '../services/standings-data';
import { TEAM_CAR, TEAM_HEX, TEAM_LOGO } from '../data/teams';
import { driverSlug, esc, gapToLeader, teamName, teamSlug } from './driver-core';

void import('../features/standings-navigation-motion').then(m => m.initStandingsNavigationMotion()).catch(() => {});
initShell();

type DriverRow = {
  position: string; positionText?: string; points: string; wins: string;
  Driver: { driverId: string; givenName: string; familyName: string; code?: string; nationality?: string };
  Constructors?: Array<{ name: string; constructorId: string }>;
};
type ConstructorRow = { position: string; points: string; wins: string; Constructor: { name: string; constructorId: string } };

type Table = 'drivers' | 'constructors';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const set = (id: string, text: string) => { const node = $(id); if (node) node.textContent = text; };
const body = $('standingsBody');
const panel = $('standingsPanel');
const updated = $('standingsUpdated');
const eyebrow = $('standingsEyebrow');
const leaders = document.querySelector<HTMLElement>('.st-leaders');
const EMPTY_ROW = '<tr><td colspan="6" class="t-empty">Standings are unavailable right now. The table returns as soon as the season API answers.</td></tr>';

/* The season on show: the one the site shows, or the one after it when a link asks for it. Every
   season the site has finished is baked into the site; the one after it is read from the API. The
   switcher (standings-seasons.ts) changes this and loads the table again. */
const asked = Number(new URLSearchParams(location.search).get('season'));
const state = { season: asked === SITE_SEASON + 1 ? asked : SITE_SEASON, rounds: SEASON_ROUNDS, token: 0 };
if (state.season !== SITE_SEASON && leaders) leaders.hidden = true;

/* Constructor slug for the CDN (car and logo art live under it). */
const TEAM_SLUG: Record<string, string> = {
  'McLaren': 'mclaren', 'Ferrari': 'ferrari', 'Red Bull': 'redbullracing', 'Mercedes': 'mercedes',
  'Williams': 'williams', 'Aston Martin': 'astonmartin', 'Alpine': 'alpine', 'Alpine F1 Team': 'alpine',
  'Haas': 'haasf1team', 'Haas F1 Team': 'haasf1team', 'Audi': 'audi', 'RB F1 Team': 'racingbulls',
  'Racing Bulls': 'racingbulls', 'Cadillac': 'cadillac', 'Cadillac F1 Team': 'cadillac',
};
const slugFor = (apiName: string) => TEAM_SLUG[apiName] ?? '';

/* One row, both tables: team bar, face or logo tile, name, wins, points with the
   gap beneath, and the team in a column that folds onto the name line on narrow
   screens. A constructor's name is its own team, so it prints once. */
function rowOf(cells: {
  position: string; name: string; team: string; color: string;
  avatar: string; href: string; wins: string; points: string; gap: string;
}): string {
  return `<tr>
    <td class="st-pos num">${esc(cells.position)}</td>
    <td>
      <a class="st-who" href="${esc(cells.href)}">
        <span class="team-bar" style="--team:${esc(cells.color)}"></span>
        ${cells.avatar}
        <span class="st-who-text">
          <span class="st-name">${esc(cells.name)}</span>
          <span class="st-sub">${esc(cells.team)}</span>
        </span>
      </a>
    </td>
    <td class="st-team-col">${esc(cells.team)}</td>
    <td class="st-num st-wins-col">${esc(cells.wins)}</td>
    <td class="st-num st-gap-col">${esc(cells.gap)}</td>
    <td class="st-num st-points">${esc(cells.points)}</td>
  </tr>`;
}

const tint = (apiName: string) => TEAM_HEX[apiName] ?? '#7e8188';

type Face = (id: string | null, size: 64) => string;
const noFace: Face = () => '';

function driverRow(row: DriverRow, leaderPoints: number, face: Face): string {
  const teamApi = row.Constructors?.[0]?.name ?? '';
  return rowOf({
    position: row.positionText ?? row.position,
    name: `${row.Driver.givenName} ${row.Driver.familyName}`.replace(/\s+/g, ' ').trim(),
    team: teamName(teamApi),
    color: tint(teamApi),
    avatar: `<img class="st-face" src="${esc(face(row.Driver.driverId, 64))}" alt="" width="64" height="64" loading="lazy" decoding="async">`,
    href: `/drivers/${driverSlug(row.Driver)}/`,
    wins: row.wins,
    points: row.points,
    gap: gapToLeader(row.points, String(leaderPoints)),
  });
}

function constructorRow(row: ConstructorRow, leaderPoints: number): string {
  const apiName = row.Constructor.name;
  const team = teamName(apiName);
  const slug = slugFor(apiName);
  return rowOf({
    position: row.position,
    name: team,
    team: '',
    color: tint(apiName),
    avatar: slug
      ? `<span class="st-logotile"><img class="st-logo" src="${esc(TEAM_LOGO(slug, 80))}" alt="" width="20" height="20" loading="lazy" decoding="async"></span>`
      : '',
    href: `/teams/${teamSlug(apiName)}/`,
    wins: row.wins,
    points: row.points,
    gap: gapToLeader(row.points, String(leaderPoints)),
  });
}

type Cached = { html: string; rows: Array<DriverRow | ConstructorRow>; round: string };
const cache = new Map<string, Cached>();
const keyOf = (forSeason: number, type: Table) => `${forSeason}/${type}`;

async function fetchTable(type: Table, forSeason: number): Promise<{ rows: Array<DriverRow | ConstructorRow>; round: string }> {
  /* A baked season's final standings are in the site, so its tables open without a request. */
  const endpoint = type === 'drivers' ? 'driverstandings' : 'constructorstandings';
  const data = await fetchStandings(endpoint, forSeason);
  const list = data?.MRData?.StandingsTable?.StandingsLists?.[0];
  const rows = type === 'drivers' ? list?.DriverStandings : list?.ConstructorStandings;
  if (!Array.isArray(rows) || !rows.length) throw new Error('Empty standings');
  return { rows, round: String(list?.round ?? '') };
}

/** The line above the table: which round the standings are after, and how fresh they are. */
function paintHead(forSeason: number, round: string): void {
  if (state.season !== forSeason) return;
  const total = state.rounds ? ` of ${state.rounds}` : '';
  if (eyebrow && round) eyebrow.innerHTML = `<span class="swatch" aria-hidden="true"></span>After round ${esc(round)}${total}`;
  if (updated) updated.textContent = round === String(state.rounds) ? 'Final standings' : `Updated ${new Date().toISOString().slice(11, 16)} UTC`;
}

const notStarted = (error: unknown, forSeason: number) => forSeason > SITE_SEASON && error instanceof Error && error.message === 'Empty standings';
const emptyRow = (forSeason: number, error: unknown) => notStarted(error, forSeason)
  ? `<tr><td colspan="6" class="t-empty">The ${forSeason} season has not started yet. The tables appear as soon as the first race is classified.</td></tr>`
  : EMPTY_ROW;

/** The two leader cards at the top of the page, from the tables the page already holds for a
 *  season. */
async function paintLeaders(forSeason: number): Promise<void> {
  const drivers = cache.get(keyOf(forSeason, 'drivers'))?.rows as DriverRow[] | undefined;
  const constructors = (cache.get(keyOf(forSeason, 'constructors'))?.rows as ConstructorRow[] | undefined) ?? null;
  const leader = drivers?.[0];
  if (!leader) return;
  const teamApi = leader.Constructors?.[0]?.name ?? '';
  const team = teamName(teamApi);
  const color = TEAM_HEX[teamApi] ?? '#7e8188';
  const name = `${leader.Driver.givenName} ${leader.Driver.familyName}`.replace(/\s+/g, ' ').trim();
  const card = $('leaderDriver');
  if (card) {
    card.style.setProperty('--team', color);
    card.setAttribute('href', `/drivers/${driverSlug(leader.Driver)}/`);
    card.setAttribute('aria-label', `${name}, ${team}, ${leader.points} points, championship leader`);
  }
  const photo = $('leaderDriverPhoto') as HTMLImageElement | null;
  const { portrait } = await import('../data/driver-portraits');
  if (photo) { photo.src = portrait(leader.Driver.driverId, 320); photo.alt = name; }
  set('leaderDriverName', name);
  set('leaderDriverTeam', team);
  set('leaderDriverPoints', leader.points);

  if (constructors?.[0]) {
    const top = constructors[0];
    const apiName = top.Constructor.name;
    const team = teamName(apiName);
    const color = TEAM_HEX[apiName] ?? '#7e8188';
    const slug = slugFor(apiName);
    const card = $('leaderTeam');
    if (card) {
      card.style.setProperty('--team', color);
      card.setAttribute('href', `/teams/${teamSlug(apiName)}/`);
      card.setAttribute('aria-label', `${team}, ${top.points} points, constructors' leaders`);
    }
    const car = $('leaderTeamCar') as HTMLImageElement | null;
    if (car && slug) {
      /* A season that has not raced has no car of its own: the solid grey car stands in. */
      const placeholder = forSeason > SITE_SEASON ? (await import('../data/car-placeholder')).CAR_PLACEHOLDER_SMALL : '';
      car.src = placeholder || TEAM_CAR(slug, 480);
      car.alt = placeholder ? `The ${forSeason} car has not been revealed yet` : `${team} ${SITE_SEASON} car`;
    }
    set('leaderTeamName', team);
    set('leaderTeamPoints', top.points);
  }
  if (leaders) leaders.hidden = false;
}

let activeType: Table = 'drivers';
const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const tableWrap = panel?.querySelector<HTMLElement>('.table-wrap') ?? null;

async function renderRows(type: Table, rows: Array<DriverRow | ConstructorRow>): Promise<string> {
  const leaderPoints = Number(rows[0]?.points ?? 0);
  if (type !== 'drivers') return (rows as ConstructorRow[]).map((row) => constructorRow(row, leaderPoints)).join('');
  /* The portrait map is a chunk of its own, fetched as the table is drawn; its absence costs the
     faces, never the table. */
  const face: Face = await import('../data/driver-portraits').then((m) => m.headshot, () => noFace);
  return (rows as DriverRow[]).map((row) => driverRow(row, leaderPoints, face)).join('');
}

function updateColumnHeaders(type: Table): void {
  const nameHead = $('stNameHead');
  const teamHead = $('stTeamHead');
  if (nameHead) nameHead.textContent = type === 'drivers' ? 'Driver' : 'Team';
  if (teamHead) teamHead.textContent = type === 'drivers' ? 'Team' : '';
}

async function resolveTableHtml(type: Table, forSeason: number, force = false): Promise<string> {
  const key = keyOf(forSeason, type);
  const cached = !force ? cache.get(key) : undefined;
  if (cached) return cached.html;

  const { rows, round } = await fetchTable(type, forSeason);
  const html = await renderRows(type, rows);
  cache.set(key, { html, rows, round });
  paintHead(forSeason, round);
  if (state.season !== forSeason) return html;

  /* The leader cards name both champions, so a table brings the other one along with it. */
  const other: Table = type === 'drivers' ? 'constructors' : 'drivers';
  if (!cache.has(keyOf(forSeason, other))) {
    const rows = await fetchTable(other, forSeason).then((data) => data.rows).catch(() => null);
    if (rows?.length) cache.set(keyOf(forSeason, other), { html: await renderRows(other, rows), rows, round });
  }
  if (state.season === forSeason) await paintLeaders(forSeason);
  return html;
}

async function load(type: Table, force = false): Promise<void> {
  if (!body || !panel) return;
  const forSeason = state.season;
  const cached = !force ? cache.get(keyOf(forSeason, type)) : undefined;
  if (cached) {
    body.innerHTML = cached.html;
    panel.removeAttribute('aria-busy');
    paintHead(forSeason, cached.round);
    await paintLeaders(forSeason);
    /* A season read from the API is refreshed in the background; a baked one cannot change. */
    if (forSeason <= SITE_SEASON) return;
    void resolveTableHtml(type, forSeason, true).then((fresh) => {
      if (activeType === type && state.season === forSeason && body) body.innerHTML = fresh;
    }).catch(() => {});
    return;
  }
  panel.setAttribute('aria-busy', 'true');
  try {
    const html = await resolveTableHtml(type, forSeason, force);
    if (activeType === type && state.season === forSeason && body) body.innerHTML = html;
  } catch (error) {
    if (activeType === type && state.season === forSeason && body) {
      body.innerHTML = emptyRow(forSeason, error);
      if (updated) updated.textContent = 'No standings yet';
    }
  } finally {
    if (state.season === forSeason) panel.removeAttribute('aria-busy');
  }
}

async function switchStandingsTab(type: Table): Promise<void> {
  if (!body || !panel || type === activeType) return;
  const dir = type === 'constructors' ? 1 : -1;
  const forSeason = state.season;
  activeType = type;
  const token = ++state.token;

  if (reduceMotion || !tableWrap) {
    updateColumnHeaders(type);
    await load(type);
    return;
  }

  tableWrap.style.setProperty('--st-dir', String(dir));
  tableWrap.classList.remove('is-entering');
  tableWrap.classList.add('is-leaving');

  const waitExit = new Promise<void>((resolve) => window.setTimeout(resolve, 120));
  const nextHtmlPromise = resolveTableHtml(type, forSeason).catch((error) =>
    cache.get(keyOf(forSeason, type))?.html ?? emptyRow(forSeason, error),
  );

  const [, html] = await Promise.all([waitExit, nextHtmlPromise]);
  if (token !== state.token) {
    /* A newer switch, or a change of season, has taken over: the table it paints must not be
       left turned away. */
    tableWrap.classList.remove('is-leaving');
    return;
  }

  updateColumnHeaders(type);
  body.innerHTML = html;
  panel.removeAttribute('aria-busy');

  tableWrap.classList.remove('is-leaving');
  void tableWrap.offsetWidth;
  tableWrap.classList.add('is-entering');
}

/* Tabs */
document.querySelectorAll<HTMLButtonElement>('.tab[data-type]').forEach((button) => {
  button.addEventListener('click', () => {
    const type: Table = button.dataset.type === 'constructors' ? 'constructors' : 'drivers';
    document.querySelectorAll<HTMLButtonElement>('.tab[data-type]').forEach((other) => {
      const on = other === button;
      other.classList.toggle('active', on);
      other.setAttribute('aria-selected', String(on));
    });
    void switchStandingsTab(type);
  });
});

/* The season switcher is optional: it loads after the first paint, so the page never carries it.
   It reads and changes the state above and loads the table again. */
void import('./standings-seasons').then(m => m.initSeasons(state, load, () => activeType));

// Wait for the table to establish its height before observing the charts.
void load('drivers').finally(() => {
const chart = $('standingsProgression');
if (chart && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); void import('../features/progression-ui'); } }, {rootMargin: '300px'});
  observer.observe(chart);
} else if (chart) void import('../features/progression-ui');
});
