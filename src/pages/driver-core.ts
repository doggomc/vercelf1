/* What the Drivers grid and a driver's profile both need: the row shapes, the escaping, the
   labels and the one slug rule. Kept free of season logic and of the championship request, so a
   page whose season is baked in does not carry a fetch it never makes; the request is in
   src/pages/driver-standings.ts. */

import { slugify } from '../data/slugs';
import { TEAM_HEX } from '../data/team-hex';

export { slugify };

export type DriverRef = {
  driverId: string;
  givenName: string;
  familyName: string;
  permanentNumber?: string;
  code?: string;
  nationality?: string;
  dateOfBirth?: string;
};

export type StandingRow = {
  position: string;
  positionText?: string;
  points: string;
  wins: string;
  Driver: DriverRef;
  Constructors?: Array<{ name: string; constructorId: string }>;
};

/** Anything the API sends is data, not markup. */
export const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));

/**
 * The colour a team races in, falling back to the neutral grey for anyone the
 * roster does not know (a mid-season stand-in, say) rather than inventing a hue.
 */
export const teamColor = (name?: string) => (name && TEAM_HEX[name]) || 'var(--fg-4)';

/**
 * Constructors change their public name but not their team: the feed says
 * "RB F1 Team" where the grid and the standings say "Racing Bulls". Rows read
 * the same label a card does.
 */
const TEAM_LABEL: Record<string, string> = {
  'Red Bull': 'Red Bull Racing',
  'RB F1 Team': 'Racing Bulls',
  'Alpine F1 Team': 'Alpine',
  'Haas F1 Team': 'Haas',
  'Cadillac F1 Team': 'Cadillac',
};

export const teamName = (apiName: string) => TEAM_LABEL[apiName] ?? apiName;

/** The gap to the championship leader, as a table prints it: a dash for the leader. */
export function gapToLeader(points: string, leaderPoints: string): string {
  const gap = Number(leaderPoints) - Number(points);
  if (!Number.isFinite(gap)) return '\u2014';
  return gap > 0 ? `-${gap}` : '\u2014';
}

/** "Antonelli" on a card, "andrea-kimi-antonelli" in the URL. */
export const driverSlug = (driver: DriverRef) => slugify(`${driver.givenName} ${driver.familyName}`);

/** "Red Bull" or "Red Bull Racing" → "red-bull-racing" in /teams/<slug>/. */
export const teamSlug = (apiOrDisplayName: string) => slugify(teamName(apiOrDisplayName));

export function ordinal(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '\u2014';
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  return `${value}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[value % 10] ?? 'th'}`;
}
