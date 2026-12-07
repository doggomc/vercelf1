import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_SEASON } from '../src/config';
import { pastDriverHref, pastDriverSeasons } from '../src/data/past-driver-seasons';
import { PAST_WINNERS } from '../src/data/past-winners';
import { FIRST_SEASON, seasonOptions } from '../src/data/seasons';
import { slugify } from '../src/data/slugs';
import { teammateOf } from '../src/pages/driver-season';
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
    expect(pastDriverSeasons('fernando-alonso')).toContain(2006);
    expect(pastDriverSeasons('michael-schumacher')).toEqual([2006, 2010, 2011, 2012]);
    expect(pastDriverSeasons('max-verstappen')).not.toContain(2006);
    expect(pastDriverSeasons('nobody-at-all')).toEqual([]);
  });

  it('links a driver to his page for that season and to nothing else', () => {
    expect(pastDriverHref('Fernando Alonso', 2006)).toBe('/drivers/fernando-alonso/2006/');
    expect(pastDriverHref('Fernando Alonso', 2019)).toBeNull(); /* he did not race that year */
    expect(pastDriverHref('Michael Schumacher', 2013)).toBeNull();
    expect(pastDriverHref('Max Verstappen', 2015)).toBe('/drivers/max-verstappen/2015/');
    expect(pastDriverHref('Nyck de Vries', 2022)).toBe('/drivers/nyck-de-vries/2022/');
    /* The recorded winners name him with the suffix the standings leave out. */
    expect(pastDriverHref('Carlos Sainz Jr.', 2022)).toBe('/drivers/carlos-sainz/2022/');
    expect(pastDriverHref('Carlos Sainz Jr.', 2006)).toBeNull(); /* he did not race that year */
  });

  it('has a page for every winner the schedule records, in the season he won', () => {
    const winners = Object.entries(PAST_WINNERS).flatMap(([season, rows]) => rows.map(([, fullName]) => [Number(season), fullName] as const));
    expect(winners.length).toBeGreaterThan(390);
    const orphans = winners.filter(([season, fullName]) => !pastDriverHref(fullName, season));
    expect(orphans).toEqual([]);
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
    expect(seasons[0]).toBe(2006);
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
  });
});

describe('a season of any year', () => {
  it('reads results and sprints of the season asked for', () => {
    const page = readFileSync(resolve(ROOT, 'src/pages/driver-season.ts'), 'utf8');
    expect(page).toContain('loadSeason(driverId: string, season: number = SITE_SEASON)');
    expect(page).toContain('`${JOLPI}/${season}/drivers/${driverId}/results.json`');
    expect(page).toContain('`${JOLPI}/${season}/drivers/${driverId}/sprint.json`');
  });

  it('finds a teammate by the constructor of that season', () => {
    const rows = [
      standing('alonso', 'Fernando', 'Alonso', 'renault', 'Renault'),
      standing('fisichella', 'Giancarlo', 'Fisichella', 'renault', 'Renault'),
      standing('massa', 'Felipe', 'Massa'),
    ];
    expect(teammateOf(rows, rows[0].Driver, 2006)?.Driver.driverId).toBe('fisichella');
    expect(teammateOf(rows, rows[2].Driver, 2006)).toBeNull();
  });
});
