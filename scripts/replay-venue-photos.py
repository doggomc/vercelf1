#!/usr/bin/env python3
"""Replay venue photos: the picture of every place a replay weekend is held at that the site has no
circuit photograph of yet.

scripts/data/replay-venues.json says where each replay weekend was held — by the title of its page,
or by the locality the calendar gives a Grand Prix weekend — and names every venue.
scripts/data/replay-venue-photos.json names the Wikimedia Commons file chosen for each venue that
needs one: "<venue>": "File:….jpg", or "<venue>": { "file": "File:….jpg", "x": 0.5, "y": 0.3 } when
the picture has to be cut off-centre (x and y say how much of the surplus width and height to cut
away, from the left and from the top; 0.5 is the middle). This script cuts every picture to the 16:9
frame the replay cards show, at the three widths the page asks for, and writes the maps and the
credits the site reads:

  assets/replay-venues/<venue>-{640,960,1440}.webp
  src/data/replay-venue-art.ts       the venue of each title and locality, and where its photo is
  src/data/replay-venue-credits.ts   author and licence of every picture

The downloads and what Commons says about each file are cached in --raw, so a second run asks
Wikimedia for nothing.

Usage: python3 scripts/replay-venue-photos.py [--raw DIR] [--check]
--check writes nothing and asks Wikimedia for nothing: it fails when a venue has no picture, a file
is missing, or a map is stale.
"""
import argparse
import html
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
VENUES = ROOT / 'scripts' / 'data' / 'replay-venues.json'
PHOTOS = ROOT / 'scripts' / 'data' / 'replay-venue-photos.json'
OUT_DIR = ROOT / 'assets' / 'replay-venues'
ART_TS = ROOT / 'src' / 'data' / 'replay-venue-art.ts'
CREDITS_TS = ROOT / 'src' / 'data' / 'replay-venue-credits.ts'
WIDTHS = (640, 960, 1440)
ASPECT = 16 / 9
UA = 'FreeF1 replay venue photos (scripts/replay-venue-photos.py)'
# Where a file can live: the API that describes it and the page that shows it.
WIKIS = (
    ('https://commons.wikimedia.org/w/api.php', 'https://commons.wikimedia.org/wiki/'),
    ('https://en.wikipedia.org/w/api.php', 'https://en.wikipedia.org/wiki/'),
)
META = 'LicenseShortName|LicenseUrl|Artist|Credit|ObjectName'


def fetch(args):
    """What a Wikimedia address answers, waiting out a refusal to serve more."""
    status = b''
    for attempt in range(5):
        result = subprocess.run(['curl', '-sSL', '--max-time', '60', '-A', UA, '-w', '\n%{http_code}', *args], capture_output=True)
        body, _, status = result.stdout.rpartition(b'\n')
        status = status.strip()
        if result.returncode == 0 and status == b'200':
            return body
        # "Too many requests" needs a real pause; anything else is usually a passing fault.
        time.sleep((30 if status == b'429' else 6) * (attempt + 1))
    raise RuntimeError(f'Wikimedia answered {status.decode() or "nothing"} for {args[-1]}')


def file_info(title, raw, key):
    """What Commons says about a file: the address of a 1600 px copy, its author and its licence."""
    cache = raw / f'{key}.json'
    if cache.exists():
        cached = json.loads(cache.read_text(encoding='utf8'))
        if cached.get('title') == title:
            return cached
    for api, page_url in WIKIS:
        query = f'{api}?action=query&format=json&prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata&iiurlwidth=1600&iiextmetadatafilter={META}&titles={quote(title)}'
        time.sleep(1.5)
        pages = json.loads(fetch([query]))['query']['pages']
        info = next(iter(pages.values())).get('imageinfo')
        if info:
            break
    else:
        raise RuntimeError(f'Wikimedia has no file called {title}')
    info = info[0]
    meta = info.get('extmetadata', {})
    artist_html = meta.get('Artist', {}).get('value', '')
    author = html.unescape(re.sub(r'<[^>]+>', '', artist_html)).replace('\xa0', ' ')
    author = re.sub(r'\s+', ' ', author).strip()
    link = re.search(r'href="([^"]+)"', artist_html)
    author_url = ''
    if link:
        author_url = link.group(1)
        if author_url.startswith('//'):
            author_url = 'https:' + author_url
        elif author_url.startswith('/'):
            author_url = 'https://commons.wikimedia.org' + author_url
    result = {
        'title': title,
        'url': info.get('thumburl') or info['url'],
        'mime': info.get('mime', ''),
        'width': info.get('thumbwidth') or info.get('width', 0),
        'author': author or 'Wikimedia Commons',
        'authorUrl': author_url,
        'licence': html.unescape(re.sub(r'<[^>]+>', '', meta.get('LicenseShortName', {}).get('value', ''))).strip(),
        'licenceUrl': meta.get('LicenseUrl', {}).get('value', ''),
        'source': page_url + title.replace(' ', '_'),
    }
    raw.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(result, ensure_ascii=False, indent=1) + '\n', encoding='utf8')
    return result


