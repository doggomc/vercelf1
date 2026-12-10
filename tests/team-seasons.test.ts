import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_SEASON } from '../src/config';
import {
  findTeamPage, findTeamPageByConstructor, findTeamPageByName, teamLineageOfSlug, teamLineagePages, teamPageHref,
  teamSeasonPages,
} from '../src/data/past-team-seasons';
import { FIRST_SEASON } from '../src/data/seasons';
import { teamCarOf, teamLogoOf } from '../src/data/team-art';
import { CAR_PLACEHOLDER, CAR_PLACEHOLDER_SMALL, CAR_PLACEHOLDER_SRCSET } from '../src/data/car-placeholder';
import { TEAM_PROFILES } from '../src/data/team-facts';
import { loadTeamSeason } from '../src/pages/team-season';
import { driverCardHtml, miniRowsHtml, type CardDriver } from '../src/pages/team-view';
import { seasonCards } from '../src/pages/teams-seasons';
import { teamSeasonCar, teamSeasonColor, teamSeasonLogo } from '../src/data/team-look';

const ROOT = resolve(import.meta.dirname, '..');
const index = JSON.parse(readFileSync(resolve(ROOT, 'src/data/past-team-seasons.json'), 'utf8')) as {
  pages: Array<{ slug: string; season: number; name: string; constructorId: string; lineage: string; cdn?: string; drivers?: unknown[] }>;
  champions: Record<string, string>;
};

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
    /* Every finished season from 2015 to the one before the season on show has a champion. */
    expect(winners.length).toBe(SITE_SEASON - FIRST_SEASON);
    expect(Number(winners.at(-1)?.[0])).toBe(SITE_SEASON - 1);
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
    /* Audi's 2027 page is the season on show's, which has the one address the team pages have always had. */
    expect(teamPageHref(findTeamPage('audi', 2027)!)).toBe('/teams/audi/');
    expect(teamPageHref(findTeamPage('audi', 2026)!)).toBe('/teams/audi/2026/');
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

  it('takes the car from the season the page is about', () => {
    expect(teamLogoOf(2026, 'racingbulls', 160)).toBe('https://media.formula1.com/image/upload/c_lfill,w_160/q_auto/v1740000001/common/f1/2026/racingbulls/2026racingbullslogowhite.webp');
    expect(teamCarOf(2024, 'kicksauber', 960)).toBe('https://media.formula1.com/image/upload/c_lfill,w_960/q_auto/v1740000001/common/f1/2024/kicksauber/2024kicksaubercarright.webp');
    /* The library keeps a folder for every team from 2024 on, and for none before. */
    for (const page of index.pages) {
      if (page.season >= 2024) expect(page.cdn, `${page.slug} ${page.season}`).toMatch(/^[a-z0-9]+$/);
      else expect(page.cdn, `${page.slug} ${page.season}`).toBeUndefined();
    }
  });

  it('gives every page the logo its team carries on the grid today', () => {
    const today = new Map(teamSeasonPages(SITE_SEASON).map((page) => [page.lineage, page]));
    expect([...today.keys()].sort()).toEqual([
      'alpine', 'aston-martin', 'audi', 'cadillac', 'ferrari', 'haas', 'mclaren', 'mercedes', 'racing-bulls', 'red-bull-racing', 'williams',
    ]);
    for (let season = FIRST_SEASON; season <= SITE_SEASON + 1; season++) {
      for (const page of teamSeasonPages(season)) {
        const logo = teamSeasonLogo(page, 96);
        const current = today.get(page.lineage);
        if (current) {
          /* The same white logo the season on show shows, whatever year the page is about. */
          expect(logo, `${page.slug} ${page.season}`).toBe(teamLogoOf(SITE_SEASON, current.cdn ?? '', 96));
          expect(logo).toMatch(/logowhite\.webp$/);
        } else {
          /* Manor races no more: its initials stand in, white on nothing. */
          expect(page.lineage).toBe('manor');
          expect(logo.startsWith('data:image/svg+xml,')).toBe(true);
          const svg = decodeURIComponent(logo.slice('data:image/svg+xml,'.length));
          expect(svg).toContain(`>${page.name.split(' ').map((word) => word[0]).join('')}<`);
          expect(svg).toContain('fill="#fff"');
          expect(svg).not.toMatch(/<rect|<image|background/);
        }
      }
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
    /* A driver of a season the build wrote no page for is a card, not a link — and the drivers of
       a season that has not started link to their pages of that season, not to the one on show. */
    expect(past).toContain('href: pastDriverHref(full, page.season)');
    expect(past).not.toContain('driverProfileHref');
  });

  it('finds a team page by the name the feed gives it, in the season asked for', () => {
    expect(findTeamPageByName('Red Bull', 2016)?.slug).toBe('red-bull-racing');
    expect(findTeamPageByName('Alpine F1 Team', 2021)?.slug).toBe('alpine');
    /* The feed's name and the site's differ for a few teams; either finds the page. */
    expect(findTeamPageByName('Alpine', 2021)?.slug).toBe('alpine');
    expect(findTeamPageByName('RB F1 Team', 2024)?.slug).toBe('rb');
    expect(findTeamPageByName('Racing Bulls', 2024)).toBeNull();
    /* A name that team did not race under that season. */
    expect(findTeamPageByName('Lotus F1', 2016)).toBeNull();
    expect(findTeamPageByName('Lotus F1', 2027)).toBeNull();
    /* A season that has not started has no feed name yet, and is found by the name it is shown under. */
    expect(findTeamPageByName('Mercedes', 2027)?.slug).toBe('mercedes');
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
  it('reads the season the site has baked for the constructor asked for', async () => {
    const ferrari = await loadTeamSeason('ferrari', 2015);
    expect(ferrari.races.map((race) => race.round)).toEqual(Array.from({ length: 19 }, (_, index) => String(index + 1)));
    expect(ferrari.sprints).toEqual([]);
    expect(ferrari.round).toBe('19');
    expect(ferrari.races[0]).toMatchObject({ round: '1', raceName: 'Australian Grand Prix', circuitId: 'albert_park', date: '2015-03-15' });
    expect(ferrari.races[0].results).toEqual([
      { driverId: 'vettel', code: 'VET', familyName: 'Vettel', position: '3', positionText: '3', grid: '4', points: '15', status: 'Finished' },
      { driverId: 'raikkonen', code: 'RAI', familyName: 'Räikkönen', position: '12', positionText: 'R', grid: '5', points: '0', status: 'Wheel' },
    ]);
  });

  it('gives a team its two cars of every round, sprints included', async () => {
    const mclaren = await loadTeamSeason('mclaren', 2021);
    expect(mclaren.races).toHaveLength(22);
    expect(mclaren.sprints.map((race) => race.round)).toEqual(['10', '14', '19']);
    expect(mclaren.sprints[0].results.map((car) => [car.code, car.position, car.points])).toEqual([['NOR', '5', '0'], ['RIC', '6', '0']]);
    /* The season before it is read the same way. */
    const before = await loadTeamSeason('ferrari', 2026);
    expect(before.races.length).toBeGreaterThanOrEqual(22);
    expect(before.round).toBe(String(before.races.at(-1)?.round));
    /* The season on show has not raced, so its team page has no rounds yet and says so. */
    const current = await loadTeamSeason('ferrari');
    expect(current).toEqual({ races: [], sprints: [], round: '0' });
  });

  it('has no rounds for a constructor that did not race that season', async () => {
    await expect(loadTeamSeason('ferrari', 2010)).rejects.toThrow('not baked');
    await expect(loadTeamSeason('cadillac', 2021)).resolves.toEqual({ races: [], sprints: [], round: '0' });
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

describe('the teams list of another season', () => {
  const standings = (rows: Array<[string, string, string]>) => rows.map(([id, position, points]) => ({ position, points, Constructor: { constructorId: id } }));
  const drivers = (rows: Array<[string, string, string, string[]]>) => rows.map(([id, givenName, familyName, teams]) => ({
    Driver: { driverId: id, givenName, familyName }, Constructors: teams.map((constructorId) => ({ constructorId })),
  }));

  it('shows a finished season in the order of its final standings, with that season\'s names and pictures', () => {
    const cards = seasonCards(2015, standings([['mercedes', '1', '703'], ['ferrari', '2', '428'], ['sauber', '8', '36']]), drivers([
      ['hamilton', 'Lewis', 'Hamilton', ['mercedes']], ['rosberg', 'Nico', 'Rosberg', ['mercedes']],
      ['vettel', 'Sebastian', 'Vettel', ['ferrari']], ['raikkonen', 'Kimi', 'Räikkönen', ['ferrari']],
      ['nasr', 'Felipe', 'Nasr', ['sauber']], ['ericsson', 'Marcus', 'Ericsson', ['sauber']],
    ]));
    /* Three teams were placed by the standings; the rest of the season's grid follows in the index's order. */
    expect(cards).toHaveLength(10);
    expect(cards.slice(0, 3).map((card) => [card.name, card.href, card.position, card.meta])).toEqual([
      ['Mercedes', '/teams/mercedes/2015/', '1', 'P1 · 703 pts'],
      ['Ferrari', '/teams/ferrari/2015/', '2', 'P2 · 428 pts'],
      ['Sauber', '/teams/sauber/2015/', '8', 'P8 · 36 pts'],
    ]);
    expect(cards.slice(3).every((card) => card.position === '' && card.meta === '2015 constructor')).toBe(true);
    /* The logo the team carries today, and the photograph of that season's car. */
    expect(cards[0].logo).toBe(teamLogoOf(SITE_SEASON, 'mercedes', 96));
    expect(cards.every((card) => card.logo && card.car?.photo && card.car.src.startsWith('/assets/past-cars/2015/'))).toBe(true);
    /* Manor has no entry on the grid today: its initials, white on nothing. */
    expect(cards.find((card) => card.name === 'Manor Marussia')?.logo.startsWith('data:image/svg+xml,')).toBe(true);
    expect(cards[0].car).toEqual({ src: '/assets/past-cars/2015/mercedes.webp', alt: 'Mercedes 2015 car', width: 480, height: 270, photo: true });
    expect(cards[0].drivers).toEqual([
      { name: 'Lewis Hamilton', face: '/assets/past-portraits/2015/hamilton-head.webp' },
      { name: 'Nico Rosberg', face: '/assets/past-portraits/2015/rosberg-head.webp' },
    ]);
    expect(cards[2].color).toBe('#00E701');
  });

  it('places a driver who changed teams at each of them, in championship order', () => {
    const cards = seasonCards(2019, standings([['red_bull', '2', '417'], ['toro_rosso', '6', '85']]), drivers([
      ['max_verstappen', 'Max', 'Verstappen', ['red_bull']],
      ['gasly', 'Pierre', 'Gasly', ['red_bull', 'toro_rosso']],
      ['albon', 'Alexander', 'Albon', ['toro_rosso', 'red_bull']],
      ['kvyat', 'Daniil', 'Kvyat', ['toro_rosso']],
    ]));
    const names = (slug: string) => cards.find((card) => card.href === `/teams/${slug}/2019/`)?.drivers.map((driver) => driver.name);
    expect(names('red-bull-racing')).toEqual(['Max Verstappen', 'Pierre Gasly']);
    expect(names('toro-rosso')).toEqual(['Pierre Gasly', 'Alexander Albon']);
    /* The logo of the team today, and the colour the team raced in that season. */
    const alfa = cards.find((card) => card.href === '/teams/alfa-romeo/2019/');
    expect(alfa?.logo).toBe(teamLogoOf(SITE_SEASON, 'audi', 96));
    expect(alfa?.color).toBe('#B1202A');
    expect(cards.every((card) => card.logo.includes(`/common/f1/${SITE_SEASON}/`) && card.logo.endsWith('logowhite.webp'))).toBe(true);
    /* The face the 2018-redesign folder holds for that season. */
    expect(cards.find((card) => card.href === '/teams/red-bull-racing/2019/')?.drivers[0].face)
      .toBe('https://media.formula1.com/image/upload/c_thumb,g_face,z_0.9,b_rgb:303136,w_128,h_128/q_auto/content/dam/fom-website/2018-redesign-assets/drivers/2019/MaxVer01.png');
  });

  it('crops the face from a season whose portraits are cut-outs, and leaves out a driver it has none for', () => {
    const cards = seasonCards(2025, standings([['mclaren', '1', '833'], ['williams', '5', '137']]), drivers([
      ['norris', 'Lando', 'Norris', ['mclaren']], ['piastri', 'Oscar', 'Piastri', ['mclaren']],
      ['albon', 'Alexander', 'Albon', ['williams']], ['sargeant', 'Logan', 'Sargeant', ['williams']],
    ]));
    const face = (slug: string, at: number) => cards.find((card) => card.href === `/teams/${slug}/2025/`)?.drivers[at]?.face;
    expect(face('mclaren', 0)).toBe('https://media.formula1.com/image/upload/c_thumb,g_face,z_0.9,w_64,h_64/q_auto/d_common:f1:2025:fallback:driver:2025fallbackdriverright.webp/v1740000001/common/f1/2025/mclaren/lannor01/2025mclarenlannor01right.webp');
    /* The standings place a driver the portrait maps do not know: his chip has a name and no face. */
    expect(cards.find((card) => card.href === '/teams/williams/2025/')?.drivers[1]).toEqual({ name: 'Logan Sargeant', face: '' });
  });

  it('shows the season on show from the index alone while it has no standings, and asks for nothing', () => {
    /* The season on show has not started: the entry list paints the grid, each team at the one
       address the season on show has. */
    const cards = seasonCards(2027, null, null);
    expect(cards).toHaveLength(11);
    expect(cards.every((card) => /^\/teams\/[a-z0-9-]+\/$/.test(card.href) && findTeamPage(card.href.split('/')[2], 2027))).toBe(true);
    expect(cards.every((card) => card.position === '' && card.meta === '2027 constructor' && card.drivers.length === 2)).toBe(true);
    /* The library's 2027 folder holds the 2026 car, so the grid shows a solid grey car instead. */
    expect(cards.every((card) => card.logo.includes('/common/f1/2027/') && card.car?.src === CAR_PLACEHOLDER_SMALL && !card.car.photo)).toBe(true);
    expect(cards.every((card) => card.car?.alt === 'The 2027 car has not been revealed yet')).toBe(true);
    expect(cards.map((card) => card.name)).toContain('Audi');
    /* A driver the grid's portrait map holds is shown from the season's own folder. */
    expect(cards.find((card) => card.name === 'Audi')?.drivers).toEqual([
      { name: 'Gabriel Bortoleto', face: 'https://media.formula1.com/image/upload/c_thumb,g_face,z_0.9,w_64,h_64/q_auto/d_common:f1:2027:fallback:driver:2027fallbackdriverright.webp/v1740000001/common/f1/2027/audi/gabbor01/2027audigabbor01right.webp' },
      { name: 'Nico Hülkenberg', face: 'https://media.formula1.com/image/upload/c_thumb,g_face,z_0.9,w_64,h_64/q_auto/d_common:f1:2027:fallback:driver:2027fallbackdriverright.webp/v1740000001/common/f1/2027/audi/nichul01/2027audinichul01right.webp' },
    ]);
  });

  it('ships the grey car that stands in for a season that has not raced', () => {
    /* The two files the placeholder names are published, at the sizes the site lays out for. */
    for (const [width, height] of [[480, 106], [960, 211]]) {
      const file = new URL(`../assets/car-placeholder-${width}.webp`, import.meta.url);
      expect(existsSync(file)).toBe(true);
      const bytes = readFileSync(file);
      const chunk = bytes.toString('latin1', 12, 16);
      /* WebP keeps its size in the header of the first chunk: a 24-bit canvas for the extended
         format, 14 bits per side for a plain lossy frame, 14 bits per side after the signature
         byte for a lossless one. */
      const size = chunk === 'VP8X' ? [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]
        : chunk === 'VP8L' ? [(bytes.readUInt32LE(21) & 0x3fff) + 1, ((bytes.readUInt32LE(21) >> 14) & 0x3fff) + 1]
          : [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
      expect(size).toEqual([width, height]);
    }
  });

  it('refuses a season the index has no constructors for', () => {
    expect(() => seasonCards(2014, null, null)).toThrow(/2014/);
  });

  it('draws a season\'s logo, car and colour the way the team page of that season does', () => {
    const sauber = findTeamPage('sauber', 2015)!;
    const alfa = findTeamPage('alfa-romeo', 2019)!;
    const kick = findTeamPage('kick-sauber', 2024)!;
    const audi = findTeamPage('audi', 2027)!;
    /* The past pages carry the logo the team races under today; the season on show carries its
       own season's folder. */
    const audiToday = 'https://media.formula1.com/image/upload/c_lfill,w_160/q_auto/v1740000001/common/f1/2027/audi/2027audilogowhite.webp';
    expect(teamSeasonLogo(sauber, 160)).toBe(audiToday);
    expect(teamSeasonLogo(alfa, 160)).toBe(audiToday);
    expect(teamSeasonLogo(kick, 160)).toBe(audiToday);
    expect(teamSeasonLogo(audi, 160)).toBe('https://media.formula1.com/image/upload/c_lfill,w_160/q_auto/v1740000001/common/f1/2027/audi/2027audilogowhite.webp');
    expect(teamSeasonLogo(findTeamPage('mercedes', 2015)!, 160)).toBe(teamLogoOf(SITE_SEASON, 'mercedes', 160));
    expect(teamSeasonCar(sauber, 480)).toEqual({ src: '/assets/past-cars/2015/sauber.webp', srcset: '', width: 480, height: 270, photo: true });
    expect(teamSeasonCar(kick, 960)).toEqual({
      src: expect.stringContaining('/common/f1/2024/kicksauber/2024kicksaubercarright.webp'),
      srcset: expect.stringContaining('480w'), width: 960, height: 211, photo: false,
    });
    /* A season that has not raced has no car of its own: a solid grey car stands in, at both sizes. */
    expect(teamSeasonCar(audi, 480)).toEqual({ src: CAR_PLACEHOLDER_SMALL, srcset: CAR_PLACEHOLDER_SRCSET, width: 480, height: 106, photo: false, placeholder: true });
    expect(teamSeasonCar(audi, 960)).toEqual({ src: CAR_PLACEHOLDER, srcset: CAR_PLACEHOLDER_SRCSET, width: 960, height: 211, photo: false, placeholder: true });
    /* A name the maps do not hold wears the colour of the team it has become. */
    expect(teamSeasonColor(findTeamPage('lotus-f1', 2015)!)).toBe('#C9A227');
    expect(teamSeasonColor(findTeamPage('renault', 2020)!)).toBe('#FFD500');
    expect(teamSeasonColor(findTeamPage('alpine', 2021)!)).toBe('#FF0080');
    expect(teamSeasonColor(findTeamPage('manor-marussia', 2015)!)).toBe('#D4001A');
  });

  it('is wired to the list, which fetches it only when the switcher is used', () => {
    const list = readFileSync(resolve(ROOT, 'src/pages/teams.ts'), 'utf8');
    const seasons = readFileSync(resolve(ROOT, 'src/pages/teams-seasons.ts'), 'utf8');
    const template = readFileSync(resolve(ROOT, 'teams.html'), 'utf8');
    const dropdown = readFileSync(resolve(ROOT, 'src/ui/season-select.ts'), 'utf8');
    const gates = readFileSync(resolve(ROOT, 'scripts/check-build.mjs'), 'utf8');
    const page = readFileSync(resolve(ROOT, 'src/pages/team.ts'), 'utf8');
    expect(list).toContain("import('./teams-seasons')");
    /* The page writes the first season out rather than import it: the two must not drift apart. */
    expect(Number(/const FIRST_SEASON = (\d+)/.exec(list)?.[1])).toBe(FIRST_SEASON);
    expect(list).toContain("document.getElementById('tmSeasonWrap')");
    expect(list).toContain('for (let season = SITE_SEASON + 1; season >= FIRST_SEASON; season--)');
    /* The season after the one on show is live: it asks the feed like any other, and keeps the
       index's entry list while the feed has no standings for it. */
    expect(seasons).toContain('loadConstructorStandings(season).catch(() => null)');
    expect(seasons).toContain('loadStandings(season).then(({ rows }) => rows).catch(() => null)');
    expect(seasons).toContain('?? page.drivers ?? []');
    expect(template).toContain('id="tmSeasonWrap"');
    expect(template).toContain('id="teamsTitle"');
    expect(dropdown).toContain("'tmSeason'");
    expect(gates).toContain("'src/pages/teams-seasons.ts'");
    /* A page that is not found leads back to the list of the season that was asked for. */
    expect(page).toContain('/teams?season=${gridYear}');
  });
});
