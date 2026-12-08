import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fullRacesSlugs, slugForSession, okruPlayersFromPage, detectOkru } from '../src/lib/okru-detect';
import type { Event, Session } from '../src/lib/replays-feed';

const memory = new Map<string, string>();
const storage = {
  getItem: (key: string) => (memory.has(key) ? memory.get(key)! : null),
  setItem: (key: string, value: string) => { memory.set(key, value); },
  removeItem: (key: string) => { memory.delete(key); },
  clear: () => { memory.clear(); },
  key: () => null,
  get length() { return memory.size; }
};

const page = `
<p style="text-align: center;"><strong>OK&nbsp;- F1TV</strong></p>
<div class="video-responsive"><iframe allowfullscreen="" src="//ok.ru/videoembed/16456485243539" width="420"></iframe></div>
<p><strong>DM</strong></p><a href="https://www.dailymotion.com/video/xc2x9am">Watch</a>
<p><strong>Race -&nbsp;SkySports</strong></p>
<a class="su-button" href="//ok.ru/videoembed/16458559130259?nochat=1&amp;autoplay=1" target="_blank">Watch</a>
<a href="https://ok.ru/videoembed/16458559130259?autoplay=1">again</a>
<a href="https://ok.ru.evil.test/videoembed/1">lookalike</a>
<a href="https://ok.ru/video/16458559130259">page, not a player</a>
<p><strong>Ted&#39;s Race Notebook</strong></p>
<a href="//ok.ru/videoembed/16458559720083">Watch</a>`;

const RACE_SLUG = 'race-f1-2026-abu-dhabi-grand-prix-full-race-replay-december-6-2026-formula-1';
const QUALI_SLUG = 'qualifying-f1-2026-abu-dhabi-grand-prix-full-race-replay-december-5-2026-formula-1';
const filler = Array.from({ length: 24 }, (_, i) => `race-f1-2026-round-${i + 1}-grand-prix-full-race-replay-march-${i + 1}-2026-formula-1`);
const sitemap = ['Title: Sitemap', '', ...[RACE_SLUG, QUALI_SLUG, ...filler, 'formula-2-abu-dhabi-grand-prix-full-race-replay-2026-f2-championship'].map(slug => `[https://fullraces.com/${slug}](https://fullraces.com/${slug})  \n2026-12-07T19:51:53+03:00`)].join('\n');

const event = (over: Partial<Event> = {}): Event => ({ id: 'fullraces-2026-23', title: 'Abu Dhabi Grand Prix', series: 'f1', season: 2026, round: 23, circuit: 'Yas Marina', country: 'United Arab Emirates', sessions: [], ...over });
const session = (over: Partial<Session> = {}): Session => ({ key: 'race', name: 'Race', startsAt: '2026-12-06T13:00:00Z', replay: { id: 'abc', publishedAt: '', sources: [{ label: 'RacingLap · International Feed', url: 'https://weellz.live/replay?id=abc' }] }, ...over });

function stubReader(answers: Record<string, () => Response | Promise<Response>>) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: unknown, _init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    const answer = answers[url];
    if (!answer) return new Response('missing', { status: 404 });
    return answer();
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}
const SITEMAP_URL = 'https://r.jina.ai/https://fullraces.com/sitemap-publ.xml';
const PAGE_URL = `https://r.jina.ai/https://fullraces.com/${RACE_SLUG}`;
const QUALI_URL = `https://r.jina.ai/https://fullraces.com/${QUALI_SLUG}`;

