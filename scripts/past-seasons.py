#!/usr/bin/env python3
"""Build the data the site keeps for the seasons before its own calendars.

/schedule offers every season from 2006; a season the site has no calendar file for is read
from Jolpica when a visitor picks it. Three small files are generated here so that a past
season needs nothing but that one request:

  src/data/past-seasons.ts   every round (number, slug, name, circuit) — the build writes one
                             Grand Prix page per round from it, so each has a real address
  src/data/past-winners.ts   the winner of every race, for the chip on a past season's card
  src/data/circuit-art.ts    circuit thumbnail by Jolpica circuitId, for the same cards

The source is F1DB (https://github.com/f1db/f1db, the "JSON single file" release asset):

    curl -L -o /tmp/f1db.tgz https://github.com/f1db/f1db/releases/latest/download/f1db-json-single.tgz
    tar -xzf /tmp/f1db.tgz -C /tmp/f1db
    python3 scripts/past-seasons.py --f1db /tmp/f1db/package/data/f1db.json

Jolpica's own answers can be passed to check the result against: --jolpica DIR reads DIR/<year>.json
(a season calendar, <year>.json?limit=100) and DIR/winners-<year>.json (<year>/results/1.json?limit=30)
and fails when a race name, circuit or winner differs. --check writes nothing.

The twelve circuits neither 2026 nor 2027 visits keep a thumbnail named after the circuit in
assets/circuits. --photos DIR rebuilds them from the source photographs in DIR (see PHOTOS).
"""
import argparse
import glob
import json
import os
import re
import sys
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# F1DB keys its circuits by its own id; Jolpica (Ergast) uses the ids below.
F1DB_TO_JOLPICA = {
    'melbourne': 'albert_park', 'sepang': 'sepang', 'bahrain': 'bahrain', 'imola': 'imola',
    'nurburgring': 'nurburgring', 'catalunya': 'catalunya', 'monaco': 'monaco',
    'silverstone': 'silverstone', 'montreal': 'villeneuve', 'indianapolis': 'indianapolis',
    'magny-cours': 'magny_cours', 'hockenheimring': 'hockenheimring', 'hungaroring': 'hungaroring',
    'istanbul': 'istanbul', 'monza': 'monza', 'shanghai': 'shanghai', 'suzuka': 'suzuka',
    'interlagos': 'interlagos', 'fuji': 'fuji', 'spa-francorchamps': 'spa', 'valencia': 'valencia',
    'marina-bay': 'marina_bay', 'yeongam': 'yeongam', 'buddh': 'buddh', 'austin': 'americas',
    'spielberg': 'red_bull_ring', 'sirius': 'sochi', 'mexico-city': 'rodriguez', 'baku': 'baku',
    'paul-ricard': 'ricard', 'mugello': 'mugello', 'portimao': 'portimao', 'zandvoort': 'zandvoort',
    'lusail': 'losail', 'jeddah': 'jeddah', 'miami': 'miami', 'las-vegas': 'vegas',
    'yas-marina': 'yas_marina',
}

# F1DB spells one constructor differently from the API the site reads.
F1DB_TO_JOLPICA_TEAM = {'lotus-f1': 'Lotus F1'}

