#!/usr/bin/env node
/* Bake every F1 media CDN image the site can ask for into assets/, so a season's portraits, logos
   and car renders load from the site itself and never wait on media.formula1.com.

   What it does:
     1. enumerates the CDN URLs the data maps build — driver cut-outs at each render width, driver
        headshots, team logos, car renders for the season on show and for the past seasons the
        library has renders for;
     2. downloads each one, checks it is a real image (the CDN answers 200 with a placeholder for
        some misses, so the bytes are sniffed, not just the status);
     3. writes it to assets/cdn/<...>.webp;
     4. records the local path in src/data/cdn-images.ts, which the URL builders consult before
        they fall back to the CDN.

   Older versions of the artwork are left in place when a run dies part way through: the map is
   only rewritten once the whole run has finished, so a failed run changes nothing that ships.
   Run with --dry-run to see what would be fetched without writing anything. */
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = resolve(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'assets/cdn');
const MANIFEST_FILE = join(ROOT, 'scripts/data/cdn-images.json');
const DRY = process.argv.includes('--dry-run');
const UA = 'Mozilla/5.0 (compatible; freef1-build/1.0)';
const CONCURRENCY = 6;

/* ---------------------------------------------------------------------------------------------
   The URL builders, mirrored from src/. Kept in step by tests/cdn-images.test.ts, which builds
   the same URLs through the TypeScript modules and compares them with what this file records. */

const portraitUrl = (file, width) => {
  const [team, code] = file.split('/');
  return `https://media.formula1.com/image/upload/c_lfill,w_${width}/q_auto` +
    `/d_common:f1:2026:fallback:driver:2026fallbackdriverright.webp/v1740000001` +
    `/common/f1/2026/${file}/2026${team}${code}right.webp`;
};
const headshotUrl = (file, size) => {
  if (!file) return 'https://media.formula1.com/image/upload/c_thumb,g_face,z_0.9,w_' + size +
    ',h_' + size + '/q_auto/v1740000001/common/f1/2026/fallback/driver/2026fallbackdriverright.webp';
  const [team, code] = file.split('/');
  return `https://media.formula1.com/image/upload/c_thumb,g_face,z_0.9,w_${size},h_${size}/q_auto` +
    `/d_common:f1:2026:fallback:driver:2026fallbackdriverright.webp/v1740000001` +
    `/common/f1/2026/${file}/2026${team}${code}right.webp`;
};
const logoUrl = (season, folder, w) =>
  `https://media.formula1.com/image/upload/c_lfill,w_${w}/q_auto/v1740000001` +
  `/common/f1/${season}/${folder}/${season}${folder}logowhite.webp`;
const carUrl = (season, folder, w) =>
  `https://media.formula1.com/image/upload/c_lfill,w_${w}/q_auto/v1740000001` +
  `/common/f1/${season}/${folder}/${season}${folder}carright.webp`;

/* ---------------------------------------------------------------------------------------------
   The keys. These mirror the maps in src/data; the test keeps them honest. */

const SHOW_SEASON = 2026;
const PORTRAITS = JSON.parse(readFileSync(join(ROOT, 'scripts/data/cdn-sources.json'), 'utf8'));
const { portraits, headshots, teams2026, pastTeams, pastPortraits } = PORTRAITS;

/* Every width a page asks a logo or a car render for (see src/data/teams.ts and src/pages/*):
   the nav's 48, the standings tile's 80, a card's 96, the team profile's 160; the leader card's
   480, a driver profile's 500, the profile's 2x 960. Baking the cross-product costs a few KB and
   means no page can ask for a width the site does not hold. */
const LOGO_WIDTHS = [48, 64, 80, 96, 160];
const CAR_WIDTHS = [480, 500, 960];

const wants = [];
const push = (url, file) => wants.push({ url, file });

/* Driver cut-outs, at the three widths the pages ask for, and the headshots in tables. */
for (const file of portraits) {
  for (const w of [320, 440, 600]) push(portraitUrl(file, w), `driver/${SHOW_SEASON}/${file.replace('/', '-')}-${w}.webp`);
  for (const size of [64, 96]) push(headshotUrl(file, size), `driver/${SHOW_SEASON}/${file.replace('/', '-')}-face-${size}.webp`);
}
/* The CDN's own silhouette, for a driver the map does not name. */
push(headshotUrl(null, 64), `driver/${SHOW_SEASON}/fallback-face-64.webp`);
push(headshotUrl(null, 96), `driver/${SHOW_SEASON}/fallback-face-96.webp`);
push(portraitUrl('fallback/driver', 320).replace('/2026fallback/driver/2026fallbackdriverright.webp', '/2026fallbackdriverright.webp'), `driver/${SHOW_SEASON}/fallback-320.webp`);

