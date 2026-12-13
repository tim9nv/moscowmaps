"""Enrich missing building construction years from verified sources:
1. GIS ZhKH (../reports/gis-moscow.json) via sorted-word address + coordinate validation & point-in-polygon.
2. Wikidata (P571 / P1619 via wbgetentities API) for OSM buildings with wikidata=Q... tags.
3. Fresh OpenStreetMap (../reports/moscow-20261213.osm.pbf) direct tags & building:part overlap.

Never overwrites existing non-zero years in assets/house-map or assets/dmap.
"""
from __future__ import annotations

import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import osmium
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from house_years import osm_year  # noqa: E402
from reconcile_house_years import address_key  # noqa: E402

REPORTS = ROOT.parent / "reports"
HM_DIR = ROOT / "assets/house-map"
DMAP_DIR = ROOT / "assets/dmap"
WD_CACHE_PATH = ROOT / "tools/data/wikidata_building_years.json"
ENRICHED_OUT = ROOT / "tools/data/enriched_years.json"

X, Y = 62649.0, 110540.0


def to_float(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse_gis_addr(a: str):
    s = re.sub(r"^г\.?\s*Москва,\s*", "", str(a or "").strip())
    m_zel = re.match(r"^г\.?\s*Зеленоград,\s*(?:к\.?|корп\.?|корпус|д\.?)\s*(.+)$", s, re.I)
    if m_zel:
        return address_key("Зеленоград", m_zel.group(1))
    parts = [p.strip() for p in s.split(",") if p.strip()]
    house_idx = None
    for idx, p in enumerate(parts):
        if re.match(r"^(?:д\.?|дом|вл\.?|владение|к\.?|корп\.?|корпус)\s*\d", p, re.I):
            house_idx = idx
            break
    if house_idx is None or house_idx == 0:
        return None
    street = parts[house_idx - 1]
    num = " ".join(parts[house_idx:])
    street = re.sub(r"\bпр-кт\b", "проспект", street)
    street = re.sub(r"\bпр-д\b", "проезд", street)
    street = re.sub(r"\bб-р\b", "бульвар", street)
    street = re.sub(r"\bш\.\b", "шоссе", street)
    street = re.sub(r"\bнаб\.?\b", "набережная", street)
    street = re.sub(r"\bпер\.?\b", "переулок", street)
    street = re.sub(r"\bпл\.?\b", "площадь", street)
    return address_key(street, num)


def sort_key(k):
    kind, street, num = k
    return (kind, " ".join(sorted(street.split())), num)


def sort_key_nokind(k):
    _, street, num = k
    return (" ".join(sorted(street.split())), num)


def decode_hm_ring(ring):
    x = y = 0
    pts = []
    for i in range(0, len(ring), 2):
        x += ring[i]
        y += ring[i + 1]
        pts.append((x / 1e5, y / 1e5))
    return pts


def decode_dmap_ring(ring, ox, oy):
    x, y = round(ox * 1e5), round(oy * 1e5)
    pts = []
    for i in range(0, len(ring), 2):
        x += ring[i]
        y += ring[i + 1]
        pts.append((x / 1e5, y / 1e5))
    return pts


def load_gis():
    gm = json.loads((REPORTS / "gis-moscow.json").read_bytes())
    gis_sk = defaultdict(list)
    gis_nk = defaultdict(list)
    gis_pts = []
    for rec in gm:
        if rec.get("Q", "") == "Снос":
            continue
        ys = str(rec.get("S") or "")
        yr = str(rec.get("R") or "")
        y_s = int(ys) if re.fullmatch(r"\d{4}", ys) and 1600 <= int(ys) <= 2026 else 0
        y_r = int(yr) if re.fullmatch(r"\d{4}", yr) and 1600 <= int(yr) <= 2026 else 0
        y = y_s if (y_s and y_r and abs(y_s - y_r) > 5) else (y_s or y_r)
        if not y:
            continue
        lat = to_float(rec.get("H"))
        lon = to_float(rec.get("I"))
        if lat is None or lon is None or not (54.8 <= lat <= 56.5) or not (36.5 <= lon <= 38.5):
            lat = lon = None
        k = parse_gis_addr(rec.get("A", ""))
        item = (y, lat, lon, k)
        if k:
            gis_sk[sort_key(k)].append(item)
            gis_nk[sort_key_nokind(k)].append(item)
        if lat is not None and lon is not None and rec.get("J") == "Точные координаты":
            gis_pts.append(item)
    tree = STRtree([Point(it[2] * X, it[1] * Y) for it in gis_pts])
    return gis_sk, gis_nk, gis_pts, tree


def extract_wikidata_year(entity: dict) -> int | None:
    claims = entity.get("claims", {})
    for prop in ("P571", "P1619"):
        stmts = claims.get(prop, [])
        if not stmts:
            continue
        pref_years = []
        norm_years = []
        for st in stmts:
            rank = st.get("rank", "normal")
            if rank == "deprecated":
                continue
            dv = st.get("mainsnak", {}).get("datavalue", {}).get("value", {})
            if not isinstance(dv, dict):
                continue
            prec = dv.get("precision", 0)
            t = dv.get("time", "")
            m = re.match(r"^[+-]?(\d{4})-", t)
            if prec >= 9 and m:
                yr = int(m.group(1))
                if 1400 <= yr <= 2026:
                    if rank == "preferred":
                        pref_years.append(yr)
                    else:
                        norm_years.append(yr)
        chosen = pref_years if pref_years else norm_years
        if chosen and max(chosen) - min(chosen) <= 3:
            return max(chosen)
    return None


def fetch_wikidata_years(qids: set[str]) -> dict[str, int]:
    cache: dict[str, int] = {}
    if WD_CACHE_PATH.exists():
        cache = json.loads(WD_CACHE_PATH.read_text(encoding="utf-8"))
    missing = sorted(q for q in qids if q not in cache)
    if missing:
        print(f"Fetching {len(missing)} Wikidata Q-IDs in batches of 50...", flush=True)
        for i in range(0, len(missing), 50):
            batch = missing[i : i + 50]
            url = (
                "https://www.wikidata.org/w/api.php?action=wbgetentities&ids="
                + urllib.parse.quote("|".join(batch))
                + "&props=claims&format=json"
            )
            req = urllib.request.Request(url, headers={"User-Agent": "MskAtlas/1.0 (https://www.mskatlas.ru)"})
            try:
                with urllib.request.urlopen(req, timeout=15) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                entities = data.get("entities", {})
                for q in batch:
                    yr = extract_wikidata_year(entities.get(q, {}))
                    cache[q] = yr or 0
            except Exception as exc:
                print(f"  Wikidata batch {i} error: {exc}", flush=True)
            time.sleep(0.15)
        WD_CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    return {q: y for q, y in cache.items() if y}


def scan_osm(undated_ids: set[str]):
    osm_wd: dict[str, str] = {}
    osm_direct_yr: dict[str, int] = {}
    part_polys = []
    part_years = []

    class Handler(osmium.SimpleHandler):
        def area(self, a):
            t = a.tags
            oid = str(a.id)
            if oid in undated_ids:
                wd = t.get("wikidata", "")
                m_wd = re.fullmatch(r"Q\d+", wd.strip())
                if m_wd:
                    osm_wd[oid] = m_wd.group(0)
                yr = osm_year(t)
                if yr:
                    osm_direct_yr[oid] = yr
            bp = t.get("building:part")
            if bp and bp not in ("no", "construction", "demolished", "proposed", "ruins"):
                yr = osm_year(t)
                if yr:
                    try:
                        ring = [(n.lon * X, n.lat * Y) for n in next(iter(a.outer_rings()))]
                    except Exception:
                        return
                    if len(ring) >= 3:
                        poly = Polygon(ring).buffer(0)
                        if not poly.is_empty and poly.area > 0:
                            part_polys.append(poly)
                            part_years.append(yr)

    Handler().apply_file(str(REPORTS / "moscow-20261213.osm.pbf"), locations=True)
    part_tree = STRtree(part_polys) if part_polys else None
    return osm_wd, osm_direct_yr, part_polys, part_years, part_tree


def main():
    print("Loading GIS ZhKH...", flush=True)
    gis_sk, gis_nk, gis_pts, gis_tree = load_gis()

    # Load all unique house-map buildings first
    tile_paths = sorted(HM_DIR.glob("t*.json"))
    hm_rows: dict[str, list] = {}
    for p in tile_paths:
        for r in json.loads(p.read_bytes()):
            if r[0] not in hm_rows:
                hm_rows[r[0]] = r

    undated_ids = {oid for oid, r in hm_rows.items() if not r[2]}
    print(f"House-map unique: {len(hm_rows)}, undated: {len(undated_ids)}", flush=True)

    print("Scanning OSM PBF for Wikidata, new tags, and building:part years...", flush=True)
    osm_wd, osm_direct_yr, part_polys, part_years, part_tree = scan_osm(undated_ids)
    print(f"  OSM wikidata candidates={len(osm_wd)}, direct_yr={len(osm_direct_yr)}, dated_parts={len(part_polys)}", flush=True)

    wd_years = fetch_wikidata_years(set(osm_wd.values()))
    print(f"  Wikidata resolved years: {len(wd_years)}", flush=True)

    updates: dict[str, tuple[int, object]] = {}
    stats = Counter()
    hm_polys = []
    hm_meta = []

    for oid, r in hm_rows.items():
        outer = decode_hm_ring(r[1][0][0])
        if len(outer) < 3:
            continue
        poly = Polygon([(u * X, v * Y) for u, v in outer]).buffer(0)
        if poly.is_empty or poly.area <= 0:
            continue
        cx = sum(u for u, _ in outer) / len(outer)
        cy = sum(v for _, v in outer) / len(outer)

        if r[2]:
            hm_polys.append(poly)
            hm_meta.append((oid, r[2], r[4]))
            continue

        new_y = 0
        new_cit: object = 0

        # Tier 1 & 2: GIS address + distance validation
        sk_ys = set()
        nk_ys = set()
        addr_keys = []
        for st, num in r[5]:
            k = address_key(st, num)
            if not k:
                continue
            addr_keys.append(k)
            for it in gis_sk.get(sort_key(k), ()):
                if it[1] is None or math.hypot((it[2] - cx) * X, (it[1] - cy) * Y) <= 120:
                    sk_ys.add(it[0])
            for it in gis_nk.get(sort_key_nokind(k), ()):
                if it[1] is not None and math.hypot((it[2] - cx) * X, (it[1] - cy) * Y) <= 80:
                    nk_ys.add(it[0])

        if len(sk_ys) == 1:
            new_y, new_cit = next(iter(sk_ys)), "gis"
            stats["gis_sorted_addr"] += 1
        elif len(nk_ys) == 1:
            new_y, new_cit = next(iter(nk_ys)), "gis"
            stats["gis_nokind_addr"] += 1
        else:
            # Tier 3: GIS exact point-in-polygon
            in_hits = gis_tree.query(poly, predicate="contains")
            in_ys = {gis_pts[i][0] for i in in_hits}
            if len(in_ys) == 1:
                new_y, new_cit = next(iter(in_ys)), "gis"
                stats["gis_poly_in"] += 1
            elif r[3] >= 3:
                near_hits = gis_tree.query(poly.buffer(12), predicate="contains")
                near_ys = {gis_pts[i][0] for i in near_hits}
                if len(near_ys) == 1:
                    new_y, new_cit = next(iter(near_ys)), "gis"
                    stats["gis_poly_12m"] += 1

        # Source B: Wikidata P571/P1619
        if not new_y and oid in osm_wd:
            qid = osm_wd[oid]
            if qid in wd_years:
                new_y, new_cit = wd_years[qid], f"wd:{qid}"
                stats["wikidata"] += 1

        # Source C: Fresh OSM direct tag or building:part overlap
        if not new_y and oid in osm_direct_yr:
            new_y, new_cit = osm_direct_yr[oid], 0
            stats["osm_direct"] += 1
        if not new_y and part_tree is not None:
            phits = part_tree.query(poly, predicate="intersects")
            pys = []
            for idx in phits:
                part = part_polys[idx]
                if poly.intersection(part).area >= 0.5 * part.area:
                    pys.append(part_years[idx])
            if pys and max(pys) - min(pys) <= 3:
                new_y, new_cit = max(pys), 0
                stats["osm_part"] += 1

        if new_y:
            updates[oid] = (new_y, new_cit)
            hm_polys.append(poly)
            hm_meta.append((oid, new_y, new_cit))

    print(f"House-map enrichment stats: {dict(stats)} (total +{len(updates)})", flush=True)

    # Write updated house-map tiles
    changed_tiles = 0
    for p in tile_paths:
        rows = json.loads(p.read_bytes())
        changed = False
        for r in rows:
            if not r[2] and r[0] in updates:
                r[2], r[4] = updates[r[0]]
                changed = True
        if changed:
            p.write_bytes(json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
            changed_tiles += 1
    print(f"Updated {changed_tiles} house-map tiles.", flush=True)

    # Sync enriched years into assets/dmap/*.json (IoU >= 0.72 + GIS spatial fallback)
    hm_tree = STRtree(hm_polys)
    dmap_stats = Counter()
    for p in sorted(DMAP_DIR.glob("*.json")):
        dm = json.loads(p.read_bytes())
        ox, oy = dm["o"]
        changed = False
        for b in dm["b"]:
            if b[2]:
                continue
            pts = decode_dmap_ring(b[0], ox, oy)
            if len(pts) < 3:
                continue
            poly = Polygon([(u * X, v * Y) for u, v in pts]).buffer(0)
            if poly.is_empty or poly.area <= 0:
                continue
            best_iou, best_meta = 0.0, None
            for idx in hm_tree.query(poly, predicate="intersects"):
                other = hm_polys[idx]
                inter = poly.intersection(other).area
                iou = inter / (poly.area + other.area - inter)
                if iou > best_iou:
                    best_iou, best_meta = iou, hm_meta[idx]
            new_y = 0
            new_cit: object = 0
            if best_iou >= 0.72 and best_meta is not None:
                _, new_y, new_cit = best_meta
                dmap_stats["from_hm_iou"] += 1
            elif b[3]:
                in_ys = {gis_pts[i][0] for i in gis_tree.query(poly, predicate="contains")}
                if len(in_ys) == 1:
                    new_y, new_cit = next(iter(in_ys)), "gis"
                    dmap_stats["from_gis_in"] += 1
                elif b[1] >= 3:
                    near_ys = {gis_pts[i][0] for i in gis_tree.query(poly.buffer(12), predicate="contains")}
                    if len(near_ys) == 1:
                        new_y, new_cit = next(iter(near_ys)), "gis"
                        dmap_stats["from_gis_12m"] += 1
            if new_y:
                b[2] = new_y
                if new_cit:
                    b[5:] = [new_cit]
                changed = True
        if changed:
            dmap_stats["districts"] += 1
            p.write_bytes(json.dumps(dm, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

    print(f"Updated dmap: {dict(dmap_stats)}", flush=True)

    # Save enriched_years.json for extract_house_age.py
    enriched_map = {oid: [yr, cit] for oid, (yr, cit) in updates.items()}
    ENRICHED_OUT.write_text(json.dumps(enriched_map, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Compute final unique counts
    final_total = len(hm_rows)
    final_dated = sum(1 for oid, r in hm_rows.items() if r[2] or oid in updates)
    final_old_dated = sum(1 for oid, r in hm_rows.items() if r[6] < 125 and (r[2] or oid in updates))
    print(f"FINAL house-map dated: {final_dated}/{final_total} (Old Moscow: {final_old_dated})", flush=True)


if __name__ == "__main__":
    main()
