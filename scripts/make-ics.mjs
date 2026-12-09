#!/usr/bin/env node
/* Regenerate site-assets/calendar/f1.ics from the active season's calendar.

     node scripts/make-ics.mjs           write the file
     node scripts/make-ics.mjs --check   fail if the committed file is out of date

   The output is deterministic (fixed DTSTAMP), so --check is a plain comparison.
   Run it again after switching the site to another season or after scripts/fetch-calendar.py. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const FILE = 'site-assets/calendar/f1.ics';
const server = await createServer({
  configFile: false, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const { schedule, SCHEDULE_SEASON: season } = await server.ssrLoadModule('/src/data/schedule.ts');
  /* The rounds, preceded by the season's pre-season testing days when it has any. */
  const { calendar } = await server.ssrLoadModule('/src/services/weekend.ts');
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (ts) => { const d = new Date(ts); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`; };
  const esc = (value) => value.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//FreeF1//${season} Formula 1 Calendar//EN`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:Formula 1 ${season} — FreeF1`, `X-WR-CALDESC:Every ${season} Formula 1 practice, sprint, qualifying and race session${calendar.length > schedule.length ? ', and the pre-season testing days' : ''}.`,
  ];
  for (const event of calendar) {
    const isTesting = event.round === 0;
    for (const session of event.sessions) {
      const end = session.ts + (isTesting ? (session.windowMs ?? 8 * 3_600_000) : (session.slug === 'race' ? 2 : 1) * 3_600_000);
      lines.push(
        /* The UID keeps the address the calendar was first published under: changing it would
           duplicate every event for the people already subscribed. */
        'BEGIN:VEVENT', `UID:f1-${season}-${isTesting ? 'testing' : `r${event.round}`}-${session.slug}@freef1.netlify.app`, `DTSTAMP:${season}0101T000000Z`,
        `DTSTART:${stamp(session.ts)}`, `DTEND:${stamp(end)}`, `SUMMARY:F1 ${event.name}: ${session.name}`,
        `LOCATION:${esc(`${event.circuit}, ${event.locality}, ${event.country}`)}`,
        `DESCRIPTION:${isTesting ? 'Pre-season testing' : `Round ${event.round} of ${schedule.length}`} · Watch live on FreeF1: https://www.freef1.online/cockpit`, 'END:VEVENT',
      );
    }
  }
  lines.push('END:VCALENDAR');
  const text = lines.join('\r\n') + '\r\n';
  if (process.argv.includes('--check')) {
    const current = readFileSync(FILE, 'utf8');
    if (current !== text) { console.error(`${FILE} is out of date for ${season}; run: node scripts/make-ics.mjs`); process.exit(1); }
    console.log(`${FILE} matches the ${season} calendar (${schedule.length} rounds, ${calendar.length - schedule.length} testing events)`);
  } else {
    writeFileSync(FILE, text);
    console.log(`${FILE} written for ${season}: ${schedule.length} rounds, ${calendar.reduce((n, e) => n + e.sessions.length, 0)} sessions`);
  }
} finally {
  await server.close();
}
