import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { schedule, SCHEDULE_SEASON } from '../src/data/schedule';
import { loadSchedules, scheduleFor, SEASONS } from '../src/data/schedules';
import { CIRCUIT_ART } from '../src/data/circuit-art';
import { circuitCoords } from '../src/data/circuit-coords';
import { PAST_SEASONS } from '../src/data/past-seasons';
import { PAST_WINNERS } from '../src/data/past-winners';
import { slugify } from '../src/data/slugs';
import { VECTOR_FLAGS } from '../src/data/vector-flags';
import { FIRST_SEASON } from '../src/pages/schedule-seasons';
import { grandPrixHref, grandPrixSlug, roundFlagCode } from '../src/pages/schedule-format';
beforeAll(async () => { await loadSchedules(SEASONS); });
describe('Grand Prix pages', () => {
  it('assigns every round a unique clean URL', () => {
    const slugs = schedule.map(grandPrixSlug);
    expect(new Set(slugs).size).toBe(schedule.length);
    expect(grandPrixHref(schedule[0])).toBe(`/grand-prix/${SCHEDULE_SEASON}/${slugs[0]}/`);
    // The 2026 archive keeps the addresses it has always had, whatever season is on show.
    const S26 = scheduleFor(2026);
    expect(grandPrixHref(S26[0])).toBe('/grand-prix/2026/australian-grand-prix/');
    expect(grandPrixHref(S26[15])).toContain('bahrain-grand-prix-in-malaysia');
  });
  it('gives every season the switcher offers its pages, and redirects none of them away', () => {
    const redirects: Array<{ source: string }> = JSON.parse(readFileSync('vercel.json', 'utf8')).redirects ?? [];
    const seasons = Array.from({ length: SCHEDULE_SEASON - FIRST_SEASON + 1 }, (_, index) => FIRST_SEASON + index);
    for (const season of seasons) {
      expect(redirects.some(rule => String(rule.source).startsWith(`/grand-prix/${season}/`)), `vercel.json must not redirect /grand-prix/${season}/…`).toBe(false);
    }
    // A season the site has a calendar file for is written from that calendar; every older one is listed.
    expect(Object.keys(PAST_SEASONS).map(Number)).toEqual(seasons.filter(season => !SEASONS.includes(season)));
    // Nor may a host rule send one of those pages to the template: the written page is the canonical one.
    const hostRules = readFileSync('site-assets/_redirects', 'utf8').split('\n').filter(line => line.trim() && !line.startsWith('#'));
    expect(hostRules.filter(line => line.startsWith('/grand-prix/'))).toEqual([]);
  });
  it('knows where the circuit of every round of every season it holds a calendar for is', () => {
    for (const season of SEASONS) {
      for (const event of scheduleFor(season)) {
        const coords = circuitCoords(event);
        expect(coords, `${season} round ${event.round} (${event.circuit}) has no coordinates`).toBeDefined();
        expect(Math.abs(coords![0])).toBeLessThanOrEqual(90);
        expect(Math.abs(coords![1])).toBeLessThanOrEqual(180);
      }
    }
    // A past season brings its own coordinates from Jolpica and is not looked up.
    expect(circuitCoords({ circuit: 'Some New Circuit', lat: 1.5, long: 2.5 })).toEqual([1.5, 2.5]);
    expect(circuitCoords({ circuit: 'Some New Circuit' })).toBeUndefined();
  });
  it('lists every past round once, with its own address, thumbnail and winner', () => {
    for (const [year, rounds] of Object.entries(PAST_SEASONS)) {
      const season = Number(year);
      expect(rounds.map(round => round.round), `${season} rounds`).toEqual(Array.from({ length: rounds.length }, (_, index) => index + 1));
      expect(new Set(rounds.map(round => round.slug)).size, `${season} slugs`).toBe(rounds.length);
      expect(PAST_WINNERS[season], `${season} winners`).toHaveLength(rounds.length);
      for (const round of rounds) {
        expect(round.slug).toBe(slugify(round.name));
        expect(round.name).not.toBe('');
        const art = CIRCUIT_ART[round.circuitId];
        expect(art, `${season} ${round.name} has no circuit thumbnail`).toBeTruthy();
        expect(existsSync(`.${art}`), `${art} is not in assets`).toBe(true);
        const [family, full, team] = PAST_WINNERS[season][round.round - 1];
        expect(full.endsWith(family) && family.length > 0, `${season} ${round.name} winner`).toBe(true);
        expect(team).not.toBe('');
      }
    }
  });
  it('links each schedule card and retains the quick timetable button', () => {
    const source = readFileSync('src/pages/schedule.ts', 'utf8');
    expect(source).toContain('href="${grandPrixHref(event)}"');
    expect(source).toContain('data-round-toggle="${event.round}"');
    // A past season's card is the same card: it links to the weekend and still opens its timetable.
    const past = readFileSync('src/pages/schedule-past.ts', 'utf8');
    expect(past).toContain('href="${grandPrixHref(event)}"');
    expect(past).toContain('data-past-toggle="${event.round}"');
    expect(past).toContain('CIRCUIT_ART[event.circuitId');
    expect(past).toContain('sc-wname');
    // A past season's winner links to his page and to his team's page of that same season.
    expect(past).toContain('pastDriverHref(name, view.season)');
    expect(past).toContain('findTeamPageByName(apiName, view.season)');
    expect(past).not.toContain('teamProfileHref');
  });
  it('does not fetch future session results and reports unavailable data', () => {
    const source = readFileSync('src/pages/grand-prix.ts', 'utf8');
    expect(source).toContain('Date.now() < start');
    expect(source).toContain('Results are unavailable right now');
    expect(source).toContain('Results are not available yet');
  });
  it('uses vector flags and icons for the race header', () => {
    const template = readFileSync('grand-prix.html', 'utf8');
    const source = readFileSync('src/pages/grand-prix.ts', 'utf8');
    expect(template).not.toContain('🏆');
    expect(template).toContain('gp-winner-label"><svg');
    expect(source).toContain('assets/flags/vector/');
    expect(source).toContain('gpStatus');
    for (const event of schedule) expect(readFileSync(`assets/flags/vector/${roundFlagCode(event.round, event.season)}.svg`, 'utf8')).toContain('<svg preserveAspectRatio="none"');
    // The header falls back to the PNG flag for a host country without a drawing, so every code
    // the page lists must have its drawing, and every round of the season on show must be listed.
    for (const code of VECTOR_FLAGS) expect(existsSync(`assets/flags/vector/${code}.svg`), `assets/flags/vector/${code}.svg is listed but missing`).toBe(true);
    for (const event of schedule) expect(VECTOR_FLAGS).toContain(roundFlagCode(event.round, event.season));
  });
  it('shows team ribbons in result rows and keeps the title free of result status', () => {
    const source = readFileSync('src/pages/grand-prix.ts', 'utf8');
    expect(source).toContain('gp-result-ribbon');
    expect(source).toContain('constructorColor(team)');
    expect(source).not.toContain('gp-title-muted');
  });
  it('omits the circuit guide while retaining round navigation', () => {
    const template = readFileSync('grand-prix.html', 'utf8');
    expect(template).not.toContain('gp-circuit-guide');
    expect(template).toContain('gp-round-nav');
  });
  it('places the featured round above the full season calendar', () => {
    const html = readFileSync('schedule.html', 'utf8');
    expect(html.indexOf('id="scCalBtn"')).toBeLessThan(html.indexOf('id="featuredRound"')); 
    expect(html.indexOf('id="featuredRound"')).toBeLessThan(html.indexOf('id="roundList"'));
  });
});
