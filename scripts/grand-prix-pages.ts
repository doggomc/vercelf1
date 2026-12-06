import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import type { Plugin } from 'vite';
import { SCHEDULE_SEASON } from '../src/data/schedule';
import { loadSchedules, scheduleFor, SEASONS } from '../src/data/schedules';
import { grandPrixSlug, displayRoundName } from '../src/pages/schedule-format';
const ROOT = resolve(import.meta.dirname, '..');
const origin = (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://freef1-live.vercel.app')).replace(/\/+$/, '');
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c] ?? c));
export function grandPrixPages(): Plugin {
  return { name:'freef1-grand-prix-pages', apply:'build', closeBundle:{order:'post', async handler() {
    const dist = join(ROOT,'dist'); const templatePath = join(dist,'grand-prix.html');
    if (!existsSync(templatePath)) throw new Error('Grand Prix template was not built');
    const template = readFileSync(templatePath,'utf8');
    /* Every season up to the one on show keeps its pages. Only the active season's are reachable:
       an older season's pages stay in the build, carry noindex, and must be redirected away in
       vercel.json — scripts/check-build.mjs fails the build when one is left reachable. A season
       that has not started is never published. */
    await loadSchedules(SEASONS);
    for (const season of SEASONS.filter(year => year <= SCHEDULE_SEASON)) {
      const live = season === SCHEDULE_SEASON; const used = new Set<string>();
      for (const event of scheduleFor(season)) {
        const slug = grandPrixSlug(event); if (used.has(slug)) throw new Error(`Duplicate race slug ${season}/${slug}`); used.add(slug);
        const name = displayRoundName(event);
        const title = `${name} ${season} — Schedule and results | FreeF1`;
        const url = `${origin}/grand-prix/${season}/${slug}/`;
        const head = live
          ? `<link rel="canonical" href="${url}">\n<meta property="og:url" content="${url}">\n`
          : '<meta name="robots" content="noindex, nofollow">\n';
        const html = template.replaceAll('Grand Prix — FreeF1', esc(title)).replace('FreeF1 Grand Prix weekend schedule and results.', esc(`${name} ${season} at ${event.circuit}. Session times and race results on FreeF1.`)).replace('</head>', `${head}</head>`);
        const dir = join(dist,'grand-prix',String(season),slug); mkdirSync(dir,{recursive:true}); writeFileSync(join(dir,'index.html'),html);
      }
      if (live) {
        const sitemapPath = join(dist, 'sitemap.xml');
        if (existsSync(sitemapPath)) {
          const sitemap = readFileSync(sitemapPath, 'utf8');
          const entries = [...used].map(slug => `  <url><loc>${esc(origin)}/grand-prix/${season}/${slug}/</loc></url>`).join('\n');
          if (!sitemap.includes(`/grand-prix/${season}/`)) writeFileSync(sitemapPath, sitemap.replace('</urlset>', `${entries}\n</urlset>`));
        }
      }
      console.log(`grand prix pages: ${used.size} written for ${season}${live ? '' : ' (kept, not reachable)'}`);
    }
  }}};
}
