/** Layouts describe positions only, never stream IDs, URLs, or private player state. */
export interface LayoutBox { x: number; y: number; w: number; h: number }
export const MAX_LAYOUT_BOXES = 9;
export function validateLayout(value: unknown): LayoutBox[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MAX_LAYOUT_BOXES) return null;
  const result: LayoutBox[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null;
    const {x,y,w,h} = raw as LayoutBox;
    if (![x,y,w,h].every(n => typeof n === 'number' && Number.isFinite(n)) || x < 0 || y < 0 || w < .001 || h < .001 || x+w > 1.00001 || y+h > 1.00001) return null;
    result.push({x,y,w,h});
  }
  return result;
}
export function transformLayoutBox(box: LayoutBox, dx: number, dy: number, resize: boolean, snap: boolean, minimum: {w:number;h:number} = {w:.05,h:.05}): LayoutBox {
  const clamp = (n:number, lo:number, hi:number) => Math.min(hi, Math.max(lo,n));
  const round = (n:number) => snap ? Math.round(n*20)/20 : Math.round(n*10000)/10000;
  if (resize) return {...box, w: clamp(dx ? round(box.w+dx) : box.w, Math.min(minimum.w,1-box.x), 1-box.x), h: clamp(dy ? round(box.h+dy) : box.h, Math.min(minimum.h,1-box.y), 1-box.y)};
  return {...box, x: clamp(dx ? round(box.x+dx) : box.x, 0, 1-box.w), y: clamp(dy ? round(box.y+dy) : box.y, 0, 1-box.h)};
}
export function encodeLayout(boxes: LayoutBox[]): string {
  return btoa(JSON.stringify({v:1, boxes})).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export function decodeLayout(value: string): LayoutBox[] | null {
  try {
    if (!value || value.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
    const parsed = JSON.parse(atob(value.replace(/-/g,'+').replace(/_/g,'/')));
    return parsed?.v === 1 ? validateLayout(parsed.boxes) : null;
  } catch { return null; }
}

/** Strict intersection: edges may touch, but positive-area overlap is forbidden. */
export function boxesOverlap(a: LayoutBox, b: LayoutBox): boolean {
  const eps = 1e-7;
  return a.x < b.x + b.w - eps && a.x + a.w > b.x + eps &&
    a.y < b.y + b.h - eps && a.y + a.h > b.y + eps;
}
export function layoutOverlaps(boxes: LayoutBox[]): boolean {
  return boxes.some((box, i) => boxes.slice(i + 1).some(other => boxesOverlap(box, other)));
}

/** Sweep each axis up to the nearest obstacle. This prevents tunnelling even
 * when a pointer event skips over a tile and allows sliding along its edges. */
export function constrainLayoutChange(start: LayoutBox, desired: LayoutBox, others: LayoutBox[], resize: boolean): LayoutBox {
  const result = {...start};
  if (resize) {
    let right = desired.x + desired.w;
    if (right > start.x + start.w) for (const o of others) {
      if (start.y < o.y + o.h - 1e-7 && start.y + start.h > o.y + 1e-7 && o.x >= start.x + start.w - 1e-7) right = Math.min(right, o.x);
    }
    result.w = Math.max(0, right - start.x);
    let bottom = desired.y + desired.h;
    if (bottom > start.y + start.h) for (const o of others) {
      if (result.x < o.x + o.w - 1e-7 && result.x + result.w > o.x + 1e-7 && o.y >= start.y + start.h - 1e-7) bottom = Math.min(bottom, o.y);
    }
    result.h = Math.max(0, bottom - start.y);
  } else {
    let x = desired.x;
    for (const o of others) if (start.y < o.y + o.h - 1e-7 && start.y + start.h > o.y + 1e-7) {
      if (x > start.x && o.x >= start.x + start.w - 1e-7) x = Math.min(x, o.x - start.w);
      if (x < start.x && o.x + o.w <= start.x + 1e-7) x = Math.max(x, o.x + o.w);
    }
    result.x = x;
    let y = desired.y;
    for (const o of others) if (result.x < o.x + o.w - 1e-7 && result.x + result.w > o.x + 1e-7) {
      if (y > start.y && o.y >= start.y + start.h - 1e-7) y = Math.min(y, o.y - start.h);
      if (y < start.y && o.y + o.h <= start.y + 1e-7) y = Math.max(y, o.y + o.h);
    }
    result.y = y;
  }
  // Fail closed for old malformed/overlapping layouts and rounding edge cases.
  return others.some(o => boxesOverlap(result, o)) ? start : result;
}

/** Find a usable free slot without moving the existing custom arrangement. */
export function findFreeLayoutSlot(boxes: LayoutBox[], width: number, height: number): LayoutBox | null {
  if (width <= 0 || height <= 0) return null;
  const minW = Math.max(.025, 44 / width), minH = Math.max(.025, 44 / height);
  for (const frac of [.3, .24, .18, .12, .08, .05]) {
    const w = Math.max(minW, frac), h = Math.max(minH, w * width * 9 / (16 * height));
    if (w > 1 || h > 1) continue;
    for (let y = 0; y <= 1 - h + 1e-8; y += .02) for (let x = 0; x <= 1 - w + 1e-8; x += .02) {
      const box = {x, y, w, h};
      if (!boxes.some(other => boxesOverlap(box, other))) return box;
    }
  }
  return null;
}

/** Fit the saved rectangle inside its original footprint at 16:9 in pixels.
 * Normalized coordinates alone do not preserve aspect on different screens. */
export function fitLayout16x9(box: LayoutBox, stageWidth: number, stageHeight: number): LayoutBox {
  if (stageWidth <= 0 || stageHeight <= 0) return {...box};
  const normalizedRatio = (16 / 9) * stageHeight / stageWidth;
  const width = Math.min(box.w, box.h * normalizedRatio);
  return {...box, w: width, h: width / normalizedRatio};
}

/** Resize the bottom-right corner while maintaining 16:9 and stopping at
 * the first obstacle or stage edge. dx/dy are normalized stage distances. */
export function resizeLayout16x9(box: LayoutBox, dx: number, dy: number, stageWidth: number, stageHeight: number, others: LayoutBox[], snap: boolean): LayoutBox {
  if (stageWidth <= 0 || stageHeight <= 0) return box;
  const ratio = (16 / 9) * stageHeight / stageWidth;
  const change = Math.abs(dx) >= Math.abs(dy * ratio) ? dx : dy * ratio;
  if (!change) return box;
  const minWidth = Math.min(box.w, Math.max(.025, 44 / stageWidth, .025 * ratio, 44 / stageHeight * ratio));
  let maxWidth = Math.min(1 - box.x, (1 - box.y) * ratio);
  for (const other of others) {
    if (other.x + other.w <= box.x + 1e-7 || other.y + other.h <= box.y + 1e-7) continue;
    // A growing 16:9 rectangle meets this obstacle when both axes intersect.
    const limit = Math.max(other.x - box.x, (other.y - box.y) * ratio);
    if (limit >= box.w - 1e-7) maxWidth = Math.min(maxWidth, limit);
  }
  let desired = box.w + change;
  if (snap) desired = Math.round(desired * 20) / 20;
  const w = Math.max(Math.min(minWidth, maxWidth), Math.min(maxWidth, desired));
  const result = {...box, w, h: w / ratio};
  return others.some(other => boxesOverlap(result, other)) ? box : result;
}