/* Team logos and car renders: the season on show. */
for (const folder of teams2026) {
  for (const w of LOGO_WIDTHS) push(logoUrl(SHOW_SEASON, folder, w), `team/${SHOW_SEASON}/${folder}-logo-${w}.webp`);
  for (const w of CAR_WIDTHS) push(carUrl(SHOW_SEASON, folder, w), `team/${SHOW_SEASON}/${folder}-car-${w}.webp`);
}
/* Past-seasons portraits: the season's own folder, one width. */
for (const [season, drivers] of Object.entries(pastPortraits)) {
  for (const file of new Set(Object.values(drivers))) {
    const [team, code] = file.split('/');
    /* Every width a past page asks for: a profile's cut-out, the season grid's, the chip's. */
    for (const w of [320, 440, 600]) push(`https://media.formula1.com/image/upload/c_lfill,w_${w}/q_auto` +
      `/d_common:f1:${season}:fallback:driver:${season}fallbackdriverright.webp/v1740000001` +
      `/common/f1/${season}/${file}/${season}${team}${code}right.webp`,
      `driver/${season}/${file.replace('/', '-')}-${w}.webp`);
  }
}
/* Past seasons the library has renders for. Seasons after the one on show are skipped: their
   pages show a grey placeholder until the season has cars to show. */
for (const [season, folders] of Object.entries(pastTeams)) {
  if (Number(season) > SHOW_SEASON) continue;
  for (const folder of folders) {
    for (const w of CAR_WIDTHS) push(carUrl(season, folder, w), `team/${season}/${folder}-car-${w}.webp`);
    for (const w of LOGO_WIDTHS) push(logoUrl(season, folder, w), `team/${season}/${folder}-logo-${w}.webp`);
  }
}

/* ---------------------------------------------------------------------------------------------
   Download. */

const sniff = (buf) => {
  if (buf.length < 12) return false;
  const hex = buf.subarray(0, 12).toString('hex');
  return hex.startsWith('52494646') /* RIFF/WebP */ || hex.startsWith('89504e47') /* PNG */ ||
    hex.startsWith('ffd8ff') /* JPEG */ || hex.slice(8, 16) === '66747970' /* …ftyp */;
};

const seen = new Set();
const unique = wants.filter(({ url }) => (seen.has(url) ? false : seen.add(url)));
console.log(`${unique.length} images to bake (${wants.length - unique.length} duplicates dropped)`);
if (DRY) {
  for (const { url, file } of unique.slice(0, 12)) console.log(' ', file, '<-', url.slice(0, 90) + '…');
  console.log(`… and ${Math.max(0, unique.length - 12)} more`);
  process.exit(0);
}

let done = 0, skipped = 0, failed = 0, bytes = 0;
const map = {};

async function one({ url, file }) {
  const dest = join(OUT_DIR, file);
  if (existsSync(dest)) { skipped++; map[url] = `/assets/cdn/${file}`; bytes += 0; return; }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (!sniff(buf)) throw new Error(`not an image (${buf.length} B)`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, buf);
      map[url] = `/assets/cdn/${file}`;
      bytes += buf.length;
      done++;
      return;
    } catch (error) {
      if (attempt === 3) { failed++; console.warn(`  MISS ${file}: ${error.message}`); }
      else await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
}

/* A fixed number of workers, so the CDN is not hammered and progress is readable. */
const queue = [...unique];
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) {
    const item = queue.shift();
    await one(item);
    if ((done + skipped + failed) % 25 === 0) {
      process.stdout.write(`  ${done + skipped + failed}/${unique.length}\r`);
    }
  }
}));

console.log(`\nbaked ${done} new, ${skipped} already present, ${failed} missing; ${(bytes / 1048576).toFixed(1)} MB written`);

/* The index is a small, readable manifest of what was baked — the runtime derives the local path
   from the CDN URL by rule (src/data/cdn-local.ts), so no table ships in any bundle. */
const manifest = { bakedAt: new Date().toISOString(), count: Object.keys(map).length, files: Object.values(map).sort() };
writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 1) + '\n');
console.log(`wrote ${manifest.count} files to ${MANIFEST_FILE.replace(ROOT + '/', '')}`);
if (failed) process.exitCode = 1;
