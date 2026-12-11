/* Another season's cards on /schedule: the page's own card layout, with the circuit's thumbnail,
   the link to the weekend's own page and the winner on the chip. It loads only when a visitor
   picks another season, so the season on show carries none of it.

   The winners of 2015-2025 are recorded in src/data/past-winners.ts, so a past season still
   costs one request (its calendar). A season that is not recorded there asks Jolpica for its
   winners, as the season on show does, and the chips are filled in when the answer arrives.

   A season that has not started is drawn as one still to come: its weekends have no page of
   their own until the season is on show, and its chips name no winner. */
import { JOLPI, SITE_SEASON } from '../config';
import { CIRCUIT_ART } from '../data/circuit-art';
import { flagHtml } from '../data/flags';
import { PAST_WINNERS, type PastWinner } from '../data/past-winners';
import { constructorColor } from '../data/past-teams';
import type { RaceEvent } from '../data/schedule';
import { formatDay, formatTime } from '../services/weekend';
import {
  circuitImageHref, displayRoundName, esc, formatWeekendRange, grandPrixHref, TROPHY_SVG, winnerTeamName,
} from './schedule-format';
import type { SeasonView } from './schedule-seasons';

type Winner = {
  familyName: string;
  fullName: string;
  team: string;
  color: string;
  driverHref: string | null;
  teamHref: string | null;
};

const toWinner = ([familyName, fullName, team]: PastWinner, driverHref: (name: string) => string | null, teamHref: (apiName: string) => string | null): Winner => {
  const label = winnerTeamName(team);
  return {
    familyName,
    fullName,
    team: label,
    color: constructorColor(team),
    driverHref: driverHref(fullName),
    teamHref: teamHref(team),
  };
};

/* The same weekday and date the page shows a timed session, read in UTC instead of the viewer's zone. */
const utcDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const sessionTime = (session: RaceEvent['sessions'][number]): string =>
  /* A date without a time is the circuit's own day: it is not shifted into the viewer's zone,
     and no clock is invented for it. */
  session.start.length > 10
    ? `${esc(formatDay(session.ts))} · <b>${esc(formatTime(session.ts))}</b>`
    : `${utcDay.format(session.ts)} · <b>time not listed</b>`;

const badge = (winner: Winner | null, future = false): string => winner
  ? `<span class="sc-winner"><span class="team-bar sc-wbar" style="--team:${esc(winner.color)}"></span><span class="sc-wname">${esc(winner.familyName)}</span>${TROPHY_SVG}</span>`
  : `<span class="sc-kind">${future ? 'Grand Prix' : 'Completed'}</span>`;

const named = (name: string, href: string | null): string => (href ? `<a href="${esc(href)}">${esc(name)}</a>` : `<b>${esc(name)}</b>`);
const winnerLine = (winner: Winner | null): string => winner
  ? `<p class="sc-drawer-winner">Race winner: ${named(winner.fullName, winner.driverHref)} · ${named(winner.team, winner.teamHref)}</p>`
  : '';

function card(event: RaceEvent, flag: string, winner: Winner | null, future: boolean): string {
  const last = event.sessions[event.sessions.length - 1];
  /* A season that is over is read in UTC, as a record; one still to come in the viewer's own
     zone, as the season on show is. */
  const dates = esc(formatWeekendRange(event.sessions[0].ts, last.ts, future ? undefined : 'UTC'));
  const title = displayRoundName(event);
  /* The season's own thumbnail where the site holds a calendar for it, the circuit's where it
     does not. */
  const art = future ? circuitImageHref(event) : CIRCUIT_ART[event.circuitId ?? ''];
  const rows = event.sessions.map(session => `<li class="sc-sess-row">
      <span class="sc-sess-name">${esc(session.name)}</span>
      <span class="sc-sess-time">${sessionTime(session)}</span>
    </li>`).join('');
  /* Every season with a calendar file has a weekend page per round, the season still to come
     included: 2027's pages carry its session times now and fill in results as the rounds run.
     Only a round with no page behind it — one the site has no calendar for — stays static. */
  const open = `<a class="sc-row" href="${grandPrixHref(event)}" aria-label="View ${esc(title)} weekend page">`;
  return `<li class="sc-item" id="round-${event.round}">
      <article class="card card-hover sc-card${future ? '' : ' is-done'}" data-round="${event.round}">
        ${open}
          <div class="sc-rnd">
            <span class="sc-rnd-label">ROUND</span>
            <span class="sc-rnd-num num">${event.round}</span>
          </div>
          ${art ? `<div class="sc-thumb"><img src="${esc(art)}" alt="" width="144" height="81" loading="lazy" decoding="async"></div>` : ''}
          <div class="sc-main">
            <div class="sc-title-row">
              ${flagHtml(flag, 'flag sc-flag')}
              <h3 class="sc-gp-name">${esc(title)}</h3>
              ${event.sprint ? '<span class="sc-lozenge sc-lozenge-sprint">Sprint</span>' : ''}
            </div>
            <p class="sc-venue"><span class="sc-mobile-rnd">Round ${event.round} · </span>${esc(event.circuit)} · ${esc(event.locality)}</p>
            <div class="sc-mobile-meta">
              <span class="sc-dates">${dates}</span>
              <span data-winner="${event.round}">${badge(winner, future)}</span>
            </div>
          </div>
          <div class="sc-aside">
            <p class="sc-dates">${dates}</p>
            <div class="sc-status" data-winner="${event.round}">${badge(winner, future)}</div>
          </div>
          <span class="sc-chev" aria-hidden="true">↗</span>
        </a>
        <button type="button" class="sc-quick-toggle" data-past-toggle="${event.round}" aria-expanded="false" aria-controls="sc-drawer-${event.round}">Show session times</button>
        <div class="sc-drawer" id="sc-drawer-${event.round}" inert aria-hidden="true">
          <div class="sc-drawer-clip"><div class="sc-drawer-inner">
            <ul class="sc-sess-list">${rows}</ul>
            ${winner ? `<div class="sc-drawer-foot" data-winner-line="${event.round}">${winnerLine(winner)}</div>` : ''}
          </div></div>
        </div>
      </article>
    </li>`;
}

