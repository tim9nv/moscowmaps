"""Restore inner rings in generated district maps from OSM building areas.

python tools/build_panorama_courts.py /path/to/moscow.osm.pbf
Use the same Moscow extract as build_panorama_ground.py. Requires pyosmium
and Shapely 2.1+. Marks no new buildings and does not change housing facts.
The result is applied by build_otradnoe_view.py during subsequent rebuilds.
"""
import argparse
from collections import defaultdict
import json
import math
from pathlib import Path

import osmium
from shapely import Polygon, constrained_delaunay_triangles

root = Path(__file__).resolve().parents[1]
output = root / 'tools' / 'data' / 'district_courts.json'


class Areas(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.holes = defaultdict(list)

    def area(self, a):
        if a.from_way() or not a.tags.get('building'):
            return
        for ring in a.outer_rings():
            holes = [[(n.lon, n.lat) for n in r] for r in a.inner_rings(ring)]
            if holes:
                self.holes[str(a.id)].append([[(n.lon, n.lat) for n in ring], holes])


def signature(ring):
    n = 0
    for x, y in ring:
        n = ((n * 31 + x) * 31 + y) & 0xFFFFFFFF
    return n


def center(ring):
    xs, ys = zip(*ring)
    return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2


def match(ring, outer, inner):
    footprint = Polygon(ring)
    outline = Polygon(outer)
    if not footprint.is_valid or not outline.is_valid or not footprint.area:
        return
    if footprint.hausdorff_distance(outline) > 3 or footprint.intersection(outline).area < .92 * max(footprint.area, outline.area):
        return
    holes = []
    for r in inner:
        hole = Polygon(r).simplify(.54)
        if not hole.is_valid or hole.area < 4 or not footprint.contains(hole):
            continue
        coords = list(hole.exterior.coords)[:-1]
        if hole.exterior.is_ccw:
            coords.reverse()
        holes.append([[round(x), round(y)] for x, y in coords])
    if not holes:
        return
    shape = Polygon(ring, holes)
    if not shape.is_valid:
        return
    vertices = {tuple(p): i for i, p in enumerate(ring + sum(holes, []))}
    triangles = constrained_delaunay_triangles(shape)
    if abs(triangles.area - shape.area) > .01:
        return
    ids = [vertices[p] for tri in triangles.geoms for p in list(tri.exterior.coords)[:-1]]
    return [signature(ring), holes, ids]


def build(areas):
    directory = root / 'assets' / 'district-view'
    by_tile = defaultdict(list)
    for uid, groups in areas.items():
        for outer, inner in groups:
            lon, lat = center(outer)
            by_tile[round(lon * 1000), round(lat * 1000)].append((uid, outer, inner))
    result, unique = {}, set()
    for page in sorted(directory.glob('*.html')):
        slug = page.stem
        text = page.read_text(encoding='utf-8-sig')
        data = json.JSONDecoder().raw_decode(text.split('const data=', 1)[1])[0]
        x0, y0 = data['center']
        scale = 111320 * math.cos(math.radians(data['lat'] + y0 / 111320))

        def local(r):
            return [[round(x0 + (x - data['lon']) * scale), round(y0 + (data['lat'] - y) * 111320)] for x, y in r]

        rows = {}
        for i, b in enumerate(data['h']):
            ring = b[0]
            x, y = center(ring)
            u = round((data['lon'] + (x - x0) / scale) * 1000)
            v = round((data['lat'] - (y - y0) / 111320) * 1000)
            candidates = []
            for du in (-1, 0, 1):
                for dv in (-1, 0, 1):
                    for uid, outer, inner in by_tile.get((u + du, v + dv), ()):
                        a, t = center(outer)
                        if abs(x0 + (a - data['lon']) * scale - x) > 3 or abs(y0 + (data['lat'] - t) * 111320 - y) > 3:
                            continue
                        if Polygon(ring).exterior.is_ccw is False:
                            ring = ring[::-1]
                        part = match(ring, local(outer), [local(r) for r in inner])
                        if part:
                            candidates.append((uid, part))
            if len(candidates) == 1:
                uid, part = candidates[0]
                rows[str(i)] = part
                unique.add(uid)
        if rows:
            result[slug] = rows
    assert {'116349', '4008247'} <= unique, 'Missing the two round courtyards'
    output.write_bytes((json.dumps(result, separators=(',', ':')) + '\n').encode())
    print('Areas in source', len(areas), 'distinct matches', len(unique),
          'districts', len(result), 'scene appearances', sum(map(len, result.values())))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pbf', type=Path)
    pbf = parser.parse_args().pbf
    a = Areas()
    a.apply_file(str(pbf), locations=True, idx='flex_mem')
    build(a.holes)
