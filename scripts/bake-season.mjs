#!/usr/bin/env node
/* Bake one season's results into the site, so its pages load without the API.
 *
 *   node scripts/bake-season.mjs 2026                read the season from Jolpica
 *   node scripts/bake-season.mjs 2021 --jolpica DIR  read saved answers instead
 *
 * Everything is read from Jolpica and written to up to three files in src/data:
 *
 *   season-<year>.json          the driver and constructor standings and the winner of every
 *                               round, trimmed to the fields the pages read
 *   season-<year>-results.json  the season's rounds, every race and sprint result, and every
 *                               qualifying time
 *   season-<year>-calendar.json the season's weekends — every session's start and its circuit —
 *                               for a season the site has no calendar file of its own for
 *
 * The first is what the Drivers, Teams, Schedule and Standings pages show; the second is what a
 * driver's page, a team's page and a Grand Prix page draw their tables from, and what the
 * standings page's points progression is drawn from; the third is what the Schedule page and a
 * Grand Prix page read a past season's weekends from. Every season from 2015 to the one on show
 * is baked, so no page of those seasons asks the API: re-run this when a season ends, then commit
 * the files.
 *
 * A row of the results file is a list, which keeps the file small:
 *
 *   races       [round, raceName, circuitId, date]
 *   results     [round, driverId, constructorId, points, grid, position, positionText, status, time]
 *   sprints     the same nine values, for a sprint
 *   qualifying  [round, driverId, constructorId, position, Q1, Q2, Q3]
 *
 * `position` is the place the feed lists the car in (a retired car keeps the place it is listed
 * at); `positionText` is what the feed prints for it ('7', or 'R', 'W', 'D', 'N', 'F'); `time` is
 * the finishing time or gap, empty for a car the feed gives none for.
 *
 * The number a driver carries in the standings is the one he raced under that season
 * (src/data/driver-numbers.json, written by scripts/driver-numbers.py from the same results), not
 * the one the feed's own record of him holds, which is the number he is known by today.
 *
 * With --jolpica DIR the season is read from DIR/<year>/ instead of the network. That directory
 * holds the feed's own answers: driverstandings.json, constructorstandings.json,
 * results-<offset>.json, sprint-<offset>.json, qualifying-<offset>.json and calendar.json
 * (https://api.jolpi.ca/ergast/f1/<year>/…; the feed answers at most 100 rows at a time, so a
 * season has several files, and a season with no sprints has none).
 *
 * The script stops rather than write a file that disagrees with itself: the winners must cover
 * every round of the standings, every round must be in the table of rounds, every driver and
 * constructor of a result must be in the standings, and every points total must be the sum of the
 * results it is baked from. */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE = 'https://api.jolpi.ca/ergast/f1';
const ROOT = resolve(import.meta.dirname, '..');
const [year, ...flags] = process.argv.slice(2);
const dumpFlag = flags.indexOf('--jolpica');
if (!/^\d{4}$/.test(year ?? '') || (dumpFlag >= 0 && !flags[dumpFlag + 1])) {
  console.error('usage: node scripts/bake-season.mjs <year> [--jolpica DIR]');
  process.exit(1);
}
const dumpDir = dumpFlag >= 0 ? resolve(flags[dumpFlag + 1], year) : null;

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** One request, retried when the feed answers that it is being asked too often (403 and 429) or
 *  that it is unwell (5xx), and when the connection drops. */
async function getJson(path) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(`${BASE}${path}`, { headers: { accept: 'application/json', 'user-agent': 'freef1-build' } });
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

/** The feed's saved answers of one kind, in offset order; null when reading from the network. */
function saved(kind) {
  if (!dumpDir) return null;
  return readdirSync(dumpDir)
    .filter((name) => new RegExp(`^${kind}-\\d+\\.json$`).test(name))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
    .map((name) => JSON.parse(readFileSync(resolve(dumpDir, name), 'utf8')));
}

/** One of the two standings, from the saved answer or from the feed. */
const standings = (name) => (dumpDir
  ? JSON.parse(readFileSync(resolve(dumpDir, `${name}.json`), 'utf8'))
  : getJson(`/${year}/${name}/?limit=100`));

