#!/usr/bin/env python3
"""The driver pages of the seasons before the one on show: one page per driver and season.

Reads Jolpica's final standings for every past season and writes
src/data/past-driver-seasons.json — each driver, the name the site shows, and the seasons he has a
page for. scripts/driver-pages.ts writes dist/drivers/<slug>/<season>/index.html from it and
src/data/past-driver-seasons.ts turns it into links, so a page and the link to it can never
disagree. The pages themselves read a season's standings and results from Jolpica when they open;
only the list of pages is kept here.

Usage: python3 scripts/past-driver-seasons.py --jolpica DIR
DIR holds <year>/driverstandings.json, the answer of
https://api.jolpi.ca/ergast/f1/<year>/driverstandings.json?limit=40 for a season. A season with no
file in DIR is kept as the committed index records it, so after a season ends only that season's
file is needed.
"""
import argparse
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'data' / 'past-driver-seasons.json'
FIRST_SEASON = 2006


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

    last = site_season() - 1
    committed: dict[tuple[str, int], str] = {}
    if OUT.exists():
        for driver in json.loads(OUT.read_text(encoding='utf-8'))['drivers']:
            for season in driver['seasons']:
                committed[(driver['slug'], season)] = driver['name']

    drivers: dict[str, dict] = {}
    ids: dict[str, str] = {}
    read: list[int] = []
    kept: list[int] = []
    for season in range(FIRST_SEASON, last + 1):
        path = args.jolpica / str(season) / 'driverstandings.json'
        if path.exists():
            data = json.loads(path.read_text(encoding='utf-8'))
            rows = data['MRData']['StandingsTable']['StandingsLists'][0]['DriverStandings']
            if not rows:
                raise SystemExit(f'{season}: the standings are empty')
            read.append(season)
            for row in rows:
                driver = row['Driver']
                name = ' '.join(f"{driver['givenName']} {driver['familyName']}".split())
                slug = slugify(name)
                if not slug:
                    raise SystemExit(f'{season}: {name!r} has no slug')
                if ids.setdefault(slug, driver['driverId']) != driver['driverId']:
                    raise SystemExit(f'{season}: {name} and {ids[slug]} share the slug {slug}')
                drivers.setdefault(slug, {'slug': slug, 'name': name, 'seasons': []})['seasons'].append(season)
        else:
            found = [(slug, name) for (slug, year), name in committed.items() if year == season]
            if not found:
                raise SystemExit(f'{season}: no {path} and nothing in the committed index for that season')
            kept.append(season)
            for slug, name in found:
                drivers.setdefault(slug, {'slug': slug, 'name': name, 'seasons': []})['seasons'].append(season)

    ordered = [drivers[slug] for slug in sorted(drivers)]
    OUT.write_text(json.dumps({'drivers': ordered}, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    pages = sum(len(driver['seasons']) for driver in ordered)
    print(f'{len(ordered)} drivers, {pages} pages, {FIRST_SEASON}-{last} -> {OUT.relative_to(ROOT)}')
    print(f'read from {args.jolpica}: {", ".join(map(str, read)) or "nothing"}')
    if kept:
        print(f'kept from the committed index: {", ".join(map(str, kept))}')


if __name__ == '__main__':
    main()
