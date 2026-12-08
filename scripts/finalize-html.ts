/* The last pass over every built page, run once the page generators have written theirs. It
   leaves a page with nothing to fetch from its own origin but itself:
   - the font declarations are inlined and point at content-addressed copies under /font-cache,
   - the favicon is a data URI and the touch icon a content-addressed copy,
   - the seasonal script is inlined and its stylesheet travels in the stylesheet that already
     paints the site chrome, so a document does not carry it on every visit.
   Rollup runs closeBundle hooks in parallel, so each page generator calls this when it is done;
   every step is a plain replacement of a tag that is there once, so a second call changes nothing. */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');

const SEASONAL_TAG = '<link rel="stylesheet" href="/christmas-theme.css">';
const SEASONAL_MARK = '/* freef1-seasonal */';
/* A selector only the stylesheets that paint the navigation and the brand mark define. */
const CHROME = '.brand-mark';

const htmlFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return ['assets', 'bundles', 'font-cache'].includes(entry.name) ? [] : htmlFiles(path);
  return entry.name.endsWith('.html') ? [path] : [];
});

/** The root-relative stylesheets a page links; the offload has not rewritten them yet at this point. */
const linkedStylesheets = (html: string): string[] => [...html.matchAll(/<link\b[^>]*>/g)]
  .map((match) => match[0])
  .filter((tag) => /rel="stylesheet"/.test(tag))
  .map((tag) => /href="(\/bundles\/[^"]+\.css)"/.exec(tag)?.[1])
  .filter((href): href is string => !!href);

export function finalizeHtml(dist: string = DIST): void {
  if (!existsSync(dist)) return;
  const fontDir = join(dist, 'assets/fonts');
  const cssFile = join(dist, 'fonts.css');
  if (!existsSync(cssFile)) throw new Error('Missing fonts.css');
  /* Only files referenced by CSS are included; missing references fail the build. */
  const versions = new Map<string, string>();
  for (const file of readdirSync(fontDir)) {
    if (!/\.woff2$/i.test(file)) continue;
    const data = readFileSync(join(fontDir, file));
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 16);
    versions.set(`/assets/fonts/${file}`, `/font-cache/${file.replace(/\.woff2$/i, `-${hash}.woff2`)}`);
  }
  const css = readFileSync(cssFile, 'utf8').replace(/\/assets\/fonts\/[a-z0-9.-]+\.woff2/gi, (path) => {
    const versioned = versions.get(path);
    if (!versioned) throw new Error(`Missing font: ${path}`);
    return versioned;
  });
  mkdirSync(join(dist, 'font-cache'), { recursive: true });
  for (const [original, versioned] of versions) cpSync(join(dist, original.slice(1)), join(dist, versioned.slice(1)));
  const favicon = `data:image/svg+xml;base64,${readFileSync(join(dist, 'assets/favicon.svg')).toString('base64')}`;
  const apple = readFileSync(join(dist, 'assets/apple-touch-icon.png'));
  const appleUrl = `/font-cache/apple-touch-icon-${createHash('sha256').update(apple).digest('hex').slice(0, 16)}.png`;
  writeFileSync(join(dist, appleUrl.slice(1)), apple);

  /* The seasonal layer is a script of a kilobyte and a half, which has to run before the page
     paints, and a stylesheet of three, which does not. The stylesheet goes into the chrome
     stylesheets the pages already load — with the hat it draws as a data URI, so the season costs
     no request of its own — and only a page that loads none of them carries it inline. */
  const seasonalScript = readFileSync(join(ROOT, 'site-assets/seasonal-brand.js'), 'utf8');
  const hat = readFileSync(join(ROOT, 'site-assets/christmas-hat.svg')).toString('base64');
  const seasonalStyle = `${SEASONAL_MARK}${readFileSync(join(ROOT, 'site-assets/christmas-theme.css'), 'utf8')
    .replace(/url\(['"]?\/christmas-hat\.svg['"]?\)/g, () => `url("data:image/svg+xml;base64,${hat}")`)}`;

  const pages = htmlFiles(dist);
  const linked = new Set(pages.flatMap((page) => linkedStylesheets(readFileSync(page, 'utf8'))));
  const carries = new Map<string, boolean>();
  for (const href of linked) {
    const file = join(dist, href.slice(1));
    if (!existsSync(file)) continue;
    const stylesheet = readFileSync(file, 'utf8');
    if (stylesheet.includes(SEASONAL_MARK)) { carries.set(href, true); continue; }
    if (!stylesheet.includes(CHROME)) continue;
    writeFileSync(file, stylesheet + seasonalStyle);
    carries.set(href, true);
  }

  for (const path of pages) {
    const original = readFileSync(path, 'utf8');
    const inlineSeasonal = linkedStylesheets(original).some((href) => carries.get(href))
      ? ''
      : `<style data-freef1-seasonal>${seasonalStyle}</style>`;
    let html = original
      .replace('<link rel="stylesheet" href="/fonts.css">', () => `<style data-freef1-fonts>${css}</style>`)
      .replace('<script src="/seasonal-brand.js"></script>', () => `<script>${seasonalScript}</script>`)
      .replace(SEASONAL_TAG, () => inlineSeasonal)
      .replaceAll('href="/assets/favicon.svg"', `href="${favicon}"`)
      .replaceAll('href="/assets/apple-touch-icon.png"', `href="${appleUrl}"`);
    for (const [from, to] of versions) html = html.replaceAll(`href="${from}"`, `href="${to}"`);
    if (html !== original) writeFileSync(path, html);
  }
}
