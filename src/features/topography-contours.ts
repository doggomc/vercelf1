/* The topography background without WebGL: marching squares over the noise field on a 2D
   canvas, the segments linked into polylines and smoothed. Loaded only when the shader path
   is unavailable, so a visitor with WebGL never downloads it. */

import { HILL_RADIUS, RANGE, RIPPLE_WIDTH, noise } from './topography-noise';

const CELL = 10;
const RELAX = 2;

export type ContourFrame = {
  width: number;
  height: number;
  dpr: number;
  feature: number;
  z: number;
  step: number;
  amount: number;
  lift: number;
  hillX: number;
  hillY: number;
  ripples: { x: number; y: number; progress: number }[];
  reach: number;
  /** The resolved CSS colour of the lines. */
  stroke: string;
};

type Contours = {
  segments: Float64Array;
  count: number;
  used: Uint8Array;
  first: Int32Array;
  second: Int32Array;
  points: Float64Array;
  scratch: Float64Array;
};

function createContours(edges: number): Contours {
  return {
    segments: new Float64Array(0),
    count: 0,
    used: new Uint8Array(0),
    first: new Int32Array(edges).fill(-1),
    second: new Int32Array(edges).fill(-1),
    points: new Float64Array(0),
    scratch: new Float64Array(0),
  };
}

function addSegment(
  c: Contours,
  edgeA: number,
  xA: number,
  yA: number,
  edgeB: number,
  xB: number,
  yB: number,
) {
  if ((c.count + 1) * 6 > c.segments.length) {
    const capacity = Math.max(256, c.count * 2);
    const segments = new Float64Array(capacity * 6);
    segments.set(c.segments);
    c.segments = segments;
    c.used = new Uint8Array(capacity);
    c.points = new Float64Array(capacity * 4 + 16);
    c.scratch = new Float64Array(capacity * 4 + 16);
  }
  const o = c.count * 6;
  const s = c.segments;
  s[o] = edgeA;
  s[o + 1] = xA;
  s[o + 2] = yA;
  s[o + 3] = edgeB;
  s[o + 4] = xB;
  s[o + 5] = yB;
  c.count++;
}

function link(c: Contours, edge: number, segment: number) {
  if (c.first[edge]! < 0) c.first[edge] = segment;
  else c.second[edge] = segment;
}

function neighbour(c: Contours, edge: number, segment: number) {
  const a = c.first[edge]!;
  const next = a === segment ? c.second[edge]! : a;
  return next >= 0 && !c.used[next] ? next : -1;
}

function traceLevel(path: Path2D, c: Contours) {
  const s = c.segments;
  const pts = c.points;
  for (let i = 0; i < c.count; i++) {
    c.used[i] = 0;
    link(c, s[i * 6]!, i);
    link(c, s[i * 6 + 3]!, i);
  }
  const middle = (pts.length >> 2) << 1;
  for (let start = 0; start < c.count; start++) {
    if (c.used[start]) continue;
    c.used[start] = 1;
    const o = start * 6;
    let head = middle;
    let tail = middle;
    pts[tail++] = s[o + 1]!;
    pts[tail++] = s[o + 2]!;
    pts[tail++] = s[o + 4]!;
    pts[tail++] = s[o + 5]!;
    let current = start;
    let edge = s[o + 3]!;
    for (;;) {
      const next = neighbour(c, edge, current);
      if (next < 0) break;
      c.used[next] = 1;
      const n = next * 6;
      const far = s[n] === edge ? 3 : 0;
      pts[tail++] = s[n + far + 1]!;
      pts[tail++] = s[n + far + 2]!;
      edge = s[n + far]!;
      current = next;
    }
    const closed = edge === s[o] && tail - head > 6;
    if (closed) tail -= 2;
    else {
      current = start;
      edge = s[o]!;
      for (;;) {
        const next = neighbour(c, edge, current);
        if (next < 0) break;
        c.used[next] = 1;
        const n = next * 6;
        const far = s[n] === edge ? 3 : 0;
        pts[--head] = s[n + far + 2]!;
        pts[--head] = s[n + far + 1]!;
        edge = s[n + far]!;
        current = next;
      }
    }
    smooth(path, pts, head, tail, closed, c.scratch);
  }
  for (let i = 0; i < c.count; i++) {
    const from = s[i * 6]!;
    const to = s[i * 6 + 3]!;
    c.first[from] = c.second[from] = -1;
    c.first[to] = c.second[to] = -1;
  }
  c.count = 0;
}

