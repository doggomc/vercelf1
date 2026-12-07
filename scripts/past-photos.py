#!/usr/bin/env python3
"""Past-season photos: cut and convert the Wikimedia Commons downloads to WebP, and write the
maps and the credits the site reads.

The source list is scripts/data/past-photos.json: one record per driver (a Jolpica driverId)
and per constructor-season (a season and the Jolpica constructorIds that team raced under),
naming the Commons file each picture came from, its author and its licence. The downloads are
cached in --raw under the first 16 hex digits of the SHA-1 of the Commons file name; one that
is not cached is fetched again from Commons at 960 px.

  assets/past-drivers/<driverId>.webp   a 4:5 frame of 400x500 cut around the driver's face
  assets/past-cars/<season>/<id>.webp   a 16:9 frame of 480x270
  src/data/past-photos.ts               the maps the past-season views read
  src/data/past-photo-credits.ts        author and licence of every picture

A picture smaller than its frame keeps its own size rather than being enlarged.

Usage: python3 scripts/past-photos.py [--raw DIR] [--check]
--check writes nothing: it fails when a file is missing, is the wrong size, or a map is stale.
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'scripts' / 'data' / 'past-photos.json'
DRIVER_DIR = ROOT / 'assets' / 'past-drivers'
CAR_DIR = ROOT / 'assets' / 'past-cars'
MAPS = ROOT / 'src' / 'data' / 'past-photos.ts'
CREDITS = ROOT / 'src' / 'data' / 'past-photo-credits.ts'

UA = 'FreeF1-site-assets/1.0 (https://github.com/doggomc/vercelf1) curl'
DRIVER_FRAME = (400, 500)
CAR_FRAME = (480, 270)
WEBP = {'quality': 76, 'method': 6}


# ── the downloads ────────────────────────────────────────────────────────────

def raw_path(raw: Path, record: dict) -> Path:
    digest = hashlib.sha1(record['file'].encode('utf-8')).hexdigest()[:16]
    return raw / (digest + ('.png' if record['thumb'].lower().endswith('.png') else '.jpg'))


def download(record: dict, path: Path) -> None:
    """Fetch one thumbnail the cache does not hold. Commons rate-limits, so wait and retry."""
    path.parent.mkdir(parents=True, exist_ok=True)
    delay = 20
    for attempt in range(5):
        result = subprocess.run(['curl', '-s', '-L', '--max-time', '90', '-A', UA, '-o', str(path),
                                 '-w', '%{http_code}', record['thumb']], capture_output=True)
        status = result.stdout.decode()
        if status == '200' and path.exists() and path.stat().st_size > 2000:
            return
        if status != '429':
            delay = 4
        print(f'  {status} on {record["file"]}, waiting {delay}s', flush=True)
        time.sleep(delay)
        delay = min(delay * 2, 240)
    raise SystemExit(f'could not download {record["thumb"]}')


# ── the frames ───────────────────────────────────────────────────────────────

_cascades = None


def cascades() -> list:
    global _cascades
    if _cascades is None:
        base = cv2.data.haarcascades
        _cascades = [cv2.CascadeClassifier(base + name) for name in (
            'haarcascade_frontalface_alt2.xml', 'haarcascade_frontalface_default.xml',
            'haarcascade_profileface.xml')]
    return _cascades


def face_box(image: Image.Image):
    """The largest face in the picture as (x, y, w, h), or None. Profiles are tried both ways."""
    rgb = np.asarray(image)
    gray = cv2.equalizeHist(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY))
    shortest = max(48, image.width // 14)
    best = None
    for flipped in (False, True):
        frame = cv2.flip(gray, 1) if flipped else gray
        for cascade in cascades():
            if cascade.empty():
                continue
            for (x, y, w, h) in cascade.detectMultiScale(frame, scaleFactor=1.08, minNeighbors=4,
                                                         minSize=(shortest, shortest)):
                if best is None or w * h > best[2] * best[3]:
                    best = (image.width - x - w if flipped else x, y, w, h)
    return best


def frame(image: Image.Image, aspect: float, focus=None) -> tuple:
    """The left, top, width and height of the frame to cut.

    A driver's frame is four parts wide to five tall, centred on the face and starting above the
    head; without a face it is as much of the top centre as the shape allows. A car's frame is
    16:9 from the centre. A record may name its own `crop` as fractions of the picture
    (left, top, width), for a picture the automatic frame cuts badly.
    """
    width, height = image.size
    if focus:
        left, top, cut = focus[0] * width, focus[1] * height, focus[2] * width
        cut = min(cut, width - left)
        cut_height = cut / aspect
        if cut_height > height - top:
            cut_height = height - top
            cut = cut_height * aspect
        return round(left), round(top), round(cut), round(cut_height)
    if aspect < 1:
        box = face_box(image)
        if box:
            x, y, w, h = box
            cut = min(width, w * 2.4)
            cut_height = cut / aspect
            if cut_height > height:
                cut_height = height
                cut = cut_height * aspect
            left = x + w / 2 - cut / 2
            top = y + h / 2 - cut_height * 0.40
        elif width / height > aspect:
            cut_height, cut = height, height * aspect
            left, top = (width - cut) / 2, 0
        else:
            cut, cut_height = width, width / aspect
            left, top = 0, 0
    elif width / height > aspect:
        cut_height, cut = height, height * aspect
        left, top = (width - cut) / 2, (height - cut_height) / 2
    else:
        cut, cut_height = width, width / aspect
        left, top = 0, (height - cut_height) / 2
    left = min(max(0.0, left), width - cut)
    top = min(max(0.0, top), height - cut_height)
    return round(left), round(top), round(cut), round(cut_height)


def cut(image: Image.Image, aspect: float, size: tuple, focus=None) -> Image.Image:
    left, top, width, height = frame(image, aspect, focus)
    out = image.crop((left, top, left + width, top + height))
    if out.width > size[0]:
        out = out.resize(size, Image.LANCZOS)
    return out


# ── the generated modules ────────────────────────────────────────────────────

def ts(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def maps_module(source: dict) -> str:
    drivers = '\n'.join(f"  {d['id']}: 1," for d in sorted(source['drivers'], key=lambda d: d['id']))
    seasons = {}
    for car in source['cars']:
        entry = f"[{ts(car['chassis'])}, {ts(car['id'])}]"
        for key in car['keys']:
            seasons.setdefault(car['year'], {})[key] = entry
    years = []
    for year in sorted(seasons):
        rows = '\n'.join(f"    {key}: {seasons[year][key]}," for key in sorted(seasons[year]))
        years.append(f'  {year}: {{\n{rows}\n  }},')
    return f"""/* Generated by scripts/past-photos.py from scripts/data/past-photos.json; do not edit by hand.

   The pictures of the seasons before the one on show. Each file is named after the id the feed
   uses, so a map is a list of ids and nothing more. Nothing here is loaded until a past season
   is on the page. */

