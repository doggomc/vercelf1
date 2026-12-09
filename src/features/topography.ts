/* Topography background: anti-aliased contour lines of a drifting noise field, drawn with
   WebGL, or with marching squares on a 2D canvas when the shader path is unavailable.
   The pointer raises a spring-driven hill and a press sends out a ripple.

   Ported to plain TypeScript from the React `TopographyBackground` component (motion/react,
   @animate-ui/react): the site ships no framework, so the spring is integrated here and the
   canvas is driven by requestAnimationFrame. */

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

const MIN_FRAME = 10;
const RISE_MS = 1800;
const RIPPLE_MS = 2600;
const MAX_RIPPLES = 4;
const STIFFNESS = 120;
const DAMPING = 20;
const MAX_DPR = 2;

const vertex = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const fragment = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform highp sampler2D u_perm;
uniform vec2 u_size;
uniform float u_dpr;
uniform float u_feature;
uniform float u_z;
uniform float u_levels;
uniform float u_amount;
uniform float u_lift;
uniform vec2 u_hill;
uniform vec4 u_ripple[${MAX_RIPPLES}];
uniform float u_reach;
uniform vec3 u_color;
uniform float u_opacity;
const float RANGE = ${RANGE.toFixed(4)};
const float HILL_RADIUS = ${HILL_RADIUS.toFixed(1)};
const float RIPPLE_WIDTH = ${RIPPLE_WIDTH.toFixed(1)};

