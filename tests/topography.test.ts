import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { TIERS, createGovernor, initTopography, planGrid } from '../src/features/topography';
import { PERMUTATION, noise } from '../src/features/topography-noise';
import { createContourRenderer } from '../src/features/topography-contours';

afterEach(() => vi.unstubAllGlobals());

describe('topography home background', () => {
  it('uses a decorative canvas in the hero instead of the old hero photo', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('id="heroTopo"');
    expect(html).not.toContain('hero-freef1-800.webp');
    expect(html).toMatch(/class="hero-media" aria-hidden="true"/);
    const home = readFileSync(new URL('../src/pages/home.ts', import.meta.url), 'utf8');
    expect(home).toContain("import('../features/topography')");
    expect(home).toContain("getElementById('heroTopo')");
    /* Scenery only: the pointer and touches must not move the terrain. */
    expect(home).toContain('interactive: false');
  });

  it('has no snow dots over the hero', () => {
    const seasonal = readFileSync(new URL('../site-assets/christmas-theme.css', import.meta.url), 'utf8');
    expect(seasonal).not.toContain('hero-media::after');
  });

  it('leaves the plain background when no canvas is given', () => {
    expect(() => initTopography(null)).not.toThrow();
  });

  it('falls back when neither WebGL nor a 2D context is available', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal('document', { body: { contains: () => true } });
    vi.stubGlobal('Path2D', class {});
    const canvas = { getContext: vi.fn(() => null), hidden: false } as unknown as HTMLCanvasElement;
    initTopography(canvas);
    await vi.waitFor(() => expect(canvas.hidden).toBe(true));
    expect(canvas.getContext).toHaveBeenCalledWith('webgl', expect.anything());
    expect(canvas.getContext).toHaveBeenCalledWith('2d');
  });

  it('pauses when hidden or off-screen and respects reduced motion', () => {
    const code = readFileSync(new URL('../src/features/topography.ts', import.meta.url), 'utf8');
    expect(code).toContain('prefers-reduced-motion: reduce');
    expect(code).toContain('document.hidden');
    expect(code).toContain('IntersectionObserver');
  });
});

describe('topography noise field', () => {
  it('is a seeded permutation of 0..255, doubled for neighbour lookups', () => {
    expect(PERMUTATION.length).toBe(512);
    expect([...PERMUTATION.slice(0, 256)].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 256 }, (_, i) => i),
    );
    expect([...PERMUTATION.slice(256)]).toEqual([...PERMUTATION.slice(0, 256)]);
  });

  it('is deterministic, bounded and continuous', () => {
    expect(noise(0.3, 1.7, 2.2)).toBe(noise(0.3, 1.7, 2.2));
    for (let i = 0; i < 400; i++) {
      const value = noise(i * 0.137, i * 0.071 - 3, i * 0.011 + 5);
      expect(Math.abs(value)).toBeLessThanOrEqual(1);
    }
    const step = 1 / 280;
    const a = noise(1.234, 0.456, 0.5);
    const b = noise(1.234 + step, 0.456, 0.5);
    expect(Math.abs(a - b)).toBeLessThan(0.02);
  });
});

describe('topography 2D fallback', () => {
  it('draws minor and major contour lines through the same field', () => {
    const strokes: { width: number; alpha: number; points: number }[] = [];
    let current = { width: 0, alpha: 0, points: 0 };
    const context = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      strokeStyle: '',
      lineCap: 'butt',
      globalAlpha: 1,
      set lineWidth(value: number) {
        current.width = value;
      },
      get lineWidth() {
        return current.width;
      },
      stroke: vi.fn((path: { size: () => number }) => {
        current.alpha = context.globalAlpha;
        current.points = path.size();
        strokes.push({ ...current });
      }),
    };
    class FakePath {
      points = 0;
      moveTo() { this.points++; }
      lineTo() { this.points++; }
      quadraticCurveTo() { this.points++; }
      size() { return this.points; }
    }
    vi.stubGlobal('Path2D', FakePath);
    const canvas = { getContext: vi.fn(() => context) } as unknown as HTMLCanvasElement;
    const renderer = createContourRenderer(canvas);
    expect(renderer).not.toBeNull();
    renderer!.resize(400, 300, 1);
    renderer!.draw({
      width: 400,
      height: 300,
      dpr: 1,
      feature: 280,
      z: 0,
      step: 1.9 / 16,
      amount: 1,
      lift: 0,
      hillX: 0,
      hillY: 0,
      ripples: [],
      reach: 400,
      stroke: '#a3a3a3',
    });
    expect(strokes.length).toBe(2);
    expect(strokes[0]).toMatchObject({ width: 1, alpha: 0.4 });
    expect(strokes[1]).toMatchObject({ width: 1.5, alpha: 0.85 });
    expect(strokes[0]!.points).toBeGreaterThan(100);
    expect(strokes[1]!.points).toBeGreaterThan(20);
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 400, 300);

    /* Nothing to draw before the field has risen, and nothing crashes on a ripple. */
    strokes.length = 0;
    expect(() =>
      renderer!.draw({
        width: 400,
        height: 300,
        dpr: 1,
        feature: 280,
        z: 1,
        step: 1.9 / 16,
        amount: 0,
        lift: 1.5,
        hillX: 120,
        hillY: 90,
        ripples: [{ x: 200, y: 150, progress: 0.4 }],
        reach: 400,
        stroke: '#a3a3a3',
      }),
    ).not.toThrow();
    expect(strokes.length).toBe(2);
    expect(strokes.every((stroke) => stroke.points === 0)).toBe(true);
  });
});

