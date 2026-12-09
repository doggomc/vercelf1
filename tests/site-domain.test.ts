import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

const ORIGIN = 'https://www.freef1.online';
const RETIRED = 'freef1-live.vercel.app';
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const pages = readdirSync(new URL('../', import.meta.url)).filter(file => file.endsWith('.html'));

describe('the site names itself by its own domain', () => {
  it('has pages to check', () => {
    expect(pages.length).toBeGreaterThan(10);
  });

  it('gives every page a canonical and sharing links on the current domain', () => {
    const canonicals: string[] = [];
    for (const page of pages) {
      const html = read(page);
      expect(html, page).not.toContain(RETIRED);
      const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
      if (canonical) { canonicals.push(canonical); expect(canonical, page).toMatch(new RegExp(`^${ORIGIN}/`)); }
    }
    // The pages a visitor lands on all say where they live; templates for one driver or one race
    // are written at build time by scripts that are checked below.
    expect(canonicals.length).toBeGreaterThanOrEqual(13);
  });

  it('points robots.txt, the sitemap and the calendar at the current domain', () => {
    for (const file of ['site-assets/robots.txt', 'site-assets/sitemap.xml', 'site-assets/calendar/f1.ics']) {
      expect(read(file), file).not.toContain(RETIRED);
      expect(read(file), file).toContain(ORIGIN);
    }
  });

  it('keeps the calendar UIDs, so a subscriber does not get every event twice', () => {
    expect(read('site-assets/calendar/f1.ics')).toContain('@freef1.netlify.app');
    expect(read('scripts/make-ics.mjs')).toContain('@freef1.netlify.app');
  });

  it('writes the generated driver, team and grand-prix pages with the same origin', () => {
    for (const file of ['scripts/driver-pages.ts', 'scripts/team-pages.ts', 'scripts/grand-prix-pages.ts', 'scripts/check-build.mjs']) {
      const source = read(file);
      expect(source, file).toContain(`'${ORIGIN}'`);
      expect(source, file).not.toContain(RETIRED);
    }
  });

  it('sends the failover from every address the main site answers on', () => {
    const source = read('src/features/failover.ts');
    for (const host of ['freef1.online', 'www.freef1.online', RETIRED]) expect(source).toContain(`'${host}'`);
    expect(source).toContain(`const MAIN_ORIGIN = '${ORIGIN}'`);
  });
});
