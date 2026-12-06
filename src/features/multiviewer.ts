import { boxesOverlap, constrainLayoutChange, decodeLayout, encodeLayout, findFreeLayoutSlot, fitLayout16x9, layoutOverlaps, resizeLayout16x9, transformLayoutBox, validateLayout, type LayoutBox } from './custom-layout';
import { isStreamRelayUrl } from '../lib/stream-relays';
/* Multiviewer — full-viewport multi-stream theater inspired by Rerace.
   Supports up to 9 simultaneous weellz.live F1 feeds (3x3 ceiling), Grid & Focus ("one big player,
   the rest small") layouts, GPU transform tile transitions, pointer drag-to-swap without reloading
   iframes, per-tile audio routing, fullscreen, keyboard shortcuts, and a searchable/filterable
   "Add streams" drawer with official 2026 driver portraits.

   Loaded lazily: visitors who never open Multiviewer download none of this chunk. */

import { BACKEND_API } from '../config';
import { DRIVER_PORTRAIT, headshot } from '../data/driver-portraits';

export type FeedCategory = 'broadcast' | 'onboard' | 'data';
export type BadgeKind = 'driver' | 'f1' | 'sky' | 'tracker' | 'data' | 'tv';

export interface FeedMeta {
  title: string;
  subtitle: string;
  category: FeedCategory;
  driverKey: string | null;
  badgeKind: BadgeKind;
}

export interface WeeloStream extends FeedMeta {
  id: string;
  streamId: string;
  label: string;
  live: boolean;
  stripped?: boolean;
  pasted?: string;
}

export interface TileBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function emptyMultiviewMessage(configKnown: boolean, autoEnabled: boolean, state: string, start: number | null, now = Date.now()): string {
  if (!configKnown) return 'Checking Auto-Streams status…';
  if (!autoEnabled) return 'Auto-Streams is disabled. The restart time is not available.';
  if (state === 'closed') {
    if (start && Number.isFinite(start) && start > now) {
      const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(start);
      return `Auto-Streams is paused. Scheduled to resume ${date}.`;
    }
    return 'Auto-Streams is paused. The next start time is not available yet.';
  }
  if (state === 'unknown') return 'Checking when Auto-Streams will be available…';
  if (state === 'unavailable') return 'Auto-Streams is unavailable. The schedule or stream providers could not be loaded.';
  return 'Auto-Streams is enabled, but no supported Multiview feeds are available right now.';
}

export const MAX_TILES = 9;
/* A phone, a small tablet or a low-core / low-memory machine cannot decode a wall of live players:
   every tile is a separate player, so the cost grows with each one that is playing. The number of
   streams a visitor can add is unchanged (MAX_TILES). On those devices only a few tiles play at
   once; the rest wait as tap-to-play posters, so the page stays responsive.
   ?mvlite=1 or ?mvlite=0 in the address overrides the guess. */
export interface DeviceProbe {
  location?: { search?: string };
  navigator?: { hardwareConcurrency?: number; deviceMemory?: number };
  matchMedia?: (query: string) => { matches: boolean };
  screen?: { width?: number; height?: number };
}
export function liteMultiview(win: DeviceProbe = window): boolean {
  try {
    const override = new URLSearchParams(win.location?.search || '').get('mvlite');
    if (override === '1') return true;
    if (override === '0') return false;
    const cores = Number(win.navigator?.hardwareConcurrency) || 0;
    const memory = Number(win.navigator?.deviceMemory) || 0;
    if ((cores && cores <= 4) || (memory && memory <= 4)) return true;
    const coarse = Boolean(win.matchMedia?.('(pointer: coarse)').matches);
    const short = Math.min(Number(win.screen?.width) || 0, Number(win.screen?.height) || 0);
    return coarse && short > 0 && short < 820;
  } catch { return false; }
}
/* How many tiles may play at once: every tile on a capable machine, two on a phone, four on a
   four-core laptop, two on a two-core or 2 GB machine. */
export function liveTileCap(lite: boolean, win: DeviceProbe = window): number {
  if (!lite) return MAX_TILES;
  try {
    if (win.matchMedia?.('(pointer: coarse)').matches) return 2;
    const cores = Number(win.navigator?.hardwareConcurrency) || 0;
    const memory = Number(win.navigator?.deviceMemory) || 0;
    return (cores && cores <= 2) || (memory && memory <= 2) ? 2 : 4;
  } catch { return 2; }
}
const GAP = 6;
const STATE_KEY = 'freef1_mvx_state_v1';

export const PLAYER = 'https://weellz.live/beta?stream=';
const ALLOW = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
const STRIPPED_SANDBOX = 'allow-scripts allow-same-origin allow-presentation';
const STREAM_API = BACKEND_API;

export function strippedPlayerUrl(streamId: string, apiBase = STREAM_API): string {
  const base = String(apiBase || '').replace(/\/+$/, '');
  return `${base}/api/stream/weellz-embed?stream=${encodeURIComponent(streamId)}&v=2`;
}

export function tileUrl(id: string, muted: boolean, base = ''): string {
  const url = base || `${PLAYER}${id}`;
  try {
    const parsed = url.startsWith('/') && typeof window !== 'undefined'
      ? new URL(url, window.location.origin)
      : new URL(url);
    parsed.searchParams.set('autoplay', '1');
    parsed.searchParams.set('mute', muted ? '1' : '0');
    return parsed.href;
  } catch {
    return `${url}${url.includes('?') ? '&' : '?'}autoplay=1&mute=${muted ? 1 : 0}`;
  }
}

export function racingLapOrigin(src: string): string | null {
  try {
    const url = new URL(src);
    return url.origin === 'https://weellz.live' ? url.origin : null;
  } catch { return null; }
}

export function postRacingLapAudio(frame: HTMLIFrameElement, muted: boolean, greet = false): boolean {
  const origin = racingLapOrigin(frame.src);
  if (!origin || !frame.contentWindow) return false;
  try {
    if (greet) frame.contentWindow.postMessage({ type: 'rl:host' }, origin);
    frame.contentWindow.postMessage({ type: 'rl:sound', mute: muted }, origin);
    return true;
  } catch { return false; }
}

function fit16x9(width: number, height: number): { w: number; h: number } {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  if (!w || !h) return { w: 0, h: 0 };
  return w / h > 16 / 9 ? { w: h * (16 / 9), h } : { w, h: w * (9 / 16) };
}

/* Optimal equal-size 16:9 grid inside width x height. */
export function layout(count: number, width: number, height: number): TileBox[] {
  if (count < 1 || width <= 0 || height <= 0) return [];
  let best: { cols: number; rows: number; t: { w: number; h: number } } | null = null;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const t = fit16x9((width - GAP * (cols - 1)) / cols, (height - GAP * (rows - 1)) / rows);
    if (!best || t.w > best.t.w) best = { cols, rows, t };
  }
  const { cols, rows, t } = best!;
  const top = (height - (rows * t.h + (rows - 1) * GAP)) / 2;
  const boxes: TileBox[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, count - row * cols);
    const left = (width - (inRow * t.w + (inRow - 1) * GAP)) / 2;
    boxes.push({
      x: left + (i % cols) * (t.w + GAP),
      y: top + row * (t.h + GAP),
      w: t.w,
      h: t.h,
    });
  }
  return boxes;
}

/* Focus mode: one large primary 16:9 tile + remaining tiles in a compact side/bottom strip. */
export function focusLayout(count: number, width: number, height: number): TileBox[] {
  if (count < 1 || width <= 0 || height <= 0) return [];
  if (count === 1) return layout(1, width, height);

  const rest = count - 1;
  if (width / height >= 1.25) {
    const cols = rest > 4 ? 2 : 1;
    const rows = Math.ceil(rest / cols);
    const sideShare = cols === 1 ? 0.26 : 0.34;
    const side = fit16x9((width * sideShare - GAP * (cols - 1)) / cols, (height - GAP * (rows - 1)) / rows);
    const stripW = cols * side.w + (cols - 1) * GAP;
    const main = fit16x9(width - stripW - GAP, height);
    const startX = (width - (main.w + GAP + stripW)) / 2;
    const boxes: TileBox[] = [{ x: startX, y: (height - main.h) / 2, w: main.w, h: main.h }];
    const stripH = rows * side.h + (rows - 1) * GAP;
    for (let i = 0; i < rest; i++) {
      boxes.push({
        x: startX + main.w + GAP + (i % cols) * (side.w + GAP),
        y: (height - stripH) / 2 + Math.floor(i / cols) * (side.h + GAP),
        w: side.w,
        h: side.h,
      });
    }
    return boxes;
  }

  const main = fit16x9(width, height * 0.45);
  const cols = 2;
  const rows = Math.ceil(rest / cols);
  const side = fit16x9((width - GAP) / cols, (height - main.h - GAP - GAP * (rows - 1)) / rows);
  const boxes: TileBox[] = [{ x: (width - main.w) / 2, y: 0, w: main.w, h: main.h }];
  for (let i = 0; i < rest; i++) {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, rest - row * cols);
    const left = (width - (inRow * side.w + (inRow - 1) * GAP)) / 2;
    boxes.push({
      x: left + (i % cols) * (side.w + GAP),
      y: main.h + GAP + row * (side.h + GAP),
      w: side.w,
      h: side.h,
    });
  }
  return boxes;
}

/** Screenshot-inspired mosaic: a 2x2 hero, right-hand stack and bottom row.
 * For seven to nine feeds it expands to four columns. All tiles retain 16:9. */
export function mosaicLayout(count: number, width: number, height: number): TileBox[] {
  if (count < 1 || width <= 0 || height <= 0) return [];
  if (count < 4) return focusLayout(count, width, height);
  const cols = count <= 6 ? 3 : 4;
  const rows = 3;
  const gx = GAP, gy = GAP * 9 / 16;
  const tile = fit16x9((width - gx * (cols - 1)) / cols, (height - gy * (rows - 1)) / rows);
  const fullW = cols * tile.w + (cols - 1) * gx;
  const fullH = rows * tile.h + (rows - 1) * gy;
  const left = (width - fullW) / 2, top = (height - fullH) / 2;
  const boxes: TileBox[] = [{x:left,y:top,w:2 * tile.w + gx,h:2 * tile.h + gy}];
  const slots: [number,number][] = [];
  // Right stack first, then the two bottom slots underneath the hero.
  for (let row = 0; row < rows; row++) for (let col = 2; col < cols; col++) slots.push([col,row]);
  slots.splice((cols - 2) * 2, 0, [0,2], [1,2]);
  for (const [col,row] of slots.slice(0,count - 1)) boxes.push({x:left+col*(tile.w+gx),y:top+row*(tile.h+gy),w:tile.w,h:tile.h});
  return boxes;
}

