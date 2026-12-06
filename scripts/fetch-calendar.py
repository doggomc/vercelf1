#!/usr/bin/env python3
"""Write src/data/schedule-<season>.ts from the official Formula 1 pages: the rounds, and the
pre-season testing days as `rawTesting<season>` in the same file.

    python3 scripts/fetch-calendar.py                  # 2027
    python3 scripts/fetch-calendar.py 2027
    python3 scripts/fetch-calendar.py 2027 --testing   # only the pre-season testing days

Dates, session names and session start times (UTC) are read from each race page's
schema.org data on formula1.com. Everything the pages do not carry is listed in
META below: the site's own slug, the display name, the circuit, the locality, the
country, the time zone and the flag code. Re-run this when the FIA changes times.
The flag codes are written to src/data/season-flags.ts, not to the calendar, so the pages
that show a calendar do not carry a second copy of them.

No network call happens at build time: the generated TypeScript file is committed.
"""
import html
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

# Host flag of every round, in round order, for a season that is already raced and so is not in
# META. The table is rewritten from META and from here whenever this script runs.
FLAGS = {
    2026: 'au cn jp us ca mc es at gb be hu nl it es az my sg us mx br us qa ae'.split(),
}

# [site slug, page slug on formula1.com, display name, circuit, locality, country, tz, flag]
META = {
    2027: [
        ['bahrain', 'bahrain', 'Bahrain Grand Prix', 'Bahrain International Circuit', 'Sakhir', 'Bahrain', 'Asia/Bahrain', 'bh'],
        ['saudi', 'saudi-arabia', 'Saudi Arabian Grand Prix', 'Jeddah Corniche Circuit', 'Jeddah', 'Saudi Arabia', 'Asia/Riyadh', 'sa'],
        ['australia', 'australia', 'Australian Grand Prix', 'Albert Park Grand Prix Circuit', 'Melbourne', 'Australia', 'Australia/Melbourne', 'au'],
        ['japan', 'japan', 'Japanese Grand Prix', 'Suzuka Circuit', 'Suzuka', 'Japan', 'Asia/Tokyo', 'jp'],
        ['china', 'china', 'Chinese Grand Prix', 'Shanghai International Circuit', 'Shanghai', 'China', 'Asia/Shanghai', 'cn'],
        ['miami', 'miami', 'Miami Grand Prix', 'Miami International Autodrome', 'Miami', 'USA', 'America/New_York', 'us'],
        ['canada', 'canada', 'Canadian Grand Prix', 'Circuit Gilles Villeneuve', 'Montreal', 'Canada', 'America/Toronto', 'ca'],
        ['monaco', 'monaco', 'Monaco Grand Prix', 'Circuit de Monaco', 'Monte Carlo', 'Monaco', 'Europe/Monaco', 'mc'],
        ['portugal', 'portugal', 'Portuguese Grand Prix', 'Autódromo Internacional do Algarve', 'Portimão', 'Portugal', 'Europe/Lisbon', 'pt'],
        ['britain', 'great-britain', 'British Grand Prix', 'Silverstone Circuit', 'Silverstone', 'UK', 'Europe/London', 'gb'],
        ['austria', 'austria', 'Austrian Grand Prix', 'Red Bull Ring', 'Spielberg', 'Austria', 'Europe/Vienna', 'at'],
        ['belgium', 'belgium', 'Belgian Grand Prix', 'Circuit de Spa-Francorchamps', 'Spa', 'Belgium', 'Europe/Brussels', 'be'],
        ['hungary', 'hungary', 'Hungarian Grand Prix', 'Hungaroring', 'Budapest', 'Hungary', 'Europe/Budapest', 'hu'],
        ['italy', 'italy', 'Italian Grand Prix', 'Autodromo Nazionale di Monza', 'Monza', 'Italy', 'Europe/Rome', 'it'],
        ['spain', 'spain', 'Spanish Grand Prix', 'Madring', 'Madrid', 'Spain', 'Europe/Madrid', 'es'],
        ['azerbaijan', 'azerbaijan', 'Azerbaijan Grand Prix', 'Baku City Circuit', 'Baku', 'Azerbaijan', 'Asia/Baku', 'az'],
        ['turkey', 'turkey', 'Turkish Grand Prix', 'Istanbul Park', 'Istanbul', 'Türkiye', 'Europe/Istanbul', 'tr'],
        ['singapore', 'singapore', 'Singapore Grand Prix', 'Marina Bay Street Circuit', 'Marina Bay', 'Singapore', 'Asia/Singapore', 'sg'],
        ['usa', 'united-states', 'United States Grand Prix', 'Circuit of the Americas', 'Austin', 'USA', 'America/Chicago', 'us'],
        ['mexico', 'mexico', 'Mexico City Grand Prix', 'Autódromo Hermanos Rodríguez', 'Mexico City', 'Mexico', 'America/Mexico_City', 'mx'],
        ['brazil', 'brazil', 'São Paulo Grand Prix', 'Autódromo José Carlos Pace', 'São Paulo', 'Brazil', 'America/Sao_Paulo', 'br'],
        ['lasvegas', 'las-vegas', 'Las Vegas Grand Prix', 'Las Vegas Strip Street Circuit', 'Las Vegas', 'USA', 'America/Los_Angeles', 'us'],
        ['qatar', 'qatar', 'Qatar Grand Prix', 'Lusail International Circuit', 'Lusail', 'Qatar', 'Asia/Qatar', 'qa'],
        ['abudhabi', 'united-arab-emirates', 'Abu Dhabi Grand Prix', 'Yas Marina Circuit', 'Abu Dhabi', 'UAE', 'Asia/Dubai', 'ae'],
    ],
}

