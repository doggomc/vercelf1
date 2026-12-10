import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SITE_SEASON } from '../src/config';
import { seasonNumber } from '../src/data/driver-numbers';
import { FIRST_SEASON } from '../src/data/seasons';

describe('the number a driver raced under in a season', () => {
  it('is the one he carried that season, not the one the feed knows him by today', () => {
    /* Max Verstappen: 33 until he was champion, the champion's 1 while he was, then 3. */
    for (const season of [2015, 2018, 2021]) expect(seasonNumber(season, 'max_verstappen')).toBe('33');
    for (const season of [2022, 2023, 2024, 2025]) expect(seasonNumber(season, 'max_verstappen')).toBe('1');
    /* The season on show has not run yet, so its numbers are the entry list kept by hand. */
    expect(seasonNumber(SITE_SEASON, 'max_verstappen')).toBe('3');
    /* A few more who changed theirs. */
    expect(seasonNumber(2025, 'norris')).toBe('4');
    expect(seasonNumber(2019, 'norris')).toBe('4');
    expect(seasonNumber(2021, 'hamilton')).toBe('44');
    expect(seasonNumber(2022, 'hamilton')).toBe('44');
    expect(seasonNumber(2017, 'vettel')).toBe('5');
    expect(seasonNumber(2025, 'hamilton')).toBe('44');
    /* One-off numbers, and a driver who changed his during a season. */
    expect(seasonNumber(2015, 'merhi')).toBe('98');
    expect(seasonNumber(2015, 'rossi')).toBe('53');
    expect(seasonNumber(2016, 'haryanto')).toBe('88');
    expect(seasonNumber(2020, 'aitken')).toBe('89');
    expect(seasonNumber(2024, 'doohan')).toBe('61');
    expect(seasonNumber(2017, 'brendon_hartley')).toBe('28');
    expect(seasonNumber(2017, 'brendon_hartley', 'toro_rosso')).toBe('28');
  });

  it('knows the number he carried for each team when he changed teams during a season', () => {
    /* Oliver Bearman stood in for Ferrari with 38, then raced for Haas with 50. */
    expect(seasonNumber(2024, 'bearman')).toBe('50');
    expect(seasonNumber(2024, 'bearman', 'haas')).toBe('50');
    expect(seasonNumber(2024, 'bearman', 'ferrari')).toBe('38');
    /* A team he never drove for that season has none. */
    expect(seasonNumber(2024, 'bearman', 'mercedes')).toBe('50');
  });

  it('is known for a season that has not started only where the site has been told', () => {
    /* Lando Norris carried the champion's 1 in 2026; 2027 gives him his own number back. */
    expect(seasonNumber(2027, 'norris')).toBe('4');
    expect(seasonNumber(SITE_SEASON, 'norris')).toBe('4');
    /* A season beyond it is unknowable, and says so. */
    expect(seasonNumber(SITE_SEASON + 1, 'norris')).toBe('');
    expect(seasonNumber(2027, 'antonelli')).toBe('12');
    expect(seasonNumber(2027, 'nobody')).toBe('');
  });

  it('gives every driver entered for 2027 the number he raced under in 2026', () => {
    const index = JSON.parse(readFileSync('src/data/past-team-seasons.json', 'utf8')) as { pages: Array<{ season: number; drivers?: Array<{ driverId: string }> }> };
    const grid = JSON.parse(readFileSync('src/data/season-2026.json', 'utf8')) as { drivers: Array<{ Driver: { driverId: string; permanentNumber?: string } }> };
    const raced = Object.fromEntries(grid.drivers.map((row) => [row.Driver.driverId, row.Driver.permanentNumber ?? '']));
    const entered = index.pages.filter((page) => page.season === 2027).flatMap((page) => page.drivers ?? []);
    expect(entered).toHaveLength(22);
    for (const { driverId } of entered) {
      expect(seasonNumber(2027, driverId), driverId).toBe(driverId === 'norris' ? '4' : raced[driverId]);
    }
  });

  it('has one for every driver page of a finished season', () => {
    const index = JSON.parse(readFileSync('src/data/past-driver-seasons.json', 'utf8')) as { drivers: Array<{ seasons: number[] }> };
    const numbers = JSON.parse(readFileSync('src/data/driver-numbers.json', 'utf8')) as { seasons: Record<string, Record<string, string>> };
    for (let season = FIRST_SEASON; season < SITE_SEASON; season++) {
      const pages = index.drivers.filter((driver) => driver.seasons.includes(season)).length;
      expect(Object.keys(numbers.seasons[String(season)] ?? {}).length, `${season} season`).toBe(pages);
    }
    expect(Object.keys(numbers.seasons)).toHaveLength(SITE_SEASON - FIRST_SEASON);
  });
});
