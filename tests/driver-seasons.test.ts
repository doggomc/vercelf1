import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOLPI, SITE_SEASON } from '../src/config';
import { pastDriverHref, pastDriverSeasons } from '../src/data/past-driver-seasons';
import { pastPortrait, pastPortraitOf } from '../src/data/past-portraits';
import { PAST_WINNERS } from '../src/data/past-winners';
import { FIRST_SEASON, seasonOptions } from '../src/data/seasons';
import { slugify } from '../src/data/slugs';
import { loadSeason, teammateOf } from '../src/pages/driver-season';
import type { StandingRow } from '../src/pages/driver-core';

const ROOT = resolve(import.meta.dirname, '..');
const index = JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-driver-seasons.json'), 'utf8')) as
  { drivers: Array<{ slug: string; name: string; seasons: number[] }> };

/* The feed is mocked so a request can fail on purpose: what the page does then is the point. */
const fetchJson = vi.fn();
vi.mock('../src/services/api', () => ({ fetchJson: (...args: unknown[]) => fetchJson(...args) }));

const oneRace = (position = '1') => ({
  MRData: { RaceTable: { Races: [{
    round: '1', raceName: 'Australian Grand Prix', date: '2015-03-15', Circuit: { circuitId: 'albert_park' },
    Results: [{ position, positionText: position, grid: '1', points: '25', status: 'Finished', laps: '58', Driver: { driverId: 'someone' } }],
  }] } },
});
const nothing = { MRData: { RaceTable: { Races: [] } } };

const standing = (driverId: string, givenName: string, familyName: string, constructorId = 'ferrari', name = 'Ferrari'): StandingRow => ({
  position: '1', points: '0', wins: '0',
  Driver: { driverId, givenName, familyName },
  Constructors: [{ constructorId, name }],
});

