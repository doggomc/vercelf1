/* What a constructor page of any season draws: the hero, the driver cards, the results table and
   the constructors' table beside them. The season on show and a past or coming season paint the
   same things from different sources, so the markup lives here and the two page scripts only
   decide which rows go into it. */
import { CIRCUIT_COUNTRY, displayName, shortRaceName, splitName } from '../data/driver-facts';
import { flagHtml } from '../data/flags';
import { JOLPI, SITE_SEASON } from '../config';
import { esc, ordinal } from './driver-core';
import { teamRoundRows, teamSeasonStats, type TeamSeason, type TeamRoundRow } from './team-season';

export type Entry = {
  slug: string;
  season: number;
  name: string;
  constructorId: string;
  entryName: string;
  powerUnit: string;
  base: string;
  firstSeason: string;
  titles: number;
  color: string;
  /** The logo the team wears, on every page of its lineage; '' when the site has none, and the
   *  box is then left out. */
  logo: string;
  car: { src: string; srcset: string; width: number; height: number; photo: boolean; placeholder?: boolean } | null;
};

export type CardDriver = {
  driverId: string;
  givenName: string;
  familyName: string;
  nationality?: string;
  number?: string;
  /** Beside the flag: "P3 · 120 pts", or the season for a grid that has not raced. */
  standing: string;
  /** The same, as the card's label reads it. */
  label: string;
  flag: string;
  href: string | null;
  /** kind is the well's fitting: a standing cut-out, a square portrait, or a photograph. */
  photo: { src: string; width: number; height: number; kind: 'cutout' | 'square' | 'photo' };
};

export type MiniTeam = { name: string; href: string | null; color: string; logo: string; active: boolean };

export type ConstructorStandingRow = {
  position: string;
  points: string;
  wins: string;
  Constructor: { name: string; constructorId: string };
};

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
export const setText = (id: string, value: string) => { const node = $(id); if (node) node.textContent = value; };
export const show = (id: string, value: string) => { const node = $(id); if (node) node.innerHTML = value; };
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** The feed's neutral grey stands in for a colour the site's maps do not hold. */
export const hex = (color: string) => (color.startsWith('#') ? color : '#7e8188');

/** The constructors' championship of a season: baked into the site for every season it has
 *  finished, read from Jolpica for one that has not started. */