describe('ok.ru detection', () => {
  beforeEach(() => { memory.clear(); vi.stubGlobal('localStorage', storage); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('takes every ok.ru player of a fullraces page and nothing else', () => {
    expect(okruPlayersFromPage(page)).toEqual([
      { label: 'F1TV', url: 'https://ok.ru/videoembed/16456485243539?nochat=1' },
      { label: 'SkySports', url: 'https://ok.ru/videoembed/16458559130259?nochat=1' },
      { label: 'OK.ru', url: 'https://ok.ru/videoembed/16458559720083?nochat=1' }
    ]);
    expect(okruPlayersFromPage('<iframe src="http://ok.ru/videoembed/1"></iframe>')).toEqual([]);
    expect(okruPlayersFromPage('<p>no players here</p>')).toEqual([]);
  });

  it('leaves out a video fullraces pasted on another race\'s page', () => {
    const borrowed = '<p><strong>OK&nbsp;- F1TV</strong></p><iframe src="//ok.ru/videoembed/3579919206945?autoplay=1"></iframe><a href="https://ok.ru/videoembed/2607898888941">Watch</a><iframe src="//ok.ru/videoembed/16456485243539"></iframe>';
    expect(okruPlayersFromPage(borrowed)).toEqual([{ label: 'F1TV', url: 'https://ok.ru/videoembed/16456485243539?nochat=1' }]);
  });

  it('reads the F1 session slugs out of a sitemap, whatever markup it arrives in', () => {
    expect(fullRacesSlugs(sitemap)).toEqual([RACE_SLUG, QUALI_SLUG, ...filler]);
    expect(fullRacesSlugs('https://fullraces.com/race-f1-2025-mexico-grand-prix-full-race-replay-october-26-2025-formula1')).toEqual(['race-f1-2025-mexico-grand-prix-full-race-replay-october-26-2025-formula1']);
    expect(fullRacesSlugs('https://fullraces.com/short')).toEqual([]);
    expect(fullRacesSlugs('https://fullraces.com/motogp-valencia-spain-gp-grand-prix-of-valencia-2026-full-race-replay')).toEqual([]);
  });

  it('matches a session to its own slug by prefix, season and date', () => {
    const slugs = fullRacesSlugs(sitemap);
    expect(slugForSession(slugs, 2026, 'race', '2026-12-06T13:00:00Z')).toBe(RACE_SLUG);
    expect(slugForSession(slugs, 2026, 'qualifying', '2026-12-05T14:00:00Z')).toBe(QUALI_SLUG);
    // A session that starts a day off in UTC still finds its page.
    expect(slugForSession(slugs, 2026, 'race', '2026-12-05T23:30:00Z')).toBe(RACE_SLUG);
    expect(slugForSession(slugs, 2027, 'race', '2026-12-06T13:00:00Z')).toBeNull();
    expect(slugForSession(slugs, 2026, 'sprint', '2026-12-06T13:00:00Z')).toBeNull();
    expect(slugForSession(slugs, 2026, 'race', '2026-12-20T13:00:00Z')).toBeNull();
    expect(slugForSession(slugs, 2026, 'race', 'not a date')).toBeNull();
    expect(slugForSession(slugs, 2026, 'paddock', '2026-12-06T13:00:00Z')).toBeNull();
  });

  it('finds a new session through the reader, caches it, and asks for the page as HTML', async () => {
    const { calls, fetchMock } = stubReader({ [SITEMAP_URL]: () => new Response(sitemap), [PAGE_URL]: () => new Response(page), [QUALI_URL]: () => new Response('<p>not published yet</p>') });
    const first = await detectOkru(event(), session());
    expect(first).toHaveLength(3);
    expect(calls).toEqual([SITEMAP_URL, PAGE_URL]);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'X-Return-Format': 'html' } });
    // The second visit is answered from storage, and so is the next session of the same weekend.
    expect(await detectOkru(event(), session())).toEqual(first);
    expect(await detectOkru(event(), session({ key: 'qualifying', startsAt: '2026-12-05T14:00:00Z' }))).toEqual([]);
    expect(calls).toEqual([SITEMAP_URL, PAGE_URL, QUALI_URL]);
    const stored = JSON.parse(memory.get('freef1-okru-detect-v1')!);
    expect(stored.sitemap.slugs).toContain(RACE_SLUG);
    expect(stored.pages[RACE_SLUG].players.map((p: { label: string }) => p.label)).toEqual(['F1TV', 'SkySports', 'OK.ru']);
    expect(stored.pages[QUALI_SLUG].players).toEqual([]);
  });

  it('never trusts what the reader or storage sends back', async () => {
    const hostile = '<iframe src="//ok.ru.evil.test/videoembed/1"></iframe><a href="javascript:alert(1)">x</a><iframe src="//ok.ru/videoembed/2/other"></iframe>';
    const { calls } = stubReader({ [SITEMAP_URL]: () => new Response(sitemap), [PAGE_URL]: () => new Response(hostile) });
    expect(await detectOkru(event(), session())).toEqual([]);
    expect(calls).toHaveLength(2);
    // A cached page that storage was taught to trust is validated again before it is used.
    memory.set('freef1-okru-detect-v1', JSON.stringify({ pages: { [RACE_SLUG]: { at: Date.now(), players: [{ label: 'x', url: 'https://evil.test/player' }] } } }));
    expect(await detectOkru(event(), session())).toEqual([]);
    expect(calls).toEqual([SITEMAP_URL, PAGE_URL, SITEMAP_URL]);
  });

  it('leaves other series, aborted lookups and a reader that fails alone', async () => {
    const { calls, fetchMock } = stubReader({ [SITEMAP_URL]: () => new Response(sitemap), [PAGE_URL]: () => new Response(page) });
    expect(await detectOkru(event({ series: 'f2', id: 'racinglap-f2-2026-23' }), session())).toEqual([]);
    expect(await detectOkru(event(), session({ key: 'feature' }))).toEqual([]);
    expect(await detectOkru(event(), session(), AbortSignal.abort())).toEqual([]);
    expect(calls).toHaveLength(0);
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(detectOkru(event(), session())).rejects.toThrow('offline');
    // A sitemap that is not a sitemap is not cached as one.
    fetchMock.mockResolvedValue(new Response('<html>blocked</html>'));
    await expect(detectOkru(event(), session())).rejects.toThrow('Replay sitemap unavailable');
    expect(memory.get('freef1-okru-detect-v1')).toBeUndefined();
  });
});
