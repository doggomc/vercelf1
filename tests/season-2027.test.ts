import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SEASON_ROUNDS, SITE_SEASON } from '../src/config';
import { FEEDS_BY_SEASON, SPECIALS } from '../src/data/feeds';
import { schedule, SCHEDULE_SEASON } from '../src/data/schedule';
import { loadSchedules, scheduleFor, SEASONS } from '../src/data/schedules';
import type { RaceEvent } from '../src/data/schedule';
import { mergeRacingLap, parseRacingLapReplays } from '../src/lib/replays-feed';
import { SEASON_FLAGS } from '../src/data/season-flags';
import { circuitImageHref, grandPrixHref, grandPrixSlug, roundFlagCode } from '../src/pages/schedule-format';
import { DRIVER_PORTRAIT } from '../src/data/driver-portraits';
import { PORTRAIT_ALIAS, portraitWith } from '../src/data/portraits';

const ROOT = resolve(import.meta.dirname, '..');
let S: RaceEvent[] = [];
beforeAll(async () => { await loadSchedules(SEASONS); S = scheduleFor(2027); });

/* Race day of every round, from the FIA's 2027 calendar announcement of 16 September 2026. */
const RACE_DAYS: Array<[string, string]> = [
  ['bahrain', '2027-03-14'], ['saudi', '2027-03-21'], ['australia', '2027-04-04'], ['japan', '2027-04-11'], ['china', '2027-04-18'],
  ['miami', '2027-05-02'], ['canada', '2027-05-23'], ['monaco', '2027-06-06'], ['portugal', '2027-06-20'], ['britain', '2027-07-04'],
  ['austria', '2027-07-11'], ['belgium', '2027-07-25'], ['hungary', '2027-08-01'], ['italy', '2027-09-05'], ['spain', '2027-09-12'],
  ['azerbaijan', '2027-09-26'], ['turkey', '2027-10-03'], ['singapore', '2027-10-10'], ['usa', '2027-10-24'], ['mexico', '2027-10-31'],
  ['brazil', '2027-11-07'], ['lasvegas', '2027-11-20'], ['qatar', '2027-12-05'], ['abudhabi', '2027-12-12'],
];
const SPRINTS = ['bahrain', 'australia', 'japan', 'canada', 'monaco', 'britain', 'italy', 'brazil', 'qatar', 'abudhabi'];
/* Host flag of every round, in order: 2026 as raced, 2027 from the FIA's calendar announcement. */
const FLAGS: Record<number, string[]> = {
  2026: ['au','cn','jp','us','ca','mc','es','at','gb','be','hu','nl','it','es','az','my','sg','us','mx','br','us','qa','ae'],
  2027: ['bh','sa','au','jp','cn','us','ca','mc','pt','gb','at','be','hu','it','es','az','tr','sg','us','mx','br','us','qa','ae'],
};
const asset = (href: string) => resolve(ROOT, href.replace(/^\//, ''));

describe('2027 season', () => {
  /* The first test is a tripwire for the switch: it names the season the site shows. The last
     test then reports any blank left in the active season. */
  it('shows 2027: the config, the schedule and the pages agree', () => {
    expect(SEASONS).toEqual([2026, 2027]);
    expect(SEASONS).toContain(SITE_SEASON);
    expect(SITE_SEASON).toBe(2027);
    expect(SCHEDULE_SEASON).toBe(SITE_SEASON);
    expect(schedule).toEqual(scheduleFor(2027));
    // The pages must ship the active calendar alone, so schedule.ts names its file.
    expect(readFileSync(resolve(ROOT, 'src/data/schedule.ts'), 'utf8')).toContain(`./schedule-${SITE_SEASON}`);
    expect(readFileSync(resolve(ROOT, 'src/data/schedule.ts'), 'utf8')).not.toContain('./schedule-2026');
    expect(schedule).toHaveLength(24);
    expect(scheduleFor(2025)).toEqual([]);
  });

  it('keeps the 2026 calendar for the replay archive and past seasons', () => {
    expect(scheduleFor(2026)).toHaveLength(23);
    expect(SEASONS).toContain(2026);
  });

  it('has the official 24-round calendar with 10 sprint weekends', () => {
    expect(S).toHaveLength(24);
    expect(S.map(event => event.round)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(S.map(event => [event.slug, event.sessions.find(s => s.slug === 'race')?.start.slice(0, 10)])).toEqual(RACE_DAYS);
    expect(S.filter(event => event.sprint).map(event => event.slug)).toEqual(SPRINTS);
  });

  it('has ordered, finite session times, a time zone and a flag for every round', () => {
    for (const [index, event] of S.entries()) {
      expect(event.season).toBe(2027);
      expect(roundFlagCode(event.round, 2027)).toBe(FLAGS[2027][index]);
      new Intl.DateTimeFormat('en', { timeZone: event.tz }).format();
      let previous = 0;
      for (const session of event.sessions) {
        expect(session.start.startsWith('2027-')).toBe(true);
        expect(Number.isFinite(session.ts)).toBe(true);
        expect(session.ts).toBeGreaterThan(previous);
        previous = session.ts;
      }
      const slugs = event.sessions.map(session => session.slug);
      expect(slugs).toEqual(event.sprint
        ? ['fp1', 'sprint-qualifying', 'sprint', 'qualifying', 'race']
        : ['fp1', 'fp2', 'fp3', 'qualifying', 'race']);
      if (index > 0) expect(event.sessions[0].ts).toBeGreaterThan(S[index - 1].sessions[S[index - 1].sessions.length - 1].ts);
    }
  });

  it('keeps one flag per round in the small flag table', () => {
    for (const season of SEASONS) {
      expect(SEASON_FLAGS[season]).toEqual(FLAGS[season]);
      expect(SEASON_FLAGS[season]).toHaveLength(scheduleFor(season).length);
    }
  });

  it('gives every round its own grand-prix address and flag, and keeps 2026 as it was', () => {
    const S26 = scheduleFor(2026);
    expect(new Set(S.map(grandPrixSlug)).size).toBe(24);
    expect(grandPrixHref(S[0])).toBe('/grand-prix/2027/bahrain-grand-prix/');
    expect(grandPrixHref(S26[0])).toBe('/grand-prix/2026/australian-grand-prix/');
    expect(grandPrixHref(S26[15])).toBe('/grand-prix/2026/bahrain-grand-prix-in-malaysia/');
    expect(roundFlagCode(17, 2027)).toBe('tr');
    expect(roundFlagCode(16, 2026)).toBe('my');
    expect(circuitImageHref(S[0])).toBe('/assets/circuits/2027/1.webp');
    expect(circuitImageHref(S26[0])).toBe('/assets/circuits/1.webp');
  });

  it('accepts 2027 replays in the archive and keeps the 2026 ones', async () => {
    // The archive loads a season's calendar before it merges that season's sessions.
    await loadSchedules([2027, 2027, 2025]);
    expect(scheduleFor(2027)).toBe(S);
    expect(scheduleFor(2025)).toEqual([]);
    const feed = (year: number, round: number, id: string) => ({
      api: 'racinglap', version: 1,
      replays: [{ series: { key: 'f1' }, year, round, type: 'race', id, date: `${year}-03-14T11:00:00Z`, feeds: [{ name: 'International Feed', embed: `https://weellz.live/replay?id=${id}` }] }],
    });
    const items = parseRacingLapReplays(feed(2027, 1, 'y2027'));
    expect(items).toHaveLength(1);
    const merged = mergeRacingLap([], items);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ id: 'fullraces-2027-1', season: 2027, round: 1, title: 'Bahrain Grand Prix', circuit: 'Sakhir' });
    expect(merged[0].sessions[0].startsAt).toBe('2027-03-14T11:00:00Z');
    const old = mergeRacingLap([], parseRacingLapReplays(feed(2026, 1, 'y2026')));
    expect(old[0]).toMatchObject({ id: 'fullraces-2026-1', title: 'Australian Grand Prix' });
    expect(parseRacingLapReplays(feed(2024, 1, 'old'))).toEqual([]);
  });

  it('has a portrait for every driver of the 2027 grid, in the folder of the season on show', () => {
    /* The 2027 grid, by Jolpica driverId. The CDN holds a 2027 portrait for each (checked against
       its fallback silhouette on 2026-12-06); the map carries the team and code, the year is added. */
    const grid = ['antonelli', 'russell', 'leclerc', 'hamilton', 'norris', 'piastri', 'max_verstappen', 'hadjar',
      'lawson', 'arvid_lindblad', 'gasly', 'colapinto', 'bearman', 'rafael_camara', 'hulkenberg', 'bortoleto',
      'sainz', 'albon', 'alonso', 'stroll', 'perez', 'bottas'];
    for (const driverId of grid) {
      expect(DRIVER_PORTRAIT[PORTRAIT_ALIAS[driverId] ?? driverId], driverId).toMatch(/^[a-z0-9]+\/[a-z0-9]+$/);
    }
    expect(portraitWith(() => 'mercedes/georus01', 'russell', 320))
      .toContain(`common/f1/${SITE_SEASON}/mercedes/georus01/${SITE_SEASON}mercedesgeorus01right.webp`);
  });

  it('the active season has no blanks', () => {
    const blanks: string[] = [];
    /* The one accepted blank: weelo publishes its stream ids per season and has not published
       2027's. Until they arrive the cockpit draws its feeds from elsewhere; it must never fall
       back to 2026's ids, which name the wrong season. Delete this exemption when
       FEEDS_BY_SEASON[2027] is filled. */
    if (!SPECIALS.length && SITE_SEASON !== 2027) blanks.push(`FEEDS_BY_SEASON[${SITE_SEASON}] is empty`);
    if (SEASON_ROUNDS !== schedule.length) blanks.push(`SEASON_ROUNDS is ${SEASON_ROUNDS} but the ${SITE_SEASON} calendar has ${schedule.length} rounds`);
    const artDir = SITE_SEASON === 2026 ? '/assets/replay-circuits' : `/assets/replay-circuits/${SITE_SEASON}`;
    for (const event of schedule) {
      const flag = roundFlagCode(event.round, event.season);
      const hrefs = [`/assets/flags/${flag}-40.png`, `/assets/flags/vector/${flag}.svg`, circuitImageHref(event),
        ...[640, 960, 1440].map(size => `${artDir}/${event.round}-${size}.webp`)];
      for (const href of hrefs) {
        if (!existsSync(asset(href))) blanks.push(`missing ${href}`);
      }
    }
    const unique = [...new Set(blanks)];
    console.info(`active season ${SITE_SEASON}: ${unique.length ? `blanks — ${unique.join(', ')}` : 'no blanks'}`);
    expect(unique).toEqual([]);
  });

  it('reports what 2027 still needs, while it is not the active season', () => {
    expect(SPECIALS).toBe(FEEDS_BY_SEASON[SITE_SEASON]);
    if (SITE_SEASON === 2027) return;
    const vectorFlags = [...new Set(SEASON_FLAGS[2027])].filter(code => !existsSync(asset(`/assets/flags/vector/${code}.svg`)));
    const circuitArt = S.filter(event => !existsSync(asset(circuitImageHref(event)))).length;
    const replayArt = S.filter(event => [640, 960, 1440].some(size => !existsSync(asset(`/assets/replay-circuits/2027/${event.round}-${size}.webp`)))).length;
    console.info(`2027 blanks: ${FEEDS_BY_SEASON[2027].length} feeds, vector flags [${vectorFlags.join(', ')}], ${circuitArt} of 24 circuit images, ${replayArt} of 24 replay images`);
  });
});
