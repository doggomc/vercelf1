/* Changing season on a page of tiles: the tiles on screen dissolve out of focus in a short
   cascade, the page puts the new season's tiles in their place, and those rise into focus one
   after the other. Only tiles near the viewport take part — the rest are swapped unseen — and a
   visitor who has asked for less motion, or whose tab is in the background, gets a plain swap.

   The pace belongs to the stylesheet: --swap-speed on the root slows the whole hand-over down. */

const OUT_STEP = 12; // ms between a tile and the next one on the way out
const STEP = 32;     // ms between a tile and the next one on the way in
const OUT = 220;     // ms a tile takes to dissolve
const IN = 560;      // ms a tile takes to come into focus
const TOP = 12;      // the cascade is never longer than this many steps
const PICTURES = 320; // ms the tiles wait, hidden, for their pictures

const wait = (ms: number) => new Promise<void>(done => { window.setTimeout(done, ms); });
const pace = () => {
  const set = Number(getComputedStyle(document.documentElement).getPropertyValue('--swap-speed'));
  return set > 0 ? set : 1;
};
const calm = () => document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type Wave = { host: HTMLElement; tiles: HTMLElement[]; out: number; inn: number; speed: number };

/** The host's tiles that are on screen, each given its place in the cascade as --swap-out-delay
 *  and --swap-delay: the column it sits in plus its row, counted from the first row on screen. */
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
  const speed = pace();
  let out = 0, inn = 0;
  for (const tile of tiles) {
    const place = Math.min(TOP, lefts.indexOf(Math.round(box(tile).left)) + tops.indexOf(Math.round(box(tile).top)) - first);
    tile.style.setProperty('--swap-out-delay', `${Math.round(place * OUT_STEP * speed)}ms`);
    tile.style.setProperty('--swap-delay', `${Math.round(place * STEP * speed)}ms`);
    out = Math.max(out, place * OUT_STEP * speed);
    inn = Math.max(inn, place * STEP * speed);
  }
  return { host, tiles, out, inn, speed };
}

/** The pictures the tiles are still waiting for. A picture a tile loads as it comes into view is
 *  asked for now, so that the tile does not arrive without it. */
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

/** Dissolve the tiles on screen. The promise is kept once the last of them has gone. */
export function tilesOut(host: HTMLElement | null, selector = ':scope > *'): Promise<void> {
  const w = wave(host, selector);
  if (!w) return Promise.resolve();
  w.host.classList.remove('is-swapping-in', 'is-swapping-ready');
  w.host.classList.add('is-swapping-out');
  return wait(w.out + OUT * w.speed + 30);
}

/** Bring in the tiles that have just taken their place — or, when a season could not be loaded,
 *  bring the old ones back. */
export async function tilesIn(host: HTMLElement | null, selector = ':scope > *'): Promise<void> {
  if (!host) return;
  host.classList.remove('is-swapping-out');
  const w = wave(host, selector);
  if (!w) return;
  /* The entrance a tile is drawn with is for the page's first paint, not for one that is brought in. */
  for (const tile of host.querySelectorAll('.rise')) tile.classList.remove('rise');
  host.classList.add('is-swapping-in');
  /* A tile is held, hidden, for its pictures, so that it does not arrive without them. */
  await Promise.race([Promise.all(pictures(w.tiles).map(load)), wait(PICTURES * w.speed)]);
  host.classList.add('is-swapping-ready');
  window.clearTimeout(timers.get(host));
  timers.set(host, window.setTimeout(() => {
    host.classList.remove('is-swapping-in', 'is-swapping-ready');
    timers.delete(host);
  }, w.inn + IN * w.speed + 60));
}
