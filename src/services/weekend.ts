/* Weekend maths shared by the home and schedule pages. Deliberately free of
   DOM code so it can be unit tested and so both pages agree on what "next"
   means at the same instant. */
import { activeTesting, schedule, SCHEDULE_SEASON, withTimes } from '../data/schedule';

/** Everything the active season has on track: its rounds, preceded by its pre-season testing days
 *  when it has any. Testing is not a round: it has no round number, no grand-prix page and no results,
 *  so the pages that list rounds keep reading `schedule`. */
const testing = activeTesting ? withTimes(SCHEDULE_SEASON, [activeTesting])[0] : null;
export const calendar: RaceEvent[] = testing ? [testing, ...schedule] : schedule;

export type RaceEvent = (typeof schedule)[number];
export type Session = RaceEvent['sessions'][number];

/** A session is on air for its scheduled length: 75 minutes for practice,
 *  qualifying and sprints, two hours for the race, which can run long with a
 *  red flag. The cockpit uses the same window, so the home page, the schedule
 *  and the cockpit always agree on what is finished. */
export function sessionWindowMs(session: { slug: string; windowMs?: number }): number {
  if (session.windowMs) return session.windowMs;
  return session.slug === 'race' ? 2 * 60 * 60 * 1000 : 75 * 60 * 1000;
}

export type SessionInfo = { event: RaceEvent; session: Session };

export function findNextSession(now: number = Date.now(), events: RaceEvent[] = calendar): SessionInfo | null {
  for (const event of events) {
    for (const session of event.sessions) {
      if (session.ts + sessionWindowMs(session) > now) return { event, session };
    }
  }
  return null;
}

export function findLiveSession(now: number = Date.now(), events: RaceEvent[] = calendar): SessionInfo | null {
  for (const event of events) {
    for (const session of event.sessions) {
      if (now >= session.ts && now < session.ts + sessionWindowMs(session)) return { event, session };
    }
  }
  return null;
}

/** The season to look forward to while nothing is on track between two seasons, else 0.
 *  The winter break runs from the end of the active season's last session to the first
 *  session of the next: after the last one the next season is. Before the first session the
 *  calendar on show is the one to wait for — unless it opens with pre-season testing, when
 *  the season has already arrived and the hero names the test instead of the year. */
export function winterBreakSeason(now: number = Date.now(), events: RaceEvent[] = calendar): number {
  const lastEvent = events[events.length - 1];
  const first = events[0]?.sessions[0];
  const last = lastEvent?.sessions[lastEvent.sessions.length - 1];
  if (!first || !last) return 0;
  if (now < first.ts) return events[0].round === 0 ? 0 : SCHEDULE_SEASON;
  if (now >= last.ts + sessionWindowMs(last)) return SCHEDULE_SEASON + 1;
  return 0;
}

export function findLastSession(now: number = Date.now(), events: RaceEvent[] = calendar): SessionInfo | null {
  let last: SessionInfo | null = null;
  for (const event of events) {
    for (const session of event.sessions) {
      if (session.ts <= now) last = { event, session };
    }
  }
  return last;
}

/** The event that owns the horizon: live now, else next, else the last one run. */
export function findFocusEvent(now: number = Date.now(), events: RaceEvent[] = calendar): RaceEvent | null {
  const live = findLiveSession(now, events);
  if (live) return live.event;
  const next = findNextSession(now, events);
  if (next) return next.event;
  return findLastSession(now, events)?.event ?? null;
}

export type SessionPhase = 'done' | 'live' | 'next' | 'upcoming';

export function sessionPhase(session: Session, now: number, nextTs: number | null): SessionPhase {
  if (now >= session.ts && now < session.ts + sessionWindowMs(session)) return 'live';
  if (now >= session.ts + sessionWindowMs(session)) return 'done';
  return session.ts === nextTs ? 'next' : 'upcoming';
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fullFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const formatTime = (ts: number) => timeFmt.format(ts);
export const formatDay = (ts: number) => dayFmt.format(ts);
export const formatFull = (ts: number) => fullFmt.format(ts);

export function countdownParts(target: number, now: number = Date.now()) {
  const delta = Math.max(0, target - now);
  return {
    done: delta === 0,
    days: Math.floor(delta / 86_400_000),
    hours: Math.floor((delta / 3_600_000) % 24),
    minutes: Math.floor((delta / 60_000) % 60),
    seconds: Math.floor((delta / 1000) % 60),
  };
}

/** Short label used in the header pill and schedule rows. */
export function sessionShortName(name: string): string {
  return name
    .replace(/^Practice (\d)$/, 'FP$1')
    .replace('Sprint Qualifying', 'Sprint Qual')
    .replace('Qualifying', 'Quali');
}
