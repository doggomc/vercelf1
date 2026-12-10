/* The grid of the season on show while it has not started: the entry list the team index records,
   drawn on the page's own cards. Fetched only when the season's standings are not there yet, so a
   page showing a finished season never loads it. */
import { SITE_SEASON } from '../config';

type ApiDriver = {
  Driver: { driverId: string; givenName: string; familyName: string };
  Constructors?: Array<{ name: string; constructorId: string }>;
};

export async function entryListDrivers(): Promise<ApiDriver[]> {
  const { teamSeasonPages } = await import('../data/past-team-seasons');
  return teamSeasonPages(SITE_SEASON).flatMap((page) => (page.drivers ?? []).map((driver) => ({
    Driver: driver,
    Constructors: [{ name: page.name, constructorId: page.apiName || page.slug }],
  })));
}
