import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_SEASON } from '../src/config';
import { PAST_CAR_CREDITS, PAST_DRIVER_CREDITS } from '../src/data/past-photo-credits';
import { PAST_CAR, PAST_DRIVER_PHOTO, pastDriverPhoto } from '../src/data/past-photos';
import { PAST_CAR_CDN } from '../src/data/past-cars-2026';
import { pastCar } from '../src/data/past-car';
import { FIRST_SEASON } from '../src/data/seasons';

const ROOT = resolve(import.meta.dirname, '..');
const file = (src: string) => resolve(ROOT, `.${src}`);

describe('past-season photographs', () => {
  it('names a file for a driver and nothing for one it does not know', () => {
    expect(pastDriverPhoto('alonso')).toBe('/assets/past-drivers/alonso.webp');
    expect(pastDriverPhoto('max_verstappen')).toBe('/assets/past-drivers/max_verstappen.webp');
    expect(pastDriverPhoto('nobody')).toBeNull();
    expect(pastDriverPhoto(null)).toBeNull();
    expect(pastDriverPhoto(undefined)).toBeNull();
  });

  it('finds a car under every id its team raced under', () => {
    expect(pastCar(2015, 'manor')).toEqual(pastCar(2015, 'marussia'));
    expect(pastCar(2015, 'manor')?.src).toBe('/assets/past-cars/2015/marussia.webp');
    expect(pastCar(2021, 'alfa')).toEqual(pastCar(2021, 'alfa_romeo'));
    expect(pastCar(2015, 'ferrari')?.chassis).toBe('Ferrari SF15-T');
    expect(pastCar(2015, 'nobody')).toBeNull();
    expect(pastCar(1999, 'ferrari')).toBeNull();
    /* The site offers no season before 2015, so there is no car for one. */
    expect(pastCar(2014, 'ferrari')).toBeNull();
    expect(pastCar(2015, null)).toBeNull();
  });

  it('publishes every photograph it names', () => {
    for (const id of Object.keys(PAST_DRIVER_PHOTO)) {
      expect(existsSync(file(`/assets/past-drivers/${id}.webp`)), id).toBe(true);
    }
    for (const [season, cars] of Object.entries(PAST_CAR)) {
      for (const [, name] of Object.values(cars)) {
        expect(existsSync(file(`/assets/past-cars/${season}/${name}.webp`)), `${season}/${name}`).toBe(true);
      }
    }
  });

  it('gives every season the switcher offers a picture of its cars', () => {
    /* Photographs for every season up to 2025, and the library's renders for 2026, the newest
       finished season, where the site has no photograph to credit. Whichever way, every season
       the switcher offers has a car to show for every constructor on its grid. */
    const seasons = Array.from({ length: SITE_SEASON - FIRST_SEASON }, (_, index) => FIRST_SEASON + index);
    expect(Object.keys(PAST_CAR).map(Number).sort((a, b) => a - b)).toEqual(seasons.filter((season) => !(season in PAST_CAR_CDN)));
    for (const cars of Object.values(PAST_CAR)) expect(Object.keys(cars).length).toBeGreaterThanOrEqual(10);
    const index = JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-team-seasons.json'), 'utf8')) as
      { pages: Array<{ season: number; constructorId: string; cdn?: string }> };
    for (const page of index.pages.filter((page) => page.season >= FIRST_SEASON && page.season < SITE_SEASON)) {
      expect(pastCar(page.season, page.constructorId), `${page.season} ${page.constructorId}`).not.toBeNull();
    }
  });

  it('credits every photograph', () => {
    expect(PAST_DRIVER_CREDITS).toHaveLength(Object.keys(PAST_DRIVER_PHOTO).length);
    const cars = new Set(Object.entries(PAST_CAR)
      .flatMap(([season, team]) => Object.values(team).map(([, name]) => `${season}/${name}`)));
    expect(PAST_CAR_CREDITS).toHaveLength(cars.size);
    for (const credit of [...PAST_DRIVER_CREDITS, ...PAST_CAR_CREDITS]) {
      expect(credit.label.length).toBeGreaterThan(0);
      expect(credit.author.length).toBeGreaterThan(0);
      expect(credit.licence.length).toBeGreaterThan(0);
      expect(credit.source).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      if (credit.licenceUrl) expect(credit.licenceUrl).toMatch(/^https:\/\//);
    }
  });
});
