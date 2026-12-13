import { initShell } from '../ui/shell';
import { schedule, SCHEDULE_SEASON } from '../data/schedule';
/* Every page except the cockpit carries the open-page counter in its header. */
import '../viewer-counter';
import {
  calendar, countdownParts, findFocusEvent, findLiveSession, findNextSession,
  formatFull, formatTime, sessionPhase, winterBreakSeason, type RaceEvent, type SessionInfo,
} from '../services/weekend';
import { loadTesting } from '../data/schedules';

initShell();
/* The terrain is scenery: it does not follow the pointer or answer touches. */
void import('../features/topography').then(m => m.initTopography(document.getElementById('heroTopo') as HTMLCanvasElement | null, { interactive: false })).catch(() => {});

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const text = (id: string, value: string) => {
  const el = $ (id);
  if (el) el.textContent = value;
};

/* ── Hero: which Grand Prix is in focus right now ───────────────────────── */

const hero = document.querySelector<HTMLElement>('.hero');
/** The season the hero looks forward to, or 0 while the season is on. */
let breakSeason = 0;
/** Between seasons the card and the strip show the next season's pre-season testing: `undefined`
 *  while its calendar file loads, `null` once it is known that the season has no test days. */
let breakTesting: RaceEvent[] | null | undefined;
/** Whether the season on show opens with test days, which its calendar already carries. */
const calendarOpensWithTesting = calendar[0]?.round === 0;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));

function wrapWords(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .map((word) => {
      /* Allow a clean break right after an explicit hyphen (e.g. "Barcelona-Catalunya") while keeping every word intact. */
      const parts = word.split(/(?<=-)/);
      return parts.map((p) => `<span class="gp-word">${escapeHtml(p)}</span>`).join('');
    })
    .join(' ');
}

/* The cockpit hero set the name in two tones: the location solid, "Grand Prix"
   outlined in the team colour. Same split here, so the two pages agree. */
function heroName(name: string, outline = 'Grand Prix'): string {
  /* The calendar spells the series "Grand Prix" and the test "testing"; both end the name. */
  const index = name.toLowerCase().lastIndexOf(` ${outline.toLowerCase()}`);
  if (index <= 0) return wrapWords(name);
  /* The location sits in its own span so a phone can put "Grand Prix" on the next
     line; on a wide screen the space between them keeps them on one line. */
  return `<span class="gp-place">${wrapWords(name.slice(0, index))}</span> <em>${outline}</em>`;
}

/* Pre-season testing is not a round: its tag is the dates, and the strip is the test, not a weekend. */
const isTesting = (event: { round: number }) => event.round === 0;
/* The official dates, whatever the visitor's clock: the days run 04:00–12:00 UTC. */
const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function heroTag(event: { round: number; sessions: Array<{ ts: number }> }): string {
  if (!isTesting(event)) return `Round ${event.round} of ${schedule.length}`;
  return `${dayMonth.format(event.sessions[0].ts)} – ${dayMonth.format(event.sessions[event.sessions.length - 1].ts)}`;
}

/* Maximize the hero heading to fill the container width without ever splitting a word. */
function fitHeroTitle(): void {
  const title = $('heroTitle');
  const copy = title?.parentElement;
  if (!title || !copy) return;
  /* Desktop keeps the season's two-tone name at the size the stylesheet gives it. The break
     heading is fitted at every width, because "Pre-Season Testing" is wider than any Grand Prix. */
  if (!title.classList.contains('is-break') && window.innerWidth > 700) {
    title.style.fontSize = '';
    title.classList.remove('is-nowrap-place');
    return;
  }
  const avail = copy.clientWidth - 8;
  if (avail <= 0) return;
  const placeEl = title.querySelector<HTMLElement>('.gp-place');
  const emEl = title.querySelector<HTMLElement>('em');
  const words = [...title.querySelectorAll<HTMLElement>('.gp-word')];
  const REF = 48;

  title.style.fontSize = '';
  const natural = parseFloat(getComputedStyle(title).fontSize) || REF;
  title.classList.add('is-measuring');
  title.style.fontSize = `${REF}px`;
  const emW = emEl ? emEl.getBoundingClientRect().width : 0;
  const placeSingleW = placeEl ? placeEl.getBoundingClientRect().width : 0;
  const maxWordW = words.reduce((m, w) => Math.max(m, w.getBoundingClientRect().width), 0);

  // The break heading always keeps "Pre-Season" on one line, with "Testing" under it.
  const singleLinePlace = title.classList.contains('is-break') || words.length <= 1 || placeSingleW <= Math.max(emW * 1.12, 1);
  const targetW = Math.max(emW, singleLinePlace ? placeSingleW : maxWordW, 1);
  const fitted = Math.max(32, Math.min(natural, Math.floor((avail / targetW) * REF)));

  title.classList.remove('is-measuring');
  title.classList.toggle('is-nowrap-place', singleLinePlace);
  title.style.fontSize = `${fitted}px`;
}

