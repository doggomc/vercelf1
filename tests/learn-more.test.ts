import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('Learn More article hub', () => {
  const page = read('learn-more.html');

  it('uses the public shell and provides a working test article', () => {
    expect(page).toContain('<body data-page="learn-more">');
    expect(page).toContain('<h1 class="page-title">Learn More</h1>');
    expect(page).toContain('<link rel="canonical" href="https://www.freef1.online/learn-more">');
    expect(page).toContain('href="#test-article"');
    expect(page).toContain('<article class="wrap section lm-article" id="test-article"');
    expect(page).toContain('/src/pages/learn-more.ts');
  });

  it('is linked from the footer but not the primary navigation', () => {
    const primary = page.match(/<div class="nav-links"[\s\S]*?<\/div>/)?.[0] || '';
    const footer = page.match(/<nav class="footer-nav"[\s\S]*?<\/nav>/)?.[0] || '';
    expect(primary).not.toContain('href="/learn-more"');
    expect(footer).toContain('<a href="/learn-more" aria-current="page">Learn More</a>');
  });

  it('adds the link to every existing public footer', () => {
    const root = new URL('../', import.meta.url);
    const files = readdirSync(root).filter(name => name.endsWith('.html')).map(name => `../${name}`);
    files.push('../src/templates/driver.html', '../src/templates/team.html');
    for (const file of files) {
      const html = readFileSync(new URL(file, import.meta.url), 'utf8');
      if (html.includes('<nav class="footer-nav"')) expect(html, file).toContain('href="/learn-more"');
    }
  });
});
