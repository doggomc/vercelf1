/* The season switcher on /schedule, and the box above the list between two seasons. Both are
   optional and load after the first paint, so the page itself carries neither a second calendar
   nor the code that draws one, and a visitor who never leaves the season on show pays for neither.

   Another season's cards are drawn by schedule-past.ts, which loads the first time one is chosen. */
import { SITE_SEASON } from '../config';
import type { RaceEvent } from '../data/schedule';
import { loadTesting } from '../data/schedules';
import {
  calendar, findLiveSession, findNextSession, formatTime, winterBreakSeason,
} from '../services/weekend';
import { displayRoundName, formatScheduleClock, formatSessionLong, formatWeekendRange } from './schedule-format';
import { FIRST_SEASON, loadSeason, seasonOptions, type SeasonView } from './schedule-seasons';
import '../ui/season-select';
import { tilesIn, tilesOut } from '../ui/tile-swap';

const $ = (id: string) => document.getElementById(id);
/** Write text only when it changes: the box is repainted every second. */
const put = (id: string, text: string): void => {
  const node = $(id);
  if (node && node.textContent !== text) node.textContent = text;
};

/** Wire the switcher into the page. `show` hands the page to a past season, or takes it back. */
export function initSeasons(show: (on: boolean) => void): void {
  const wrap = $('scSeasonWrap');
  const select = $('scSeason') as HTMLSelectElement | null;
  const list = $('roundList');
  if (!wrap || !select || !list) return;

  /* The page's own words for the season on show, put back when the visitor returns to it. */
  const own = {
    title: document.title,
    head: $('scTitle')?.textContent ?? '',
    eyebrow: $('scEyebrow')?.textContent ?? '',
    lede: $('scLede')?.textContent ?? '',
  };
  let view: SeasonView | null = null;
  /** The next season's test days, once loaded; null when it has none. */
  let testing: RaceEvent[] | null = null;
  let testingChecked = false;

  function label(next: SeasonView | null): void {
    if (next) {
      const sprints = next.events.filter(event => event.sprint).length;
      document.title = `F1 Schedule ${next.season} — FreeF1`;
      put('scTitle', `F1 schedule ${next.season}`);
      put('scEyebrow', `${next.events.length} rounds${sprints ? ` · ${sprints} sprint weekends` : ''}`);
      put('scLede', `Every Formula 1 Grand Prix of the ${next.season} season in your own time zone, with every session time.`);
    } else {
      document.title = own.title;
      put('scTitle', own.head);
      put('scEyebrow', own.eyebrow);
      put('scLede', own.lede);
    }
    $('scSeasonSection')?.setAttribute('aria-label', `${next?.season ?? SITE_SEASON} season calendar`);
    /* The calendar to subscribe to and the note about the current season are not about a past one. */
    const about = $('scAbout'), actions = $('scCalActions');
    if (about) about.hidden = next !== null;
    if (actions) actions.hidden = next !== null;
  }

  /** The box above the list, whenever the page is not painting it: a past season's span, the next
   *  session of a season that has not started, or the season on show waiting for the next
   *  season's test days. */
  function paintBox(): void {
    const card = $('scNextCard');
    if (view && view.season > SITE_SEASON) {
      /* A season that has not started: its first session, counted down as the season on show
         counts down to its next one. */
      const now = Date.now();
      const live = findLiveSession(now, view.events), next = findNextSession(now, view.events);
      card?.classList.remove('is-summary');
      if (live) {
        put('scNextLabel', 'Live now');
        put('scNextTitle', live.session.name);
        put('scNextClock', 'Live');
        put('scNextWhen', `${displayRoundName(live.event)} · Started ${formatTime(live.session.ts)}`);
      } else if (next) {
        put('scNextLabel', 'Next session');
        put('scNextTitle', next.session.name);
        put('scNextClock', formatScheduleClock(next.session.ts, now));
        put('scNextWhen', `${displayRoundName(next.event).replace(' Grand Prix', ' GP')} · ${formatSessionLong(next.session.ts)}`);
      } else {
        put('scNextLabel', `${view.season} season`);
        put('scNextTitle', 'Season complete');
        put('scNextClock', `${view.events.length}/${view.events.length}`);
        put('scNextWhen', 'Every Grand Prix of the season has finished.');
      }
      return;
    }
    if (view) {
      /* A season that is over: how much of it was run, in place of the label and the clock. */
      const lastEvent = view.events[view.events.length - 1];
      const last = lastEvent.sessions[lastEvent.sessions.length - 1];
      card?.classList.add('is-summary');
      put('scNextLabel', '');
      put('scNextClock', '');
      put('scNextTitle', `${view.events.length}/${view.events.length} Season complete`);
      put('scNextWhen', `${formatWeekendRange(view.events[0].sessions[0].ts, last.ts, 'UTC')} ${view.season}`);
      return;
    }
    card?.classList.remove('is-summary');
    if (!testing) return;
    const now = Date.now();
    const events = [...calendar, ...testing];
    const live = findLiveSession(now, events), next = findNextSession(now, events);
    if (live) {
      put('scNextLabel', 'Live now');
      put('scNextTitle', live.session.name);
      put('scNextClock', 'Live');
      put('scNextWhen', `${displayRoundName(live.event)} · Started ${formatTime(live.session.ts)}`);
    } else if (next) {
      put('scNextLabel', 'Next session');
      put('scNextTitle', next.session.name);
      put('scNextClock', formatScheduleClock(next.session.ts, now));
      put('scNextWhen', `${displayRoundName(next.event).replace(' Grand Prix', ' GP')} · ${formatSessionLong(next.session.ts)}`);
    } else {
      /* Every test day is over and the site is still on the old season: the page takes the box back. */
      testing = null;
      show(false);
    }
  }

  async function choose(season: number): Promise<void> {
    const previous = view?.season ?? SITE_SEASON;
    if (season === previous) return;
    select!.disabled = true;
    put('scSeasonNote', `Loading ${season}…`);
    list!.classList.add('is-loading');
    const featured = $('featuredRound');
    /* The cards on screen turn away while the season is fetched. */
    const gone = Promise.all([tilesOut(list), tilesOut(featured)]);
    try {
      view = season === SITE_SEASON ? null : await loadSeason(season);
      await gone;
      show(view !== null);
      if (view) {
        /* The round the season on show had put above the list is not part of a past season. */
        if (featured) { featured.replaceChildren(); featured.hidden = true; }
        await (await import('./schedule-past')).renderPast(view);
      }
      /* The new cards turn in behind the ones that have gone. */
      list!.classList.remove('is-loading');
      void tilesIn(list);
      void tilesIn(featured);
      label(view);
      paintBox();
      put('scSeasonNote', '');
      const url = new URL(location.href);
      if (view) url.searchParams.set('season', String(view.season)); else url.searchParams.delete('season');
      url.hash = '';
      history.replaceState(null, '', url);
    } catch {
      /* The season could not be shown: the cards that were turning away turn back. */
      list!.classList.remove('is-loading');
      void tilesIn(list);
      void tilesIn(featured);
      put('scSeasonNote', `The ${season} calendar could not be loaded — try again.`);
      select!.value = String(previous);
    } finally {
      select!.disabled = false;
      list!.classList.remove('is-loading');
    }
  }

  /* The season after the one on show, the season on show, and every season back to the first. */
  for (const season of seasonOptions(SITE_SEASON + 1)) select.add(new Option(String(season), String(season)));
  /* The newest season is the first option, and a select opens on its first option: the calendar
     on show is the season on show. */
  select.value = String(SITE_SEASON);
  select.addEventListener('change', () => { void choose(Number(select.value)); });
  wrap.hidden = false;

  /* A link to another season opens on it; anything else opens on the season the site shows. */
  const wanted = Number(new URLSearchParams(location.search).get('season'));
  if (Number.isInteger(wanted) && wanted >= FIRST_SEASON && wanted <= SITE_SEASON + 1 && wanted !== SITE_SEASON) {
    select.value = String(wanted);
    void choose(wanted);
  }

  /* Between two seasons the box counts down to the next season's test days. The page itself says
     the season is complete, so this repaints the box after every paint the page makes. */
  function loadBreakTesting(): void {
    testingChecked = true;
    void loadTesting(SITE_SEASON + 1)
      .then(days => { testing = days ? [days] : null; paintBox(); })
      .catch(() => { /* the page keeps its own season-complete box */ });
  }
  if (winterBreakSeason() > SITE_SEASON) loadBreakTesting();
  window.setInterval(() => {
    if (document.hidden) return;
    if (!testingChecked && winterBreakSeason() > SITE_SEASON) loadBreakTesting();
    paintBox();
  }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) paintBox(); });
}