/* Between two seasons the hero announces the next season's test days: "Pre-Season" in white and
   "Testing" outlined in red where "Grand Prix" usually sits, with the test's dates and venue
   under it. The countdown card and the strip (paintRail) show those days as soon as they load. */
function paintHero(now: number): void {
  const title = $('heroTitle');
  breakSeason = winterBreakSeason(now);
  const onBreak = breakSeason > 0;
  hero?.classList.toggle('is-break', onBreak);
  title?.classList.toggle('is-break', onBreak);
  if (onBreak) {
    /* The season on show already carries its own test days; the next season's are fetched. */
    if (breakSeason === SCHEDULE_SEASON) breakTesting = calendarOpensWithTesting ? [calendar[0]] : null;
    else if (breakTesting === undefined) void loadBreakTesting(breakSeason);
    const testing = breakTesting?.[0];
    /* Test days to announce, or still on their way: the heading says so. A season with no test
       days to wait for falls back to naming the season, with nothing else in the hero. */
    const announcesTesting = breakTesting !== null;
    hero?.classList.toggle('is-idle', !announcesTesting);
    if (announcesTesting) {
      if (title) title.innerHTML = `<span class="gp-place">${wrapWords('Pre-Season')}</span> <em class="is-red">${wrapWords('Testing')}</em>`;
      document.title = 'Pre-Season Testing — FreeF1';
      text('heroRound', testing ? heroTag(testing) : '');
      text('heroVenue', testing ? `${testing.circuit} · ${testing.locality}, ${testing.country}` : '');
    } else {
      if (title) title.innerHTML = `<span class="gp-place">${wrapWords('See you in')}</span> <em class="is-red">${breakSeason}</em>`;
      document.title = `See you in ${breakSeason} — FreeF1`;
    }
    fitHeroTitle();
    return;
  }
  hero?.classList.remove('is-idle');
  /* The season is on: forget the test days of a break that has ended, so the next one loads its own. */
  breakTesting = undefined;
  const focus = findFocusEvent(now);
  if (!focus) return;
  if (title) title.innerHTML = heroName(focus.name, isTesting(focus) ? 'Testing' : 'Grand Prix');
  text('heroRound', heroTag(focus));
  text('heroVenue', `${focus.circuit} · ${focus.locality}, ${focus.country}`);
  document.title = `${focus.name} — FreeF1`;
  fitHeroTitle();
}

/** The next season's test days live in that season's calendar file, which is fetched only when the
 *  break starts, so no page carries a calendar it does not show. */
async function loadBreakTesting(season: number): Promise<void> {
  try { breakTesting = await loadTesting(season).then((testing) => (testing ? [testing] : null)); }
  catch { breakTesting = null; }
  if (winterBreakSeason() !== season) return;
  paintHero(Date.now());
  paintRail(Date.now());
}

paintHero(Date.now());
void document.fonts?.ready?.then(() => fitHeroTitle());
let fitRaf = 0;
window.addEventListener('resize', () => {
  if (fitRaf) cancelAnimationFrame(fitRaf);
  fitRaf = requestAnimationFrame(() => {
    fitRaf = 0;
    fitHeroTitle();
  });
}, { passive: true });

/* ── Countdown card ─────────────────────────────────────────────────────── */

let countdownTarget: number | null = null;

function paintNextCard(info: SessionInfo | null, liveInfo: SessionInfo | null): void {
  const name = $('nextSessionName');
  const session = $('nextSession');
  const tag = $('nextTag');
  const local = $('nextLocal');

  /* The card reads top to bottom as name, then session: the name is the loud line,
     the session a quiet one directly beneath it. */
  const set = (eventName: string, sessionName: string, live: boolean) => {
    if (name) name.textContent = eventName;
    if (session) {
      session.textContent = sessionName;
      session.classList.toggle('is-live', live);
    }
  };

  if (liveInfo) {
    set(liveInfo.event.name, `${liveInfo.session.name} — on air`, true);
    if (tag) { tag.textContent = 'Live now'; tag.className = 'next-round is-live'; }
    if (local) local.textContent = `Started ${formatTime(liveInfo.session.ts)}`;
    $('countdown')?.setAttribute('aria-label', `${liveInfo.session.name} is scheduled now`);
    countdownTarget = null;
    paintCountdown();
    return;
  }

  if (!info) {
    set('Season complete', 'See you next year', false);
    if (tag) { tag.textContent = '—'; tag.className = 'next-round'; }
    if (local) local.textContent = '';
    $('countdown')?.setAttribute('aria-label', 'No upcoming session');
    countdownTarget = null;
    paintCountdown();
    return;
  }

  set(info.event.name, info.session.name, false);
  if (tag) {
    tag.textContent = isTesting(info.event) ? `${info.session.name} of ${info.event.sessions.length}` : `Round ${info.event.round}`;
    tag.className = 'next-round';
  }
  if (local) local.textContent = formatFull(info.session.ts);
  $('countdown')?.setAttribute('aria-label', `${info.session.name} starts in`);
  countdownTarget = info.session.ts;
  paintCountdown();
}

