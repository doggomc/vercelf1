# Baked 2026 season

The 2026 season is frozen into the repo, so the site shows it without asking formula1.com or the
Jolpica API for anything a visitor looks at.

## What is baked

| What | Where | Refreshed by |
| --- | --- | --- |
| Final standings, round 23, 23 race winners | `src/data/season-2026.json` | `node scripts/bake-season.mjs 2026` |
| 506 race, 132 sprint, 501 qualifying results | `src/data/season-2026-results.json` | same |
| Calendar and session times | `src/data/schedule-2026.ts` | hand-kept |
| Driver cut-outs, headshots, team logos, car renders | `assets/cdn/**` | `node scripts/bake-cdn-images.mjs` |
| The list of baked files | `scripts/data/cdn-images.json` | same |
| The art to bake (which drivers, which folders) | `scripts/data/cdn-sources.json` | `scripts/bake-cdn-images.mjs --dry-run` |

Every image is the official F1 media CDN artwork, downloaded once and served from `/assets/cdn/`.
Nothing is re-encoded: the files are the CDN's own WebP bytes.

## How an image URL resolves

`src/data/cdn-local.ts` turns a CDN URL into the local path by rule — season, team, code and the
render width are all in the URL already — and only answers with a local path when that season was
baked. Anything else (a season not yet baked) keeps its `media.formula1.com` URL, so new artwork
still appears before anyone runs the script.

The rule is verified in `tests/cdn-images.test.ts`: it builds every URL the pages can ask for and
fails if the file is not on disk. **If a page starts asking for a new width, that test fails before
a visitor sees a broken image.**

## Refreshing

```sh
node scripts/bake-season.mjs 2026        # standings + results from Jolpica
node scripts/bake-cdn-images.mjs         # every image the site can ask for
npm run build                            # check-build enforces size budgets
npx vitest run                           # 671 tests, incl. the CDN rule
```

A bake run only rewrites the manifest once it finishes, so an interrupted run changes nothing that
ships. Re-running skips files already on disk; delete `assets/cdn/` to force a fresh download.

## Adding a season to the bake

1. Add the season's drivers and team folders to `scripts/data/cdn-sources.json`.
2. Add the season's number to `BAKED_SEASONS` in `src/data/cdn-local.ts`.
3. Run the two scripts above. The tests will name anything missing.