describe('the past driver index', () => {
  it('covers every season before the one on show and nothing newer', () => {
    const seasons = index.drivers.flatMap((driver) => driver.seasons);
    expect(Math.min(...seasons)).toBe(FIRST_SEASON);
    expect(Math.max(...seasons)).toBe(SITE_SEASON - 1);
    for (const driver of index.drivers) {
      expect(driver.slug).toBe(slugify(driver.name));
      expect(driver.seasons).toEqual([...driver.seasons].sort((a, b) => a - b));
      expect(new Set(driver.seasons).size).toBe(driver.seasons.length);
    }
  });

  it('gives every driver one slug: no two names share one', () => {
    const names = index.drivers.map((driver) => driver.name);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(index.drivers.map((driver) => driver.slug)).size).toBe(index.drivers.length);
  });

  it('answers with the seasons a driver has a page for', () => {
    expect(pastDriverSeasons('fernando-alonso')).toContain(2015);
    expect(pastDriverSeasons('kimi-raikkonen')).toEqual([2015, 2016, 2017, 2018, 2019, 2020, 2021]);
    expect(pastDriverSeasons('max-verstappen')).not.toContain(2014); /* he did not race that year */
    /* His last seasons are older than the seasons the site offers. */
    expect(pastDriverSeasons('michael-schumacher')).toEqual([]);
    expect(pastDriverSeasons('nobody-at-all')).toEqual([]);
  });

  it('links a driver to his page for that season and to nothing else', () => {
    expect(pastDriverHref('Fernando Alonso', 2015)).toBe('/drivers/fernando-alonso/2015/');
    expect(pastDriverHref('Fernando Alonso', 2019)).toBeNull(); /* he did not race that year */
    /* He raced in 2012, but the site offers no season before 2015. */
    expect(pastDriverHref('Michael Schumacher', 2012)).toBeNull();
    expect(pastDriverHref('Max Verstappen', 2015)).toBe('/drivers/max-verstappen/2015/');
    expect(pastDriverHref('Nyck de Vries', 2022)).toBe('/drivers/nyck-de-vries/2022/');
    /* The recorded winners name him with the suffix the standings leave out. */
    expect(pastDriverHref('Carlos Sainz Jr.', 2022)).toBe('/drivers/carlos-sainz/2022/');
    expect(pastDriverHref('Carlos Sainz Jr.', 2014)).toBeNull(); /* he did not race that year, and no page is older than 2015 */
  });

  it('has a page for every winner the schedule records, in the season he won', () => {
    const winners = Object.entries(PAST_WINNERS).flatMap(([season, rows]) => rows.map(([, fullName]) => [Number(season), fullName] as const));
    expect(winners.length).toBeGreaterThan(220);
    const orphans = winners.filter(([season, fullName]) => !pastDriverHref(fullName, season));
    expect(orphans).toEqual([]);
  });

  it('has an official cut-out for every season the site offers, and none for the two it has not', () => {
    expect(pastPortrait('max_verstappen', 2024, 600)).toBe(`${'https://media.formula1.com/image/upload'}/c_lfill,w_600/q_auto/d_common:f1:2024:fallback:driver:2024fallbackdriverright.webp/v1740000001/common/f1/2024/redbullracing/maxver01/2024redbullracingmaxver01right.webp`);
    expect(pastPortrait('hamilton', 2025, 320)).toContain('/common/f1/2025/ferrari/lewham01/2025ferrarilewham01right.webp');
    expect(pastPortraitOf('max_verstappen', 2024)).toMatchObject({ kind: 'season', square: false, head: '' });
    /* 2017-2023 come from the library's 2018-redesign folder: square close-ups, and the CDN
       finds the face in them for a small cell. */
    expect(pastPortraitOf('max_verstappen', 2023, 600)).toMatchObject({
      kind: 'redesign', square: true,
      src: expect.stringContaining('/2018-redesign-assets/drivers/2023/MaxVer01.png'),
    });
    expect(pastPortraitOf('max_verstappen', 2023)?.head).toContain('g_face');
    /* 2015-2017 are the studio portraits of the old official site, cut out and published here. */
    expect(pastPortraitOf('alonso', 2015, 600)).toEqual({
      src: '/assets/past-portraits/2015/alonso.webp', kind: 'studio', square: true,
      head: '/assets/past-portraits/2015/alonso-head.webp',
    });
    /* Di Resta in 2017 and Doohan in 2024 have no official picture: those pages show the site's
       own photograph. */
    expect(pastPortrait('resta', 2017, 600)).toBe('');
    expect(pastPortrait('doohan', 2024, 600)).toBe('');
    expect(pastPortrait(null, 2024, 600)).toBe('');
  });

  it('is the list the build writes its pages from', () => {
    const build = readFileSync(resolve(ROOT, 'scripts/driver-pages.ts'), 'utf8');
    expect(build).toContain('src/data/past-driver-seasons.json');
    expect(build).toContain('/drivers/${driver.slug}/${season}/');
    const gate = readFileSync(resolve(ROOT, 'scripts/check-build.mjs'), 'utf8');
    expect(gate).toContain('src/data/past-driver-seasons.json');
    expect(gate).toContain('dist/drivers/${driver.slug}/${season}/index.html');
  });
});

describe('the season switcher on a driver page', () => {
  it('lists the seasons of that driver only, the one on show first', () => {
    const seasons = [...pastDriverSeasons('fernando-alonso'), SITE_SEASON];
    expect(seasons[0]).toBe(2015);
    expect(seasons).not.toContain(2019);
    expect(seasons.at(-1)).toBe(SITE_SEASON);
    expect(new Set(seasons).size).toBe(seasons.length);
    /* Every season a page can switch to is a season the site offers somewhere. */
    for (const season of pastDriverSeasons('jenson-button')) expect(seasonOptions()).toContain(season);
  });

  it('reads the season out of the address', () => {
    const page = readFileSync(resolve(ROOT, 'src/pages/driver.ts'), 'utf8');
    expect(page).toContain('loadStandings(year)');
    expect(page).toContain('loadSeason(driver.driverId, year)');
    expect(page).toContain('pastDriverHref(full, year)');
    expect(page).toContain('`/drivers/${slug}/${next}/`');
    /* A page of the season on show keeps the one address it has always had. */
    expect(page).toContain('history.replaceState(null, \'\', `/drivers/${route.slug}/`)');
    /* The switcher is filled from the two lists as soon as they are read, while the standings
       are still on their way, and never after the results. */
    const first = page.indexOf('paintSeasons(seasons, slug, year, profiles ?');
    const standings = page.indexOf('withRetry(() => loadStandings(year))');
    expect(first).toBeGreaterThan(-1);
    expect(standings).toBeGreaterThan(-1);
    expect(first).toBeLessThan(standings);
    expect(page).not.toContain('paintSeasons(slug, year');
    /* Both lists are read on every page, in one go: the season on show no longer waits for the
       feed to learn that it is the season on show. */
    expect(page).toContain("import('../data/profiles').catch(() => null)");
    expect(page).not.toContain("past ? import('../data/profiles')");
    /* An address of a season the site no longer offers is answered as not found, with the
       oldest grid the site has. */
    expect(page).toContain('const gone = year < FIRST_SEASON');
    expect(page).toContain('The site has no ${year} driver pages');
  });
});