const text = (value) => String(value ?? '');
const whole = (value) => /^\d+$/.test(text(value));
/* The place a car is listed at, and what the feed prints for it. A car the feed does not place
   (a qualifying row with no time at all) has none. */
const place = (row) => (whole(row.position) ? Number(row.position) : null);
const resultRow = (round, row) => [
  round,
  row.Driver?.driverId,
  row.Constructor?.constructorId,
  Number(row.points),
  Number(row.grid),
  place(row),
  text(row.positionText),
  text(row.status),
  row.Time?.time ?? '',
];
const KINDS = {
  results: { key: 'Results', row: resultRow },
  sprint: { key: 'SprintResults', row: resultRow },
  qualifying: { key: 'QualifyingResults', row: (round, row) => [round, row.Driver?.driverId, row.Constructor?.constructorId, place(row), text(row.Q1), text(row.Q2), text(row.Q3)] },
};

/** Every row of a season of one kind, one page at a time, and the table of its rounds. A race
 *  that straddles a page boundary comes back as two entries; the rows are what matter, so they
 *  are simply laid end to end and the round is recorded once. */
async function allRows(kind) {
  const { key, row: toRow } = KINDS[kind];
  const rows = [];
  const races = new Map();
  const problems = [];
  const add = (data) => {
    const table = data?.MRData?.RaceTable;
    const chunk = Array.isArray(table?.Races) ? table.Races : [];
    let count = 0;
    for (const race of chunk) {
      const round = Number(race.round);
      if (!Number.isInteger(round) || round < 1) throw new Error(`${year} ${kind}: a race without a round`);
      if (kind === 'results' && !races.has(round)) races.set(round, [round, text(race.raceName), text(race.Circuit?.circuitId), text(race.date)]);
      for (const result of race[key] ?? []) {
        const row = toRow(round, result);
        if (!row[1] || !row[2]) problems.push(`${kind} round ${round} has a row without a driver or a constructor`);
        if (kind === 'qualifying') {
          if (row[3] !== null && row[3] < 1) problems.push(`${kind} round ${round} has a place below 1`);
        } else {
          if (!Number.isFinite(row[3]) || !Number.isInteger(row[4]) || row[4] < 0 || !Number.isInteger(row[5]) || row[5] < 1 || !row[6]) {
            problems.push(`${kind} round ${round} has a row that is not a result: ${JSON.stringify(row)}`);
          }
        }
        rows.push(row);
        count += 1;
      }
    }
    return count;
  };
  const files = saved(kind);
  if (files) {
    if (!files.length && kind === 'results') throw new Error(`${dumpDir} holds no results-*.json`);
    for (const data of files) add(data);
  } else {
    let offset = 0;
    let total = Infinity;
    while (offset < total) {
      const data = await getJson(`/${year}/${kind}.json?limit=100&offset=${offset}`);
      total = Number(data?.MRData?.total);
      const count = add(data);
      if (!Number.isFinite(total)) throw new Error(`${year} ${kind}: the feed named no total`);
      if (total === 0) break;
      if (count === 0) throw new Error(`${year} ${kind}: the feed stopped at ${offset} of ${total} rows`);
      offset += count;
      await pause(1500);
    }
  }
  return { rows, races: [...races.values()].sort((a, b) => a[0] - b[0]), problems };
}

const standingsList = (data) => data?.MRData?.StandingsTable?.StandingsLists?.[0];
const pick = (source, keys) => Object.fromEntries(keys.filter((key) => source?.[key] != null).map((key) => [key, source[key]]));

const fetched = [];
for (const [index, load] of [
  () => standings('driverstandings'),
  () => standings('constructorstandings'),
  () => allRows('results'),
  () => allRows('sprint'),
  () => allRows('qualifying'),
].entries()) {
  fetched[index] = await load();
  if (!dumpDir) await pause(1500);
}
const [driverData, constructorData, raceRows, sprintRows, qualifyingRows] = fetched;
const { rows: results, races } = raceRows;
const { rows: sprints } = sprintRows;
const { rows: qualifying } = qualifyingRows;

