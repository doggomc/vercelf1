/* The constructor pages of every season the site offers: which team has a page in which season,
   under the name it raced under then, and the facts that page prints. The list is
   src/data/past-team-seasons.json, written by scripts/past-team-seasons.py from Jolpica's final
   standings and scripts/data/team-facts.json; scripts/team-pages.ts writes one page per team and
   season from the same list, so a link here never points at a page the build did not write.
   Loaded only by the pages that link or switch to another season. */
import index from './past-team-seasons.json';
import { SITE_SEASON } from '../config';

/** The car a season that has not raced shows in place of a render, for a page that holds this
 *  index rather than the team looks built on it. */
export { CAR_PLACEHOLDER_SMALL } from './car-placeholder';

export type LineupDriver = {
  driverId: string;
  givenName: string;
  familyName: string;
  nationality: string;
};

export type TeamPage = {
  /** The name the team raced under that season, slugified: /teams/<slug>/<season>/. */
  slug: string;
  season: number;
  name: string;
  /** The id the feed knows the team by; '' for a season that has no standings yet. */
  constructorId: string;
  apiName: string;
  /** The team this entry descends from, across its names: Sauber, Alfa Romeo, Kick Sauber and
   *  Audi are one lineage, and the season switcher follows it. */
  lineage: string;
  entryName: string;
  powerUnit: string;
  base: string;
  firstSeason: string;
  titles: number;
  /** The team's folder in the CDN's season, when it has one (2024 onwards). */
  cdn?: string;
  /** The team's drivers, for a season that has no standings yet. */
  drivers?: LineupDriver[];
};

const pages = index.pages as TeamPage[];
const bySlugSeason = new Map(pages.map((page) => [`${page.slug}/${page.season}`, page]));
const byConstructor = new Map(pages.filter((page) => page.constructorId).map((page) => [`${page.constructorId}/${page.season}`, page]));
const byName = new Map<string, TeamPage>();
for (const page of pages) for (const name of [page.apiName, page.name]) if (name) byName.set(`${name}/${page.season}`, page);
const byLineage = new Map<string, TeamPage[]>();
const lineageOfSlug = new Map<string, string>();
for (const page of pages) {
  const list = byLineage.get(page.lineage);
  if (list) list.push(page); else byLineage.set(page.lineage, [page]);
  lineageOfSlug.set(page.slug, page.lineage);
}

/** The page of a team in a season, or null when the build wrote none. */
export const findTeamPage = (slug: string, season: number): TeamPage | null =>
  bySlugSeason.get(`${slug}/${season}`) ?? null;

/** The page of the team the feed names with this id in a season, or null.
 *  A season the feed had not reached when the index was written carries no ids of its own, so the
 *  team is found through the entry it has on the grid today: the same team, one season on. */
export const findTeamPageByConstructor = (constructorId: string, season: number): TeamPage | null =>
  byConstructor.get(`${constructorId}/${season}`)
  ?? (season > SITE_SEASON
    ? byLineage.get(byConstructor.get(`${constructorId}/${SITE_SEASON}`)?.lineage ?? '')?.find((page) => page.season === season) ?? null
    : null);

/** The page of the team a name belongs to in a season, or null when the build wrote none. The
 *  feed's own name for the team that season and the name the site shows it under are both
 *  accepted — they differ for a few teams — so a winner's team is found whichever it is called. */
export const findTeamPageByName = (name: string, season: number): TeamPage | null =>
  byName.get(`${name}/${season}`) ?? null;

/** Every page of one team across its names, newest season first. */
export const teamLineagePages = (lineage: string): TeamPage[] =>
  [...(byLineage.get(lineage) ?? [])].sort((a, b) => b.season - a.season);

/** The team a page's slug belongs to, or null when no page carries that name in any season. */
export const teamLineageOfSlug = (slug: string): string | null => lineageOfSlug.get(slug) ?? null;

/** Every page of a season, in the order the index lists them. */
export const teamSeasonPages = (season: number): TeamPage[] => pages.filter((page) => page.season === season);

/** The address of a page: the season on show has one address, without the year. */
export const teamPageHref = (page: TeamPage): string =>
  page.season === SITE_SEASON ? `/teams/${page.slug}/` : `/teams/${page.slug}/${page.season}/`;
