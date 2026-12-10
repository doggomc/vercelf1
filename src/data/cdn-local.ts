/* The site's own copy of an F1 media CDN image, worked out from the URL by rule.

   scripts/bake-cdn-images.mjs downloads every portrait, headshot, team logo and car render the site
   can ask for into assets/cdn/, laid out as:

     …/common/f1/<season>/<team>/<code>/<season><team><code>right.webp  → driver/<season>/<team>-<code>-<w>.webp
     …  the same file at c_thumb,g_face,w_<n>                          → driver/<season>/<team>-<code>-face-<n>.webp
     …/common/f1/<season>/<folder>/<season><folder>logowhite.webp      → team/<season>/<folder>-logo-<w>.webp
     …/common/f1/<season>/<folder>/<season><folder>carright.webp       → team/<season>/<folder>-car-<w>.webp

   Deriving the path instead of shipping a table of 287 URLs keeps the map out of every bundle. A
   URL the rule does not recognise — a season not baked yet — keeps pointing at the CDN, so new
   artwork still shows. tests/cdn-images.test.ts fails if a baked file and the rule disagree. */

/* The seasons whose art was downloaded (scripts/bake-cdn-images.mjs). A season that is not here —
   next year's car, say — keeps its CDN URL and still shows, so the rule can never name a file
   nothing wrote. Kept as a short list rather than the full manifest for the shell's sake. */
const BAKED_SEASONS = new Set(['2024', '2025', '2026']);

/** The width or size a crop names: `c_lfill,w_440` or `c_thumb,g_face,w_64,h_64`. */
const widthOf = (url: string) => Number(/[,/]w_(\d+)/.exec(url)?.[1]) || null;

/** The local path for a CDN image, or '' when the rule does not cover it. */
export function cdnLocalPath(url: string): string {
  const width = widthOf(url);
  /* Everything after /common/f1/ is <season>/<path>; the season is also the filename's prefix. */
  const rest = /\/common\/f1\/(\d{4}\/.*)$/.exec(url)?.[1];
  if (!width || !rest) return '';
  const slash = rest.indexOf('/');
  const season = rest.slice(0, slash);
  const path = rest.slice(slash + 1);

  if (url.includes('c_thumb,g_face')) {
    const face = /^([a-z0-9]+)\/([a-z]{5,6}\d{1,2})\//.exec(path);
    return face
      ? `/assets/cdn/driver/${season}/${face[1]}-${face[2]}-face-${width}.webp`
      : `/assets/cdn/driver/${season}/fallback-face-${width}.webp`;
  }
  /* A driver cut-out: <team>/<code>/<season><team><code>right.webp */
  const cut = /^([a-z0-9]+)\/([a-z]{5,6}\d{1,2})\/\d{4}\1\2right\.webp$/.exec(path);
  if (cut) return `/assets/cdn/driver/${season}/${cut[1]}-${cut[2]}-${width}.webp`;
  /* A team logo or car render: <folder>/<season><folder>logo|car….webp */
  const art = /^([a-z0-9]+)\/\d{4}\1(logowhite|carright)\.webp$/.exec(path);
  if (art) return `/assets/cdn/team/${season}/${art[1]}-${art[2] === 'logowhite' ? 'logo' : 'car'}-${width}.webp`;
  if (path === `fallback/driver/${season}fallbackdriverright.webp`) return `/assets/cdn/driver/${season}/fallback-${width}.webp`;
  return '';
}

/** The site's own copy of a CDN image, or the CDN URL when the image was not baked. */
export const cdnImage = (url: string): string => {
  const local = cdnLocalPath(url);
  return local && BAKED_SEASONS.has(local.split('/')[4]) ? local : url;
};