# Pre-season testing: [display name, circuit, locality, country, tz]. The days and their times are
# read from the season's pre-season testing page on formula1.com. A season that is not listed here
# gets `rawTesting<season> = null`: the site has no testing days for it.
TESTING_BEGIN = '/* pre-season testing: written by scripts/fetch-calendar.py */'
TESTING_END = '/* end pre-season testing */'
TESTING_META = {
    2027: ['Pre-season testing', 'Bahrain International Circuit', 'Sakhir', 'Bahrain', 'Asia/Bahrain'],
}

# Official session name -> [site slug, site label]
SESSIONS = {
    'Practice 1': ['fp1', 'Practice 1'],
    'Practice 2': ['fp2', 'Practice 2'],
    'Practice 3': ['fp3', 'Practice 3'],
    'Sprint Qualifying': ['sprint-qualifying', 'Sprint Qualifying'],
    'Sprint': ['sprint', 'Sprint'],
    'Qualifying': ['qualifying', 'Qualifying'],
    'Race': ['race', 'Race'],
}


def fetch(url: str) -> str:
    result = subprocess.run(['curl', '-s', '--max-time', '30', '-A', UA, url], capture_output=True, text=True, check=True)
    return result.stdout


def sessions_for(season: int, page_slug: str) -> list:
    text = fetch(f'https://www.formula1.com/en/racing/{season}/{page_slug}')
    # Each session is a schema.org sub-event: "<session> - <grand prix>", then its UTC start.
    pattern = re.compile(r'"name":"([^"]+?) - [^"]*","description":"[^"]*","image":\{.*?\},"startDate":"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})\.000Z"')
    found = [(html.unescape(m.group(1)), f'{m.group(2)}T{m.group(3)}Z') for m in pattern.finditer(text)]
    if not found:
        raise SystemExit(f'{page_slug}: no sessions found; the page layout may have changed')
    seen, out = set(), []
    for name, start in found:
        if name not in SESSIONS:
            raise SystemExit(f'{page_slug}: unknown session name "{name}" — add it to SESSIONS in {Path(__file__).name}')
        if name in seen:
            raise SystemExit(f'{page_slug}: session "{name}" appears twice')
        seen.add(name)
        slug, label = SESSIONS[name]
        out.append({'slug': slug, 'name': label, 'start': start})
    if not any(s['slug'] == 'race' for s in out):
        raise SystemExit(f'{page_slug}: no race session')
    return out


