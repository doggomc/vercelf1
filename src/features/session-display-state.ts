import { sessionWindowMs } from '../services/weekend';

/** Display-only estimates, separate from the deliberately longer playback
 * window. They are not authoritative live timing or official results. */
export function inScheduledSessionWindow(session: {ts:number; slug:string; windowMs?:number}, now: number): boolean {
  return Number.isFinite(session.ts) && now >= session.ts && now < session.ts + sessionWindowMs(session);
}
