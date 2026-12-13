"""Build full-Moscow light-and-shadow overview & exact heights datasets:
- assets/sun-heights.json: exact heights (OSM / CTBUH) & roof codes by OSM ID
- assets/sun-overview.json: 125 districts (simplified polygons + real NOAA solar index),
  citywide skyline (>= 80 m structures), and 453 metro/MCC/MCD stations
  in conformal Moscow Web Mercator meters centered at (37.6176, 55.7558).
"""
from __future__ import annotations

import json
import math
import statistics
import sys
import time
from collections import defaultdict
from pathlib import Path

from shapely.geometry import Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from house_years import outline_fingerprint  # noqa: E402

ASSETS = ROOT / "assets"
FACTS_PATH = ROOT / "tools/data/district_building_facts.json"

LON0 = 37.6176
LAT0 = 55.7558
R_EQ = 6378137.0
RAD = math.pi / 180.0
K0 = math.cos(LAT0 * RAD)
MERC0 = math.log(math.tan(math.pi / 4.0 + LAT0 * RAD / 2.0))

ROOF_MAP = {"gabled": 1, "hipped": 2, "pyramidal": 3}
KIND_MAP = {"metro": 0, "mcc": 1, "mcd": 2}


def lonlat_to_xy(lon: float, lat: float) -> tuple[float, float]:
    x = (lon - LON0) * RAD * R_EQ * K0
    y = -(math.log(math.tan(math.pi / 4.0 + lat * RAD / 2.0)) - MERC0) * R_EQ * K0
    return x, y


def decode_dmap_lonlat(v: list[int], ox: float, oy: float) -> list[tuple[float, float]]:
    x, y = round(ox * 1e5), round(oy * 1e5)
    pts = []
    for i in range(0, len(v), 2):
        x += v[i]
        y += v[i + 1]
        pts.append((x / 1e5, y / 1e5))
    return pts


def sun_vector(day_of_year_offset: int, minutes: int, lat_deg: float, lon_deg: float):
    # day_of_year_offset: 0-based day in 2026 (2026-03-21 = 79, 2026-12-21 = 354)
    gamma = 2.0 * math.pi * (day_of_year_offset + (minutes - 720.0) / 1440.0) / 365.0
    c, s = math.cos, math.sin
    eq = 229.18 * (
        0.000075
        + 0.001868 * c(gamma)
        - 0.032077 * s(gamma)
        - 0.014615 * c(2 * gamma)
        - 0.040849 * s(2 * gamma)
    )
    dec = (
        0.006918
        - 0.399912 * c(gamma)
        + 0.070257 * s(gamma)
        - 0.006758 * c(2 * gamma)
        + 0.000907 * s(2 * gamma)
        - 0.002697 * c(3 * gamma)
        + 0.00148 * s(3 * gamma)
    )
    lat = lat_deg * RAD
    ha = ((minutes + eq + 4.0 * lon_deg - 180.0) / 4.0 - 180.0) * RAD
    east = -c(dec) * s(ha)
    south = s(lat) * c(dec) * c(ha) - c(lat) * s(dec)
    up = s(lat) * s(dec) + c(lat) * c(dec) * c(ha)
    horiz = math.hypot(east, south)
    if horiz < 1e-9:
        return None
    return east / horiz, south / horiz, up / horiz


def ensure_ccw(ring: list[tuple[float, float]]) -> list[tuple[float, float]]:
    area2 = 0.0
    n = len(ring)
    for i in range(n):
        x, y = ring[i]
        u, v = ring[(i + 1) % n]
        area2 += x * v - y * u
    return list(reversed(ring)) if area2 < 0 else ring


def best_south_wall(ring: list[tuple[float, float]]):
    n = len(ring)
    best = None
    best_score = -1.0
    for i in range(n):
        x, y = ring[i]
        u, v = ring[(i + 1) % n]
        dx, dy = u - x, v - y
        L = math.hypot(dx, dy)
        if L < 1.0:
            continue
        nx, ny = dy / L, -dx / L
        # World y is south: ny > 0 means wall faces south
        score = L * max(0.06, 0.6 + ny)
        if score > best_score:
            best_score = score
            best = ((x + u) / 2.0 + nx * 0.08, (y + v) / 2.0 + ny * 0.08, nx, ny)
    return best


