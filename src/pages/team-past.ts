/* A constructor page of a season that is not the one on show: a finished season, read from the
   feed, and a season that has not started, whose grid the index records. Loaded only for those
   pages, so the season on show carries none of the past seasons' photographs, portraits or flags. */
import { displayName } from '../data/driver-facts';
import { NATIONALITY_FLAG } from '../data/driver-flags';
import { DRIVER_PORTRAIT, portrait } from '../data/driver-portraits';
import { PORTRAIT_ALIAS, portraitOfSeason } from '../data/portraits';
import { teamCarOf, teamLogoOf } from '../data/team-art';
import { findTeamBySlug } from '../data/team-facts';
import { SITE_SEASON } from '../config';
import { pastCar, pastDriverPhoto } from '../data/past-photos';
import { pastPortraitOf } from '../data/past-portraits';
import { pastDriverHref } from '../data/past-driver-seasons';
import { nationalityFlag } from '../data/past-driver-flags';
import { constructorColor } from '../data/past-teams';
import { PAST_TEAM_LOGO } from '../data/past-team-logos';
import type { TeamPage } from '../data/past-team-seasons';
import { esc, loadStandings } from './driver-core';
import { loadTeamSeason } from './team-season';
import {
  $, driverCardHtml, hex, lineupLine, loadConstructorStandings, miniRowsHtml, paintIdentity, paintSeasonData,
  plural, setText, show, type CardDriver, type Entry, type MiniTeam,
} from './team-view';

type TeamIndex = typeof import('../data/past-team-seasons');
type Profiles = typeof import('../data/profiles');

/* The cut-out of a driver in a season that is not the one on show, from that season's folder;
 * '' when the grid's portrait map holds no file for him. */
const seasonPortrait = (driverId: string, season: number): string => {
  const file = DRIVER_PORTRAIT[PORTRAIT_ALIAS[driverId] ?? driverId];
  return file ? portraitOfSeason(file, season, 320) : '';
};

/* The logo of a season: the CDN's folder from 2024 on, the archive's tile for 2019-2023, and
   none before that. */
const logoOf = (page: TeamPage, w: number): string =>
  page.cdn ? teamLogoOf(page.season, page.cdn, w) : PAST_TEAM_LOGO[page.season]?.[page.slug] ?? '';

function entryOf(page: TeamPage, index: TeamIndex): Entry {
  /* The season's own car: the library's render where that season has a folder, a photograph of
     the car where it has none. */
  const photo = page.cdn ? null : pastCar(page.season, page.constructorId);
  const logo = logoOf(page, 160);
  return {
    slug: page.slug,
    season: page.season,
    name: page.name,
    constructorId: page.constructorId,
    entryName: page.entryName,
    powerUnit: page.powerUnit,
    base: page.base,
    firstSeason: page.firstSeason,
    titles: page.titles,
    color: colorOf(page, index),
    logo,
    logoTile: Boolean(logo && !page.cdn),
    car: page.cdn
      ? {
        src: teamCarOf(page.season, page.cdn, 960),
        srcset: `${teamCarOf(page.season, page.cdn, 480)} 480w, ${teamCarOf(page.season, page.cdn, 960)} 960w`,
        width: 960,
        height: 211,
        photo: false,
      }
      : photo
      ? { src: photo.src, srcset: '', width: 480, height: 270, photo: true }
      : null,
  };
}

/**
 * The colour the team races in: the one it raced under in that season where the site's maps hold
 * it (Alfa Romeo red, Renault yellow, Toro Rosso blue), and otherwise the colour of the team it
 * has become, so a name the maps do not know still wears its grid's colour.
 */
function colorOf(page: TeamPage, index: TeamIndex): string {
  const own = constructorColor(page.apiName);
  if (own.startsWith('#')) return own;
  const current = index.teamLineagePages(page.lineage).map((other) => findTeamBySlug(other.slug)).find(Boolean);
  return current?.color ?? hex(own);
}

function miniOf(page: TeamPage | null, name: string, index: TeamIndex, activeSlug: string): MiniTeam {
  return {
    name: page?.name ?? name,
    href: page ? index.teamPageHref(page) : null,
    color: page ? colorOf(page, index) : hex(constructorColor(name)),
    logo: page ? logoOf(page, 64) : '',
    active: page?.slug === activeSlug,
  };
}

/** The season's constructors beside the page: from the feed's table, or from the index when the
 *  table cannot be read or does not exist yet. */
function paintMini(page: TeamPage, index: TeamIndex, rows: Awaited<ReturnType<typeof loadConstructorStandings>> | null): void {
  show('tpStandingsMini', miniRowsHtml(rows
    ? rows.map((row) => ({
      position: row.position,
      points: row.points,
      ...miniOf(index.findTeamPageByConstructor(row.Constructor.constructorId, page.season), row.Constructor.name, index, page.slug),
    }))
    : index.teamSeasonPages(page.season).map((other) => ({
      position: '—',
      points: '—',
      ...miniOf(other, other.apiName || other.name, index, page.slug),
    }))));
}

