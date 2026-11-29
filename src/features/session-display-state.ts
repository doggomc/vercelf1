/** Display-only estimates, separate from the deliberately longer playback
 * window. They are not authoritative live timing or official results. */
export function inScheduledSessionWindow(session: {ts:number; slug:string}, now: number): boolean {
  const duration = session.slug === 'race' ? 2 * 60 * 60_000 : 75 * 60_000;
  return Number.isFinite(session.ts) && now >= session.ts && now < session.ts + duration;
}