const driverList = standingsList(driverData);
const constructorList = standingsList(constructorData);
const round = Number(driverList?.round);
if (!Number.isInteger(round) || round < 1) throw new Error(`${year}: the feed has no standings to bake`);
if (!Array.isArray(driverList?.DriverStandings) || !driverList.DriverStandings.length) throw new Error(`${year}: the driver standings are empty`);
if (!Array.isArray(constructorList?.ConstructorStandings) || !constructorList.ConstructorStandings.length) throw new Error(`${year}: the constructor standings are empty`);
if (Number(constructorList.round) !== round) throw new Error(`${year}: the two championships are at different rounds (${round} and ${constructorList.round})`);

/* The number each driver raced under, where the site knows it: every season but the one on show. */
const numbersFile = resolve(ROOT, 'src/data/driver-numbers.json');
const seasonNumbers = existsSync(numbersFile) ? JSON.parse(readFileSync(numbersFile, 'utf8')).seasons?.[String(year)] ?? null : null;

const drivers = driverList.DriverStandings.map((row) => {
  const number = seasonNumbers?.[row.Driver.driverId];
  return {
    position: row.position,
    ...(row.positionText && row.positionText !== row.position ? { positionText: row.positionText } : {}),
    points: row.points,
    wins: row.wins,
    Driver: {
      ...pick(row.Driver, ['driverId', 'givenName', 'familyName', 'permanentNumber', 'code', 'nationality', 'dateOfBirth']),
      ...(number ? { permanentNumber: number } : {}),
    },
    Constructors: (row.Constructors ?? []).map((team) => pick(team, ['constructorId', 'name'])),
  };
});
const constructors = constructorList.ConstructorStandings.map((row) => ({
  position: row.position,
  points: row.points,
  wins: row.wins,
  Constructor: pick(row.Constructor, ['constructorId', 'name']),
}));

/* The winner of each round, named as the standings name him and his team. */
const driverOf = new Map(drivers.map((row) => [row.Driver.driverId, row.Driver]));
const constructorOf = new Map(constructors.map((row) => [row.Constructor.constructorId, row.Constructor]));
const winners = [];
const problems = [...raceRows.problems, ...sprintRows.problems, ...qualifyingRows.problems];
for (let number = 1; number <= round; number++) {
  const top = results.find((row) => row[0] === number && row[6] === '1');
  const driver = top ? driverOf.get(top[1]) : null;
  const team = top ? constructorOf.get(top[2]) : null;
  if (!top) problems.push(`round ${number} has no winner`);
  else if (!driver || !team) problems.push(`round ${number} was won by ${top[1]} for ${top[2]}, who is in neither standings`);
  else winners.push({ round: number, Driver: pick(driver, ['driverId', 'givenName', 'familyName']), Constructor: pick(team, ['constructorId', 'name']) });
}

/* The baked files must agree with each other, or a page would show a table the results do not add up to. */
/* The points a driver (column 1) or a constructor (column 2) scored in a set of result rows. */
const sum = (rows, column, key) => rows.reduce((total, row) => total + (row[column] === key ? row[3] : 0), 0);
const near = (a, b) => Math.abs(a - b) < 0.001;
/* Points the FIA took off a constructor after the races: Racing Point was docked 15 in 2020 for
   its brake ducts. A driver's own total is never docked. */
const DEDUCTIONS = { 2020: { racing_point: 15 } };
if (races.length !== round || races.some((race, index) => race[0] !== index + 1)) {
  problems.push(`the table of rounds covers ${races.map((race) => race[0]).join(', ')}, not 1 to ${round}`);
}
if (races.some((race) => !race[1] || !race[2] || !race[3])) problems.push('a round has no name, circuit or date');
if (sprints.some((row) => !races.some((race) => race[0] === row[0])) || qualifying.some((row) => !races.some((race) => race[0] === row[0]))) {
  problems.push('a sprint or qualifying row is listed for a round the table of rounds does not have');
}
for (const row of [...results, ...sprints, ...qualifying]) {
  if (!driverOf.has(row[1])) problems.push(`a result names ${row[1]}, who is in no standings`);
  if (!constructorOf.has(row[2])) problems.push(`a result names ${row[2]}, which is in no standings`);
}
for (const row of drivers) {
  if (!near(Number(row.points), sum(results, 1, row.Driver.driverId) + sum(sprints, 1, row.Driver.driverId))) {
    problems.push(`${row.Driver.driverId} has ${row.points} points in the standings but ${sum(results, 1, row.Driver.driverId) + sum(sprints, 1, row.Driver.driverId)} in the results`);
  }
}
for (const row of constructors) {
  const id = row.Constructor.constructorId;
  const scored = sum(results, 2, id) + sum(sprints, 2, id) - (DEDUCTIONS[year]?.[id] ?? 0);
  if (!near(Number(row.points), scored)) {
    problems.push(`${id} has ${row.points} points in the standings but ${scored} in the results`);
  }
}
if (seasonNumbers) {
  const missing = drivers.filter((row) => !seasonNumbers[row.Driver.driverId]).map((row) => row.Driver.driverId);
  if (missing.length) problems.push(`no number for ${missing.join(', ')} — run scripts/driver-numbers.py for ${year} first`);
}
if (problems.length) {
  console.error(`${year} was not baked:\n - ${[...new Set(problems)].join('\n - ')}`);
  process.exit(1);
}

