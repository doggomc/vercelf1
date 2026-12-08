import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOLPI, SITE_SEASON } from '../src/config';
import { PAST_TEAM_LOGO } from '../src/data/past-team-logos';
import {
  findTeamPage, findTeamPageByConstructor, teamLineageOfSlug, teamLineagePages, teamPageHref, teamSeasonPages,
} from '../src/data/past-team-seasons';
import { FIRST_SEASON } from '../src/data/seasons';
import { teamCarOf, teamLogoOf } from '../src/data/team-art';
import { TEAM_PROFILES } from '../src/data/team-facts';
import { loadTeamSeason } from '../src/pages/team-season';
import { driverCardHtml, miniRowsHtml, type CardDriver } from '../src/pages/team-view';

const ROOT = resolve(import.meta.dirname, '..');
const index = JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-team-seasons.json'), 'utf8')) as {
  pages: Array<{ slug: string; season: number; name: string; constructorId: string; lineage: string; cdn?: string; drivers?: unknown[] }>;
  champions: Record<string, string>;
};

/* The feed is mocked so the page's own season can be checked in the address it asks for. */
const fetchJson = vi.fn();
vi.mock('../src/services/api', () => ({ fetchJson: (...args: unknown[]) => fetchJson(...args) }));
const nothing = { MRData: { RaceTable: { Races: [] } } };