# Jolpica's circuit list (https://api.jolpi.ca/ergast/f1/circuits.json?limit=100): id -> name.
JOLPICA_CIRCUITS = {
    'adelaide': 'Adelaide Street Circuit',
    'ain-diab': 'Ain Diab',
    'aintree': 'Aintree',
    'albert_park': 'Albert Park Grand Prix Circuit',
    'americas': 'Circuit of the Americas',
    'anderstorp': 'Scandinavian Raceway',
    'avus': 'AVUS',
    'bahrain': 'Bahrain International Circuit',
    'baku': 'Baku City Circuit',
    'boavista': 'Circuito da Boavista',
    'brands_hatch': 'Brands Hatch',
    'bremgarten': 'Circuit Bremgarten',
    'buddh': 'Buddh International Circuit',
    'catalunya': 'Circuit de Barcelona-Catalunya',
    'charade': 'Charade Circuit',
    'dallas': 'Fair Park',
    'detroit': 'Detroit Street Circuit',
    'dijon': 'Dijon-Prenois',
    'donington': 'Donington Park',
    'essarts': 'Rouen-Les-Essarts',
    'estoril': 'Autódromo do Estoril',
    'fuji': 'Fuji Speedway',
    'galvez': 'Autódromo Juan y Oscar Gálvez',
    'george': 'Prince George Circuit',
    'hockenheimring': 'Hockenheimring',
    'hungaroring': 'Hungaroring',
    'imola': 'Autodromo Enzo e Dino Ferrari',
    'indianapolis': 'Indianapolis Motor Speedway',
    'interlagos': 'Autódromo José Carlos Pace',
    'istanbul': 'Istanbul Park',
    'jacarepagua': 'Autódromo Internacional Nelson Piquet',
    'jarama': 'Jarama',
    'jeddah': 'Jeddah Corniche Circuit',
    'jerez': 'Circuito de Jerez',
    'kyalami': 'Kyalami',
    'las_vegas': 'Las Vegas Street Circuit',
    'lemans': 'Le Mans',
    'long_beach': 'Long Beach',
    'losail': 'Lusail International Circuit',
    'madring': 'Madring',
    'magny_cours': 'Circuit de Nevers Magny-Cours',
    'marina_bay': 'Marina Bay Street Circuit',
    'miami': 'Miami International Autodrome',
    'monaco': 'Circuit de Monaco',
    'monsanto': 'Monsanto Park Circuit',
    'montjuic': 'Montjuïc',
    'monza': 'Autodromo Nazionale di Monza',
    'mosport': 'Mosport International Raceway',
    'mugello': 'Autodromo Internazionale del Mugello',
    'nivelles': 'Nivelles-Baulers',
    'nurburgring': 'Nürburgring',
    'okayama': 'Okayama International Circuit',
    'pedralbes': 'Circuit de Pedralbes',
    'pescara': 'Pescara Circuit',
    'phoenix': 'Phoenix street circuit',
    'portimao': 'Autódromo Internacional do Algarve',
    'red_bull_ring': 'Red Bull Ring',
    'reims': 'Reims-Gueux',
    'ricard': 'Circuit Paul Ricard',
    'riverside': 'Riverside International Raceway',
    'rodriguez': 'Autódromo Hermanos Rodríguez',
    'sebring': 'Sebring International Raceway',
    'sepang': 'Sepang International Circuit',
    'shanghai': 'Shanghai International Circuit',
    'silverstone': 'Silverstone Circuit',
    'sochi': 'Sochi Autodrom',
    'spa': 'Circuit de Spa-Francorchamps',
    'suzuka': 'Suzuka Circuit',
    'tremblant': 'Circuit Mont-Tremblant',
    'valencia': 'Valencia Street Circuit',
    'vegas': 'Las Vegas Strip Street Circuit',
    'villeneuve': 'Circuit Gilles Villeneuve',
    'watkins_glen': 'Watkins Glen',
    'yas_marina': 'Yas Marina Circuit',
    'yeongam': 'Korean International Circuit',
    'zandvoort': 'Circuit Park Zandvoort',
    'zeltweg': 'Zeltweg',
    'zolder': 'Zolder',
}

# Names the site's own calendars use where Jolpica's list spells the circuit differently.
CALENDAR_ALIASES = {'Losail International Circuit': 'losail'}

