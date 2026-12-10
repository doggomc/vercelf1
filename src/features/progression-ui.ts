import { SITE_SEASON } from '../config';
// The complete history UI is deferred until the graphs are near the viewport.
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const set = (id: string, text: string) => { const node = $(id); if (node) node.textContent = text; };
const retry = $('progressionRetry') as HTMLButtonElement | null;
let progressionPending = false;
let progressionLastLoaded = 0;
/* The season the charts follow: the one the page was opened on, then whichever the switcher names. */
let season = Number(new URLSearchParams(location.search).get('season')) || SITE_SEASON;
window.addEventListener('freef1-season', (event) => {
  season = (event as CustomEvent<number>).detail;
  progressionLastLoaded = 0;
  void updateProgression();
});
async function updateProgression(): Promise<void> {
  if (progressionPending) return;
  progressionPending = true;
  if (retry) retry.hidden = true;
  try {
    const [{ loadProgression }, { renderProgression }] = await Promise.all([import('../features/standings-progression'), import('../features/progression-chart')]);
    renderProgression(await loadProgression(season));
    progressionLastLoaded = Date.now();
  } catch (error) {
    /* A season that has not started — the one on show until its first race, or the one after it —
       has nothing to chart yet, and nothing to retry for. */
    const waiting = season >= SITE_SEASON && error instanceof Error && error.message === 'Standings are not yet available';
    for (const type of ['drivers', 'constructors']) {
      const el = $(`${type}Progression`);
      if (el) el.textContent = waiting
        ? `The ${season} season has not started yet. The charts follow the first race.`
        : 'Points progression is unavailable or awaiting matching official results. Please try again later.';
      set(`${type}ProgressionRound`, '');
    }
    if (retry) retry.hidden = waiting;
  } finally { progressionPending = false; }
}
retry?.addEventListener('click', () => void updateProgression());
window.addEventListener('focus', () => { if (Date.now() - progressionLastLoaded > 15 * 60_000) void updateProgression(); });
// Avoid background polling when the page or charts are out of view.
window.setInterval(() => {
  const chart = $('standingsProgression');
  const rect = chart?.getBoundingClientRect();
  if (!document.hidden && rect && rect.bottom > 0 && rect.top < window.innerHeight && Date.now() - progressionLastLoaded >= 15 * 60_000) void updateProgression();
}, 15 * 60_000);
void updateProgression();
export {};
