"""Small on-demand ground details for the Atlas house and park panoramas.

Usage: python tools/build_panorama_ground.py /path/to/moscow.osm.pbf
Source: OpenStreetMap contributors (ODbL), Moscow extract from
https://download.openstreetmap.fr/extracts/russia/central_federal_district/moscow.osm.pbf
Uses the 125 district views for coverage. No addresses, private data,
names or street labels are written. Outlines and paths are illustrative,
not routing data. Regenerate after updating an OSM extract.
"""
from collections import Counter, defaultdict
from pathlib import Path
import argparse
import json

import osmium
from shapely import LineString

root = Path(__file__).resolve().parents[1]
output = root / 'assets' / 'panorama-ground'
W, H = 3200, 1800  # one cell is about 2x2 km at Moscow latitude
SCALE = 100000


def coverage():
    cells = set()
    pages = list((root / 'assets/district-view').glob('*.html'))
    assert len(pages) == 125
    for page in pages:
        text = page.read_text(encoding="utf-8-sig")
        data = json.JSONDecoder().raw_decode(text.split('const data=', 1)[1])[0]
        for house in data['h']:
            if not house[3]:
                continue
            x, y = round(house[8] * SCALE), round(house[7] * SCALE)
            for i in range((x - 970) // W, (x + 970) // W + 1):
                for j in range((y - 545) // H, (y + 545) // H + 1):
                    cells.add((i, j))
    return cells


def pack(values):
    """Printable zig-zag polyline. Deltas use the OSM coordinate grid."""
    text = []
    for n in values:
        v = (n << 1) ^ (n >> 31)
        while v >= 32:
            text.append(chr(95 + (v & 31)))
            v >>= 5
        text.append(chr(63 + v))
    return ''.join(text)


def group(way):
    t = way.tags
    if t.get('tunnel') in ('yes', 'building_passage') or t.get('indoor') == 'yes':
        return
    road = t.get('highway')
    if road in ('footway', 'path', 'pedestrian', 'cycleway', 'steps', 'bridleway'):
        return 'p' if t.get('area') != 'yes' else 'a'
    if road in ('service', 'living_street', 'track', 'unclassified'):
        return 'd'
    if road in ('residential', 'tertiary', 'tertiary_link', 'secondary_link', 'primary_link'):
        return 'r'
    natural = t.get('natural')
    if natural == 'tree_row':
        return 'l'
    if not way.is_closed():
        return
    building = t.get('building')
    if building:
        if building in ('kindergarten', 'school', 'college', 'university', 'public', 'hospital', 'clinic'):
            return 's'
        if building in ('office', 'commercial', 'hotel', 'retail', 'supermarket', 'mall'):
            return 'o'
        if building in ('warehouse', 'industrial', 'manufacture', 'factory', 'hangar'):
            return 'i'
        return
    land = t.get('landuse')
    if natural in ('wood', 'scrub') or land == 'forest':
        return 'w'
    if land in ('grass', 'meadow', 'village_green', 'flowerbed') or natural in ('grassland', 'heath'):
        return 'g'
    if t.get('leisure') in ('pitch', 'track'):
        return 'f'
    if t.get('leisure') in ('playground', 'fitness_station'):
        return 'k'
    if t.get('amenity') == 'parking' and t.get('parking') not in ('underground', 'multi-storey'):
        return 'a'


class Ground(osmium.SimpleHandler):
    def __init__(self, cells):
        super().__init__()
        self.cells = cells
        self.tiles = defaultdict(lambda: defaultdict(list))
        self.stats = Counter()

    def node(self, n):
        if n.tags.get('natural') != 'tree' or not n.location.valid():
            return
        x, y = round(n.location.lon * SCALE), round(n.location.lat * SCALE)
        key = x // W, y // H
        if key in self.cells:
            self.tiles[key]['t'].append(pack([x % W, y % H]))
            self.stats['t'] += 1

    def way(self, way):
        kind = group(way)
        if not kind:
            return
        points = []
        for n in way.nodes:
            if not n.location.valid():
                return
            p = (round(n.lon * SCALE), round(n.lat * SCALE))
            if not points or p != points[-1]:
                points.append(p)
        if len(points) < 2:
            return
        xs, ys = zip(*points)
        x0, x1 = min(xs) // W, max(xs) // W
        y0, y1 = min(ys) // H, max(ys) // H
        if x1 - x0 > 7 or y1 - y0 > 7:
            return
        cells = [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1) if (x, y) in self.cells]
        if not cells:
            return
        if kind in ('s', 'i', 'o'):
            pts = points[:-1] if points[0] == points[-1] else points
            x = round(sum(p[0] for p in pts) / len(pts))
            y = round(sum(p[1] for p in pts) / len(pts))
            if (x // W, y // H) in self.cells:
                self.tiles[(x // W, y // H)][kind].append(pack([x % W, y % H]))
                self.stats[kind] += 1
            return
        if len(points) > 5:
            simple = LineString(points).simplify(.88, preserve_topology=False)
            points = [(round(x), round(y)) for x, y in simple.coords]
        if len(points) < 2:
            return
        if points[0] == points[-1] and kind not in ('p', 'd', 'l', 'r'):
            points.pop()
        x, y = points[0]
        delta = []
        for u, v in points[1:]:
            delta.extend([u - x, v - y])
            x, y = u, v
        trail = pack(delta)
        for i, j in cells:
            self.tiles[(i, j)][kind].append(pack([points[0][0] - i * W, points[0][1] - j * H]) + trail)
        self.stats[kind] += 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pbf', type=Path)
    args = parser.parse_args()
    with osmium.io.Reader(str(args.pbf)) as reader:
        timestamp = reader.header().get('osmosis_replication_timestamp') or reader.header().get('timestamp')
    cells = coverage()
    ground = Ground(cells)
    print('Extract', timestamp, 'cells', len(cells), flush=True)
    keys = osmium.filter.KeyFilter('natural', 'highway', 'landuse', 'leisure', 'amenity', 'building')
    ground.apply_file(str(args.pbf), locations=True, idx='flex_mem', filters=[keys])
    assert len(ground.tiles) > 100 and ground.stats['p'] > 5000
    size = 0
    output.mkdir(exist_ok=True)
    tiles = {}
    for (x, y), values in sorted(ground.tiles.items()):
        key = f'{x}-{y}'
        path = output / (key + '.json')
        text = json.dumps(values, separators=(',', ':'), sort_keys=True) + '\n'
        tiles[key] = len(text)
        if not path.exists() or path.read_text(encoding='ascii') != text:
            path.write_bytes(text.encode('ascii'))
        size += len(text)
    meta = dict(date=timestamp, width=W, height=H, scale=SCALE, tiles=tiles,
                source='© OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright')
    (output / 'index.json').write_bytes((json.dumps(meta, ensure_ascii=False, separators=(',', ':')) + '\n').encode())
    print('Tiles', len(tiles), 'Total KiB', size // 1024, 'Max KiB', max(tiles.values()) // 1024)
    print(dict(ground.stats))


if __name__ == '__main__':
    main()
