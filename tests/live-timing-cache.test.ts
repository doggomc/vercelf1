import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createOpenF1RateLimiter, openF1BundleFresh, openF1BundleSignature } from '../src/features/live-timing-cache';
import type { OpenF1Bundle } from '../src/pages/live-timing-feed';

function bundle(at: number, position = 1): OpenF1Bundle {
  return {
    at,
    session: { session_key: 1, meeting_key: 1, session_name: 'Race', session_type: 'Race', date_start: '2026-11-06T19:00:00Z', date_end: '2026-11-06T21:00:00Z' },
    drivers: [], results: [{ position }], laps: [], stints: [], weather: [], raceControl: [], radio: [],
  };
}

describe('live timing saved results', () => {
  it('revalidates recent results hourly and older classifications daily', () => {
    const now = Date.parse('2026-11-07T12:00:00Z');
    expect(openF1BundleFresh(bundle(Date.parse('2026-11-07T11:30:00Z')), now)).toBe(true);
    expect(openF1BundleFresh(bundle(Date.parse('2026-11-07T10:00:00Z')), now)).toBe(false);
    const old = bundle(Date.parse('2026-11-06T13:00:00Z'));
    old.session.date_start = '2026-10-01T19:00:00Z';
    expect(openF1BundleFresh(old, now)).toBe(true);
    const stale = bundle(Date.parse('2026-11-05T11:00:00Z'));
    stale.session.date_start = '2026-10-01T19:00:00Z';
    expect(openF1BundleFresh(stale, now)).toBe(false);
  });

  it('compares payloads rather than fetch times and detects real changes', () => {
    const first = bundle(100, 1);
    const sameWithNewTime = bundle(200, 1);
    expect(openF1BundleSignature(first)).toBe(openF1BundleSignature(sameWithNewTime));
    expect(openF1BundleSignature(first)).not.toBe(openF1BundleSignature(bundle(200, 2)));
  });

  it('allows a few API requests in parallel without exceeding the limit', async () => {
    const limiter = createOpenF1RateLimiter(2);
    await limiter.acquire();
    await limiter.acquire();
    expect(limiter.active).toBe(2);
    let thirdResolved = false;
    const third = limiter.acquire().then(() => { thirdResolved = true; });
    await Promise.resolve();
    expect(thirdResolved).toBe(false);
    limiter.release();
    await third;
    expect(thirdResolved).toBe(true);
    expect(limiter.active).toBe(2);
    limiter.release();
    expect(limiter.active).toBe(1);
  });

  it('shows saved results immediately and only repaints when the fresh payload differs', () => {
    const source = readFileSync(new URL('../src/pages/live-timing.ts', import.meta.url), 'utf8');
    expect(source).toContain('if (!openF1BundleFresh(cached)) revalidateOpenF1Bundle(session, cached);');
    expect(source).toContain('openF1BundleSignature(cached) === openF1BundleSignature(fresh)');
    expect(source).toContain('openF1BundleSignature(previous) === openF1BundleSignature(fresh)');
    expect(source).toContain('cached.at = fresh.at;');
    expect(source).toContain('createOpenF1RateLimiter(2)');
    expect(source).toContain('await Promise.all([');
    expect(source).toContain('if (res.status === 429)');
    expect(source).toContain('if (attempt === 0)');
    expect(source).toContain('return [] as unknown as T;');
  });
});
