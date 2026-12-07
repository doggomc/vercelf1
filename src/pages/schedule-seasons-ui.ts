/* The season switcher on /schedule, and the box above the list between two seasons. Both are
   optional and load after the first paint, so the page itself carries neither a second calendar
   nor the code that draws one, and a visitor who never leaves the season on show pays for neither.

   A past season is a timetable: its cards have no circuit art, no weekend page and no winner (a
   winner would be a second request, and a season is one), and its practice and qualifying before
   2025 often come with a date and no start time. */
import { SITE_SEASON } from '../config';
import { flagHtml } from '../data/flags';
import type { RaceEvent } from '../data/schedule';
import { loadTesting } from '../data/schedules';
import {
  calendar, findLiveSession, findNextSession, formatDay, formatTime, winterBreakSeason,
} from '../services/weekend';
import {
  displayRoundName, esc, formatScheduleClock, formatSessionLong, formatWeekendRange,
} from './schedule-format';
import { FIRST_SEASON, loadSeason, seasonOptions, type SeasonView } from './schedule-seasons';

const $ = (id: string) => document.getElementById(id);
/** Write text only when it changes: the box is repainted every second. */
const put = (id: string, text: string): void => {
  const node = $(id);
  if (node && node.textContent !== text) node.textContent = text;
};

/* The same weekday and date the page shows a timed session, read in UTC instead of the viewer's zone. */
const utcDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const sessionTime = (session: RaceEvent['sessions'][number]): string =>
  /* A date without a time is the circuit's own day: it is not shifted into the viewer's zone,
     and no clock is invented for it. */
  session.start.length > 10
    ? `${esc(formatDay(session.ts))} · <b>${esc(formatTime(session.ts))}</b>`
    : `${utcDay.format(session.ts)} · <b>time not listed</b>`;

/** The season's rounds, in the page's own card layout minus what only the season on show has. */
function renderPast(view: SeasonView): void {
  const list = $('roundList');
  const featured = $('featuredRound');
  if (featured) { featured.replaceChildren(); featured.hidden = true; }
  if (!list) return;
  list.innerHTML = view.events.map((event) => {
    const last = event.sessions[event.sessions.length - 1];
    const dates = esc(formatWeekendRange(event.sessions[0].ts, last.ts, 'UTC'));
    const rows = event.sessions.map(session => `<li class="sc-sess-row">
      <span class="sc-sess-name">${esc(session.name)}</span>
      <span class="sc-sess-time">${sessionTime(session)}</span>
    </li>`).join('');
    return `<li class="sc-item" id="round-${event.round}">
      <article class="card card-hover sc-card is-done" data-round="${event.round}">
        <div class="sc-row">
          <div class="sc-rnd">
            <span class="sc-rnd-label">ROUND</span>
            <span class="sc-rnd-num num">${event.round}</span>
          </div>
          <div class="sc-main">
            <div class="sc-title-row">
              ${flagHtml(view.flags[event.round - 1], 'flag sc-flag')}
              <h3 class="sc-gp-name">${esc(displayRoundName(event))}</h3>
              ${event.sprint ? '<span class="sc-lozenge sc-lozenge-sprint">Sprint</span>' : ''}
            </div>
            <p class="sc-venue"><span class="sc-mobile-rnd">Round ${event.round} · </span>${esc(event.circuit)} · ${esc(event.locality)}</p>
            <div class="sc-mobile-meta">
              <span class="sc-dates">${dates}</span>
              <span class="sc-kind">Completed</span>
            </div>
          </div>
          <div class="sc-aside">
            <p class="sc-dates">${dates}</p>
            <div class="sc-status"><span class="sc-kind">Completed</span></div>
          </div>
          <span class="sc-chev" aria-hidden="true">↗</span>
        </div>
        <button type="button" class="sc-quick-toggle" data-past-toggle="${event.round}" aria-expanded="false" aria-controls="sc-drawer-${event.round}">Show session times</button>
        <div class="sc-drawer" id="sc-drawer-${event.round}" inert aria-hidden="true">
          <div class="sc-drawer-clip"><div class="sc-drawer-inner">
            <ul class="sc-sess-list">${rows}</ul>
          </div></div>
        </div>
      </article>
    </li>`;
  }).join('');
}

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

  /** The box above the list, whenever the page is not painting it: a past season's span, or the
   *  season on show waiting for the next season's test days. */
  function paintBox(): void {
    if (view) {
      const lastEvent = view.events[view.events.length - 1];
      const last = lastEvent.sessions[lastEvent.sessions.length - 1];
      put('scNextLabel', `${view.season} season`);
      put('scNextTitle', `${view.events.length} rounds`);
      put('scNextClock', '—');
      put('scNextWhen', `${formatWeekendRange(view.events[0].sessions[0].ts, last.ts, 'UTC')} ${view.season}`);
      return;
    }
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
    try {
      view = season === SITE_SEASON ? null : await loadSeason(season);
      show(view !== null);
      if (view) renderPast(view);
      label(view);
      paintBox();
      put('scSeasonNote', '');
      const url = new URL(location.href);
      if (view) url.searchParams.set('season', String(view.season)); else url.searchParams.delete('season');
      url.hash = '';
      history.replaceState(null, '', url);
    } catch {
      put('scSeasonNote', `The ${season} calendar could not be loaded — try again.`);
      select!.value = String(previous);
    } finally {
      select!.disabled = false;
      list!.classList.remove('is-loading');
    }
  }

  for (const season of seasonOptions()) select.add(new Option(String(season), String(season)));
  select.addEventListener('change', () => { void choose(Number(select.value)); });
  list.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-past-toggle]');
    if (!button) return;
    const open = button.getAttribute('aria-expanded') !== 'true';
    const drawer = $(button.getAttribute('aria-controls') ?? '');
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Hide session times' : 'Show session times';
    if (drawer) { drawer.toggleAttribute('inert', !open); drawer.setAttribute('aria-hidden', String(!open)); }
    button.closest('.sc-card')?.classList.toggle('is-open', open);
  });
  wrap.hidden = false;

  /* A link to a past season opens on it; anything else opens on the season the site shows. */
  const wanted = Number(new URLSearchParams(location.search).get('season'));
  if (Number.isInteger(wanted) && wanted >= FIRST_SEASON && wanted < SITE_SEASON) {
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
