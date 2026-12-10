/* Topography background: anti-aliased contour lines of a drifting noise field.

   Ported to plain TypeScript from the React `TopographyBackground` component (motion/react,
   @animate-ui/react): the site ships no framework, so the spring is integrated here and the
   canvas is driven by requestAnimationFrame.

   The terrain is drawn by a WebGL mesh whose vertices evaluate the field, so the fragment
   shader only turns an interpolated level into a line: a few operations per pixel instead
   of two octaves of noise. When WebGL is missing, is refused as a software renderer, or
   rejects the shader, marching squares on a 2D canvas draws the same field instead; that
   module is loaded on demand, so a visitor with WebGL never downloads it.

   A governor paces the frames and lowers the resolution when a device cannot keep up; the
   last resort is a single still frame. */

import {
  FEATURE,
  HILL_RADIUS,
  PERMUTATION,
  RANGE,
  RIPPLE_WIDTH,
} from './topography-noise';
import type { ContourFrame, ContourRenderer } from './topography-contours';

export type TopographyOptions = {
  /** CSS colour of the lines; defaults to the canvas's computed `color`. */
  lineColor?: string;
  /** Number of contour levels across the field's range. */
  levels?: number;
  /** Drift speed of the field. */
  speed?: number;
  /** Size of the terrain features; larger is broader. */
  scale?: number;
  /** Height of the hill the pointer raises. */
  peak?: number;
  /** Whether the pointer moves the terrain and a press sends a ripple. */
  interactive?: boolean;
};

const MAX_DPR = 2;
const RISE_MS = 1800;
const RIPPLE_MS = 2600;
const MAX_RIPPLES = 4;
const STIFFNESS = 120;
const DAMPING = 20;
const MAX_GRID_VERTICES = 160000;
const WINDOW_FRAMES = 10;
const WINDOW_MS = 600;

/* Per tier, best first: the buffer's resolution scale, the frame interval and the mesh
   spacing in CSS pixels. The terrain drifts a few pixels a second, so 30 frames a second is
   indistinguishable from the display rate and costs half as much. A device that cannot hold
   a tier drops to the next one, and a device that cannot hold the last tier gets a still
   frame instead of a stuttering one. A coarser mesh on the lower tiers halves and then
   quarters the vertex work for a device that is bound by triangles rather than pixels. */
export const TIERS = [
  { scale: 1, frame: 33, cell: 4 },
  { scale: 0.75, frame: 33, cell: 6 },
  { scale: 0.5, frame: 33, cell: 8 },
  { scale: 0.5, frame: 50, cell: 8 },
] as const;

const constants = `
const float RANGE = ${RANGE.toFixed(4)};
const float HILL_RADIUS = ${HILL_RADIUS.toFixed(1)};
const float RIPPLE_WIDTH = ${RIPPLE_WIDTH.toFixed(1)};
`;

/* The permutation table lives in a 256x1 texture: every GPU can index that, while indexing
   a uniform array with a computed index is optional in WebGL 1. */
