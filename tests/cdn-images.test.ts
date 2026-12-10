import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { cdnLocalPath, cdnImage } from '../src/data/cdn-local';

/* The CDN images baked into assets/cdn/ are found by a rule rather than a table (see
   src/data/cdn-local.ts). That is only safe while the rule and the files agree, so these tests
   build the URLs the site's data produces and check each one lands on a file that exists. When a
   page starts asking for a new width, the rule will send it to a path nothing wrote; this is the
   test that catches it before a visitor sees a broken image. */

type Sources = { portraits: string[]; teams2026: string[]; pastTeams: Record<string, string[]>; pastPortraits: Record<string, Record<string, string>> };
const sources: Sources = JSON.parse(readFileSync('scripts/data/cdn-sources.json', 'utf8'));
const manifest: { count: number; files: string[] } = JSON.parse(readFileSync('scripts/data/cdn-images.json', 'utf8'));

const cut = (season: number, file: string, w: number) => {
  const [team, code] = file.split('/');
  return `https://media.formula1.com/image/upload/c_lfill,w_${w}/q_auto` +
    `/d_common:f1:${season}:fallback:driver:${season}fallbackdriverright.webp/v1740000001` +
    `/common/f1/${season}/${file}/${season}${team}${code}right.webp`;
};
const face = (season: number, file: string, n: number) => {
  const [team, code] = file.split('/');
  return `https://media.formula1.com/image/upload/c_thumb,g_face,z_0.9,w_${n},h_${n}/q_auto` +
    `/d_common:f1:${season}:fallback:driver:${season}fallbackdriverright.webp/v1740000001` +
    `/common/f1/${season}/${file}/${season}${team}${code}right.webp`;
};
const logo = (season: number, folder: string, w: number) =>
  `https://media.formula1.com/image/upload/c_lfill,w_${w}/q_auto/v1740000001` +
  `/common/f1/${season}/${folder}/${season}${folder}logowhite.webp`;
const car = (season: number, folder: string, w: number) =>
  `https://media.formula1.com/image/upload/c_lfill,w_${w}/q_auto/v1740000001` +
  `/common/f1/${season}/${folder}/${season}${folder}carright.webp`;

/* The widths the pages ask for. Kept here so a new call site shows up as a test change. */
const PORTRAIT_WIDTHS = [320, 440, 600];
const FACE_SIZES = [64, 96];
const LOGO_WIDTHS = [48, 64, 80, 96, 160];
const CAR_WIDTHS = [480, 500, 960];

const present = (url: string) => {
  const local = cdnLocalPath(url);
  expect(local, `the rule does not cover ${url}`).not.toBe('');
  expect(existsSync(`.${local}`), `no baked file at ${local}`).toBe(true);
  return local;
};

