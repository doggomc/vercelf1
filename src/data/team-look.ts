/* How a team of a given season looks: the logo, the car and the colour it raced in. The team page
   of another season and the teams list of another season both draw from this, so a card and a
   profile never disagree. Loaded only by the pages that show a season other than the one on show. */
import { constructorColor } from './past-teams';
import { pastCar } from './past-photos';
import { PAST_TEAM_LOGO } from './past-team-logos';
import { teamLineagePages, type TeamPage } from './past-team-seasons';
import { teamCarOf, teamLogoOf } from './team-art';
import { findTeamBySlug } from './team-facts';

/** The logo of a season: the CDN's folder from 2024 on, the archive's tile for 2019-2023, and
 *  none before that. */
export const teamSeasonLogo = (page: TeamPage, w: number): string =>
  page.cdn ? teamLogoOf(page.season, page.cdn, w) : PAST_TEAM_LOGO[page.season]?.[page.slug] ?? '';

/**
 * The colour the team races in: the one it raced under in that season where the site's maps hold
 * it (Alfa Romeo red, Renault yellow, Toro Rosso blue), and otherwise the colour of the team it
 * has become, so a name the maps do not know still wears its grid's colour.
 */
export function teamSeasonColor(page: TeamPage): string {
  const own = constructorColor(page.apiName);
  if (own.startsWith('#')) return own;
  const current = teamLineagePages(page.lineage).map((other) => findTeamBySlug(other.slug)).find(Boolean);
  /* The feed's neutral grey stands in for a colour the site's maps do not hold. */
  return current?.color ?? '#7e8188';
}

export type SeasonCar = { src: string; srcset: string; width: number; height: number; photo: boolean };

/** The car of that season: the library's render where that season has a folder for the team, a
 *  photograph of the car where it has none, and null when the site has neither. */
export function teamSeasonCar(page: TeamPage, width: 480 | 960 = 960): SeasonCar | null {
  if (page.cdn) {
    return {
      src: teamCarOf(page.season, page.cdn, width),
      srcset: `${teamCarOf(page.season, page.cdn, 480)} 480w, ${teamCarOf(page.season, page.cdn, 960)} 960w`,
      width,
      height: width === 480 ? 106 : 211,
      photo: false,
    };
  }
  const photo = pastCar(page.season, page.constructorId);
  return photo ? { src: photo.src, srcset: '', width: 480, height: 270, photo: true } : null;
}
