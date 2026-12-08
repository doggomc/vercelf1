/* One driver card. The grid the page paints first and another season's grid both draw it, so a
   card looks the same in every season; the caller supplies the team colour of the era, the
   profile the driver has and, for a past season, that season's flags. A driver the build wrote no
   profile for is plain text, not a link to a page that was never written. A season that has not
   raced yet has no position to print, so its caller names the standing the card shows instead. */
import { NATIONALITY_FLAG } from '../data/driver-flags';
import { portrait } from '../data/driver-portraits';
import { flagHtml } from '../data/flags';
import { esc, type StandingRow } from './driver-core';

/* The constructors on the grid, in the colours they race. A card needs a colour and nothing else
   from the roster module. */
export const TEAM_HEX: Record<string, string> = {
  McLaren: '#FF8000', Ferrari: '#DC0000', 'Red Bull': '#1E41FF', Mercedes: '#00D2BE',
  Williams: '#005AFF', 'Aston Martin': '#006F62', Alpine: '#FF0080', Haas: '#B6BABD',
  Audi: '#E62213', 'RB F1 Team': '#6692FF', 'Racing Bulls': '#6692FF', Cadillac: '#B4A07A',
};

/** The colour a card of the season on show wears: the roster's own, with the feed's " F1 Team"
 *  suffix dropped, and a neutral grey for anyone the roster does not know. */
export const teamColor = (name: string) => TEAM_HEX[name] ?? TEAM_HEX[name.replace(/ F1 Team$/, '')] ?? '#7e8188';

export function card(row: StandingRow, index: number, color: string, href: string | null,
  flag: string = NATIONALITY_FLAG[row.Driver.nationality ?? ''] ?? '', standing: string = ''): string {
  const driver = row.Driver;
  const team = row.Constructors?.[0]?.name ?? '';
  const number = driver.permanentNumber ?? driver.code ?? '';
  const first = driver.givenName.trim();
  const last = driver.familyName.trim();
  const delay = Math.min(index, 9);
  const style = `style="--team:${esc(color)};--rise-delay:${delay * 40}ms"`;
  /* What the card says about the driver: his position and points, or the line a grid that has not
     raced yet is given. */
  const line = standing || `P${row.position} · ${row.points} pts`;
  const open = href
    ? `<a class="driver-card card card-hover rise" ${style} href="${esc(href)}" aria-label="${esc(`${first} ${last}`)}, ${esc(team)}, ${standing ? esc(line) : `P${esc(row.position)}, ${esc(row.points)} points`}">`
    : `<div class="driver-card card rise" ${style}>`;

  return `${open}
      <div class="driver-portrait">
        <span class="driver-plate" aria-hidden="true">${esc(number)}</span>
        <img src="${esc(portrait(driver.driverId, 320))}" alt="${esc(`${first} ${last}`)}" width="320" height="920" loading="${index < 5 ? 'eager' : 'lazy'}" decoding="async">
        <span class="driver-fade" aria-hidden="true"></span>
      </div>
      <div class="driver-body">
        <div class="driver-meta">
          ${flag ? flagHtml(flag) : ''}
          <span class="driver-standing">${esc(line)}</span>
        </div>
        <p class="driver-name"><span class="driver-first">${esc(first)}</span><span class="driver-last">${esc(last)}</span></p>
        <p class="driver-team"><span class="driver-swatch" aria-hidden="true" style="background:${esc(color)}"></span>${esc(team)}</p>
      </div>
    </${href ? 'a' : 'div'}>`;
}

/** What draws one card: the page hands this to its season switcher. */
export type CardRenderer = typeof card;
