#!/usr/bin/env python3
"""Publish the studio portraits of the old official site as cut-outs for the driver pages.

The official library has no cut-out for 2015-2017, so those seasons use the studio portrait the
old official site published for each driver (a grey backdrop, square). The backdrop is removed
with rembg's u2net_human_seg model, and this script turns the transparent PNGs into the two files
the site serves from assets/past-portraits/<year>/:

  <driverId>.webp        the cut-out, 600 px (its own size when the source is smaller)
  <driverId>-head.webp   the head and shoulders, 128 px, for a table cell

The head is found with OpenCV's frontal-face cascade when it is installed; without it, or when
the picture shows no face it can find, the cut-out's own outline is measured instead.

Which driver has one in which season is scripts/data/past-portraits-archive.json ("studio").

  python3 scripts/past-portrait-studio.py --from DIR   # DIR/<driverId>-<year>.png, already matted
  python3 scripts/past-portrait-studio.py --check      # every recorded file is published
"""
import argparse
import json
import sys
from pathlib import Path

from PIL import Image
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
ARCHIVE = ROOT / 'scripts' / 'data' / 'past-portraits-archive.json'
ASSETS = ROOT / 'assets' / 'past-portraits'
CUT = 600
HEAD = 128
FACE_SIDE = 2.5      # the square is this many face-widths across
FACE_ABOVE = 0.55    # and starts this many face-heights above the face the cascade finds


def face_box(image: Image.Image) -> tuple[int, int, int, int] | None:
    """The largest frontal face OpenCV finds, as (x, y, width, height), or None."""
    try:
        import cv2
    except ImportError:
        return None
    grey = cv2.cvtColor(np.asarray(image.convert('RGB')), cv2.COLOR_RGB2GRAY)
    cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_alt.xml')
    side = image.width // 14
    faces = cascade.detectMultiScale(grey, scaleFactor=1.08, minNeighbors=6, minSize=(side, side))
    if len(faces) == 0:
        return None
    return tuple(int(value) for value in max(faces, key=lambda face: face[2] * face[3]))


def outline_box(alpha: np.ndarray) -> tuple[int, int, int, int]:
    """The same square from the outline alone: the head is as wide as the figure is in its top
    tenth, and about a quarter taller than it is wide."""
    mask = alpha > 40
    rows = np.flatnonzero(mask.any(axis=1))
    top, bottom = int(rows[0]), int(rows[-1])
    width = mask.sum(axis=1)
    crown = top + max(1, int((bottom - top) * 0.10))
    head = int(width[top:crown].max() * 1.25)
    side = int(head * 2.1)
    y = max(0, top - int(head * 0.15))
    cols = np.flatnonzero(mask[y:y + head].any(axis=0))
    centre = (int(cols[0]) + int(cols[-1])) // 2
    return centre - side // 2, y, side, side


def head_box(image: Image.Image, alpha: np.ndarray) -> tuple[int, int, int, int]:
    """The head-and-shoulders square of a cut-out as a crop box (left, top, right, bottom),
    kept inside the picture."""
    face = face_box(image)
    if face:
        x, y, width, height = face
        side = int(width * FACE_SIDE)
        left, top = int(x + width / 2 - side / 2), int(y - height * FACE_ABOVE)
    else:
        left, top, side, _ = outline_box(alpha)
    side = min(side, alpha.shape[0], alpha.shape[1])
    left = min(max(0, left), alpha.shape[1] - side)
    top = min(max(0, top), alpha.shape[0] - side)
    return left, top, left + side, top + side


def publish(source: Path, year: int, driver_id: str) -> str:
    image = Image.open(source).convert('RGBA')
    alpha = np.asarray(image.getchannel('A'))
    if alpha.shape[0] != alpha.shape[1]:
        raise SystemExit(f'{source} is not square: {alpha.shape}')
    out = ASSETS / str(year)
    out.mkdir(parents=True, exist_ok=True)
    cut = image if image.width <= CUT else image.resize((CUT, CUT), Image.LANCZOS)
    cut.save(out / f'{driver_id}.webp', 'WEBP', quality=86, method=6, exact=True)
    box = head_box(image, alpha)
    head = image.crop(box).resize((HEAD, HEAD), Image.LANCZOS)
    head.save(out / f'{driver_id}-head.webp', 'WEBP', quality=84, method=6, exact=True)
    return 'face' if face_box(image) else 'outline'


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--from', dest='source', type=Path, help='directory of matted <driverId>-<year>.png')
    parser.add_argument('--check', action='store_true', help='verify the published files and change nothing')
    args = parser.parse_args()
    studio = json.loads(ARCHIVE.read_text())['studio']
    if args.source:
        found = {'face': 0, 'outline': 0}
        for year, drivers in studio.items():
            for driver_id in drivers:
                found[publish(args.source / f'{driver_id}-{year}.png', int(year), driver_id)] += 1
        print(f'published {sum(found.values())} portraits to {ASSETS.relative_to(ROOT)} '
              f'({found["face"]} by face, {found["outline"]} by outline)')
        return 0
    problems = []
    for year, drivers in studio.items():
        for driver_id in drivers:
            for name, size in ((f'{driver_id}.webp', None), (f'{driver_id}-head.webp', (HEAD, HEAD))):
                path = ASSETS / year / name
                if not path.exists():
                    problems.append(f'missing {path.relative_to(ROOT)}')
                elif size and Image.open(path).size != size:
                    problems.append(f'{path.relative_to(ROOT)} is not {size[0]} px')
    if problems:
        print('\n'.join(problems))
        return 1
    print(f'{sum(len(d) for d in studio.values())} studio portraits published; 0 problem(s)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
