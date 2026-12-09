import { describe, expect, it } from 'vitest';
import {
  RACINGLAP_ARCHIVE,
  buildPrivateCockpitHref,
  fetchAllOtherStreams,
  parsePrivateCockpitParams,
  parseRacingLapOther,
  type OtherStreamItem,
} from '../src/lib/other-streams';
import { motorsportDirectoryItems } from '../src/lib/motorsports';
import { streamCategory } from '../src/lib/stream-categories';
import { otherStreamSection } from '../src/lib/stream-order';

const ARCHIVE_EMBED = 'https://weellz.live/beta?stream=gebdacefgfaccdedpchdacieee';
const session = (id: string, embed: string) => ({
  id, series: { key: 'f2', name: 'Formula 2' }, session: 'Race', weekend: 'Abu Dhabi', state: 'live',
  channels: [{ name: 'World Feed', language: 'en', embed }],
});
const catalogue = (events: unknown[]) => new Response(JSON.stringify({ api: 'racinglap', version: 1, events }));
const archiveCount = (items: OtherStreamItem[]) => items.filter(item => item.key === RACINGLAP_ARCHIVE.key).length;

describe("RacingLap's 24/7 archive channel", () => {
  it('is a RacingLap card for the cockpit, with the same player the session channels use', () => {
    expect(RACINGLAP_ARCHIVE).toMatchObject({
      provider: 'weelo', id: 'gebdacefgfaccdedpchdacieee', title: 'F1 TV Archive 24/7', category: 'Motorsport',
      tag: '24/7', alwaysLive: true, status: 'live', embedUrl: ARCHIVE_EMBED, fallbackUrl: ARCHIVE_EMBED,
    });
    const href = buildPrivateCockpitHref(RACINGLAP_ARCHIVE);
    expect(href).toContain('s=3');
    const resolved = parsePrivateCockpitParams(new URL(href, 'https://example.test').search);
    expect(resolved).toMatchObject({ provider: 'weelo', id: 'gebdacefgfaccdedpchdacieee', title: 'F1 TV Archive 24/7', alwaysLive: true, embedUrl: ARCHIVE_EMBED });
    expect(resolved?.status).toBeUndefined();
  });

  it('sits with motorsport in the directory, not with entertainment', () => {
    expect(streamCategory(RACINGLAP_ARCHIVE.category, RACINGLAP_ARCHIVE.title)).toBe('Motorsport');
    expect(otherStreamSection(RACINGLAP_ARCHIVE)).toBe('sports');
  });

  it('is listed next to the live sessions, once, as soon as RacingLap answers', async () => {
    const updates: OtherStreamItem[][] = [];
    const result = await fetchAllOtherStreams({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes('racinglap.net/api/v1/streams.json')) return catalogue([session('f2e', 'https://weellz.live/beta?stream=abcdef123')]);
        throw new Error('offline');
      },
      onProvider: ({ provider, items, ok }) => { if (provider === 'weelo' && ok) updates.push(items); },
    });
    expect(result.providerOk.weelo).toBe(true);
    expect(updates).toHaveLength(1);
    expect(updates[0].map(item => item.embedUrl)).toEqual(['https://weellz.live/beta?stream=abcdef123', ARCHIVE_EMBED]);
    expect(result.items.map(item => item.embedUrl)).toContain(ARCHIVE_EMBED);
    expect(archiveCount(result.items)).toBe(1);
    expect(result.counts.weelo).toBe(2);
  });

  it('stays listed when the session catalogue cannot be reached', async () => {
    const result = await fetchAllOtherStreams({ fetchImpl: async () => { throw new Error('offline'); } });
    expect(result.providerOk.weelo).toBe(false);
    expect(result.items).toEqual([RACINGLAP_ARCHIVE]);
    expect(result.counts.all).toBe(1);
  });

  it('is listed on the motorsports page without asking RacingLap for anything', async () => {
    const requests: string[] = [];
    const result = await fetchAllOtherStreams({
      fetchImpl: async (input) => { const url = String(input); requests.push(url); throw new Error('offline'); },
      skipRacingLap: true,
    });
    expect(requests.filter(url => /racinglap\.net|weelo\.live/.test(url))).toEqual([]);
    expect(result.items).toEqual([RACINGLAP_ARCHIVE]);
    expect(motorsportDirectoryItems([...result.items, ...result.items]).map(item => item.key)).toEqual([RACINGLAP_ARCHIVE.key]);
  });

  it('is not listed a second time if the API ever carries it as a session', () => {
    const parsed = parseRacingLapOther({ api: 'racinglap', version: 1, events: [session('archive-247', ARCHIVE_EMBED), session('f2e', 'https://weellz.live/beta?stream=abcdef123')] });
    expect(parsed.map(item => item.embedUrl)).toEqual(['https://weellz.live/beta?stream=abcdef123']);
  });
});