const noiseGlsl = `
float perm(float i) {
  return floor(texture2D(u_perm, vec2((mod(i, 256.0) + 0.5) / 256.0, 0.5)).r * 255.0 + 0.5);
}
float grad(float hash, float x, float y, float z) {
  float h = mod(hash, 16.0);
  float u = h < 8.0 ? x : y;
  float v = h < 4.0 ? y : ((h == 12.0 || h == 14.0) ? x : z);
  return ((mod(h, 2.0) < 0.5) ? u : -u) + ((mod(floor(h * 0.5), 2.0) < 0.5) ? v : -v);
}
float fade(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
float pnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 j = mod(i, 256.0);
  float A = perm(j.x) + j.y;
  float B = perm(j.x + 1.0) + j.y;
  float AA = perm(A) + j.z;
  float BA = perm(B) + j.z;
  float AB = perm(A + 1.0) + j.z;
  float BB = perm(B + 1.0) + j.z;
  float u = fade(f.x);
  float v = fade(f.y);
  float w = fade(f.z);
  return mix(
    mix(mix(grad(perm(AA), f.x, f.y, f.z), grad(perm(BA), f.x - 1.0, f.y, f.z), u),
        mix(grad(perm(AB), f.x, f.y - 1.0, f.z), grad(perm(BB), f.x - 1.0, f.y - 1.0, f.z), u), v),
    mix(mix(grad(perm(AA + 1.0), f.x, f.y, f.z - 1.0), grad(perm(BA + 1.0), f.x - 1.0, f.y, f.z - 1.0), u),
        mix(grad(perm(AB + 1.0), f.x, f.y - 1.0, f.z - 1.0), grad(perm(BB + 1.0), f.x - 1.0, f.y - 1.0, f.z - 1.0), u), v),
    w);
}
`;

/* The pointer's hill and ripples only exist in the interactive variant: a background that
   ignores the pointer must not pay for them per vertex or per pixel. */
const fieldGlsl = (interactive: boolean) => `
float field(vec2 p) {
  vec2 n = p / u_feature;
  float v = pnoise(vec3(n, u_z)) * 1.1 + pnoise(vec3(n * 2.1, u_z * 1.7)) * 0.45;
${
  interactive
    ? `  vec2 h = p - u_hill;
  v += u_lift * exp(-dot(h, h) / (2.0 * HILL_RADIUS * HILL_RADIUS));
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = u_ripple[i];
    if (r.w > 0.5) {
      float d = distance(p, r.xy) - r.z * u_reach;
      v += 0.9 * (1.0 - r.z) * cos(d / RIPPLE_WIDTH * 1.8)
        * exp(-(d * d) / (2.0 * RIPPLE_WIDTH * RIPPLE_WIDTH));
    }
  }
`
    : ''
}  return v * u_amount;
}
`;

const pointerUniforms = `
uniform float u_lift;
uniform vec2 u_hill;
uniform vec4 u_ripple[${MAX_RIPPLES}];
uniform float u_reach;
`;

const contourGlsl = `
float lineAlpha(float level) {
  /* Distance in pixels to the nearest contour, from the field's screen-space slope. */
  float d = abs(fract(level - 0.5) - 0.5) / max(fwidth(level), 1e-5);
  float major = 1.0 - step(0.5, mod(floor(level + 0.5), 5.0));
  float width = mix(1.0, 1.5, major);
  return clamp(width * 0.5 + 0.5 - d, 0.0, 1.0) * mix(0.4, 0.85, major);
}
`;

const meshVertex = (interactive: boolean) => `
attribute vec2 position;
uniform highp sampler2D u_perm;
uniform vec2 u_size;
uniform float u_feature;
uniform float u_z;
uniform float u_step;
uniform float u_amount;
${interactive ? pointerUniforms : ''}varying float v_level;
${constants}${noiseGlsl}${fieldGlsl(interactive)}
void main() {
  /* CSS pixels with the origin at the top-left, so the mesh and the pointer agree. */
  vec2 clip = position / u_size * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_level = (field(position) + RANGE) / u_step;
}
`;

