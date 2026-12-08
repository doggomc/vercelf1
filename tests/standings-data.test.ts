import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_SEASON } from '../src/config';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });
describe('shared standings requests', () => {
  it('answers a season the site has baked from the site, in the shape the feed answers in', async () => {
    const fetch = vi.fn(() => { throw new Error('the feed was asked'); });
    vi.stubGlobal('fetch', fetch);
    const { fetchStandings } = await import('../src/services/standings-data');
    const drivers = await fetchStandings('driverstandings', 2015);
    const constructors = await fetchStandings('constructorstandings', 2015);
    expect(drivers.MRData.StandingsTable.StandingsLists[0].round).toBe('19');
    expect(drivers.MRData.StandingsTable.StandingsLists[0].DriverStandings[0].Driver.driverId).toBe('hamilton');
    expect(constructors.MRData.StandingsTable.StandingsLists[0].ConstructorStandings[0].Constructor.constructorId).toBe('mercedes');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('coalesces matching requests, keeps endpoints separate, and refreshes after a minute', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async (_url: string) => new Response('{"ok":true}'));
    vi.stubGlobal('fetch', fetch);
    const { fetchStandings } = await import('../src/services/standings-data');
    const next = SITE_SEASON + 1;
    const both = await Promise.all([fetchStandings('driverstandings', next), fetchStandings('driverstandings', next)]);
    expect(both).toEqual([{ ok: true }, { ok: true }]); expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toContain(`/${next}/driverstandings/?limit=100`);
    await fetchStandings('constructorstandings', next); expect(fetch).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000); await fetchStandings('driverstandings', next); expect(fetch).toHaveBeenCalledTimes(3);
  });
  it('clears a failed request so the next call can retry', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    const { fetchStandings } = await import('../src/services/standings-data');
    await expect(fetchStandings('driverstandings', SITE_SEASON + 1)).rejects.toThrow('offline');
    await expect(fetchStandings('driverstandings', SITE_SEASON + 1)).resolves.toEqual({});
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