def frame(path, x=0.5, y=0.5):
    """The picture as the card shows it: a 16:9 cut, never wider than the picture."""
    image = Image.open(path).convert('RGB')
    width, height = image.size
    if width / height > ASPECT:
        cut = round(height * ASPECT)
        left = round((width - cut) * min(1, max(0, x)))
        image = image.crop((left, 0, left + cut, height))
    else:
        cut = round(width / ASPECT)
        top = round((height - cut) * min(1, max(0, y)))
        image = image.crop((0, top, width, top + cut))
    return image


def ts_string(value):
    return "'" + str(value).replace('\\', '\\\\').replace("'", "\\'") + "'"


def ts_record(name, entries):
    return '\n'.join([f'export const {name}: Record<string, string> = {{'] + [f"  {ts_string(key)}: {ts_string(value)}," for key, value in entries] + ['};'])


def build(check, raw):
    venues = json.loads(VENUES.read_text(encoding='utf8'))
    picks = json.loads(PHOTOS.read_text(encoding='utf8')) if PHOTOS.exists() else {}
    art = {}
    credits = []
    problems = []
    for key, venue in venues['venues'].items():
        if venue.get('art'):
            art[key] = venue['art']
            continue
        pick = picks.get(key)
        title = pick if isinstance(pick, str) else (pick or {}).get('file')
        if not title:
            problems.append(f'{key}: no picture chosen in {PHOTOS.name}')
            continue
        source = raw / f'{key}.png' if title.lower().endswith('.png') else raw / f'{key}.jpg'
        cache = raw / f'{key}.json'
        info = json.loads(cache.read_text(encoding='utf8')) if cache.exists() else None
        # The download belongs to the file it was fetched for: a different choice is fetched again.
        if not info or info.get('title') != title or not source.exists():
            if check:
                problems.append(f'{key}: {source.name} is not the download of {title}')
                continue
            info = file_info(title, raw, key)
            source.parent.mkdir(parents=True, exist_ok=True)
            source.write_bytes(fetch([info['url']]))
            time.sleep(1.5)
        picture = frame(source, **(pick if isinstance(pick, dict) else {}))
        for width in WIDTHS:
            target = OUT_DIR / f'{key}-{width}.webp'
            if check:
                if not target.exists():
                    problems.append(f'{target.name} is missing')
                elif Image.open(target).size != (width, round(width / ASPECT)):
                    problems.append(f'{target.name} is not {width}x{round(width / ASPECT)}')
                continue
            OUT_DIR.mkdir(parents=True, exist_ok=True)
            picture.resize((width, round(width / ASPECT)), Image.LANCZOS).save(target, 'WEBP', quality=80, method=6)
        art[key] = f'/assets/replay-venues/{key}'
        credit = {'label': venue['name'], 'author': info['author'], 'licence': info['licence'], 'source': info['source']}
        if info['authorUrl']:
            credit['authorUrl'] = info['authorUrl']
        if info['licenceUrl']:
            credit['licenceUrl'] = info['licenceUrl']
        credits.append(credit)
    for name, table in (('title', venues['titles']), ('locality', venues['localities'])):
        for label, key in table.items():
            if key not in art:
                problems.append(f'{name} "{label}" names {key}, which has no picture')
    art_ts = ('/* Generated by scripts/replay-venue-photos.py from scripts/data/replay-venues.json and\n'
              '   scripts/data/replay-venue-photos.json. Do not edit. */\n\n'
              + ts_record('REPLAY_VENUE_BY_TITLE', sorted(venues['titles'].items())) + '\n\n'
              + ts_record('REPLAY_VENUE_BY_LOCALITY', sorted(venues['localities'].items())) + '\n\n'
              + '/** The 16:9 files of each venue\'s photograph, without the width and the extension. */\n'
              + ts_record('REPLAY_VENUE_ART', sorted(art.items())) + '\n')
    credit_lines = ['/* Generated by scripts/replay-venue-photos.py from scripts/data/replay-venue-photos.json. Do not edit. */',
                    '',
                    'export type ReplayVenueCredit = { label: string; author: string; authorUrl?: string; licence: string; licenceUrl?: string; source: string };',
                    '',
                    'export const REPLAY_VENUE_CREDITS: ReplayVenueCredit[] = [']
    for credit in sorted(credits, key=lambda c: c['label']):
        fields = ', '.join(f"{name}: {ts_string(value)}" for name, value in credit.items())
        credit_lines.append(f'  {{ {fields} }},')
    credit_lines.append('];')
    credits_ts = '\n'.join(credit_lines) + '\n'
    if check:
        for path, text in ((ART_TS, art_ts), (CREDITS_TS, credits_ts)):
            if not path.exists() or path.read_text(encoding='utf8') != text:
                problems.append(f'{path.name} is stale')
    else:
        ART_TS.write_text(art_ts, encoding='utf8')
        CREDITS_TS.write_text(credits_ts, encoding='utf8')
    if problems:
        for problem in problems:
            print('  ' + problem, file=sys.stderr)
        return 1
    print(f'{len(art)} venues pictured, {len(credits)} from Wikimedia' + (' (checked)' if check else ' (written)'))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--raw', default='/tmp/replay-venue-raw', help='where the downloads are cached')
    parser.add_argument('--check', action='store_true', help='write nothing and ask Wikimedia for nothing; fail when a venue has no picture, a file is missing or a map is stale')
    args = parser.parse_args()
    sys.exit(build(args.check, Path(args.raw)))


if __name__ == '__main__':
    main()