export async function loadConstructorStandings(season: number): Promise<ConstructorStandingRow[]> {
  const { bakedSeason } = await import('../data/baked-seasons');
  const baked = await bakedSeason(season);
  if (baked) return baked.constructors;
  const response = await fetch(`${JOLPI}/${season}/constructorstandings/?limit=20`, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json() as {
    MRData?: { StandingsTable?: { StandingsLists?: Array<{ ConstructorStandings?: ConstructorStandingRow[] }> } };
  };
  const rows = data?.MRData?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings;
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Empty constructor standings');
  return rows;
}

/** The hero and the facts panel: everything about the team that needs no request. (The title,
 *  description and canonical are written into each page by the build.) */
export function paintIdentity(entry: Entry): void {
  document.title = `${entry.name} — ${entry.season} drivers, car and results | FreeF1`;
  const hero = $('tpHero');
  if (hero) hero.style.setProperty('--team', entry.color);
  setText('tpCrumb', entry.name);
  setText('tpEntry', entry.entryName);
  setText('tpName', entry.name);
  setText('tpAboutName', entry.name);
  setText('tpFactBase', entry.base);
  setText('tpFactPu', entry.powerUnit);
  setText('tpFactFirst', entry.firstSeason);
  setText('tpFactTitles', String(entry.titles));

  const logoBox = $('tpLogoBox');
  const logo = $('tpLogo') as HTMLImageElement | null;
  if (logoBox) logoBox.hidden = !entry.logo;
  if (logo && entry.logo) {
    logo.src = entry.logo;
    logo.alt = `${entry.name} logo`;
  }

  const car = $('tpCar') as HTMLImageElement | null;
  if (car) {
    car.hidden = !entry.car;
    car.classList.toggle('is-photo', Boolean(entry.car?.photo));
    if (entry.car) {
      car.src = entry.car.src;
      car.alt = entry.car.placeholder ? `The ${entry.season} car has not been revealed yet` : `${entry.name} ${entry.season} Formula 1 car`;
      car.width = entry.car.width;
      car.height = entry.car.height;
      if (entry.car.srcset) {
        car.srcset = entry.car.srcset;
        car.sizes = '(min-width: 1024px) 896px, 100vw';
      } else {
        car.removeAttribute('srcset');
        car.removeAttribute('sizes');
      }
    }
  }
}

export function driverCardHtml(card: CardDriver, teamDisplay: string, color: string): string {
  const { first, last } = splitName(card.givenName, card.familyName);
  const full = displayName(card.givenName, card.familyName);
  const well = `driver-portrait${card.photo.kind === 'cutout' ? '' : ` is-${card.photo.kind}`}`;
  /* A driver of a season the build wrote no profile for is shown without a link. */
  const open = card.href
    ? `<a class="driver-card card card-hover" style="--team:${esc(color)}" href="${esc(card.href)}" aria-label="${esc(full)}, ${esc(teamDisplay)}, ${esc(card.label)}">`
    : `<div class="driver-card card" style="--team:${esc(color)}">`;
  return `${open}
    <div class="${well}">
      <span class="driver-plate" aria-hidden="true">${esc(card.number ?? '')}</span>
      <img src="${esc(card.photo.src)}" alt="${esc(full)}" width="${card.photo.width}" height="${card.photo.height}" loading="lazy" decoding="async">
      <span class="driver-fade" aria-hidden="true"></span>
    </div>
    <div class="driver-body">
      <div class="driver-meta">
        ${card.flag ? flagHtml(card.flag) : ''}
        <span class="driver-standing">${esc(card.standing)}</span>
      </div>
      <p class="driver-name"><span class="driver-first">${esc(first)}</span><span class="driver-last">${esc(last)}</span></p>
      <p class="driver-team"><span class="driver-swatch" aria-hidden="true" style="background:${esc(color)}"></span>${esc(teamDisplay)}</p>
    </div>
  ${card.href ? '</a>' : '</div>'}`;
}

export function resultsTableHtml(rows: TeamRoundRow[]): string {
  return rows.map((row) => {
    const code = CIRCUIT_COUNTRY[row.circuitId] ?? '';
    return `<tr>
      <td class="dp-rnd num">${esc(row.round)}</td>
      <td>
        <span class="dp-gp">
          ${code ? flagHtml(code) : ''}
          <span>${esc(shortRaceName(row.raceName, code))}</span>
        </span>
      </td>
      <td class="tp-finishes${row.won ? ' is-win' : ''}">${esc(row.finishes)}</td>
      <td class="t-num dp-points num">${esc(row.points)}</td>
    </tr>`;
  }).join('');
}

export function miniRowsHtml(rows: Array<MiniTeam & { position: string; points: string }>): string {
  return rows.map((row) => {
    const who = `
          <span class="team-bar" style="--team:${esc(row.color)}"></span>
          <span class="st-logotile">${row.logo ? `<img class="st-logo" src="${esc(row.logo)}" alt="" width="20" height="20" loading="lazy" decoding="async">` : ''}</span>
          <span class="tp-mini-name">${esc(row.name)}</span>`;
    /* A constructor the build wrote no page for in that season is a row, not a link. */
    const open = row.href
      ? `<a class="tp-mini-who" href="${esc(row.href)}"${row.active ? ' aria-current="page"' : ''}>${who}
        </a>`
      : `<span class="tp-mini-who">${who}
        </span>`;
    return `<tr${row.active ? ' class="is-current"' : ''}>
      <td class="st-pos num">${esc(row.position)}</td>
      <td>
        ${open}
      </td>
      <td class="t-num dp-points num">${esc(row.points)}</td>
    </tr>`;
  }).join('');
}

/** "A and B race for the team in 2026." — the line the About panel ends with. */
export function lineupLine(names: string[], season: number, finished: boolean): string {
  if (names.length === 0) return '';
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const verb = finished ? 'raced' : names.length === 1 ? 'races' : 'race';
  return `${list} ${verb} for the team in ${season}.`;
}

/**
 * The statistics, the results table and the About panel, once the season's standings and results
 * are known (or known to be missing). A finished season reads in the past tense.
 */
export function paintSeasonData(entry: Entry, mode: 'past' | 'current', data: {
  standingRow: ConstructorStandingRow | null;
  season: TeamSeason | null;
  lineup: string;
}): void {
  const { standingRow, season } = data;
  if (standingRow) {
    setText('tpStatPos', ordinal(Number(standingRow.position)));
    setText('tpStatPts', standingRow.points);
    setText('tpStatWins', standingRow.wins);
  }
  const competes = mode === 'past' ? 'competed' : 'competes';

  if (!season) {
    const body = $('tpResultsBody');
    if (body) {
      body.removeAttribute('aria-busy');
      body.innerHTML = '<tr><td colspan="4" class="dp-empty">Season results are unavailable right now. Refresh to try again.</td></tr>';
    }
    setText('tpResultsNote', 'Season data could not be loaded.');
    show('tpProse', `<p>${esc(`${entry.entryName} ${competes} from ${entry.base} with ${entry.powerUnit} power units.`)}</p>`);
    return;
  }

  const stats = teamSeasonStats(season);
  setText('tpStatWins', String(stats.wins));
  setText('tpStatPodiums', String(stats.podiums));
  setText('tpStatPoles', String(stats.poles));
  setText('tpStatOneTwos', String(stats.oneTwos));

  const roundRows = teamRoundRows(season);
  const body = $('tpResultsBody');
  if (body) {
    body.removeAttribute('aria-busy');
    body.innerHTML = roundRows.length
      ? resultsTableHtml(roundRows)
      : '<tr><td colspan="4" class="dp-empty">No rounds completed yet this season.</td></tr>';
  }
  setText('tpResultsNote', roundRows.length
    ? [plural(roundRows.length, 'round', 'rounds'), plural(stats.wins, 'win', 'wins'), plural(stats.podiums, 'podium', 'podiums')].join(' · ')
    : 'No rounds completed yet this season.');

  const pts = Number(standingRow?.points ?? 0);
  const posOrd = standingRow ? ordinal(Number(standingRow.position)) : '';
  const prose = [
    `${entry.entryName} ${competes} from ${entry.base} with ${entry.powerUnit} power units, having entered its first Formula 1 championship season in ${entry.firstSeason}${entry.titles > 0 ? ` and won ${plural(entry.titles, 'constructors’ title', 'constructors’ titles')}` : ''}.`,
    standingRow
      ? `Across ${plural(stats.rounds, 'round', 'rounds')} in ${entry.season}, ${entry.name} ${mode === 'past' ? 'finished' : 'stands'} ${posOrd} in the Constructors’ Championship on ${plural(pts, 'point', 'points')}, recording ${plural(stats.wins, 'win', 'wins')}, ${plural(stats.podiums, 'podium', 'podiums')}, ${plural(stats.poles, 'pole', 'poles')} and ${plural(stats.oneTwos, '1-2 finish', '1-2 finishes')}.`
      : '',
    data.lineup,
  ].filter(Boolean);
  show('tpProse', prose.map((line) => `<p>${esc(line)}</p>`).join(''));
}