# The source photograph of each circuit that has its own thumbnail in assets/circuits.
PHOTOS = {
    'imola': 'autodromo-enzo-e-dino-ferrari-imola-aeri-2.jpg',
    'indianapolis': 'indianapolis-motor-speedway-aerial-photo-3.jpg',
    'magny_cours': 'circuit-de-nevers-magny-cours-aerial-vie-4.jpg',
    'hockenheimring': 'hockenheimring-formula-1-circuit-photo-w-2.jpg',
    'valencia': 'valencia-street-circuit-harbour-formula--5.jpg',
    'fuji': 'fuji-speedway-formula-1-circuit-aerial-p-1.jpg',
    'yeongam': 'korea-international-circuit-yeongam-aeri-5.jpg',
    'buddh': 'buddh-international-circuit-india-aerial-5.jpg',
    'nurburgring': 'n-rburgring-gp-strecke-aerial-photo-form-4.jpg',
    'sochi': 'sochi-autodrom-formula-1-circuit-aerial--1.jpg',
    'mugello': 'mugello-circuit-formula-1-aerial-view-tr-4.jpg',
    'ricard': 'circuit-paul-ricard-formula-1-aerial-pho-5.jpg',
}
THUMB = (288, 162)  # the size of every thumbnail in assets/circuits


def slugify(value):
    """The site's one slug rule (src/data/slugs.ts)."""
    value = unicodedata.normalize('NFD', value.lower())
    value = re.sub(r'[\u0300-\u036f]', '', value)
    value = re.sub(r'[^a-z0-9]+', '-', value)
    return value.strip('-')


def read(path):
    with open(path, encoding='utf-8') as handle:
        return handle.read()


def number_after(path, pattern):
    match = re.search(pattern, read(os.path.join(ROOT, path)))
    if not match:
        sys.exit(f'{path}: no match for {pattern}')
    return int(match.group(1))


def quote(value):
    return "'" + value.replace('\\', '\\\\').replace("'", "\\'") + "'"


def family_name(driver):
    """Jolpica's familyName: F1DB capitalises the particle of "de la Rosa", "di Resta", "de Vries"."""
    last = driver['lastName']
    return last[0].lower() + last[1:] if re.match(r'D(e|i) ', last) else last


def collect(f1db):
    """{season: [{round, slug, name, circuitId, winner}]} for the seasons the switcher offers."""
    first = number_after('src/pages/schedule-seasons.ts', r'FIRST_SEASON\s*=\s*(\d{4})')
    current = number_after('src/config.ts', r'SITE_SEASON:\s*number\s*=\s*(\d{4})')
    seasons = {year: [] for year in range(first, current)}
    grands_prix = {gp['id']: gp for gp in f1db['grandsPrix']}
    drivers = {driver['id']: driver for driver in f1db['drivers']}
    teams = {team['id']: team for team in f1db['constructors']}
    for race in f1db['races']:
        if race['year'] not in seasons:
            continue
        name = grands_prix[race['grandPrixId']]['fullName']
        if race['grandPrixId'] in ('mexico-city', 'mexico') and race['year'] >= 2021:
            name = 'Mexico City Grand Prix'  # Jolpica renamed the race in 2021
        winners = [row for row in race.get('raceResults') or [] if row.get('positionNumber') == 1]
        if len(winners) != 1:
            sys.exit(f"{race['year']} round {race['round']}: {len(winners)} winners in F1DB")
        winner = winners[0]
        driver = drivers[winner['driverId']]
        team = F1DB_TO_JOLPICA_TEAM.get(winner['constructorId'], teams[winner['constructorId']]['name'])
        seasons[race['year']].append({
            'round': race['round'], 'slug': slugify(name), 'name': name,
            'circuitId': F1DB_TO_JOLPICA[race['circuitId']],
            'winner': [family_name(driver), f"{driver['firstName']} {family_name(driver)}", team],
        })
    for year, rounds in seasons.items():
        rounds.sort(key=lambda row: row['round'])
        if [row['round'] for row in rounds] != list(range(1, len(rounds) + 1)):
            sys.exit(f'{year}: rounds are not 1..{len(rounds)}')
        if len({row['slug'] for row in rounds}) != len(rounds):
            sys.exit(f'{year}: two rounds share a slug')
        if not rounds:
            sys.exit(f'{year}: F1DB has no rounds for a season the switcher offers')
    return seasons


