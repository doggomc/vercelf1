import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('Learn More article hub', () => {
  const hub = read('learn-more.html');
  const article = read('learn-more/ads-popups.html');
  const dataArticle = read('learn-more/data-sources.html');
  const creditsArticle = read('learn-more/credits.html');
  const helpArticle = read('learn-more/help-tickets.html');

  it('links from the hub to a standalone article instead of rendering it inline', () => {
    expect(hub).toContain('<body data-page="learn-more">');
    expect(hub).toContain('<h1 class="page-title">Learn More</h1>');
    expect(hub).toContain('<link rel="canonical" href="https://www.freef1.online/learn-more">');
    expect(hub).toContain('href="/learn-more/ads-popups"');
    expect(hub).toContain('<h3>Ads + Popups</h3>');
    expect(hub).toContain('href="/learn-more/data-sources"');
    expect(hub).toContain('href="/learn-more/credits"');
    expect(hub).toContain('href="/learn-more/help-tickets"');
    expect(hub).toContain('<span class="lm-count">4 articles</span>');
    expect(hub).not.toContain('<article class="wrap section lm-article"');
  });

  it('publishes the first article with its own page, metadata and safety guidance', () => {
    expect(article).toContain('<body data-page="learn-more">');
    expect(article).toContain('<meta property="og:type" content="article">');
    expect(article).toContain('<link rel="canonical" href="https://www.freef1.online/learn-more/ads-popups">');
    expect(article).toContain('<h1 class="lm-article-title" id="adsPopupsTitle">Ads + Popups</h1>');
    expect(article).toContain('FreeF1 does not natively run advertisements or popups.');
    expect(article).toContain('FreeF1 is partnered with RacingLap.');
    expect(article).toContain('https://chromewebstore.google.com/detail/ublock-origin-lite/');
    expect(article).toContain('https://brave.com/download/');
    expect(article).toContain('href="/help"');
    expect(article).toContain('/src/pages/learn-more.ts');
    expect(existsSync(new URL('../learn-more/test-article.html', import.meta.url))).toBe(false);
  });

  it('documents every production data source, cache and fallback path', () => {
    expect(dataArticle).toContain('<link rel="canonical" href="https://www.freef1.online/learn-more/data-sources">');
    expect(dataArticle).toContain('<h1 class="lm-article-title" id="dataSourcesTitle">Where FreeF1 Gets Its Data</h1>');
    for (const expected of ['Jolpica', 'OpenF1', 'SignalR', 'Open-Meteo', 'RacingLap', 'bake-season.mjs', 'sessionStorage', 'localStorage', 'replays-browser.json']) expect(dataArticle).toContain(expected);
    expect(dataArticle).toContain('SignalR is the push-based live path; OpenF1 is the immediate classification and fallback path.');
    expect(dataArticle).toContain('only data already bundled with the site or cached in that browser can appear offline.');
  });

  it('credits every source and acknowledges Rerace without unsupported claims', () => {
    expect(creditsArticle).toContain('<link rel="canonical" href="https://www.freef1.online/learn-more/credits">');
    expect(creditsArticle).toContain('<h1 class="lm-article-title" id="creditsTitle">Credits</h1>');
    for (const expected of ['Jolpica', 'OpenF1', 'Open-Meteo', 'RacingLap', 'Wikimedia Commons', 'Inter', 'Archivo', 'JetBrains Mono', 'Zen Dots', 'Rerace', 'Vercel', 'Render', 'Cloudflare', 'Upstash', 'Discord']) expect(creditsArticle).toContain(expected);
    expect(creditsArticle).toContain('The main Cockpit, Replay Cockpit and Other Streams Cockpit are original FreeF1 designs.');
    expect(creditsArticle).toContain('not a one-to-one recreation or carbon copy');
    expect(creditsArticle).toContain('— doggo, FreeF1 owner');
    expect(creditsArticle).toContain('href="/credits"');
    expect(creditsArticle).not.toContain('does not care about');
    expect(creditsArticle).not.toContain('main focus is money');
  });

  it('explains Help ticket access, storage, deletion and privacy accurately', () => {
    expect(helpArticle).toContain('<link rel="canonical" href="https://www.freef1.online/learn-more/help-tickets">');
    expect(helpArticle).toContain('<h1 class="lm-article-title" id="helpTicketsTitle">How FreeF1 Help Tickets Work</h1>');
    for (const expected of ['32-byte ticket key', 'SHA-256 hash', 'private Discord channel', 'not end-to-end encrypted', '3 attempts per 10 minutes; 5 per day', '10 messages per minute per ticket', 'Latest 100 messages', 'Upstash Redis', 'Clearing browser storage']) expect(helpArticle).toContain(expected);
    expect(helpArticle).toContain('href="/help"');
  });

  it('keeps Learn More out of primary navigation and in the footer', () => {
    const primary = hub.match(/<div class="nav-links"[\s\S]*?<\/div>/)?.[0] || '';
    const footer = hub.match(/<nav class="footer-nav"[\s\S]*?<\/nav>/)?.[0] || '';
    expect(primary).not.toContain('href="/learn-more"');
    expect(footer).toContain('<a href="/learn-more" aria-current="page">Learn More</a>');
  });

  it('registers clean article routes and includes the article in the sitemap', () => {
    const redirects = read('site-assets/_redirects');
    expect(redirects).toContain('/learn-more/:slug.html /learn-more/:slug 301');
    expect(redirects).toContain('/learn-more/:slug /learn-more/:slug.html 200');
    expect(redirects).toContain('/learn-more/:slug/ /learn-more/:slug.html 200');
    expect(read('site-assets/sitemap.xml')).toContain('<loc>https://www.freef1.online/learn-more/ads-popups</loc>');
    expect(read('site-assets/sitemap.xml')).toContain('<loc>https://www.freef1.online/learn-more/data-sources</loc>');
    expect(read('site-assets/sitemap.xml')).toContain('<loc>https://www.freef1.online/learn-more/credits</loc>');
    expect(read('site-assets/sitemap.xml')).toContain('<loc>https://www.freef1.online/learn-more/help-tickets</loc>');
  });

  it('keeps primary article actions legible against their white background', () => {
    expect(read('src/styles/learn-more.css')).toContain('.lm-prose .btn-primary { color: #0b0b0d; }');
  });

  it('adds the link to every existing public footer', () => {
    const root = new URL('../', import.meta.url);
    const files = readdirSync(root).filter(name => name.endsWith('.html')).map(name => `../${name}`);
    files.push('../src/templates/driver.html', '../src/templates/team.html', '../learn-more/ads-popups.html', '../learn-more/data-sources.html', '../learn-more/credits.html', '../learn-more/help-tickets.html');
    for (const file of files) {
      const html = readFileSync(new URL(file, import.meta.url), 'utf8');
      if (html.includes('<nav class="footer-nav"')) expect(html, file).toContain('href="/learn-more"');
    }
  });
});