function relax(
  pts: Float64Array,
  start: number,
  n: number,
  closed: boolean,
  scratch: Float64Array,
) {
  for (let pass = 0; pass < RELAX; pass++) {
    scratch.set(pts.subarray(start, start + n * 2));
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
      const a = ((i - 1 + n) % n) * 2;
      const b = ((i + 1) % n) * 2;
      pts[start + i * 2] =
        (scratch[a]! + 2 * scratch[i * 2]! + scratch[b]!) / 4;
      pts[start + i * 2 + 1] =
        (scratch[a + 1]! + 2 * scratch[i * 2 + 1]! + scratch[b + 1]!) / 4;
    }
  }
}

function at(pts: Float64Array, start: number, n: number, i: number) {
  return start + ((i + n) % n) * 2;
}

function smooth(
  path: Path2D,
  pts: Float64Array,
  start: number,
  end: number,
  closed: boolean,
  scratch: Float64Array,
) {
  const n = (end - start) / 2;
  if (n < 2) return;
  if (n > 3) relax(pts, start, n, closed, scratch);
  if (closed && n > 2) {
    const last = at(pts, start, n, -1);
    path.moveTo(
      (pts[last]! + pts[start]!) / 2,
      (pts[last + 1]! + pts[start + 1]!) / 2,
    );
    for (let i = 0; i < n; i++) {
      const p = at(pts, start, n, i);
      const q = at(pts, start, n, i + 1);
      path.quadraticCurveTo(
        pts[p]!,
        pts[p + 1]!,
        (pts[p]! + pts[q]!) / 2,
        (pts[p + 1]! + pts[q + 1]!) / 2,
      );
    }
    return;
  }
  path.moveTo(pts[start]!, pts[start + 1]!);
  for (let i = 1; i < n - 1; i++) {
    const p = start + i * 2;
    path.quadraticCurveTo(
      pts[p]!,
      pts[p + 1]!,
      (pts[p]! + pts[p + 2]!) / 2,
      (pts[p + 1]! + pts[p + 3]!) / 2,
    );
  }
  path.lineTo(pts[end - 2]!, pts[end - 1]!);
}

export type ContourRenderer = {
  resize(width: number, height: number, dpr: number): void;
  draw(frame: ContourFrame): void;
};