describe('topography mesh', () => {
  it('is never finer than the tier spacing and never larger than the vertex budget', () => {
    for (const [width, height, max] of [
      [390, 984, 160000],
      [1440, 900, 160000],
      [1920, 1080, 160000],
      [3840, 2160, 160000],
      [1440, 900, 60000],
      [1920, 1080, 60000],
      [7680, 2160, 60000],
      [30000, 100, 60000],
    ] as const) {
      const { cell, cols, rows } = planGrid(width, height, max, 8);
      expect(cell).toBeGreaterThanOrEqual(8);
      expect(cols * rows).toBeLessThanOrEqual(max);
      /* The grid covers the canvas: the last column and row sit at or past its edge. */
      expect((cols - 1) * cell).toBeGreaterThanOrEqual(width);
      expect((rows - 1) * cell).toBeGreaterThanOrEqual(height);
      expect(cols).toBeLessThanOrEqual(Math.ceil(width / cell) + 1);
    }
    expect(planGrid(1440, 900, 160000)).toEqual({ cell: 4, cols: 361, rows: 226 });
    expect(planGrid(1440, 900, 160000, 8)).toEqual({ cell: 8, cols: 181, rows: 114 });
    expect(planGrid(3840, 2160, 160000)).toEqual({ cell: 8, cols: 481, rows: 271 });
  });
});

describe('topography governor', () => {
  /* A device that holds its pace: every frame on time, one animation frame passed over. */
  const steady = (governor: ReturnType<typeof createGovernor>, seconds: number) => {
    for (let i = 0; i < seconds * 30; i++) governor.sample(33.3, 1);
  };
  const feed = (governor: ReturnType<typeof createGovernor>, interval: number, passed: number, frames: number) => {
    let dropped = 0;
    for (let i = 0; i < frames; i++) if (governor.sample(interval, passed)) dropped++;
    return dropped;
  };

  it('stays on the best tier while frames arrive on time', () => {
    const governor = createGovernor(0);
    steady(governor, 20);
    expect(governor.tier).toBe(0);
    expect(governor.still).toBe(false);
  });

  it('ignores the warm-up, and one bad window is not enough on the best tier', () => {
    const governor = createGovernor(0);
    /* The first 1.2 s are never measured, however slow they are. */
    expect(feed(governor, 90, 0, 13)).toBe(0);
    steady(governor, 2);
    /* A run of slow frames has to outlast a whole window before it counts. */
    let slow = 0;
    while (!governor.sample(60, 0)) slow++;
    expect(slow).toBeGreaterThan(10);
    expect(governor.tier).toBe(1);
  });

  it('drops two tiers at once when frames are far too slow', () => {
    const governor = createGovernor(0);
    steady(governor, 2);
    let slow = 0;
    while (!governor.sample(150, 0)) slow++;
    expect(governor.tier).toBe(2);
  });

  it('settles on the slowest animated tier when the browser delivers 30 frames a second', () => {
    const governor = createGovernor(0);
    for (let i = 0; i < 400 && !governor.still; i++)
      governor.sample(governor.tier === 3 ? 66.6 : 33.3, governor.tier === 3 ? 1 : 0);
    expect(governor.tier).toBe(3);
    expect(governor.still).toBe(false);
  });

  it('treats a long pause as a struggling device and drops a tier', () => {
    /* A hot phone throttles its animation frames. Writing that off as a pause kept the
       heaviest tier on exactly the devices that could not afford it. */
    const governor = createGovernor(0);
    steady(governor, 2);
    expect(governor.tier).toBe(0);
    expect(governor.sample(1500, 0)).toBe(true);
    expect(governor.tier).toBe(1);
  });

  it('ends on a still frame when even the lowest tier is too slow', () => {
    const governor = createGovernor(0);
    for (let i = 0; i < 600 && !governor.still; i++) governor.sample(120, 0);
    expect(governor.still).toBe(true);
    expect(governor.tier).toBe(TIERS.length - 1);
    /* A still background stays still. */
    expect(governor.sample(33.3, 1)).toBe(false);
    expect(governor.tier).toBe(TIERS.length - 1);
  });

  it('never steps back up', () => {
    const governor = createGovernor(0);
    feed(governor, 80, 0, 40);
    const dropped = governor.tier;
    expect(dropped).toBeGreaterThan(0);
    steady(governor, 60);
    expect(governor.tier).toBe(dropped);
  });
});