export const PAST_DRIVER_PHOTO: Record<string, 1> = {{
{drivers}
}};

export type PastCar = {{ chassis: string; src: string }};

/** Season → Jolpica constructorId → [chassis, file]. A team that raced under more than one id
 *  in a season (Midland, MF1 and Spyker MF1 in 2006) has an entry under each. */
export const PAST_CAR: Record<number, Record<string, [string, string]>> = {{
{chr(10).join(years)}
}};

/** The photograph of a driver, or null when the site has none. */
export const pastDriverPhoto = (driverId: string | null | undefined): string | null =>
  driverId && PAST_DRIVER_PHOTO[driverId] === 1 ? `/assets/past-drivers/${{driverId}}.webp` : null;

/** The car a constructor raced in a season, or null when the site has no picture of it. */
export const pastCar = (season: number, constructorId: string | null | undefined): PastCar | null => {{
  const hit = constructorId ? PAST_CAR[season]?.[constructorId] : undefined;
  return hit ? {{ chassis: hit[0], src: `/assets/past-cars/${{season}}/${{hit[1]}}.webp` }} : null;
}};
"""


def car_label(car: dict) -> str:
    chassis = car['chassis']
    return chassis if chassis.lower().startswith(car['constructor'].lower()) else f"{car['constructor']} {chassis}"


def credit_line(record: dict, label: str) -> str:
    licence_url = re.sub(r'^http://(creativecommons\.org|artlibre\.org|www\.nationalarchives\.gov\.uk)', r'https://\1',
                         record['licenceUrl'])
    parts = [f"label: {ts(label)}", f"author: {ts(record['author'])}"]
    if record.get('authorUrl'):
        parts.append(f"authorUrl: {ts(record['authorUrl'])}")
    parts += [f"licence: {ts(record['licence'])}"]
    if licence_url:
        parts.append(f"licenceUrl: {ts(licence_url)}")
    parts.append(f"source: {ts(record['source'])}")
    return '  { ' + ', '.join(parts) + ' },'


def credits_module(source: dict) -> str:
    drivers = sorted(source['drivers'], key=lambda d: d['name'].lower())
    cars = sorted(source['cars'], key=lambda c: (c['year'], car_label(c).lower()))
    driver_rows = '\n'.join(credit_line(d, d['name']) for d in drivers)
    car_rows = '\n'.join(credit_line(c, f"{c['year']} {car_label(c)}") for c in cars)
    return f"""/* Generated by scripts/past-photos.py from scripts/data/past-photos.json; do not edit by hand.

   Author and licence of every past-season picture, for the credits page. Each picture was
   cropped and resized; it stays under the licence its author chose. */