describe('the team index', () => {
  it('covers every season the site offers, and nothing older', () => {
    const seasons = [...new Set(index.pages.map((page) => page.season))].sort((a, b) => a - b);
    expect(seasons[0]).toBe(FIRST_SEASON);
    expect(seasons).toContain(SITE_SEASON);
    expect(Math.max(...seasons)).toBeLessThanOrEqual(SITE_SEASON + 1);
    for (let season = FIRST_SEASON; season <= SITE_SEASON; season += 1) {
      expect(teamSeasonPages(season).length).toBeGreaterThanOrEqual(10);
    }
  });

  it('gives every team of a season one page, under the name it raced under', () => {
    const keys = index.pages.map((page) => `${page.slug}/${page.season}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const page of index.pages) {
      expect(page.slug).toMatch(/^[a-z0-9-]+$/);
      expect(page.name.length).toBeGreaterThan(0);
      expect(teamLineageOfSlug(page.slug)).toBe(page.lineage);
    }
    /* The feed knows the team by one id in a season, so the mini table can find the page. */
    for (const season of [2015, 2020, 2026]) {
      const ids = teamSeasonPages(season).map((page) => page.constructorId);
      expect(new Set(ids).size).toBe(ids.length);
    }
    /* Manor raced in 2017 but never appears in that season's standings, so it has no 2017 page. */
    expect(teamSeasonPages(2017).map((page) => page.constructorId)).not.toContain('manor');
    expect(findTeamPage('manor', 2017)).toBeNull();
  });

  it('is the grid on show for the season on show', () => {
    expect(teamSeasonPages(SITE_SEASON).map((page) => page.slug).sort()).toEqual(TEAM_PROFILES.map((team) => team.slug).sort());
  });

  it('has a page for every champion, in the season it won', () => {
    const winners = Object.entries(index.champions);
    expect(winners.length).toBe(SITE_SEASON - FIRST_SEASON + 1);
    for (const [season, constructorId] of winners) {
      expect(findTeamPageByConstructor(constructorId, Number(season))).not.toBeNull();
    }
  });
});

describe('a team page of any season', () => {
  it('finds the page by its address and by the team the feed names', () => {
    expect(findTeamPage('sauber', 2015)).toMatchObject({ name: 'Sauber', constructorId: 'sauber', entryName: 'Sauber F1 Team' });
    expect(findTeamPage('alfa-romeo', 2020)).toMatchObject({ name: 'Alfa Romeo', constructorId: 'alfa' });
    /* In 2019 the same team raced as Alfa Romeo, so there is no Sauber page that year. */
    expect(findTeamPage('sauber', 2019)).toBeNull();
    expect(findTeamPage('manor-marussia', 2015)).toMatchObject({ constructorId: 'manor', name: 'Manor Marussia' });
    expect(findTeamPageByConstructor('manor', 2015)?.slug).toBe('manor-marussia');
    expect(findTeamPageByConstructor('rb', 2024)?.slug).toBe('rb');
    expect(findTeamPageByConstructor('rb', 2026)?.slug).toBe('racing-bulls');
    /* The same team under three ids: Sauber, Alfa Romeo, Kick Sauber. */
    expect(findTeamPageByConstructor('sauber', 2015)?.slug).toBe('sauber');
    expect(findTeamPageByConstructor('alfa', 2019)?.slug).toBe('alfa-romeo');
    expect(findTeamPageByConstructor('sauber', 2025)?.slug).toBe('kick-sauber');
    expect(findTeamPageByConstructor('audi', 2026)?.slug).toBe('audi');
    expect(findTeamPageByConstructor('manor', 2017)).toBeNull();
    /* A season the site does not offer, and a year that is not one. */
    expect(findTeamPage('ferrari', 2014)).toBeNull();
    expect(findTeamPage('ferrari', 0)).toBeNull();
  });

  it('records the drivers of a season that has no standings yet', () => {
    const page = findTeamPage('ferrari', 2027);
    expect(page).toMatchObject({ constructorId: '', entryName: 'Scuderia Ferrari HP' });
    expect(page?.drivers?.map((driver) => driver.driverId)).toEqual(['leclerc', 'hamilton']);
    for (const other of teamSeasonPages(2027)) expect(other.drivers?.length).toBe(2);
  });

  it('gives the season on show the one address it has always had', () => {
    expect(teamPageHref(findTeamPage('ferrari', SITE_SEASON)!)).toBe('/teams/ferrari/');
    expect(teamPageHref(findTeamPage('sauber', 2015)!)).toBe('/teams/sauber/2015/');
    expect(teamPageHref(findTeamPage('audi', 2027)!)).toBe('/teams/audi/2027/');
  });

  it('follows a team across its names, newest season first', () => {
    expect(teamLineagePages('audi').map((page) => page.season)).toEqual([2027, 2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015]);
    expect(teamLineagePages('audi').map((page) => page.slug)).toEqual([
      'audi', 'audi', 'kick-sauber', 'kick-sauber', 'alfa-romeo', 'alfa-romeo', 'alfa-romeo', 'alfa-romeo', 'alfa-romeo',
      'sauber', 'sauber', 'sauber', 'sauber',
    ]);
    expect(teamLineageOfSlug('alfa-romeo')).toBe('audi');
    expect(teamLineageOfSlug('renault')).toBe('alpine');
    expect(teamLineageOfSlug('force-india')).toBe('aston-martin');
    expect(teamLineageOfSlug('toro-rosso')).toBe('racing-bulls');
    expect(teamLineageOfSlug('manor')).toBe('manor');
    expect(teamLineageOfSlug('nobody')).toBeNull();
    expect(teamLineagePages('nobody')).toEqual([]);
  });

  it('takes the logo and the car from the season the page is about', () => {
    expect(teamLogoOf(2026, 'racingbulls', 160)).toBe('https://media.formula1.com/image/upload/c_lfill,w_160/q_auto/v1740000001/common/f1/2026/racingbulls/2026racingbullslogowhite.webp');
    expect(teamCarOf(2024, 'kicksauber', 960)).toBe('https://media.formula1.com/image/upload/c_lfill,w_960/q_auto/v1740000001/common/f1/2024/kicksauber/2024kicksaubercarright.webp');
    /* The library keeps a folder for every team from 2024 on, and for none before. */
    for (const page of index.pages) {
      if (page.season >= 2024) expect(page.cdn, `${page.slug} ${page.season}`).toMatch(/^[a-z0-9]+$/);
      else expect(page.cdn, `${page.slug} ${page.season}`).toBeUndefined();
    }
    /* The archive's tiles are the logo of 2019-2023, one for every page of those seasons. */
    for (const season of [2019, 2020, 2021, 2022, 2023]) {
      for (const page of teamSeasonPages(season)) {
        expect(PAST_TEAM_LOGO[season][page.slug], `${page.slug} ${season}`).toBe(`/assets/past-logos/${season}/${page.slug}.webp`);
      }
    }
    for (const page of index.pages.filter((other) => other.season < 2019 || other.season > 2023)) {
      expect(PAST_TEAM_LOGO[page.season]?.[page.slug]).toBeUndefined();
    }
  });
});

describe('the season switcher on a team page', () => {
  const page = readFileSync(resolve(ROOT, 'src/pages/team.ts'), 'utf8');
  const past = readFileSync(resolve(ROOT, 'src/pages/team-past.ts'), 'utf8');
  const html = readFileSync(resolve(ROOT, 'team.html'), 'utf8');

  it('is in the page, and the branded dropdown knows it', () => {
    expect(html).toContain('<div class="sc-season tp-season is-pending" id="tpSeasonWrap" hidden>');
    expect(html).toContain('<select id="tpSeason"></select>');
    expect(readFileSync(resolve(ROOT, 'src/ui/season-select.ts'), 'utf8')).toContain("'tpSeason'");
    expect(readFileSync(resolve(ROOT, 'src/styles/layout.css'), 'utf8')).toContain('.tp-season { margin-top: 14px; }');
  });

  it('reads the season out of the address', () => {
    expect(page).toContain('loadConstructorStandings(SITE_SEASON)');
    expect(page).toContain('loadTeamSeason(profile.constructorId)');
    expect(page).toContain('history.replaceState(null, \'\', `/teams/${slug}/`)');
    expect(page).toContain('index.paintTeamSeasons(page.lineage, page)');
    expect(readFileSync(resolve(ROOT, 'src/pages/team-seasons.ts'), 'utf8')).toContain('teamPageHref(next)');
    expect(page).toContain('const gone = year > 0 && year < FIRST_SEASON');
    expect(page).toContain('The site has no ${year} constructor pages');
    /* The page of another season asks the feed for that season, and only that season. */
    expect(past).toContain('loadConstructorStandings(page.season)');
    expect(past).toContain('loadStandings(page.season)');
    expect(past).toContain('loadTeamSeason(page.constructorId, page.season)');
    expect(past).toContain('pastDriverHref(full, page.season)');
    expect(past).toContain('pastPortraitOf(driver.driverId, page.season, 320)');
    /* A driver of a season the build wrote no page for is a card, not a link. */
    expect(past).toContain('href: pastDriverHref(full, page.season)');
  });

  it('is the list the build writes its pages from', () => {
    const build = readFileSync(resolve(ROOT, 'scripts/team-pages.ts'), 'utf8');
    expect(build).toContain('src/data/past-team-seasons.json');
    expect(build).toContain("join(DIST, 'teams', page.slug, String(page.season))");
    const gate = readFileSync(resolve(ROOT, 'scripts/check-build.mjs'), 'utf8');
    expect(gate).toContain('src/data/past-team-seasons.json');
    expect(gate).toContain('dist/teams/${page.slug}/${page.season}/index.html');
  });
});

describe('a season of any year', () => {
  afterEach(() => { fetchJson.mockReset(); });

  it('reads the results of the season asked for, and keeps each season apart', async () => {
    fetchJson.mockResolvedValue(nothing);
    await loadTeamSeason('ferrari', 2015);
    await loadTeamSeason('ferrari', 2016);
    await loadTeamSeason('ferrari', 2015);
    await loadTeamSeason('ferrari');
    expect(fetchJson.mock.calls.map(([url]) => url)).toEqual([
      `${JOLPI}/2015/constructors/ferrari/results.json?limit=80`,
      `${JOLPI}/2015/constructors/ferrari/sprint.json?limit=40`,
      `${JOLPI}/2016/constructors/ferrari/results.json?limit=80`,
      `${JOLPI}/2016/constructors/ferrari/sprint.json?limit=40`,
      `${JOLPI}/${SITE_SEASON}/constructors/ferrari/results.json?limit=80`,
      `${JOLPI}/${SITE_SEASON}/constructors/ferrari/sprint.json?limit=40`,
    ]);
  });

  it('calls a season whose races never arrived a failure, and asks again next time', async () => {
    fetchJson.mockRejectedValue(new Error('offline'));
    await expect(loadTeamSeason('never_me', 2015)).rejects.toThrow('offline');
    fetchJson.mockReset();
    fetchJson.mockResolvedValue(nothing);
    const season = await loadTeamSeason('never_me', 2015);
    expect(season.races).toEqual([]);
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('keeps a season whose sprints fail: the sprint rows are missing, not the season', async () => {
    fetchJson.mockImplementation((url: string) => (url.endsWith('/sprint.json?limit=40') ? Promise.reject(new Error('offline')) : Promise.resolve(nothing)));
    const season = await loadTeamSeason('sprintless', 2015);
    expect(season).toEqual({ races: [], sprints: [], round: '0' });
  });
});

describe('the markup a constructor page shares across its seasons', () => {
  const card: CardDriver = {
    driverId: 'max_verstappen', givenName: 'Max', familyName: 'Verstappen', standing: 'P1 · 100 pts', label: 'P1, 100 points',
    flag: '', href: '/drivers/max-verstappen/2015/', photo: { src: '/x.webp', width: 320, height: 920, kind: 'cutout' },
  };
  const row = { name: 'Mercedes', href: '/teams/mercedes/2015/', color: '#00D2BE', logo: '', active: false, position: '1', points: '703' };

  it('links a driver and a constructor the build wrote a page for', () => {
    const html = driverCardHtml(card, 'Red Bull Racing', '#1E41FF');
    expect(html).toContain('<a class="driver-card card card-hover" style="--team:#1E41FF" href="/drivers/max-verstappen/2015/"');
    expect(html.trimEnd().endsWith('</a>')).toBe(true);
    expect(miniRowsHtml([row])).toContain('<a class="tp-mini-who" href="/teams/mercedes/2015/">');
  });

  it('shows a driver and a constructor it has no page for without a link', () => {
    const html = driverCardHtml({ ...card, href: null }, 'Red Bull Racing', '#1E41FF');
    expect(html.startsWith('<div class="driver-card card" style="--team:#1E41FF">')).toBe(true);
    expect(html).not.toContain('<a ');
    expect(html.trimEnd().endsWith('</div>')).toBe(true);
    const rows = miniRowsHtml([{ ...row, name: 'Manor', href: null }]);
    expect(rows).toContain('<span class="tp-mini-who">');
    expect(rows).not.toContain('<a ');
  });

  it('marks the row of the team the page is about', () => {
    const rows = miniRowsHtml([{ ...row, href: '/teams/mercedes/', active: true, logo: '/logo.webp' }]);
    expect(rows).toContain('<tr class="is-current">');
    expect(rows).toContain('aria-current="page"');
    expect(rows).toContain('<img class="st-logo" src="/logo.webp"');
  });
});
