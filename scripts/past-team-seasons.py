#!/usr/bin/env python3
"""The constructor pages of every season the site offers: one page per team and season.

Reads Jolpica's final constructor standings for every season from 2015 to the one on show and
writes src/data/past-team-seasons.json — every page's address, the name the team raced under that
season, the id the feed knows it by, and the facts the page prints. scripts/team-pages.ts writes
dist/teams/<slug>/<season>/index.html from it and src/data/past-team-seasons.ts turns it into
links, so a page and the link to it can never disagree. The pages themselves read a season's
standings and results from Jolpica when they open; only the list of pages is kept here.

The facts a page prints — the entry name the team raced under, its power unit, its base, the
first season of the team it descends from — come from scripts/data/team-facts.json, which is kept
by hand from Wikipedia's "Teams and drivers" table of each season
(https://en.wikipedia.org/wiki/<year>_Formula_One_World_Championship). A season the site is about
to show has no standings yet; its teams and drivers are listed there and carry no feed id.

A team's titles on the page of a season are counted here: the titles its lineage had won before
2015, plus the championships of the seasons the champions table records up to and including that
season — a season that is still the one on show, or has not started, is not counted.

Usage: python3 scripts/past-team-seasons.py [--jolpica DIR]
DIR holds <year>/constructorstandings.json, the answer of
https://api.jolpi.ca/ergast/f1/<year>/constructorstandings.json?limit=20 for a season. A season
with no file in DIR is kept as the committed index records it, so after a season ends only that
season's file is needed.
"""
import argparse
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'data' / 'past-team-seasons.json'
FACTS = ROOT / 'scripts' / 'data' / 'team-facts.json'
FIRST_SEASON = 2015

# The feed keeps an older name for a team that has since been renamed, and spells a few of the
# grid's teams the way the standings do. These are the names the site shows instead.
NAMES = {
    'red_bull': 'Red Bull Racing',
    'haas': 'Haas',
    'alpine': 'Alpine',
    'cadillac': 'Cadillac',
}


def slugify(value: str) -> str:
    """The site's one slug rule (src/data/slugs.ts)."""
    value = unicodedata.normalize('NFD', value.lower())
    value = ''.join(char for char in value if not '\u0300' <= char <= '\u036f')
    return re.sub(r'[^a-z0-9]+', '-', value).strip('-')


def site_season() -> int:
    source = (ROOT / 'src' / 'config.ts').read_text(encoding='utf-8')
    match = re.search(r'SITE_SEASON(?:\s*:\s*number)?\s*=\s*(\d{4})', source)
    if not match:
        raise SystemExit('could not read SITE_SEASON from src/config.ts')
    return int(match.group(1))


