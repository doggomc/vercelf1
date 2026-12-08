#!/usr/bin/env node
/* Bake one season's results into the site, so its pages load without the API.
 *
 *   node scripts/bake-season.mjs 2026
 *
 * Everything is read from Jolpica and written to two files:
 *
 *   src/data/season-<year>.json          the driver and constructor standings and the winner of
 *                                        every round, trimmed to the fields the pages read
 *   src/data/season-<year>-results.json  every classified race and sprint result, as
 *                                        [round, driverId, constructorId, points]
 *
 * The first is what the Drivers, Teams, Schedule and Standings pages show; the second is what the
 * standings page's points progression is drawn from. Re-run it to refresh a season that is still
 * running, then commit both files. The script stops rather than write a file that disagrees with
 * itself: the winners must cover every round of the standings, and every points total must be the
 * sum of the results it is baked from. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE = 'https://api.jolpi.ca/ergast/f1';
const ROOT = resolve(import.meta.dirname, '..');
const year = process.argv[2];
if (!/^\d{4}$/.test(year ?? '')) {
  console.error('usage: node scripts/bake-season.mjs <year>');
  process.exit(1);
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** One request, retried when the feed answers that it is being asked too often (403 and 429) or
 *  that it is unwell (5xx), and when the connection drops. */
async function getJson(path) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(`${BASE}${path}`, { headers: { accept: 'application/json' } });
      if (response.status === 403 || response.status === 429 || response.status >= 500) {
        throw Object.assign(new Error(`HTTP ${response.status} for ${path}`), { retry: Number(response.headers.get('retry-after')) || 0 });
      }
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
      return await response.json();
    } catch (error) {
      const transient = error.retry !== undefined || /fetch|network|timeout/i.test(String(error?.cause ?? error));
      if (attempt >= 6 || !transient) throw error;
      await pause(Math.max(3, error.retry ?? 0) * 1000 + attempt * 3000);
    }
  }
}

/** Every result row of a season, one page at a time. A race that straddles a page boundary comes
 *  back as two entries; the rows are what matter, so they are simply laid end to end. */
async function allResults(kind) {
  const rows = [];
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const data = await getJson(`/${year}/${kind}.json?limit=100&offset=${offset}`);
    const table = data?.MRData?.RaceTable;
    total = Number(data?.MRData?.total);
    const chunk = Array.isArray(table?.Races) ? table.Races : [];
    const count = chunk.reduce((sum, race) => sum + (race.Results ?? race.SprintResults ?? []).length, 0);
    if (!Number.isFinite(total) || count === 0) throw new Error(`${year} ${kind}: the feed stopped at ${offset} of ${total} rows`);
    for (const race of chunk) {
      for (const result of race.Results ?? race.SprintResults ?? []) {
        rows.push([Number(race.round), result.Driver?.driverId, result.Constructor?.constructorId, Number(result.points)]);
      }
    }
    offset += count;
    await pause(1500);
  }
  return rows;
}

const standingsList = (data) => data?.MRData?.StandingsTable?.StandingsLists?.[0];
const pick = (source, keys) => Object.fromEntries(keys.filter((key) => source?.[key] != null).map((key) => [key, source[key]]));

const fetched = [];
for (const [index, load] of [
  () => getJson(`/${year}/driverstandings/?limit=100`),
  () => getJson(`/${year}/constructorstandings/?limit=100`),
  () => getJson(`/${year}/results/1.json?limit=100`),
  () => allResults('results'),
  () => allResults('sprint'),
].entries()) {
  fetched[index] = await load();
  await pause(1500);
}
const [driverData, constructorData, winnerData, results, sprints] = fetched;

const driverList = standingsList(driverData);
const constructorList = standingsList(constructorData);
const round = Number(driverList?.round);
if (!Number.isInteger(round) || round < 1) throw new Error(`${year}: the feed has no standings to bake`);
if (!Array.isArray(driverList?.DriverStandings) || !driverList.DriverStandings.length) throw new Error(`${year}: the driver standings are empty`);
if (!Array.isArray(constructorList?.ConstructorStandings) || !constructorList.ConstructorStandings.length) throw new Error(`${year}: the constructor standings are empty`);
if (Number(constructorList.round) !== round) throw new Error(`${year}: the two championships are at different rounds (${round} and ${constructorList.round})`);

