import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BAKED_SEASONS, bakedResults, bakedSeason } from '../src/data/baked-seasons';
import { driverDebut, DRIVER_DEBUTS } from '../src/data/driver-debuts';
import { FIRST_SEASON } from '../src/data/seasons';

const ROOT = resolve(import.meta.dirname, '..');
const index = JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-driver-seasons.json'), 'utf8')) as {
  drivers: Array<{ slug: string; name: string; seasons: number[] }>;
};

/** Jolpica's id for every driver of a baked season, by the name the site prints, and the first
 *  season the site holds a result for him in. */
async function driversOfTheSite(): Promise<{ idOf: Map<string, string>; firstSeason: Map<string, number> }> {
  const idOf = new Map<string, string>();
  const firstSeason = new Map<string, number>();
  for (const season of BAKED_SEASONS) {
    const [table, rows] = await Promise.all([bakedSeason(season), bakedResults(season)]);
    for (const row of table!.drivers) idOf.set(`${row.Driver.givenName} ${row.Driver.familyName}`, row.Driver.driverId);
    for (const row of [...rows!.results, ...rows!.sprints]) {
      if (!firstSeason.has(row[1])) firstSeason.set(row[1], season);
    }
  }
  return { idOf, firstSeason };
}

describe('the debut year of a driver', () => {
  it('is known for every driver the site has a page for', async () => {
    const { idOf } = await driversOfTheSite();
    for (const driver of index.drivers) {
      const id = idOf.get(driver.name);
      expect(id, driver.name).toBeDefined();
      expect(driverDebut(id!), `${driver.name} (${id})`).not.toBeNull();
    }
  });

  it('is never after the first season the site holds a result for him in', async () => {
    const { firstSeason } = await driversOfTheSite();
    for (const [id, debut] of Object.entries(DRIVER_DEBUTS)) {
      const first = firstSeason.get(id);
      expect(first, `${id} has a result in a baked season`).toBeDefined();
      expect(debut, `${id}`).toBeGreaterThanOrEqual(1950);
      expect(debut, `${id}`).toBeLessThanOrEqual(first!);
    }
  });

  it('knows a driver who was racing before the site begins, and one who came back after a gap', () => {
    expect(driverDebut('alonso')).toBe(2001);
    expect(driverDebut('kubica')).toBe(2006);
    expect(driverDebut('max_verstappen')).toBe(FIRST_SEASON);
    expect(driverDebut('norris')).toBe(2019);
    expect(driverDebut('nobody')).toBeNull();
  });

  it('is read from the site: a profile asks the feed for nothing', () => {
    const page = readFileSync(resolve(ROOT, 'src/pages/driver.ts'), 'utf8');
    expect(page).toContain("import('../data/driver-debuts')");
    expect(page).not.toContain('api.jolpi.ca');
  });
});