def js(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def testing_days(season: int) -> list:
    """The testing days of a season as [(name, start, end)], all UTC."""
    text = fetch(f'https://www.formula1.com/en/racing/{season}/pre-season-testing')
    # Each day is a schema.org sub-event: "<day> - Pre-Season Testing", then its UTC start and end.
    pattern = re.compile(r'"name":"([^"]+?) - Pre-Season Testing","description":"[^"]*","image":\{.*?\},'
                         r'"startDate":"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})\.000Z",'
                         r'"endDate":"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})\.000Z"')
    found = [(html.unescape(m.group(1)), f'{m.group(2)}T{m.group(3)}Z', f'{m.group(4)}T{m.group(5)}Z') for m in pattern.finditer(text)]
    if not found:
        raise SystemExit(f'{season}: no testing days found; the page layout may have changed')
    seen, out = set(), []
    for name, start, end in found:
        if name in seen:
            raise SystemExit(f'{season}: testing day "{name}" appears twice')
        seen.add(name)
        out.append((name, start, end))
    return out


def testing_block(season: int) -> list:
    """The lines of the season's pre-season testing export, as one event shaped like a round."""
    if season not in TESTING_META:
        return [TESTING_BEGIN, f'export const rawTesting{season} = null;', TESTING_END]
    name, circuit, locality, country, tz = TESTING_META[season]
    days = testing_days(season)
    lines = [TESTING_BEGIN,
             f'export const rawTesting{season} = {{round:0,slug:"pre-season-testing",name:{js(name)},circuit:{js(circuit)},'
             f'locality:{js(locality)},country:{js(country)},sprint:false,tz:{js(tz)},sessions:[']
    for index, (day, start, end) in enumerate(days, start=1):
        # A test day is on air from its start to its end, not for the length of a practice session.
        window = int((datetime.fromisoformat(end.replace('Z', '+00:00')) - datetime.fromisoformat(start.replace('Z', '+00:00'))).total_seconds() * 1000)
        if window <= 0:
            raise SystemExit(f'{season}: testing day "{day}" ends before it starts')
        lines.append('  {slug:"day-%d",name:%s,start:%s,windowMs:%d},' % (index, js(day), js(start), window))
        print(f'{index:2d} {day:8s} {start} .. {end}')
    lines += [']};', TESTING_END]
    return lines


def refresh_testing(season: int) -> None:
    """Rewrite only the pre-season testing block of an existing calendar file."""
    path = ROOT / 'src' / 'data' / f'schedule-{season}.ts'
    if not path.exists():
        raise SystemExit(f'{path.relative_to(ROOT)} does not exist; run the script without --testing')
    text = path.read_text(encoding='utf-8')
    pattern = re.compile(re.escape(TESTING_BEGIN) + r'.*?' + re.escape(TESTING_END), re.S)
    if not pattern.search(text):
        raise SystemExit(f'{path.relative_to(ROOT)} has no pre-season testing block')
    path.write_text(pattern.sub(lambda _match: '\n'.join(testing_block(season)), text), encoding='utf-8')
    print(f'refreshed the pre-season testing of {path.relative_to(ROOT)}')


def main() -> None:
    season = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 2027
    if '--testing' in sys.argv:
        refresh_testing(season)
        return
    if season not in META:
        raise SystemExit(f'no metadata for {season}; add it to META')
    lines = [f'/* {season} calendar. Generated by scripts/fetch-calendar.py from formula1.com; edit META there, not this file.',
             '   Session times are the official ones at the time of generation and can still change. */',
             f'export const rawSchedule{season} = [']
    for round_no, (slug, page_slug, name, circuit, locality, country, tz, _flag) in enumerate(META[season], start=1):
        sessions = sessions_for(season, page_slug)
        sprint = any(s['slug'] in ('sprint', 'sprint-qualifying') for s in sessions)
        body = ','.join('{slug:%s,name:%s,start:%s}' % (js(s['slug']), js(s['name']), js(s['start'])) for s in sessions)
        lines.append(' {round:%d,slug:%s,name:%s,circuit:%s,locality:%s,country:%s,sprint:%s,tz:%s,sessions:[%s]},'
                     % (round_no, js(slug), js(name), js(circuit), js(locality), js(country), 'true' if sprint else 'false', js(tz), body))
        print(f'{round_no:2d} {slug:11s} {name:28s} {"sprint" if sprint else "      "} {len(sessions)} sessions  {sessions[0]["start"]} .. {sessions[-1]["start"]}')
    lines.append('];')
    lines.append('')
    lines += testing_block(season)
    lines.append('')
    out = ROOT / 'src' / 'data' / f'schedule-{season}.ts'
    out.write_text('\n'.join(lines), encoding='utf-8')
    print(f'wrote {out.relative_to(ROOT)} ({len(META[season])} rounds)')
    write_flag_table()


def write_flag_table() -> None:
    """Rewrite src/data/season-flags.ts for every calendar in src/data."""
    rows = []
    for path in sorted((ROOT / 'src' / 'data').glob('schedule-20*.ts')):
        year = int(path.stem.split('-')[1])
        if year in META:
            codes = [row[7] for row in META[year]]
        elif year in FLAGS:
            codes = FLAGS[year]
        else:
            raise SystemExit(f'no flag codes for {year}; add the season to META or FLAGS')
        rows.append(f"  {year}: [{','.join(repr(code) for code in codes)}],\n")
    table = ('/* Host flag of every round, per season, in round order. Generated by scripts/fetch-calendar.py\n'
             '   from META and FLAGS there; tests/season-2027.test.ts checks it against the official calendars.\n'
             '   It is kept apart from the calendars so small pages do not have to load them. */\n'
             'export const SEASON_FLAGS: Record<number, readonly string[]> = {\n' + ''.join(rows) + '};\n')
    (ROOT / 'src' / 'data' / 'season-flags.ts').write_text(table, encoding='utf-8')
    print('wrote src/data/season-flags.ts')


if __name__ == '__main__':
    main()
