#!/usr/bin/env python3
"""Official cut-out portraits for past seasons, written to scripts/data/past-portraits.json.

The official image library keeps one folder per season:
  common/f1/<year>/<team>/<code>/<year><team><code>right.webp
It holds cut-outs for the seasons the sport's own site illustrates (2024 onward); an older season's
folder does not exist, and a path that does not exist inside a season that has one is answered with
that season's fallback silhouette. So every candidate is compared with the answer to a path that
certainly does not exist, and only a different image is recorded.

The standings of each season give the drivers and the teams they drove for; the code is derived
from the name, with a few spellings tried. Run it again with --check to confirm that every recorded
portrait is still a real image.

  python3 scripts/past-portraits.py --jolpica DIR     # DIR/<year>/driverstandings.json
  python3 scripts/past-portraits.py                   # asks Jolpica for the standings
  python3 scripts/past-portraits.py --check           # re-verify what is recorded
  python3 scripts/past-portraits.py --emit            # rewrite the module from the recorded data
"""
import argparse
import hashlib
import json
import re
import sys
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'scripts' / 'data' / 'past-portraits.json'
MODULE = ROOT / 'src' / 'data' / 'past-portraits.ts'
JOLPI = 'https://api.jolpi.ca/ergast/f1'
CDN = 'https://media.formula1.com/image/upload'
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'}
FIRST_SEASON = 2015
LAST_SEASON = 2025
PROBE_WIDTH = 200

# The folder a constructor's portraits live in, by Jolpica's constructorId, most likely first.
TEAM_FOLDER = {
    'mercedes': ['mercedes'], 'ferrari': ['ferrari'], 'red_bull': ['redbullracing', 'redbull'],
    'mclaren': ['mclaren'], 'aston_martin': ['astonmartin'], 'alpine': ['alpine'], 'williams': ['williams'],
    'haas': ['haasf1team', 'haas'], 'rb': ['racingbulls', 'rb'], 'racing_bulls': ['racingbulls', 'rb'],
    'kick_sauber': ['kicksauber', 'sauber'], 'sauber': ['kicksauber', 'sauber'], 'audi': ['audi', 'kicksauber'],
    'cadillac': ['cadillac'], 'alphatauri': ['alphatauri', 'torrorosso'], 'toro_rosso': ['torrorosso', 'toro_rosso'],
    'alfa': ['alfaromeo', 'alfa'], 'alfa_romeo': ['alfaromeo', 'alfa'], 'force_india': ['forceindia'],
    'racing_point': ['racingpoint'], 'renault': ['renault'], 'lotus_f1': ['lotus'], 'lotus': ['lotus'],
    'team_lotus': ['teamlotus', 'lotus'], 'manor': ['manor', 'marussia'], 'marussia': ['marussia', 'manor'],
    'caterham': ['caterham'], 'hrt': ['hrt'], 'virgin': ['virgin'], 'toyota': ['toyota'], 'bmw_sauber': ['bmwsauber'],
    'honda': ['honda'], 'brawn': ['brawn'], 'jordan': ['jordan'], 'bar': ['bar'], 'jaguar': ['jaguar'],
    'minardi': ['minardi'], 'arrows': ['arrows'], 'spyker': ['spyker'], 'spyker_mf1': ['spyker', 'mf1'],
    'midland': ['midland', 'mf1'], 'mf1': ['mf1', 'midland'], 'super_aguri': ['superaguri'], 'prost': ['prost'],
    'benetton': ['benetton'], 'tyrrell': ['tyrrell'], 'stewart': ['stewart'], 'ligier': ['ligier'],
    'footwork': ['footwork'], 'brabham': ['brabham'], 'dallara': ['dallara'], 'fondmetal': ['fondmetal'],
    'march': ['march'], 'larrousse': ['larrousse'],
}


def plain(value: str) -> str:
    value = unicodedata.normalize('NFD', value.lower())
    return ''.join(ch for ch in value if not '\u0300' <= ch <= '\u036f')


def codes(given: str, family: str) -> list[str]:
    """The file codes a driver's name can give: three letters of each name and 01, longest first."""
    given_words = [plain(word) for word in re.split(r'\s+', given) if word]
    family_words = [plain(word) for word in re.split(r'\s+', family) if word]
    family_words = [word for word in family_words if word not in ('jr', 'jr.')] or family_words
    given_words = [re.sub(r'[^a-z]', '', word) for word in given_words]
    family_words = [re.sub(r'[^a-z]', '', word) for word in family_words]
    given_words = [word for word in given_words if word]
    family_words = [word for word in family_words if word]
    if not given_words or not family_words:
        return []
    firsts, lasts = [], []
    for word in given_words:
        for cut in (3, 2, 4):
            firsts.append(word[:cut])
    for word in family_words:
        for cut in (3, 2, 4):
            lasts.append(word[:cut])
    for word in family_words[1:]:
        lasts.append(''.join(family_words)[:3])
    out: list[str] = []
    for first in firsts:
        for last in lasts:
            for suffix in ('01', '1', ''):
                code = f'{first}{last}{suffix}'
                if code not in out:
                    out.append(code)
    return out


def url(season: int, team: str, code: str, width: int = PROBE_WIDTH) -> str:
    return (f'{CDN}/c_lfill,w_{width}/q_auto/d_common:f1:{season}:fallback:driver:{season}fallbackdriverright.webp'
            f'/v1740000001/common/f1/{season}/{team}/{code}/{season}{team}{code}right.webp')


