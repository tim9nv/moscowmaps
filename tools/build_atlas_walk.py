"""Build the Otradnoye walking pilot from an OSM France Moscow PBF.

python tools/build_atlas_walk.py /path/to/moscow.osm.pbf
Requires osmium and shapely. Source: https://download.openstreetmap.fr/extracts/russia/central_federal_district/moscow.osm.pbf
"""
import argparse
from collections import defaultdict, deque
import json
import math
from pathlib import Path

import osmium
from shapely.geometry import Point, Polygon

ROOT = Path(__file__).resolve().parents[1]
# The extra rim is at least a 15-minute walk at our published 4.5 km/h.
PILOT = (37.570, 55.846, 37.636, 55.881)
EXTENT = (37.547, 55.834, 37.659, 55.893)
ORIGIN = (55.83, 37.54)
PEDESTRIAN = {'footway', 'path', 'pedestrian', 'steps'}
STREETS = {'living_street', 'residential', 'service', 'unclassified', 'track'}
ALLOWED = {'yes', 'designated', 'permissive', 'official'}
DENIED = {'no', 'private', 'customers', 'destination', 'permit', 'delivery', 'agricultural',
          'forestry', 'use_sidepath', 'discouraged', 'military', 'residents'}
PASSABLE = {'no', 'entrance', 'bollard', 'block', 'kerb', 'cycle_barrier',
            'kissing_gate', 'swing_gate', 'stile', 'lift_gate', 'chain'}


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
    if highway in PEDESTRIAN or highway in STREETS:
        return True
    return highway in {'cycleway', 'tertiary', 'secondary', 'primary'} and tags.get('foot') in ALLOWED


def inside(bounds, xy):
    x, y = xy
    return bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3]


def distance(a, b):
    return math.hypot((a[0] - b[0]) * 62550, (a[1] - b[1]) * 111320)


class WalkNetwork(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.coords = {}
        self.edges = {}
        self.paths = []

    def node(self, node):
        xy = (node.location.lon, node.location.lat)
        if not inside(EXTENT, xy):
            return
        tags = node.tags
        if not walking_access(tags) or tags.get('locked') == 'yes' or tags.get('ford') == 'yes':
            return
        barrier = tags.get('barrier')
        if barrier and barrier not in PASSABLE and tags.get('foot') not in ALLOWED and tags.get('access') not in ALLOWED:
            return
        self.coords[node.id] = xy

    def way(self, way):
        tags = way.tags
        if not permits_way(tags):
            return
        nodes = [ref.ref for ref in way.nodes]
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
        if is_path and not is_bridge and not is_tunnel and tags.get('footway') not in ('sidewalk', 'crossing'):
            self.paths.append((way.id, nodes))


def main_component(edges):
    adj = defaultdict(list)
    for a, b in edges:
        adj[a].append(b)
        adj[b].append(a)
    unseen = set(adj)
    best = set()
    while unseen:
        seed = unseen.pop()
        queue = deque([seed])
        component = {seed}
        while queue:
            for n in adj[queue.popleft()]:
                if n in unseen:
                    unseen.remove(n)
                    component.add(n)
                    queue.append(n)
        if len(component) > len(best):
            best = component
    return best


def approaches(network, component):
    parks = json.loads((ROOT / 'assets/district-parks.json').read_text(encoding='utf-8'))
    outlines = next(row[3] for row in parks if row[1] == 'park-yauza-dolina-chermyanki/')
    park = Polygon(outlines[0])
    box = park.buffer(.001).bounds
    candidates = []
    for way_id, nodes in network.paths:
        # A single recorded pedestrian way must continue well inside and outside the
        # outline. A nearby road, isolated marker or path running along it is insufficient.
        if not all(n in component for n in nodes) or not any(inside(box, network.coords[n]) for n in nodes):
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


def build(source, output):
    with osmium.io.Reader(str(source)) as reader:
        timestamp = reader.header().get('osmosis_replication_timestamp')
    if not timestamp:
        raise ValueError('Missing OSM replication timestamp.')
    network = WalkNetwork()
    network.apply_file(str(source))
    component = main_component(network.edges)
    targets = approaches(network, component)
    ordered = sorted(component)
    index = {n: i for i, n in enumerate(ordered)}
    nodes = []
    for n in ordered:
        x, y = network.coords[n]
        nodes.extend([round((y - ORIGIN[0]) * 1e6), round((x - ORIGIN[1]) * 1e6)])
    edges = []
    for (a, b), flags in network.edges.items():
        if a in component:
            edges.extend([index[a], index[b], flags])
    data = dict(timestamp=timestamp, pilot=PILOT, origin=ORIGIN, nodes=nodes, edges=edges,
                targets=[[index[n], n, way] for n, way in targets])
    output.write_text(json.dumps(data, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{timestamp}: {len(ordered)} nodes, {len(edges)//3} edges, {len(targets)} park approaches.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path, default=ROOT / 'assets/atlas-walk.json')
    args = parser.parse_args()
    build(args.source, args.output)