/* The permutation table lives in a 256x1 texture: every GPU can index that, while
   indexing a uniform array with a computed index is optional in WebGL 1. */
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
float field(vec2 p) {
  vec2 n = p / u_feature;
  float v = pnoise(vec3(n, u_z)) * 1.1 + pnoise(vec3(n * 2.1, u_z * 1.7)) * 0.45;
  vec2 h = p - u_hill;
  v += u_lift * exp(-dot(h, h) / (2.0 * HILL_RADIUS * HILL_RADIUS));
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = u_ripple[i];
    if (r.w > 0.5) {
      float d = distance(p, r.xy) - r.z * u_reach;
      v += 0.9 * (1.0 - r.z) * cos(d / RIPPLE_WIDTH * 1.8)
        * exp(-(d * d) / (2.0 * RIPPLE_WIDTH * RIPPLE_WIDTH));
    }
  }
  return v * u_amount;
}
void main() {
  /* CSS pixels, origin top-left, so the hill and the ripples line up with the pointer. */
  vec2 p = vec2(gl_FragCoord.x, u_size.y * u_dpr - gl_FragCoord.y) / u_dpr;
  float level = (field(p) + RANGE) / (2.0 * RANGE / u_levels);
  /* Distance in pixels to the nearest contour, from the field's screen-space slope. */
  float d = abs(fract(level - 0.5) - 0.5) / max(fwidth(level), 1e-5);
  float major = 1.0 - step(0.5, mod(floor(level + 0.5), 5.0));
  float width = mix(1.0, 1.5, major);
  float a = clamp(width * 0.5 + 0.5 - d, 0.0, 1.0) * mix(0.4, 0.85, major) * u_opacity;
  gl_FragColor = vec4(u_color * a, a);
}
`;

type Gpu = {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  texture: WebGLTexture;
  uniforms: Record<string, WebGLUniformLocation | null>;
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

function createGpu(canvas: HTMLCanvasElement): Gpu | null {
  const gl = canvas.getContext('webgl', {
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  });
  if (!gl || !gl.getExtension('OES_standard_derivatives')) return null;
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
  const vs = shader(gl.VERTEX_SHADER, vertex);
  const fs = shader(gl.FRAGMENT_SHADER, fragment);
  const program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const buffer = gl.createBuffer();
  const texture = gl.createTexture();
  if (!buffer || !texture) {
    gl.deleteProgram(program);
    if (buffer) gl.deleteBuffer(buffer);
    if (texture) gl.deleteTexture(texture);
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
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
  const uniforms: Gpu['uniforms'] = {};
  for (const name of [
    'u_perm',
    'u_size',
    'u_dpr',
    'u_feature',
    'u_z',
    'u_levels',
    'u_amount',
    'u_lift',
    'u_hill',
    'u_ripple',
    'u_reach',
    'u_color',
    'u_opacity',
  ])
    uniforms[name] = gl.getUniformLocation(program, name);
  gl.uniform1i(uniforms.u_perm!, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  return { gl, program, buffer, texture, uniforms };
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
  const gpu = createGpu(target);
  if (!gpu && target.getContext('webgl')) {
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

  if (gpu) start(gpu);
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

    let frame = 0;
    let lastFrame = 0;
    let elapsed = 0;
    let risen = 0;
    let visible = true;
    let lost = false;
    let quality = 1;
    let slow = 0;
    let measured = 0;
    let sized = '';
    const hill: Spring = { value: 0, velocity: 0 };
    let spotX = 0;
    let spotY = 0;
    let inside = false;
    const ripples: { x: number; y: number; start: number }[] = [];
    const rippleUniforms = new Float32Array(MAX_RIPPLES * 4);

    const isGpu = (value: Gpu | ContourRenderer): value is Gpu =>
      'gl' in value;

    const draw = (dt: number) => {
      const width = Math.max(1, target.clientWidth);
      const height = Math.max(1, target.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR) * quality;
      const motion = !reduced.matches;
      if (motion) {
        elapsed += dt;
        risen = Math.min(RISE_MS, risen + dt);
        advance(hill, inside ? 1 : 0, dt / 1000);
      }
      while (ripples.length && elapsed - ripples[0]!.start >= RIPPLE_MS)
        ripples.shift();
      const amount = motion
        ? 1 - Math.pow(1 - risen / RISE_MS, 3)
        : 1;
      /* The terrain keeps its detail on a phone: the features shrink with the viewport rather
         than leaving a 390 px canvas with two curves across it. */
      const fit = Math.min(1, Math.max(0.6, width / 1100));
      const state: ContourFrame = {
        width,
        height,
        dpr,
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

      if (isGpu(renderer)) {
        const { gl, uniforms } = renderer;
        const w = Math.max(1, Math.round(width * dpr));
        const h = Math.max(1, Math.round(height * dpr));
        if (target.width !== w || target.height !== h) {
          target.width = w;
          target.height = h;
        }
        gl.viewport(0, 0, w, h);
        gl.uniform2f(uniforms.u_size!, w / dpr, h / dpr);
        gl.uniform1f(uniforms.u_dpr!, dpr);
        gl.uniform1f(uniforms.u_feature!, state.feature);
        gl.uniform1f(uniforms.u_z!, state.z);
        gl.uniform1f(uniforms.u_levels!, levels);
        gl.uniform1f(uniforms.u_amount!, state.amount);
        gl.uniform1f(uniforms.u_lift!, state.lift);
        gl.uniform2f(uniforms.u_hill!, state.hillX, state.hillY);
        gl.uniform1f(uniforms.u_reach!, state.reach);
        gl.uniform3f(uniforms.u_color!, color.red, color.green, color.blue);
        gl.uniform1f(uniforms.u_opacity!, color.alpha);
        rippleUniforms.fill(0);
        state.ripples.forEach((ripple, i) => {
          rippleUniforms[i * 4] = ripple.x;
          rippleUniforms[i * 4 + 1] = ripple.y;
          rippleUniforms[i * 4 + 2] = ripple.progress;
          rippleUniforms[i * 4 + 3] = 1;
        });
        gl.uniform4fv(uniforms.u_ripple!, rippleUniforms);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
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

      /* A full-screen shader at device pixel ratio 2 can outrun a modest GPU. When frames
         keep arriving late, render fewer pixels rather than drop frames. */
      if (motion && dt > 0) {
        measured++;
        if (dt > 26) slow++;
        if (measured >= 45) {
          if (slow > 30 && quality > 0.5) {
            quality = quality > 0.75 ? 0.75 : 0.5;
            sized = '';
          }
          measured = 0;
          slow = 0;
        }
      }
    };

    const render = (now: number) => {
      frame = 0;
      if (lost || document.hidden || !visible) return;
      if (!reduced.matches && now - lastFrame < MIN_FRAME) {
        frame = requestAnimationFrame(render);
        return;
      }
      const dt = lastFrame ? Math.min(now - lastFrame, 100) : 0;
      lastFrame = now;
      draw(dt);
      if (!reduced.matches) frame = requestAnimationFrame(render);
    };

    const update = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      lastFrame = 0;
      if (!lost && !document.hidden && visible)
        frame = requestAnimationFrame(render);
    };

    const resize = new ResizeObserver(update);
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
       buffer and texture are rebuilt then, and the background simply waits in between. */
    const onContextLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      update();
    };
    const onContextRestored = () => {
      const restored = createGpu(target);
      if (restored) renderer = restored;
      lost = !restored;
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
          gl.deleteBuffer(renderer.buffer);
          gl.deleteTexture(renderer.texture);
          gl.deleteProgram(renderer.program);
        }
      },
      { once: true },
    );

    update();
  }
}
