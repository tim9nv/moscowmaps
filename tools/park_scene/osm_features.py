"""Extract real-world 3D park features from OSM PBF for all 373 Moscow parks:
- Open-air features (fountains, ferris wheels, gazebos) with exact local coords & radius_m
- Architectural building style tags (churches 'o', domed 'd', spired 's', palaces 'c')
- Woodland / forest polygons ('woods') for Apple Maps-style meadow vs forest contrast

Run: py -3 tools/park_scene/osm_features.py
"""
from __future__ import annotations

import base64
import gzip
import json
import math
import re
from collections import defaultdict
from pathlib import Path

import osmium
from shapely import Polygon, STRtree, from_wkb, make_valid, union_all
from shapely.affinity import affine_transform

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
CATALOG = SITE / "parks" / "catalog"
DEFAULT_PBF = SITE.parent / "reports" / "moscow-20261213.osm.pbf"

RE_SPIRE = re.compile(r"павильон\s*№\s*1\b|центральный.*павильон|северный речной вокзал", re.I)
RE_DOME = re.compile(r"космос|стеклянная кора|концертный зал.*зарядье|музей победы", re.I)
RE_PALACE = re.compile(r"большой.*дворец|хлебный дом|дворец.*алексея михайловича|дворец.*кусково|оперный дом|малый дворец", re.I)


def parts(geom, kind: str):
    if geom.is_empty:
        return
    if geom.geom_type == kind:
        yield geom
    elif hasattr(geom, "geoms"):
        for g in geom.geoms:
            yield from parts(g, kind)


class FeatureScan(osmium.SimpleHandler):
    def __init__(self, park_polys):
        super().__init__()
        self.tree = STRtree(park_polys)
        self.park_polys = park_polys
        self.factory = osmium.geom.WKBFactory()
        self.lm_raw = defaultdict(list)     # idx -> [(lon, lat, type, r_m)]
        self.bstyle_raw = defaultdict(list) # idx -> [(lon, lat, code)]
        self.woods = []                     # [Polygon]

    def node(self, n):
        if not n.location.valid() or not len(n.tags):
            return
        t = dict(n.tags)
        is_fount = t.get("amenity") == "fountain" or t.get("man_made") == "fountain"
        is_gaz = t.get("amenity") == "gazebo"
        if not (is_fount or is_gaz):
            return
        from shapely.geometry import Point
        pt = Point(n.lon, n.lat)
        for idx in self.tree.query(pt, predicate="intersects"):
            self.lm_raw[int(idx)].append((n.lon, n.lat, "fountain" if is_fount else "gazebo", 3.5))

    def way(self, w):
        if len(w.nodes) < 3 or not len(w.tags):
            return
        t = dict(w.tags)
        if t.get("attraction") == "big_wheel" and all(n.location.valid() for n in w.nodes):
            pts = [(n.lon, n.lat) for n in w.nodes]
            if len(pts) >= 3:
                xs, ys = zip(*pts)
                cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
                from shapely.geometry import Point
                pt = Point(cx, cy)
                r_m = max(12.0, min(45.0, max((max(xs) - min(xs)) * 62600, (max(ys) - min(ys)) * 111250) / 2))
                for idx in self.tree.query(pt, predicate="intersects"):
                    self.lm_raw[int(idx)].append((cx, cy, "wheel", r_m))

    def area(self, a):
        if not len(a.tags):
            return
        t = dict(a.tags)
        natural = t.get("natural", "")
        landuse = t.get("landuse", "")
        if natural == "wood" or landuse == "forest":
            try:
                g = make_valid(from_wkb(bytes.fromhex(self.factory.create_multipolygon(a))))
            except Exception:
                return
            if not g.is_empty and len(self.tree.query(g, predicate="intersects")):
                self.woods.extend(parts(g, "Polygon"))
            return

        is_fount = t.get("amenity") == "fountain" or t.get("man_made") == "fountain"
        is_wheel = t.get("attraction") == "big_wheel"
        is_gaz = t.get("amenity") == "gazebo" or t.get("building") == "gazebo"
        bldg = t.get("building", "")
        rshape = t.get("roof:shape", "")
        name = t.get("name", "")

        bcode = ""
        if bldg in ("church", "cathedral", "chapel") or rshape == "onion":
            bcode = "o"
        elif bldg and (bldg == "palace" or RE_PALACE.search(name)):
            bcode = "c"
        elif bldg and RE_SPIRE.search(name):
            bcode = "s"
        elif bldg and (rshape == "dome" or RE_DOME.search(name)):
            bcode = "d"

        if not (is_fount or is_wheel or is_gaz or bcode):
            return
        try:
            g = make_valid(from_wkb(bytes.fromhex(self.factory.create_multipolygon(a))))
        except Exception:
            return
        if g.is_empty:
            return
        c = g.representative_point()
        rad_m = math.sqrt(g.area * 6964000000.0 / math.pi)
        for idx in self.tree.query(c, predicate="intersects"):
            i = int(idx)
            if is_fount:
                self.lm_raw[i].append((c.x, c.y, "fountain", round(max(2.5, min(42.0, rad_m)), 1)))
            elif is_wheel:
                self.lm_raw[i].append((c.x, c.y, "wheel", round(max(12.0, min(45.0, rad_m)), 1)))
            elif is_gaz:
                self.lm_raw[i].append((c.x, c.y, "gazebo", round(max(2.5, min(10.0, rad_m)), 1)))
            if bcode:
                self.bstyle_raw[i].append((c.x, c.y, bcode))


