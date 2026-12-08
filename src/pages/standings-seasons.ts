/* The season switcher on /standings: the season after the one on show, and the season on show.
   It loads after the first paint, so a visitor who never leaves the season on show pays for none
   of it. The tables are the page's own: the page hands over the state they read, the function
   that loads one and the tab that is showing. */
import { SEASON_ROUNDS, SITE_SEASON } from '../config';
import { loadSchedules, scheduleFor } from '../data/schedules';
import '../ui/season-select';

type Table = 'drivers' | 'constructors';
export type StandingsState = { season: number; rounds: number; token: number };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const set = (id: string, text: string) => { const node = $(id); if (node) node.textContent = text; };

export function initSeasons(state: StandingsState, load: (type: Table) => Promise<void>, tab: () => Table): void {
  const select = $('stSeason') as HTMLSelectElement | null;
  const wrap = $('stSeasonWrap');
  if (!select || !wrap) return;

  /* The page's own words for the season on show, captured before the first change. */
  const own = { title: document.title, head: $('stTitle')?.textContent ?? '', lede: $('stLede')?.textContent ?? '' };
  const eyebrow = $('standingsEyebrow');
  const leaders = document.querySelector<HTMLElement>('.st-leaders');

  function label(season: number): void {
    const other = season !== SITE_SEASON;
    document.title = other ? `${season} Standings — FreeF1` : own.title;
    set('stTitle', other ? `F1 standings ${season}` : own.head);
    set('stLede', other ? own.lede.replace(/\b20\d{2}\b/, String(season)) : own.lede);
    if (eyebrow) eyebrow.innerHTML = `<span class="swatch" aria-hidden="true"></span>${season} season`;
  }

  /* The newest choice wins: a season whose calendar is still being fetched is dropped when the
     visitor has picked another one since. */
  let pending = 0;
  async function choose(next: number, force = false): Promise<void> {
    if (!force && next === state.season) return;
    const ticket = ++pending;
    /* The rounds of another season come from that season's calendar, which is fetched once. */
    const rounds = next === SITE_SEASON ? SEASON_ROUNDS : await loadSchedules([next]).then(() => scheduleFor(next).length);
    if (ticket !== pending) return;
    state.season = next;
    state.rounds = rounds;
    state.token++;
    /* The season stays in the address, so a link to it can be shared and the charts, which load
       when they are scrolled to, read the same season. */
    const url = new URL(location.href);
    if (next === SITE_SEASON) url.searchParams.delete('season'); else url.searchParams.set('season', String(next));
    history.replaceState(null, '', url);
    label(next);
    set('standingsUpdated', 'Loading the championship…');
    if (leaders) leaders.hidden = true;
    window.dispatchEvent(new CustomEvent('freef1-season', { detail: next }));
    await load(tab());
  }

  /* The newest season is the first option, and a select opens on its first option: the tables on
     show are the season on show. */
  for (const option of [SITE_SEASON + 1, SITE_SEASON]) select.add(new Option(String(option), String(option)));
  select.value = String(state.season);
  select.addEventListener('change', () => { void choose(Number(select.value)); });
  wrap.hidden = false;
  /* A link to another season opens on it: the page has already loaded its table, so this only
     puts the page's own words and the round count right. */
  if (state.season !== SITE_SEASON) void choose(state.season, true);
}
