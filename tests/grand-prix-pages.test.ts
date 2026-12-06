import { beforeAll, describe, expect, it } from 'vitest';
import { schedule, SCHEDULE_SEASON } from '../src/data/schedule';
import { loadSchedules, scheduleFor, SEASONS } from '../src/data/schedules';
import { grandPrixHref, grandPrixSlug, roundFlagCode } from '../src/pages/schedule-format';
import { readFileSync } from 'node:fs';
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
  it('keeps an older season\'s pages in the build but never reachable', () => {
    const redirects: Array<{ source: string }> = JSON.parse(readFileSync('vercel.json', 'utf8')).redirects ?? [];
    // Every season before the one on show is generated; each must be redirected away at the edge.
    for (const season of SEASONS.filter(year => year < SCHEDULE_SEASON)) {
      expect(redirects.some(rule => rule.source === `/grand-prix/${season}/:path*`), `vercel.json must redirect /grand-prix/${season}/:path*`).toBe(true);
    }
    expect(redirects.some(rule => rule.source.startsWith(`/grand-prix/${SCHEDULE_SEASON}/`))).toBe(false);
  });
  it('links each schedule card and retains the quick timetable button', () => {
    const source = readFileSync('src/pages/schedule.ts', 'utf8');
    expect(source).toContain('href="${grandPrixHref(event)}"');
    expect(source).toContain('data-round-toggle="${event.round}"');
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
  });
  it('shows team ribbons in result rows and keeps the title free of result status', () => {
    const source = readFileSync('src/pages/grand-prix.ts', 'utf8');
    expect(source).toContain('gp-result-ribbon');
    expect(source).toContain('winnerTeamColor(row.Constructor?.name)');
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
