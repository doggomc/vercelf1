/* One constructor card of the teams list, in the markup the list has always used. The season on
   show fills the cards from the grid's own roster; another season fills the same cards from that
   season's index, so a card of any season is drawn here. */

export type TeamCard = {
  name: string;
  href: string;
  color: string;
  /** The logo of that season; '' when the site has none, and the box is then left out. */
  logo: string;
  /** The archive's logo is a tile with a background of its own, shown at the box's full size. */
  tile?: boolean;
  /** The car of that season: a cut-out render, or a photograph where `photo` is set; null when
   *  the site has neither. */
  car: { src: string; alt: string; width: number; height: number; photo?: boolean } | null;
  /** The championship position; '' when the season has not placed the team. */
  position: string;
  /** Beside the name: "P3 · 120 pts", or the season for a team the standings do not place. */
  meta: string;
  drivers: Array<{ name: string; face: string }>;
};

export type TeamCardRenderer = (cards: TeamCard[]) => string;

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));

export const teamCards: TeamCardRenderer = (cards) => cards.map((card, index) => {
  const loading = index < 6 ? 'eager' : 'lazy';
  const chips = card.drivers.map((driver) =>
    `<span class="tm-chip">${driver.face ? `<img class="tm-chip-face" src="${esc(driver.face)}" alt="" width="20" height="20" loading="lazy" decoding="async">` : ''}${esc(driver.name)}</span>`).join('');
  return `<a class="tm-card card card-hover rise" href="${esc(card.href)}" style="--team:${esc(card.color)};--rise-delay:${Math.min(index, 10) * 35}ms" aria-label="${esc(`${card.name}, ${card.meta}`)}">`
    + `<div class="tm-head"><div class="tm-id">`
    + (card.logo ? `<span class="tm-logo-box"><img class="tm-logo${card.tile ? ' is-tile' : ''}" src="${esc(card.logo)}" alt="" width="56" height="56" loading="${loading}" decoding="async"></span>` : '')
    + `<div><p class="tm-name">${esc(card.name)}</p><p class="tm-meta num">${esc(card.meta)}</p></div>`
    + `</div>${card.position ? `<span class="tm-pos" aria-hidden="true">${esc(card.position)}</span>` : ''}</div>`
    + (card.car ? `<img class="tm-car${card.car.photo ? ' is-photo' : ''}" src="${esc(card.car.src)}" alt="${esc(card.car.alt)}" width="${card.car.width}" height="${card.car.height}" loading="${loading}" decoding="async">` : '')
    + `<div class="tm-drivers">${chips}</div></a>`;
}).join('');
