"""Build tiled pedestrian data for Moscow from an OSM France PBF.

python tools/build_atlas_walk.py /path/to/moscow.osm.pbf
Requires osmium and shapely. Source: https://download.openstreetmap.fr/extracts/russia/central_federal_district/moscow.osm.pbf
"""
import argparse
from collections import defaultdict
import json
import math
from pathlib import Path

import osmium
from shapely.geometry import Point, Polygon, box, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
PARK_AREA = (37.570, 55.846, 37.636, 55.881)
LAT_SCALE = 111320
LON_SCALE = 62550
CELL = 1500
PEDESTRIAN = {'footway', 'path', 'pedestrian', 'steps'}
STREETS = {'living_street', 'residential', 'service', 'unclassified', 'track'}
ALLOWED = {'yes', 'designated', 'permissive', 'official'}
DENIED = {'no', 'private', 'customers', 'destination', 'permit', 'delivery', 'agricultural',
          'forestry', 'use_sidepath', 'discouraged', 'military', 'residents'}
PASSABLE = {'no', 'entrance', 'bollard', 'kerb', 'cycle_barrier',
            'kissing_gate', 'stile', 'lift_gate', 'chain'}


def walking_access(tags):
    if tags.get('foot:conditional') or tags.get('access:conditional') or tags.get('opening_hours'):
        return False
    foot = tags.get('foot')
    return foot not in DENIED and (foot in ALLOWED or tags.get('access') not in DENIED)


def permits_way(tags):
    highway = tags.get('highway')
    if not highway or not walking_access(tags) or tags.get('area') == 'yes':
        return False
    if tags.get('indoor') == 'yes' or tags.get('fee') == 'yes' or tags.get('ford') == 'yes':
        return False
    if tags.get('construction') or tags.get('service') in {'driveway', 'drive-through'}:
        return False
    if highway in PEDESTRIAN:
        return True
    if highway == 'cycleway':
        return tags.get('foot') in ALLOWED
    if tags.get('sidewalk') == 'separate' or any(tags.get('sidewalk:' + side) == 'separate'
                                                for side in ('both', 'left', 'right')):
        return False
    if highway in STREETS:
        return True
    sidewalk = any(tags.get(key) in {'yes', 'both', 'left', 'right'} for key in
                   ('sidewalk', 'sidewalk:both', 'sidewalk:left', 'sidewalk:right'))
    return highway in {'tertiary', 'secondary', 'primary'} and (sidewalk or tags.get('foot') in ALLOWED)


def inside(bounds, xy):
    x, y = xy
    return bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3]


def distance(a, b):
    return math.hypot((a[0] - b[0]) * LON_SCALE, (a[1] - b[1]) * LAT_SCALE)


class WalkNetwork(osmium.SimpleHandler):
    def __init__(self, extent):
        super().__init__()
        self.extent = extent
        self.coords = {}
        self.points = {}
        self.edges = {}
        self.paths = []
        self.barriers = set()

    def node(self, node):
        xy = (node.location.lon, node.location.lat)
        if not inside(self.extent, xy):
            return
        self.points[node.id] = xy
        tags = node.tags
        if not walking_access(tags) or tags.get('locked') == 'yes' or tags.get('ford') == 'yes':
            return
        barrier = tags.get('barrier')
        if barrier and barrier not in PASSABLE and tags.get('foot') not in ALLOWED and tags.get('access') not in ALLOWED:
            return
        self.coords[node.id] = xy

    def way(self, way):
        tags = way.tags
        path = permits_way(tags)
        surface = tags.get('bridge') in (None, 'no') and tags.get('tunnel') in (None, 'no')
        rail = tags.get('railway') in {'rail', 'light_rail', 'narrow_gauge'}
        water = tags.get('waterway') in {'river', 'canal'} or tags.get('natural') == 'water'
        fence = tags.get('barrier') in {'wall', 'fence', 'retaining_wall'}
        highway = tags.get('highway') in {'motorway', 'trunk', 'motorway_link', 'trunk_link'}
        blocks_snap = surface and (rail or water or fence or highway)
        if not path and not blocks_snap:
            return
        nodes = [ref.ref for ref in way.nodes]
        if blocks_snap:
            self.barriers.update(tuple(sorted((a, b))) for a, b in zip(nodes, nodes[1:])
                                 if a in self.points and b in self.points and a != b)
        if not path:
            return
        if not any(node in self.coords for node in nodes):
            return
        # Actual OSM node IDs preserve grade separation at bridges and tunnels.
        is_bridge = tags.get('bridge') not in (None, 'no')
        is_tunnel = tags.get('tunnel') not in (None, 'no')
        is_steps = tags.get('highway') == 'steps'
        is_path = tags.get('highway') in PEDESTRIAN
        directional = tags.get('oneway:foot')
        forward = directional != '-1' and tags.get('foot:forward') not in DENIED
        reverse = directional not in {'yes', '1', 'true'} and tags.get('foot:backward') not in DENIED
        if not (forward or reverse):
            return
        for a, b in zip(nodes, nodes[1:]):
            if a not in self.coords or b not in self.coords or a == b:
                continue
            if distance(self.coords[a], self.coords[b]) < 0.01:
                continue
            lo, hi = sorted((a, b))
            flags = (1 if (forward if a == lo else reverse) else 0) | (2 if (reverse if a == lo else forward) else 0)
            flags |= 4 * is_bridge + 8 * is_tunnel + 16 * is_steps
            self.edges[lo, hi] = self.edges.get((lo, hi), 0) | flags
        if (is_path and surface and tags.get('footway') not in ('sidewalk', 'crossing')
                and any(n in self.coords and inside(PARK_AREA, self.coords[n]) for n in nodes)):
            self.paths.append((way.id, nodes))


