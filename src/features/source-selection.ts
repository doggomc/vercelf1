/** Update selected source in place so unrelated buttons and focus do not reset. */
export function syncSourceSelection(container: HTMLElement | null, index: number): void {
  container?.querySelectorAll<HTMLButtonElement>('button[data-source-index]').forEach(button => {
    const active = button.dataset.sourceIndex === String(index);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

/** A click on the chip that is already selected is a retry, not a no-op — unless the
 *  visitor picked that chip themselves and its own feed is on screen, so a double-click
 *  never restarts a working stream. `fallbackMoved` covers the chip an automatic fallback
 *  selected for them: dropping that click is what made rapid chip clicks look ignored. */
export function shouldRetrySelectedSource(state: {
  clicked: number;
  current: number;
  playing: number;
  onStage: boolean;
  fallbackMoved: boolean;
}): boolean {
  if (state.clicked !== state.current) return false;
  return state.fallbackMoved || state.playing !== state.clicked || !state.onStage;
}
