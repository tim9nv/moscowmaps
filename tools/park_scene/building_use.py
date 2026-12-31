"""Build housing flags for existing city scenes, without regenerating park layers.

Run after updating the district extracts or the park scenes:
    python tools/park_scene/building_use.py
Unlike houses[].inside, b[3] in a *district* is a residential-use flag.
Reproduce the exact metre projection and simplification of near_park. A nearest
point is insufficient: pavilions, shops and flats may share a boundary.
"""
from collections import Counter, defaultdict
from pathlib import Path
import json
import math

from buildings import SITE, CATALOG, area, simplify

# Museum of Slavic Culture, 3Б Cherepovetskaya, https://museum-slav.com/about
# The district extract describes a former dacha. Apply the functional use to
# every view of the same ring, including parks where it is outside the fence.
PUBLIC_BUILDINGS = {'wd:Q4306142'}


def signature(rows):
    # Guard against stale array ordering. Same 32-bit arithmetic in scene.html.
    n = 0
    for b in rows:
        n = (n * 31 + len(b[1])) & 0xFFFFFFFF
        for x, y in b[1]:
            n = ((n * 31 + x) * 31 + y) & 0xFFFFFFFF
    return n


def district_vertices():
    """Each point of a simplified ring is an original vertex, rounded in metres."""
    cells = defaultdict(list)
    visited = set()
    for path in sorted((SITE / 'assets/dmap').glob('*.json')):
        raw = json.loads(path.read_bytes())
        origin = [round(v * 1e5) for v in raw['o']]
        for building in raw['b']:
            ring, _, _, residential, *_ = building
            if len(building) > 5 and building[5] in PUBLIC_BUILDINGS:
                residential = 0
            if len(ring) < 6:
                continue
            x, y = origin
            pts = []
            for dx, dy in zip(ring[::2], ring[1::2]):
                x, y = x + dx, y + dy
                pts.append((x, y))
            key = (tuple(pts), residential)
            if key in visited:
                continue
            visited.add(key)
            for cell in {(x // 10, y // 10) for x, y in pts}:
                cells[cell].append(key)
    return cells


def match(ring, centre, cells):
    lon, lat = centre
    fx = 111320 * math.cos(math.radians(lat))
    u, v = ring[0]
    target = tuple(map(tuple, ring))
    x0 = round((lon + u / fx) * 1e5)
    y0 = round((lat - v / 111250) * 1e5)
    match_codes = set()
    candidates = set()
    for col in {(x0 - 1) // 10, (x0 + 1) // 10}:
        for row in {(y0 - 1) // 10, (y0 + 1) // 10}:
            candidates.update(cells.get((col, row), ()))
    for coords, residential in candidates:
        projected = []
        for x, y in coords:
            pt = (round((x / 1e5 - lon) * fx), round((lat - y / 1e5) * 111250))
            if not projected or projected[-1] != pt:
                projected.append(pt)
        if len(projected) > 1 and projected[0] == projected[-1]:
            projected.pop()
        if len(projected) < 3 or (u, v) not in projected or area(projected) < 55:
            continue
        if tuple(simplify(projected)) == target:
            match_codes.add('r' if residential else 'n')
    return next(iter(match_codes)) if len(match_codes) == 1 else '?'


def main():
    directory = CATALOG / 'scene'
    parks = json.loads((directory / 'index.json').read_bytes())['parks']
    cells = district_vertices()
    result = {}
    counts = Counter()
    for park in parks:
        uid = park['id']
        rows = json.loads((directory / f'{uid}.json').read_bytes()).get('houses', [])
        if not rows:
            continue
        flags = ''.join(match(b[1], park['c'], cells) for b in rows)
        result[uid] = [signature(rows), flags]
        counts.update(flags)
    print('Scenes', len(result), 'buildings', sum(counts.values()), dict(counts))
    (CATALOG / 'building-use.json').write_text(
        json.dumps(result, separators=(',', ':')) + '\n', encoding='utf-8'
    )


if __name__ == '__main__':
    main()