def verify(seasons, directory):
    """Fail when Jolpica's own answer differs from what would be written."""
    checked = 0
    for path in sorted(glob.glob(os.path.join(directory, '*.json'))):
        match = re.fullmatch(r'(.*?)(\d{4})', os.path.basename(path)[:-5])
        if not match or int(match.group(2)) not in seasons:
            continue
        winners, year = 'winners' in match.group(1), int(match.group(2))
        data = json.load(open(path, encoding='utf-8'))['MRData']
        if winners:
            table = data['RaceTable']['Races']
            for race in table:
                row = seasons[year][int(race['round']) - 1]
                top = race['Results'][0]
                theirs = [top['Driver']['familyName'], f"{top['Driver']['givenName']} {top['Driver']['familyName']}", top['Constructor']['name']]
                if theirs != row['winner']:
                    sys.exit(f'{year} round {row["round"]}: Jolpica has {theirs}, F1DB {row["winner"]}')
                checked += 1
            continue
        for race in data['RaceTable']['Races']:
            row = seasons[year][int(race['round']) - 1]
            if race['raceName'] != row['name'] or race['Circuit']['circuitId'] != row['circuitId']:
                sys.exit(f'{year} round {row["round"]}: Jolpica has {race["raceName"]} at {race["Circuit"]["circuitId"]}, F1DB {row["name"]} at {row["circuitId"]}')
            checked += 1
    print(f'checked {checked} rounds against Jolpica in {directory}')


def thumbnails(photos):
    """(Re)build the twelve circuit thumbnails from their source photographs."""
    from PIL import Image
    for circuit_id, filename in PHOTOS.items():
        image = Image.open(os.path.join(photos, filename)).convert('RGB')
        width, height = image.size
        target_w, target_h = (width, round(width * THUMB[1] / THUMB[0])) if width * THUMB[1] <= height * THUMB[0] else (round(height * THUMB[0] / THUMB[1]), height)
        left, top = (width - target_w) // 2, (height - target_h) // 2
        path = os.path.join(ROOT, 'assets', 'circuits', f'{circuit_id}.webp')
        image.crop((left, top, left + target_w, top + target_h)).resize(THUMB, Image.LANCZOS).save(path, 'WEBP', quality=82, method=6)
        print(f'thumbnail {circuit_id}: {os.path.getsize(path)} B from {filename}')


def circuit_art():
    """Jolpica circuitId -> thumbnail, from the site's own calendars and the named files."""
    by_name = {name: circuit_id for circuit_id, name in JOLPICA_CIRCUITS.items()}
    by_name.update(CALENDAR_ALIASES)
    art = {}
    for year, folder in ((2026, ''), (2027, '2027/')):
        path = os.path.join(ROOT, 'src', 'data', f'schedule-{year}.ts')
        if not os.path.exists(path):
            continue
        for match in re.finditer(r'\{round:([1-9]\d*),slug:"[^"]*",name:"[^"]*",circuit:"([^"]*)"', read(path)):
            circuit_id = by_name.get(match.group(2))
            if circuit_id is None:
                sys.exit(f'{year} round {match.group(1)}: no Jolpica circuit named {match.group(2)!r}')
            art[circuit_id] = f'/assets/circuits/{folder}{match.group(1)}.webp'
    for path in glob.glob(os.path.join(ROOT, 'assets', 'circuits', '*.webp')):
        stem = os.path.basename(path)[:-5]
        if not stem.isdigit():
            art[stem] = f'/assets/circuits/{stem}.webp'
    return dict(sorted(art.items()))