/** A large player with an evenly spaced strip of supporting feeds below. */
export function stripLayout(count: number, width: number, height: number): TileBox[] {
  if (count < 1 || width <= 0 || height <= 0) return [];
  if (count === 1) return layout(1, width, height);
  const rest = count - 1, cols = Math.min(rest, 4), rows = Math.ceil(rest / cols);
  // Solve for the largest hero width while reserving the rows below it.
  const byHeight = (height - rows * GAP + rows * (cols - 1) * GAP * 9 / (16 * cols)) / ((9 / 16) * (1 + rows / cols));
  const main = fit16x9(Math.min(width, Math.max(0, byHeight)), height);
  const side = fit16x9((main.w - (cols - 1) * GAP) / cols, height);
  const totalH = main.h + GAP + rows * side.h + (rows - 1) * GAP;
  const startY = Math.max(0, (height - totalH) / 2);
  const boxes: TileBox[] = [{x:(width-main.w)/2,y:startY,w:main.w,h:main.h}];
  for (let i = 0; i < rest; i++) {
    const row = Math.floor(i / cols), inRow = Math.min(cols, rest - row * cols);
    boxes.push({x:(width-(inRow*side.w+(inRow-1)*GAP))/2+(i%cols)*(side.w+GAP),y:startY+main.h+GAP+row*(side.h+GAP),w:side.w,h:side.h});
  }
  return boxes;
}

type MultiviewMode = 'grid' | 'focus' | 'mosaic' | 'strip' | 'custom';
const MULTIVIEW_MODES: MultiviewMode[] = ['grid','focus','mosaic','strip'];

const DRIVER_MATCHERS: [string, RegExp][] = [
  ['antonelli', /\b(antonelli|kimi)\b/i],
  ['russell', /\b(russell|george)\b/i],
  ['leclerc', /\b(leclerc|charles)\b/i],
  ['hamilton', /\b(hamilton|lewis)\b/i],
  ['norris', /\b(norris|lando)\b/i],
  ['piastri', /\b(piastri|oscar)\b/i],
  ['verstappen', /\b(verstappen|max)\b/i],
  ['hadjar', /\b(hadjar|isack)\b/i],
  ['lawson', /\b(lawson|liam)\b/i],
  ['lindblad', /\b(lindblad|arvid)\b/i],
  ['tsunoda', /\b(tsunoda|yuki)\b/i],
  ['gasly', /\b(gasly|pierre)\b/i],
  ['colapinto', /\b(colapinto|franco)\b/i],
  ['ocon', /\b(ocon|esteban)\b/i],
  ['bearman', /\b(bearman|ollie|oliver)\b/i],
  ['hirakawa', /\b(hirakawa|ryo)\b/i],
  ['hulkenberg', /\b(hulkenberg|hülkenberg|nico)\b/i],
  ['bortoleto', /\b(bortoleto|gabriel)\b/i],
  ['sainz', /\b(sainz|carlos)\b/i],
  ['albon', /\b(albon|alex|alexander)\b/i],
  ['alonso', /\b(alonso|fernando)\b/i],
  ['stroll', /\b(stroll|lance)\b/i],
  ['perez', /\b(perez|pérez|checo|sergio)\b/i],
  ['bottas', /\b(bottas|valtteri)\b/i],
];

export function describeFeed(source: { id?: string; label: string; special?: string; stripped?: boolean }): FeedMeta {
  const raw = String(source.label || '').trim();
  const low = raw.toLowerCase();
  const withStripped = (sub: string) => (source.stripped ? `${sub} · Stripped` : sub);

  if (/drivers?\s*track|driver\s*tracker|pit\s*lane|tracker/i.test(raw) || source.id === 'weelo-drivers' || source.id === 'weelo-stripped-drivers') {
    return {
      title: /drivers?\s*track$/i.test(raw) ? 'Driver Tracker' : raw,
      subtitle: withStripped('Live GPS map'),
      category: 'data',
      driverKey: null,
      badgeKind: 'tracker',
    };
  }

  if (/data\s*channel|telemetry|timing/i.test(raw) || source.id === 'weelo-data' || source.id === 'weelo-stripped-data' || source.special === 'data') {
    return {
      title: 'Data Channel',
      subtitle: withStripped('Live timing & sectors'),
      category: 'data',
      driverKey: null,
      badgeKind: 'data',
    };
  }

  for (const [key, rx] of DRIVER_MATCHERS) {
    if (rx.test(raw) && DRIVER_PORTRAIT[key]) {
      const cleanName = raw.replace(/\s*\((onboard|weelo)\)\s*/ig, '').trim();
      return {
        title: cleanName,
        subtitle: withStripped('Onboard'),
        category: 'onboard',
        driverKey: key,
        badgeKind: 'driver',
      };
    }
  }

  if (source.special === 'onboard') {
    return {
      title: raw.replace(/\s*\((onboard|weelo)\)\s*/ig, '').trim() || raw,
      subtitle: withStripped('Onboard'),
      category: 'onboard',
      driverKey: null,
      badgeKind: 'tv',
    };
  }

  if (low.includes('sky sports')) {
    return {
      title: 'Sky Sports F1',
      subtitle: withStripped('UK · English'),
      category: 'broadcast',
      driverKey: null,
      badgeKind: 'sky',
    };
  }

  if (low.includes('international feed')) {
    return {
      title: 'International Feed',
      subtitle: withStripped('Multi-audio'),
      category: 'broadcast',
      driverKey: null,
      badgeKind: 'f1',
    };
  }

  if (low.includes('f1 tv') && low.includes('world')) {
    return {
      title: 'F1 TV Live',
      subtitle: withStripped('F1 Live · English'),
      category: 'broadcast',
      driverKey: null,
      badgeKind: 'f1',
    };
  }

  if (low.includes('f1 tv') && low.includes('show')) {
    return {
      title: 'F1 TV Shows',
      subtitle: withStripped('Pre & post-session'),
      category: 'broadcast',
      driverKey: null,
      badgeKind: 'f1',
    };
  }

  return {
    title: raw.replace(/\s*\(weelo\)\s*/ig, '').trim() || raw,
    subtitle: withStripped('Live broadcast'),
    category: 'broadcast',
    driverKey: null,
    badgeKind: low.includes('f1') ? 'f1' : 'tv',
  };
}

const icon = (name: string) => {
  const paths: Record<string, string> = {
    grid: '<path d="M100,36H56A20,20,0,0,0,36,56v44a20,20,0,0,0,20,20h44a20,20,0,0,0,20-20V56A20,20,0,0,0,100,36ZM96,96H60V60H96ZM200,36H156a20,20,0,0,0-20,20v44a20,20,0,0,0,20,20h44a20,20,0,0,0,20-20V56A20,20,0,0,0,200,36Zm-4,60H160V60h36Zm-96,40H56a20,20,0,0,0-20,20v44a20,20,0,0,0,20,20h44a20,20,0,0,0,20-20V156A20,20,0,0,0,100,136Zm-4,60H60V160H96Zm104-60H156a20,20,0,0,0-20,20v44a20,20,0,0,0,20,20h44a20,20,0,0,0,20-20V156A20,20,0,0,0,200,136Zm-4,60H160V160h36Z"/>',
    focus: '<path d="M220,48V96a12,12,0,0,1-24,0V77l-39.51,39.52a12,12,0,0,1-17-17L179,60H160a12,12,0,0,1,0-24h48A12,12,0,0,1,220,48ZM99.51,139.51,60,179V160a12,12,0,0,0-24,0v48a12,12,0,0,0,12,12H96a12,12,0,0,0,0-24H77l39.52-39.51a12,12,0,0,0-17-17Z"/>',
    mosaic: '<path d="M32 40h120v112H32zM168 40h56v48h-56zM168 104h56v48h-56zM32 168h56v48H32zM104 168h48v48h-48zM168 168h56v48h-56z"/>',
    strip: '<path d="M32 36h192v124H32zM32 176h56v44H32zM100 176h56v44h-56zM168 176h56v44h-56z"/>',
    plus: '<path d="M228,128a12,12,0,0,1-12,12H140v76a12,12,0,0,1-24,0V140H40a12,12,0,0,1,0-24h76V40a12,12,0,0,1,24,0v76h76A12,12,0,0,1,228,128Z"/>',
    maximize: '<path d="M220,48V88a12,12,0,0,1-24,0V60H168a12,12,0,0,1,0-24h40A12,12,0,0,1,220,48ZM88,196H60V168a12,12,0,0,0-24,0v40a12,12,0,0,0,12,12H88a12,12,0,0,0,0-24Zm120-40a12,12,0,0,0-12,12v28H168a12,12,0,0,0,0,24h40a12,12,0,0,0,12-12V168A12,12,0,0,0,208,156ZM88,36H48A12,12,0,0,0,36,48V88a12,12,0,0,0,24,0V60H88a12,12,0,0,0,0-24Z"/>',
    minimize: '<path d="M148,96V48a12,12,0,0,1,24,0V84h36a12,12,0,0,1,0,24H160A12,12,0,0,1,148,96ZM96,148H48a12,12,0,0,0,0,24H84v36a12,12,0,0,0,24,0V160A12,12,0,0,0,96,148Zm112,0H160a12,12,0,0,0-12,12v48a12,12,0,0,0,24,0V172h36a12,12,0,0,0,0-24ZM96,36A12,12,0,0,0,84,48V84H48a12,12,0,0,0,0,24H96a12,12,0,0,0,12-12V48A12,12,0,0,0,96,36Z"/>',
    close: '<path d="M208.49,191.51a12,12,0,0,1-17,17L128,145,64.49,208.49a12,12,0,0,1-17-17L111,128,47.51,64.49a12,12,0,0,1,17-17L128,111l63.51-63.52a12,12,0,0,1,17,17L145,128Z"/>',
    volume: '<path d="M168,32V224a8,8,0,0,1-12.91,6.31L85.25,176H40a16,16,0,0,1-16-16V96A16,16,0,0,1,40,80H85.25l69.84-54.31A8,8,0,0,1,168,32Zm32,64a8,8,0,0,0-8,8v48a8,8,0,0,0,16,0V104A8,8,0,0,0,200,96Zm32-16a8,8,0,0,0-8,8v80a8,8,0,0,0,16,0V88A8,8,0,0,0,232,80Z"/>',
    muted: '<path d="M221.92,210.62a8,8,0,1,1-11.84,10.76L168,175.09v48.6a8.29,8.29,0,0,1-3.91,7.18,8,8,0,0,1-9-.56L85.25,176H40a16,16,0,0,1-16-16V96A16,16,0,0,1,40,80H81.55L50.08,45.38A8,8,0,0,1,61.92,34.62ZM200.53,160a8.17,8.17,0,0,0,7.47-8.25V104.27A8.17,8.17,0,0,0,200.53,96a8,8,0,0,0-8.53,8v48A8,8,0,0,0,200.53,160ZM161,119.87a4,4,0,0,0,7-2.7V32.24a8.25,8.25,0,0,0-2.88-6.39,8,8,0,0,0-10-.16L111.83,59.33a4,4,0,0,0-.5,5.85ZM231.47,80A8.17,8.17,0,0,0,224,88.27v79.46a8.17,8.17,0,0,0,7.47,8.25,8,8,0,0,0,8.53-8V88A8,8,0,0,0,231.47,80Z"/>',
    check: '<path d="M232.49,80.49l-128,128a12,12,0,0,1-17,0l-56-56a12,12,0,1,1,17-17L96,183,215.51,63.51a12,12,0,0,1,17,17Z"/>',
    search: '<path d="M232.49,215.51,185,168a92.12,92.12,0,1,0-17,17l47.53,47.54a12,12,0,0,0,17-17ZM44,112a68,68,0,1,1,68,68A68.07,68.07,0,0,1,44,112Z"/>',
    tracker: '<path d="M200,164a36.07,36.07,0,0,0-33.94,24H72a28,28,0,0,1,0-56h96a44,44,0,0,0,0-88H72a12,12,0,0,0,0,24h96a20,20,0,0,1,0,40H72a52,52,0,0,0,0,104h94.06A36,36,0,1,0,200,164Zm0,48a12,12,0,1,1,12-12A12,12,0,0,1,200,212Z"/>',
    data: '<path d="M236,208a12,12,0,0,1-12,12H32a12,12,0,0,1-12-12V48a12,12,0,0,1,24,0v99l43.51-43.52a12,12,0,0,1,17,0L128,127l43-43H160a12,12,0,0,1,0-24h40a12,12,0,0,1,12,12v40a12,12,0,0,1-24,0V101l-51.51,51.52a12,12,0,0,1-17,0L96,129,44,181v15H224A12,12,0,0,1,236,208Z"/>',
    tv: '<path d="M216,64H147.31l34.35-34.34a8,8,0,1,0-11.32-11.32L128,60.69,85.66,18.34A8,8,0,0,0,74.34,29.66L108.69,64H40A24,24,0,0,0,16,88V200a24,24,0,0,0,24,24H216a24,24,0,0,0,24-24V88A24,24,0,0,0,216,64Zm8,136a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V88a8,8,0,0,1,8-8H216a8,8,0,0,1,8,8Z"/>',
  };
  return `<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${paths[name] || ''}</svg>`;
};