type RawWinners = {
  MRData?: {
    RaceTable?: {
      Races?: Array<{
        round?: string;
        Results?: Array<{
          Driver?: { givenName?: string; familyName?: string };
          Constructor?: { name?: string };
        }>;
      }>;
    };
  };
};

/** One request per season, kept for the visit; a failed one is kept out so it can be retried. */
const fetched = new Map<number, Promise<Winner[]>>();
function fetchWinners(season: number, driverHref: (name: string) => string | null, teamHref: (apiName: string) => string | null): Promise<Winner[]> {
  const pending = fetched.get(season);
  if (pending) return pending;
  const request = fetch(`${JOLPI}/${season}/results/1.json?limit=30`, { headers: { accept: 'application/json' } })
    .then(res => (res.ok ? res.json() as Promise<RawWinners> : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((data) => {
      const winners: Winner[] = [];
      for (const race of data?.MRData?.RaceTable?.Races ?? []) {
        const top = race.Results?.[0];
        const driver = top?.Driver;
        const round = Number(race.round);
        if (!driver?.familyName || !Number.isInteger(round) || round < 1) continue;
        winners[round - 1] = toWinner([driver.familyName, `${driver.givenName ?? ''} ${driver.familyName}`.trim(), top?.Constructor?.name ?? ''], driverHref, teamHref);
      }
      return winners;
    })
    .catch((error) => { fetched.delete(season); throw error; });
  fetched.set(season, request);
  return request;
}

/** Fill in the chips and drawer lines of the season on the page, once its winners are known. */
function paintWinners(view: SeasonView, winners: Winner[]): void {
  const future = view.season > SITE_SEASON;
  for (const event of view.events) {
    const winner = winners[event.round - 1] ?? null;
    for (const node of document.querySelectorAll(`#roundList [data-winner="${event.round}"]`)) node.innerHTML = badge(winner, future);
    for (const node of document.querySelectorAll(`#roundList [data-winner-line="${event.round}"]`)) node.innerHTML = winnerLine(winner);
  }
}

let shown: SeasonView | null = null;
let wired = false;

function toggle(event: Event): void {
  const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-past-toggle]');
  if (!button) return;
  const open = button.getAttribute('aria-expanded') !== 'true';
  const drawer = document.getElementById(button.getAttribute('aria-controls') ?? '');
  button.setAttribute('aria-expanded', String(open));
  button.textContent = open ? 'Hide session times' : 'Show session times';
  if (drawer) { drawer.toggleAttribute('inert', !open); drawer.setAttribute('aria-hidden', String(!open)); }
  button.closest('.sc-card')?.classList.toggle('is-open', open);
}

/** The season's rounds in the page's card layout. */
export async function renderPast(view: SeasonView): Promise<void> {
  const list = document.getElementById('roundList');
  if (!list) return;
  if (!wired) { list.addEventListener('click', toggle); wired = true; }
  /* The winner of a past round has a page for that season, and so does the team he won it for:
     both links stay in the season the visitor is looking at. */
  const none = (): null => null;
  const [{ pastDriverHref }, { findTeamPageByName, teamPageHref }] = await Promise.all([
    import('../data/past-driver-seasons').catch(() => ({ pastDriverHref: none })),
    import('../data/past-team-seasons').catch(() => ({ findTeamPageByName: none, teamPageHref: none })),
  ]);
  const driverHref = (name: string) => pastDriverHref(name, view.season);
  const teamHref = (apiName: string) => {
    const page = findTeamPageByName(apiName, view.season) ?? findTeamPageByName(winnerTeamName(apiName), view.season);
    return page ? teamPageHref(page) : null;
  };
  const recorded = PAST_WINNERS[view.season];
  const future = view.season > SITE_SEASON;
  list.innerHTML = view.events
    .map(event => card(event, view.flags[event.round - 1], recorded?.[event.round - 1] ? toWinner(recorded[event.round - 1], driverHref, teamHref) : null, future))
    .join('');
  shown = view;
  if (!recorded) {
    void fetchWinners(view.season, driverHref, teamHref)
      .then(winners => { if (shown === view) paintWinners(view, winners); })
      .catch(() => { /* the cards stay as they are: a season with no winner on its chips */ });
  }
}