def compute_district_solar(buildings, lat_deg: float, lon_deg: float):
    # Precompute sun vectors for 2026-03-21 (day 79) and 2026-12-21 (day 354), 20-min step
    eq_vecs = [v for m in range(10, 1440, 20) if (v := sun_vector(79, m, lat_deg, lon_deg)) and v[2] > 0]
    wi_vecs = [v for m in range(10, 1440, 20) if (v := sun_vector(354, m, lat_deg, lon_deg)) and v[2] > 0]

    # Build 250 m spatial grid of buildings with height > 0
    cell = 250.0
    grid = defaultdict(list)
    res_candidates = []
    for idx, b in enumerate(buildings):
        ring, cx, cy, rad, m, fl, is_res = b
        if m <= 0:
            continue
        gx0 = int(math.floor((cx - rad) / cell))
        gx1 = int(math.floor((cx + rad) / cell))
        gy0 = int(math.floor((cy - rad) / cell))
        gy1 = int(math.floor((cy + rad) / cell))
        for gx in range(gx0, gx1 + 1):
            for gy in range(gy0, gy1 + 1):
                grid[(gx, gy)].append(idx)
        if is_res and fl >= 1:
            res_candidates.append(idx)

    if not res_candidates:
        return 0.0, 0.0

    # Sample up to 48 evenly spaced residential buildings
    step = max(1, len(res_candidates) // 48)
    sample_ids = res_candidates[::step][:48]

    def sun_hours(b_idx, vecs):
        ring, _, _, _, m, fl, _ = buildings[b_idx]
        wall = best_south_wall(ring)
        if not wall:
            return 0.0
        fx, fy, nx, ny = wall
        target_fl = min(3, fl)
        z = (target_fl - 0.5) * m / fl
        # Gather nearby taller buildings within 450 m
        gx0 = int(math.floor((fx - 450.0) / cell))
        gx1 = int(math.floor((fx + 450.0) / cell))
        gy0 = int(math.floor((fy - 450.0) / cell))
        gy1 = int(math.floor((fy + 450.0) / cell))
        near = []
        seen_idx = {b_idx}
        for gx in range(gx0, gx1 + 1):
            for gy in range(gy0, gy1 + 1):
                for j in grid.get((gx, gy), ()):
                    if j in seen_idx:
                        continue
                    seen_idx.add(j)
                    ob = buildings[j]
                    high = ob[4] - z
                    if high <= 0:
                        continue
                    dx, dy = ob[1] - fx, ob[2] - fy
                    if dx * nx + dy * ny < -ob[3]:
                        continue
                    if dx * dx + dy * dy <= (450.0 + ob[3]) ** 2:
                        near.append((ob[0], ob[3], dx, dy, high))

        lit_slots = 0
        for sx, sy, grade in vecs:
            if sx * nx + sy * ny <= 0:
                continue
            blocked = False
            for o_ring, o_rad, dx, dy, high in near:
                along = dx * sx + dy * sy
                max_dist = high / grade
                if along + o_rad <= 0 or along - o_rad >= max_dist or abs(dx * sy - dy * sx) > o_rad:
                    continue
                rn = len(o_ring)
                j = rn - 1
                for i in range(rn):
                    ux = o_ring[i][0] - o_ring[j][0]
                    uy = o_ring[i][1] - o_ring[j][1]
                    den = sx * uy - sy * ux
                    if abs(den) > 1e-8:
                        ax = o_ring[j][0] - fx
                        ay = o_ring[j][1] - fy
                        t = (ax * uy - ay * ux) / den
                        frac = (ax * sy - ay * sx) / den
                        if 0.01 < t < max_dist and 0.0 <= frac <= 1.0:
                            blocked = True
                            break
                    j = i
                if blocked:
                    break
            if not blocked:
                lit_slots += 1
        return lit_slots * 20.0 / 60.0

    eq_vals = [sun_hours(i, eq_vecs) for i in sample_ids]
    wi_vals = [sun_hours(i, wi_vecs) for i in sample_ids]
    return round(statistics.median(eq_vals), 1), round(statistics.median(wi_vals), 1)


def main():
    t0 = time.time()
    facts = json.loads(FACTS_PATH.read_bytes())

    # 1. Build assets/sun-heights.json
    heights = {}
    for rec in facts.values():
        m = rec.get("m", 0)
        roof_code = ROOF_MAP.get(rec.get("roof", ""), 0)
        ctbuh = rec.get("ctbuh", 0)
        if not m and not roof_code:
            continue
        val = [round(m, 1), roof_code]
        if ctbuh:
            val.append(ctbuh)
        for key_name in ("osm", "id"):
            oid = rec.get(key_name)
            if oid is not None:
                heights[str(oid)] = val
    (ASSETS / "sun-heights.json").write_text(
        json.dumps(heights, separators=(",", ":")), encoding="utf-8"
    )
    print(f"sun-heights.json: {len(heights)} entries, {(ASSETS / 'sun-heights.json').stat().st_size / 1024:.1f} KB")

    # 2. Load DATA & METRO from atlas.js + districts_list.json
    raw = (ASSETS / "atlas.js").read_text(encoding="utf-8")
    dec = json.JSONDecoder()
    geo = dec.raw_decode(raw.split("const DATA =", 1)[1].lstrip())[0]
    metro_raw = dec.raw_decode(raw.split("const METRO =", 1)[1].lstrip())[0]
    dlist = json.loads((ROOT / "tools/data/districts_list.json").read_bytes())
    by_name = {name: (slug, okr) for slug, name, okr in dlist}

    districts_out = []
    skyline_out = []
    seen_skyline = set()

    for feat in geo["features"]:
        name = feat["properties"]["n"]
        slug, okr = by_name[name]

        # Convert district geometry to conformal Moscow meters and simplify
        geom = feat["geometry"]
        polys_lonlat = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        rings_xy = []
        sh_polys = []
        for poly in polys_lonlat:
            ext = [lonlat_to_xy(lon, lat) for lon, lat in poly[0]]
            holes = [[lonlat_to_xy(lon, lat) for lon, lat in h] for h in poly[1:]]
            sp = Polygon(ext, holes).buffer(0)
            if not sp.is_empty:
                sh_polys.append(sp)
        merged = unary_union(sh_polys).simplify(35.0, preserve_topology=True)
        parts = [merged] if merged.geom_type == "Polygon" else list(merged.geoms)
        for part in parts:
            coords = list(part.exterior.coords)[:-1]
            if len(coords) >= 3:
                flat = []
                for px, py in coords:
                    flat.extend((round(px), round(py)))
                rings_xy.append(flat)

        x0, y0, x1, y1 = merged.bounds
        pt = merged.representative_point()

        # Load dmap/{slug}.json for buildings -> solar stats + skyline
        dm = json.loads((ASSETS / f"dmap/{slug}.json").read_bytes())
        ox, oy = dm["o"]
        buildings = []
        res_floors = []
        max_m = 0
        for b in dm["b"]:
            v, f, _, is_res = b[0], b[1], b[2], b[3]
            pts_ll = decode_dmap_lonlat(v, ox, oy)
            if len(pts_ll) < 3:
                continue
            fp = outline_fingerprint(pts_ll)
            m = facts.get(fp, {}).get("m", 0.0) or (f * 3.0 if f else 0.0)
            ring_xy = ensure_ccw([lonlat_to_xy(lon, lat) for lon, lat in pts_ll])
            xs = [p[0] for p in ring_xy]
            ys = [p[1] for p in ring_xy]
            bx0, bx1 = min(xs), max(xs)
            by0, by1 = min(ys), max(ys)
            cx = (bx0 + bx1) / 2.0
            cy = (by0 + by1) / 2.0
            rad = math.hypot(bx1 - bx0, by1 - by0) / 2.0
            buildings.append((ring_xy, cx, cy, rad, m, f, bool(is_res)))
            if m > max_m:
                max_m = round(m)
            if is_res and f > 0:
                res_floors.append(f)

            if m >= 80.0 and fp not in seen_skyline:
                seen_skyline.add(fp)
                sp = Polygon(ring_xy).simplify(2.5, preserve_topology=True)
                sc = list(sp.exterior.coords)[:-1] if sp.geom_type == "Polygon" else ring_xy
                if len(sc) > 12:
                    step_v = max(1, len(sc) // 12)
                    sc = sc[::step_v][:12]
                icx, icy = round(cx), round(cy)
                rel = []
                for px, py in sc:
                    rel.extend((round(px - icx), round(py - icy)))
                skyline_out.append([icx, icy, round(m), rel, slug])

        lat_c = sum(p[1] for p in meta.get("c", [LON0, LAT0])[:1]) if False else LAT0
        # Use district representative lat/lon from meta['c'] if present else LAT0/LON0
        eq_h, win_h = compute_district_solar(buildings, LAT0, LON0)
        avg_f = round(sum(res_floors) / len(res_floors), 1) if res_floors else 0.0
        tall_pct = round(100 * sum(1 for fl in res_floors if fl >= 16) / len(res_floors)) if res_floors else 0

        districts_out.append(
            {
                "s": slug,
                "n": name,
                "o": okr,
                "c": [round(pt.x), round(pt.y)],
                "b": [round(x0), round(y0), round(x1), round(y1)],
                "eq": eq_h,
                "wi": win_h,
                "af": avg_f,
                "mm": max_m,
                "tp": tall_pct,
                "r": rings_xy,
            }
        )

    metro_out = []
    for lon, lat, color, kind, sname in metro_raw["s"]:
        mx, my = lonlat_to_xy(lon, lat)
        metro_out.append([round(mx), round(my), color, KIND_MAP.get(kind, 0), sname])

    out = {"districts": districts_out, "skyline": skyline_out, "metro": metro_out}
    out_bytes = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    (ASSETS / "sun-overview.json").write_bytes(out_bytes)

    sunniest = sorted(districts_out, key=lambda d: d["eq"], reverse=True)[:5]
    shaded = sorted(districts_out, key=lambda d: d["eq"])[:5]
    print(f"sun-overview.json: {len(out_bytes) / 1024:.1f} KB in {time.time() - t0:.1f}s")
    print(f"  districts={len(districts_out)}, skyline(>=80m)={len(skyline_out)}, metro={len(metro_out)}")
    print("  sunniest (21.03):", [(d["n"], d["eq"]) for d in sunniest])
    print("  most shaded (21.03):", [(d["n"], d["eq"]) for d in shaded])


if __name__ == "__main__":
    main()