def display_name(constructor_id: str, api_name: str, season: int) -> str:
    """The name the team raced under that season."""
    if constructor_id == 'manor':
        return 'Manor Marussia' if season == 2015 else 'Manor'
    if constructor_id == 'rb':
        return 'RB' if season == 2024 else 'Racing Bulls'
    if constructor_id == 'sauber' and season >= 2024:
        return 'Kick Sauber'
    return NAMES.get(constructor_id, api_name)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--jolpica', type=Path, help='directory of <year>/constructorstandings.json')
    args = parser.parse_args()

    last = site_season()
    facts = json.loads(FACTS.read_text(encoding='utf-8'))
    lineages: dict[str, dict] = facts['lineages']
    season_facts: dict[str, dict[str, dict]] = facts['seasons']

    committed: dict[tuple[str, int], dict] = {}
    committed_champions: dict[int, str] = {}
    if OUT.exists():
        previous = json.loads(OUT.read_text(encoding='utf-8'))
        committed = {(page['slug'], page['season']): page for page in previous['pages']}
        committed_champions = {int(season): champion for season, champion in previous.get('champions', {}).items()}

    pages: dict[tuple[str, int], dict] = {}
    champions: dict[int, str] = {}
    read: list[int] = []
    kept: list[int] = []

    def add(slug: str, season: int, **fields) -> None:
        fact = season_facts.get(str(season), {}).get(slug)
        if fact is None:
            raise SystemExit(f'{season}: no facts for {slug} in {FACTS.relative_to(ROOT)}')
        lineage = fact['lineage']
        if lineage not in lineages:
            raise SystemExit(f'{season}: {slug} names the unknown lineage {lineage!r}')
        page = {
            'slug': slug,
            'season': season,
            'lineage': lineage,
            'entryName': fact['entry'],
            'powerUnit': fact['powerUnit'],
            **fields,
        }
        if fact.get('cdn'):
            page['cdn'] = fact['cdn']
        if fact.get('drivers'):
            page['drivers'] = fact['drivers']
        pages[(slug, season)] = page

    for season in range(FIRST_SEASON, last + 1):
        path = args.jolpica / str(season) / 'constructorstandings.json' if args.jolpica else None
        if path is not None and path.exists():
            data = json.loads(path.read_text(encoding='utf-8'))
            rows = data['MRData']['StandingsTable']['StandingsLists'][0]['ConstructorStandings']
            if not rows:
                raise SystemExit(f'{season}: the standings are empty')
            read.append(season)
            champions[season] = rows[0]['Constructor']['constructorId']
            for row in rows:
                constructor = row['Constructor']
                name = display_name(constructor['constructorId'], constructor['name'], season)
                slug = slugify(name)
                add(slug, season, name=name, constructorId=constructor['constructorId'], apiName=constructor['name'])
            known = set(season_facts.get(str(season), {}))
            written = {slug for (slug, year) in pages if year == season}
            if known != written:
                raise SystemExit(f'{season}: the facts list {sorted(known - written)} that the standings do not, '
                                 f'and miss {sorted(written - known)}')
        else:
            found = [page for (slug, year), page in committed.items() if year == season]
            if not found:
                raise SystemExit(f'{season}: no {path} and nothing in the committed index for that season')
            kept.append(season)
            for page in found:
                pages[(page['slug'], season)] = dict(page)
            if season in committed_champions:
                champions[season] = committed_champions[season]

    # The seasons the site is about to show: the teams the facts list, under the name the lineage
    # last raced under.
    upcoming: list[int] = []
    for season in sorted(int(year) for year in season_facts if int(year) > last):
        upcoming.append(season)
        found = [page for (slug, year), page in committed.items() if year == season]
        if found:
            kept.append(season)
            for page in found:
                pages[(page['slug'], season)] = dict(page)
            continue
        for slug, fact in season_facts[str(season)].items():
            earlier = sorted((page for (other, year), page in pages.items() if year < season and page['lineage'] == fact['lineage']),
                             key=lambda page: page['season'])
            if not earlier:
                raise SystemExit(f'{season}: {slug} has no earlier page to take its name from')
            add(slug, season, name=fact.get('name') or earlier[-1]['name'], constructorId='', apiName='')

    # A champion's lineage, from the page it has that season.
    def champion_lineage(season: int) -> str:
        for (slug, year), page in pages.items():
            if year == season and page['constructorId'] == champions[season]:
                return page['lineage']
        raise SystemExit(f'{season}: the champion {champions[season]} has no page')

    champion_lineages = {season: champion_lineage(season) for season in champions}
    for page in pages.values():
        lineage = lineages[page['lineage']]
        page['base'] = lineage['base']
        page['firstSeason'] = lineage['firstSeason']
        page['titles'] = lineage['titles'] + sum(
            1 for season, winner in champion_lineages.items()
            if winner == page['lineage'] and (season < page['season'] or (season == page['season'] and page['season'] < last)))

    ordered = sorted(pages.values(), key=lambda page: (page['season'], page['name']))
    OUT.write_text(json.dumps({
        'pages': ordered,
        'champions': {str(season): champions[season] for season in sorted(champions)},
    }, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'{len(ordered)} pages, {FIRST_SEASON}-{last} -> {OUT.relative_to(ROOT)}')
    if read:
        print(f'read from {args.jolpica}: {", ".join(map(str, read))}')
    if kept:
        print(f'kept from the committed index: {", ".join(map(str, sorted(set(kept))))}')
    if upcoming:
        print(f'upcoming: {", ".join(map(str, upcoming))}')


if __name__ == '__main__':
    main()
