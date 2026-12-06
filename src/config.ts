/** Public endpoints only. Never put Render admin credentials in VITE_* variables. */
export const BACKEND_API = import.meta.env.DEV ? '/control-api' : (import.meta.env.VITE_BACKEND_URL || 'https://f1admin.onrender.com').trim().replace(/\/+$/, '');
export const SITE_CONFIG_CACHE_KEY = 'freef1_site_config_v2';
/* The season the site shows. Typed as a number, not as the literal 2026, so the comparisons with
   2026 elsewhere (the Haas line-up override, for one) still compile after it changes. */
export const SITE_SEASON: number = 2026;
/* Rounds in that season's calendar, for pages that name the count without loading the calendar.
   It must equal the calendar's length: tests/season-2027.test.ts and scripts/check-build.mjs fail
   when it does not. */
export const SEASON_ROUNDS: number = 23;
export const OPENF1_API = 'https://api.openf1.org/v1';
export const JOLPI = 'https://api.jolpi.ca/ergast/f1';
