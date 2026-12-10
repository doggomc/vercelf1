/* A driver page of a season that has not started: the entry the team index records, with no
   standings and no results to show. Loaded only for such a page, so a finished season's profile
   carries none of it. Every link on the page stays in the season it is about: the team, the
   teammate and the other drivers of the entry list open the pages of that same season. */
import { JOLPI, SITE_SEASON } from '../config';
import { CAR_PLACEHOLDER_SMALL } from '../data/car-placeholder';
import { bornFacts, displayName, splitName } from '../data/driver-facts';
import { NATIONALITY_FLAG } from '../data/driver-flags';
import { DRIVER_PORTRAIT, portrait } from '../data/driver-portraits';
import { seasonNumber } from '../data/driver-numbers';
import { driverWorldTitles } from '../data/driver-world-titles';
import { flagHtml } from '../data/flags';
import { pastDriverHref } from '../data/past-driver-seasons';
import { teamPageHref, teamSeasonPages, type LineupDriver, type TeamPage } from '../data/past-team-seasons';
import { PORTRAIT_ALIAS, portraitOfSeason } from '../data/portraits';
import { teamSeasonColor } from '../data/team-look';
import { driverSlug, esc } from './driver-core';

type Entered = { page: TeamPage; driver: LineupDriver };

/** The entry list of a season that has not started: every driver the team index records, each
 *  with the team he is entered for, in the order the teams are listed. */
export const enteredDrivers = (season: number): Entered[] =>
  teamSeasonPages(season).flatMap((page) => (page.drivers ?? []).map((driver) => ({ page, driver })));

/** One driver's entry in such a season, or null when the index records none for that name. */
export const entryOf = (slug: string, season: number): Entered | null =>
  enteredDrivers(season).find(({ driver }) => driverSlug(driver) === slug) ?? null;

/** The cut-out of a driver in that season's folder; the grid's portrait where it has none. */
const seasonPortrait = (driverId: string, season: number, width: 320 | 600): string => {
  const file = DRIVER_PORTRAIT[PORTRAIT_ALIAS[driverId] ?? driverId];
  return file ? portraitOfSeason(file, season, width) : portrait(driverId, width);
};

/** The season on show has the one address a driver page has always had; another season's page
 *  carries the year, and is linked only when the build wrote one. */
