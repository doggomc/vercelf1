/* How a team of a given season looks: the logo, the car and the colour it raced in. The team page
   of another season and the teams list of another season both draw from this, so a card and a
   profile never disagree. Loaded only by the pages that show a season other than the one on show. */
import { SITE_SEASON } from '../config';
import { CAR_PLACEHOLDER, CAR_PLACEHOLDER_SMALL, CAR_PLACEHOLDER_SRCSET } from './car-placeholder';
import { constructorColor } from './past-teams';
import { pastCar } from './past-photos';
import { teamLineagePages, type TeamPage } from './past-team-seasons';
import { cdnImage } from './cdn-local';
import { findTeamBySlug } from './team-facts';

/** The initials of a name, white on no background, for a team that has no entry on the grid today
 *  to take a logo from. */
const monogram = (name: string): string => {
  const letters = name.split(/[\s-]+/).filter(Boolean).map((word) => word[0]).join('').slice(0, 3).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50" y="50" dy=".35em" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${letters.length > 2 ? 38 : 54}" fill="#fff">${letters}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

/** The logo every season of a team wears: the one the team carries on the grid today, white on
 *  no background, so a card or a profile of any year matches the grid as it is now. A team with
 *  no entry on the grid today (Manor) has none to wear, and its initials stand in. */
export const teamSeasonLogo = (page: TeamPage, w: number): string => {
  const current = teamLineagePages(page.lineage).find((other) => other.season === SITE_SEASON);
  return current?.cdn ? cdnImage(`https://media.formula1.com/image/upload/c_lfill,w_${w}/q_auto/v1740000001/common/f1/${SITE_SEASON}/${current.cdn}/${SITE_SEASON}${current.cdn}logowhite.webp`) : monogram(page.name);
};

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

export type SeasonCar = { src: string; srcset: string; width: number; height: number; photo: boolean; placeholder?: boolean };

/** The car of that season: the library's render where that season has a folder for the team, a
 *  photograph of the car where it has none, and null when the site has neither. A season that
 *  has not raced has no car of its own and the library's folder for it holds the car of the
 *  season before, so a solid grey car in the shape of the renders stands in (`placeholder`). */
export function teamSeasonCar(page: TeamPage, width: 480 | 960 = 960): SeasonCar | null {
  if (page.season > SITE_SEASON) {
    return {
      src: width === 480 ? CAR_PLACEHOLDER_SMALL : CAR_PLACEHOLDER,
      srcset: CAR_PLACEHOLDER_SRCSET,
      width,
      height: width === 480 ? 106 : 211,
      photo: false,
      placeholder: true,
    };
  }
  if (page.cdn) {
    return {
      src: cdnImage(`https://media.formula1.com/image/upload/c_lfill,w_${width}/q_auto/v1740000001/common/f1/${page.season}/${page.cdn}/${page.season}${page.cdn}carright.webp`),
      srcset: `${cdnImage(`https://media.formula1.com/image/upload/c_lfill,w_480/q_auto/v1740000001/common/f1/${page.season}/${page.cdn}/${page.season}${page.cdn}carright.webp`)} 480w, ${cdnImage(`https://media.formula1.com/image/upload/c_lfill,w_960/q_auto/v1740000001/common/f1/${page.season}/${page.cdn}/${page.season}${page.cdn}carright.webp`)} 960w`,
      width,
      height: width === 480 ? 106 : 211,
      photo: false,
    };
  }
  const photo = pastCar(page.season, page.constructorId);
  return photo ? { src: photo.src, srcset: '', width: 480, height: 270, photo: true } : null;
}
