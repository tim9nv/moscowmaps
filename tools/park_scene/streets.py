"""Rebuild park street context from Atlas's local OpenStreetMap extracts.

Run with Python 3.11+. Coordinates in metres relative to each park, north up.
"""
import base64
import gzip
import json
import math
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
CATALOG = SITE / "parks/catalog"


def street_lines():
    for path in sorted((SITE / "assets/district-streets").glob("*.json")):
        for rank, name, line in json.loads(path.read_text(encoding="utf-8-sig")):
            if not name or len(line) < 2:
                continue
            xs, ys = zip(*line)
            yield min(xs), max(xs), min(ys), max(ys), rank, name, line


def clipped(line, bounds):
    """Clip segments, splitting roads that leave and reenter the viewport."""
    run = []
    for (x, y), (x1, y1) in zip(line, line[1:]):
        lo, hi = 0, 1
        dx, dy = x1 - x, y1 - y
        for start, delta, (lower, upper) in zip((x, y), (dx, dy), bounds):
            if not delta:
                if not lower <= start <= upper:
                    hi = -1
                    break
                continue
            s, t = (lower - start) / delta, (upper - start) / delta
            lo, hi = max(lo, min(s, t)), min(hi, max(s, t))
        if lo < hi:
            a = round(x + lo * dx), round(y + lo * dy)
            b = round(x + hi * dx), round(y + hi * dy)
            if a == b:
                continue
            if run and run[-1] != a:
                yield run
                run = []
            if not run:
                run.append(a)
            run.append(b)
    if run:
        yield run


def distance(point, a, b):
    x, y = point[0] - a[0], point[1] - a[1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = min(1, max(0, (x * dx + y * dy) / (dx * dx + dy * dy or 1)))
    return math.hypot(x - t * dx, y - t * dy)


def simplify(line, tolerance):
    if len(line) <= 2:
        return line
    dist, i = max((distance(pt, line[0], line[-1]), i)
                  for i, pt in enumerate(line[1:-1], 1))
    if dist <= tolerance:
        return [line[0], line[-1]]
    return simplify(line[:i + 1], tolerance)[:-1] + simplify(line[i:], tolerance)


def local_roads(park, outline, roads):
    lng, lat = park["center"]
    factor = 111320 * math.cos(math.radians(lat))

    def project(p):
        return (p[0] - lng) * factor, (lat - p[1]) * 111250

    vertices = [project(xy) for ring in outline for xy in ring]
    if not vertices:
        return []
    xs, ys = zip(*vertices)
    span = max(max(xs) - min(xs), max(ys) - min(ys))
    bounds = [(min(c) - 500, max(c) + 500) for c in (xs, ys)]
    west, east = [lng + v / factor for v in bounds[0]]
    north, south = [lat - v / 111250 for v in bounds[1]]
    # Sample the boundary at a regular interval, even along long straight edges.
    samples = [(0, 0)]
    for ring in outline:
        pts = [project(xy) for xy in ring]
        for a, b in zip(pts, pts[1:] + pts[:1]):
            n = math.ceil(math.dist(a, b) / 75)
            for i in range(n):
                samples.append((a[0] + (b[0] - a[0]) * i / n,
                                a[1] + (b[1] - a[1]) * i / n))
    buckets = defaultdict(list)
    for a, b in samples:
        buckets[math.floor(a / 250), math.floor(b / 250)].append((a, b))

    def nearest(line):
        best = 501
        for a, b in zip(line, line[1:]):
            left, right = sorted((a[0], b[0]))
            top, bottom = sorted((a[1], b[1]))
            for col in range(math.floor((left - best) / 250), math.floor((right + best) / 250) + 1):
                for row in range(math.floor((top - best) / 250), math.floor((bottom + best) / 250) + 1):
                    for point in buckets.get((col, row), ()):
                        best = min(best, distance(point, a, b))
                        if best < 12:
                            return best
        return best

    sections = defaultdict(list)
    scores = {}
    seen = set()
    for x1, x2, y1, y2, rank, name, road in roads:
        if x1 > east or x2 < west or y1 > north or y2 < south:
            continue
        for part in clipped([project(xy) for xy in road], bounds):
            pts = simplify(part, min(7, max(2, span / 550)))
            length = sum(map(math.dist, pts, pts[1:]))
            if length < 10:
                continue
            key = min(tuple(pts), tuple(reversed(pts)))
            if key in seen:
                continue
            seen.add(key)
            proximity = nearest(pts)
            if proximity > 500 or (rank == 4 and proximity > 210):
                continue
            score = proximity + (0, 0, 20, 85, 180)[rank] - min(length, 600) * 0.1
            scores[name] = min(score, scores.get(name, math.inf))
            sections[name].append((length, pts))
    result = []
    for name in sorted(scores, key=lambda x: (scores[x], x))[:12]:
        for _, pts in sorted(sections[name], reverse=True):
            result.append([name, pts])
    return result
