import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_SEASON } from '../src/config';
import { pastDriverHref, pastDriverSeasons } from '../src/data/past-driver-seasons';
import { pastPortrait, pastPortraitOf } from '../src/data/past-portraits';
import { PAST_WINNERS } from '../src/data/past-winners';
import { FIRST_SEASON, seasonOptions } from '../src/data/seasons';
import { slugify } from '../src/data/slugs';
import { loadSeason, teammateOf } from '../src/pages/driver-season';
import { enteredDrivers, entryOf } from '../src/pages/driver-future';
import type { StandingRow } from '../src/pages/driver-core';

const ROOT = resolve(import.meta.dirname, '..');
const index = JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-driver-seasons.json'), 'utf8')) as
  { drivers: Array<{ slug: string; name: string; seasons: number[] }> };

const standing = (driverId: string, givenName: string, familyName: string, constructorId = 'ferrari', name = 'Ferrari'): StandingRow => ({
  position: '1', points: '0', wins: '0',
  Driver: { driverId, givenName, familyName },
  Constructors: [{ constructorId, name }],
});

describe('the past driver index', () => {
  it('covers every season before the one on show', () => {
    const seasons = [...new Set(index.drivers.flatMap((driver) => driver.seasons))].sort((a, b) => a - b);
    expect(seasons[0]).toBe(FIRST_SEASON);
    /* The season on show has one address per driver, written by the build from the grid, so it is
       not listed here; every finished season before it is. */
    expect(seasons).toEqual(Array.from({ length: SITE_SEASON - FIRST_SEASON }, (_, offset) => FIRST_SEASON + offset));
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

  it('gives every driver entered for the season on show the one page it has always had', () => {
    const teams = JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-team-seasons.json'), 'utf8')) as
      { pages: Array<{ season: number; drivers?: Array<{ givenName: string; familyName: string }> }> };
    const entered = teams.pages.filter((page) => page.season === SITE_SEASON).flatMap((page) => page.drivers ?? []);
    expect(entered.length).toBe(22);
    for (const driver of entered) {
      const full = `${driver.givenName} ${driver.familyName}`;
      /* The season on show has no year in its address, and is not listed in the index. */
      expect(pastDriverHref(full, SITE_SEASON)).toBeNull();
      expect(slugify(full)).toBeTruthy();
    }
    /* Nobody who is not on the entry list has an entry page either. */
    expect(entryOf('michael-schumacher', SITE_SEASON)).toBeNull();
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
    /* The season on show writes one page per driver from the grid, without a year in the address,
       so only the seasons before it are asked of the index. */
    const orphans = winners.filter(([season, fullName]) => season !== SITE_SEASON && !pastDriverHref(fullName, season));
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
  it('lists the seasons of that driver only, newest first', () => {
    const seasons = [...pastDriverSeasons('fernando-alonso'), SITE_SEASON].sort((a, b) => b - a);
    /* He is entered for the season on show, so its page is the newest he has. */
    expect(seasons[0]).toBe(SITE_SEASON);
    expect(seasons[1]).toBe(SITE_SEASON - 1);
    expect(seasons).not.toContain(2019);
    expect(new Set(seasons).size).toBe(seasons.length);
    /* Every season a page can switch to is a season the site offers somewhere. */
    for (const season of pastDriverSeasons('jenson-button')) expect(seasonOptions(SITE_SEASON + 1)).toContain(season);
    for (const season of pastDriverSeasons('fernando-alonso')) expect(seasonOptions(SITE_SEASON + 1)).toContain(season);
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
    /* A link to the team stays in the season the page is about. */
    expect(page).toContain("teamPages?.findTeamPageByConstructor(constructorId ?? '', year)");
    expect(page).not.toContain('profiles?.teamProfileHref');
    /* A season that has not started has no standings to read: it is drawn from the entry list,
       and the empty answer is not tried again. */
    expect(page).toContain('year > SITE_SEASON ? loadStandings(year) : withRetry(() => loadStandings(year))');
    expect(page).toContain("import('./driver-future')");
  });
});

describe('a driver page of a season that has not started', () => {
  it('reads the entry from the team index, with the teammate of the same team', () => {
    /* The season on show has not started: it is painted from the entry list until its first
       standings are published. */
    const entered = enteredDrivers(SITE_SEASON);
    expect(entered).toHaveLength(22);
    const gasly = entryOf('pierre-gasly', SITE_SEASON)!;
    expect(gasly.page.slug).toBe('alpine');
    expect(gasly.driver).toMatchObject({ driverId: 'gasly', givenName: 'Pierre', familyName: 'Gasly' });
    expect(entered.filter(({ page }) => page === gasly.page).map(({ driver }) => driver.familyName)).toEqual(['Gasly', 'Colapinto']);
    expect(entryOf('michael-schumacher', SITE_SEASON)).toBeNull();
  });

  it('keeps every link on the page in that season', () => {
    const future = readFileSync(resolve(ROOT, 'src/pages/driver-future.ts'), 'utf8');
    expect(future).toContain('teamPageHref(page)');
    expect(future).toContain('pastDriverHref(displayName(');
    expect(future).toContain('`/drivers?season=${year}`');
    expect(future).not.toContain('driverProfileHref');
    expect(future).not.toContain('/drivers/${slugify(');
  });
});

describe('a season of any year', () => {
  it('reads the results and sprints the site has baked for the season asked for', async () => {
    const page = readFileSync(resolve(ROOT, 'src/pages/driver-season.ts'), 'utf8');
    expect(page).toContain('loadSeason(driverId: string, season: number = SITE_SEASON, withSprints = true)');
    expect(page).toContain("import('../data/baked-seasons')");
    /* A season before sprints, and a driver who sat out two of its rounds. */
    const alonso = await loadSeason('alonso', 2015);
    expect(alonso.rows).toHaveLength(18);
    expect(alonso.sprints).toEqual([]);
    expect(alonso.round).toBe('19');
    expect(alonso.rows.map((row) => Number(row.round))).toEqual(Array.from({ length: 18 }, (_, index) => index + 2));
    /* A season with sprints, and a driver who raced every round of it. */
    const verstappen = await loadSeason('max_verstappen', 2021);
    expect(verstappen.rows).toHaveLength(22);
    expect(verstappen.sprints.map((row) => row.round)).toEqual(['10', '14', '19']);
    expect(verstappen.sprints[0]).toMatchObject({ round: '10', raceName: 'British Grand Prix', circuitId: 'silverstone', position: '1', grid: '2', points: '3' });
  });

  it('names the round of every finish, with the place, the grid and the points of it', async () => {
    const vettel = await loadSeason('vettel', 2015);
    expect(vettel.rows[0]).toEqual({
      round: '1', raceName: 'Australian Grand Prix', circuitId: 'albert_park', date: '2015-03-15',
      position: '3', positionText: '3', grid: '4', points: '15', status: 'Finished',
    });
  });

  it('keeps the place a retired car is listed at, and the letter the feed prints for it', async () => {
    const raikkonen = await loadSeason('raikkonen', 2015);
    expect(raikkonen.rows[0]).toMatchObject({ round: '1', position: '12', positionText: 'R', points: '0', status: 'Wheel' });
  });

  it('leaves the sprints out when they are not wanted', async () => {
    const without = await loadSeason('max_verstappen', 2021, false);
    expect(without.rows).toHaveLength(22);
    expect(without.sprints).toEqual([]);
  });

  it('calls a season the site has not baked a failure', async () => {
    await expect(loadSeason('max_verstappen', 2027)).rejects.toThrow('not baked');
    await expect(loadSeason('nobody', 2015)).resolves.toMatchObject({ rows: [], sprints: [], round: '0' });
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
