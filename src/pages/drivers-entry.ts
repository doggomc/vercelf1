/* The grid of the season on show while it has not started: the entry list the team index records,
   each card a link to that driver's page of the season. Fetched only when the season's own
   standings are not there yet, so a page showing a finished season never loads it. */
import type { StandingRow } from './driver-core';
import { SITE_SEASON } from '../config';

type Card = (row: StandingRow, index: number, color: string, href: string | null, flag?: string, standing?: string) => string;

export async function paintEntryList(
  grid: HTMLElement,
  status: HTMLElement | null,
  card: Card,
  driverSlug: (driver: { driverId?: string; givenName: string; familyName: string }) => string,
): Promise<void> {
  const [{ teamSeasonPages }, { teamSeasonColor }] = await Promise.all([
    import('../data/past-team-seasons'), import('../data/team-look'),
  ]);
  const entered = teamSeasonPages(SITE_SEASON).flatMap((page) => (page.drivers ?? []).map((driver) => ({ page, driver })));
  grid.innerHTML = entered.map(({ page, driver }, index) => card(
    { position: '', points: '', wins: '0', Driver: driver, Constructors: [{ name: page.name, constructorId: page.constructorId }] },
    index, teamSeasonColor(page), `/drivers/${driverSlug(driver)}/`, '', `${SITE_SEASON} driver`)).join('');
  grid.removeAttribute('aria-busy');
  if (status) status.textContent = `${entered.length} drivers · ${SITE_SEASON} entry list · the standings appear after the first round`;
}