def fetch(address: str) -> tuple[str, bytes]:
    try:
        with urllib.request.urlopen(urllib.request.Request(address, headers=UA), timeout=12) as response:
            return 'ok', response.read()
    except Exception as error:  # noqa: BLE001 - a missing file, a timeout and a refusal all mean "not this one"
        return f'error {getattr(error, "code", type(error).__name__)}', b''


def fallback_digest(season: int) -> str | None:
    status, body = fetch(url(season, 'nobody', 'xxx01'))
    return hashlib.sha256(body).hexdigest() if status == 'ok' else None


def standings(season: int, jolpica: Path | None) -> list[dict]:
    if jolpica:
        data = json.loads((jolpica / str(season) / 'driverstandings.json').read_text())
    else:
        with urllib.request.urlopen(urllib.request.Request(f'{JOLPI}/{season}/driverstandings.json?limit=40', headers=UA), timeout=20) as response:
            data = json.loads(response.read())
    lists = data.get('MRData', {}).get('StandingsTable', {}).get('StandingsLists', [])
    return lists[0].get('DriverStandings', []) if lists else []


def find(season: int, row: dict, fallback: str) -> str | None:
    driver = row['Driver']
    folders: list[str] = []
    for constructor in row.get('Constructors', []):
        for folder in TEAM_FOLDER.get(constructor.get('constructorId', ''), []):
            if folder not in folders:
                folders.append(folder)
    for team in folders:
        for code in codes(driver.get('givenName', ''), driver.get('familyName', ''))[:24]:
            status, body = fetch(url(season, team, code))
            if status == 'ok' and hashlib.sha256(body).hexdigest() != fallback:
                return f'{team}/{code}'
    return None


def write_module(result: dict[str, dict[str, str]]) -> None:
    """The module the site imports: the recorded files and the one function that reads them."""
    body = json.dumps(result, indent=2, sort_keys=True)
    MODULE.write_text('''/* Generated by scripts/past-portraits.py from scripts/data/past-portraits.json; do not edit by hand.

   The official cut-out of a driver in a past season, where the library has one: the seasons the
   sport's own site illustrates. Nothing here is loaded until a past season is on the page. */
import { portraitOfSeason } from './portraits';

/** season -> Jolpica driverId -> `<team>/<code>` in that season's folder. */
const PAST_PORTRAIT: Record<string, Record<string, string>> = ''' + body + ''';

/** The official cut-out of a driver in a past season, or '' when the library has none for him. */
export const pastPortrait = (driverId: string | null, season: number, width: 320 | 440 | 600 = 600): string => {
  const file = driverId ? PAST_PORTRAIT[String(season)]?.[driverId] : undefined;
  return file ? portraitOfSeason(file, season, width) : '';
};
''')


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--jolpica', type=Path, help='directory with <year>/driverstandings.json')
    parser.add_argument('--seasons', default=f'{FIRST_SEASON}-{LAST_SEASON}', help='e.g. 2024-2025')
    parser.add_argument('--check', action='store_true', help='verify the recorded portraits and change nothing')
    parser.add_argument('--emit', action='store_true', help='rewrite src/data/past-portraits.ts from the recorded data')
    args = parser.parse_args()
    first, _, last = args.seasons.partition('-')
    seasons = range(int(first), int(last or first) + 1)
    recorded = json.loads(OUT.read_text()) if OUT.exists() else {}
    if args.emit:
        write_module(recorded)
        print(f'wrote {MODULE.relative_to(ROOT)} from {OUT.relative_to(ROOT)}')
        return 0

    if args.check:
        problems = []
        with ThreadPoolExecutor(6) as pool:
            fallbacks = dict(zip(seasons, pool.map(fallback_digest, seasons)))
            for season in seasons:
                for driver_id, file in recorded.get(str(season), {}).items():
                    team, _, code = file.partition('/')
                    status, body = fetch(url(season, team, code))
                    if status != 'ok' or hashlib.sha256(body).hexdigest() == fallbacks[season]:
                        problems.append(f'{season} {driver_id} {file}: {status}')
        total = sum(len(entries) for entries in recorded.values())
        print(f'{total} recorded portraits checked, {len(problems)} problems')
        for problem in problems:
            print('  ', problem)
        return 1 if problems else 0

    result: dict[str, dict[str, str]] = {}
    for season in seasons:
        fallback = fallback_digest(season)
        if fallback is None:
            print(f'{season}: the library has no folder for this season')
            continue
        rows = standings(season, args.jolpica)
        with ThreadPoolExecutor(6) as pool:
            found = list(pool.map(lambda row: find(season, row, fallback), rows))
        entries = {row['Driver']['driverId']: file for row, file in zip(rows, found) if file}
        if entries:
            result[str(season)] = entries
        missing = [f"{row['Driver']['givenName']} {row['Driver']['familyName']}" for row, file in zip(rows, found) if not file]
        print(f'{season}: {len(entries)} of {len(rows)} drivers' + (f' — none for {", ".join(missing)}' if missing else ''))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, indent=2, sort_keys=True) + '\n')
    write_module(result)
    print(f'wrote {OUT.relative_to(ROOT)}: {sum(len(entries) for entries in result.values())} portraits in {len(result)} seasons')
    return 0


if __name__ == '__main__':
    sys.exit(main())
