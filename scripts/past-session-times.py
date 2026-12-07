#!/usr/bin/env python3
"""Write src/data/past-session-times.ts: the session start times (UTC) of the seasons Jolpica
lists with a date and no clock for practice and qualifying — 2018 to 2021.

    python3 scripts/past-session-times.py                 # read formula1.com, write the file
    python3 scripts/past-session-times.py --check         # fail when the file is out of date
    python3 scripts/past-session-times.py --from-json FILE  # build from a saved fetch

Times come from each race page's schema.org sub-events on formula1.com, exactly as
scripts/fetch-calendar.py reads the season on show. Jolpica has no clock for these sessions,
and its 2020 Eifel and Portuguese race times are an hour out, so the race is taken from here
as well. No network call happens at build time: the generated file is committed.
"""
import html
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/data/past-session-times.ts'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
SEASONS = (2018, 2019, 2020, 2021)

# Jolpica's race name -> the page slug on formula1.com, for the seasons below.
PAGE_SLUGS = {
    'Australian Grand Prix': 'australia', 'Bahrain Grand Prix': 'bahrain', 'Chinese Grand Prix': 'china',
    'Azerbaijan Grand Prix': 'azerbaijan', 'Spanish Grand Prix': 'spain', 'Monaco Grand Prix': 'monaco',
    'Canadian Grand Prix': 'canada', 'French Grand Prix': 'france', 'Austrian Grand Prix': 'austria',
    'British Grand Prix': 'great-britain', 'German Grand Prix': 'germany', 'Hungarian Grand Prix': 'hungary',
    'Belgian Grand Prix': 'belgium', 'Italian Grand Prix': 'italy', 'Singapore Grand Prix': 'singapore',
    'Russian Grand Prix': 'russia', 'Japanese Grand Prix': 'japan', 'United States Grand Prix': 'united-states',
    'Mexican Grand Prix': 'mexico', 'Brazilian Grand Prix': 'brazil', 'Abu Dhabi Grand Prix': 'united-arab-emirates',
    'Styrian Grand Prix': 'styria', '70th Anniversary Grand Prix': '70th-anniversary', 'Tuscan Grand Prix': 'tuscany',
    'Eifel Grand Prix': 'germany', 'Portuguese Grand Prix': 'portugal', 'Emilia Romagna Grand Prix': 'emilia-romagna',
    'Turkish Grand Prix': 'turkey', 'Sakhir Grand Prix': 'sakhir', 'Dutch Grand Prix': 'netherlands',
    'Mexico City Grand Prix': 'mexico', 'São Paulo Grand Prix': 'brazil', 'Saudi Arabian Grand Prix': 'saudi-arabia',
    'Qatar Grand Prix': 'qatar',
}
# 2021 called its Saturday sprint "Sprint Qualifying"; Jolpica files that race under Sprint.
PAGE_SLUGS['Emilia Romagna Grand Prix'] = {2020: 'emilia-romagna', 2021: 'emiliaromagna'}

# The official session name -> the slug src/data/schedule.ts and schedule-seasons.ts use.
SESSION_SLUGS = {
    'Practice 1': 'fp1', 'Practice 2': 'fp2', 'Practice 3': 'fp3', 'Qualifying': 'qualifying',
    'Sprint Qualifying': 'sprint', 'Sprint': 'sprint', 'Race': 'race',
}
PATTERN = re.compile(r'"name":"([^"]+?) - [^"]*","description":"[^"]*","image":\{.*?\},"startDate":"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})\.000Z"')


def fetch(url: str) -> str:
    result = subprocess.run(['curl', '-s', '--max-time', '40', '-A', UA, url], capture_output=True, text=True, check=True)
    return result.stdout


