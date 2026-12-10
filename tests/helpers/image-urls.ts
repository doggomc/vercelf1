/* Helpers for the assertions that name an image.

   A driver portrait and a team's logo or car now resolve to the site's own copy under /assets/cdn/
   when the art was baked (src/data/cdn-local.ts), and to the F1 media CDN when it was not. Both
   forms carry the same facts — the season folder, the team and code, and the render width — so a
   test asserts those facts rather than one spelling of the URL. */

/** The regex a portrait URL satisfies, baked or not: season, `<team>/<code>` and the width. */
export const portraitPattern = (season: number, team: string, code: string, width: number) =>
  new RegExp(`(/common/f1/${season}/${team}/${code}/\\d{4}${team}${code}right\\.webp|/assets/cdn/driver/${season}/${team}-${code}-(face-)?${width}\\.webp)`);

/** The regex a team logo URL satisfies, baked or not. */
export const logoPattern = (season: number, folder: string, width: number) =>
  new RegExp(`(/common/f1/${season}/${folder}/${season}${folder}logowhite\\.webp|/assets/cdn/team/${season}/${folder}-logo-${width}\\.webp)`);

/** The regex a car render URL satisfies, baked or not. */
export const carPattern = (season: number, folder: string, width: number) =>
  new RegExp(`(/common/f1/${season}/${folder}/${season}${folder}carright\\.webp|/assets/cdn/team/${season}/${folder}-car-${width}\\.webp)`);