function renderAvatar(stream: WeeloStream, large = false): string {
  const sz = large ? ' is-lg' : '';
  if (stream.badgeKind === 'driver' && stream.driverKey) {
    const url = headshot(stream.driverKey, 96);
    const initials = stream.title
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
    return `<span class="mvx-avatar mvx-avatar-driver${sz}" aria-hidden="true"><b class="mvx-avatar-init">${escapeText(initials)}</b><img src="${url}" alt="" decoding="async"></span>`;
  }
  if (stream.badgeKind === 'f1') {
    return `<span class="mvx-avatar mvx-avatar-logo${sz}" aria-hidden="true"><svg viewBox="0 0 40 20" fill="none"><path d="M4 15.5 9.2 5h8.2l-1.9 3.6h-3.8l-.8 1.5h3.5l-1.7 3.2h-3.5l-1.1 2.2H4Zm14.2 0L23.4 5h8.5l-1.8 3.6h-4.9l-3.4 6.9h-3.6ZM31.4 15.5l5.2-10.5H40l-5.2 10.5h-3.4Z" fill="#E10600"/></svg></span>`;
  }
  if (stream.badgeKind === 'sky') {
    return `<span class="mvx-avatar mvx-avatar-logo is-sky${sz}" aria-hidden="true"><b>SKY</b><i>F1</i></span>`;
  }
  if (stream.badgeKind === 'tracker') {
    return `<span class="mvx-avatar mvx-avatar-icon is-tracker${sz}" aria-hidden="true">${icon('tracker')}</span>`;
  }
  if (stream.badgeKind === 'data') {
    return `<span class="mvx-avatar mvx-avatar-icon is-data${sz}" aria-hidden="true">${icon('data')}</span>`;
  }
  return `<span class="mvx-avatar mvx-avatar-icon${sz}" aria-hidden="true">${icon('tv')}</span>`;
}

