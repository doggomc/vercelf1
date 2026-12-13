import { describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

describe('Christmas branding', () => {
  it('switches the site and install manifest back at midnight South African time', () => {
    const script = readFileSync('site-assets/seasonal-brand.js', 'utf8');
    function check(now: string) {
      const links: Record<string, any> = { icon: {}, 'apple-touch-icon': {}, manifest: {} };
      let festive = false;
      let seasonal = '';
      const root = { classList:{toggle(_name: string, value: boolean) {festive=value;}}, setAttribute(_n: string, v: string) {seasonal=v;}, removeAttribute() {seasonal='';} };
      const document = { readyState: 'complete', head: {appendChild() {}}, documentElement: root, createElement: () => ({}), querySelectorAll: (selector: string) => [links[selector.match(/"([^"]+)"/)![1]]] };
      runInNewContext(script, { document, Date: {parse: Date.parse, now: () => Date.parse(now)}, setTimeout() {} });
      return {links,festive,seasonal};
    }
    expect(check('2026-12-31T21:59:59Z')).toMatchObject({festive:true,links:{manifest:{href:'/manifest-christmas.webmanifest'},icon:{href:'/assets/christmas-icon-192.png'}}});
    expect(check('2026-12-31T22:00:00Z')).toMatchObject({festive:false,links:{manifest:{href:'/manifest.webmanifest'},icon:{href:'/assets/favicon.svg'}}});
    /* The run-up greets the season; the last day greets the new year in the same slot. */
    expect(check('2026-12-10T12:00:00Z').seasonal).toBe('day');
    expect(check('2026-12-31T12:00:00Z').seasonal).toBe('eve');
    expect(check('2026-12-31T20:30:00Z').seasonal).toBe('eve');
    expect(check('2026-12-31T22:00:00Z').seasonal).toBe('day');
  });
  it('loads seasonal branding on every page and preserves the app identity', async () => {
    /* The source pages carry the two tags; the build inlines what they load, so a built page
       asks its own origin for neither the script nor the stylesheet, nor for the hat it draws. */
    for (const file of readdirSync('.').filter(file => file.endsWith('.html'))) {
      const html = readFileSync(file,'utf8');
      expect(html, file).toContain('<script src="/seasonal-brand.js"></script>');
      expect(html, file).toContain('<link rel="stylesheet" href="/christmas-theme.css">');
    }
    /* Run the build's final pass on pages of its own, with the files it needs beside them. */
    const { finalizeHtml } = await import('../scripts/finalize-html');
    const root = mkdtempSync(join(tmpdir(), 'freef1-seasonal-'));
    try {
      const dist = join(root, 'dist');
      mkdirSync(join(dist, 'assets/fonts'), { recursive: true });
      mkdirSync(join(dist, 'bundles'), { recursive: true });
      cpSync('site-assets/fonts.css', join(dist, 'fonts.css'));
      cpSync('assets/favicon.svg', join(dist, 'assets/favicon.svg'));
      cpSync('assets/apple-touch-icon.png', join(dist, 'assets/apple-touch-icon.png'));
      cpSync('assets/fonts', join(dist, 'assets/fonts'), { recursive: true });
      const chrome = join(dist, 'bundles/layout-test.css');
      writeFileSync(chrome, '.brand-mark { width: 28px }');
      const head = [
        '<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">',
        '<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">',
        '<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/ZenDots-latin.woff2" crossorigin>',
        '<link rel="stylesheet" href="/fonts.css">',
        '<script src="/seasonal-brand.js"></script>',
        '<link rel="stylesheet" href="/christmas-theme.css">',
      ];
      /* One page loads the chrome stylesheet; the other loads none, as the cockpits do. */
      const withChrome = join(dist, 'index.html');
      const without = join(dist, 'cockpit.html');
      writeFileSync(withChrome, `<link rel="stylesheet" crossorigin href="/bundles/layout-test.css">${head.join('')}`);
      writeFileSync(without, head.join(''));
      finalizeHtml(dist);
      const html = readFileSync(withChrome, 'utf8');
      const bare = readFileSync(without, 'utf8');
      const stylesheet = readFileSync(chrome, 'utf8');
      for (const page of [html, bare]) {
        expect(page).not.toContain('/seasonal-brand.js');
        expect(page).not.toContain('/christmas-theme.css');
        expect(page).toContain('data:image/svg+xml;base64,');
        /* Fonts, favicon and touch icon are inlined or content-addressed as well. */
        expect(page).toContain('<style data-freef1-fonts>');
        expect(page).not.toContain('href="/fonts.css"');
        expect(page).not.toContain('href="/assets/favicon.svg"');
        const versioned = page.match(/href="(\/font-cache\/ZenDots-latin-[a-f0-9]{16}\.woff2)"/)?.[1];
        expect(versioned && existsSync(join(dist, versioned.slice(1)))).toBeTruthy();
        expect(page).toMatch(new RegExp(`url\\(['"]?${versioned!.replaceAll('/', '\\/')}['"]?\\)`));
        expect(page).toMatch(/href="\/font-cache\/apple-touch-icon-[a-f0-9]{16}\.png"/);
      }
      /* The layer rides in the stylesheet the page already loads, hat and all. */
      expect(stylesheet.startsWith('.brand-mark { width: 28px }/* freef1-seasonal */')).toBe(true);
      expect(stylesheet).toContain('data:image/svg+xml;base64,');
      expect(stylesheet).not.toContain('/christmas-hat.svg');
      expect(html).not.toContain('data-freef1-seasonal');
      expect(html).not.toContain('/christmas-hat.svg');
      /* A page with no chrome stylesheet carries it inline. */
      expect(bare).toContain('<style data-freef1-seasonal>/* freef1-seasonal */');
      expect(bare).not.toContain('/christmas-hat.svg');
      /* The pass is idempotent: the page generators and the plugin all run it. */
      finalizeHtml(dist);
      expect(readFileSync(withChrome, 'utf8')).toBe(html);
      expect(readFileSync(without, 'utf8')).toBe(bare);
      expect(readFileSync(chrome, 'utf8')).toBe(stylesheet);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    const normal = JSON.parse(readFileSync('site-assets/manifest.webmanifest','utf8'));
    const christmas = JSON.parse(readFileSync('site-assets/manifest-christmas.webmanifest','utf8'));
    expect(christmas).toMatchObject({id:normal.id,scope:normal.scope,start_url:normal.start_url,display:'standalone'});
  });
});

describe('Christmas theme', () => {
  const theme = readFileSync('site-assets/christmas-theme.css', 'utf8');
  it('greets the new year in the same slot, without a layout shift', () => {
    expect(theme).toContain('[data-seasonal="eve"] body[data-page="home"] .hero-copy::before');
    expect(theme).toContain('HAPPY NEW YEAR');
  });
  it('uses Cinejoy\'s exact pixel snow and animated light artwork', () => {
    expect(theme).toContain("url('/assets/christmas-snow-cap.svg')");
    expect(theme).toContain("url('/assets/christmas-lights.svg')");
    expect(theme).toContain('image-rendering: pixelated');
    const snow = readFileSync('assets/christmas-snow-cap.svg', 'utf8');
    const lights = readFileSync('assets/christmas-lights.svg', 'utf8');
    expect(snow).toContain('shape-rendering="crispEdges"');
    expect(snow).toContain('viewBox="0 0 265 8"');
    expect(snow).toContain('fill="#bcd4ee"');
    expect(lights).toContain('shape-rendering="crispEdges"');
    expect(lights).toContain('viewBox="0 0 265 13"');
    expect(lights).toContain('class="bulb"');
    expect(lights).toContain('--dur: 3.15s');
    expect(lights).toContain('@keyframes twinkle');
    expect(lights).toContain('prefers-reduced-motion');
  });
  it('keeps the mobile drawer fixed and hides its lights while open', () => {
    const mobile = theme.slice(theme.indexOf('@media (max-width:900px)'), theme.indexOf('html.christmas-brand .brand-text::after'));
    expect(mobile).toContain('html.christmas-brand .nav-links { position: fixed; }');
    expect(mobile).toContain('html.christmas-brand .nav:has(.nav-links.open)::after { display: none; }');
    expect(mobile).not.toContain('padding-top: 38px');
  });
  it('frames the existing footer brand with pixel snow, trees, gifts and snowmen', () => {
    expect(theme).toContain("url('/assets/christmas-footer-scene.svg')");
    expect(theme).toContain('html.christmas-brand .footer .footer-brand');
    expect(theme).toContain('padding-top: 154px');
    expect(theme).toContain('aspect-ratio: 310 / 60');
    const ground = theme.slice(theme.indexOf('html.christmas-brand .footer::after'), theme.indexOf('html.christmas-brand .footer .footer-brand'));
    expect(ground).toContain("url('/assets/christmas-snow-cap.svg')");
    expect(ground).toContain('left: 0');
    expect(ground).toContain('right: 0');
    expect(ground).toContain('width: 100%');
    expect(theme).toContain('html.christmas-brand .footer .footer-brand {\n  position: absolute;\n  top: 48px;');
    const scene = readFileSync('assets/christmas-footer-scene.svg', 'utf8');
    expect(scene).toContain('shape-rendering="crispEdges"');
    expect(scene).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(scene).toContain('id="festive-snowman"');
    expect(scene).toContain('id="festive-tree"');
    expect(scene).toContain('id="festive-gift"');
    expect(scene).toContain('fill="#bcd4ee"');
  });
  it('wears the hat on the title, with a phone placement of its own', () => {
    expect(theme).toContain('#heroTitle::before');
    expect(theme).toMatch(/@media \(max-width:699px\)[\s\S]*#heroTitle::before/);
    expect(theme).not.toContain('hero-media::after');
  });
  it('frosts the terrain rather than recolouring it completely', () => {
    expect(theme).toContain('.hero-topo { color:');
  });
});
