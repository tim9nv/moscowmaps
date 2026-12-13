"""Rebuild nearby buildings from the Atlas OpenStreetMap district extracts.

Python 3.11+, no third-party packages. X east, Y south, units metres.
Each item is [building:levels or 0, unclosed exterior ring]. Zero means
unknown: draw a footprint, not an estimated height.
"""
import base64
import gzip
import json
import math
from collections import defaultdict
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from house_years import outline_fingerprint

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
CATALOG = SITE / "parks/catalog"
MAX_BUILDINGS = 55
RADIUS = 500
CELL = 0.005
HEIGHTS={key:rec['m'] for key,rec in json.loads((SITE/'tools/data/district_building_facts.json').read_bytes()).items() if 'm' in rec}


def load_buildings():
    """Keep delta rings in the city index. Decode only nearby footprints."""
    cells = defaultdict(list)
    for path in sorted((SITE / "assets/dmap").glob("*.json")):
        district = json.loads(path.read_text(encoding="utf-8-sig"))
        ox, oy = [round(s * 100000) for s in district["o"]]
        for ring, floors, *_ in district["b"]:
            if len(ring) < 6:
                continue
            x, y = ox + ring[0], oy + ring[1]
            key = math.floor(x / 100000 / CELL), math.floor(y / 100000 / CELL)
            cells[key].append((ox, oy, ring, floors))
    return cells


def cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])


def area(poly):
    return abs(sum(a[0] * b[1] - a[1] * b[0] for a, b in zip(poly, poly[1:] + poly[:1]))) / 2


def segment_dist(x, y, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    px, py = x - a[0], y - a[1]
    t = min(1, max(0, (px * dx + py * dy) / (dx * dx + dy * dy or 1)))
    return math.hypot(px - t * dx, py - t * dy)


def simplify(poly):
    """Preserve corners, rejecting shapes that cross themselves after reduction."""
    pts = poly[:]
    while len(pts) > 3:
        before = len(pts)
        i = 0
        while i < len(pts) and len(pts) > 3:
            if segment_dist(*pts[i], pts[i - 1], pts[(i + 1) % len(pts)]) <= 1.65:
                del pts[i]
            else:
                i += 1
        if before == len(pts):
            break
    if not 0.88 <= area(pts) / area(poly) <= 1.12:
        pts = poly
    if len(set(pts)) != len(pts):
        return []
    edges = list(zip(pts, pts[1:] + pts[:1]))
    for i, (a, b) in enumerate(edges):
        for c, d in edges[i + 2:]:
            if a == d:
                continue
            if cross(a, b, c) * cross(a, b, d) < 0 and cross(c, d, a) * cross(c, d, b) < 0:
                return []
    return pts


def near_park(park, outline, cells):
    lng, lat = park["center"]
    factor = 111320 * math.cos(math.radians(lat))
    vertices = [xy for ring in outline for xy in ring]
    if not vertices:
        return []
    xs, ys = zip(*vertices)
    margin = RADIUS + 200
    cols = range(math.floor((min(xs) - margin / factor) / CELL),
                 math.floor((max(xs) + margin / factor) / CELL) + 1)
    rows = range(math.floor((min(ys) - margin / 111250) / CELL),
                 math.floor((max(ys) + margin / 111250) / CELL) + 1)
    edges = []
    for ring in outline:
        points = [((x - lng) * factor, (lat - y) * 111250) for x, y in ring]
        edges.extend(zip(points, points[1:] + points[:1]))
    ranked = []
    seen = set()
    for col in cols:
        for row in rows:
            for ox, oy, deltas, floors in cells.get((col, row), ()):
                a, b = ox, oy
                poly = []
                ring = []
                for i in range(0, len(deltas), 2):
                    a += deltas[i]
                    b += deltas[i + 1]
                    ring.append((a/1e5,b/1e5))
                    pt = round((a / 100000 - lng) * factor), round((lat - b / 100000) * 111250)
                    if not poly or pt != poly[-1]:
                        poly.append(pt)
                if poly[0] == poly[-1]:
                    poly.pop()
                if len(poly) < 3 or area(poly) < 55:
                    continue
                key = tuple(sorted(poly))
                if key in seen:
                    continue
                seen.add(key)
                xx, yy = zip(*poly)
                x, y = (min(xx) + max(xx)) / 2, (min(yy) + max(yy)) / 2
                inside = False
                dist = RADIUS + 1
                for a, b in edges:
                    if (a[1] > y) != (b[1] > y) and x < a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]):
                        inside = not inside
                    if (a[0] < x - dist and b[0] < x - dist or a[0] > x + dist and b[0] > x + dist
                            or a[1] < y - dist and b[1] < y - dist or a[1] > y + dist and b[1] > y + dist):
                        continue
                    dist = min(dist, segment_dist(x, y, a, b))
                if not inside and dist > RADIUS:
                    continue
                # Inside first. Outside, prioritise both nearness and prominence.
                relevance = min(110, math.sqrt(area(poly)) * 1.3) + min(60, floors * 5)
                score = (0 if inside else dist) - relevance
                ranked.append((not inside, score, floors, poly, HEIGHTS.get(outline_fingerprint(ring),0)))
    result = []
    for _, _, floors, poly, height in sorted(ranked):
        pts = simplify(poly)
        if pts:
            result.append([floors, pts, height] if height else [floors, pts])
        if len(result) == MAX_BUILDINGS:
            break
    return result