describe('a season of any year', () => {
  afterEach(() => { fetchJson.mockReset(); });

  it('reads results and sprints of the season asked for', () => {
    const page = readFileSync(resolve(ROOT, 'src/pages/driver-season.ts'), 'utf8');
    expect(page).toContain('loadSeason(driverId: string, season: number = SITE_SEASON, withSprints = true)');
    expect(page).toContain('`${JOLPI}/${season}/drivers/${driverId}/results.json`');
    expect(page).toContain('`${JOLPI}/${season}/drivers/${driverId}/sprint.json`');
  });

  it('tries the results again when a request fails, and uses them when one answers', async () => {
    fetchJson.mockRejectedValueOnce(new Error('HTTP 429')).mockRejectedValueOnce(new Error('HTTP 429')).mockResolvedValueOnce(oneRace());
    const season = await loadSeason('retry_me', 2015);
    expect(season.rows).toHaveLength(1);
    expect(fetchJson).toHaveBeenCalledTimes(3);
    expect(fetchJson.mock.calls[0][0]).toBe(`${JOLPI}/2015/drivers/retry_me/results.json`);
  });

  it('throws when the results never arrive, and asks again on the next call', async () => {
    fetchJson.mockRejectedValue(new Error('offline'));
    await expect(loadSeason('never_me', 2015)).rejects.toThrow('offline');
    expect(fetchJson).toHaveBeenCalledTimes(3);
    fetchJson.mockReset();
    fetchJson.mockResolvedValue(oneRace('2'));
    /* A failed season is not kept: the next call is a new request. */
    const season = await loadSeason('never_me', 2015);
    expect(season.rows[0].position).toBe('2');
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('asks for sprints only from the first season that had them, and only when wanted', async () => {
    fetchJson.mockResolvedValue(nothing);
    await loadSeason('sprintless', 2020);
    await loadSeason('with_sprints', 2021);
    await loadSeason('teammate', 2021, false);
    expect(fetchJson.mock.calls.map(([url]) => url)).toEqual([
      `${JOLPI}/2020/drivers/sprintless/results.json`,
      `${JOLPI}/2021/drivers/with_sprints/results.json`,
      `${JOLPI}/2021/drivers/with_sprints/sprint.json`,
      `${JOLPI}/2021/drivers/teammate/results.json`,
    ]);
  });

  it('counts a finish whose place the feed gives only as text', async () => {
    const textOnly = oneRace();
    delete textOnly.MRData.RaceTable.Races[0].Results[0].position;
    fetchJson.mockResolvedValue(textOnly);
    const season = await loadSeason('text_only', 2015);
    expect(season.rows[0].position).toBe('1');
  });

  it('keeps a season whose sprints fail: the column is missing, not the page', async () => {
    fetchJson.mockImplementation((url: string) => (url.endsWith('/sprint.json') ? Promise.reject(new Error('offline')) : Promise.resolve(oneRace())));
    const season = await loadSeason('half_loaded', 2021);
    expect(season.rows).toHaveLength(1);
    expect(season.sprints).toEqual([]);
  });

  it('finds a teammate by the constructor of that season', () => {
    const rows = [
      standing('alonso', 'Fernando', 'Alonso', 'renault', 'Renault'),
      standing('fisichella', 'Giancarlo', 'Fisichella', 'renault', 'Renault'),
      standing('massa', 'Felipe', 'Massa'),
    ];
    expect(teammateOf(rows, rows[0].Driver, 2015)?.Driver.driverId).toBe('fisichella');
    expect(teammateOf(rows, rows[2].Driver, 2015)).toBeNull();
  });
});
