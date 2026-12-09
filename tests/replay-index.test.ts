import { describe, it, expect } from 'vitest';
import {
  dateFromSlug, numericDateFromSlug, dateFromText, metaFromSlug, slugsFromSitemap, isProviderCaption, normalizeProvider,
  sessionFromCaption, playersFromPage, itemsFromPlayers, pageDate, mergeRecovered, F1_SESSION_KEYS,
  okruTitle, sharedVideoOwner, resolveSharedVideos, readSharedOwners, okPageState,
} from '../scripts/fetch-replays.mjs';
import archive from '../src/data/replays-browser.json';
import { F1_EXTRA_SESSIONS } from '../src/lib/replays-feed';

const WEEKEND_SESSIONS = ['fp1', 'fp2', 'fp3', 'sprint-qualifying', 'sprint', 'qualifying', 'race'];

describe('replay index script', () => {
  it('reads the category, the season, the session, the event and the date out of a slug', () => {
    expect(metaFromSlug('race-f1-2026-abu-dhabi-grand-prix-full-race-replay-december-6-2026-formula-1')).toMatchObject({ series: 'f1', season: 2026, sessionKey: 'race', session: 'Race', event: 'Abu Dhabi Grand Prix', date: '2026-12-06', named: true });
    expect(metaFromSlug('2015-f1-australian-grand-prix-full-race-replay')).toMatchObject({ series: 'f1', season: 2015, sessionKey: 'race', event: 'Australian Grand Prix', date: null, named: false });
    expect(metaFromSlug('f1-practice-1-chinese-grand-prix-full-race-replay-march-14-2026-formula-one')).toMatchObject({ sessionKey: 'fp1', session: 'Practice 1', event: 'Chinese Grand Prix', date: '2026-03-14' });
    expect(metaFromSlug('f1-academy-british-grand-prix-full-race-replay-2026-formula-4')).toMatchObject({ series: 'general', season: 2026, sessionKey: 'race', event: 'British Grand Prix', date: null });
    expect(metaFromSlug('wsbk-australia-race-one-two-full-race-replay-february-22-2026-superbike-world-championship')).toMatchObject({ series: 'wsbk', event: 'Australia', date: '2026-02-22' });
    expect(metaFromSlug('motogp-valencia-spain-gp-grand-prix-of-valencia-2026-full-race-replay')).toMatchObject({ series: 'motogp', event: 'Valencia GP', sessionKey: 'race', named: false });
    expect(metaFromSlug('motogp-of-barcelona-full-race-replay-november-17-2024')).toMatchObject({ series: 'motogp', event: 'Grand Prix of Barcelona', sessionKey: 'race', named: false });
    expect(metaFromSlug('motogp-of-france-grand-prix-full-race-replay-may-11-2025')).toMatchObject({ event: 'Grand Prix of France' });
    // A slug that names its round twice keeps one of them, under the name the series races under.
    expect(metaFromSlug('motogp-italygp-grand-prix-of-italy-2026-full-race-replay')).toMatchObject({ event: 'Italy GP' });
    expect(metaFromSlug('motogp-japanese-gp-grand-prix-of-japan-2026-full-race-replay')).toMatchObject({ event: 'Japanese GP' });
    expect(metaFromSlug('motogp-catalangp-grand-prix-of-catalunya-2026-full-race-replay')).toMatchObject({ event: 'Catalan GP' });
    expect(metaFromSlug('monaco-eprix-formula-e-full-race-replay-may-17-2026')).toMatchObject({ series: 'formulae', event: 'Monaco ePrix', date: '2026-05-17' });
    expect(metaFromSlug('jeddah-e-prix-saudi-arabia-formula-e-full-race-replay-february-14-2026')).toMatchObject({ event: 'Jeddah ePrix Saudi Arabia' });
    // A category other than Formula 1 can name the session too.
    expect(metaFromSlug('motogp-sprint-thai-gp-february-28-2026-full-race-replay')).toMatchObject({ series: 'motogp', sessionKey: 'sprint', event: 'Thai GP', date: '2026-02-28', named: true });
    // A page that is not a Grand Prix is not the race.
    expect(metaFromSlug('bahrain-pre-season-1st-test-day-1-f1-2026-full-race-replay-february-11-2026')).toMatchObject({ series: 'f1', sessionKey: 'session', named: false, event: 'Bahrain Pre Season 1st Test Day 1' });
    expect(metaFromSlug('paddock-uncut-f1-2026-qatar-grand-prix-full-replay-november-26-2026')).toMatchObject({ sessionKey: 'paddock-uncut', session: 'Paddock Uncut' });
    expect(metaFromSlug('barcelona-shakedown-day-4-f1-2026-full-show-replay-january-29-2026-formula-1')).toMatchObject({ sessionKey: 'barcelona-shakedown-4', session: 'Shakedown Day 4', event: 'Barcelona Shakedown' });
  });

  it('reads a date in figures either way round, and leaves the doubtful ones to the page', () => {
    expect(dateFromSlug('f1-japanese-grand-prix-full-race-replay-24-09-2023-formula-one')).toBeNull();
    expect(numericDateFromSlug('f1-japanese-grand-prix-full-race-replay-24-09-2023-formula-one')).toBe('2023-09-24');
    expect(numericDateFromSlug('f1-qatar-grand-prix-full-race-replay-08-10-2023-formula-one')).toBe('2023-10-08');
    // A year followed by two figures is not a date this reads; that page's date is in its captions.
    expect(numericDateFromSlug('2022-05-01-indycar-grand-prix-of-alabama-full-race-replay')).toBeNull();
    expect(numericDateFromSlug('race-f1-2026-abu-dhabi-grand-prix-full-race-replay-december-6-2026-formula-1')).toBeNull();
    expect(dateFromSlug('wrc-rally-finland-full-race-replay-july-30-august-2-2026-world-rally-championship')).toBe('2026-07-30');
    expect(dateFromText('December 6, 2026')).toBe('2026-12-06');
    expect(dateFromText('6 December 2026')).toBe('2026-12-06');
    expect(dateFromText('IndyCar Hy-Vee Homefront 250 Full Race Replay July 22-23, 2023')).toBe('2023-07-22');
    expect(dateFromText('24.09.2023')).toBe('2023-09-24');
    // Both readings are possible, and a two-digit year is not a date this reads.
    expect(dateFromText('08.10.2023')).toBeNull();
    expect(dateFromText('09/29/19')).toBeNull();
    expect(dateFromText('Server #1')).toBeNull();
  });

  it('takes every replay page of the sitemap and nothing else', () => {
    const urls = [
      'https://fullraces.com/race-f1-2026-abu-dhabi-grand-prix-full-race-replay-december-6-2026-formula-1',
      'https://fullraces.com/2015-f1-australian-grand-prix-full-race-replay',
      'https://fullraces.com/2014-f1-australian-grand-prix-full-race-replay',
      'https://fullraces.com/nascar',
      'https://fullraces.com/f1-archive-races',
      'https://fullraces.com/f1-2020',
      'https://fullraces.com/f2-full-races',
      'https://fullraces.com/checkered-flag-post-race-show-f1-2024-bahrain-grand-prix-full-replay-march-2-2024',
      'https://fullraces.com/formula-1-drive-to-survive-season-5-netflix-2023-watch-online',
      'https://fullraces.com/indycar-hy-vee-homefront-250-full-race-replay',
      'https://fullraces.com/watch/wsbk/2021_wsbk_race/5-1-0-424',
      'https://fullraces.com/nascar-cup-series-championship-race-full-race-replay-november-8-2026/',
      'https://fullraces.com/race-f1-2026-abu-dhabi-grand-prix-full-race-replay-december-6-2026-formula-1',
    ];
    expect(slugsFromSitemap(`<urlset>${urls.map(url => `<url><loc>${url}</loc></url>`).join('')}</urlset>`)).toEqual([
      'race-f1-2026-abu-dhabi-grand-prix-full-race-replay-december-6-2026-formula-1',
      '2015-f1-australian-grand-prix-full-race-replay',
      'checkered-flag-post-race-show-f1-2024-bahrain-grand-prix-full-replay-march-2-2024',
      'indycar-hy-vee-homefront-250-full-race-replay',
      'nascar-cup-series-championship-race-full-race-replay-november-8-2026',
    ]);
  });

  it('tells a provider caption from a session caption', () => {
    for (const caption of ['Server #1', 'Server 1', 'Server OK', 'OK - 1080p', 'OK.RU', 'DM', '']) expect(isProviderCaption(caption)).toBe(caption !== '');
    for (const caption of ['Race 2 May 24, 2026 - Server #1', 'Practice 1', 'Feature Race - December 6, 2026', 'Rally']) expect(isProviderCaption(caption)).toBe(false);
    expect(normalizeProvider('OK - F1TV')).toBe('F1TV');
    expect(normalizeProvider('OK&nbsp;- SkySports 1080p')).toBe('SkySports 1080p');
    expect(normalizeProvider('Server #1')).toBe('OK.ru');
    expect(normalizeProvider('OK - 1080p')).toBe('OK.ru 1080p');
    expect(normalizeProvider('')).toBe('OK.ru');
  });

  it('reads the session a caption names, whatever the page wrote around it', () => {
    expect(sessionFromCaption('Feature Race - December 6, 2026', 'f2')).toEqual({ key: 'feature', name: 'Feature Race', date: '2026-12-06', known: true });
    expect(sessionFromCaption('Sprint Race - December 5, 2026', 'f2')).toEqual({ key: 'sprint', name: 'Sprint Race', date: '2026-12-05', known: true });
    expect(sessionFromCaption('Practice - December 4, 2026', 'f2')).toEqual({ key: 'practice', name: 'Practice', date: '2026-12-04', known: true });
    expect(sessionFromCaption('Race 2 May 24, 2026 - Server #1', 'dtm')).toEqual({ key: 'race-2', name: 'Race 2', date: '2026-05-24', known: true });
    expect(sessionFromCaption('MotoGP - RACE - November 29, 2026 - Server OK', 'motogp')).toEqual({ key: 'race', name: 'Race', date: '2026-11-29', known: true });
    expect(sessionFromCaption('Moto2 - RACE - November 29, 2026 - Server OK', 'motogp')).toEqual({ key: 'moto2-race', name: 'Moto2 Race', date: '2026-11-29', known: true });
    expect(sessionFromCaption('MotoGP - Free Practice 2 - November 28, 2026 - Server OK', 'motogp')).toEqual({ key: 'fp2', name: 'Practice 2', date: '2026-11-28', known: true });
    expect(sessionFromCaption('MotoGP - Practice - November 27, 2026 - Server OK', 'motogp')).toEqual({ key: 'fp1', name: 'Practice 1', date: '2026-11-27', known: true });
    expect(sessionFromCaption('Rally - August 2, 2026 Server #1', 'wrc')).toEqual({ key: 'rally-2026-08-02', name: 'Rally · Aug 2', date: '2026-08-02', known: true });
    // Older pages name the class and the round instead of the session.
    expect(sessionFromCaption('Moto2', 'motogp')).toEqual({ key: 'moto2-race', name: 'Moto2 Race', date: null, known: true });
    expect(sessionFromCaption('MotoGP Australian GP Grand Prix', 'motogp')).toEqual({ key: 'race', name: 'Race', date: null, known: true });
    expect(sessionFromCaption('MotoGP Free Practice One', 'motogp')).toEqual({ key: 'fp1', name: 'Practice 1', date: null, known: true });
    // A caption that is nothing but a day is one day of a rally.
    expect(sessionFromCaption('March 15, 2026 Server #1', 'wrc')).toEqual({ key: 'rally-2026-03-15', name: 'Rally · Mar 15', date: '2026-03-15', known: true });
    expect(sessionFromCaption('January 22 Server #1', 'wrc')).toEqual({ key: 'january-22', name: 'January 22', date: null, known: false });
    // "Race details" is the page talking about itself, not a session of its own.
    expect(sessionFromCaption('Race details', 'indycar')).toEqual({ key: 'race', name: 'Race', date: null, known: true });
    expect(sessionFromCaption('Episode 1 &quot;New Kids On The Track&quot;', 'f1').known).toBe(false);
  });

  it('splits a weekend page into one item per session and keeps only ok.ru players', () => {
    const page = `
<div class="fullstory block_elem">
  <p><strong>Feature Race - December 6, 2026</strong></p><p><strong>OK</strong></p>
  <div class="video-responsive"><iframe src="//ok.ru/videoembed/1"></iframe></div>
  <p><strong>Sprint Race - December 5, 2026</strong></p><p><strong>OK&nbsp;- F1TV</strong></p>
  <div class="video-responsive"><iframe src="//ok.ru/videoembed/2"></iframe></div>
  <p><strong>Qualifying - December 4, 2026</strong></p>
  <div class="video-responsive"><iframe src="//ok.ru/videoembed/3"></iframe></div>
  <p><strong>DM</strong></p><iframe src="//www.dailymotion.com/embed/video/x1"></iframe>
  <p><strong>Practice - December 4, 2026</strong></p><p><strong>Server #1</strong></p>
  <a href="https://ok.ru/videoembed/4?nochat=1">Watch</a>
  <p><strong>Episode 1 &quot;New Kids&quot;</strong></p><iframe src="//ok.ru/videoembed/5"></iframe>
  <p><strong>lookalike</strong></p><iframe src="//ok.ru.evil.test/videoembed/6"></iframe>
</div>`;
    const base = metaFromSlug('formula-2-abu-dhabi-grand-prix-full-race-replay-2026-f2-championship');
    const items = itemsFromPlayers(base, playersFromPage(page), '2026-12-08T00:00:00Z', pageDate(page));
    expect(pageDate(page)).toBe('2026-12-06');
    expect(items.map((item: any) => [item.sessionKey, item.session, item.date, item.players.map((p: any) => p.provider)])).toEqual([
      ['feature', 'Feature Race', '2026-12-06', ['OK.ru']],
      ['sprint', 'Sprint Race', '2026-12-05', ['F1TV']],
      ['qualifying', 'Qualifying', '2026-12-04', ['OK.ru']],
      ['practice', 'Practice', '2026-12-04', ['OK.ru']],
      // A caption the session table does not know is kept under its own words.
      ['episode-1-new-kids', 'Episode 1 "New Kids"', '2026-12-06', ['OK.ru']],
    ]);
    expect(items.every((item: any) => item.series === 'f2' && item.season === 2026 && item.event === 'Abu Dhabi Grand Prix')).toBe(true);
  });

  it('merges recovered ok.ru players into the sessions they belong to', () => {
    const slug = 'race-f1-2024-bahrain-grand-prix-full-race-replay-mar-2-2024-formula-one';
    const item = (sessionKey: string, session: string, players: any[], season: number | null = 2024) => ({ slug, url: `https://fullraces.com/${slug}`, series: 'f1', season, session, sessionKey, event: 'Bahrain Grand Prix', date: '2024-03-02', players });
    const items = [item('race', 'Race', [{ provider: 'F1TV', url: 'https://ok.ru/videoembed/1' }])];
    const recovered = {
      [slug]: [
        item('race', 'Race', [{ provider: 'F1TV', url: 'https://ok.ru/videoembed/1' }, { provider: 'FileMoon', url: 'https://filemoon.to/e/khmv600du7q9' }]),
        item('qualifying', 'Qualifying', [{ provider: 'SkySports', url: 'https://ok.ru/videoembed/2' }]),
        // A session whose only player is on a host the site does not allow stays out.
        item('fp1', 'Practice 1', [{ provider: 'FileMoon', url: 'https://filemoon.to/e/a52nl25lsekv' }]),
        // A session the page never said a season for stays out, as it does when the source lists it.
        item('fp2', 'Practice 2', [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/3' }], null),
      ],
    };
    const { items: out, added } = mergeRecovered(items as any, recovered as any);
    expect(added).toBe(1);
    expect(out).toHaveLength(2);
    expect(out[0].players).toEqual([{ provider: 'F1TV', url: 'https://ok.ru/videoembed/1' }]);
    expect(out[1]).toMatchObject({ sessionKey: 'qualifying', session: 'Qualifying', season: 2024, players: [{ provider: 'SkySports', url: 'https://ok.ru/videoembed/2' }] });
    // A player the index already has is not added twice.
    expect(mergeRecovered(out as any, recovered as any).added).toBe(0);
  });

  it('tells a live ok.ru video from one that is blocked or gone', () => {
    // A video that is up: the page is titled with the video and shows its own preview.
    expect(okPageState('<html><head><title>.</title><meta property="og:image" content="https://iv.okcdn.ru/videoPreview?id=1&amp;type=37"></head></html>')).toBe('alive');
    expect(okPageState('<html><head><title>2020 Italian Grand Prix Race Highlights</title><meta property="og:image" content="https://iv.okcdn.ru/i?r=BDFSTM1h2o92"></head></html>')).toBe('alive');
    // A video ok.ru has blocked for copyright or removed: the site's own page and its logo.
    expect(okPageState('<html><head><title>Одноклассники</title><meta property="og:image" content="https://st-ok.cdn-vk.ru/res/i/ok_logo-r.png"></head></html>')).toBe('dead');
    // A video titled like the site itself is still a video while it shows its own preview.
    expect(okPageState('<html><head><title>Одноклассники</title><meta property="og:image" content="https://iv.okcdn.ru/videoPreview?id=2&amp;type=37"></head></html>')).toBe('alive');
    // Anything else is not an answer: the login flow ok.ru sends a visitor to, a network error.
    expect(okPageState('<html><body><form id="anonymVKIDAutologin"></form></body></html>')).toBe('unknown');
    expect(okPageState('')).toBe('unknown');
  });

  it('keeps a race published in parts as one session, each player named by its part', () => {
    const page = `<div class="fullstory block_elem">
  <p><strong>Race</strong><br /><a href="//ok.ru/videoembed/1?autoplay=1">Link</a></p>
  <p><strong>2001 NASCAR YellaWood 500 Full Race Replay</strong></p>
  <p><strong>Part 1</strong></p>
  <p><strong>Part 2</strong></p>
  <div class="video-responsive"><iframe src="//ok.ru/videoembed/2"></iframe></div>
  <p><strong>Part 3</strong></p><p><strong>SkySports</strong></p>
  <div class="video-responsive"><iframe src="//ok.ru/videoembed/3"></iframe></div>
  <p><strong>Race details</strong></p>
</div>`;
    const base = metaFromSlug('nascar-2021-yellawood-500-full-race-replay');
    const items = itemsFromPlayers(base, playersFromPage(page), '2026-12-08T00:00:00Z', pageDate(page));
    // The page links to part 1 instead of embedding it, and the heading above the parts is not a
    // session the table knows: the parts are the race the slug names.
    expect(items.map((item: any) => [item.sessionKey, item.session, item.players.map((p: any) => [p.provider, p.url])])).toEqual([
      ['race', 'Race', [['Part 1', 'https://ok.ru/videoembed/1?autoplay=1'], ['Part 2', 'https://ok.ru/videoembed/2'], ['SkySports · Part 3', 'https://ok.ru/videoembed/3']]],
    ]);
    // A part under a session the table knows joins that session, whatever the slug says.
    const practice = itemsFromPlayers(base, [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/4', session: 'Practice', part: 'Part 2' }], 'now', null);
    expect(practice.map((item: any) => [item.sessionKey, item.session, item.players.map((p: any) => p.provider)])).toEqual([['fp1', 'Practice 1', ['Part 2']]]);
    // Two players above the parts and one part with none under it: nothing is guessed.
    const two = `<div class="fullstory block_elem"><p><strong>Race</strong></p>
  <a href="//ok.ru/videoembed/5">One</a><a href="//ok.ru/videoembed/6">Two</a>
  <p><strong>Part 1</strong></p><p><strong>Part 2</strong></p><iframe src="//ok.ru/videoembed/7"></iframe></div>`;
    expect(playersFromPage(two).map((player: any) => player.part)).toEqual(['', '', 'Part 2']);
  });

  it('keeps a video two pages carry on the page its own title names', async () => {
    expect(okruTitle('<title>Смотрите видео &quot;2018 Italian Grand Prix - F1 Race&quot; в ОК. Плеер Видео</title>')).toBe('2018 Italian Grand Prix - F1 Race');
    expect(okruTitle('<title>Смотрите видео «NASCAR Cook Out Southern 500 05.09.2021» в ОК. Плеер Видео</title>')).toBe('NASCAR Cook Out Southern 500 05.09.2021');
    const italy = { id: '1', slug: '2018-f1-italian-grand-prix-full-race-replay', event: 'Italian Grand Prix', season: 2018 };
    const singapore = { id: '1', slug: '2018-f1-singapore-grand-prix-full-race-replay', event: 'Singapore Grand Prix', season: 2018 };
    expect(sharedVideoOwner([italy, singapore], '2018 Italian Grand Prix - F1 Race')).toEqual({ slug: italy.slug, why: 'its title names that page' });
    // The same race in two seasons: the year in the title decides, and nothing is guessed without one.
    const cookOut2020 = { id: '2', slug: 'a', event: 'Cook Out Southern 500', season: 2020 };
    const cookOut2021 = { id: '2', slug: 'b', event: 'Cook Out Southern 500', season: 2021 };
    expect(sharedVideoOwner([cookOut2020, cookOut2021], 'NASCAR Cook Out Southern 500')).toBeNull();
    expect(sharedVideoOwner([cookOut2020, cookOut2021], 'NASCAR Cook Out Southern 500 05.09.2021')).toEqual({ slug: 'b', why: 'its title names that page' });
    // A video ok.ru gives no title to is the page that was checked by hand, and none at all when there is none.
    expect(sharedVideoOwner([italy, singapore], '.')).toBeNull();
    expect(sharedVideoOwner([italy, singapore], '.', { 1: singapore.slug })).toEqual({ slug: singapore.slug, why: 'checked by hand' });
    const items = [
      { slug: italy.slug, event: italy.event, season: 2018, players: [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/1' }] },
      { slug: singapore.slug, event: singapore.event, season: 2018, players: [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/1' }, { provider: 'OK.ru', url: 'https://ok.ru/videoembed/9' }] },
      { slug: 'c', event: 'Belgian Grand Prix', season: 2020, players: [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/3' }] },
    ];
    const asked: string[] = [];
    const resolved = await resolveSharedVideos(items, { titleOf: async (id: string) => { asked.push(id); return '<title>Смотрите видео «2018 Italian Grand Prix» в ОК. Плеер Видео</title>'; } });
    expect(asked).toEqual(['1']);
    expect(resolved.dropped).toBe(1);
    expect(resolved.items.map((item: any) => [item.slug, item.players.map((p: any) => p.url)])).toEqual([
      [italy.slug, ['https://ok.ru/videoembed/1']], [singapore.slug, ['https://ok.ru/videoembed/9']], ['c', ['https://ok.ru/videoembed/3']],
    ]);
    // A page left without a player stays in the index, so it is looked at again on the next run.
    const lost = await resolveSharedVideos([
      { slug: 'x', event: 'X', season: 2021, players: [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/5' }] },
      { slug: 'y', event: 'Y', season: 2021, players: [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/5' }] },
    ], { titleOf: async () => '<title>Смотрите видео «.» в ОК.</title>' });
    expect(lost.dropped).toBe(2);
    expect(lost.items.map((item: any) => item.players)).toEqual([[], []]);
  });

  it('ships no ok.ru video on two pages', () => {
    const pages = new Map<string, Set<string>>();
    for (const item of archive.items as any[]) for (const player of item.players) {
      const id = (player.url.match(/ok\.ru\/videoembed\/(\d+)/) || [])[1];
      if (!id) continue;
      if (!pages.has(id)) pages.set(id, new Set());
      pages.get(id)!.add(item.slug);
    }
    expect([...pages.entries()].filter(([, slugs]) => slugs.size > 1)).toEqual([]);
    // The pages checked by hand are named in the file the script reads, and hold their video.
    const owners = readSharedOwners();
    expect(Object.keys(owners).length).toBeGreaterThan(0);
    for (const [id, slug] of Object.entries(owners)) expect(archive.items.some((item: any) => item.slug === slug && item.players.some((p: any) => p.url.includes(id)))).toBe(true);
  });

  it('keeps the session a Formula 1 slug names, whatever its captions say', () => {
    const base = metaFromSlug('race-f1-2026-abu-dhabi-grand-prix-full-race-replay-december-6-2026-formula-1');
    const items = itemsFromPlayers(base, [
      { provider: 'F1TV', url: 'https://ok.ru/videoembed/1', session: 'Race' },
      { provider: 'SkySports', url: 'https://ok.ru/videoembed/2', session: 'Race' },
    ], '2026-12-08T00:00:00Z');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ sessionKey: 'race', session: 'Race', date: '2026-12-06', players: [{ provider: 'F1TV', url: 'https://ok.ru/videoembed/1' }, { provider: 'SkySports', url: 'https://ok.ru/videoembed/2' }] });
  });

  it('files a page that names no session as the race, and a page with no player as a page to revisit', () => {
    const austria = metaFromSlug('f1-austrian-grand-prix-full-race-replay-02-07-2023-formula-one');
    expect(itemsFromPlayers(austria, [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/1', session: 'Race details' }], 'now', null)).toEqual([
      expect.objectContaining({ sessionKey: 'race', session: 'Race', date: '2023-07-02', event: 'Austrian Grand Prix' }),
    ]);
    const pending = itemsFromPlayers(austria, [], null);
    expect(pending).toEqual([expect.objectContaining({ players: [], fetchedAt: null, date: '2023-07-02' })]);
  });

  it('reads the sessions of a page that names them beside the one its slug names', () => {
    // "race-motogp-…" holds the race of every class.
    const brazil = metaFromSlug('race-motogp-grand-prix-of-brazil-march-22-2026-full-race-replay');
    const items = itemsFromPlayers(brazil, [
      { provider: 'OK.ru', url: 'https://ok.ru/videoembed/1', session: 'MotoGP - RACE - March 22, 2026 - Server OK' },
      { provider: 'OK.ru', url: 'https://ok.ru/videoembed/2', session: 'Moto2 - RACE - March 22, 2026 - Server OK' },
      { provider: 'OK.ru', url: 'https://ok.ru/videoembed/3', session: 'Moto3 - RACE - March 22, 2026 - Server OK' },
    ], 'now', '2026-03-22');
    expect(items.map((item: any) => [item.sessionKey, item.session, item.date])).toEqual([
      ['race', 'Race', '2026-03-22'], ['moto2-race', 'Moto2 Race', '2026-03-22'], ['moto3-race', 'Moto3 Race', '2026-03-22'],
    ]);
    // A page that names no session at all is its slug's session, once per caption it has: a
    // double-header's two races, in the order they were held.
    const iowa = metaFromSlug('indycar-iowa-farm-to-finish-275-synk-275-full-race-replay-july-13-2025');
    const races = itemsFromPlayers(iowa, [
      { provider: 'OK.ru', url: 'https://ok.ru/videoembed/1', session: 'IndyCar Iowa Farm to Finish 275 - July 13, 2025' },
      { provider: 'OK.ru', url: 'https://ok.ru/videoembed/2', session: 'IndyCar Iowa Synk 275 - July 12, 2025' },
    ], 'now', '2025-07-13');
    expect(races.map((item: any) => [item.sessionKey, item.session, item.date])).toEqual([['race-1', 'Race 1', '2025-07-12'], ['race-2', 'Race 2', '2025-07-13']]);
    // A rally's days, the first of which leaves the year out.
    const monte = metaFromSlug('wrc-rally-monte-carlo-full-race-replay-january-22-2026-world-rally-championship');
    const days = itemsFromPlayers(monte, [
      { provider: 'OK.ru', url: 'https://ok.ru/videoembed/1', session: 'January 25, 2026 Server #1' },
      { provider: 'OK.ru', url: 'https://ok.ru/videoembed/2', session: 'January 22 Server #1' },
    ], 'now', '2026-01-25');
    expect(days.map((item: any) => [item.sessionKey, item.session, item.date])).toEqual([['rally-2026-01-25', 'Rally · Jan 25', '2026-01-25'], ['rally-2026-01-22', 'Rally · Jan 22', '2026-01-22']]);
  });

  it('dates a page whose slug carries no year from the page itself', () => {
    const base = metaFromSlug('indycar-hy-vee-homefront-250-full-race-replay');
    expect(base.season).toBeNull();
    const [item] = itemsFromPlayers(base, [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/1', session: 'Race 1' }], 'now', '2023-07-22');
    expect(item).toMatchObject({ series: 'indycar', season: 2023, sessionKey: 'race-1', date: '2023-07-22' });
    expect(itemsFromPlayers(base, [{ provider: 'OK.ru', url: 'https://ok.ru/videoembed/1', session: 'Race 1' }], 'now', null)[0].season).toBeNull();
  });

  it('names the same Formula 1 sessions as the feed that reads the index', () => {
    for (const key of WEEKEND_SESSIONS) expect(F1_SESSION_KEYS).toContain(key);
    expect([...F1_SESSION_KEYS].filter((key: string) => !WEEKEND_SESSIONS.includes(key)).sort()).toEqual([...F1_EXTRA_SESSIONS].sort());
  });
});