function paintCards(entry: Entry, cards: CardDriver[]): void {
  const grid = $('tpDriversGrid');
  if (!grid) return;
  grid.removeAttribute('aria-busy');
  grid.innerHTML = cards.length
    ? cards.map((card) => driverCardHtml(card, entry.name, entry.color)).join('')
    : '<p class="dp-muted">Driver standings are unavailable right now.</p>';
}

/** A finished season. Every driver who raced for the team is shown, in championship order. */
async function paintPast(page: TeamPage, index: TeamIndex, entry: Entry): Promise<void> {
  const [constructorsRes, driversRes, seasonRes] = await Promise.allSettled([
    loadConstructorStandings(page.season),
    loadStandings(page.season),
    loadTeamSeason(page.constructorId, page.season),
  ]);
  const constructors = constructorsRes.status === 'fulfilled' ? constructorsRes.value : null;
  const driverStandings = driversRes.status === 'fulfilled' ? driversRes.value.rows : null;
  const season = seasonRes.status === 'fulfilled' ? seasonRes.value : null;
  const standingRow = constructors?.find((row) => row.Constructor.constructorId === page.constructorId) ?? null;

  paintMini(page, index, constructors);

  const rows = (driverStandings ?? []).filter((row) => row.Constructors?.some((c) => c.constructorId === page.constructorId));
  paintCards(entry, rows.map((row) => {
    const driver = row.Driver;
    const full = displayName(driver.givenName, driver.familyName);
    /* The official picture of that season where the library has one, the site's own photograph
       where it has none, and the cut-out the card was drawn with for a driver with neither. */
    const official = pastPortraitOf(driver.driverId, page.season, 320);
    const own = pastDriverPhoto(driver.driverId);
    return {
      driverId: driver.driverId,
      givenName: driver.givenName,
      familyName: driver.familyName,
      nationality: driver.nationality,
      number: driver.permanentNumber ?? driver.code ?? '',
      standing: `P${row.position} · ${row.points} pts`,
      label: `P${row.position}, ${row.points} points`,
      flag: nationalityFlag(driver.nationality),
      href: pastDriverHref(full, page.season),
      photo: official
        ? { src: official.src, width: 320, height: official.square ? 320 : 1000, kind: official.square ? 'square' : 'cutout' }
        : own
        ? { src: own, width: 400, height: 500, kind: 'photo' }
        : { src: portrait(driver.driverId, 320), width: 320, height: 920, kind: 'cutout' },
    };
  }));

  paintSeasonData(entry, 'past', {
    standingRow,
    season,
    lineup: lineupLine(rows.map((row) => displayName(row.Driver.givenName, row.Driver.familyName)), page.season, true),
  });
}

/** A season that has not started: the team's drivers as the index records them, and no results. */
function paintFuture(page: TeamPage, index: TeamIndex, profiles: Profiles | null, entry: Entry): void {
  const drivers = page.drivers ?? [];
  paintMini(page, index, null);
  paintCards(entry, drivers.map((driver) => {
    const full = displayName(driver.givenName, driver.familyName);
    const src = seasonPortrait(driver.driverId, page.season);
    return {
      driverId: driver.driverId,
      givenName: driver.givenName,
      familyName: driver.familyName,
      nationality: driver.nationality,
      /* The season's own number is not published until the entry list is; the plate stays empty. */
      number: '',
      standing: `${page.season} driver`,
      label: `${page.season} driver`,
      flag: NATIONALITY_FLAG[driver.nationality] ?? '',
      /* The driver's page of the season on show, for as long as this season has none of its own. */
      href: profiles?.driverProfileHref(full) ?? null,
      photo: { src: src || portrait(driver.driverId, 320), width: 320, height: 920, kind: 'cutout' },
    };
  }));

  const body = $('tpResultsBody');
  if (body) {
    body.removeAttribute('aria-busy');
    body.innerHTML = `<tr><td colspan="4" class="dp-empty">The ${page.season} season has not started yet.</td></tr>`;
  }
  setText('tpResultsNote', 'No rounds completed yet this season.');
  const names = drivers.map((driver) => displayName(driver.givenName, driver.familyName));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const prose = [
    `${entry.entryName} competes from ${entry.base} with ${entry.powerUnit} power units, having entered its first Formula 1 championship season in ${entry.firstSeason}${entry.titles > 0 ? ` and won ${plural(entry.titles, 'constructors’ title', 'constructors’ titles')}` : ''}.`,
    names.length ? `${list} ${names.length === 1 ? 'is the team’s driver' : 'are the team’s drivers'} for the ${page.season} season.` : '',
    `The ${page.season} season has not started yet; its results will appear here once the first round has been run.`,
  ].filter(Boolean);
  show('tpProse', prose.map((line) => `<p>${esc(line)}</p>`).join(''));
}

export async function paintSeasonPage(page: TeamPage, index: TeamIndex, profiles: Profiles | null): Promise<void> {
  const entry = entryOf(page, index);
  paintIdentity(entry);
  if (page.season > SITE_SEASON) paintFuture(page, index, profiles, entry);
  else await paintPast(page, index, entry);
}