function paintCountdown(): void {
  const root = $('countdown');
  if (!root) return;
  const parts = countdownTarget === null
    ? { days: 0, hours: 0, minutes: 0, seconds: 0, done: true }
    : countdownParts(countdownTarget);
  const set = (unit: string, value: number | null) => {
    const el = root.querySelector<HTMLElement>(`[data-unit="${unit}"]`);
    if (!el) return;
    const label = value === null ? '--' : String(value).padStart(2, '0');
    if (el.textContent === label) return;
    const old = el.textContent || '';
    if (el.children.length !== label.length) {
      el.replaceChildren(...[...label].map(char => { const digit = document.createElement('span'); digit.className = 'count-digit'; digit.textContent = char; return digit; }));
      return;
    }
    [...label].forEach((char, i) => {
      const digit = el.children[i] as HTMLElement;
      if (digit.textContent === char) return;
      digit.textContent = char;
      if (old && !matchMedia('(prefers-reduced-motion: reduce)').matches) digit.animate([{ opacity: .35, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 250, easing: 'ease-out' });
    });
  };
  set('d', countdownTarget === null ? null : parts.days);
  set('h', countdownTarget === null ? null : parts.hours);
  set('m', countdownTarget === null ? null : parts.minutes);
  set('s', countdownTarget === null ? null : parts.seconds);
}

const tick = setInterval(paintCountdown, 1000);
/* Stop ticking in a background tab; catch up the moment it is visible again. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  paintCountdown();
});

/* ── This weekend's sessions ────────────────────────────────────────────── */

const weekendDay = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const weekendNumber = new Intl.DateTimeFormat(undefined, { day: 'numeric' });
function sessionRelative(ts: number, now: number): string {
  const minutes = Math.max(0, Math.ceil((ts - now) / 60_000));
  if (minutes >= 1440) { const days = Math.floor(minutes / 1440); return `in ${days} ${days === 1 ? 'day' : 'days'}`; }
  if (minutes >= 60) { const hours = Math.floor(minutes / 60); return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`; }
  return `in ${minutes} min`;
}

function paintSessionStrip(now: number, events: RaceEvent[]): void {
  const strip = $('sessionStrip');
  if (!strip) return;
  const event = findFocusEvent(now, events);
  if (!event) { strip.replaceChildren(); return; }
  const nextTs = findNextSession(now, events)?.session.ts ?? null;
  const weekLabel = document.querySelector<HTMLElement>('.week-label');
  if (weekLabel) weekLabel.textContent = isTesting(event) ? 'Testing days' : 'This weekend';

  strip.innerHTML = event.sessions.map((session) => {
    const phase = sessionPhase(session, now, nextTs);
    const status = phase === 'next' ? sessionRelative(session.ts, now) : phase === 'live' ? 'On air' : '';
    const iso = new Date(session.ts).toISOString();
    return `<li class="session-row ${phase}">
      <time class="session-day" datetime="${iso}"><span>${escapeHtml(weekendDay.format(session.ts))}</span><b>${escapeHtml(weekendNumber.format(session.ts))}</b></time>
      <span class="session-copy"><span class="session-name">${escapeHtml(session.name)}</span><time class="session-time" datetime="${iso}">${escapeHtml(formatTime(session.ts))}</time></span>
      ${status ? `<span class="session-relative">${escapeHtml(status)}</span>` : ''}
    </li>`;
  }).join('');
}

/** The countdown card and the strip follow the calendar on show; between seasons they follow the
 *  coming test days, and wait for them rather than show the season that has just ended. */
function paintRail(now: number = Date.now()): void {
  if (breakSeason && breakTesting === undefined) return;
  const events = breakSeason ? breakTesting ?? calendar : calendar;
  paintNextCard(findNextSession(now, events), findLiveSession(now, events));
  paintSessionStrip(now, events);
}

paintRail();

/* Minute-level refresh: the strip changes on its own when a session ends, and the hero
   switches to or from the winter break at the edge of the season. */
setInterval(() => {
  if (document.hidden) return;
  const now = Date.now();
  if (winterBreakSeason(now) !== breakSeason) paintHero(now);
  paintRail(now);
}, 60_000);

export { tick };
