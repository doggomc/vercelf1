import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SEASON_HTML_RULES, seasonHtmlRules, seasonizeHtml } from '../scripts/season-html';
import { schedule, SCHEDULE_SEASON } from '../src/data/schedule';
import { loadSchedules, scheduleFor, SEASONS } from '../src/data/schedules';
import { SEASON_ROUNDS } from '../src/config';

const page = (file: string) => readFileSync(file, 'utf8');
beforeAll(async () => { await loadSchedules(SEASONS); });

describe('season labels in the static pages', () => {
  it('every rule still matches the page it is written for', () => {
    for (const [file, rules] of Object.entries(SEASON_HTML_RULES)) {
      for (const [pattern] of rules) expect(page(file).match(pattern), `${file} ${pattern}`).not.toBeNull();
    }
  });

  it('rewrites each page once: a second pass changes nothing', () => {
    /* The pages are authored for one season and rewritten for the one on show at build time, so
       the source no longer matches the active season. What must hold is that the rewrite settles:
       a page it has already rewritten is left alone. */
    for (const file of Object.keys(SEASON_HTML_RULES)) {
      const once = seasonizeHtml(file, page(file));
      expect(seasonizeHtml(file, once), file).toBe(once);
    }
  });

  it('a page with a rule removed fails the build instead of keeping the old label', () => {
    expect(() => seasonizeHtml('schedule.html', page('schedule.html').replace('F1 schedule 2026', 'The calendar')))
      .toThrow(/no longer matches/);
  });

  it('rewrites every page for the next season: its year, its rounds and its sprints', () => {
    const rules = seasonHtmlRules(scheduleFor(2027), 2027);
    for (const file of Object.keys(rules)) {
      const html = seasonizeHtml(file, page(file), rules);
      // Outside the footer's year fallback nothing of the old season is left.
      const years = [...new Set(html.replaceAll(/<span id="year">\d{4}<\/span>/g, '').match(/\b20\d{2}\b/g) ?? [])];
      if (file === 'cockpit.html') expect(years, file).toContain('2027'); // its "Last updated" stamps keep their own years
      else if (file === 'index.html') expect(years, file).toEqual([]);   // it names no year, only the round count
      else expect(years, file).toEqual(['2027']);
    }
    const schedulePage = seasonizeHtml('schedule.html', page('schedule.html'), rules);
    expect(schedulePage).toContain('<title>F1 Schedule 2027 — FreeF1</title>');
    expect(schedulePage).toContain('24 rounds · 10 sprint weekends');
    expect(schedulePage).toContain('download="freef1-2027.ics"');
    expect(schedulePage).toContain('The 2027 FIA Formula One World Championship runs over 24 rounds, from the Bahrain Grand Prix to the Abu Dhabi Grand Prix. 10 weekends use the sprint format');
    expect(seasonizeHtml('index.html', page('index.html'), rules)).toContain('All 24 rounds, in your time zone');
    const driversPage = seasonizeHtml('drivers.html', page('drivers.html'), rules);
    expect(driversPage).toContain('<h1 class="page-title" id="drTitle">F1 drivers 2027</h1>');
    /* The season switcher reads these; they are part of the page the flip rewrites. */
    expect(driversPage).toContain('<span id="drSeasonLabel">2027 season</span>');
    expect(driversPage).toContain('<select id="drSeason"></select>');
    expect(seasonizeHtml('teams.html', page('teams.html'), rules)).toContain('<h1 class="page-title" id="teamsTitle">F1 teams 2027</h1>');
    expect(seasonizeHtml('standings.html', page('standings.html'), rules)).toContain('<h1 class="page-title" id="stTitle">F1 standings 2027</h1>');
    expect(seasonizeHtml('cockpit.html', page('cockpit.html'), rules)).toContain('the 2027 grid and championship standings');
  });
});

describe('SEASON_ROUNDS', () => {
  it('is the round count of the calendar on show', () => {
    expect(SEASON_ROUNDS).toBe(schedule.length);
  });
});
