import { initShell } from '../ui/shell';
/* Every page except the cockpit carries the open-page counter in its header. */
import '../viewer-counter';
import { SEASON_ROUNDS, SITE_SEASON } from '../config';
import { FIRST_SEASON } from '../data/seasons';
import { driverSlug } from './driver-core';
import { card, teamColor } from './drivers-card';

initShell();

const grid = document.getElementById('driverGrid');
const status = document.getElementById('driversStatus');
const select = document.getElementById('drSeason') as HTMLSelectElement | null;
const note = document.getElementById('drSeasonNote');

/** The season the visitor asked for, and the season the grid is showing. A standings request that
 *  comes back after the visitor has moved on paints nothing. */
let wanted = SITE_SEASON;
let shown = SITE_SEASON;

/** The season on show: its own colours, its own words, and a profile for every driver. Its
 *  standings are baked in (src/data/season-2026.ts), so the grid needs no request; the season
 *  switcher calls this again when the visitor comes back to it. */
async function showCurrent(): Promise<void> {
  try {
    const { SEASON_2026: { drivers: rows, round } } = await import('../data/season-2026');
    if (wanted !== SITE_SEASON) return;
    if (grid) {
      /* The grid is always redrawn. Painting the season on show while another season is on screen
         is the whole job of this function, and a marker on the grid cannot be trusted to say what
         the grid holds: another season writes its rows without touching it, so the marker still
         reads "the season on show" and this used to skip the repaint — leaving the other season's
         drivers up under the current season's label. The build writes this grid into the page, so
         on a first visit this redraws what is already there; that is the smaller price than ever
         showing the wrong driver. */
      /* The portrait map is a chunk of its own, so the shell stays small and the grid paints from
         it the moment it lands. */
      const { portraitOf } = await import('../data/driver-portraits');
      grid.innerHTML = rows.map((row, index) => card(row, index,
        teamColor(row.Constructors?.[0]?.name ?? ''), `/drivers/${driverSlug(row.Driver)}/`,
        undefined, undefined, portraitOf(row.Driver.driverId, 320))).join('');
      grid.removeAttribute('aria-busy');
    }
    if (status) {
      status.textContent = `${rows.length} drivers · after round ${round} of ${SEASON_ROUNDS} · ordered by championship position`;
    }
  } catch {
    if (wanted !== SITE_SEASON) return;
    if (grid) grid.removeAttribute('aria-busy');
    if (status) status.textContent = `The ${SITE_SEASON} grid could not be loaded. Refresh to try again.`;
  }
}

showCurrent();

/* The season switcher. The page itself carries only the list of seasons; the code that draws
   another season's grid is fetched the first time the switcher is touched, so a visitor who never
   leaves the season on show downloads none of it. */
let seasons: Promise<typeof import('./drivers-seasons')> | null = null;
const loadSeasons = () => (seasons ??= import('./drivers-seasons'));

function choose(season: number): void {
  if (season === wanted) return;
  wanted = season;
  if (select) select.disabled = true;
  loadSeasons().then(({ showSeason }) => showSeason(season, showCurrent, card)).then(() => {
    shown = season;
  }).catch(() => {
    /* The season could not be shown: the page keeps the one it was showing. A failed load is not
       kept, so the next change tries again. */
    seasons = null;
    wanted = shown;
    if (select) select.value = String(shown);
    if (note) note.textContent = `The ${season} drivers could not be loaded — try again.`;
    if (grid && !grid.hasChildNodes()) showCurrent();
  }).finally(() => { if (select) select.disabled = false; });
}

const wrap = document.getElementById('drSeasonWrap');
if (wrap && select) {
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
