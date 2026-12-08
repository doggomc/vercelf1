/* The season switcher of a constructor page, with the list it is filled from. A chunk of its own:
   a page of the season on show fetches it for the switcher alone, and a page of another season
   for everything it paints. */
export {
  CAR_PLACEHOLDER_SMALL, findTeamPage, findTeamPageByConstructor, findTeamPageByName, teamLineageOfSlug,
  teamLineagePages, teamPageHref, teamSeasonPages, type LineupDriver, type TeamPage,
} from '../data/past-team-seasons';
import { teamLineagePages, teamPageHref } from '../data/past-team-seasons';

/**
 * Fills the page's switcher with the seasons one team has a page for, followed across its names
 * (Sauber, Alfa Romeo, Kick Sauber and Audi are one switcher), newest first. A team with a single
 * page gets no switcher at all.
 */
export function paintTeamSeasons(lineage: string, current: { season: number; name: string } | null): void {
  const wrap = document.getElementById('tpSeasonWrap');
  const select = document.getElementById('tpSeason') as HTMLSelectElement | null;
  const pages = teamLineagePages(lineage);
  if (!wrap || !select || pages.length < 2) return;
  for (const other of pages) {
    /* A season the team raced under another name says so. */
    const label = other.name === current?.name ? String(other.season) : `${other.season} · ${other.name}`;
    select.add(new Option(label, String(other.season)));
  }
  /* An address that is no page of this team (a season it did not race) has nothing to select. */
  if (current) select.value = String(current.season);
  select.addEventListener('change', () => {
    const next = pages.find((other) => String(other.season) === select.value);
    if (next) location.href = teamPageHref(next);
  });
  wrap.hidden = false;
}
