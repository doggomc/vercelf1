#!/usr/bin/env python3
"""The grey car that stands in for a season whose car has not been revealed.

The media library's folder for such a season holds the car of the season before, so a page that
took its car from there would be showing another's car as this season's. This writes a solid grey
car in the shape of the renders it replaces, cut from the transparency of a render of the season
on show, at the two widths the site serves those renders at:

    assets/car-placeholder-480.webp   480 x 106
    assets/car-placeholder-960.webp   960 x 211

Usage: python3 scripts/car-placeholder.py [SEASON]

SEASON is the season whose render supplies the shape (default 2026, the season on show). Every
team's render of that season shares one shape, so one car stands in for all of them. The files
are committed and the build never runs this; it needs Pillow and a connection to the library, and
it writes nothing unless the render it cut the shape from has the size the site lays out for.
"""
import sys
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SEASON = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
TEAM = 'alpine'
# The grey of the site's secondary text on a card, so the car reads as a placeholder rather than
# as a render of its own.
GREY = (139, 143, 151)
# A see-through gap this large is part of the car's shape (the opening under the halo) and stays;
# anything smaller is a speck of the render's transparency and is closed.
SMALLEST_GAP = 200


def render(width: int) -> Image.Image:
    url = (f'https://media.formula1.com/image/upload/c_lfill,w_{width}/q_auto/v1740000001'
           f'/common/f1/{SEASON}/{TEAM}/{SEASON}{TEAM}carright.webp')
    request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(request, timeout=30) as answer:
        data = answer.read()
    from io import BytesIO
    return Image.open(BytesIO(data)).convert('RGBA')


def close_specks(alpha: Image.Image) -> Image.Image:
    """Fill the transparent gaps inside the car that are too small to be part of its shape."""
    width, height = alpha.size
    pixels = alpha.load()
    solid = alpha.point(lambda value: 255 if value > 8 else 0)
    outside = solid.copy()
    # Everything transparent the edge of the picture reaches is outside the car; what is left of
    # the transparent pixels is a gap inside it.
    for x in range(width):
        for y in (0, height - 1):
            if outside.getpixel((x, y)) == 0:
                ImageDraw.floodfill(outside, (x, y), 128)
    for y in range(height):
        for x in (0, width - 1):
            if outside.getpixel((x, y)) == 0:
                ImageDraw.floodfill(outside, (x, y), 128)
    gaps = {(x, y) for y in range(height) for x in range(width) if outside.getpixel((x, y)) == 0}
    closed = alpha.copy()
    filled = closed.load()
    while gaps:
        start = gaps.pop()
        gap = [start]
        queue = [start]
        while queue:
            x, y = queue.pop()
            for neighbour in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if neighbour in gaps:
                    gaps.discard(neighbour)
                    gap.append(neighbour)
                    queue.append(neighbour)
        if len(gap) >= SMALLEST_GAP:
            continue
        # The gap's own edge pixels are half transparent; they would show as a seam around the
        # fill, so the fill takes the two pixels around it as well.
        for x, y in gap:
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < width and 0 <= ny < height:
                        filled[nx, ny] = 255
    return closed


def placeholder(width: int, height: int) -> Image.Image:
    source = render(width)
    if source.size != (width, height):
        raise SystemExit(f'the {SEASON} render at {width} is {source.size[0]} x {source.size[1]}, not {width} x {height}')
    car = Image.new('RGBA', source.size, GREY + (0,))
    car.putalpha(close_specks(source.getchannel('A')))
    target = ROOT / 'assets' / f'car-placeholder-{width}.webp'
    car.save(target, 'WEBP', lossless=True, quality=100, method=6)
    print(f'wrote {target.relative_to(ROOT)} ({target.stat().st_size} B)')


if __name__ == '__main__':
    placeholder(480, 106)
    placeholder(960, 211)