def main():
    assert DEFAULT_PBF.exists(), f"Missing PBF: {DEFAULT_PBF}"

    parks_meta = json.loads((CATALOG / "parks.json").read_text("utf-8-sig"))
    geom_all = {}
    for p in CATALOG.glob("trails-*.txt"):
        geom_all.update(json.loads(gzip.decompress(base64.b64decode(p.read_bytes()))))

    all_parks = []
    park_shapes = []
    park_buffered = []

    for p in parks_meta:
        uid = p["id"]
        poly = union_all([make_valid(Polygon(r)) for r in geom_all[uid]["b"] if len(r) >= 3])
        all_parks.append((uid, p["center"], poly))
        park_shapes.append(poly)
        park_buffered.append(poly.buffer(0.0006))

    extra_path = HERE / "extra-parks.json"
    if extra_path.exists():
        for ep in json.loads(extra_path.read_text("utf-8")):
            uid = ep["id"]
            lng, lat = ep["c"]
            fx = 111320 * math.cos(math.radians(lat))
            poly = union_all([make_valid(Polygon([(lng + x / fx, lat - y / 111250) for x, y in r])) for r in ep["b"] if len(r) >= 3])
            all_parks.append((uid, [lng, lat], poly))
            park_shapes.append(poly)
            park_buffered.append(poly.buffer(0.0006))

    print(f"Scanning {DEFAULT_PBF.name} for {len(all_parks)} Moscow parks...")
    scan = FeatureScan(park_buffered)
    scan.apply_file(str(DEFAULT_PBF), locations=True, idx="flex_mem")

    wood_tree = STRtree(scan.woods)
    out = {}
    cnt_lm = 0
    cnt_bs = 0
    cnt_woods = 0

    for idx, (uid, (lng, lat), poly) in enumerate(all_parks):
        fx = 111320 * math.cos(math.radians(lat))
        trans = (fx, 0, 0, -111250, -fx * lng, 111250 * lat)

        def proj(lon, lat_pt):
            return round((lon - lng) * fx, 1), round((lat - lat_pt) * 111250, 1)

        # Deduplicate open-air features within 12m (keep larger radius)
        raw_lm = sorted(scan.lm_raw.get(idx, []), key=lambda x: -x[3])
        kept_lm = []
        for lon, lat_pt, ltype, r_m in raw_lm:
            px, py = proj(lon, lat_pt)
            if any(math.hypot(px - kx, py - ky) < 12.0 and kt == ltype for kx, ky, kt, _ in kept_lm):
                continue
            kept_lm.append([px, py, ltype, r_m])

        bstyles = []
        for lon, lat_pt, code in scan.bstyle_raw.get(idx, []):
            bx, by = proj(lon, lat_pt)
            bstyles.append([bx, by, code])

        # Clip woodland polygons to park boundary
        w_hits = wood_tree.query(poly, predicate="intersects")
        wood_rings = []
        if len(w_hits):
            clipped = affine_transform(union_all(wood_tree.geometries[w_hits]).intersection(poly), trans).simplify(5.0)
            polys_w = sorted(parts(clipped, "Polygon"), key=lambda g: -g.area)[:40]
            for wp in polys_w:
                if wp.area < 600:
                    continue
                ring = [[round(x, 1), round(y, 1)] for x, y in list(wp.exterior.coords)[:-1]]
                if len(ring) >= 3:
                    wood_rings.append(ring)

        if kept_lm or bstyles or wood_rings:
            rec = {}
            if kept_lm:
                rec["lm"] = kept_lm
                cnt_lm += len(kept_lm)
            if bstyles:
                rec["bstyle"] = bstyles
                cnt_bs += len(bstyles)
            if wood_rings:
                rec["woods"] = wood_rings
                cnt_woods += 1
            out[uid] = rec

    target = HERE / "park-features.json"
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {target.name} ({target.stat().st_size // 1024} KB): lm={cnt_lm}, bstyle={cnt_bs}, parks_with_woods={cnt_woods}")


if __name__ == "__main__":
    main()