def live_sessions(season: int, round_no: int, race_name: str) -> list:
    slug = PAGE_SLUGS.get(race_name)
    if isinstance(slug, dict):
        slug = slug.get(season)
    if not slug:
        raise SystemExit(f'{season}/{round_no} {race_name}: no page slug — add it to PAGE_SLUGS')
    found = [(html.unescape(m.group(1)), f'{m.group(2)}T{m.group(3)}Z') for m in PATTERN.finditer(fetch(f'https://www.formula1.com/en/racing/{season}/{slug}'))]
    if not found:
        raise SystemExit(f'{season}/{round_no} {race_name}: no sessions found on /en/racing/{season}/{slug}')
    return [{'name': name, 'start': start} for name, start in found]


def to_starts(sessions: list) -> dict:
    """Session slug -> ISO start, or null for a session the weekend did not have. Imola 2020 was a
    two-day weekend with a single practice session, which the timing sheet calls Practice 1."""
    starts = {}
    for session in sessions:
        name = session['name']
        if name == 'Practice':
            starts.update(fp1=session['start'], fp2=None, fp3=None)
            continue
        slug = SESSION_SLUGS.get(name)
        if not slug:
            raise SystemExit(f'unknown session name "{name}" — add it to SESSION_SLUGS')
        starts[slug] = session['start']
    for required in ('fp1', 'qualifying', 'race'):
        if not starts.get(required):
            raise SystemExit(f'session {required} is missing from {sessions}')
    return starts


def table() -> dict:
    saved = None
    if '--from-json' in sys.argv:
        saved = json.load(open(sys.argv[sys.argv.index('--from-json') + 1]))
    out = {}
    for season in SEASONS:
        out[season] = {}
        if saved:
            keys = sorted((int(key.split('/')[1]), key) for key in saved if key.startswith(f'{season}/'))
            rounds = [(round_no, saved[key]['raceName'], saved[key].get('sessions')) for round_no, key in keys]
            if any(not record.get('ok') for _, _, record in [(r, n, saved[f'{season}/{r}']) for r, n, _ in rounds]):
                raise SystemExit(f'{season}: the saved fetch has a round without sessions')
        else:
            calendar = json.loads(fetch(f'https://api.jolpi.ca/ergast/f1/{season}.json?limit=100'))['MRData']['RaceTable']['Races']
            rounds = [(int(race['round']), race['raceName'], None) for race in calendar]
        for round_no, name, sessions in rounds:
            if sessions is None:
                sessions = live_sessions(season, round_no, name)
            out[season][round_no] = to_starts(sessions)
            print(f'{season}/{round_no:2d} {name[:34]:34s} {len(sessions)} sessions')
    return out


def render(data: dict) -> str:
    lines = [
        '/* Session start times (UTC) for the seasons Jolpica lists with a date and no clock for',
        '   practice and qualifying: 2018-2021. Each round maps a session slug to its ISO start, or',
        '   to null for a session the weekend did not have (Imola 2020 was a two-day weekend',
        '   with a single practice session).',
        '',
        '   Loaded on demand by src/pages/schedule-seasons.ts, so a visitor who never opens one of',
        '   these seasons does not download it. Generated by scripts/past-session-times.py from',
        '   formula1.com; do not edit by hand. */',
        '',
        'export type PastSessionStarts = Record<string, string | null>;',
        '',
        'export const PAST_SESSION_TIMES: Record<number, Record<number, PastSessionStarts>> = {',
    ]
    for season, rounds in data.items():
        lines.append(f'  {season}: {{')
        for round_no, starts in rounds.items():
            body = ', '.join(f"{slug}: {'null' if start is None else repr(start)}" for slug, start in starts.items())
            lines.append(f'    {round_no}: {{ {body} }},')
        lines.append('  },')
    lines.append('};')
    return '\n'.join(lines) + '\n'


def main() -> None:
    data = table()
    text = render(data)
    if '--check' in sys.argv:
        if OUT.read_text() != text:
            raise SystemExit(f'{OUT.relative_to(ROOT)} is out of date — run scripts/past-session-times.py')
        print(f'{OUT.relative_to(ROOT)} is up to date')
        return
    OUT.write_text(text)
    rounds = sum(len(season) for season in data.values())
    print(f'wrote {OUT.relative_to(ROOT)} ({rounds} rounds)')


if __name__ == '__main__':
    main()
