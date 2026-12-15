#!/usr/bin/env node
/* Optional static offload. No production linking occurs unless F1_ASSET_PROJECT
   is set. Pages and Vercel must build identical assets before HTML is linked. */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = join(root, 'dist');
const output = join(root, 'pages-static');
const script = fileURLToPath(import.meta.url);
const dirs = ['bundles', 'font-cache', 'assets'];
const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function labelOf(value) {
  const label = String(value || '').trim().toLowerCase();
  if (!labelPattern.test(label)) throw new Error('Use the Pages project label only (for example freef1-assets), not a URL.');
  return label;
}
function deploymentOrigin(value, label) {
  const url = new URL(value);
  const suffix = `.${label}.pages.dev`;
  const prefix = url.hostname.endsWith(suffix) ? url.hostname.slice(0, -suffix.length) : '';
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash || !/^[a-f0-9]{7,64}$/.test(prefix)) throw new Error('Expected a deployment-specific HTTPS Pages origin for this project.');
  return url.origin;
}
function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symlink not allowed in assets: ${path}`);
    return entry.isDirectory() ? files(path) : entry.isFile() ? [path] : [];
  }).sort();
}
function fingerprint() {
  const hash = createHash('sha256');
  hash.update('freef1-static-offload-v1\0');
  hash.update(readFileSync(script));
  for (const dir of dirs) {
    const path = join(dist, dir);
    if (!existsSync(path)) throw new Error(`Missing build output: ${dir}`);
    for (const file of files(path)) {
      const name = relative(dist, file).replaceAll('\\', '/');
      const data = readFileSync(file);
      hash.update(`${name}\0${data.length}\0`); hash.update(data); hash.update('\0');
    }
  }
  return hash.digest('hex');
}
// These are build-owned public static paths, not page routes or API endpoints.
function rewrite(text, origin, { head = false } = {}) {
  const body = text
    .replace(/(?<![a-zA-Z0-9:/])\/(assets|bundles|font-cache)\//g, `${origin}/$1/`)
    /* Social previews have to be absolute, so crawlers request them from whichever host
       the page names. Offload them too, or every share and every manifest icon still
       counts as a Vercel CDN request. */
    .replace(/https?:\/\/(?:www\.)?freef1\.online\/(assets|bundles|font-cache)\//g, `${origin}/$1/`);
  if (!head) return body;
  /* The stylesheet is render-blocking and now lives on another host, so the browser cannot
     parse a single rule until it has resolved DNS and finished a TLS handshake. Opening the
     connection in the first bytes of the document moves that wait off the critical path. */
  return body.replace(/<head>/i, `<head>\n<link rel="preconnect" href="${origin}" crossorigin>`);
}

function heads(text, origin) {
  const split = text.search(/<head>/i);
  if (split < 0) return rewrite(text, origin);
  const close = text.search(/<\/head>/i);
  return close < 0 ? rewrite(text, origin, { head: true }) : rewrite(text.slice(0, split), origin) + rewrite(text.slice(split, close), origin, { head: true }) + rewrite(text.slice(close), origin);
}
// JSON files cannot be rewritten inline like HTML, so each target page must also keep its
// origin-relative twin on Cloudflare. The manifests stay at the site root because browsers
// fetch a manifest same-origin; only their icon paths move.
const mirrored = ['manifest.webmanifest', 'manifest-christmas.webmanifest'];
const manifests = () => mirrored.map(file => join(dist, file)).filter(file => existsSync(file));
function staged(path) {
  const target = join(output, path);
  mkdirSync(join(target, '..'), { recursive: true });
  return target;
}
function pages(label, value) {
  const origin = deploymentOrigin(value, label);
  const digest = fingerprint();
  rmSync(output, { recursive: true, force: true }); mkdirSync(output, { recursive: true });
  for (const dir of dirs) cpSync(join(dist, dir), join(output, dir), { recursive: true });
  for (const file of files(join(output, 'bundles'))) {
    if (!/\.(?:js|css)$/.test(file)) continue;
    const source = readFileSync(file, 'utf8'); const transformed = rewrite(source, origin);
    if (transformed !== source) writeFileSync(file, transformed);
  }
  for (const file of manifests()) {
    const source = readFileSync(file, 'utf8'); const transformed = rewrite(source, origin);
    if (transformed === source && /\/assets\//.test(source)) throw new Error(`${file} still points at its own origin`);
    writeFileSync(staged(relative(dist, file)), transformed);
  }
  const metadata = { version: 1, origin, fingerprint: digest };
  writeFileSync(join(output, 'release.json'), JSON.stringify(metadata) + '\n');
  writeFileSync(join(output, '_headers'), '/bundles/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=31536000, immutable\n/font-cache/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=31536000, immutable\n/assets/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=31536000, immutable\n/release.json\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=0, must-revalidate\n');
  writeFileSync(join(output, '404.html'), '<!doctype html><title>Not found</title><h1>Not found</h1>\n');
  console.log(`Static assets prepared: ${files(output).length} files, fingerprint ${digest}`);
}
async function json(url) {
  const r = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Release metadata HTTP ${r.status}`);
  const text = await r.text(); if (text.length > 4096) throw new Error('Release metadata too large');
  return JSON.parse(text);
}
async function link(label) {
  const digest = fingerprint();
  const endpoint = `https://${label}.pages.dev/release.json`;
  let lastError;
  for (let attempt = 0; attempt < 18; attempt++) {
    try {
      const live = await json(endpoint); const origin = deploymentOrigin(live.origin, label);
      if (live.version !== 1 || live.fingerprint !== digest) throw new Error('Pages release does not match this build');
      const pinned = await json(`${origin}/release.json`);
      if (pinned.version !== 1 || pinned.origin !== origin || pinned.fingerprint !== digest) throw new Error('Pinned release does not match');
      let count = 0;
      for (const path of files(dist)) {
        if (!path.endsWith('.html')) continue;
        const source = readFileSync(path, 'utf8'); const transformed = heads(source, origin);
        if (source !== transformed) { writeFileSync(path, transformed); count++; }
      }
      if (!count) throw new Error('No HTML was linked');
      let linkedManifests = 0;
      for (const file of manifests()) {
        const source = readFileSync(file, 'utf8'); const transformed = rewrite(source, origin);
        if (transformed === source) throw new Error('Manifest was not linked');
        if (JSON.parse(transformed).icons.some(icon => /^(?:https?:)?\/\/(?:www\.)?freef1\.online\//.test(String(icon.src)))) throw new Error('Manifest icon still on the site origin');
        writeFileSync(file, transformed); linkedManifests++;
      }
      /* The pages and manifests now name the Pages origin, so Vercel keeps no copy of these: a
         file served from both origins is billed twice and can drift. The staged set under
         pages-static/ is the only copy that ships to Cloudflare. */
      for (const dir of dirs) rmSync(join(dist, dir), { recursive: true, force: true });
      console.log(`Linked ${count} HTML files and ${linkedManifests} manifests to verified release ${origin}; pruned local ${dirs.join(', ')}`); return;
    } catch (error) { lastError = error; if (attempt < 17) await new Promise(r => setTimeout(r, 5000)); }
  }
  if (lastError?.message === 'Pages release does not match this build' || lastError?.message === 'Pinned release does not match') {
    // A stale Pages release must not take the whole site down: dist still has every asset.
    console.warn(`Static asset release mismatch; using local assets instead: ${lastError.message}`);
    return;
  }
  throw lastError;
}
function configure(label) {
  const path = join(root, 'vercel.json'); const json = JSON.parse(readFileSync(path, 'utf8'));
  const csp = json.headers.flatMap(r => r.headers || []).find(h => h.key === 'Content-Security-Policy');
  if (!csp) throw new Error('CSP header not found');
  const allowed = `https://*.${label}.pages.dev`;
  const parts = csp.value.split(';').map(s => s.trim()).filter(Boolean);
  for (const directive of ['script-src', 'style-src', 'font-src', 'img-src']) {
    const i = parts.findIndex(x => x.startsWith(`${directive} `));
    if (i < 0) throw new Error(`CSP ${directive} missing`);
    if (!parts[i].split(/\s+/).includes(allowed)) parts[i] += ` ${allowed}`;
  }
  csp.value = parts.join('; ');
  writeFileSync(path, JSON.stringify(json, null, 2) + '\n');
  console.log(`Configured asset CSP for ${label}.pages.dev`);
}
const [action, arg] = process.argv.slice(2);
if (action === 'configure') configure(labelOf(arg));
else if (action === 'pages') pages(labelOf(arg), process.env.CF_PAGES_URL);
else if (action === 'link') {
  if (process.env.F1_ASSET_PROJECT) await link(labelOf(process.env.F1_ASSET_PROJECT));
  else console.log('Static offload not configured; Vercel assets remain local.');
} else throw new Error('Usage: static-origin.mjs configure <project-label> | pages <project-label> | link');