function escapeText(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function init(ctx: any) {
  const host = document.body;
  const toggled = document.getElementById('mvToggle');
  if (!host || (document.getElementById('multiViewer') && toggled?.dataset.wired)) return ctx.multiViewer;

  const panel = document.createElement('div');
  panel.id = 'multiViewer';
  panel.className = 'mvx';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Multiviewer');
  panel.hidden = true;
  panel.innerHTML = `
    <header class="mvx-top mvx-bar">
      <div class="mvx-brand">
        <span class="mvx-live-dot" aria-hidden="true"></span>
        <span class="mvx-brand-title">Multiviewer</span>
        <span class="mvx-count" data-mvx-count></span>
        <span class="mvx-online" data-mvx-online-wrap hidden><i aria-hidden="true"></i><b data-mvx-online>—</b> watching</span>
      </div>
      <div class="mvx-seg" role="group" aria-label="Layout">
        <button type="button" aria-pressed="true" data-mvx-mode="grid" title="All players the same size (G)" aria-label="Grid layout">${icon('grid')}<span>Grid</span></button>
        <button type="button" aria-pressed="false" data-mvx-mode="focus" title="One big player, the rest small (G)" aria-label="Focus layout">${icon('focus')}<span>Focus</span></button>
        <button type="button" aria-pressed="false" data-mvx-mode="mosaic" title="Large player with side and bottom feeds (G)" aria-label="Mosaic layout">${icon('mosaic')}<span>Mosaic</span></button>
        <button type="button" aria-pressed="false" data-mvx-mode="strip" title="Large player with feeds below (G)" aria-label="Strip layout">${icon('strip')}<span>Strip</span></button>
      </div>
      <div class="mvx-actions">
        <button type="button" class="mvx-btn mvx-edit-button" data-mvx-editor-toggle aria-expanded="false" title="Create a custom layout">Edit</button>
        <button type="button" class="mvx-btn mvx-add" data-mvx-open-lib>${icon('plus')}<span>Add feed</span></button>
        <button type="button" class="mvx-btn mvx-icon-btn" data-mvx-settings-toggle aria-label="Multiview settings" aria-expanded="false" aria-controls="mvx-settings" title="Settings"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.14 12.94a7.5 7.5 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.1 7.1 0 0 0-1.63-.95l-.36-2.54a.49.49 0 0 0-.49-.42h-3.78a.49.49 0 0 0-.49.42L9.26 5.3c-.6.24-1.14.56-1.64.95l-2.38-.96a.49.49 0 0 0-.61.22L2.71 8.84a.49.49 0 0 0 .12.64l2.03 1.58a7.5 7.5 0 0 0 0 1.88l-2.03 1.58a.49.49 0 0 0-.12.64l1.92 3.32a.49.49 0 0 0 .61.22l2.38-.96c.5.39 1.05.71 1.64.95l.36 2.54a.49.49 0 0 0 .49.42h3.78a.49.49 0 0 0 .49-.42l.36-2.54c.59-.24 1.13-.56 1.63-.95l2.39.96a.5.5 0 0 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"/></svg></button>
        <button type="button" class="mvx-btn mvx-icon-btn" data-mvx-full aria-label="Full screen" title="Full screen (F)">${icon('maximize')}</button>
        <button type="button" class="mvx-btn mvx-icon-btn mvx-close" data-mvx-close aria-label="Close multiviewer" title="Close (Esc)">${icon('close')}</button>
      </div>
    </header>
    <section id="mvx-settings" class="mvx-settings" data-mvx-settings hidden aria-label="Multiview settings">
      <div class="mvx-settings-heading">Settings</div>
      <label class="mvx-setting"><span><strong>Auto-hide controls</strong><small>Hide menus after a few seconds</small></span><input type="checkbox" data-mvx-auto-hide aria-label="Auto-hide controls"><span class="mvx-switch" aria-hidden="true"></span></label>
    </section>
    <div class="mvx-editor" data-mvx-editor hidden>
      <div class="mvx-editor-row"><strong>Custom layout</strong><span>Drag a tile to move it; resize from the corner. Tiles stay 16:9.</span><label><input type="checkbox" data-mvx-snap> Snap to grid</label><button type="button" data-mvx-layout-undo disabled>Undo</button><button type="button" data-mvx-layout-restore disabled>Restore custom</button><button type="button" data-mvx-editor-collapse aria-expanded="true">Hide controls</button><button type="button" data-mvx-editor-done>Done</button></div>
      <div class="mvx-editor-row"><input data-mvx-layout-name maxlength="40" aria-label="Layout name" placeholder="Layout name"><button type="button" data-mvx-layout-save>Save</button><select data-mvx-layout-list aria-label="Saved layouts"><option value="">Saved layouts</option></select><button type="button" data-mvx-layout-load>Load</button><button type="button" data-mvx-layout-delete>Delete</button><button type="button" data-mvx-layout-share>Copy share link</button></div>
      <p data-mvx-layout-status role="status" aria-live="polite"></p>
      <input data-mvx-share-fallback aria-label="Shareable layout link" readonly hidden>
    </div>
    <div class="mvx-stage" data-mvx-stage>
      <div class="mvx-tiles" data-mvx-tiles></div>
      <div class="mvx-wake" data-mvx-wake aria-hidden="true"></div>
    </div>
    <aside class="mvx-library mvx-lib" data-mvx-lib hidden aria-label="Add streams">
      <div class="mvx-lib-top">
        <div class="mvx-lib-head">
          <p class="mvx-lib-title">Add streams</p>
          <button type="button" class="mvx-btn mvx-icon-btn" data-mvx-lib-close aria-label="Close stream list" title="Close">${icon('close')}</button>
        </div>
        <label class="mvx-search">
          ${icon('search')}
          <input type="search" placeholder="Drivers, broadcasts, pit wall…" autocomplete="off" spellcheck="false" data-mvx-search>
          <button type="button" class="mvx-search-clear" aria-label="Clear search" data-mvx-clear hidden>${icon('close')}</button>
        </label>
        <div class="mvx-filters" role="tablist" aria-label="Filter streams" data-mvx-filters></div>
      </div>
      <div class="mvx-lib-body">
        <p class="mvx-lib-note" data-mvx-note hidden></p>
        <button type="button" class="mvx-preview-btn" data-mvx-stop-preview hidden>Exit layout preview</button>
        <div data-mvx-list></div>
      </div>
    </aside>
  `;
  host.appendChild(panel);

  const editor = panel.querySelector<HTMLElement>('[data-mvx-editor]')!;
  const settings = panel.querySelector<HTMLElement>('[data-mvx-settings]')!;
  const settingsToggle = panel.querySelector<HTMLButtonElement>('[data-mvx-settings-toggle]')!;
  const autoHideInput = panel.querySelector<HTMLInputElement>('[data-mvx-auto-hide]')!;
  const AUTO_HIDE_KEY = 'freef1_mvx_auto_hide_v1';
  try { autoHideInput.checked = localStorage.getItem(AUTO_HIDE_KEY) !== 'false'; } catch { autoHideInput.checked = true; }
  const editorToggle = panel.querySelector<HTMLButtonElement>('[data-mvx-editor-toggle]')!;
  const snap = panel.querySelector<HTMLInputElement>('[data-mvx-snap]')!;
  const nameInput = panel.querySelector<HTMLInputElement>('[data-mvx-layout-name]')!;
  const layoutList = panel.querySelector<HTMLSelectElement>('[data-mvx-layout-list]')!;
  const layoutStatus = panel.querySelector<HTMLElement>('[data-mvx-layout-status]')!;
  const undoBtn = panel.querySelector<HTMLButtonElement>('[data-mvx-layout-undo]')!;
  const restoreBtn = panel.querySelector<HTMLButtonElement>('[data-mvx-layout-restore]')!;
  const collapseBtn = panel.querySelector<HTMLButtonElement>('[data-mvx-editor-collapse]')!;
  const shareFallback = panel.querySelector<HTMLInputElement>('[data-mvx-share-fallback]')!;
  const stageEl = panel.querySelector<HTMLElement>('[data-mvx-stage]')!;
  const tilesEl = panel.querySelector<HTMLElement>('[data-mvx-tiles]')!;
  const libEl = panel.querySelector<HTMLElement>('[data-mvx-lib]')!;
  const countEl = panel.querySelector<HTMLElement>('[data-mvx-count]')!;
  const onlineWrapEl = panel.querySelector<HTMLElement>('[data-mvx-online-wrap]')!;
  const onlineEl = panel.querySelector<HTMLElement>('[data-mvx-online]')!;
  const noteEl = panel.querySelector<HTMLElement>('[data-mvx-note]')!;
  const listEl = panel.querySelector<HTMLElement>('[data-mvx-list]')!;
  const stopPreviewBtn = panel.querySelector<HTMLButtonElement>('[data-mvx-stop-preview]')!;
  const searchInput = panel.querySelector<HTMLInputElement>('[data-mvx-search]')!;
  const clearBtn = panel.querySelector<HTMLButtonElement>('[data-mvx-clear]')!;
  const filtersEl = panel.querySelector<HTMLElement>('[data-mvx-filters]')!;
  const addBtn = panel.querySelector<HTMLButtonElement>('[data-mvx-open-lib]')!;
  const fullBtn = panel.querySelector<HTMLButtonElement>('[data-mvx-full]')!;

  const tiles = new Map<string, HTMLElement>();
  const frames = new Map<string, HTMLIFrameElement>();
  /* Weak device: tiles are still added up to MAX_TILES, but only LIVE_CAP of them play at once. */
  const lite = liteMultiview();
  const LIVE_CAP = liveTileCap(lite);
  const liveIds: string[] = [];
  panel.classList.toggle('is-lite', lite);
  const loadTimers = new Map<HTMLElement, number>();
  let ids: string[] = [];
  let audio: string | null = null;
  let mode: MultiviewMode = 'grid';
  let query = '';
  let filter: 'all' | FeedCategory = 'all';
  let open = false;
  let previewMode = false;
  let editing = false;
  let idleTimer: number | undefined;
  let undoStack: LayoutBox[][] = [];
  let customBoxes: LayoutBox[] = [];
  let lastCustomBoxes: LayoutBox[] = [];
  let sharedBoxes = decodeLayout(new URLSearchParams(location.search).get('mv-layout') || '');
  const LAYOUTS_KEY = 'freef1_mvx_layouts_v1';
  const previewFeeds: WeeloStream[] = Array.from({length: 9}, (_, i) => ({
    id: `preview-${i+1}`, streamId: '', label: `Preview feed ${i+1}`, title: `Preview feed ${i+1}`,
    subtitle: 'Layout preview · no live video', category: i === 0 ? 'broadcast' : 'onboard', driverKey: null, badgeKind: 'tv', live: true,
  }));

  function clearTileLoading(tile: HTMLElement | undefined) {
    if (!tile) return;
    const prev = loadTimers.get(tile);
    if (prev !== undefined) {
      window.clearTimeout(prev);
      loadTimers.delete(tile);
    }
    tile.classList.remove('is-loading');
  }

  function markTileLoading(tile: HTMLElement | undefined, timeoutMs = 4500) {
    if (!tile) return;
    const prev = loadTimers.get(tile);
    if (prev !== undefined) window.clearTimeout(prev);
    tile.classList.add('is-loading');
    const timer = window.setTimeout(() => clearTileLoading(tile), timeoutMs);
    loadTimers.set(tile, timer);
  }

  const streams = (): WeeloStream[] => previewMode ? previewFeeds : (ctx.sources || [])
    .filter((s: any) => (s.weelo || s.weellzUrls?.length) && !s.hidden && !(ctx.relaysDisabled && (s.stripped || /\/api\/stream\/(?:weellz-embed|embdlol-embed|strmfree-embed|ppv-embed)/i.test(String(s.links?.[0]?.url || '')))))
    .map((s: any): WeeloStream => {
      const custom = s.links?.[0]?.provider === 'custom' ? String(s.links[0].url || '') : '';
      const synced = Array.isArray(s.weellzUrls) && s.weellzUrls.length ? String(s.weellzUrls[0] || '') : '';
      let streamId = String(s.weelo || '');
      if (!streamId && synced) {
        try { streamId = new URL(synced, 'https://weellz.live').searchParams.get('stream') || ''; } catch { /* ignore */ }
      }
      if (!streamId) streamId = String(s.id);
      const id = String(s.id || streamId);
      const stripped = Boolean(s.stripped) && !custom;
      const meta = describeFeed(s);
      return {
        ...meta,
        id,
        streamId,
        label: String(s.label || meta.title),
        live: custom ? true : !ctx.isSpecialDown(s),
        stripped,
        pasted: custom || (stripped ? strippedPlayerUrl(streamId) : synced),
      };
    });

  const byId = (id: string) => streams().find((s) => s.id === id);

  function safeCustomBoxes(boxes: LayoutBox[]): LayoutBox[] {
    if (!layoutOverlaps(boxes)) return boxes.map(box => ({...box}));
    // Older versions allowed overlaps. Recover them into a safe grid instead
    // of leaving tiles inaccessible underneath one another.
    const w = stageEl.clientWidth > 20 ? stageEl.clientWidth - 4 : 1000;
    const h = stageEl.clientHeight > 20 ? stageEl.clientHeight - 4 : 600;
    const positions = layout(boxes.length, w, h);
    layoutStatus.textContent = 'Overlapping tiles were arranged into a grid. You can adjust them.';
    return positions.map(b => ({x:b.x/w, y:b.y/h, w:b.w/w, h:b.h/h}));
  }

  function saveState() {
    if (previewMode) return; // Never persist placeholder IDs or replace real feed selections.
    try {
      ctx.store?.set?.(STATE_KEY, JSON.stringify({ ids, audio, mode, customBoxes: mode === 'custom' ? customBoxes : undefined, lastCustomBoxes }));
    } catch { /* ignore storage quota errors */ }
  }

  function readSavedState(): { ids?: string[]; audio?: string | null; mode?: MultiviewMode; customBoxes?: LayoutBox[]; lastCustomBoxes?: LayoutBox[] } {
    try {
      const raw = ctx.store?.get?.(STATE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  let layoutKey = '';
  function relayout() {
    const w = stageEl.clientWidth;
    const h = stageEl.clientHeight;
    stageEl.classList.toggle('is-empty', ids.length === 0);
    stageEl.classList.toggle('no-streams', streams().length === 0);
    if (!w || !h || !ids.length) { layoutKey = ''; return; }
    /* Nothing that affects the boxes has changed since the last pass: skip every style write.
       Waking the controls and the 60s sync both land here, and on a weak device each skipped
       write is a layout/paint of up to nine players that never happens. */
    const key = `${w}x${h}|${mode}|${audio}|${ids.join(',')}|${mode === 'custom' ? JSON.stringify(customBoxes) : ''}`;
    if (key === layoutKey) return;
    layoutKey = key;
    /* Reserve 2px around the stage perimeter so the 2px #e10600 outer ring on the audio tile never clips. */
    const pad = 2;
    const layouts = {grid:layout, focus:focusLayout, mosaic:mosaicLayout, strip:stripLayout};
    const fallback = layout(ids.length, Math.max(0, w - pad * 2), Math.max(0, h - pad * 2));
    const boxes = mode === 'custom' ? ids.map((_, i) => {
      const box = customBoxes[i];
      if (!box) return fallback[i];
      const b = fitLayout16x9(box, w - 4, h - 4);
      return {x:b.x*(w-4), y:b.y*(h-4), w:b.w*(w-4), h:b.h*(h-4)};
    }) : layouts[mode](ids.length, Math.max(0, w - pad * 2), Math.max(0, h - pad * 2));
    ids.forEach((id, i) => {
      const tile = tiles.get(id);
      const b = boxes[i];
      if (!tile || !b) return;
      const x = Math.round(b.x + pad);
      const y = Math.round(b.y + pad);
      // Floor custom dimensions so touching normalized edges cannot overlap
      // by a pixel when positions and sizes round independently.
      const tw = mode === 'custom' ? Math.floor(b.w) : Math.round(b.w);
      const th = mode === 'custom' ? Math.floor(b.h) : Math.round(b.h);
      tile.style.transform = `translate(${x}px, ${y}px)`;
      tile.style.width = `${tw}px`;
      tile.style.height = `${th}px`;
      tile.dataset.x = String(x);
      tile.dataset.y = String(y);
      tile.classList.toggle('is-big', mode !== 'grid' && i === 0);
      tile.classList.toggle('is-small', (mode !== 'grid' && i > 0) || tw < 340);
      tile.classList.toggle('is-main', id === audio);
      tile.classList.toggle('has-audio', id === audio);
    });
  }

  function paintChrome() {
    const n = ids.length;
    countEl.textContent = previewMode ? `Preview · ${n} tiles` : n ? `${n} ${n === 1 ? 'feed' : 'feeds'}` : '';
    panel.classList.toggle('is-preview', previewMode);
    panel.querySelectorAll<HTMLElement>('[data-mvx-mode]').forEach((btn) => {
      const active = btn.dataset.mvxMode === mode;
      btn.classList.toggle('is-on', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    for (const [id, tile] of tiles) {
      const on = id === audio;
      tile.classList.toggle('is-main', on);
      tile.classList.toggle('has-audio', on);
    }
  }

  function paintAudio(remount = false) {
    for (const [id, f] of frames) {
      const on = id === audio;
      postRacingLapAudio(f, !on);
      try {
        f.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: on ? 'unMute' : 'mute', args: [] }), '*');
        f.contentWindow?.postMessage(JSON.stringify({ method: on ? 'unMute' : 'mute', value: true }), '*');
        f.contentWindow?.postMessage(JSON.stringify({ type: 'freef1-audio', muted: !on }), '*');
      } catch { /* cross-origin frame ignores or handles message */ }
      const want = on ? 'on' : 'off';
      if (remount && f.dataset.state !== want) {
        const known = byId(id);
        if (!known?.stripped && !racingLapOrigin(f.src)) {
          const next = tileUrl(known?.streamId || id, !on, known?.pasted);
          if (next !== f.src) {
            markTileLoading(tiles.get(id));
            f.src = next;
          }
        }
      }
      f.dataset.state = want;
      const btn = tiles.get(id)?.querySelector<HTMLElement>('[data-mvx-audio]');
      if (btn) {
        btn.innerHTML = icon(on ? 'volume' : 'muted');
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', String(on));
        btn.title = on ? 'Sound on' : 'Listen to this feed';
      }
    }
    paintChrome();
  }

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== 'https://weellz.live' || !event.data ||
        event.data.type !== 'rl:sound' || event.data.ready !== true || event.data.muted !== false) return;
    for (const [id, frame] of frames) {
      if (frame.contentWindow === event.source && id !== audio) {
        postRacingLapAudio(frame, true);
        break;
      }
    }
  });

  function setAudio(id: string) {
    if (previewMode || audio === id || !ids.includes(id)) return;
    audio = id;
    if (lite) activate(id);
    paintAudio(true);
    saveState();
  }

  function setMode(nextMode: MultiviewMode) {
    if (editing && ids.length) rememberUndo();
    if (mode === 'custom' && nextMode !== 'custom') lastCustomBoxes = captureBoxes();
    mode = nextMode;
    if (mode !== 'grid' && mode !== 'custom' && audio && ids.includes(audio) && ids[0] !== audio) {
      ids = [audio, ...ids.filter((x) => x !== audio)];
    }
    paintChrome();
    relayout();
    if (editing && mode !== 'custom') { customBoxes = captureBoxes(); mode = 'custom'; paintChrome(); relayout(); }
    restoreBtn.disabled = !validateLayout(lastCustomBoxes);
    saveState();
  }

  function makeBig(id: string) {
    if (!ids.includes(id)) return;
    /* Promote the tile into the Focus hero slot via pure GPU layout without reloading any iframe
       stream or interrupting active commentary audio (audio stays on the speaker toggle). */
    ids = [id, ...ids.filter((x) => x !== id)];
    if (mode === 'grid') mode = 'focus';
    if (lite) activate(id);
    paintChrome();
    relayout();
    saveState();
  }

  /* Mount one tile's player. The tile is created first; a lite device only mounts the tiles that
     are within its live cap. */
  function mountFrame(id: string) {
    const tile = tiles.get(id);
    const stream = byId(id);
    if (!tile || !stream || frames.has(id) || previewMode) return;
    markTileLoading(tile, 5500);
    if (!stream.live) tile.classList.add('is-off');
    const f = document.createElement('iframe');
    const nextUrl = tileUrl(stream.streamId, id !== audio, stream.pasted);
    f.src = nextUrl;
    f.dataset.state = id === audio ? 'on' : 'off';
    f.allow = ALLOW;
    f.setAttribute('allow', ALLOW);
    f.allowFullscreen = true;
    if (stream.stripped || nextUrl.includes('/api/stream/weellz-embed')) {
      f.setAttribute('sandbox', STRIPPED_SANDBOX);
      f.referrerPolicy = 'origin';
    } else {
      f.referrerPolicy = 'strict-origin-when-cross-origin';
    }
    f.title = stream.title;
    f.dataset.stream = stream.streamId;

    f.addEventListener('load', () => {
      clearTileLoading(tile);
      // Players can install their message handler after the iframe load event.
      let attempts = 0;
      const sync = () => {
        if (!f.isConnected || frames.get(id) !== f) return;
        postRacingLapAudio(f, id !== audio, true);
        if (++attempts < (lite ? 2 : 6)) window.setTimeout(sync, 500);
      };
      sync();
      if (!racingLapOrigin(f.src)) paintAudio(false);
    });

    tile.prepend(f);
    frames.set(id, f);
    tile.classList.remove('is-paused');
  }

  /* Tap to play: the tile joins the live set, and the oldest tile that is neither the one just
     tapped nor the audible one goes back to its poster. The number of players never exceeds the cap. */
  function activate(id: string) {
    if (previewMode || frames.has(id) || !tiles.has(id)) return;
    mountFrame(id);
    const at = liveIds.indexOf(id);
    if (at >= 0) liveIds.splice(at, 1);
    liveIds.push(id);
    while (liveIds.length > LIVE_CAP) {
      const victim = liveIds.find((x) => x !== id && x !== audio);
      if (!victim) break;
      deactivate(victim);
    }
  }

  function deactivate(id: string) {
    const f = frames.get(id);
    if (f) { f.src = 'about:blank'; f.remove(); frames.delete(id); }
    const at = liveIds.indexOf(id);
    if (at >= 0) liveIds.splice(at, 1);
    const tile = tiles.get(id);
    if (tile) { clearTileLoading(tile); tile.classList.add('is-paused'); }
  }

  function createTile(id: string): HTMLElement {
    const stream = byId(id);
    const tile = document.createElement('div');
    tile.className = 'mvx-tile';
    tile.dataset.feed = id;
    const moveHandle = document.createElement('button');
    moveHandle.type = 'button';
    moveHandle.className = 'mvx-edit-move';
    moveHandle.dataset.mvxEditMove = '';
    moveHandle.setAttribute('aria-label', 'Move ' + (stream?.title || 'feed') + ' with arrow keys');
    moveHandle.title = 'Drag to move';
    moveHandle.textContent = stream?.title || 'Feed';
    const resizeHandle = document.createElement('button');
    resizeHandle.type = 'button';
    resizeHandle.className = 'mvx-resize-handle';
    resizeHandle.dataset.mvxResize = '';
    resizeHandle.setAttribute('aria-label', 'Resize ' + (stream?.title || 'feed') + ' with arrow keys');
    resizeHandle.title = 'Drag to resize';
    if (!stream) return tile;
    if (previewMode) {
      // Placeholder-only: no iframe, network request, or fake live broadcast.
      tile.classList.add('mvx-preview-tile');
      tile.innerHTML = `<div class="mvx-preview-content"><span>LAYOUT PREVIEW</span><strong>${escapeText(stream.title)}</strong><small>No live video</small></div>
        <div class="mvx-tile-bar"><span class="mvx-handle mvx-tile-name" data-mvx-drag tabindex="0" role="button" aria-label="Move feed with arrow keys" title="Drag to move"><span class="mvx-preview-number">${escapeText(id.replace('preview-', ''))}</span><span class="mvx-name"><span class="mvx-name-t">${escapeText(stream.title)}</span><span class="mvx-name-s">Preview only</span></span></span>
        <span class="mvx-tools"><button type="button" class="mvx-tool" data-mvx-big aria-label="Make ${escapeText(stream.title)} the big player" title="Make big">${icon('maximize')}</button><button type="button" class="mvx-tool" data-mvx-remove aria-label="Remove ${escapeText(stream.title)}" title="Remove">${icon('close')}</button></span></div>`;
      tile.append(moveHandle, resizeHandle);
      tiles.set(id, tile);
      return tile;
    }
    const loadRing = document.createElement('span');
    loadRing.className = 'mvx-tile-load';
    loadRing.setAttribute('aria-hidden', 'true');
    loadRing.innerHTML = '<span class="mvx-spin"></span>';

    const bar = document.createElement('div');
    bar.className = 'mvx-tile-bar';

    const subParts = [stream.subtitle];
    if (!stream.live) subParts.push('<b class="mvx-off-msg">off air</b>');
    else subParts.push('<b class="mvx-off-msg" hidden></b>');

    bar.innerHTML = `
      <span class="mvx-handle mvx-tile-name" data-mvx-drag tabindex="0" role="button" aria-label="Move feed with arrow keys" data-raw-label="${escapeText(stream.label)}" title="Drag to move">
        ${renderAvatar(stream)}
        <span class="mvx-name">
          <span class="mvx-name-t">${escapeText(stream.title)}</span>
          <span class="mvx-name-s">${escapeText(stream.subtitle)}${!stream.live ? ' · ' : ''}<b class="mvx-off-msg"${stream.live ? ' hidden' : ''}>${stream.live ? '' : 'off air'}</b></span>
        </span>
      </span>
      <span class="mvx-tools">
        <button type="button" class="mvx-tool" data-mvx-audio aria-label="Listen to ${escapeText(stream.title)}" aria-pressed="false" title="Listen to this feed">${icon('muted')}</button>
        <button type="button" class="mvx-tool" data-mvx-big aria-label="Make ${escapeText(stream.title)} the big player" title="Make big">${icon('maximize')}</button>
        <button type="button" class="mvx-tool" data-mvx-remove aria-label="Remove ${escapeText(stream.title)}" title="Remove">${icon('close')}</button>
      </span>
    `;

    /* Lite devices: a tile that is not playing shows this poster instead of a player. */
    const poster = document.createElement('button');
    poster.type = 'button';
    poster.className = 'mvx-paused';
    poster.dataset.mvxPlay = '';
    poster.setAttribute('aria-label', `Play ${stream.title}`);
    poster.innerHTML = `<span class="mvx-paused-ico"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></span><span class="mvx-paused-name">${escapeText(stream.title)}</span><small>Tap to play</small>`;

    tile.append(loadRing, bar, poster, moveHandle, resizeHandle);
    tiles.set(id, tile);
    if (lite) tile.classList.add('is-paused');
    else mountFrame(id);
    return tile;
  }

  function draw() {
    layoutKey = '';
    for (const [id, tile] of tiles) {
      if (!ids.includes(id)) {
        deactivate(id);
        tile.remove();
        tiles.delete(id);
      }
    }
    for (const id of ids) {
      if (!tiles.has(id)) {
        tilesEl.appendChild(createTile(id));
      }
    }
    if (lite && !previewMode) {
      // Fill the live slots: the audible tile first, then the leading tiles.
      for (const id of [audio, ...ids]) {
        if (liveIds.length >= LIVE_CAP) break;
        if (id && tiles.has(id)) activate(id);
      }
    }
    /* Never re-append existing tiles: moving an iframe's parent reloads the stream in browsers,
       and our GPU translate(x, y) layout places each tile by slot index regardless of DOM order. */
    paintChrome();
    paintAudio(false);
    relayout();
    if (!libEl.hidden) drawLibrary();
  }

  function add(id: string) {
    if (ids.includes(id) || ids.length >= MAX_TILES || !byId(id)) return;
    if (mode === 'custom' && !sharedBoxes) {
      const existing = captureBoxes();
      const suggested = customBoxes[ids.length];
      const slot = suggested && !existing.some(box => boxesOverlap(box, suggested)) ? suggested
        : findFreeLayoutSlot(existing, stageEl.clientWidth - 4, stageEl.clientHeight - 4);
      if (!slot) {
        noteEl.hidden = false;
        noteEl.textContent = 'No free space for another feed. Resize or move tiles first.';
        return;
      }
      customBoxes = [...existing, slot, ...customBoxes.slice(ids.length + 1)];
    }
    if (!previewMode && !didPark) { park(true); didPark = true; }
    ids.push(id);
    if (sharedBoxes) { customBoxes = safeCustomBoxes(sharedBoxes); mode = 'custom'; sharedBoxes = null; }
    if (!audio && !previewMode) audio = id;
    draw();
    saveState();
  }

  function remove(id: string) {
    const at = ids.indexOf(id);
    if (at < 0) return;
    ids.splice(at, 1);
    if (mode === 'custom') customBoxes.splice(at, 1);
    const hadAudio = audio === id;
    if (hadAudio) audio = ids[0] || null;
    draw();
    if (hadAudio && audio) paintAudio(true);
    saveState();
    if (!ids.length) { if (editing) setEditing(false); library(true); }
  }

  function library(on?: boolean) {
    const next = on ?? libEl.hidden;
    libEl.hidden = !next;
    panel.classList.toggle('lib-open', next);
    addBtn.classList.toggle('is-open', next);
    addBtn.setAttribute('aria-expanded', String(next));
    showControls();
    if (next) {
      drawLibrary();
      if (window.matchMedia?.('(pointer: fine)').matches && !query) {
        window.setTimeout(() => searchInput.focus({ preventScroll: true }), 40);
      }
    }
    requestAnimationFrame(() => relayout());
  }

  function drawFilters(list: WeeloStream[]) {
    const present = new Set(list.map((s) => s.category));
    const tabs: { id: 'all' | FeedCategory; label: string }[] = [{ id: 'all', label: 'All' }];
    if (present.has('broadcast')) tabs.push({ id: 'broadcast', label: 'Broadcast' });
    if (present.has('onboard')) tabs.push({ id: 'onboard', label: 'Onboards' });
    if (present.has('data')) tabs.push({ id: 'data', label: 'Data & timing' });
    if (!tabs.some((t) => t.id === filter)) filter = 'all';

    filtersEl.innerHTML = tabs
      .map((t) => `<button type="button" role="tab" aria-selected="${String(filter === t.id)}" data-mvx-filter="${t.id}">${escapeText(t.label)}</button>`)
      .join('');
  }

  function drawLibrary() {
    const all = streams();
    drawFilters(all);
    stopPreviewBtn.hidden = !previewMode;

    const full = ids.length >= MAX_TILES;
    if (full) {
      noteEl.hidden = false;
      noteEl.textContent = `Up to ${MAX_TILES} streams at once. Remove one to add another.`;
    } else {
      noteEl.hidden = !previewMode;
      noteEl.textContent = previewMode ? 'Preview only · these tiles do not play live video or use streams.' : '';
    }

    const q = query.trim().toLowerCase();
    const filtered = all.filter((s) => {
      if (filter !== 'all' && s.category !== filter) return false;
      if (!q) return true;
      const hay = `${s.title} ${s.subtitle} ${s.label} ${s.category}`.toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      const text = !all.length ? emptyMultiviewMessage(ctx.sourceConfigKnown, ctx.autoStreamsActive, ctx.autoWindowState, ctx.autoWindowStart) : q ? `Nothing found for “${query.trim()}”.` : 'No streams available in this category.';
      listEl.innerHTML = `<p class="mvx-lib-empty">${escapeText(text)}</p>${!all.length ? '<button type="button" class="mvx-preview-btn" data-mvx-start-preview>Preview layouts</button><p class="mvx-preview-explainer">Use sample tiles to try the layouts. No live video.</p>' : ''}`;
      return;
    }

    const evName = ctx.currentEvent?.name
      ? `${ctx.currentEvent.name}${ctx.currentSession?.name ? ` · ${ctx.currentSession.name}` : ''}`
      : 'Formula 1 Championship';
    const anyLive = all.some((s) => s.live);

    const allGroups: { id: FeedCategory; label: string; items: WeeloStream[] }[] = [
      { id: 'broadcast', label: 'Broadcast', items: filtered.filter((s) => s.category === 'broadcast') },
      { id: 'onboard', label: 'Onboard cameras', items: filtered.filter((s) => s.category === 'onboard') },
      { id: 'data', label: 'Data & timing', items: filtered.filter((s) => s.category === 'data') },
    ];
    const groups = allGroups.filter((g) => g.items.length > 0);

    const renderFeedButton = (s: WeeloStream, faceCard: boolean) => {
      const inGrid = ids.includes(s.id);
      const disabled = !inGrid && full ? ' disabled' : '';
      const stateCls = `${inGrid ? ' is-on is-in' : ''}${!s.live ? ' is-off' : ''}${s.stripped ? ' is-stripped' : ''}`;
      const statusText = inGrid ? 'in grid' : s.live ? 'add' : 'off air';
      const strippedBadge = s.stripped ? '<span class="mvx-feed-strip">Stripped</span>' : '';
      if (faceCard) {
        const surname = s.title.split(/\s+/).slice(-1)[0] || s.title;
        return `<li>
          <button type="button" class="mvx-feed mvx-feed-face mvx-lib-row${stateCls}" data-mvx-toggle="${escapeText(s.id)}" aria-pressed="${String(inGrid)}" title="${escapeText(s.title)}${s.stripped ? ' · Stripped' : ''}${!s.live ? ' · Off air' : ''}"${disabled}>
            ${renderAvatar(s, true)}
            <span class="mvx-feed-t">${escapeText(surname)}</span>
            ${strippedBadge}
            ${!s.live ? '<span class="mvx-feed-off">off air</span>' : ''}
            <span class="mvx-sr">${escapeText(s.label)}${s.stripped ? ' · Stripped' : ''} · ${statusText}</span>
            <span class="mvx-feed-ic" aria-hidden="true">${icon(inGrid ? 'check' : 'plus')}</span>
          </button>
        </li>`;
      }
      const sub = !s.live ? `${escapeText(s.subtitle)} · <span class="mvx-feed-off">off air</span>` : escapeText(s.subtitle);
      return `<li>
        <button type="button" class="mvx-feed mvx-lib-row${stateCls}" data-mvx-toggle="${escapeText(s.id)}" aria-pressed="${String(inGrid)}"${disabled}>
          ${renderAvatar(s, false)}
          <span class="mvx-feed-copy">
            <span class="mvx-feed-t">${escapeText(s.title)} ${strippedBadge}</span>
            <span class="mvx-feed-s">${sub}</span>
          </span>
          <span class="mvx-sr">${escapeText(s.label)}${s.stripped ? ' · Stripped' : ''} · ${statusText}</span>
          <span class="mvx-feed-ic" aria-hidden="true">${icon(inGrid ? 'check' : 'plus')}</span>
        </button>
      </li>`;
    };

    listEl.innerHTML = `
      <section class="mvx-lib-ev">
        <p class="mvx-lib-evh">
          <span class="mvx-series-chip">F1</span>
          <span class="mvx-lib-evname">${escapeText(evName)}</span>
          ${anyLive ? '<span class="mvx-live-dot" aria-hidden="true"></span>' : ''}
        </p>
        ${groups
          .map(
            (g) => `
          <p class="mvx-lib-gh">${escapeText(g.label)}</p>
          <ul class="${g.id === 'onboard' ? 'mvx-lib-faces' : 'mvx-lib-list'}">
            ${g.items.map((item) => renderFeedButton(item, g.id === 'onboard')).join('')}
          </ul>
        `,
          )
          .join('')}
      </section>
    `;
  }

  function markButton(on: boolean) {
    const b = document.getElementById('mvToggle');
    b?.classList.toggle('primary', on);
    b?.setAttribute('aria-pressed', String(on));
  }

  let parkedSrc = '';
  let savedSource = -1;
  let didPark = false;

  function park(on: boolean) {
    const p = document.getElementById('player');
    p?.classList.toggle('is-parked', on);
    const frame = p?.querySelector<HTMLIFrameElement>('.wplayer-stage > iframe');
    if (on) {
      parkedSrc = frame?.src || '';
      if (frame) frame.src = 'about:blank';
    } else if (parkedSrc && frame) {
      frame.src = parkedSrc;
      parkedSrc = '';
    }
  }


  function mirrorCounter() {
    const src = document.getElementById('viewerCount');
    const txt = src?.textContent?.trim() || '';
    if (txt && txt !== '—') {
      onlineWrapEl.hidden = false;
      if (onlineEl.textContent !== txt) onlineEl.textContent = txt;
    } else {
      onlineWrapEl.hidden = true;
    }
  }

  // Iframes are cross-origin: pointer activity inside one cannot bubble to us.
  // While idle a transparent first-interaction layer wakes the controls, then
  // immediately yields pointer input back to the actual players.
  function showControls() {
    if (idleTimer !== undefined) window.clearTimeout(idleTimer);
    idleTimer = undefined;
    const wasIdle = panel.classList.contains('is-idle');
    panel.classList.remove('is-idle');
    if (wasIdle && open) requestAnimationFrame(relayout);
    if (!open || !autoHideInput.checked) return;
    idleTimer = window.setTimeout(() => {
      idleTimer = undefined;
      if (!open || !autoHideInput.checked || !ids.length || editing || !libEl.hidden || !settings.hidden || panel.classList.contains('is-dragging')) return;
      // Never remove controls while keyboard users are operating them.
      const focused = document.activeElement as HTMLElement | null;
      if (focused && panel.contains(focused) && focused.matches(':focus-visible')) return;
      panel.classList.add('is-idle');
      requestAnimationFrame(relayout);
    }, 3500);
  }
  for (const event of ['pointermove', 'pointerdown', 'touchstart', 'focusin'] as const) {
    panel.addEventListener(event, showControls, {passive:true});
  }
  document.addEventListener('keydown', () => { if (open) showControls(); });

  function syncFullscreenButton() {
    const isFs = Boolean(document.fullscreenElement);
    fullBtn.innerHTML = icon(isFs ? 'minimize' : 'maximize');
    fullBtn.title = isFs ? 'Exit full screen (F)' : 'Full screen (F)';
    if (open) requestAnimationFrame(() => relayout());
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void panel.requestFullscreen?.().catch(() => {});
    }
  }

  function show(on: boolean) {
    open = on;
    panel.hidden = !on;
    document.documentElement.classList.toggle('has-mvx', on);
    if (on) {
      showControls();
      savedSource = ctx.currentSource;
      const list = streams();
      const saved = readSavedState();
      if (!ids.length) {
        const restored = Array.isArray(saved.ids) ? saved.ids.filter((id) => list.some((s) => s.id === id)) : [];
        if (sharedBoxes) {
          // Shared layouts contain positions, not feed identities. Fill the
          // available slots using the user's selection first, then other feeds.
          const pool = [...restored, ...list.map(s => s.id).filter(id => !restored.includes(id))];
          ids = pool.slice(0, sharedBoxes.length);
        } else {
          ids = (restored.length ? restored : list.slice(0, 3).map((s) => s.id)).slice(0, MAX_TILES);
        }
        const savedBoxes = validateLayout(saved.customBoxes);
        lastCustomBoxes = validateLayout(saved.lastCustomBoxes) || [];
        mode = saved.mode === 'custom' && savedBoxes ? 'custom' : MULTIVIEW_MODES.includes(saved.mode as MultiviewMode) ? saved.mode as MultiviewMode : 'grid';
        if (mode === 'custom' && savedBoxes) customBoxes = safeCustomBoxes(savedBoxes);
        if (sharedBoxes && ids.length) { customBoxes = safeCustomBoxes(sharedBoxes); mode = 'custom'; sharedBoxes = null; }
        audio = saved.audio && ids.includes(saved.audio) ? saved.audio : ids[0] || null;
      } else {
        ids = ids.filter((id) => byId(id));
        if (!audio || !ids.includes(audio)) audio = ids[0] || null;
      }
      panel.hidden = false;
      if (ids.length) { park(true); didPark = true; }
      mirrorCounter();
      markButton(true);
      btnUrl?.(true);
      requestAnimationFrame(() => {
        draw();
        if (!ids.length) library(true);
      });
    } else {
      if (idleTimer !== undefined) window.clearTimeout(idleTimer);
      idleTimer = undefined; panel.classList.remove('is-idle');
      settings.hidden = true; settingsToggle.setAttribute('aria-expanded', 'false');
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
      for (const [, tile] of tiles) clearTileLoading(tile);
      for (const [, f] of frames) f.src = 'about:blank';
      frames.clear();
      liveIds.length = 0;
      tiles.clear();
      ids = [];
      audio = null;
      tilesEl.replaceChildren();
      previewMode = false;
      editDrag = null; panel.classList.remove('is-dragging');
      editing = false; editor.hidden = true; panel.classList.remove('is-editing'); editorToggle.setAttribute('aria-expanded', 'false');
      panel.classList.remove('is-preview');
      library(false);
      markButton(false);
      if (didPark) {
        park(false);
        didPark = false;
        ctx.reloadTop?.(savedSource);
      }
      btnUrl?.(false);
    }
  }

  /* Pointer drag-to-swap on tile handles: swaps logical slot positions without touching DOM order. */
  function wireDrag() {
    let drag: { id: string; startX: number; startY: number; moved: boolean; over: string | null } | null = null;

    stageEl.addEventListener('pointerdown', (e) => {
      if (editing) return;
      const handle = (e.target as HTMLElement | null)?.closest('[data-mvx-drag]');
      if (!handle || ids.length < 2 || e.button !== 0) return;
      const tile = handle.closest<HTMLElement>('.mvx-tile');
      const id = tile?.dataset.feed;
      if (!id) return;
      drag = { id, startX: e.clientX, startY: e.clientY, moved: false, over: null };
      try { stageEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });

    stageEl.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      const lifted = tiles.get(drag.id);
      if (!lifted) return;
      if (!drag.moved) {
        drag.moved = true;
        panel.classList.add('is-dragging');
        lifted.classList.add('is-lifted');
      }
      const baseX = Number(lifted.dataset.x || 0);
      const baseY = Number(lifted.dataset.y || 0);
      lifted.style.transform = `translate(${Math.round(baseX + dx)}px, ${Math.round(baseY + dy)}px)`;

      const hit = ids.find((otherId) => {
        if (otherId === drag!.id) return false;
        const rect = tiles.get(otherId)?.getBoundingClientRect();
        return Boolean(rect && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom);
      }) || null;

      if (hit !== drag.over) {
        if (drag.over) tiles.get(drag.over)?.classList.remove('is-target');
        if (hit) tiles.get(hit)?.classList.add('is-target');
        drag.over = hit;
      }
    });

    const finishDrag = () => {
      if (!drag) return;
      const lifted = tiles.get(drag.id);
      lifted?.classList.remove('is-lifted');
      panel.classList.remove('is-dragging');
      if (drag.over) {
        tiles.get(drag.over)?.classList.remove('is-target');
        const fromIdx = ids.indexOf(drag.id);
        const toIdx = ids.indexOf(drag.over);
        if (fromIdx >= 0 && toIdx >= 0) {
          [ids[fromIdx], ids[toIdx]] = [ids[toIdx], ids[fromIdx]];
          saveState();
        }
      }
      drag = null;
      relayout();
    };

    stageEl.addEventListener('pointerup', finishDrag);
    stageEl.addEventListener('pointercancel', finishDrag);
  }

  // Positions are normalized to the stage so they scale across screen sizes.
  function captureBoxes(): LayoutBox[] {
    const w = Math.max(1, stageEl.clientWidth - 4), h = Math.max(1, stageEl.clientHeight - 4);
    return ids.map((id, i) => {
      if (mode === 'custom' && customBoxes[i]) return fitLayout16x9(customBoxes[i], w, h);
      const tile = tiles.get(id)!;
      const x = Math.max(0, Math.min(.975, (Number(tile?.dataset.x || 2) - 2) / w));
      const y = Math.max(0, Math.min(.975, (Number(tile?.dataset.y || 2) - 2) / h));
      return {x, y, w: Math.max(.025, Math.min(1-x, (parseFloat(tile?.style.width || '0') || w) / w)), h: Math.max(.025, Math.min(1-y, (parseFloat(tile?.style.height || '0') || h) / h))};
    });
  }
  function setEditing(on: boolean) {
    if (on && !ids.length) { layoutStatus.textContent = 'Add feeds or start the preview first.'; library(true); return; }
    if (on && mode !== 'custom') { customBoxes = safeCustomBoxes(captureBoxes()); mode = 'custom'; }
    editing = on; editor.hidden = !on; panel.classList.toggle('is-editing', on);
    showControls();
    editorToggle.setAttribute('aria-expanded', String(on));
    if (on) { undoStack = []; undoBtn.disabled = true; restoreBtn.disabled = !validateLayout(lastCustomBoxes); refreshLayoutList(); }
    else { shareFallback.hidden = true; editor.classList.remove('is-collapsed'); collapseBtn.textContent = 'Hide controls'; collapseBtn.setAttribute('aria-expanded', 'true'); }
    paintChrome(); relayout(); saveState();
  }
  function rememberUndo() {
    const boxes = validateLayout(captureBoxes());
    if (!boxes) return;
    undoStack.push(boxes); if (undoStack.length > 20) undoStack.shift();
    undoBtn.disabled = false;
  }
  function undoLayout() {
    const previous = undoStack.pop();
    if (!previous) return;
    customBoxes = previous; mode = 'custom'; undoBtn.disabled = !undoStack.length;
    layoutStatus.textContent = 'Last layout change undone.'; paintChrome(); relayout(); saveState();
  }
  function restoreCustom() {
    const previous = validateLayout(lastCustomBoxes);
    if (!previous) return;
    rememberUndo(); customBoxes = safeCustomBoxes(previous); mode = 'custom';
    layoutStatus.textContent = 'Restored the previous custom layout.';
    paintChrome(); relayout(); saveState();
  }
  function minTileSize() { return {w: Math.max(.05, Math.min(1, 44 / Math.max(1, stageEl.clientWidth - 4))), h: Math.max(.05, Math.min(1, 44 / Math.max(1, stageEl.clientHeight - 4)))}; }
  type NamedLayout = {name:string; boxes:LayoutBox[]};
  function readLayouts(): NamedLayout[] {
    try { const parsed = JSON.parse(localStorage.getItem(LAYOUTS_KEY) || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed.slice(0,20).flatMap(item => { const boxes = validateLayout(item?.boxes); return boxes && typeof item.name === 'string' && item.name.length <= 40 ? [{name:item.name,boxes}] : []; });
    } catch { return []; }
  }
  function writeLayouts(list: NamedLayout[]): boolean {
    try { localStorage.setItem(LAYOUTS_KEY, JSON.stringify(list)); return true; } catch { layoutStatus.textContent = 'Could not save in this browser.'; return false; }
  }
  function refreshLayoutList(selected = '') {
    layoutList.replaceChildren(new Option('Saved layouts', ''));
    readLayouts().forEach((item, i) => layoutList.add(new Option(item.name, String(i))));
    layoutList.value = selected;
  }
  function saveNamedLayout() {
    const name = nameInput.value.trim().slice(0,40);
    if (!name || !ids.length) { layoutStatus.textContent = 'Enter a name and add at least one feed.'; return; }
    const boxes = validateLayout(captureBoxes());
    if (!boxes) { layoutStatus.textContent = 'Could not save this layout.'; return; }
    const list = readLayouts(), index = list.findIndex(x => x.name.toLowerCase() === name.toLowerCase());
    if (index >= 0) list[index] = {name,boxes}; else if (list.length < 20) list.push({name,boxes}); else { layoutStatus.textContent = 'You can save up to 20 layouts.'; return; }
    if (writeLayouts(list)) { refreshLayoutList(String(index >= 0 ? index : list.length - 1)); layoutStatus.textContent = `Saved “${name}” on this device.`; }
  }
  function loadNamedLayout() {
    if (!layoutList.value) { layoutStatus.textContent = 'Choose a saved layout first.'; return; }
    const item = readLayouts()[Number(layoutList.value)];
    if (!item) return;
    rememberUndo(); customBoxes = safeCustomBoxes(item.boxes); mode = 'custom'; nameInput.value = item.name;
    layoutStatus.textContent = `Loaded “${item.name}”. Layouts apply to feed positions, not feed identities.`;
    paintChrome(); relayout(); saveState();
  }
  function deleteNamedLayout() {
    if (!layoutList.value) { layoutStatus.textContent = 'Choose a saved layout first.'; return; }
    const list = readLayouts(); const index = Number(layoutList.value); const item = list[index];
    if (!item) return;
    list.splice(index,1); if (writeLayouts(list)) { refreshLayoutList(); layoutStatus.textContent = `Deleted “${item.name}”.`; }
  }
  async function shareLayout() {
    const boxes = validateLayout(captureBoxes());
    if (!boxes) { layoutStatus.textContent = 'Add at least one feed first.'; return; }
    const url = new URL(location.pathname, location.origin); url.searchParams.set('mv', '1'); url.searchParams.set('mv-layout', encodeLayout(boxes));
    shareFallback.hidden = true;
    try { await navigator.clipboard.writeText(url.href); layoutStatus.textContent = 'Link copied. It shares positions only, not streams.'; }
    catch { shareFallback.value = url.href; shareFallback.hidden = false; shareFallback.focus(); shareFallback.select(); layoutStatus.textContent = 'Clipboard unavailable. Copy the selected link below.'; }
  }
  let editDrag: {id:string; pointer:number; box:LayoutBox; x:number; y:number; resize:boolean} | null = null;
  stageEl.addEventListener('pointerdown', e => {
    if (!editing || editDrag || e.button !== 0) return;
    const target = e.target as HTMLElement;
    const resize = !!target.closest('[data-mvx-resize]');
    if (!resize && !target.closest('[data-mvx-edit-move]')) return;
    const tile = target.closest<HTMLElement>('.mvx-tile'); const index = ids.indexOf(tile?.dataset.feed || '');
    if (index < 0) return;
    rememberUndo(); customBoxes = captureBoxes(); editDrag = {id:ids[index], pointer:e.pointerId, box:{...customBoxes[index]}, x:e.clientX, y:e.clientY, resize};
    panel.classList.add('is-dragging'); tile?.classList.add('is-lifted');
    try { stageEl.setPointerCapture(e.pointerId); } catch { /* unsupported */ }
    e.preventDefault();
  });
  stageEl.addEventListener('pointermove', e => {
    if (!editDrag || editDrag.pointer !== e.pointerId) return;
    const index = ids.indexOf(editDrag.id);
    if (index < 0) return;
    const w = Math.max(1, stageEl.clientWidth - 4), h = Math.max(1, stageEl.clientHeight - 4);
    const dx = (e.clientX - editDrag.x) / w, dy = (e.clientY - editDrag.y) / h;
    const others = customBoxes.filter((_, i) => i !== index && i < ids.length);
    if (editDrag.resize) {
      customBoxes[index] = resizeLayout16x9(editDrag.box, dx, dy, w, h, others, snap.checked);
    } else {
      const desired = transformLayoutBox(editDrag.box, dx, dy, false, snap.checked, minTileSize());
      customBoxes[index] = constrainLayoutChange(customBoxes[index], desired, others, false);
    }
    relayout();
  });
  const endEditDrag = (e: PointerEvent, cancelled = false) => {
    if (!editDrag || e.pointerId !== editDrag.pointer) return;
    const index = ids.indexOf(editDrag.id);
    if (cancelled && index >= 0) { customBoxes[index] = editDrag.box; undoStack.pop(); undoBtn.disabled = !undoStack.length; }
    tiles.get(editDrag.id)?.classList.remove('is-lifted');
    editDrag = null; panel.classList.remove('is-dragging'); relayout();
    if (!cancelled) saveState();
  };
  stageEl.addEventListener('pointerup', e => endEditDrag(e));
  stageEl.addEventListener('pointercancel', e => endEditDrag(e, true));
  stageEl.addEventListener('lostpointercapture', e => endEditDrag(e, true));
  stageEl.addEventListener('keydown', e => {
    if (!editing || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
    const target = e.target as HTMLElement; const resize = !!target.closest('[data-mvx-resize]');
    if (!resize && !target.closest('[data-mvx-edit-move]')) return;
    const index = ids.indexOf(target.closest<HTMLElement>('.mvx-tile')?.dataset.feed || ''); if (index < 0) return;
    rememberUndo(); customBoxes = captureBoxes(); const step = snap.checked ? .05 : .01;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    const others = customBoxes.filter((_, i) => i !== index && i < ids.length);
    if (resize) customBoxes[index] = resizeLayout16x9(customBoxes[index], dx, dy, Math.max(1, stageEl.clientWidth - 4), Math.max(1, stageEl.clientHeight - 4), others, snap.checked);
    else customBoxes[index] = constrainLayoutChange(customBoxes[index], transformLayoutBox(customBoxes[index], dx, dy, false, snap.checked, minTileSize()), others, false);
    e.preventDefault(); relayout(); saveState();
  });
  wireDrag();

  panel.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('[data-mvx-settings-toggle]')) { settings.hidden = !settings.hidden; settingsToggle.setAttribute('aria-expanded', String(!settings.hidden)); showControls(); return; }
    if (!settings.hidden && !target.closest('[data-mvx-settings]')) { settings.hidden = true; settingsToggle.setAttribute('aria-expanded', 'false'); showControls(); }
    if (target.closest('[data-mvx-editor-toggle]')) { setEditing(!editing); return; }
    if (target.closest('[data-mvx-editor-collapse]')) { const collapsed = editor.classList.toggle('is-collapsed'); collapseBtn.textContent = collapsed ? 'Show controls' : 'Hide controls'; collapseBtn.setAttribute('aria-expanded', String(!collapsed)); return; }
    if (target.closest('[data-mvx-editor-done]')) { setEditing(false); return; }
    if (target.closest('[data-mvx-layout-restore]')) { restoreCustom(); return; }
    if (target.closest('[data-mvx-layout-undo]')) { undoLayout(); return; }
    if (target.closest('[data-mvx-layout-save]')) { saveNamedLayout(); return; }
    if (target.closest('[data-mvx-layout-load]')) { loadNamedLayout(); return; }
    if (target.closest('[data-mvx-layout-delete]')) { deleteNamedLayout(); return; }
    if (target.closest('[data-mvx-layout-share]')) { void shareLayout(); return; }
    if (target.closest('[data-mvx-close]')) { show(false); return; }
    if (target.closest('[data-mvx-open-lib]')) { library(); return; }
    if (target.closest('[data-mvx-lib-close]')) { library(false); return; }
    if (target.closest('[data-mvx-full]')) { toggleFullscreen(); return; }
    if (target.closest('[data-mvx-start-preview]')) {
      if (streams().length) return;
      previewMode = true;
      ids = previewFeeds.slice(0, sharedBoxes?.length || 6).map(feed => feed.id);
      audio = null;
      mode = sharedBoxes ? 'custom' : 'mosaic';
      if (sharedBoxes) { customBoxes = safeCustomBoxes(sharedBoxes); sharedBoxes = null; }
      draw(); library(false);
      return;
    }
    if (target.closest('[data-mvx-stop-preview]')) {
      if (!previewMode) return;
      if (editing) setEditing(false);
      ids = []; audio = null;
      draw(); // remove placeholder tiles while still in preview mode
      previewMode = false;
      panel.classList.remove('is-preview');
      draw(); library(true);
      return;
    }


    const modeBtn = target.closest<HTMLElement>('[data-mvx-mode]');
    if (modeBtn) {
      const next = modeBtn.dataset.mvxMode as MultiviewMode;
      if (MULTIVIEW_MODES.includes(next)) setMode(next);
      return;
    }

    const filterBtn = target.closest<HTMLElement>('[data-mvx-filter]');
    if (filterBtn) {
      filter = (filterBtn.dataset.mvxFilter as 'all' | FeedCategory) || 'all';
      drawLibrary();
      return;
    }

    const toggleFeedBtn = target.closest<HTMLElement>('[data-mvx-toggle]');
    if (toggleFeedBtn) {
      const feedId = toggleFeedBtn.dataset.mvxToggle || '';
      if (!feedId) return;
      if (ids.includes(feedId)) remove(feedId);
      else add(feedId);
      return;
    }

    const tile = target.closest<HTMLElement>('.mvx-tile');
    const tileId = tile?.dataset.feed;
    if (!tileId) return;
    if (target.closest('[data-mvx-play]')) activate(tileId);
    else if (target.closest('[data-mvx-audio]')) setAudio(tileId);
    else if (target.closest('[data-mvx-big]')) makeBig(tileId);
    else if (target.closest('[data-mvx-remove]')) remove(tileId);
  });

  autoHideInput.addEventListener('change', () => {
    try { localStorage.setItem(AUTO_HIDE_KEY, String(autoHideInput.checked)); } catch { /* storage may be disabled */ }
    showControls();
  });

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    clearBtn.hidden = !query.trim();
    drawLibrary();
  });

  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    query = '';
    clearBtn.hidden = true;
    searchInput.focus();
    drawLibrary();
  });

  document.addEventListener('fullscreenchange', syncFullscreenButton);

  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape' && !settings.hidden) { settings.hidden = true; settingsToggle.setAttribute('aria-expanded', 'false'); settingsToggle.focus(); showControls(); e.preventDefault(); return; }
    const tag = (e.target as HTMLElement | null)?.closest?.('input, textarea, select');
    if (tag) {
      if (e.key === 'Escape') (tag as HTMLElement).blur();
      return;
    }
    if (e.key === 'Escape') {
      if (!libEl.hidden) { library(false); return; }
      if (editing) { setEditing(false); return; }
      if (!document.fullscreenElement) show(false);
      return;
    }
    if (/^[1-9]$/.test(e.key)) {
      const targetId = ids[Number(e.key) - 1];
      if (targetId) setAudio(targetId);
      return;
    }
    if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
      return;
    }
    if (e.key === 'g' || e.key === 'G') {
      setMode(MULTIVIEW_MODES[(MULTIVIEW_MODES.indexOf(mode) + 1) % MULTIVIEW_MODES.length]);
    }
  });

  const ro = new ResizeObserver(() => relayout());
  ro.observe(stageEl);

  let btnUrl: ((on: boolean) => void) | null = null;
  function wireToggle() {
    const b = document.getElementById('mvToggle');
    if (!b) return;
    b.dataset.wired = '1';
    b.hidden = false;
    btnUrl = (on) => {
      const url = new URL(location.href);
      if (on) url.searchParams.set('mv', '1');
      else { url.searchParams.delete('mv'); url.searchParams.delete('mv-layout'); }
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    };
  }
  wireToggle();

  const sync = () => {
    if (!open) return;
    for (const id of [...ids]) {
      const hiddenByAdmin = ctx.sources.some((s: any) => s.hidden && (s.weelo === id || s.id === id));
      if (hiddenByAdmin || (!frames.has(id) && !byId(id))) remove(id);
    }
    for (const id of ids) {
      const tile = tiles.get(id);
      const known = byId(id);
      if (!tile || !known) continue;
      const live = known.live !== false;
      tile.classList.toggle('is-off', !live);
      const badge = tile.querySelector<HTMLElement>('.mvx-off-msg');
      if (badge) {
        badge.hidden = live;
        badge.textContent = live ? '' : 'off air';
      }
    }
    if (!libEl.hidden) drawLibrary();
    relayout();
    if (!ids.length) library(true);
  };

  window.setInterval(sync, 60000);
  window.setInterval(mirrorCounter, 5000);
  window.setTimeout(sync, 6000);

  const testMode = new URLSearchParams(location.search).get('mvtest');
  if (testMode) {
    const forced = () => testMode === 'live';
    ctx.isSpecialDown = () => !forced();
  }

  const api = {
    show,
    toggle: () => show(!open),
    isOpen: () => open,
    picked: () => [...ids],
    mode: () => mode,
    setMode,
    add,
    remove,
    wireToggle,
    sync,
    disableRelays: () => {
      if (isStreamRelayUrl(parkedSrc)) parkedSrc = '';
      for (const id of [...ids]) {
        const frame = frames.get(id);
        if (frame && /\/api\/stream\/(?:weellz-embed|embdlol-embed|strmfree-embed|ppv-embed)/i.test(frame.src)) remove(id);
      }
      sync();
    },
  };
  ctx.multiViewer = api;
  return api;
}