const meshFragment = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform vec3 u_color;
uniform float u_opacity;
varying float v_level;
${contourGlsl}
void main() {
  float a = lineAlpha(v_level) * u_opacity;
  gl_FragColor = vec4(u_color * a, a);
}
`;

const MESH_UNIFORMS = [
  'u_perm',
  'u_size',
  'u_feature',
  'u_z',
  'u_step',
  'u_amount',
  'u_color',
  'u_opacity',
];
const POINTER_UNIFORMS = ['u_lift', 'u_hill', 'u_ripple', 'u_reach'];

type Grid = {
  key: string;
  position: WebGLBuffer;
  index: WebGLBuffer;
  count: number;
  type: number;
};

type Gpu = {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  uniforms: Record<string, WebGLUniformLocation | null>;
  /** Index of the `position` attribute. */
  attribute: number;
  /** True when 32-bit indices are available, which lifts the 65,536-vertex limit. */
  wide: boolean;
  grid: Grid | null;
};

type Spring = { value: number; velocity: number };

/** One semi-implicit Euler step of a damped spring, sub-stepped so a slow frame stays stable. */
function advance(spring: Spring, target: number, seconds: number) {
  const steps = Math.max(1, Math.ceil(seconds / 0.004));
  const h = seconds / steps;
  for (let i = 0; i < steps; i++) {
    spring.velocity +=
      (-STIFFNESS * (spring.value - target) - DAMPING * spring.velocity) * h;
    spring.value += spring.velocity * h;
  }
}

/**
 * The mesh covering a `width` x `height` canvas: a grid no finer than `minCell` CSS pixels
 * (at 8 px the interpolated field is still within 0.15 px of the exact one) and no larger
 * than `maxVertices` points.
 */
export function planGrid(
  width: number,
  height: number,
  maxVertices: number,
  minCell = 4,
) {
  let cell = Math.max(minCell, Math.ceil(Math.sqrt((width * height) / maxVertices)));
  let cols = Math.ceil(width / cell) + 1;
  let rows = Math.ceil(height / cell) + 1;
  while (cols * rows > maxVertices) {
    cell++;
    cols = Math.ceil(width / cell) + 1;
    rows = Math.ceil(height / cell) + 1;
  }
  return { cell, cols, rows };
}

export type Governor = {
  readonly tier: number;
  readonly still: boolean;
  /** Forgets the current measurement window, e.g. after the canvas was paused. */
  reset(): void;
  /**
   * Feeds one rendered frame: its interval in milliseconds and how many animation frames
   * were passed over to hold the tier's pace. Returns true when the tier dropped.
   */
  sample(interval: number, passed: number): boolean;
};

/**
 * Watches the frame intervals and steps down the tiers when a device cannot keep up. A
 * window fails when half of its frames arrived late, or when nearly every animation frame
 * had to be drawn — the latter means the browser is delivering frames at about the pace
 * already, so the GPU has no room left. A window is ten frames, or 600 ms once four frames
 * have arrived, so a device that is far behind is not kept waiting for ten of them.
 */
export function createGovernor(startTier: number): Governor {
  let tier = Math.min(Math.max(0, startTier), TIERS.length - 1);
  let still = false;
  let clock = 0;
  let warm = 0;
  let counted = 0;
  let late = 0;
  let passed = 0;
  let span = 0;
  let bad = 0;
  return {
    get tier() {
      return tier;
    },
    get still() {
      return still;
    },
    reset() {
      warm = 0;
      counted = 0;
      late = 0;
      passed = 0;
      span = 0;
      bad = 0;
    },
    sample(interval, skipped) {
      if (still || interval <= 0) return false;
      /* An interval of a second or more is the browser stopping the animation frames, often
         because the device is hot and is already busy with the rest of the page. It is the
         strongest evidence that this device cannot afford the layer, so it costs a tier at
         once rather than being written off as a pause. */
      if (interval > 1000) {
        clock += interval;
        tier = Math.min(TIERS.length - 1, tier + 1);
        if (tier === TIERS.length - 1) still = true;
        return true;
      }
      clock += interval;
      warm++;
      /* Shader warm-up and the page's own first second say nothing about the device. */
      if (warm <= 6 || clock < 1200) return false;
      const frame = TIERS[tier]!.frame;
      counted++;
      span += interval;
      if (interval > frame * 1.35) late++;
      passed += skipped;
      if (counted < WINDOW_FRAMES && (counted < 4 || span < WINDOW_MS)) return false;
      const failing = late * 2 >= counted || passed < counted * 0.25;
      const average = span / counted;
      counted = 0;
      late = 0;
      passed = 0;
      span = 0;
      bad = failing ? bad + 1 : 0;
      /* The first drop needs two bad windows in a row; a device that fails lower down is
         already known to be struggling. */
      if (bad < (tier === 0 ? 2 : 1)) return false;
      bad = 0;
      warm = 0;
      tier += average > frame * 2 ? 2 : 1;
      if (tier >= TIERS.length) {
        tier = TIERS.length - 1;
        still = true;
      }
      return true;
    },
  };
}

function createGpu(
  canvas: HTMLCanvasElement,
  interactive: boolean,
): { gpu: Gpu | null; taken: boolean } {
  const gl = canvas.getContext('webgl', {
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return { gpu: null, taken: false };
  if (!gl.getExtension('OES_standard_derivatives')) return { gpu: null, taken: true };
  /* A software renderer shades this on the CPU at a few frames a second — a few hundred
     milliseconds a frame here — while the 2D canvas draws the same lines in a few
     milliseconds, so it takes over. */
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(
    gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '',
  );
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name))
    return { gpu: null, taken: true };
  const texture = gl.createTexture();
  if (!texture) return { gpu: null, taken: true };
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.LUMINANCE,
    256,
    1,
    0,
    gl.LUMINANCE,
    gl.UNSIGNED_BYTE,
    PERMUTATION.subarray(0, 256),
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const shader = (kind: number, source: string) => {
    const value = gl.createShader(kind);
    if (!value) return null;
    gl.shaderSource(value, source);
    gl.compileShader(value);
    if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) {
      gl.deleteShader(value);
      return null;
    }
    return value;
  };
  const vs = shader(gl.VERTEX_SHADER, meshVertex(interactive));
  const fs = shader(gl.FRAGMENT_SHADER, meshFragment);
  const program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    gl.deleteTexture(texture);
    return { gpu: null, taken: true };
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteTexture(texture);
    return { gpu: null, taken: true };
  }

  const uniforms: Gpu['uniforms'] = {};
  for (const name of interactive ? [...MESH_UNIFORMS, ...POINTER_UNIFORMS] : MESH_UNIFORMS)
    uniforms[name] = gl.getUniformLocation(program, name);
  gl.useProgram(program);
  gl.uniform1i(uniforms.u_perm!, 0);
  const attribute = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(attribute);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  return {
    gpu: {
      gl,
      program,
      texture,
      uniforms,
      attribute,
      wide: !!gl.getExtension('OES_element_index_uint'),
      grid: null,
    },
    taken: true,
  };
}

/** Builds the vertex and index buffers for the canvas size and mesh spacing. */
function setGrid(gpu: Gpu, width: number, height: number, minCell: number): Grid {
  const { gl } = gpu;
  const { cell, cols, rows } = planGrid(
    width,
    height,
    gpu.wide ? MAX_GRID_VERTICES : 60000,
    minCell,
  );
  const key = `${width}x${height}@${cell}`;
  if (gpu.grid?.key === key) return gpu.grid;
  if (gpu.grid) {
    gl.deleteBuffer(gpu.grid.position);
    gl.deleteBuffer(gpu.grid.index);
  }
  const vertices = new Float32Array(cols * rows * 2);
  for (let row = 0, i = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      vertices[i++] = col * cell;
      vertices[i++] = row * cell;
    }
  const count = (cols - 1) * (rows - 1) * 6;
  const wide = cols * rows > 65535;
  const indices = wide ? new Uint32Array(count) : new Uint16Array(count);
  for (let row = 0, i = 0; row < rows - 1; row++)
    for (let col = 0; col < cols - 1; col++) {
      const a = row * cols + col;
      const b = a + cols;
      indices[i++] = a;
      indices[i++] = b;
      indices[i++] = a + 1;
      indices[i++] = a + 1;
      indices[i++] = b;
      indices[i++] = b + 1;
    }
  /* Null only on a context that has just been lost, where every call below is a no-op. */
  const position = gl.createBuffer()!;
  const index = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, position);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gpu.grid = {
    key,
    position,
    index,
    count,
    type: wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
  };
  return gpu.grid;
}

/** Normalises any CSS colour to rgb components 0..1 plus its alpha. */
function readColor(css: string) {
  const probe = document.createElement('canvas').getContext('2d');
  let value = css;
  if (probe) {
    probe.fillStyle = '#000';
    probe.fillStyle = css;
    value = probe.fillStyle;
  }
  const numbers = value.match(/[\d.]+/g)?.map(Number) ?? [];
  if (value.startsWith('#') && value.length === 7)
    return {
      red: parseInt(value.slice(1, 3), 16) / 255,
      green: parseInt(value.slice(3, 5), 16) / 255,
      blue: parseInt(value.slice(5, 7), 16) / 255,
      alpha: 1,
    };
  if (numbers.length >= 3 && value.startsWith('rgb'))
    return {
      red: numbers[0]! / 255,
      green: numbers[1]! / 255,
      blue: numbers[2]! / 255,
      alpha: numbers.length > 3 ? numbers[3]! : 1,
    };
  if (numbers.length >= 3 && value.startsWith('color(srgb'))
    return {
      red: numbers[0]!,
      green: numbers[1]!,
      blue: numbers[2]!,
      alpha: numbers.length > 3 ? numbers[3]! : 1,
    };
  return { red: 1, green: 1, blue: 1, alpha: 1 };
}

export function initTopography(
  canvas: HTMLCanvasElement | null,
  options: TopographyOptions = {},
): void {
  if (!canvas) return;
  const levels = Math.max(2, options.levels ?? 16);
  const speed = options.speed ?? 1;
  const feature = FEATURE * (options.scale ?? 1);
  const peak = options.peak ?? 1;
  const interactive = options.interactive ?? true;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  let target = canvas;
  const first = createGpu(target, interactive);
  if (!first.gpu && first.taken) {
    /* A canvas keeps the first context type it was given, so a WebGL attempt that failed
       after the context existed (a shader the driver rejects, say) has to hand over to a
       fresh element for the 2D path. */
    const fresh = target.cloneNode(false) as HTMLCanvasElement;
    target.replaceWith(fresh);
    target = fresh;
  }
  const start = (renderer: Gpu | ContourRenderer | null) => {
    if (!renderer) {
      target.hidden = true;
      return;
    }
    run(renderer);
  };

  if (first.gpu) start(first.gpu);
  else {
    void import('./topography-contours')
      .then((module) => {
        if (!document.body.contains(target)) return;
        start(module.createContourRenderer(target));
      })
      .catch(() => {
        target.hidden = true;
      });
  }

  function run(renderer: Gpu | ContourRenderer) {
    const stroke =
      options.lineColor ??
      (() => {
        try {
          return getComputedStyle(target).color;
        } catch {
          return '#a3a3a3';
        }
      })();
    const color = readColor(stroke);
    const isGpu = (value: Gpu | ContourRenderer): value is Gpu => 'gl' in value;
    const governor = createGovernor(0);
    /* The fragment shader is cheap, so the buffer may be large; beyond this many pixels the
       lines gain nothing a visitor can see. */
    const budget = 4e6;

    let frame = 0;
    let lastFrame = 0;
    let elapsed = 0;
    let risen = 0;
    let visible = true;
    let lost = false;
    let skipped = 0;
    let sized = '';
    let width = Math.max(1, target.clientWidth);
    let height = Math.max(1, target.clientHeight);
    const hill: Spring = { value: 0, velocity: 0 };
    let spotX = 0;
    let spotY = 0;
    let inside = false;
    const ripples: { x: number; y: number; start: number }[] = [];
    const rippleUniforms = new Float32Array(MAX_RIPPLES * 4);

    const draw = (dt: number, tier: number) => {
      const motion = !reduced.matches && !governor.still;
      if (motion) {
        elapsed += dt;
        risen = Math.min(RISE_MS, risen + dt);
        if (interactive) advance(hill, inside ? 1 : 0, dt / 1000);
      }
      while (ripples.length && elapsed - ripples[0]!.start >= RIPPLE_MS)
        ripples.shift();
      const amount = motion ? 1 - Math.pow(1 - risen / RISE_MS, 3) : 1;
      /* The terrain keeps its detail on a phone: the features shrink with the viewport rather
         than leaving a 390 px canvas with two curves across it. */
      const fit = Math.min(1, Math.max(0.6, width / 1100));
      const state: ContourFrame = {
        width,
        height,
        dpr: 0,
        feature: feature * fit,
        z: motion ? elapsed * 0.00005 * speed : 0,
        step: (2 * RANGE) / levels,
        amount,
        lift: Math.max(0, hill.value) * peak * 1.5,
        hillX: spotX,
        hillY: spotY,
        ripples: ripples.map((ripple) => ({
          x: ripple.x,
          y: ripple.y,
          progress: (elapsed - ripple.start) / RIPPLE_MS,
        })),
        reach: 0.8 * Math.hypot(width, height),
        stroke,
      };
      /* Never more pixels than the budget, whatever the display's density and size. */
      const dpr =
        Math.min(
          window.devicePixelRatio || 1,
          MAX_DPR,
          Math.sqrt(budget / (width * height)),
        ) * TIERS[tier]!.scale;
      state.dpr = dpr;

      if (isGpu(renderer)) {
        const { gl, uniforms } = renderer;
        const w = Math.max(1, Math.round(width * dpr));
        const h = Math.max(1, Math.round(height * dpr));
        if (target.width !== w || target.height !== h) {
          target.width = w;
          target.height = h;
        }
        gl.viewport(0, 0, w, h);
        gl.uniform1f(uniforms.u_feature!, state.feature);
        gl.uniform1f(uniforms.u_z!, state.z);
        gl.uniform1f(uniforms.u_step!, state.step);
        gl.uniform1f(uniforms.u_amount!, state.amount);
        gl.uniform3f(uniforms.u_color!, color.red, color.green, color.blue);
        gl.uniform1f(uniforms.u_opacity!, color.alpha);
        if (interactive) {
          gl.uniform1f(uniforms.u_lift!, state.lift);
          gl.uniform2f(uniforms.u_hill!, state.hillX, state.hillY);
          gl.uniform1f(uniforms.u_reach!, state.reach);
          rippleUniforms.fill(0);
          state.ripples.forEach((ripple, i) => {
            rippleUniforms[i * 4] = ripple.x;
            rippleUniforms[i * 4 + 1] = ripple.y;
            rippleUniforms[i * 4 + 2] = ripple.progress;
            rippleUniforms[i * 4 + 3] = 1;
          });
          gl.uniform4fv(uniforms.u_ripple!, rippleUniforms);
        }
        const grid = setGrid(renderer, width, height, TIERS[tier]!.cell);
        gl.bindBuffer(gl.ARRAY_BUFFER, grid.position);
        gl.vertexAttribPointer(renderer.attribute, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, grid.index);
        gl.uniform2f(uniforms.u_size!, width, height);
        gl.drawElements(gl.TRIANGLES, grid.count, grid.type, 0);
      } else {
        const key = `${width}x${height}@${dpr}`;
        if (key !== sized) {
          sized = key;
          target.width = Math.max(1, Math.round(width * dpr));
          target.height = Math.max(1, Math.round(height * dpr));
          renderer.resize(width, height, dpr);
        }
        renderer.draw(state);
      }
    };

    const render = (now: number) => {
      frame = 0;
      if (lost || document.hidden || !visible) return;
      const since = lastFrame ? now - lastFrame : 0;
      const motion = !reduced.matches && !governor.still;
      if (motion && lastFrame && since < TIERS[governor.tier]!.frame - 2) {
        skipped++;
        frame = requestAnimationFrame(render);
        return;
      }
      const dt = Math.min(since, 100);
      lastFrame = now;
      draw(dt, governor.tier);
      if (!motion) return;
      if (governor.sample(since, skipped)) sized = '';
      skipped = 0;
      if (!governor.still) frame = requestAnimationFrame(render);
    };

    const update = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      lastFrame = 0;
      skipped = 0;
      governor.reset();
      if (!lost && !document.hidden && visible)
        frame = requestAnimationFrame(render);
    };

    /* The size comes from the observer, so a frame never has to read the layout. */
    const resize = new ResizeObserver(() => {
      width = Math.max(1, target.clientWidth);
      height = Math.max(1, target.clientHeight);
      update();
    });
    resize.observe(target);
    const intersection =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            visible = entries[0]?.isIntersecting ?? true;
            update();
          });
    intersection?.observe(target);
    document.addEventListener('visibilitychange', update);
    reduced.addEventListener('change', update);

    const locate = (event: PointerEvent) => {
      const rect = target.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const hit = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
      inside = hit;
      if (!hit) return null;
      spotX = x;
      spotY = y;
      return { x, y };
    };
    const onMove = (event: PointerEvent) => {
      if (interactive && !reduced.matches && visible) locate(event);
    };
    const onDown = (event: PointerEvent) => {
      if (!interactive || reduced.matches || !visible) return;
      const at = locate(event);
      if (!at) return;
      if (ripples.length >= MAX_RIPPLES) ripples.shift();
      ripples.push({ x: at.x, y: at.y, start: elapsed });
    };
    const onLeave = () => {
      inside = false;
    };
    /* A finger that lifts is gone; a mouse that releases its button is still hovering. */
    const onRelease = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') onLeave();
    };
    if (interactive) {
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerdown', onDown, { passive: true });
      window.addEventListener('pointerup', onRelease, { passive: true });
      window.addEventListener('pointercancel', onRelease, { passive: true });
      window.addEventListener('blur', onLeave);
      document.documentElement.addEventListener('pointerleave', onLeave);
    }

    /* A lost context comes back on its own once the tab is foregrounded again; the shader,
       buffers and texture are rebuilt then, and the background simply waits in between. */
    const onContextLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      update();
    };
    const onContextRestored = () => {
      const restored = createGpu(target, interactive).gpu;
      if (restored) renderer = restored;
      lost = !restored;
      sized = '';
      update();
    };
    if (isGpu(renderer)) {
      target.addEventListener('webglcontextlost', onContextLost);
      target.addEventListener('webglcontextrestored', onContextRestored);
    }

    window.addEventListener(
      'pagehide',
      (event) => {
        if (event.persisted) return;
        if (frame) cancelAnimationFrame(frame);
        resize.disconnect();
        intersection?.disconnect();
        document.removeEventListener('visibilitychange', update);
        reduced.removeEventListener('change', update);
        if (interactive) {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerdown', onDown);
          window.removeEventListener('pointerup', onRelease);
          window.removeEventListener('pointercancel', onRelease);
          window.removeEventListener('blur', onLeave);
          document.documentElement.removeEventListener('pointerleave', onLeave);
        }
        target.removeEventListener('webglcontextlost', onContextLost);
        target.removeEventListener('webglcontextrestored', onContextRestored);
        if (isGpu(renderer)) {
          const { gl } = renderer;
          if (renderer.grid) {
            gl.deleteBuffer(renderer.grid.position);
            gl.deleteBuffer(renderer.grid.index);
          }
          gl.deleteTexture(renderer.texture);
          gl.deleteProgram(renderer.program);
        }
      },
      { once: true },
    );

    update();
  }
}
