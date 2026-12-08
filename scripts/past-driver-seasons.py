#!/usr/bin/env python3
"""The driver pages of every season but the one on show: one page per driver and season.

Reads Jolpica's final standings for every past season and writes
src/data/past-driver-seasons.json — each driver, the name the site shows, and the seasons he has a
page for. scripts/driver-pages.ts writes dist/drivers/<slug>/<season>/index.html from it and
src/data/past-driver-seasons.ts turns it into links, so a page and the link to it can never
disagree. The pages themselves read a season's standings and results from Jolpica when they open;
only the list of pages is kept here.

A season the site is about to show is listed as well, so a link from its team pages and its grid
opens a page of that season rather than the season on show. The feed has no standings for it
until the first race, so its drivers are the entry list src/data/past-team-seasons.json records;
once DIR holds that season's standings they are read from there instead.

Usage: python3 scripts/past-driver-seasons.py --jolpica DIR
DIR holds <year>/driverstandings.json, the answer of
https://api.jolpi.ca/ergast/f1/<year>/driverstandings.json?limit=40 for a season. A past season
with no file in DIR is kept as the committed index records it, so after a season ends only that
season's file is needed.
"""
import argparse
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'data' / 'past-driver-seasons.json'
FIRST_SEASON = 2015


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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--jolpica', type=Path, required=True, help='directory of <year>/driverstandings.json')
    args = parser.parse_args()

    site = site_season()
    last = site - 1
    committed: dict[tuple[str, int], str] = {}
    if OUT.exists():
        for driver in json.loads(OUT.read_text(encoding='utf-8'))['drivers']:
            for season in driver['seasons']:
                committed[(driver['slug'], season)] = driver['name']

    drivers: dict[str, dict] = {}
    ids: dict[str, str] = {}
    read: list[int] = []
    kept: list[int] = []

    def add(season: int, driver: dict) -> None:
        name = ' '.join(f"{driver['givenName']} {driver['familyName']}".split())
        slug = slugify(name)
        if not slug:
            raise SystemExit(f'{season}: {name!r} has no slug')
        if ids.setdefault(slug, driver['driverId']) != driver['driverId']:
            raise SystemExit(f'{season}: {name} and {ids[slug]} share the slug {slug}')
        seasons = drivers.setdefault(slug, {'slug': slug, 'name': name, 'seasons': []})['seasons']
        if season in seasons:
            raise SystemExit(f'{season}: {name} is listed twice')
        seasons.append(season)

    for season in range(FIRST_SEASON, last + 1):
        path = args.jolpica / str(season) / 'driverstandings.json'
        if path.exists():
            data = json.loads(path.read_text(encoding='utf-8'))
            rows = data['MRData']['StandingsTable']['StandingsLists'][0]['DriverStandings']
            if not rows:
                raise SystemExit(f'{season}: the standings are empty')
            read.append(season)
            for row in rows:
                add(season, row['Driver'])
        else:
            found = [(slug, name) for (slug, year), name in committed.items() if year == season]
            if not found:
                raise SystemExit(f'{season}: no {path} and nothing in the committed index for that season')
            kept.append(season)
            for slug, name in found:
                drivers.setdefault(slug, {'slug': slug, 'name': name, 'seasons': []})['seasons'].append(season)

    # The seasons after the one on show: the feed's standings once it has them, and until then
    # the drivers each team page of that season records as its entry.
    teams = json.loads((ROOT / 'src' / 'data' / 'past-team-seasons.json').read_text(encoding='utf-8'))['pages']
    future = sorted({page['season'] for page in teams if page['season'] > site})
    listed: list[int] = []
    for season in future:
        path = args.jolpica / str(season) / 'driverstandings.json'
        if path.exists():
            data = json.loads(path.read_text(encoding='utf-8'))
            rows = data['MRData']['StandingsTable']['StandingsLists'][0]['DriverStandings']
            if not rows:
                raise SystemExit(f'{season}: the standings are empty')
            read.append(season)
            for row in rows:
                add(season, row['Driver'])
        else:
            listed.append(season)
            for page in teams:
                if page['season'] == season:
                    for driver in page.get('drivers', []):
                        add(season, driver)

    ordered = [drivers[slug] for slug in sorted(drivers)]
    OUT.write_text(json.dumps({'drivers': ordered}, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    pages = sum(len(driver['seasons']) for driver in ordered)
    print(f'{len(ordered)} drivers, {pages} pages, {FIRST_SEASON}-{last}'
          + (f' and {", ".join(map(str, future))}' if future else '')
          + f' -> {OUT.relative_to(ROOT)}')
    print(f'read from {args.jolpica}: {", ".join(map(str, read)) or "nothing"}')
    if kept:
        print(f'kept from the committed index: {", ".join(map(str, kept))}')
    for season in listed:
        entered = sum(1 for driver in ordered if season in driver['seasons'])
        print(f'{season}: {entered} drivers from the entry list the team index records')


if __name__ == '__main__':
    main()
