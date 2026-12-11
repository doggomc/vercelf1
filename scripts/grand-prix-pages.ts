import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import type { Plugin } from 'vite';
import { finalizeHtml } from './finalize-html';
import { SCHEDULE_SEASON } from '../src/data/schedule';
import { loadSchedules, scheduleFor, SEASONS } from '../src/data/schedules';
import { PAST_SEASONS } from '../src/data/past-seasons';
import { grandPrixSlug, displayRoundName } from '../src/pages/schedule-format';
const ROOT = resolve(import.meta.dirname, '..');
const origin = (process.env.SITE_URL || 'https://www.freef1.online').replace(/\/+$/, '');
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c] ?? c));
export function grandPrixPages(): Plugin {
  return { name:'freef1-grand-prix-pages', apply:'build', closeBundle:{order:'post', async handler() {
    const dist = join(ROOT,'dist'); const templatePath = join(dist,'grand-prix.html');
    if (!existsSync(templatePath)) throw new Error('Grand Prix template was not built');
    const template = readFileSync(templatePath,'utf8');
    /* Every season with a calendar file has its pages, the season still to come included: 2027 is
       published the moment its calendar exists, with its session times and nothing else, because
       its rounds have not been run. Its cards link to those pages from the day the schedule page
       goes up, and a page that answers with a full weekend and an empty result table is a better
       answer than a 404.

       The results are not a build concern. scripts/grand-prix.ts asks bakedRound() first and
       falls back to the API when the site holds nothing for that season, so 2027 needs no
       baking: the day Jolpica carries a round, the page that already exists starts showing it.

       A season the site has a calendar file for is written from that calendar; an older one from
       src/data/past-seasons.ts. */
    await loadSchedules(SEASONS);
    const siteSeasons = SEASONS;
    const pastSeasons = Object.keys(PAST_SEASONS).map(Number)
      .filter(year => year < SCHEDULE_SEASON && !siteSeasons.includes(year))
      .sort((a, b) => a - b);
    const sitemapPath = join(dist, 'sitemap.xml');
    const sitemap = existsSync(sitemapPath) ? readFileSync(sitemapPath, 'utf8') : '';
    const entries: string[] = [];
    for (const season of [...siteSeasons, ...pastSeasons]) {
      const rounds = siteSeasons.includes(season)
        ? scheduleFor(season).map(event => ({ slug: grandPrixSlug(event), name: displayRoundName(event), circuit: event.circuit }))
        : PAST_SEASONS[season];
      const used = new Set<string>();
      for (const round of rounds) {
        const { slug, name } = round;
        if (used.has(slug)) throw new Error(`Duplicate race slug ${season}/${slug}`); used.add(slug);
        const title = `${name} ${season} — Schedule and results | FreeF1`;
        const url = `${origin}/grand-prix/${season}/${slug}/`;
        const description = 'circuit' in round
          ? `${name} ${season} at ${round.circuit}. Session times and race results on FreeF1.`
          : `${name} ${season}: session times, race results and the winner on FreeF1.`;
        const head = `<link rel="canonical" href="${url}">\n<meta property="og:url" content="${url}">\n`;
        const html = template.replaceAll('Grand Prix — FreeF1', esc(title)).replace('FreeF1 Grand Prix weekend schedule and results.', esc(description)).replace('</head>', `${head}</head>`);
        const dir = join(dist,'grand-prix',String(season),slug); mkdirSync(dir,{recursive:true}); writeFileSync(join(dir,'index.html'),html);
        entries.push(`  <url><loc>${esc(url)}</loc></url>`);
      }
      console.log(`grand prix pages: ${used.size} written for ${season}`);
    }
    if (sitemap && !sitemap.includes(`/grand-prix/${SCHEDULE_SEASON}/`)) writeFileSync(sitemapPath, sitemap.replace('</urlset>', `${entries.join('\n')}\n</urlset>`));
    finalizeHtml();
  }}};
}
