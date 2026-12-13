import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { JOLPI, SITE_SEASON } from '../src/config';
import { PAST_SESSION_TIMES } from '../src/data/past-session-times';
import { FIRST_SEASON, loadSeason, seasonOptions, seasonView, type ApiSeason, type SeasonView } from '../src/pages/schedule-seasons';

/* Three weekends exactly as Jolpica returns them: 2015, when practice and qualifying carry a date
   and no start time; 2021, a sprint weekend also without times; 2025, a sprint weekend with them. */
const BAHRAIN_2015 = {
  season: '2015', round: '3', raceName: 'Bahrain Grand Prix', date: '2015-04-19', time: '15:00:00Z',
  Circuit: { circuitId: 'bahrain', circuitName: 'Bahrain International Circuit', Location: { locality: 'Sakhir', country: 'Bahrain' } },
  FirstPractice: { date: '2015-04-17' }, SecondPractice: { date: '2015-04-17' },
  ThirdPractice: { date: '2015-04-18' }, Qualifying: { date: '2015-04-18' },
};
const BRITAIN_2021 = {
  season: '2021', round: '10', raceName: 'British Grand Prix', date: '2021-07-18', time: '14:00:00Z',
  Circuit: { circuitId: 'silverstone', circuitName: 'Silverstone Circuit', Location: { locality: 'Silverstone', country: 'UK' } },
  FirstPractice: { date: '2021-07-16' }, SecondPractice: { date: '2021-07-17' },
  Qualifying: { date: '2021-07-16' }, Sprint: { date: '2021-07-17' },
};
const IMOLA_2020 = {
  season: '2020', round: '13', raceName: 'Emilia Romagna Grand Prix', date: '2020-11-01', time: '12:10:00Z',
  Circuit: { circuitId: 'imola', circuitName: 'Autodromo Enzo e Dino Ferrari', Location: { locality: 'Imola', country: 'Italy' } },
  FirstPractice: { date: '2020-10-30' }, SecondPractice: { date: '2020-10-30' },
  ThirdPractice: { date: '2020-10-31' }, Qualifying: { date: '2020-10-31' },
};
const CHINA_2025 = {
  season: '2025', round: '2', raceName: 'Chinese Grand Prix', date: '2025-03-23', time: '07:00:00Z',
  Circuit: { circuitId: 'shanghai', circuitName: 'Shanghai International Circuit', Location: { locality: 'Shanghai', country: 'China' } },
  FirstPractice: { date: '2025-03-21', time: '03:30:00Z' }, Qualifying: { date: '2025-03-22', time: '07:00:00Z' },
  Sprint: { date: '2025-03-22', time: '03:00:00Z' }, SprintQualifying: { date: '2025-03-21', time: '07:30:00Z' },
};
const season = (races: unknown[]): ApiSeason => ({ MRData: { RaceTable: { Races: races } } }) as ApiSeason;
const at = (iso: string) => Date.parse(iso);
type Row = [number, string, string, string, string, boolean, Array<[string, string, string, number]>];
const shape = (view: SeasonView): Row[] =>
  view.events.map(event => [event.round, event.name, event.circuit, event.locality, event.country, event.sprint,
    event.sessions.map(session => [session.slug, session.name, session.start, session.ts])]);

describe('seasons offered by the switcher', () => {
  it('runs from the season on show back to 2015, newest first', () => {
    const options = seasonOptions();
    expect(options[0]).toBe(SITE_SEASON);
    expect(options[options.length - 1]).toBe(FIRST_SEASON);
    expect(options).toEqual(Array.from({ length: SITE_SEASON - FIRST_SEASON + 1 }, (_, index) => SITE_SEASON - index));
    // 2026 on show: 12 seasons. After the switch to 2027 the same floor gives 13.
    expect(options).toHaveLength(SITE_SEASON === 2026 ? 12 : SITE_SEASON - FIRST_SEASON + 1);
    expect(seasonOptions(2027)).toHaveLength(13);
    expect(seasonOptions(2027).at(-1)).toBe(FIRST_SEASON);
    expect(seasonOptions(2015)).toEqual([2015]);
  });
});

