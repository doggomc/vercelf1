import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MAX_TILES, emptyMultiviewMessage, describeFeed, focusLayout, layout, liteMultiview, liveTileCap, mosaicLayout, stripLayout, strippedPlayerUrl, tileUrl, racingLapOrigin, postRacingLapAudio } from '../src/features/multiviewer';

describe('multiviewer geometry & feed classification', () => {
  it('provides persistent, accessible idle settings and reduced-motion support', () => {
    const source = readFileSync(new URL('../src/features/multiviewer.ts', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/styles/app.css', import.meta.url), 'utf8');
    expect(source).toContain('data-mvx-settings-toggle');
    expect(source).toContain('aria-label="Auto-hide controls"');
    expect(source).toContain("localStorage.setItem(AUTO_HIDE_KEY, String(autoHideInput.checked))");
    expect(source).toContain('!autoHideInput.checked');
    expect(css).toContain('.mvx.is-idle .mvx-top');
    expect(css).toContain('prefers-reduced-motion: reduce');
  });

  it('keeps the nine-stream limit and only limits how many tiles play on weak devices', () => {
    expect(MAX_TILES).toBe(9);
    const phone = { location: { search: '' }, navigator: { hardwareConcurrency: 8, deviceMemory: 8 }, matchMedia: (q: string) => ({ matches: q.includes('coarse') }), screen: { width: 390, height: 844 } };
    const desktop = { location: { search: '' }, navigator: { hardwareConcurrency: 12, deviceMemory: 16 }, matchMedia: () => ({ matches: false }), screen: { width: 1920, height: 1080 } };
    const weakLaptop = { ...desktop, navigator: { hardwareConcurrency: 2, deviceMemory: 8 } };
    const lowMemory = { ...desktop, navigator: { hardwareConcurrency: 12, deviceMemory: 2 } };
    const tablet = { ...phone, screen: { width: 1024, height: 1366 } };

    expect(liteMultiview(phone)).toBe(true);
    expect(liteMultiview(weakLaptop)).toBe(true);
    expect(liteMultiview(lowMemory)).toBe(true);
    expect(liteMultiview(desktop)).toBe(false);
    expect(liteMultiview(tablet)).toBe(false);
    // A capable machine still plays every tile; weak devices play a few and keep the rest as posters.
    expect(liveTileCap(false, desktop)).toBe(MAX_TILES);
    expect(liveTileCap(true, phone)).toBe(2);
    expect(liveTileCap(true, weakLaptop)).toBe(2);
    expect(liteMultiview({ ...desktop, navigator: { hardwareConcurrency: 4, deviceMemory: 8 } })).toBe(true);
    expect(liveTileCap(true, { ...desktop, navigator: { hardwareConcurrency: 4, deviceMemory: 8 } })).toBe(4);
    // The address bar can force either mode.
    expect(liteMultiview({ ...desktop, location: { search: '?mvlite=1' } })).toBe(true);
    expect(liteMultiview({ ...phone, location: { search: '?mvlite=0' } })).toBe(false);
  });

  it('cuts the repeated layout work that makes the grid feel heavy', () => {
    const source = readFileSync(new URL('../src/features/multiviewer.ts', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/styles/app.css', import.meta.url), 'utf8');
    expect(source).toContain('export const MAX_TILES = 9;');
    // Layout is skipped when nothing that affects the boxes has changed.
    expect(source).toContain('if (key === layoutKey) return;');
    // Waking the controls and the 60s sync both go through the same early exit.
    expect(source).toContain('if (wasIdle && open) requestAnimationFrame(relayout);');
    // Weak devices mount a player per live slot only, and a tap swaps which tiles are live.
    expect(source).toContain("poster.dataset.mvxPlay = '';");
    expect(source).toContain('while (liveIds.length > LIVE_CAP)');
    expect(source).toContain('const victim = liveIds.find((x) => x !== id && x !== audio);');
    expect(css).toContain('.mvx.is-lite .mvx-tile { transition: none; }');
    expect(css).toContain('.mvx-tile.is-paused .mvx-paused');
  });

  it('explains the auto-streams state without inventing a restart time', () => {
    expect(emptyMultiviewMessage(false, false, 'unknown', null)).toContain('Checking');
    expect(emptyMultiviewMessage(true, false, 'unknown', null)).toContain('disabled');
    expect(emptyMultiviewMessage(true, true, 'closed', null)).toContain('not available yet');
    expect(emptyMultiviewMessage(true, true, 'closed', Date.UTC(2030, 0, 2), Date.UTC(2030, 0, 1))).toContain('Scheduled to resume');
    expect(emptyMultiviewMessage(true, true, 'unavailable', null)).toContain('could not be loaded');
    expect(emptyMultiviewMessage(true, true, 'active', null)).toContain('no supported Multiview feeds');
  });

  it('builds muted and unmuted weellz.live and stripped relay tile URLs cleanly', () => {
    expect(tileUrl('abc123', false)).toBe('https://weellz.live/beta?stream=abc123&autoplay=1&mute=0');
    expect(tileUrl('abc123', true)).toBe('https://weellz.live/beta?stream=abc123&autoplay=1&mute=1');
    expect(tileUrl('abc123', true, 'https://weellz.live/beta?stream=xyz')).toBe(
      'https://weellz.live/beta?stream=xyz&autoplay=1&mute=1',
    );
    const strippedBase = strippedPlayerUrl('dflgjhacdfahpgchehacbdacoekfacieee', 'https://f1admin.onrender.com');
    expect(tileUrl('dflgjhacdfahpgchehacbdacoekfacieee', false, strippedBase)).toBe(
      'https://f1admin.onrender.com/api/stream/weellz-embed?stream=dflgjhacdfahpgchehacbdacoekfacieee&v=2&autoplay=1&mute=0',
    );
  });

  it('sends RacingLap audio objects only to the trusted player origin', () => {
    const messages: unknown[] = [];
    const frame = { src: 'https://weellz.live/beta?stream=abc', contentWindow: { postMessage: (...args: unknown[]) => messages.push(args) } } as unknown as HTMLIFrameElement;
    expect(postRacingLapAudio(frame, true, true)).toBe(true);
    expect(messages).toEqual([[{ type: 'rl:host' }, 'https://weellz.live'], [{ type: 'rl:sound', mute: true }, 'https://weellz.live']]);
    expect(racingLapOrigin('https://weellz.live.evil.test/beta')).toBeNull();
    frame.src = 'https://example.com/';
    expect(postRacingLapAudio(frame, false)).toBe(false);
    expect(messages).toHaveLength(2);
  });

  it('lays out 1..9 tiles as 16:9 boxes within bounds and 9 tiles as 3x3', () => {
    for (let n = 1; n <= MAX_TILES; n++) {
      const boxes = layout(n, 1424, 836);
      expect(boxes).toHaveLength(n);
      for (const b of boxes) {
        expect(b.w / b.h).toBeCloseTo(16 / 9, 2);
        expect(b.x).toBeGreaterThanOrEqual(-0.5);
        expect(b.y).toBeGreaterThanOrEqual(-0.5);
        expect(b.x + b.w).toBeLessThanOrEqual(1424.5);
        expect(b.y + b.h).toBeLessThanOrEqual(836.5);
      }
    }

    const nine = layout(9, 1424, 836);
    expect(new Set(nine.map((b) => Math.round(b.x))).size).toBe(3);
    expect(new Set(nine.map((b) => Math.round(b.y))).size).toBe(3);
  });

  it('lays out Focus mode with one big hero player and smaller companion tiles', () => {
    const desk = focusLayout(3, 1424, 836);
    expect(desk).toHaveLength(3);
    expect(desk[0].w).toBeGreaterThan(desk[1].w * 2);
    expect(desk[1].x).toBeGreaterThan(desk[0].x + desk[0].w);
    expect(desk[1].w).toBeCloseTo(desk[2].w, 2);
    for (const b of desk) expect(b.w / b.h).toBeCloseTo(16 / 9, 2);

    const deskMany = focusLayout(7, 1424, 836);
    expect(deskMany).toHaveLength(7);
    expect(new Set(deskMany.slice(1).map((b) => Math.round(b.x))).size).toBe(2);

    const mobile = focusLayout(3, 378, 780);
    expect(mobile).toHaveLength(3);
    expect(mobile[0].y).toBe(0);
    expect(mobile[1].y).toBeGreaterThan(mobile[0].h);
    expect(mobile[0].w).toBeGreaterThan(mobile[1].w);
  });

  it('matches the six-feed screenshot: one large player, three on the right, two below', () => {
    const b = mosaicLayout(6, 1440, 810);
    expect(b).toHaveLength(6);
    expect(b[0].w).toBeGreaterThan(b[1].w * 2);
    expect(b[1].x).toBeGreaterThan(b[0].x + b[0].w);
    expect(b[1].y).toBeCloseTo(b[0].y, 5);
    expect(b[2].y).toBeGreaterThan(b[1].y);
    expect(b[3].y).toBeGreaterThan(b[0].y + b[0].h);
    expect(b[3].x).toBeCloseTo(b[0].x, 5);
    expect(b[4].x).toBeGreaterThan(b[3].x + b[3].w);
    expect(b[5].x).toBeCloseTo(b[1].x, 5);
  });
  it('keeps mosaic and strip layouts in bounds, 16:9, and non-overlapping at all feed counts', () => {
    for (const fn of [mosaicLayout, stripLayout]) for (const [width,height] of [[1440,810], [378,780], [900,400]]) for (let n=1;n<=MAX_TILES;n++) {
      const boxes=fn(n,width,height); expect(boxes).toHaveLength(n);
      for (const [i,b] of boxes.entries()) {
        expect(b.w / b.h).toBeCloseTo(16/9, 4);
        expect(b.x).toBeGreaterThanOrEqual(-0.001); expect(b.y).toBeGreaterThanOrEqual(-0.001);
        expect(b.x+b.w).toBeLessThanOrEqual(width+.001); expect(b.y+b.h).toBeLessThanOrEqual(height+.001);
        for (const other of boxes.slice(i+1)) expect(b.x+b.w<=other.x+.001 || other.x+other.w<=b.x+.001 || b.y+b.h<=other.y+.001 || other.y+other.h<=b.y+.001).toBe(true);
      }
    }
  });
  it('preserves layout selection and cycles all four modes without reloading players', () => {
    const source=readFileSync(new URL('../src/features/multiviewer.ts', import.meta.url),'utf8');
    expect(source).toContain("['grid','focus','mosaic','strip']");
    expect(source).toContain('data-mvx-mode="mosaic"'); expect(source).toContain('data-mvx-mode="strip"');
    expect(source).toContain('MULTIVIEW_MODES.includes(saved.mode as MultiviewMode)');
    expect(source).toContain("if (mode === 'grid') mode = 'focus'");
  });

  it('classifies broadcast, driver onboard, and pit wall feeds with clean titles and driver portrait keys', () => {
    expect(describeFeed({ id: 'weelo-skyweelo', label: 'Sky Sports (weelo)', special: 'feed' })).toMatchObject({
      title: 'Sky Sports F1',
      category: 'broadcast',
      badgeKind: 'sky',
    });
    expect(describeFeed({ id: 'weelo-intl', label: 'International Feed', special: 'feed' })).toMatchObject({
      title: 'International Feed',
      subtitle: 'Multi-audio',
      category: 'broadcast',
      badgeKind: 'f1',
    });
    expect(describeFeed({ id: 'weelo-max', label: 'Max Verstappen', special: 'onboard' })).toMatchObject({
      title: 'Max Verstappen',
      subtitle: 'Onboard',
      category: 'onboard',
      driverKey: 'verstappen',
      badgeKind: 'driver',
    });
    expect(describeFeed({ id: 'weelo-drivers', label: 'Drivers Track', special: 'onboard' })).toMatchObject({
      title: 'Driver Tracker',
      category: 'data',
      badgeKind: 'tracker',
    });
    expect(describeFeed({ id: 'weelo-data', label: 'Data Channel', special: 'data' })).toMatchObject({
      title: 'Data Channel',
      category: 'data',
      badgeKind: 'data',
    });
    expect(describeFeed({ id: 'weelo-stripped-max', label: 'Max Verstappen', special: 'onboard', stripped: true })).toMatchObject({
      title: 'Max Verstappen',
      subtitle: 'Onboard · Stripped',
      category: 'onboard',
      driverKey: 'verstappen',
      badgeKind: 'driver',
    });
    expect(describeFeed({ id: 'weelo-stripped-skyweelo', label: 'Sky Sports (weelo)', special: 'feed', stripped: true })).toMatchObject({
      title: 'Sky Sports F1',
      subtitle: 'UK · English · Stripped',
      category: 'broadcast',
      badgeKind: 'sky',
    });
  });
  it('allows the multiviewer to open with no feeds and shows an empty state', () => {
    const source = readFileSync(new URL('../src/features/multiviewer.ts', import.meta.url), 'utf8');
    expect(source).not.toContain('if (on && !available()) return');
    expect(source).not.toContain('b.hidden = !hasFeeds');
    expect(source).toContain('emptyMultiviewMessage(ctx.sourceConfigKnown');
    expect(source).toContain('if (didPark)');
    expect(source).toContain('(s.weelo || s.weellzUrls?.length) && !s.hidden');
  });
});
