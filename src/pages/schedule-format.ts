/* Pure formatting helpers for /schedule, kept free of DOM access so unit tests
   can verify date ranges, countdown clocks and round naming deterministically,
   and kept independent of driver-core so neither /drivers nor /schedule pulls
   championship-table or theme-catalogue code it does not use. */

import { SEASON_FLAGS } from '../data/season-flags';
import { SCHEDULE_SEASON } from '../data/schedule';
import { slugify } from '../data/slugs';

export const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));

const TEAM_COLOR: Record<string, string> = {
  McLaren: '#FF8000',
  Ferrari: '#DC0000',
  'Red Bull': '#1E41FF',
  Mercedes: '#00D2BE',
  Williams: '#005AFF',
  'Aston Martin': '#006F62',
  'Alpine F1 Team': '#FF0080',
  Alpine: '#FF0080',
  'Haas F1 Team': '#B6BABD',
  Haas: '#B6BABD',
  Audi: '#E62213',
  Sauber: '#00E701',
  'RB F1 Team': '#6692FF',
  'Racing Bulls': '#6692FF',
  'Cadillac F1 Team': '#B4A07A',
  Cadillac: '#B4A07A',
};

const TEAM_LABEL: Record<string, string> = {
  'Red Bull': 'Red Bull Racing',
  'RB F1 Team': 'Racing Bulls',
  'Alpine F1 Team': 'Alpine',
  'Haas F1 Team': 'Haas',
  'Cadillac F1 Team': 'Cadillac',
};

export const winnerTeamName = (apiName: string) => TEAM_LABEL[apiName] ?? apiName;
export const winnerTeamColor = (apiName?: string) => (apiName && TEAM_COLOR[apiName]) || 'var(--fg-4)';
export const winnerDriverHref = (givenName: string, familyName: string) => `/drivers/${slugify(`${givenName} ${familyName}`)}/`;
export const winnerTeamHref = (apiName: string) => `/teams/${slugify(winnerTeamName(apiName))}/`;

/** The amber trophy beside a winner's name on a finished round's chip. */
export const TROPHY_SVG = '<svg class="sc-trophy" width="16" height="16" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M232,60H212V48a12,12,0,0,0-12-12H56A12,12,0,0,0,44,48V60H24A20,20,0,0,0,4,80V96a44.05,44.05,0,0,0,44,44h.77A84.18,84.18,0,0,0,116,195.15V212H96a12,12,0,0,0,0,24h64a12,12,0,0,0,0-24H140V195.11c30.94-4.51,56.53-26.2,67-55.11h1a44.05,44.05,0,0,0,44-44V80A20,20,0,0,0,232,60ZM28,96V84H44v28c0,1.21,0,2.41.09,3.61A20,20,0,0,1,28,96Zm160,15.1c0,33.33-26.71,60.65-59.54,60.9A60,60,0,0,1,68,112V60H188ZM228,96a20,20,0,0,1-16.12,19.62c.08-1.5.12-3,.12-4.52V84h16Z"/></svg>';

/** Host flag of every round of the season on show. */
export const ROUND_FLAGS: readonly string[] = SEASON_FLAGS[SCHEDULE_SEASON];

export function roundFlagCode(round: number, season: number): string {
  return SEASON_FLAGS[season]?.[round - 1] ?? '';
}

export function displayRoundName(event: { round: number; name: string; country: string; season?: number }): string {
  if (event.name === 'Barcelona-Catalunya Grand Prix') return 'Barcelona Grand Prix';
  // 2026 only: that year's Bahrain Grand Prix was held at Sepang.
  if ((event.season === undefined || event.season === 2026) && event.round === 16 && event.country === 'Malaysia' && event.name === 'Bahrain Grand Prix') {
    return 'Bahrain Grand Prix in Malaysia';
  }
  return event.name;
}

/** Circuit thumbnails are keyed by round inside a season's folder; 2026 art sits at the top level. */
export function circuitImageHref(event: { round: number; season: number }): string {
  const season = event.season;
  return season === 2026 ? `/assets/circuits/${event.round}.webp` : `/assets/circuits/${season}/${event.round}.webp`;
}

export function grandPrixSlug(event: {round: number; name: string; country: string; season?: number}): string { return slugify(displayRoundName(event)); }
export function grandPrixHref(event: {round: number; name: string; country: string; season: number}): string { return `/grand-prix/${event.season}/${grandPrixSlug(event)}/`; }

const pad2 = (n: number) => String(n).padStart(2, '0');

export function formatScheduleClock(targetTs: number, now: number = Date.now()): string {
  const delta = Math.max(0, Math.floor((targetTs - now) / 1000));
  if (delta <= 0) return 'Live';
  const days = Math.floor(delta / 86400);
  const hours = Math.floor((delta % 86400) / 3600);
  const minutes = Math.floor((delta % 3600) / 60);
  const seconds = delta % 60;
  const hms = `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}

export function formatWeekendRange(firstTs: number, lastTs: number, timeZone?: string): string {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(timeZone ? { timeZone } : {}),
  });
  const partsOf = (ts: number) => {
    const parts = fmt.formatToParts(ts);
    const day = parts.find((p) => p.type === 'day')?.value ?? '';
    const month = parts.find((p) => p.type === 'month')?.value ?? '';
    return { day, month };
  };
  const a = partsOf(firstTs);
  const b = partsOf(lastTs);
  if (a.month === b.month) {
    return a.day === b.day ? `${a.day} ${a.month}` : `${a.day}\u2013${b.day} ${b.month}`;
  }
  return `${a.day} ${a.month} \u2013 ${b.day} ${b.month}`;
}

export function formatSessionLong(ts: number, timeZone?: string): string {
  const opts = timeZone ? { timeZone } : {};
  const dayPart = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...opts,
  }).format(ts);
  const timePart = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    ...opts,
  }).format(ts);
  return `${dayPart} at ${timePart}`;
}

export function viewerTimeZoneLabel(tz?: string): string {
  const raw = tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return raw ? raw.replace(/_/g, ' ') : 'your time zone';
}
