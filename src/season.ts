/* The season the site shows, on its own.

   config.ts also holds the endpoints, and BACKEND_API is read from import.meta.env at module
   load. Anything that only needs to know which year it is — the portrait URL rule, the build
   scripts that write pages — then drags an env lookup into plain Node, where import.meta.env
   does not exist and the build dies with "Cannot read properties of undefined (reading 'DEV')".

   Keeping the number here lets a build-time plugin render the same markup the browser renders
   without importing the browser's configuration. config.ts re-exports it, so every existing
   import keeps working. */

/* Typed as a number, not as the literal 2026, so the comparisons with 2026 elsewhere (the Haas
   line-up override, for one) still compile after it changes. */
export const SITE_SEASON: number = 2026;
