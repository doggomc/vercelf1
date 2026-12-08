import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import type { Plugin } from 'vite';
import { finalizeHtml } from './finalize-html';
import { SCHEDULE_SEASON } from '../src/data/schedule';
import { loadSchedules, scheduleFor, SEASONS } from '../src/data/schedules';
import { PAST_SEASONS } from '../src/data/past-seasons';
import { grandPrixSlug, displayRoundName } from '../src/pages/schedule-format';
const ROOT = resolve(import.meta.dirname, '..');
const origin = (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://freef1-live.vercel.app')).replace(/\/+$/, '');
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c] ?? c));
export function grandPrixPages(): Plugin {
  return { name:'freef1-grand-prix-pages', apply:'build', closeBundle:{order:'post', async handler() {
    const dist = join(ROOT,'dist'); const templatePath = join(dist,'grand-prix.html');
    if (!existsSync(templatePath)) throw new Error('Grand Prix template was not built');
    const template = readFileSync(templatePath,'utf8');
    /* The season on show and every season the switcher offers before it have their pages, and
       every one of them opens: a card of any season links to its weekend, and the page script
       reads that season. A season the site has a calendar file for is written from that calendar;
       an older one from src/data/past-seasons.ts. A season that has not started is never
       published. */
    await loadSchedules(SEASONS);
    const siteSeasons = SEASONS.filter(year => year <= SCHEDULE_SEASON);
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
