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
MAX_INSIDE = 160
MAX_OUTSIDE = 85
RADIUS = 450
CELL = 0.005
ROOF_CODE = {"gabled": "g", "hipped": "h", "pyramidal": "p", "dome": "d"}
FACTS = {
    key: (rec.get("m", 0), ROOF_CODE.get(rec.get("roof", ""), ""))
    for key, rec in json.loads((SITE / "tools/data/district_building_facts.json").read_bytes()).items()
    if "m" in rec or "roof" in rec
}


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
    best_by_key = {}
    for col in cols:
        for row in rows:
            for ox, oy, deltas, floors in cells.get((col, row), ()):
                a, b = ox, oy
                poly = []
                ring = []
                for i in range(0, len(deltas), 2):
                    a += deltas[i]
                    b += deltas[i + 1]
                    ring.append((a / 1e5, b / 1e5))
                    pt = round((a / 100000 - lng) * factor), round((lat - b / 100000) * 111250)
                    if not poly or pt != poly[-1]:
                        poly.append(pt)
                if len(poly) > 1 and poly[0] == poly[-1]:
                    poly.pop()
                if len(poly) < 3:
                    continue
                poly_area = area(poly)
                if poly_area < 55:
                    continue
                xx, yy = zip(*poly)
                x, y = (min(xx) + max(xx)) / 2, (min(yy) + max(yy)) / 2
                key = (round(x / 4), round(y / 4), round(poly_area / 25))
                inside = False
                dist = RADIUS + 1
                for e1, e2 in edges:
                    if (e1[1] > y) != (e2[1] > y) and x < e1[0] + (e2[0] - e1[0]) * (y - e1[1]) / (e2[1] - e1[1]):
                        inside = not inside
                    if (e1[0] < x - dist and e2[0] < x - dist or e1[0] > x + dist and e2[0] > x + dist
                            or e1[1] < y - dist and e2[1] < y - dist or e1[1] > y + dist and e2[1] > y + dist):
                        continue
                    dist = min(dist, segment_dist(x, y, e1, e2))
                if not inside and dist > RADIUS:
                    continue
                height, roof = FACTS.get(outline_fingerprint(ring), (0, ""))
                quality = (height > 0, floors, bool(roof), len(poly))
                prev = best_by_key.get(key)
                if prev is None or quality > prev[0]:
                    prev_in = prev[1] if prev else False
                    best_by_key[key] = (quality, prev_in or inside, dist, floors, poly, poly_area, height, roof)

    inside_items = []
    outside_items = []
    for _, is_inside, dist, floors, poly, poly_area, height, roof in best_by_key.values():
        if is_inside:
            priority = -(poly_area + floors * 45 + (300 if height else 0))
            inside_items.append((priority, -floors, -height, floors, poly, height, roof))
        else:
            relevance = min(110, math.sqrt(poly_area) * 1.3) + min(60, floors * 5)
            outside_items.append((dist - relevance, floors, poly, height, roof))

    result = []
    cnt_in = 0
    for _, _, _, floors, poly, height, roof in sorted(inside_items):
        pts = simplify(poly)
        if not pts:
            continue
        h_val = round(height, 1) if height else 0
        if roof:
            result.append([floors, pts, h_val, 1, roof])
        else:
            result.append([floors, pts, h_val, 1])
        cnt_in += 1
        if cnt_in == MAX_INSIDE:
            break

    cnt_out = 0
    for _, floors, poly, height, roof in sorted(outside_items):
        pts = simplify(poly)
        if not pts:
            continue
        h_val = round(height, 1) if height else 0
        if roof:
            result.append([floors, pts, h_val, 0, roof])
        elif h_val:
            result.append([floors, pts, h_val])
        else:
            result.append([floors, pts])
        cnt_out += 1
        if cnt_out == MAX_OUTSIDE:
            break
    return result
