import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { ROUND_FLAGS } from '../src/pages/schedule-format';

describe('CDN request efficiency', () => {
  it('does not prefetch navigation on hover or pointer down', () => {
    const shell = readFileSync('src/ui/shell.ts', 'utf8');
    expect(shell).not.toMatch(/rel\s*=\s*['"]prefetch['"]/);
    expect(shell).not.toMatch(/addEventListener\(['"]pointerover['"],\s*prefetch/);
    expect(shell).not.toMatch(/addEventListener\(['"]pointerdown['"],\s*prefetch/);
  });
  it('loads the session island as a versioned build chunk, not the unversioned script', () => {
    for (const file of ['src/ui/shell.ts', 'src/help.ts', 'src/404.ts']) {
      const source = readFileSync(file, 'utf8');
      expect(source).toContain("import('");
      expect(source).not.toContain("'/island.js'");
    }
    expect(readFileSync('vite.config.ts', 'utf8')).toContain("entryFileNames: 'bundles/[name]-[hash].js'");
  });
  it('provides a content-addressed schedule flag atlas for every round', () => {
    const source = readFileSync('src/pages/schedule.ts', 'utf8');
    const path = source.match(/SCHEDULE_FLAG_ATLAS = '(\/assets\/flags\/schedule-flags-[a-f0-9]+\.png)'/)?.[1];
    expect(path && existsSync(`.${path}`)).toBe(true);
    /* Every flag of every season the switcher offers has a cell in the atlas. */
    const codes = source.match(/FLAG_CODES = '([^']+)'/)?.[1].split(' ') ?? [];
    for (const code of ROUND_FLAGS) expect(codes).toContain(code);
    for (const code of ['bh', 'sa', 'pt', 'tr']) expect(codes).toContain(code);
    expect(source).toContain('data-circuit-src');
    expect(source).toContain("rootMargin: '1000px 0px'");
  });
  it('leaves a page with nothing to fetch from its own origin but itself', () => {
    /* Fonts, icons and the seasonal layer are inlined or content-addressed by the final pass,
       so the source tags it replaces are still there and the built pages no longer have them. */
    for (const file of ['index.html', 'driver.html', 'team.html', 'grand-prix.html', 'src/templates/driver.html', 'src/templates/team.html']) {
      const html = readFileSync(file, 'utf8');
      expect(html, file).toContain('<link rel="stylesheet" href="/fonts.css">');
      expect(html, file).toContain('<script src="/seasonal-brand.js"></script>');
      expect(html, file).toContain('<link rel="stylesheet" href="/christmas-theme.css">');
    }
    const finalPass = readFileSync('scripts/finalize-html.ts', 'utf8');
    for (const tag of ['<link rel="stylesheet" href="/fonts.css">', '<script src="/seasonal-brand.js"></script>', '<link rel="stylesheet" href="/christmas-theme.css">']) {
      expect(finalPass).toContain(tag);
    }
    if (existsSync('dist/index.html')) {
      const built = readFileSync('dist/index.html', 'utf8');
      for (const ref of ['href="/fonts.css"', '/seasonal-brand.js', '/christmas-theme.css', '/christmas-hat.svg']) expect(built).not.toContain(ref);
      expect(built).toContain('data-freef1-fonts');
    }
    /* Lazy chunk stylesheets are listed for the preload helper without a leading slash, and the
       helper used to answer "/" + path, which resolves against the page rather than the asset. */
    const config = readFileSync('vite.config.ts', 'utf8');
    expect(config).toContain('preloadFromModuleUrl()');
    expect(config).toContain('return\\s+"\\/"\\+dep');
    expect(config).toContain('import.meta.url');
    if (existsSync('dist/bundles')) {
      const helpers = readdirSync('dist/bundles').filter(file => file.endsWith('.js'))
        .map(file => readFileSync(`dist/bundles/${file}`, 'utf8')).filter(code => code.includes('modulepreload'));
      expect(helpers.length).toBeGreaterThan(0);
      for (const code of helpers) {
        expect(code).not.toMatch(/return\s*"\/"\+\w+\s*\}/);
        expect(code).toMatch(/new URL\([^)]*import\.meta\.url\)/);
      }
    }
  });
  it('bundles notice and outage styles into one on-demand stylesheet', () => {
    expect(readFileSync('src/styles/notice.css', 'utf8')).toContain("@import './outage.css'");
    expect(readFileSync('src/features/notice.ts', 'utf8')).not.toContain("import '../styles/outage.css'");
  });
  it('loads Weelo metadata from the configured backend rather than the frontend origin', () => {
    const source = readFileSync('src/features/catalogues.ts', 'utf8');
    expect(source).toContain('`${deps.backend}${WEELO_STATE}`');
    expect(readFileSync('src/config.ts', 'utf8')).toContain('https://f1admin.onrender.com');
  });
  it('caches content-addressed fonts and clean directory routes', () => {
    const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
    const cache = (path: string) => config.headers.find((rule: {source: string}) => rule.source === path)?.headers.find((header: {key: string}) => header.key === 'Cache-Control')?.value;
    expect(cache('/font-cache/:path*')).toContain('immutable');
    expect(cache('/schedule')).toContain('max-age=60');
    expect(cache('/grand-prix/:year/:slug/')).toContain('max-age=60');
    expect(cache('/assets/:path*')).toContain('max-age=86400');
    expect(cache('/assets/:path*')).toContain('s-maxage=604800');
    expect(cache('/manifest.webmanifest')).toContain('s-maxage=604800');
    expect(cache('/manifest-christmas.webmanifest')).toContain('s-maxage=604800');
  });
});
