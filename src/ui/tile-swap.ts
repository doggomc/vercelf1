/* Changing season on a page of tiles: the tiles on screen turn away in a wave, the page puts the
   new season's tiles in their place, and those turn in the same wave. Only tiles near the
   viewport take part — the rest are swapped unseen — and a visitor who has asked for less motion,
   or whose tab is in the background, gets a plain swap.

   The pace belongs to the stylesheet: --swap-speed on the root slows the whole hand-over down. */

const STEP = 24;     // ms between a tile and the next one in the wave
const OUT = 240;     // ms a tile takes to turn away
const IN = 420;      // ms a tile takes to turn in
const TOP = 12;      // the wave is never longer than this many steps
const PICTURES = 320; // ms the tiles wait, hidden, for their pictures

const wait = (ms: number) => new Promise<void>(done => { window.setTimeout(done, ms); });
const pace = () => {
  const set = Number(getComputedStyle(document.documentElement).getPropertyValue('--swap-speed'));
  return set > 0 ? set : 1;
};
const calm = () => document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type Wave = { host: HTMLElement; tiles: HTMLElement[]; length: number };

/** The host's tiles that are on screen, each given its place in the wave as --swap-delay: the
 *  column it sits in plus its row, counted from the first row on screen. */
function wave(host: HTMLElement | null, selector: string): Wave | null {
  if (!host || calm()) return null;
  const box = (tile: HTMLElement) => tile.getBoundingClientRect();
  const all = [...host.querySelectorAll<HTMLElement>(selector)];
  const tiles = all.filter(tile => { const r = box(tile); return r.width > 0 && r.bottom > -80 && r.top < innerHeight + 80; });
  if (!tiles.length) return null;
  /* Rows and columns are the distinct places the tiles start at, so a list of uneven cards and a
     grid of equal ones are both read correctly. */
  const tops = [...new Set(all.map(tile => Math.round(box(tile).top)))].sort((a, b) => a - b);
  const lefts = [...new Set(all.map(tile => Math.round(box(tile).left)))].sort((a, b) => a - b);
  const first = Math.min(...tiles.map(tile => tops.indexOf(Math.round(box(tile).top))));
  let length = 0;
  for (const tile of tiles) {
    const place = Math.min(TOP, lefts.indexOf(Math.round(box(tile).left)) + tops.indexOf(Math.round(box(tile).top)) - first);
    tile.style.setProperty('--swap-delay', `${place * STEP}ms`);
    length = Math.max(length, place);
  }
  return { host, tiles, length: length * STEP };
}

/** The pictures the tiles are still waiting for. A picture a tile loads as it comes into view is
 *  asked for now, so that the tile does not turn in without it. */
function pictures(tiles: HTMLElement[]): HTMLImageElement[] {
  return tiles.flatMap(tile => [...tile.querySelectorAll('img')]).filter((img) => {
    const src = img.dataset.circuitSrc;
    if (src && !img.getAttribute('src')) { img.src = src; delete img.dataset.circuitSrc; }
    return !!img.getAttribute('src') && !img.complete;
  });
}
const load = (img: HTMLImageElement): Promise<unknown> => {
  if (img.decode) return img.decode().catch(() => undefined);
  return new Promise(done => { img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true }); });
};

const timers = new WeakMap<HTMLElement, number>();

/** Turn the tiles on screen away. The promise is kept once the last of them has gone. */
export function tilesOut(host: HTMLElement | null, selector = ':scope > *'): Promise<void> {
  const w = wave(host, selector);
  if (!w) return Promise.resolve();
  w.host.classList.remove('is-swapping-in', 'is-swapping-ready');
  w.host.classList.add('is-swapping-out');
  return wait((w.length + OUT + 30) * pace());
}

/** Turn in the tiles that have just taken their place — or, when a season could not be loaded,
 *  turn the old ones back. */
export async function tilesIn(host: HTMLElement | null, selector = ':scope > *'): Promise<void> {
  if (!host) return;
  host.classList.remove('is-swapping-out');
  const w = wave(host, selector);
  if (!w) return;
  /* The entrance a tile is drawn with is for the page's first paint, not for one that turns in. */
  for (const tile of host.querySelectorAll('.rise')) tile.classList.remove('rise');
  host.classList.add('is-swapping-in');
  /* A tile is held, hidden, for its pictures, so that it does not turn in empty. */
  await Promise.race([Promise.all(pictures(w.tiles).map(load)), wait(PICTURES * pace())]);
  host.classList.add('is-swapping-ready');
  window.clearTimeout(timers.get(host));
  timers.set(host, window.setTimeout(() => {
    host.classList.remove('is-swapping-in', 'is-swapping-ready');
    timers.delete(host);
  }, (w.length + IN + 60) * pace()));
}
