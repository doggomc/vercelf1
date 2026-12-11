import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('Learn More article hub', () => {
  const hub = read('learn-more.html');
  const article = read('learn-more/ads-popups.html');

  it('links from the hub to a standalone article instead of rendering it inline', () => {
    expect(hub).toContain('<body data-page="learn-more">');
    expect(hub).toContain('<h1 class="page-title">Learn More</h1>');
    expect(hub).toContain('<link rel="canonical" href="https://www.freef1.online/learn-more">');
    expect(hub).toContain('href="/learn-more/ads-popups"');
    expect(hub).toContain('<h3>Ads + Popups</h3>');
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
  });

  it('adds the link to every existing public footer', () => {
    const root = new URL('../', import.meta.url);
    const files = readdirSync(root).filter(name => name.endsWith('.html')).map(name => `../${name}`);
    files.push('../src/templates/driver.html', '../src/templates/team.html', '../learn-more/ads-popups.html');
    for (const file of files) {
      const html = readFileSync(new URL(file, import.meta.url), 'utf8');
      if (html.includes('<nav class="footer-nav"')) expect(html, file).toContain('href="/learn-more"');
    }
  });
});