/** Returns null when the canvas cannot draw 2D paths, which leaves the plain background. */
export function createContourRenderer(canvas: HTMLCanvasElement): ContourRenderer | null {
  const context = typeof Path2D === 'undefined' ? null : canvas.getContext('2d');
  if (!context) return null;

  let cols = 0;
  let rows = 0;
  let field = new Float32Array(0);
  let levelLow = new Int16Array(0);
  let levelHigh = new Int16Array(0);
  let bucketStart = new Int32Array(0);
  let bucketCells = new Int32Array(0);
  let contours = createContours(0);

  const resize = (width: number, height: number, dpr: number) => {
    cols = Math.ceil(width / CELL) + 1;
    rows = Math.ceil(height / CELL) + 1;
    field = new Float32Array((cols + 1) * (rows + 1));
    levelLow = new Int16Array(rows * cols);
    levelHigh = new Int16Array(rows * cols);
    contours = createContours(2 * (rows + 1) * (cols + 1) + 4);
  };

  const sample = (frame: ContourFrame) => {
    const size = frame.feature;
    const z = frame.z;
    const lift = frame.lift;
    const hx = frame.hillX;
    const hy = frame.hillY;
    const ripples = frame.ripples;
    const reach = frame.reach;
    const amount = frame.amount;
    let i = 0;
    for (let row = 0; row <= rows; row++) {
      const y = row * CELL;
      for (let col = 0; col <= cols; col++) {
        const x = col * CELL;
        const nx = x / size;
        const ny = y / size;
        let value =
          noise(nx, ny, z) * 1.1 + noise(nx * 2.1, ny * 2.1, z * 1.7) * 0.45;
        if (lift > 0) {
          const dx = x - hx;
          const dy = y - hy;
          value +=
            lift *
            Math.exp(-(dx * dx + dy * dy) / (2 * HILL_RADIUS * HILL_RADIUS));
        }
        for (const ripple of ripples) {
          const p = ripple.progress;
          const d = Math.hypot(x - ripple.x, y - ripple.y) - p * reach;
          value +=
            0.9 *
            (1 - p) *
            Math.cos((d / RIPPLE_WIDTH) * 1.8) *
            Math.exp(-(d * d) / (2 * RIPPLE_WIDTH * RIPPLE_WIDTH));
        }
        field[i++] = value * amount;
      }
    }
  };

  const draw = (frame: ContourFrame) => {
    sample(frame);
    const step = frame.step;
    const minor = new Path2D();
    const major = new Path2D();
    const stride = cols + 1;
    let lowest = Infinity;
    let highest = -Infinity;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = row * stride + col;
        const a = field[i]!;
        const b = field[i + 1]!;
        const c = field[i + stride + 1]!;
        const d = field[i + stride]!;
        const first = Math.ceil((Math.min(a, b, c, d) + RANGE) / step);
        const last = Math.floor((Math.max(a, b, c, d) + RANGE) / step);
        levelLow[row * cols + col] = first;
        levelHigh[row * cols + col] = last;
        if (first < lowest) lowest = first;
        if (last > highest) highest = last;
      }
    }

    const span = highest - lowest + 1;
    if (bucketStart.length < span + 1) bucketStart = new Int32Array(span + 1);
    bucketStart.fill(0, 0, span + 1);
    let entries = 0;
    for (let cell = 0; cell < rows * cols; cell++)
      for (let level = levelLow[cell]!; level <= levelHigh[cell]!; level++) {
        bucketStart[level - lowest + 1]!++;
        entries++;
      }
    for (let l = 0; l < span; l++) bucketStart[l + 1]! += bucketStart[l]!;
    if (bucketCells.length < entries)
      bucketCells = new Int32Array(entries * 2);
    const fill = bucketStart.slice(0, span);
    for (let cell = 0; cell < rows * cols; cell++)
      for (let level = levelLow[cell]!; level <= levelHigh[cell]!; level++)
        bucketCells[fill[level - lowest]!++] = cell;

    for (let level = lowest; level <= highest; level++) {
      const v = level * step - RANGE;
      const end = bucketStart[level - lowest + 1]!;
      for (let e = bucketStart[level - lowest]!; e < end; e++) {
        const cell = bucketCells[e]!;
        const row = (cell / cols) | 0;
        const col = cell - row * cols;
        const i = row * stride + col;
        const a = field[i]!;
        const b = field[i + 1]!;
        const c = field[i + stride + 1]!;
        const d = field[i + stride]!;
        const code =
          (a > v ? 8 : 0) | (b > v ? 4 : 0) | (c > v ? 2 : 0) | (d > v ? 1 : 0);
        if (code === 0 || code === 15) continue;
        const x = col * CELL;
        const y = row * CELL;
        const top = x + ((v - a) / (b - a)) * CELL;
        const right = y + ((v - b) / (c - b)) * CELL;
        const bottom = x + ((v - d) / (c - d)) * CELL;
        const left = y + ((v - a) / (d - a)) * CELL;
        const T = i * 2;
        const B = T + stride * 2;
        const L = T + 1;
        const R = T + 3;
        const k = contours;
        switch (code) {
          case 1:
          case 14:
            addSegment(k, L, x, left, B, bottom, y + CELL);
            break;
          case 2:
          case 13:
            addSegment(k, B, bottom, y + CELL, R, x + CELL, right);
            break;
          case 3:
          case 12:
            addSegment(k, L, x, left, R, x + CELL, right);
            break;
          case 4:
          case 11:
            addSegment(k, T, top, y, R, x + CELL, right);
            break;
          case 6:
          case 9:
            addSegment(k, T, top, y, B, bottom, y + CELL);
            break;
          case 7:
          case 8:
            addSegment(k, L, x, left, T, top, y);
            break;
          case 5:
          case 10: {
            const center = (a + b + c + d) / 4 > v;
            if ((code === 5) === center) {
              addSegment(k, L, x, left, T, top, y);
              addSegment(k, B, bottom, y + CELL, R, x + CELL, right);
            } else {
              addSegment(k, L, x, left, B, bottom, y + CELL);
              addSegment(k, T, top, y, R, x + CELL, right);
            }
            break;
          }
        }
      }
      traceLevel(level % 5 === 0 ? major : minor, contours);
    }

    context.setTransform(frame.dpr, 0, 0, frame.dpr, 0, 0);
    context.clearRect(0, 0, frame.width, frame.height);
    context.strokeStyle = frame.stroke;
    context.lineCap = 'round';
    context.globalAlpha = 0.4;
    context.lineWidth = 1;
    context.stroke(minor);
    context.globalAlpha = 0.85;
    context.lineWidth = 1.5;
    context.stroke(major);
    context.globalAlpha = 1;
  };

  return { resize, draw };
}