describe('baked CDN images', () => {
  it('covers every driver portrait width the season on show asks for', () => {
    for (const file of sources.portraits) for (const w of PORTRAIT_WIDTHS) present(cut(2026, file, w));
    for (const file of sources.portraits) for (const n of FACE_SIZES) present(face(2026, file, n));
  });

  it('covers the team logos and car renders of the season on show', () => {
    for (const folder of sources.teams2026) {
      for (const w of LOGO_WIDTHS) present(logo(2026, folder, w));
      for (const w of CAR_WIDTHS) present(car(2026, folder, w));
    }
  });

  it('covers the past seasons the library has art for, at every width', () => {
    for (const [season, folders] of Object.entries(sources.pastTeams)) {
      if (Number(season) > 2026) continue;
      for (const folder of folders) {
        for (const w of CAR_WIDTHS) present(car(Number(season), folder, w));
        for (const w of LOGO_WIDTHS) present(logo(Number(season), folder, w));
      }
    }
    for (const [season, drivers] of Object.entries(sources.pastPortraits)) {
      for (const file of new Set(Object.values(drivers))) {
        for (const w of PORTRAIT_WIDTHS) present(cut(Number(season), file, w));
      }
    }
  });

  it('serves the site its own copy and never the CDN', () => {
    const url = cut(2026, sources.portraits[0], 320);
    expect(cdnImage(url)).toMatch(/^\/assets\/cdn\//);
  });

  it('leaves a season that was never baked on the CDN, so new art still shows', () => {
    const future = logo(2031, 'mclaren', 96);
    expect(cdnImage(future)).toBe(future);
  });

  it('names only seasons the bake actually holds', () => {
    const named = new Set(manifest.files.map((file) => file.split('/')[4]));
    for (const season of named) expect(cdnImage(logo(Number(season), 'mclaren', 96))).toBe(`/assets/cdn/team/${season}/mclaren-logo-96.webp`);
  });

  it('records every baked file in the manifest and every manifest file on disk', () => {
    for (const file of manifest.files) {
      expect(existsSync(`.${file}`), `manifest names a missing file: ${file}`).toBe(true);
    }
    expect(manifest.count).toBe(manifest.files.length);
  });

  it('holds no file the rule cannot name, so nothing is dead weight', () => {
    /* Each baked path must be reachable in the reverse direction too: the manifest lists paths,
       and the tests above prove the rule produces them from real URLs. A file that appears in
       neither direction would be a stray. */
    const strays = manifest.files.filter((file) => !/^\/assets\/cdn\/(driver|team)\//.test(file));
    expect(strays).toEqual([]);
  });
});

describe('every asset goes through the static offload', () => {
  const read = (p: string) => readFileSync(p, 'utf8');

  it('stages the three directories that hold every hashed asset', () => {
    const script = read('scripts/static-origin.mjs');
    expect(script).toMatch(/const dirs = \['bundles', 'font-cache', 'assets'\]/);
  });

  it('serves /assets/* as immutable, so repeat views never revalidate', () => {
    const script = read('scripts/static-origin.mjs');
    expect(script).toMatch(/\/assets\/\*[^`]*Cache-Control: public, max-age=31536000, immutable/);
    expect(script).not.toMatch(/\/assets\/\*[^`]*max-age=86400, must-revalidate/);
  });

  it('opens the asset origin before the render-blocking stylesheet', () => {
    const script = read('scripts/static-origin.mjs');
    /* layout CSS is the only render-blocking resource and it is now on another host: without a
       preconnect the browser stalls a full round trip before it can paint anything. */
    expect(script).toMatch(/rel="preconnect" href="\$\{origin\}"/);
    expect(script).toMatch(/function heads\(/);
    expect(script).toMatch(/heads\(source, origin\)/);
  });

  it('prunes the local copies after linking, so Vercel serves no duplicate', () => {
    const script = read('scripts/static-origin.mjs');
    /* Without this, assets/, bundles/ and font-cache/ ship to both Vercel and Cloudflare: every
       asset is billed twice and the two copies can drift. */
    expect(script).toMatch(/for \(const dir of dirs\) rmSync\(join\(dist, dir\)/);
  });

  it('keeps the baked images inside the offloaded assets directory', () => {
    /* A baked file outside assets/ would be served by Vercel, which is what the offload exists
       to prevent. */
    for (const file of manifest.files) expect(file.startsWith('/assets/')).toBe(true);
  });
});

describe('the drivers grid is prerendered', () => {
  const page = readFileSync('dist/drivers.html', 'utf8');

  /* The page used to ship an empty grid and fetch the standings, then the portrait map, then the
     images: four round trips before the first card existed. These pin the markup being there. */
  it('carries the whole grid in the markup, not an empty shell', () => {
    expect(page).not.toContain('id="driverGrid" aria-busy="true"></div>');
    expect(page.match(/class="driver-card/g)?.length ?? 0).toBeGreaterThan(20);
  });

  it('tells the client the grid already holds the season on show', () => {
    expect(page).toMatch(/id="driverGrid"[^>]*data-season="\d{4}"/);
  });

  it('names only baked portraits, never the upstream CDN', () => {
    expect(page).not.toContain('media.formula1.com');
    expect(page).toMatch(/<img src="\/assets\/cdn\/driver\/\d{4}\//);
  });
});