const drivers = driverList.DriverStandings.map((row) => ({
  position: row.position,
  ...(row.positionText && row.positionText !== row.position ? { positionText: row.positionText } : {}),
  points: row.points,
  wins: row.wins,
  Driver: pick(row.Driver, ['driverId', 'givenName', 'familyName', 'permanentNumber', 'code', 'nationality']),
  Constructors: (row.Constructors ?? []).map((team) => pick(team, ['constructorId', 'name'])),
}));
const constructors = constructorList.ConstructorStandings.map((row) => ({
  position: row.position,
  points: row.points,
  wins: row.wins,
  Constructor: pick(row.Constructor, ['constructorId', 'name']),
}));
const winners = (winnerData?.MRData?.RaceTable?.Races ?? []).map((race) => {
  const top = race.Results?.[0];
  if (!top?.Driver) throw new Error(`${year} round ${race.round}: no winner`);
  return { round: Number(race.round), Driver: pick(top.Driver, ['driverId', 'givenName', 'familyName']), Constructor: pick(top.Constructor, ['constructorId', 'name']) };
}).sort((a, b) => a.round - b.round);

/* The baked files must agree with each other, or a page would show a table the results do not add up to. */
/* The points a driver (column 1) or a constructor (column 2) scored in a set of result rows. */
const sum = (rows, column, key) => rows.reduce((total, row) => total + (row[column] === key ? row[3] : 0), 0);
const near = (a, b) => Math.abs(a - b) < 0.001;
const problems = [];
if (winners.length !== round || winners.some((winner, index) => winner.round !== index + 1)) {
  problems.push(`the winners cover rounds ${winners.map((winner) => winner.round).join(', ')}, not 1 to ${round}`);
}
for (const row of drivers) {
  if (!near(Number(row.points), sum(results, 1, row.Driver.driverId) + sum(sprints, 1, row.Driver.driverId))) {
    problems.push(`${row.Driver.driverId} has ${row.points} points in the standings but ${sum(results, 1, row.Driver.driverId) + sum(sprints, 1, row.Driver.driverId)} in the results`);
  }
}
for (const row of constructors) {
  if (!near(Number(row.points), sum(results, 2, row.Constructor.constructorId) + sum(sprints, 2, row.Constructor.constructorId))) {
    problems.push(`${row.Constructor.constructorId} has ${row.points} points in the standings but ${sum(results, 2, row.Constructor.constructorId) + sum(sprints, 2, row.Constructor.constructorId)} in the results`);
  }
}
if (problems.length) {
  console.error(`${year} was not baked:\n - ${problems.join('\n - ')}`);
  process.exit(1);
}

const calendar = resolve(ROOT, `src/data/schedule-${year}.ts`);
const rounds = readFileSync(calendar, 'utf8').match(/\{round:[1-9]\d*,/g)?.length;
if (rounds && rounds !== round) console.warn(`note: the feed has ${round} rounds and src/data/schedule-${year}.ts has ${rounds}`);

const season = { season: Number(year), round, bakedAt: new Date().toISOString().slice(0, 10), drivers, constructors, winners };
/* One result per line: a diff of a re-bake shows the rows that changed. */
const lines = (rows) => rows.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
writeFileSync(resolve(ROOT, `src/data/season-${year}.json`), `${JSON.stringify(season, null, 2)}\n`);
writeFileSync(resolve(ROOT, `src/data/season-${year}-results.json`), `{\n  "results": [\n${lines(results)}\n  ],\n  "sprints": [\n${lines(sprints)}\n  ]\n}\n`);
console.log(`baked ${year}: round ${round}, ${drivers.length} drivers, ${constructors.length} constructors, ${winners.length} winners, ${results.length} race results, ${sprints.length} sprint results`);
