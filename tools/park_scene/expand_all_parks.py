"""Extract all missing Moscow parks (>= 1 ha + notable urban gardens/squares) from OSM PBF.

Produces tools/park_scene/extra-parks.json with precompiled 3D scene objects
ready to merge in tools/park_scene/build.py.
Run: py -3 tools/park_scene/expand_all_parks.py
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
from shapely.geometry import LineString, shape

from buildings import load_buildings, near_park
from streets import local_roads, street_lines

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
CATALOG = SITE / "parks" / "catalog"
DEFAULT_PBF = SITE.parent / "reports" / "moscow-20261213.osm.pbf"

TR = dict(zip(
    "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
    ["a", "b", "v", "g", "d", "e", "e", "zh", "z", "i", "y", "k", "l", "m", "n",
     "o", "p", "r", "s", "t", "u", "f", "h", "ts", "ch", "sh", "sch", "", "y", "", "e", "yu", "ya"],
))

BAD_WORDS = (
    "буферная зона", "кладбищ", "автостоянк", "жк ", "промзон", "снт ", "кпп",
    "тэц", "гск", "парковка", "стадион", "плац", "малый газон", "большой газон",
    "газон", "территория ", "двор ", "мемориальн", "полигон", "очистные",
    "гараж", "склад", "стоянка", "питомник",
)

FAMOUS_ALLOW = (
    "эрмитаж", "бауман", "таганск", "патриарш", "чист", "делегат",
    "миусск", "хуаминюан", "остров мечт", "зеленоград", "школьного озера",
    "ровесник", "кожухово", "кунцев", "брусилов", "парк света", "40-летия победы",
)

HIGHWAY_TYPES = {"footway", "path", "pedestrian", "steps", "track", "cycleway", "bridleway"}
PAVED_SURF = {
    "asphalt", "concrete", "concrete:plates", "paving_stones", "sett",
    "paved", "cobblestone", "rubber", "concrete:lanes",
}
NATURAL_SURF = {
    "earth", "ground", "unpaved", "dirt", "sand", "mud", "grass",
    "fine_gravel", "gravel", "compacted", "woodchips", "pebblestone",
}


def slugify(text: str) -> str:
    s = "".join(TR.get(c, c) for c in text.lower())
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s)).strip("-")[:60].strip("-")


def parts(geom, kind: str):
    if geom.is_empty:
        return
    if geom.geom_type == kind:
        yield geom
    elif hasattr(geom, "geoms"):
        for g in geom.geoms:
            yield from parts(g, kind)


def poi_kind(tags: dict[str, str]) -> str | None:
    amenity = tags.get("amenity", "")
    tourism = tags.get("tourism", "")
    leisure = tags.get("leisure", "")
    historic = tags.get("historic", "")
    man_made = tags.get("man_made", "")
    natural = tags.get("natural", "")
    if amenity == "fountain" or man_made == "fountain":
        return "water"
    if leisure == "playground":
        return "play"
    if amenity == "toilets":
        return "wc"
    if amenity in ("cafe", "restaurant", "fast_food", "ice_cream") or tags.get("shop") in ("coffee", "ice_cream", "bakery"):
        return "food"
    if tourism == "museum":
        return "museum"
    if tourism == "viewpoint":
        return "view"
    if tourism == "artwork":
        return "art"
    if historic in ("monument", "memorial", "manor", "pavilion", "arch") or tourism == "attraction" or amenity == "gazebo":
        return "sight"
    if natural == "spring":
        return "water"
    return None


def trail_kind(tags: dict[str, str]) -> str:
    k = tags.get("highway")
    surface = tags.get("surface", "")
    width = tags.get("width", "")
    wide = bool(re.fullmatch(r"\d+(?:\.\d+)?", width)) and float(width) >= 3
    if k == "steps":
        return "steps"
    if surface == "wood" or tags.get("bridge") == "boardwalk":
        return "boardwalk"
    if k == "pedestrian" or (wide and surface in PAVED_SURF):
        return "avenue"
    if surface in NATURAL_SURF:
        return "unpaved"
    if surface in PAVED_SURF:
        return "paved"
    return "unknown"


class CandidateScan(osmium.SimpleHandler):
    def __init__(self, moscow_poly):
        super().__init__()
        self.moscow_poly = moscow_poly
        self.factory = osmium.geom.WKBFactory()
        self.found = []

    def area(self, area):
        t = dict(area.tags)
        name = (t.get("name") or "").strip()
        if not name:
            return
        nl = name.lower().replace("ё", "е")
        leisure = t.get("leisure", "")
        landuse = t.get("landuse", "")
        boundary = t.get("boundary", "")
        is_park_tag = (
            leisure in ("park", "garden", "nature_reserve")
            or boundary in ("protected_area", "national_park")
            or (landuse in ("forest", "recreation_ground") and any(
                w in nl for w in ("парк", "лес", "сад", "рощ", "бор", "дубрав", "пруд", "сквер", "долин", "пойм", "заказник", "остров")
            ))
        )
        if not is_park_tag:
            return
        if t.get("access") in ("no", "private"):
            return
        if any(bad in nl for bad in BAD_WORDS):
            return
        if nl.startswith("площадь ") and not any(k in nl for k in FAMOUS_ALLOW):
            return
        try:
            g = make_valid(from_wkb(bytes.fromhex(self.factory.create_multipolygon(area))))
        except Exception:
            return
        if g.is_empty:
            return
        c = g.representative_point()
        if not self.moscow_poly.contains(c):
            return
        ha = g.area * 696400.0
        min_ha = 0.45 if any(k in nl for k in FAMOUS_ALLOW) else 1.0
        if ha < min_ha:
            return
        self.found.append((ha, name, g))


class DetailExtract(osmium.SimpleHandler):
    def __init__(self, shapes):
        super().__init__()
        self.tree = STRtree(shapes)
        self.shapes = shapes
        self.factory = osmium.geom.WKBFactory()
        self.trails = defaultdict(list)
        self.water_polys = []
        self.water_lines = []
        self.pois = defaultdict(list)

    def node(self, n):
        if not n.location.valid() or not len(n.tags):
            return
        t = dict(n.tags)
        k = poi_kind(t)
        if not k:
            return
        title = (t.get("name") or "").strip()
        if not title:
            title = {
                "play": "Детская площадка",
                "wc": "Туалет",
                "water": "Фонтан",
                "view": "Смотровая точка",
                "food": "Кафе",
            }.get(k, "")
        if not title:
            return
        pt = shape({"type": "Point", "coordinates": [n.lon, n.lat]})
        for idx in self.tree.query(pt, predicate="intersects"):
            self.pois[int(idx)].append((n.lon, n.lat, k, title))

    def way(self, w):
        t = dict(w.tags)
        k = t.get("highway")
        if k in HIGHWAY_TYPES:
            if (
                t.get("area") == "yes"
                or t.get("indoor") == "yes"
                or t.get("foot") in ("no", "private", "use_sidepath")
                or t.get("access") in ("private", "no", "customers", "permit", "military")
                or t.get("construction")
            ):
                return
            if k in ("cycleway", "track", "bridleway") and t.get("foot") not in ("yes", "designated", "permissive"):
                return
            if len(w.nodes) < 2 or not all(n.location.valid() for n in w.nodes):
                return
            line = LineString([(n.lon, n.lat) for n in w.nodes])
            tk = trail_kind(t)
            for idx in self.tree.query(line, predicate="intersects"):
                self.trails[int(idx)].append((tk, line))
            return

        if t.get("tunnel", "no") != "no" or t.get("location") == "underground":
            return
        if t.get("waterway") in ("river", "canal", "stream") and len(w.nodes) >= 2 and all(n.location.valid() for n in w.nodes):
            self.water_lines.append(LineString([(n.lon, n.lat) for n in w.nodes]))

    def area(self, area):
        t = dict(area.tags)
        if t.get("tunnel", "no") != "no" or t.get("location") == "underground":
            return
        if t.get("natural") == "water" or t.get("waterway") == "riverbank" or t.get("landuse") == "reservoir":
            try:
                geom = make_valid(from_wkb(bytes.fromhex(self.factory.create_multipolygon(area))))
                self.water_polys.extend(parts(geom, "Polygon"))
            except Exception:
                return
            return
        k = poi_kind(t)
        if not k:
            return
        title = (t.get("name") or "").strip()
        if not title:
            title = {"play": "Детская площадка", "wc": "Туалет", "water": "Фонтан"}.get(k, "")
        if not title:
            return
        try:
            geom = make_valid(from_wkb(bytes.fromhex(self.factory.create_multipolygon(area))))
        except Exception:
            return
        if geom.is_empty:
            return
        pt = geom.representative_point()
        for idx in self.tree.query(pt, predicate="intersects"):
            self.pois[int(idx)].append((pt.x, pt.y, k, title))


def main():
    pbf = DEFAULT_PBF
    assert pbf.exists(), f"Missing PBF: {pbf}"

    dd = json.loads((SITE / "tools/data/districts.json").read_text("utf-8"))
    dlist = json.loads((SITE / "tools/data/districts_list.json").read_text("utf-8"))
    slug_by_name = {name: slug for slug, name, _ in dlist}
    dist_shapes = [(f["properties"]["n"], slug_by_name.get(f["properties"]["n"], ""), make_valid(shape(f["geometry"]))) for f in dd["features"]]
    moscow_poly = union_all([g for _, _, g in dist_shapes])

    existing_parks = json.loads((CATALOG / "parks.json").read_text("utf-8-sig"))
    geometry = {}
    for path in CATALOG.glob("trails-*.txt"):
        geometry.update(json.loads(gzip.decompress(base64.b64decode(path.read_bytes()))))

    existing_shapes = []
    used_slugs = {(p.get("slug") or p.get("url", "").strip("./")) for p in existing_parks}
    for zag in (SITE / "tools/data/zagorod_scene").glob("*.json"):
        used_slugs.add("z-" + zag.stem)
    ex_names = set()
    for p in existing_parks:
        ex_names.add(p["name"].lower().replace("ё", "е"))
        g = geometry[p["id"]]
        existing_shapes.append(union_all([make_valid(Polygon(r)) for r in g["b"] if len(r) >= 3]))
    existing_union = union_all(existing_shapes)

    print("Scanning OSM PBF for missing Moscow parks...")
    scan = CandidateScan(moscow_poly)
    scan.apply_file(str(pbf))
    scan.found.sort(key=lambda x: -x[0])

    selected = []
    seen_geoms = []
    for ha, name, g in scan.found:
        nl = name.lower().replace("ё", "е")
        if nl in ex_names:
            continue
        if g.area > 0 and g.intersection(existing_union).area / g.area > 0.45:
            continue
        if any(g.area > 0 and g.intersection(sg).area / g.area > 0.55 for sg in seen_geoms):
            continue
        seen_geoms.append(g)
        ex_names.add(nl)
        selected.append((ha, name, g))

    print(f"Found {len(selected)} new Moscow parks. Extracting trails, water, POIs...")
    shapes = [g for _, _, g in selected]
    detail = DetailExtract(shapes)
    detail.apply_file(str(pbf), locations=True, idx="flex_mem")

    water_tree = STRtree(detail.water_polys)
    wline_tree = STRtree(detail.water_lines)
    roads = list(street_lines())
    houses = load_buildings()

    out = []
    next_id = max(int(p["id"]) for p in existing_parks) + 1
    for idx, (ha, name, geom) in enumerate(selected):
        uid = str(next_id + idx)
        base_slug = slugify(name) or f"park-{uid}"
        slug = base_slug if base_slug not in used_slugs else f"{base_slug}-{uid}"
        used_slugs.add(slug)

        rp = geom.representative_point()
        lng, lat = round(rp.x, 5), round(rp.y, 5)
        fx = 111320 * math.cos(math.radians(lat))
        trans = (fx, 0, 0, -111250, -fx * lng, 111250 * lat)

        def proj_pt(x, y):
            return [round((x - lng) * fx, 1), round((lat - y) * 111250, 1)]

        d_name, d_slug = "Москва", ""
        for dn, ds, dg in dist_shapes:
            if dg.contains(rp):
                d_name, d_slug = dn, ds
                break

        # Boundary rings in lat/lon for near_park & local_roads, plus local metres for scene
        outline_lonlat = []
        rings_m = []
        for poly in parts(geom, "Polygon"):
            simp = poly.simplify(0.000015, preserve_topology=True)
            ext = list(simp.exterior.coords)[:-1]
            if len(ext) < 3:
                ext = list(poly.exterior.coords)[:-1]
            if len(ext) < 3:
                continue
            outline_lonlat.append([[round(x, 6), round(y, 6)] for x, y in ext])
            rings_m.append([proj_pt(x, y) for x, y in ext])
        if not rings_m:
            continue

        # Trails
        trails = defaultdict(list)
        for tk, line in detail.trails.get(idx, []):
            for part in parts(line.intersection(geom), "LineString"):
                pts = [proj_pt(x, y) for x, y in part.coords]
                if len(pts) > 1 and LineString(pts).length > 0.5:
                    trails[tk].append(pts)

        # Water
        w_hits = water_tree.query(geom, predicate="intersects")
        shore = affine_transform(union_all(water_tree.geometries[w_hits]).intersection(geom), trans).simplify(0.7) if len(w_hits) else Polygon()
        wl_hits = wline_tree.query(geom, predicate="intersects")
        streams_g = affine_transform(union_all(wline_tree.geometries[wl_hits]).intersection(geom), trans).difference(shore).simplify(0.7) if len(wl_hits) else LineString()
        w_polys = [
            [[[round(x, 1), round(y, 1)] for x, y in p.exterior.coords]]
            + [[[round(x, 1), round(y, 1)] for x, y in h.coords] for h in p.interiors]
            for p in parts(shore, "Polygon") if p.area >= 5
        ]
        w_lines = [
            [[round(x, 1), round(y, 1)] for x, y in l.coords]
            for l in parts(streams_g, "LineString") if l.length >= 3
        ]

        # POIs (deduplicate close identical names)
        seen_poi = set()
        pts = []
        for plon, plat, pk, ptitle in detail.pois.get(idx, []):
            key = (pk, ptitle.lower(), round(plon, 4), round(plat, 4))
            if key in seen_poi:
                continue
            seen_poi.add(key)
            px, py = proj_pt(plon, plat)
            pts.append([px, py, pk, ptitle])

        area_km2 = ha / 100.0
        area_str = (f"{area_km2:.2f}" if area_km2 < 1 else f"{area_km2:.1f}").replace(".", ",")
        park_meta = {"id": uid, "name": name, "center": [lng, lat]}
        obj = {
            "id": uid,
            "slug": slug,
            "name": name[0].upper() + name[1:],
            "alias": f"{name} {d_name}",
            "d": d_name,
            "ds": d_slug,
            "np": 1,
            "area": area_str,
            "note": "",
            "c": [lng, lat],
            "b": rings_m,
            "t": dict(trails),
            "p": pts[:120],
            "highlights": {},
            "pathDate": "13.12.2026",
            "roads": local_roads(park_meta, outline_lonlat, roads),
            "houses": near_park(park_meta, outline_lonlat, houses),
        }
        if w_polys or w_lines:
            obj["water"] = {"p": w_polys, "l": w_lines}
        out.append(obj)

    target = HERE / "extra-parks.json"
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {len(out)} extra parks to {target} ({target.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
