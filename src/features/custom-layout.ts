/** Layouts describe positions only, never stream IDs, URLs, or private player state. */
export interface LayoutBox { x: number; y: number; w: number; h: number }
export const MAX_LAYOUT_BOXES = 9;
export function validateLayout(value: unknown): LayoutBox[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MAX_LAYOUT_BOXES) return null;
  const result: LayoutBox[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null;
    const {x,y,w,h} = raw as LayoutBox;
    if (![x,y,w,h].every(n => typeof n === 'number' && Number.isFinite(n)) || x < 0 || y < 0 || w < .025 || h < .025 || x+w > 1.00001 || y+h > 1.00001) return null;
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
