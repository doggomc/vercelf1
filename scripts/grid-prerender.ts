/* /drivers shipped an empty shell and a to-do list: the grid element carried aria-busy="true"
   and the page fetched the standings, then the portrait map, then twenty images before a single
   card could be seen. Every one of those was a round trip the browser had to finish first, four
   or five in a row before the first pixel.

   The card markup is the same markup the client renders, so it is rendered here once at build
   time from the baked season the client already trusts and written straight into the template.
   The page then paints on the first round trip. The entry module still runs and still owns the
   season switcher; it simply finds the grid already full for the season on show.

   Kept separate from scripts/driver-pages.ts, which writes the profile pages under
   /drivers/<slug>/. This touches one file, dist/drivers.html, and nothing else. */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { finalizeHtml } from './finalize-html';
import { SEASON_2026 } from '../src/data/season-2026';
import { portraitOf } from '../src/data/driver-portraits';
import { card, teamColor } from '../src/pages/drivers-card';
import { driverSlug } from '../src/pages/driver-core';
/* src/config reads import.meta.env, which only Vite can resolve; a build-time plugin runs in
   plain Node. The calendar is env-free, and its length is the round count the note names. */
import { schedule } from '../src/data/schedule';

const ROOT = import.meta.dirname ? resolve(import.meta.dirname, '..') : resolve('.');
const DIST = resolve(ROOT, 'dist');

/* The two anchors the template carries. Both are asserted rather than assumed: a template that
   lost either one would silently ship an empty grid again, which is the bug this fixes. */
const GRID = '<div class="driver-grid" id="driverGrid" aria-busy="true"></div>';
const NOTE = '<p class="driver-note" id="driversStatus">Loading the 2026 grid…</p>';

export function gridPrerender(): Plugin {
  return {
    name: 'freef1-grid-prerender',
    apply: 'build',
    /* Order 'post' so this runs after finalizeHtml has versioned the fonts: the cards name
       portrait URLs, not fonts, so either order works today, but a later change to the card
       markup must not be the thing that decides it. */
    closeBundle: {
      order: 'post',
      handler() {
        finalizeHtml();
        const page = resolve(DIST, 'drivers.html');
        if (!existsSync(page)) throw new Error('Missing dist/drivers.html');
        const html = readFileSync(page, 'utf8');

        for (const anchor of [GRID, NOTE]) {
          if (!html.includes(anchor)) throw new Error(`drivers.html no longer carries ${anchor}`);
        }

        const rows = SEASON_2026.drivers;
        const cards = rows.map((row, index) =>
          card(row, index, teamColor(row.Constructors?.[0]?.name ?? ''),
            `/drivers/${driverSlug(row.Driver)}/`, undefined, undefined,
            portraitOf(row.Driver.driverId, 320))).join('');

        const note = `${rows.length} drivers · after round ${SEASON_2026.round} of ${schedule.length} · ordered by championship position`;

        /* aria-busy is dropped: the grid is not busy. The client's showCurrent() sets it again
           only when the visitor asks for another season. */
        /* data-season tells showCurrent() the grid already holds the season on show, so the
           client leaves the painted markup alone instead of throwing it away and redrawing it. */
        const out = html
          .replace(GRID, `<div class="driver-grid" id="driverGrid" data-season="${SEASON_2026.season}">${cards}</div>`)
          .replace(NOTE, `<p class="driver-note" id="driversStatus">${note}</p>`);

        if (out === html) throw new Error('The grid was not written');
        writeFileSync(page, out);
        console.log(`drivers grid prerendered: ${rows.length} cards, ${out.length - html.length} bytes of markup`);
      },
    },
  };
}
