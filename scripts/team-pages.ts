/* Constructor profiles are real pages under dist/teams/<slug>/index.html,
   mirroring scripts/driver-pages.ts so /teams/<slug>/ returns indexable HTML
   with its own <title>, description and canonical URL before JS runs.

   Every team of every season the site offers has a page of its own at
   /teams/<slug>/<season>/, written from src/data/past-team-seasons.json — the same list the site
   links from, so a card or a season switcher never points at a page that was not written. The
   season on show keeps the one address it has always had, without the year. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { finalizeHtml } from './finalize-html';
import { TEAM_PROFILES } from '../src/data/team-facts';
import { SCHEDULE_SEASON } from '../src/data/schedule';

const ROOT = import.meta.dirname ? resolve(import.meta.dirname, '..') : resolve('.');
const DIST = resolve(ROOT, 'dist');
const TEMPLATE = resolve(ROOT, 'dist/team.html');

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char] as string));

const SITE_ORIGIN = (
  process.env.SITE_URL
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://freef1-live.vercel.app')
).replace(/\/+$/, '');

type TeamPage = { slug: string; season: number; name: string; entryName: string };

function teamPage(template: string, team: { name: string; entryName: string }, season: number, path: string): string {
  const title = `${team.name} — ${season} drivers, car and results | FreeF1`;
  const url = `${SITE_ORIGIN}/teams/${path}/`;
  const description = `content="FreeF1 constructor profile: ${SCHEDULE_SEASON} drivers, car, championship position, points, wins, podiums, poles and every round of the season."`;
  const entry = `<p class="tp-entry" id="tpEntry">${SCHEDULE_SEASON} Formula 1 constructor</p>`;
  const stats = `aria-label="${SCHEDULE_SEASON} constructor stats"`;
  const drivers = `<span>${SCHEDULE_SEASON} drivers</span>`;
  const results = `<span>${SCHEDULE_SEASON} results</span>`;
  /* The template's season labels are written for the season it was authored in; a page of
     another season says so before JavaScript runs, and a template that lost a label fails here. */
  for (const label of [description, entry, stats, drivers, results]) {
    if (!template.includes(label)) throw new Error(`constructor profile template no longer carries ${label}`);
  }
  return template
    .replace('<title>Constructor — FreeF1</title>', `<title>${escapeHtml(title)}</title>`)
    .replace(description, `content="${escapeHtml(`${team.entryName} (${team.name}): ${season} Formula 1 drivers, car, championship standing and full season results.`)}"`)
    .replace(entry, `<p class="tp-entry" id="tpEntry">${season} Formula 1 constructor</p>`)
    .replace(stats, `aria-label="${season} constructor stats"`)
    .replace(drivers, `<span>${season} drivers</span>`)
    .replace(results, `<span>${season} results</span>`)
    .replace('</head>', `  <link rel="canonical" href="${url}">\n`
      + `  <meta property="og:title" content="${escapeHtml(title)}">\n`
      + `  <meta property="og:url" content="${url}">\n</head>`);
}

/* Every remaining "2026" in the template is a season label (or the footer year fallback). */
const seasonize = (html: string) => html.replaceAll('2026', String(SCHEDULE_SEASON));

export function teamPages(): Plugin {
  return {
    name: 'freef1-team-pages',
    apply: 'build',
    closeBundle: {
      order: 'post',
      handler: () => {
        if (!existsSync(DIST)) return;
        if (!existsSync(TEMPLATE)) {
          throw new Error('constructor profile template was not built; expected dist/team.html (team.html entry)');
        }
        /* The template's season labels are written for the season it was authored in. The pages are
           rewritten from the raw template below; the fallback page itself gets the active season. */
        const template = seasonize(readFileSync(TEMPLATE, 'utf8'));
        writeFileSync(TEMPLATE, template);

        const entries: string[] = [];
        for (const team of TEAM_PROFILES) {
          const dir = join(DIST, 'teams', team.slug);
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, 'index.html'), teamPage(template, team, SCHEDULE_SEASON, team.slug));
          entries.push(`  <url><loc>${SITE_ORIGIN}/teams/${team.slug}/</loc></url>`);
        }

        /* One page per team and season, for every season but the one on show. The season on show
           is the grid's own roster: a name in the list that the roster does not carry would be a
           page the site links to and the build never wrote, so the build fails instead. */
        const pages = (JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-team-seasons.json'), 'utf8')) as { pages: TeamPage[] }).pages;
        const current = new Set(TEAM_PROFILES.map((team) => team.slug));
        let seasonPages = 0;
        for (const page of pages) {
          if (page.season === SCHEDULE_SEASON) {
            if (!current.has(page.slug)) throw new Error(`the team index lists ${page.slug} for ${SCHEDULE_SEASON}, which is not on the grid; run python3 scripts/past-team-seasons.py`);
            continue;
          }
          const dir = join(DIST, 'teams', page.slug, String(page.season));
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, 'index.html'), teamPage(template, page, page.season, `${page.slug}/${page.season}`));
          entries.push(`  <url><loc>${SITE_ORIGIN}/teams/${page.slug}/${page.season}/</loc></url>`);
          seasonPages += 1;
        }
        console.log(`team pages: ${TEAM_PROFILES.length} written, ${seasonPages} for the other seasons`);

        /* The sitemap is the built one; it lists every profile once, however often the build runs. */
        const sitemapPath = join(DIST, 'sitemap.xml');
        if (existsSync(sitemapPath)) {
          const sitemap = readFileSync(sitemapPath, 'utf8');
          if (!sitemap.includes(`/teams/${TEAM_PROFILES[0].slug}/</loc>`)) {
            writeFileSync(sitemapPath, sitemap.replace('</urlset>', `${entries.join('\n')}\n</urlset>`));
          }
        }
        finalizeHtml();
      },
    },
  };
}