describe('a past season from Jolpica', () => {
  it('keeps a session that has a date but no time on that date, and the race on its start time', () => {
    const view = seasonView(2015, season([BAHRAIN_2015]));
    expect(shape(view)).toEqual([[3, 'Bahrain Grand Prix', 'Bahrain International Circuit', 'Sakhir', 'Bahrain', false, [
      ['fp1', 'Practice 1', '2015-04-17', at('2015-04-17T00:00:00Z')],
      ['fp2', 'Practice 2', '2015-04-17', at('2015-04-17T00:00:00Z')],
      ['fp3', 'Practice 3', '2015-04-18', at('2015-04-18T00:00:00Z')],
      ['qualifying', 'Qualifying', '2015-04-18', at('2015-04-18T00:00:00Z')],
      ['race', 'Race', '2015-04-19T15:00:00Z', at('2015-04-19T15:00:00Z')],
    ]]]);
    expect(view.season).toBe(2015);
    expect(view.events[0].season).toBe(2015);
    expect(view.flags).toEqual(['bh']);
  });

  it('lays a sprint weekend out in the order it runs, whatever the era', () => {
    // 2021: practice, qualifying on the Friday, then practice and the sprint on the Saturday.
    expect(shape(seasonView(2021, season([BRITAIN_2021])))[0][6].map(session => session[0]))
      .toEqual(['fp1', 'qualifying', 'fp2', 'sprint', 'race']);
    expect(seasonView(2021, season([BRITAIN_2021])).events[0].sprint).toBe(true);
    expect(seasonView(2021, season([BRITAIN_2021])).flags).toEqual(['gb']);
    // 2025: sprint qualifying on the Friday, the sprint on Saturday morning, qualifying after it.
    const view = seasonView(2025, season([CHINA_2025]));
    expect(shape(view)[0][6]).toEqual([
      ['fp1', 'Practice 1', '2025-03-21T03:30:00Z', at('2025-03-21T03:30:00Z')],
      ['sprint-qualifying', 'Sprint Qualifying', '2025-03-21T07:30:00Z', at('2025-03-21T07:30:00Z')],
      ['sprint', 'Sprint', '2025-03-22T03:00:00Z', at('2025-03-22T03:00:00Z')],
      ['qualifying', 'Qualifying', '2025-03-22T07:00:00Z', at('2025-03-22T07:00:00Z')],
      ['race', 'Race', '2025-03-23T07:00:00Z', at('2025-03-23T07:00:00Z')],
    ]);
    expect(view.flags).toEqual(['cn']);
  });

  it('puts the rounds in order, and gives no flag to a country it does not know', () => {
    const view = seasonView(2015, season([
      { ...BAHRAIN_2015, round: '3', Circuit: { circuitName: 'Somewhere', Location: { locality: 'Nowhere', country: 'Atlantis' } } },
      { ...BAHRAIN_2015, round: '1' },
      { ...BAHRAIN_2015, round: '2', raceName: 'Australian Grand Prix' },
    ]));
    expect(view.events.map(event => event.round)).toEqual([1, 2, 3]);
    expect(view.flags).toEqual(['bh', 'bh', '']);
  });

  it('keeps the circuit key and coordinates of a round, for its thumbnail and its weather', () => {
    const located = seasonView(2015, season([{ ...BAHRAIN_2015, Circuit: { circuitId: 'bahrain', circuitName: 'Bahrain International Circuit', Location: { lat: '26.0325', long: '50.5106', locality: 'Sakhir', country: 'Bahrain' } } }])).events[0];
    expect([located.circuitId, located.lat, located.long]).toEqual(['bahrain', 26.0325, 50.5106]);
    const bare = seasonView(2015, season([{ ...BAHRAIN_2015, Circuit: { circuitName: 'Somewhere', Location: { locality: 'Nowhere', country: 'Atlantis' } } }])).events[0];
    expect(bare.circuitId).toBe('');
    expect(Number.isFinite(bare.lat) && Number.isFinite(bare.long)).toBe(false);
  });

  it('gives 2018-2021 the exact session times from the committed table', async () => {
    /* 2021 Britain: Jolpica has dates only, the table has the clocks; the order on the page follows
       the real weekend (qualifying on the Friday, the sprint on the Saturday). */
    const britain = (await loadSeason(2021)).events[9];
    expect(britain.sessions.map(session => [session.slug, session.start])).toEqual([
      ['fp1', '2021-07-16T13:30:00Z'], ['qualifying', '2021-07-16T17:00:00Z'],
      ['fp2', '2021-07-17T11:00:00Z'], ['sprint', '2021-07-17T15:30:00Z'], ['race', '2021-07-18T14:00:00Z'],
    ]);
    expect(britain.sessions.every(session => Number.isFinite(session.ts) && session.start.endsWith('Z'))).toBe(true);

    /* Imola 2020: Jolpica lists three practice sessions, the weekend had one; a null drops a session. */
    const imola = (await loadSeason(2020)).events[12];
    expect(imola.sessions.map(session => [session.slug, session.name, session.start])).toEqual([
      ['fp1', 'Practice 1', '2020-10-31T09:00:00Z'], ['qualifying', 'Qualifying', '2020-10-31T13:00:00Z'],
      ['race', 'Race', '2020-11-01T12:10:00Z'],
    ]);
    expect(imola.sprint).toBe(false);

    /* The table's race time wins: Jolpica has the 2020 Eifel and Portuguese races an hour out. */
    const [eifel, portugal] = [11, 12].map(round => PAST_SESSION_TIMES[2020][round].race);
    expect([eifel, portugal]).toEqual(['2020-10-11T12:10:00Z', '2020-10-25T13:10:00Z']);
    const view = seasonView(2020, season([
      { ...IMOLA_2020, round: '11', raceName: 'Eifel Grand Prix', date: '2020-10-11', time: '13:10:00Z' },
      { ...IMOLA_2020, round: '12', raceName: 'Portuguese Grand Prix', date: '2020-10-25', time: '12:10:00Z' },
    ]), PAST_SESSION_TIMES[2020]);
    expect(view.events.map(event => event.sessions.at(-1)?.start)).toEqual([eifel, portugal]);

    /* Every other season keeps what Jolpica says. */
    const untouched = seasonView(2015, season([BAHRAIN_2015]), PAST_SESSION_TIMES[2015]);
    expect(untouched.events[0].sessions[0].start).toBe('2015-04-17');
  });

  it('covers every round of 2018-2021 with a start for practice, qualifying and the race', () => {
    for (const year of [2018, 2019, 2020, 2021]) {
      const rounds = Object.entries(PAST_SESSION_TIMES[year]);
      expect(rounds.length).toBeGreaterThanOrEqual(17);
      for (const [round, starts] of rounds) {
        expect(Number(round)).toBeGreaterThan(0);
        for (const slug of ['fp1', 'qualifying', 'race']) {
          expect(starts[slug], `${year}/${round} ${slug}`).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
          expect(Number.isFinite(Date.parse(starts[slug] as string))).toBe(true);
        }
        /* A third practice is absent on a 2021 sprint weekend and null at Imola 2020. */
        expect(starts.fp3 === undefined || starts.fp3 === null || typeof starts.fp3 === 'string').toBe(true);
        expect(starts.fp2 === null || typeof starts.fp2 === 'string').toBe(true);
      }
    }
    expect(PAST_SESSION_TIMES[2021][10].sprint).toBe('2021-07-17T15:30:00Z');
    expect(Object.keys(PAST_SESSION_TIMES)).toEqual(['2018', '2019', '2020', '2021']);
  });

  it('reads a finished season from the site, and asks for no other', async () => {
    /* Nothing is asked for: a finished season's weekends are baked in. */
    const asked = async () => { throw new Error('the feed was asked'); };
    for (let year = FIRST_SEASON; year < SITE_SEASON; year += 1) {
      const view = await loadSeason(year, asked);
      expect(view.events.length, `${year} rounds`).toBeGreaterThanOrEqual(17);
      expect(view.events.map(event => event.round), `${year} round numbers`).toEqual(view.events.map((_, index) => index + 1));
      expect(view.events.every(event => event.name && event.circuit && event.sessions.some(session => session.slug === 'race'))).toBe(true);
    }
    const bahrain = (await loadSeason(2015, asked)).events[3];
    expect(bahrain.sessions.map(session => [session.slug, session.start])).toEqual([
      ['fp1', '2015-04-17'], ['fp2', '2015-04-17'], ['fp3', '2015-04-18'], ['qualifying', '2015-04-18'], ['race', '2015-04-19T15:00:00Z'],
    ]);
  });

  it('costs one request per season that is not baked, and a failed request can be tried again', async () => {
    const urls: string[] = [];
    const fetchJson = async (url: string) => { urls.push(url); return season([BAHRAIN_2015]); };
    await loadSeason(2027, fetchJson);
    await loadSeason(2027, fetchJson);
    await loadSeason(2028, fetchJson);
    expect(urls).toEqual([`${JOLPI}/2027.json?limit=100`, `${JOLPI}/2028.json?limit=100`]);

    let attempts = 0;
    const failing = async () => { attempts++; throw new Error('HTTP 403'); };
    await expect(loadSeason(2029, failing)).rejects.toThrow('HTTP 403');
    await expect(loadSeason(2029, failing)).rejects.toThrow('HTTP 403');
    expect(attempts).toBe(2);
    await expect(loadSeason(2030, async () => season([]))).rejects.toThrow('No calendar for 2030');
    await expect(loadSeason(2031, async () => ({}))).rejects.toThrow('No calendar for 2031');
  });
});