export type PastPhotoCredit = {{
  /** What the picture shows. */
  label: string;
  author: string;
  authorUrl?: string;
  licence: string;
  licenceUrl?: string;
  /** The Commons page of the file the picture was cut from. */
  source: string;
}};

export const PAST_DRIVER_CREDITS: PastPhotoCredit[] = [
{driver_rows}
];

export const PAST_CAR_CREDITS: PastPhotoCredit[] = [
{car_rows}
];
"""


# ── the run ──────────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--raw', type=Path, default=Path('/tmp/img/raw'), help='where the downloads are cached')
    parser.add_argument('--check', action='store_true', help='verify the repository instead of writing')
    args = parser.parse_args()

    source = json.loads(SOURCE.read_text(encoding='utf-8'))
    ids = [d['id'] for d in source['drivers']]
    cars = [(c['year'], c['id']) for c in source['cars']]
    assert len(ids) == len(set(ids)), 'two drivers share an id'
    assert len(cars) == len(set(cars)), 'two cars share a season and id'
    assert all(re.fullmatch(r'[a-z0-9_]+', value) for value in ids), 'a driver id is not a file name'

    if args.check:
        problems = []
        for text, path in ((maps_module(source), MAPS), (credits_module(source), CREDITS)):
            if not path.exists() or path.read_text(encoding='utf-8') != text:
                problems.append(f'{path.relative_to(ROOT)} is stale: run scripts/past-photos.py')
        wanted = set()
        for driver in source['drivers']:
            wanted.add(DRIVER_DIR / f"{driver['id']}.webp")
        for car in source['cars']:
            wanted.add(CAR_DIR / str(car['year']) / f"{car['id']}.webp")
        for path in sorted(wanted):
            try:
                with Image.open(path) as image:
                    limit = DRIVER_FRAME if path.parent == DRIVER_DIR else CAR_FRAME
                    if image.size[0] > limit[0] or image.size[1] > limit[1] or image.format != 'WEBP':
                        problems.append(f'{path.relative_to(ROOT)} is {image.size} {image.format}')
            except Exception:
                problems.append(f'{path.relative_to(ROOT)} is missing')
        have = set(DRIVER_DIR.glob('*.webp')) | set(CAR_DIR.glob('*/*.webp'))
        for path in sorted(have - wanted):
            problems.append(f'{path.relative_to(ROOT)} is not in the source list')
        print(f'{len(source["drivers"])} driver photos, {len(source["cars"])} car photos; '
              f'{len(problems)} problem(s)')
        for problem in problems:
            print('  ' + problem)
        sys.exit(1 if problems else 0)

    DRIVER_DIR.mkdir(parents=True, exist_ok=True)
    total = 0
    for index, record in enumerate(source['drivers'], 1):
        path = raw_path(args.raw, record)
        if not path.exists() or path.stat().st_size < 2000:
            download(record, path)
            time.sleep(1.1)
        with Image.open(path) as image:
            out = cut(image.convert('RGB'), DRIVER_FRAME[0] / DRIVER_FRAME[1], DRIVER_FRAME, record.get('crop'))
        out.save(DRIVER_DIR / f"{record['id']}.webp", 'WEBP', **WEBP)
        total += out.width * out.height
        if index % 25 == 0:
            print(f'  drivers {index}/{len(source["drivers"])}', flush=True)
    for index, record in enumerate(source['cars'], 1):
        path = raw_path(args.raw, record)
        if not path.exists() or path.stat().st_size < 2000:
            download(record, path)
            time.sleep(1.1)
        with Image.open(path) as image:
            out = cut(image.convert('RGB'), CAR_FRAME[0] / CAR_FRAME[1], CAR_FRAME, record.get('crop'))
        target = CAR_DIR / str(record['year'])
        target.mkdir(parents=True, exist_ok=True)
        out.save(target / f"{record['id']}.webp", 'WEBP', **WEBP)
        if index % 25 == 0:
            print(f'  cars {index}/{len(source["cars"])}', flush=True)
    MAPS.write_text(maps_module(source), encoding='utf-8')
    CREDITS.write_text(credits_module(source), encoding='utf-8')
    written = list(DRIVER_DIR.glob('*.webp')) + list(CAR_DIR.glob('*/*.webp'))
    print(f'{len(source["drivers"])} driver photos, {len(source["cars"])} car photos, '
          f'{sum(p.stat().st_size for p in written) / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
