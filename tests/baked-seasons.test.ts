import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SITE_SEASON } from '../src/config';
import { BAKED_SEASONS, bakedCalendar, bakedResults, bakedRound, bakedSeason, isBaked } from '../src/data/baked-seasons';
import { seasonNumber } from '../src/data/driver-numbers';
import { PAST_SEASONS } from '../src/data/past-seasons';
import { FIRST_SEASON } from '../src/data/seasons';
import { slugify } from '../src/data/slugs';
import { loadStandings } from '../src/pages/driver-standings';
import { loadSeason as loadDriverSeason } from '../src/pages/driver-season';
import { loadSeason as loadCalendar } from '../src/pages/schedule-seasons';
import { loadTeamSeason } from '../src/pages/team-season';
import { loadConstructorStandings } from '../src/pages/team-view';

const ROOT = resolve(import.meta.dirname, '..');

/* Every past season the switchers offer, oldest first: each is baked in by scripts/bake-season.mjs.
   The season on show has not started, so it has no results to bake and the loop stops before it. */
const seasons = Array.from({ length: SITE_SEASON - FIRST_SEASON }, (_, index) => FIRST_SEASON + index);
const past = seasons;

describe('the seasons baked into the site', () => {
  it('are every season the switchers offer before the one on show', () => {
    expect([...BAKED_SEASONS]).toEqual(seasons);
    expect(seasons.every(isBaked)).toBe(true);
    expect(isBaked(SITE_SEASON)).toBe(false);
    expect(isBaked(SITE_SEASON + 1)).toBe(false);
    expect(isBaked(FIRST_SEASON - 1)).toBe(false);
  });

  it('answer for a season the site does not hold with nothing', async () => {
    expect(await bakedSeason(SITE_SEASON + 1)).toBeNull();
    expect(await bakedResults(SITE_SEASON + 1)).toBeNull();
    expect(await bakedRound(SITE_SEASON + 1, 1, 'results')).toBeNull();
    /* The season on show has a calendar file of its own, and needs none here. */
    expect(await bakedCalendar(SITE_SEASON)).toBeNull();
  });

  for (const season of seasons) {
    it(`adds up in ${season}: every total in the standings is the sum of the results it is baked from`, async () => {
      const [table, rows] = await Promise.all([bakedSeason(season), bakedResults(season)]);
      const all = [...rows!.results, ...rows!.sprints];
      const sum = (column: 1 | 2, key: string) => all.reduce((total, row) => total + (row[column] === key ? row[3] : 0), 0);
      for (const row of table!.drivers) expect(sum(1, row.Driver.driverId), row.Driver.driverId).toBeCloseTo(Number(row.points), 3);
      for (const row of table!.constructors) {
        /* Racing Point was docked 15 points in 2020; a driver's own total is never docked. */
        const docked = season === 2020 && row.Constructor.constructorId === 'racing_point' ? 15 : 0;
        expect(sum(2, row.Constructor.constructorId) - docked, row.Constructor.constructorId).toBeCloseTo(Number(row.points), 3);
      }
    });

    it(`names the winner of every round of ${season}, and knows every driver and team in its results`, async () => {
      const [table, rows] = await Promise.all([bakedSeason(season), bakedResults(season)]);
      expect(table!.season).toBe(season);
      expect(rows!.races.map((race) => race[0])).toEqual(Array.from({ length: table!.round }, (_, index) => index + 1));
      expect(table!.winners.map((winner) => winner.round)).toEqual(rows!.races.map((race) => race[0]));
      const driverIds = new Set(table!.drivers.map((row) => row.Driver.driverId));
      const constructorIds = new Set(table!.constructors.map((row) => row.Constructor.constructorId));
      for (const row of [...rows!.results, ...rows!.sprints, ...rows!.qualifying]) {
        expect(driverIds.has(row[1]), `${season} round ${row[0]}: ${row[1]}`).toBe(true);
        expect(constructorIds.has(row[2]), `${season} round ${row[0]}: ${row[2]}`).toBe(true);
      }
      for (const winner of table!.winners) {
        const top = rows!.results.find((row) => row[0] === winner.round && row[6] === '1');
        expect(top, `${season} round ${winner.round}`).toBeDefined();
        expect([top![1], top![2]]).toEqual([winner.Driver.driverId, winner.Constructor.constructorId]);
      }
      /* A car is listed at the place the feed lists it, and printed as the feed prints it: the
         place, or a letter for one the feed does not classify. */
      for (const row of [...rows!.results, ...rows!.sprints]) {
        expect(/^\d+$/.test(row[6]) ? row[6] === String(row[5]) : /^[A-Z]$/.test(row[6]), `${season} round ${row[0]}: ${row[6]}`).toBe(true);
      }
      for (const row of rows!.qualifying) {
        expect(row[3] === null || Number.isInteger(row[3]), `${season} round ${row[0]}`).toBe(true);
      }
    });
  }

  it('gives every past weekend the address of its Grand Prix page', async () => {
    /* A season the site keeps a calendar file for builds its pages from that file, so it is not
       listed in PAST_SEASONS; every older season is. */
    for (const season of past.filter((year) => !existsSync(resolve(ROOT, `src/data/schedule-${year}.ts`)))) {
      const races = (await bakedCalendar(season))!.MRData.RaceTable.Races;
      expect(races.map((race) => Number(race.round)), `${season} rounds`).toEqual(PAST_SEASONS[season].map((round) => round.round));
      for (const [index, race] of races.entries()) {
        const page = PAST_SEASONS[season][index];
        expect(slugify(race.raceName), `${season} round ${race.round}`).toBe(page.slug);
        expect(race.raceName).toBe(page.name);
        expect(race.Circuit.circuitId).toBe(page.circuitId);
      }
    }
  });

  it('holds a sprint exactly where a past season\'s calendar has one', async () => {
    const sprints: Record<number, number> = { 2021: 3, 2022: 3, 2023: 6, 2024: 6, 2025: 6, 2026: 6 };
    for (const season of past) {
      const [calendar, rows] = await Promise.all([bakedCalendar(season), bakedResults(season)]);
      const withSprint = calendar!.MRData.RaceTable.Races.filter((race) => race.Sprint).map((race) => Number(race.round));
      expect(withSprint, `${season} sprint rounds`).toHaveLength(sprints[season] ?? 0);
      expect([...new Set(rows!.sprints.map((row) => row[0]))], `${season}`).toEqual(withSprint);
    }
  });

  it('carries the number each driver raced under in a past season', async () => {
    for (const season of past) {
      const table = await bakedSeason(season);
      for (const row of table!.drivers) {
        const number = seasonNumber(season, row.Driver.driverId);
        if (number) expect(row.Driver.permanentNumber, `${season} ${row.Driver.driverId}`).toBe(number);
      }
    }
    /* The season on show has no feed results, so its numbers come from the hand-kept entry list. */
    expect(seasonNumber(SITE_SEASON, 'norris')).toBe('4');
    expect(seasonNumber(SITE_SEASON, 'max_verstappen')).toBe('3');
  });

  it('answers a page of any baked season without asking the feed', async () => {
    const fetch = vi.fn(() => { throw new Error('the feed was asked'); });
    vi.stubGlobal('fetch', fetch);
    try {
      for (const season of [2015, 2021, SITE_SEASON - 1]) {
        const [{ rows }, constructors, driver, team, calendar] = await Promise.all([
          loadStandings(season),
          loadConstructorStandings(season),
          loadDriverSeason('max_verstappen', season),
          loadTeamSeason(season === 2015 ? 'ferrari' : 'mclaren', season),
          loadCalendar(season),
        ]);
        expect(rows.length, `${season} drivers`).toBeGreaterThanOrEqual(20);
        expect(constructors.length, `${season} constructors`).toBeGreaterThanOrEqual(10);
        expect(driver.rows.length, `${season} driver rows`).toBeGreaterThanOrEqual(17);
        expect(team.races.length, `${season} team rounds`).toBeGreaterThanOrEqual(17);
        expect(calendar.events.length, `${season} weekends`).toBeGreaterThanOrEqual(17);
      }
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('hands a Grand Prix page the rows of a round in the shape the feed sends them', async () => {
    const race = await bakedRound(2021, 1, 'results');
    expect(race).toHaveLength(20);
    expect(race![0]).toMatchObject({
      position: '1', positionText: '1', grid: '2', points: '25', status: 'Finished', Time: { time: '1:32:03.897' },
      Driver: { driverId: 'hamilton', givenName: 'Lewis', familyName: 'Hamilton' },
      Constructor: { constructorId: 'mercedes', name: 'Mercedes' },
    });
    /* A car the feed does not classify keeps the place it is listed at and its letter. */
    expect(race!.at(-1)).toMatchObject({ position: '20', positionText: 'R', points: '0' });
    const sprint = await bakedRound(2021, 10, 'sprint');
    expect(sprint).toHaveLength(20);
    expect(sprint![0]).toMatchObject({
      position: '1', grid: '2', points: '3', Time: { time: '25:38.426' },
      Driver: { driverId: 'max_verstappen', familyName: 'Verstappen' },
      Constructor: { constructorId: 'red_bull', name: 'Red Bull' },
    });
    const qualifying = await bakedRound(2021, 1, 'qualifying');
    expect(qualifying![0]).toMatchObject({
      position: '1', Q1: '1:30.499', Q2: '1:30.318', Q3: '1:28.997',
      Driver: { driverId: 'max_verstappen', familyName: 'Verstappen' },
      Constructor: { constructorId: 'red_bull', name: 'Red Bull' },
    });
    /* A round without a sprint has no sprint rows. */
    expect(await bakedRound(2021, 2, 'sprint')).toEqual([]);
  });
});