def approaches(network, connected):
    parks = json.loads((ROOT / 'assets/district-parks.json').read_text(encoding='utf-8'))
    outlines = next(row[3] for row in parks if row[1] == 'park-yauza-dolina-chermyanki/')
    park = Polygon(outlines[0])
    box = park.buffer(.001).bounds
    candidates = []
    for way_id, nodes in network.paths:
        # A single recorded pedestrian way must continue well inside and outside the
        # outline. A nearby road, isolated marker or path running along it is insufficient.
        if not all(n in connected for n in nodes) or not any(inside(box, network.coords[n]) for n in nodes):
            continue
        points = [Point(network.coords[n]) for n in nodes]
        ins = [park.contains(p) for p in points]
        if not any(ins) or all(ins):
            continue
        coords = [network.coords[n] for n in nodes]
        for i in range(len(nodes) - 1):
            if ins[i] == ins[i + 1]:
                continue
            bef = i
            aft = i + 1
            while bef > 0 and ins[bef - 1] == ins[i]:
                bef -= 1
            while aft + 1 < len(nodes) and ins[aft + 1] == ins[i + 1]:
                aft += 1
            idx = i if ins[i] else i + 1
            near = coords[idx]
            if distance(coords[i], coords[i + 1]) > 55:
                continue
            penetration = min(distance(near, coords[bef]), distance(near, coords[aft]))
            if penetration >= 25:
                candidates.append((penetration, nodes[idx], way_id))
    chosen = []
    for _, n, way in sorted(candidates, reverse=True):
        if all(distance(network.coords[n], network.coords[j]) > 100 for j, _ in chosen):
            chosen.append((n, way))
    if not chosen:
        raise ValueError('No connected pedestrian approaches found at the park boundary.')
    return chosen


def cell(x, y):
    return math.floor(x * LON_SCALE / CELL), math.floor(y * LAT_SCALE / CELL)


def touched(a, b):
    left, bottom = cell(min(a[0], b[0]), min(a[1], b[1]))
    right, top = cell(max(a[0], b[0]), max(a[1], b[1]))
    for x in range(left, right + 1):
        for y in range(bottom, top + 1):
            yield x, y


def write(directory, name, data):
    (directory / name).write_text(json.dumps(data, separators=(',', ':')) + '\n', encoding='utf-8')


def build(source, output):
    with osmium.io.Reader(str(source)) as reader:
        timestamp = reader.header().get('osmosis_replication_timestamp')
    if not timestamp:
        raise ValueError('Missing OSM replication timestamp.')
    districts = json.loads((ROOT / 'tools/data/districts.json').read_text(encoding='utf-8'))
    city = unary_union([shape(f['geometry']).buffer(0) for f in districts['features']])
    coverage = city.buffer(.055)
    network = WalkNetwork(coverage.buffer(.02).bounds)
    network.apply_file(str(source))
    tiles = defaultdict(list)
    boundary_tiles = defaultdict(list)
    left, bottom = cell(*coverage.bounds[:2])
    right, top = cell(*coverage.bounds[2:])
    cells = {(x, y) for x in range(left, right + 1) for y in range(bottom, top + 1)
             if coverage.intersects(box(x * CELL / LON_SCALE, y * CELL / LAT_SCALE,
                                        (x + 1) * CELL / LON_SCALE, (y + 1) * CELL / LAT_SCALE))}
    for (a, b), flags in network.edges.items():
        for tile in touched(network.coords[a], network.coords[b]):
            if tile in cells:
                tiles[tile].append((a, b, flags))
    for a, b in sorted(network.barriers):
        for tile in touched(network.points[a], network.points[b]):
            if tile in cells:
                boundary_tiles[tile].append((a, b))
    connected = {n for way in network.edges for n in way}
    targets = approaches(network, connected)
    numbers = {n: i for i, n in enumerate(sorted(connected))}
    output.mkdir(parents=True, exist_ok=True)
    names = []
    for (x, y), edges in sorted(tiles.items()):
        ids = sorted({n for a, b, _ in edges for n in (a, b)})
        indices = {n: i for i, n in enumerate(ids)}
        nodes = []
        for n in ids:
            lon, lat = network.coords[n]
            nodes.extend((numbers[n], round(lat * 1e6), round(lon * 1e6)))
        walls = []
        for a, b in boundary_tiles[x, y]:
            for lon, lat in (network.points[a], network.points[b]):
                walls.extend((round(lat * 1e6), round(lon * 1e6)))
        name = f'{x}-{y}'
        names.append(name)
        write(output, name + '.json', dict(nodes=nodes, walls=walls,
              edges=[v for a, b, flags in edges for v in (indices[a], indices[b], flags)]))
    meta = dict(timestamp=timestamp, area=PARK_AREA, cell=CELL, scales=[LAT_SCALE, LON_SCALE],
                tiles=names, targets=[[numbers[n], way] for n, way in targets])
    write(output, 'index.json', meta)
    print(f'{timestamp}: {len(connected)} nodes, {len(network.edges)} edges, {len(names)} tiles, {len(targets)} park approaches.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path, default=ROOT / 'assets/atlas-walk-data')
    args = parser.parse_args()
    build(args.source, args.output)
