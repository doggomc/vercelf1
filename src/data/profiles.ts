/* Which driver and constructor profiles of the season on show the build wrote. A profile exists
   only for the grid the last build saw (benchmarks/driver-grid.json, which scripts/driver-pages.ts
   generates from) and the eleven constructors of the season on show, so a table of an older
   season links the drivers and teams that still have one and leaves everyone else as plain text:
   a link to a profile that was never written would end on the 404 page. (The drivers of an older
   season have pages of their own for that season — src/data/past-driver-seasons.ts.) */
import grid from '../../benchmarks/driver-grid.json';
import { slugify } from './slugs';
import { TEAM_PROFILES } from './team-facts';

const driverSlugs = new Set((grid.drivers as Array<{ givenName: string; familyName: string }>)
  .map(driver => slugify(`${driver.givenName} ${driver.familyName}`)));
const teamSlugs = new Set(TEAM_PROFILES.map(team => team.slug));

/** The address of a driver's profile, or null when the build wrote none for that name. */
export const driverProfileHref = (fullName: string): string | null => {
  const slug = slugify(fullName);
  return driverSlugs.has(slug) ? `/drivers/${slug}/` : null;
};

/** The address of a constructor's profile, or null when the build wrote none for that name. */
export const teamProfileHref = (teamName: string): string | null => {
  const slug = slugify(teamName);
  return teamSlugs.has(slug) ? `/teams/${slug}/` : null;
};