def render(seasons, art):
    site_seasons = {int(year) for year in re.findall(r"import\('./schedule-(\d{4})'\)", read(os.path.join(ROOT, 'src', 'data', 'schedules.ts')))}
    first, last = min(seasons), max(seasons)

    lines = [f'''/* Every round of every season the /schedule switcher offers before the one on show ({first}-{last}),
   with the address of its Grand Prix page: /grand-prix/<season>/<slug>/.

   This is a build input, not page data. scripts/grand-prix-pages.ts writes one page per round
   from it, so a past weekend has a real address to open; the page itself reads the season from
   Jolpica, exactly as the switcher does, and fills in the sessions and results. The names are
   Jolpica's own race names, so a card's link and the page's address agree.

   A season the site has a calendar file for (src/data/schedule-<year>.ts, listed in
   src/data/schedules.ts) is never listed here: its pages come from that calendar. After the
   switch to 2027, 2026 is in src/data/schedules.ts and needs no entry.

   Generated by scripts/past-seasons.py from F1DB; do not edit by hand. */

export type PastRound = {{ round: number; slug: string; name: string; circuitId: string }};

export const PAST_SEASONS: Record<number, PastRound[]> = {{
''']
    for year, rounds in seasons.items():
        if year in site_seasons:
            continue
        lines.append(f'  {year}: [\n')
        for row in rounds:
            lines.append(f"    {{ round: {row['round']}, slug: {quote(row['slug'])}, name: {quote(row['name'])}, circuitId: {quote(row['circuitId'])} }},\n")
        lines.append('  ],\n')
    lines.append('};\n')

    winners = [f'''/* The winner of every race of {first}-{last}, by round: [family name, full name, team].

   A past season's card on /schedule shows the winner on its chip the way the season on show
   does, without a second request for results. The team is Jolpica's constructor name, the one
   src/data/past-teams.ts colours. A season that is not listed here (the one the site has just
   left, until this file is regenerated) asks Jolpica instead.

   Generated by scripts/past-seasons.py from F1DB; do not edit by hand. */

export type PastWinner = [familyName: string, fullName: string, team: string];

export const PAST_WINNERS: Record<number, PastWinner[]> = {{
''']
    for year, rounds in seasons.items():
        winners.append(f'  {year}: [\n')
        for row in rounds:
            winners.append('    [' + ', '.join(quote(part) for part in row['winner']) + '],\n')
        winners.append('  ],\n')
    winners.append('};\n')

    needed = {row['circuitId'] for rounds in seasons.values() for row in rounds}
    missing = sorted(needed - set(art))
    if missing:
        sys.exit(f'no thumbnail for: {", ".join(missing)}')
    picture = ['''/* Circuit thumbnails by Jolpica circuitId, for the seasons the site has no calendar file for.
   The season on show keeps its own art by round (circuitImageHref in schedule-format.ts); a past
   season's card looks its circuit up here, so one picture serves every year it was raced at.

   The pictures are the ones the site's own calendars already carry: 2026 art at the top of
   assets/circuits and 2027 art in assets/circuits/2027, plus a file named after the circuit for
   the circuits neither season visits. Keep a new season's circuits listed here when its
   calendar is added.

   Generated by scripts/past-seasons.py; do not edit by hand. */

export const CIRCUIT_ART: Record<string, string> = {
''']
    for circuit_id, href in art.items():
        picture.append(f'  {circuit_id}: {quote(href)},\n')
    picture.append('};\n')
    return {'src/data/past-seasons.ts': ''.join(lines), 'src/data/past-winners.ts': ''.join(winners), 'src/data/circuit-art.ts': ''.join(picture)}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--f1db', required=True, help="F1DB's f1db.json (the JSON single file release asset)")
    parser.add_argument('--jolpica', help='directory of saved Jolpica calendars (<year>.json) and winners (winners-<year>.json) to check against')
    parser.add_argument('--photos', help='directory of the source photographs in PHOTOS, to rebuild the twelve thumbnails')
    parser.add_argument('--check', action='store_true', help='write nothing; report what differs')
    args = parser.parse_args()

    seasons = collect(json.load(open(args.f1db, encoding='utf-8')))
    if args.jolpica:
        verify(seasons, args.jolpica)
    if args.photos:
        thumbnails(args.photos)
    files = render(seasons, circuit_art())
    rounds = sum(len(rows) for rows in seasons.values())
    print(f'{len(seasons)} seasons, {rounds} rounds')
    for path, text in files.items():
        target = os.path.join(ROOT, path)
        if args.check:
            print(f'{"same" if os.path.exists(target) and read(target) == text else "DIFFERS"}: {path}')
            continue
        with open(target, 'w', encoding='utf-8') as handle:
            handle.write(text)
        print(f'wrote {path} ({len(text.encode("utf-8"))} B)')


if __name__ == '__main__':
    main()