/* The weekends of a season, as the Schedule page and every Grand Prix page of that season read
   them instead of asking the feed. The season on show reads its own calendar file instead, so a
   bake of it skips this; a season that has finished keeps one here even if it once had a file. */
let calendarRounds = 0;
const siteSeason = Number((readFileSync(resolve(ROOT, 'src/config.ts'), 'utf8').match(/SITE_SEASON(?:\s*:\s*number)?\s*=\s*(\d{4})/) ?? [])[1]);
if (Number(year) !== siteSeason) {
  const data = dumpDir
    ? JSON.parse(readFileSync(resolve(dumpDir, 'calendar.json'), 'utf8'))
    : await getJson(`/${year}.json?limit=100`);
  const weekends = data?.MRData?.RaceTable?.Races;
  if (!Array.isArray(weekends) || !weekends.length) throw new Error(`${year}: the feed has no calendar to bake`);
  const session = (value) => (value?.date ? pick(value, ['date', 'time']) : undefined);
  const trimmed = weekends.map((race) => ({
    round: race.round,
    raceName: race.raceName,
    date: race.date,
    ...pick(race, ['time']),
    Circuit: {
      ...pick(race.Circuit, ['circuitId', 'circuitName']),
      Location: pick(race.Circuit?.Location, ['lat', 'long', 'locality', 'country']),
    },
    ...Object.fromEntries(['FirstPractice', 'SecondPractice', 'ThirdPractice', 'Qualifying', 'SprintQualifying', 'Sprint']
      .map((key) => [key, session(race[key])]).filter(([, value]) => value)),
  }));
  if (trimmed.some((race, index) => Number(race.round) !== index + 1 || !race.raceName || !race.date)) {
    throw new Error(`${year}: the calendar is not a round-by-round list of named, dated races`);
  }
  const lines = (rows) => rows.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
  writeFileSync(
    resolve(ROOT, `src/data/season-${year}-calendar.json`),
    `{\n  "MRData": {\n    "RaceTable": {\n      "Races": [\n${lines(trimmed)}\n      ]\n    }\n  }\n}\n`,
  );
  calendarRounds = trimmed.length;
}

const season = { season: Number(year), round, bakedAt: new Date().toISOString().slice(0, 10), drivers, constructors, winners };
/* One row per line: a diff of a re-bake shows the rows that changed. */
const lines = (rows) => rows.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
writeFileSync(resolve(ROOT, `src/data/season-${year}.json`), `${JSON.stringify(season, null, 2)}\n`);
writeFileSync(
  resolve(ROOT, `src/data/season-${year}-results.json`),
  `{\n  "races": [\n${lines(races)}\n  ],\n  "results": [\n${lines(results)}\n  ],\n  "sprints": [\n${lines(sprints)}\n  ],\n  "qualifying": [\n${lines(qualifying)}\n  ]\n}\n`,
);
console.log(`baked ${year}: round ${round}, ${drivers.length} drivers, ${constructors.length} constructors, ${winners.length} winners, ${races.length} rounds, ${results.length} race results, ${sprints.length} sprint results, ${qualifying.length} qualifying rows${calendarRounds ? `, ${calendarRounds} weekends` : ''}`);
