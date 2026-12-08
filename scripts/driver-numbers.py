#!/usr/bin/env python3
"""The number each driver raced under in every finished season.

Reads Jolpica's race results for every season from 2015 to the one before the season on show and
writes src/data/driver-numbers.json: for each season, the number each driver carried, and — for a
driver who changed teams during a season and carried a different number for each — the number he
had with that team. The feed's own record of a driver holds the number he is known by today, so a
page of a past season would otherwise show that one number for every season he raced.

A driver's number for a season is the one he carried in most of its races (the later one where
two are tied). A number he carried for a single race of a team he left is not kept: the team page
of that season shows the one he finished it with.

Usage: python3 scripts/driver-numbers.py --jolpica DIR
DIR holds <year>/results-<offset>.json, the answers of
https://api.jolpi.ca/ergast/f1/<year>/results.json?limit=100&offset=<n> for a season (the feed
answers at most 100 results at a time, so a season has several files).
"""
import argparse
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'data' / 'driver-numbers.json'
PAGES = ROOT / 'src' / 'data' / 'past-driver-seasons.json'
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


def read_season(directory: Path, season: int) -> list[tuple[int, str, str, str]]:
    """Every race entry of a season: (round, driverId, constructorId, number)."""
    files = sorted(directory.glob('results-*.json'), key=lambda path: int(re.search(r'(\d+)\.json$', path.name).group(1)))
    if not files:
        raise SystemExit(f'{season}: no results-*.json in {directory}')
    entries: list[tuple[int, str, str, str]] = []
    names: dict[str, str] = {}
    total = None
    for path in files:
        data = json.loads(path.read_text(encoding='utf-8'))
        if total is None:
            total = int(data['MRData']['total'])
        for race in data['MRData']['RaceTable']['Races']:
            for result in race['Results']:
                driver = result['Driver']
                number = str(result.get('number', '')).strip()
                if not number:
                    raise SystemExit(f'{season} round {race["round"]}: {driver["driverId"]} has no number')
                entries.append((int(race['round']), driver['driverId'], result['Constructor']['constructorId'], number))
                names[driver['driverId']] = ' '.join(f"{driver['givenName']} {driver['familyName']}".split())
    if len(entries) != total:
        raise SystemExit(f'{season}: read {len(entries)} results but the feed lists {total} — a page of results is missing')
    read_season.names = names  # type: ignore[attr-defined]
    return entries


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--jolpica', type=Path, required=True, help='directory of <year>/results-<offset>.json')
    args = parser.parse_args()

    last = site_season() - 1
    seasons: dict[int, dict[str, str]] = {}
    teams: dict[int, dict[str, dict[str, str]]] = {}
    notes: list[str] = []

    for season in range(FIRST_SEASON, last + 1):
        entries = read_season(args.jolpica / str(season), season)
        names: dict[str, str] = read_season.names  # type: ignore[attr-defined]
        # driverId -> (constructorId, number) -> the rounds he carried it
        carried: dict[str, dict[tuple[str, str], list[int]]] = {}
        for round_no, driver_id, constructor_id, number in entries:
            carried.setdefault(driver_id, {}).setdefault((constructor_id, number), []).append(round_no)

        numbers: dict[str, str] = {}
        by_team: dict[str, dict[str, str]] = {}
        for driver_id, pairs in carried.items():
            # The number he carried in most races; the later one where two are tied.
            (constructor_id, number), _ = sorted(pairs.items(), key=lambda item: (-len(item[1]), -max(item[1])))[0]
            numbers[driver_id] = number
            for (other_constructor, other_number), rounds in pairs.items():
                if other_number == number:
                    continue
                # A number he carried for the team he is recorded with in the last race he drove
                # is the one that team's page shows; one he carried before he changed it there
                # (Hartley's 39 at Toro Rosso in 2017) is not kept.
                if other_constructor == constructor_id:
                    notes.append(f'{season}: {names[driver_id]} carried {other_number} for {len(rounds)} race(s) of {constructor_id} before {number}')
                    continue
                by_team.setdefault(other_constructor, {})[driver_id] = other_number
                notes.append(f'{season}: {names[driver_id]} carried {other_number} for {other_constructor}, {number} for {constructor_id}')
        seasons[season] = {driver_id: numbers[driver_id] for driver_id in sorted(numbers)}
        if by_team:
            teams[season] = {team: dict(sorted(drivers.items())) for team, drivers in sorted(by_team.items())}

        # Every page of a finished season needs a number, or the page would fall back to the one
        # the feed knows the driver by today.
        index = json.loads(PAGES.read_text(encoding='utf-8'))
        slugs = {slugify(names[driver_id]) for driver_id in numbers}
        missing = [driver['name'] for driver in index['drivers'] if season in driver['seasons'] and driver['slug'] not in slugs]
        if missing:
            raise SystemExit(f'{season}: no number for {", ".join(missing)} — a page of that season would show the wrong one')

    lines = ['{', ' "seasons": {']
    ordered = sorted(seasons)
    for position, season in enumerate(ordered):
        body = json.dumps(seasons[season], ensure_ascii=False, separators=(',', ':'))
        lines.append(f'  "{season}": {body}' + (',' if position < len(ordered) - 1 else ''))
    lines.append(' },')
    lines.append(' "teams": {')
    ordered_teams = sorted(teams)
    for position, season in enumerate(ordered_teams):
        body = json.dumps(teams[season], ensure_ascii=False, separators=(',', ':'))
        lines.append(f'  "{season}": {body}' + (',' if position < len(ordered_teams) - 1 else ''))
    lines.append(' }')
    lines.append('}')
    OUT.write_text('\n'.join(lines) + '\n', encoding='utf-8')

    print(f'{FIRST_SEASON}-{last}: ' + ', '.join(f'{season} {len(seasons[season])}' for season in ordered) + f' -> {OUT.relative_to(ROOT)}')
    for note in notes:
        print(note)


if __name__ == '__main__':
    main()
