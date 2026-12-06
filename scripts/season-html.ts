/* The static pages are written for the season they were authored in: their titles, descriptions
   and headings say "2026", "23 rounds" and "6 sprint weekends". This plugin rewrites those labels
   from the calendar on show, so switching season never leaves a stale year on a built page.

   Every rule is anchored on the words around the number, and a rule that no longer matches fails
   the build rather than leaving the old text in place. The footer's year fallback, the archive's
   season list and the editorial "Last updated" stamps are not season labels and are left alone. */
import type { Plugin } from 'vite';
import { schedule, SCHEDULE_SEASON, type RaceEvent } from '../src/data/schedule';
import { displayRoundName } from '../src/pages/schedule-format';

type Rule = [pattern: RegExp, replacement: string];
export type SeasonHtmlRules = Record<string, Rule[]>;

/** One entry per page file; each pattern must match the page at least once. */
export function seasonHtmlRules(calendar: RaceEvent[], season: number): SeasonHtmlRules {
  const rounds = calendar.length;
  const sprints = calendar.filter(event => event.sprint).length;
  const first = displayRoundName(calendar[0]);
  const last = displayRoundName(calendar[rounds - 1]);
  return {
    'index.html': [
      [/All \d+ rounds, in your time zone/, `All ${rounds} rounds, in your time zone`],
    ],
    'schedule.html': [
      [/(Every Formula 1 Grand Prix of the) \d{4}( season)/g, `$1 ${season}$2`],
      [/(F1 Schedule) \d{4}( — FreeF1)/g, `$1 ${season}$2`],
      [/(F1 schedule) \d{4}/g, `$1 ${season}`],
      [/\d+ rounds · \d+ sprint weekends/, `${rounds} rounds · ${sprints} sprint weekends`],
      [/download="freef1-\d{4}\.ics"/, `download="freef1-${season}.ics"`],
      [/aria-label="\d{4} season calendar"/, `aria-label="${season} season calendar"`],
      [/(About the) \d{4}( Formula 1 calendar)/, `$1 ${season}$2`],
      [/The \d{4} FIA Formula One World Championship runs over \d+ rounds, from the [^.]+ to the [^.]+\. \d+ weekends use the sprint format/,
        `The ${season} FIA Formula One World Championship runs over ${rounds} rounds, from the ${first} to the ${last}. ${sprints} weekends use the sprint format`],
    ],
    'drivers.html': [
      [/(content=")\d{4}( Formula 1 championship drivers)/, `$1${season}$2`],
      [/\d{4}( Drivers — FreeF1)/g, `${season}$1`],
      [/(>)\d{4}( season<)/, `$1${season}$2`],
      [/(F1 drivers) \d{4}/, `$1 ${season}`],
      [/(Drivers in the) \d{4}( championship)/, `$1 ${season}$2`],
      [/(Loading the) \d{4}( grid…)/, `$1 ${season}$2`],
    ],
    'teams.html': [
      [/(content="The) \d{4}( Formula 1 grid: every team)/, `$1 ${season}$2`],
      [/\d{4}( Teams — FreeF1)/g, `${season}$1`],
      [/(>)\d{4}( season<)/, `$1${season}$2`],
      [/(F1 teams) \d{4}/, `$1 ${season}`],
      [/(constructors of the) \d{4}( season)/, `$1 ${season}$2`],
    ],
    'standings.html': [
      [/(for the) \d{4}( Formula 1 season)/, `$1 ${season}$2`],
      [/\d{4}( Standings — FreeF1)/g, `${season}$1`],
      [/(>)\d{4}( season<)/, `$1${season}$2`],
      [/(F1 standings) \d{4}/, `$1 ${season}`],
      [/(The) \d{4}( Drivers. and Constructors. Championship tables)/, `$1 ${season}$2`],
    ],
    'cockpit.html': [
      [/(the) \d{4}( grid and championship standings)/, `$1 ${season}$2`],
    ],
  };
}

/** The rules for the season the site shows. */
export const SEASON_HTML_RULES = seasonHtmlRules(schedule, SCHEDULE_SEASON);

/** Rewrites one page's season labels; throws when a rule no longer matches the page. */
export function seasonizeHtml(file: string, html: string, rules: SeasonHtmlRules = SEASON_HTML_RULES): string {
  const pageRules = rules[file];
  if (!pageRules) return html;
  return pageRules.reduce((page, [pattern, replacement]) => {
    if (!page.match(pattern)) throw new Error(`season-html: ${file} no longer matches ${pattern}; update scripts/season-html.ts`);
    return page.replace(pattern, replacement);
  }, html);
}

export function seasonHtml(): Plugin {
  return {
    name: 'season-html',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const file = /([a-z0-9-]+\.html)$/.exec((ctx.filename ?? ctx.path).replaceAll('\\', '/'))?.[1] ?? '';
        return seasonizeHtml(file, html);
      },
    },
  };
}