describe('next session box', () => {
  it('keeps the current season complete and shows testing only for a selected future season', () => {
    const ui = readFileSync(new URL('../src/pages/schedule-seasons-ui.ts', import.meta.url), 'utf8');
    expect(ui).not.toContain('loadBreakTesting');
    expect(ui).not.toContain('winterBreakSeason');
    expect(ui).toContain('await loadTesting(view.season)');
    expect(ui).toContain('const events = [...(testing ?? []), ...view.events]');
    expect(ui).not.toContain('const events = [...calendar, ...testing]');
  });

  it('uses the same completed-season card for every past season', () => {
    const ui = readFileSync(new URL('../src/pages/schedule-seasons-ui.ts', import.meta.url), 'utf8');
    const past = ui.slice(ui.indexOf('if (view) {'), ui.indexOf('/* The season on show'));
    expect(past).toContain("put('scNextLabel', `${view.season} season`)");
    expect(past).toContain("put('scNextTitle', 'Season complete')");
    expect(past).toContain("put('scNextClock', `${view.events.length}/${view.events.length}`)");
    expect(past).toContain("put('scNextWhen', 'Every Grand Prix of the season has finished.')");
    expect(past).toContain("card?.classList.remove('is-summary')");
    expect(past).not.toContain('formatWeekendRange');
  });
});