const driverHref = (driver: LineupDriver, year: number): string => {
  const slug = driverSlug(driver);
  return year === SITE_SEASON ? `/drivers/${slug}/` : pastDriverHref(displayName(driver.givenName, driver.familyName), year) ?? '';
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const setText = (id: string, value: string) => { const node = $(id); if (node) node.textContent = value; };
const show = (id: string, value: string) => { const node = $(id); if (node) node.innerHTML = value; };

export function paintFuture(slug: string, year: number): void {
  const entered = enteredDrivers(year);
  const mine = entered.find(({ driver }) => driverSlug(driver) === slug);
  if (!mine) return;
  const { page, driver } = mine;
  const team = page.name;
  const fullName = displayName(driver.givenName, driver.familyName);
  const { first, last } = splitName(driver.givenName, driver.familyName);
  const color = teamSeasonColor(page);
  const href = teamPageHref(page);
  const mate = entered.find((other) => other.page === page && other.driver !== driver) ?? null;

  document.title = `${fullName} — ${year} stats and results | FreeF1`;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute('content', `${fullName}, ${team}. Entered for the ${year} Formula 1 season; the results appear from the first round.`);

  $('dpHero')?.style.setProperty('--team', color);
  const crumb = $('dpCrumbDrivers') as HTMLAnchorElement | null;
  if (crumb) crumb.href = `/drivers?season=${year}`;
  setText('dpCrumb', fullName);
  const nameNode = $('dpName');
  if (nameNode) nameNode.innerHTML = `<span class="dp-first">${esc(first)}</span><span class="dp-last">${esc(last)}</span>`;
  /* The number the site knows for this season; the feed's record of the driver holds the number
     he is known by today, so it only fills a number the site has none for. */
  const number = seasonNumber(year, driver.driverId);
  setText('dpNumber', number);
  const flag = NATIONALITY_FLAG[driver.nationality] ?? '';
  show('dpTags', [
    flag ? `${flagHtml(flag)}<span>${esc(driver.nationality)}</span>` : '',
    '<span class="dp-dot" aria-hidden="true">·</span>',
    `<a class="dp-team-link" href="${esc(href)}"><span class="driver-swatch" aria-hidden="true" style="background:${esc(color)}"></span>${esc(team)}</a>`,
  ].filter(Boolean).join(''));

  /* Nothing has been raced, so every card holds a dash and says why. */
  for (const id of ['statChamp', 'statPoints', 'statWins', 'statPodiums', 'statPoles', 'statBest']) setText(id, '—');
  setText('statPointsNote', 'the season has not started');

  const photo = $('dpPhoto') as HTMLImageElement | null;
  if (photo) {
    photo.src = seasonPortrait(driver.driverId, year, 600);
    photo.width = 600; photo.height = 1875;
    photo.alt = `${fullName}, ${team} Formula 1 driver`;
  }
  setText('dpAboutName', fullName);
  setText('factCountry', driver.nationality || '—');
  setText('factBorn', '—');
  setText('factDebut', '—');
  const titles = driverWorldTitles(driver.driverId);
  setText('factTitles', titles === null ? '—' : String(titles));
  /* The entry list carries no number and no date of birth: the feed's own record of the driver
     has both, and the first race of his career is his debut. Neither is waited for. */
  void fetch(`${JOLPI}/drivers/${driver.driverId}.json`, { headers: { accept: 'application/json' } })
    .then((response) => (response.ok ? response.json() : null))
    .then((data: { MRData?: { DriverTable?: { Drivers?: Array<{ permanentNumber?: string; code?: string; dateOfBirth?: string }> } } } | null) => {
      const record = data?.MRData?.DriverTable?.Drivers?.[0];
      if (!record) return;
      setText('dpNumber', number || (record.permanentNumber ?? record.code ?? ''));
      const born = bornFacts(record.dateOfBirth);
      if (born) setText('factBorn', `${born.label}${born.age !== null ? ` (${born.age})` : ''}`);
    })
    .catch(() => { /* the facts stay as the page drew them */ });
  void fetch(`${JOLPI}/drivers/${driver.driverId}/results.json?limit=1`, { headers: { accept: 'application/json' } })
    .then((response) => (response.ok ? response.json() : null))
    .then((data: { MRData?: { RaceTable?: { Races?: Array<{ season?: string }> } } } | null) => {
      const debut = data?.MRData?.RaceTable?.Races?.[0]?.season;
      if (debut) setText('factDebut', debut);
    })
    .catch(() => { /* the debut stays a dash */ });

  show('dpProse', [
    `${fullName} is entered to drive for ${team} in the ${year} Formula 1 season.`,
    `The ${year} season has not started yet; the results appear here from the first round.`,
  ].map((line) => `<p>${esc(line)}</p>`).join(''));

  const body = $('dpResultsBody');
  if (body) {
    body.removeAttribute('aria-busy');
    body.innerHTML = `<tr><td colspan="6" class="dp-empty">The ${year} season has not started yet.</td></tr>`;
  }
  setText('dpResultsNote', 'No rounds completed yet this season.');

  setText('dpBattleTitle', mate ? `Teammate: ${mate.driver.familyName}` : 'Teammate');
  show('dpTeammate', mate
    ? `<div class="dp-battle">
        <span class="dp-battle-side"><span class="dp-battle-name">${esc(last)}</span></span>
        <span class="dp-vs">vs</span>
        <a class="dp-battle-side" href="${esc(driverHref(mate.driver, year))}"><span class="dp-battle-name">${esc(mate.driver.familyName)}</span></a>
      </div>
      <p class="dp-battle-note">The head-to-head begins with the first race.</p>`
    : '<p class="dp-muted">No teammate is listed yet.</p>');

  const teamCard = $('dpTeamCard') as HTMLAnchorElement | null;
  if (teamCard) {
    teamCard.style.setProperty('--team', color);
    teamCard.href = href;
    teamCard.setAttribute('aria-label', `View ${team} team profile`);
  }
  setText('dpTeamCardName', team);
  const car = $('dpTeamCar') as HTMLImageElement | null;
  if (car) {
    car.src = CAR_PLACEHOLDER_SMALL;
    car.alt = `The ${year} car has not been revealed yet`;
    car.hidden = false;
  }

  /* Beside the team card: the entry list, every driver of it a link to his page of this season. */
  const heading = $('dpStandingsTitle')?.querySelector('span');
  if (heading) heading.textContent = `${year} entry list`;
  show('dpStandings', entered.map(({ page: otherTeam, driver: other }) => {
    const active = other === driver;
    const otherHref = driverHref(other, year);
    const inner = `<span class="dp-standing-bar" style="background:${esc(teamSeasonColor(otherTeam))}"></span><img class="dp-standing-photo" src="${esc(seasonPortrait(other.driverId, year, 320))}" alt="" width="32" height="32" loading="lazy" decoding="async">`
      + `<span class="dp-standing-name"><b>${esc(other.familyName)}</b><small>${esc(otherTeam.name)}</small></span>`;
    const cell = otherHref
      ? `<a class="dp-standing-driver" href="${esc(otherHref)}"${active ? ' aria-current="page"' : ''}>${inner}</a>`
      : `<span class="dp-standing-driver">${inner}</span>`;
    return `<tr class="dp-standing-row${active ? ' is-current' : ''}"><td class="dp-standing-pos">—</td><td>${cell}</td><td class="dp-standing-points">—</td></tr>`;
  }).join(''));
}
