"""Extract park water from a local OpenStreetMap PBF.

uv run --offline --python 3.14 --with shapely --with osmium python tools/park_scene/water.py <moscow.osm.pbf>
© OpenStreetMap contributors, ODbL. Initial extract timestamp 2026-11-21T00:08:36Z.
Coordinates match build.py (metres east, south from park centre).
"""
import base64
import gzip
import json
import math
import sys
from pathlib import Path

import osmium
from shapely import Polygon, STRtree, from_wkb, make_valid, union_all
from shapely.affinity import affine_transform


def parts(geom, kind):
    if geom.is_empty:
        return
    if geom.geom_type == kind:
        yield geom
    elif hasattr(geom, "geoms"):
        for g in geom.geoms:
            yield from parts(g, kind)


def collect(source):
    fp = osmium.FileProcessor(str(source)).with_locations().with_areas()
    print("OSM timestamp", fp.header.get("osmosis_replication_timestamp"))
    fp.with_filter(osmium.filter.EntityFilter(osmium.osm.AREA | osmium.osm.WAY))
    fp.with_filter(osmium.filter.TagFilter(
        ("natural", "water"), ("waterway", "riverbank"), ("landuse", "reservoir"),
        ("waterway", "stream"), ("waterway", "river"), ("waterway", "canal")))
    factory = osmium.geom.WKBFactory()
    water, lines = [], []
    skipped = 0
    for obj in fp:
        t = obj.tags
        if t.get("tunnel", "no") != "no" or t.get("location") == "underground":
            continue
        try:
            if obj.is_area() and (t.get("natural") == "water" or
                    t.get("waterway") == "riverbank" or t.get("landuse") == "reservoir"):
                geom = from_wkb(factory.create_multipolygon(obj))
                water.extend(parts(make_valid(geom), "Polygon"))
            elif obj.is_way() and t.get("waterway") in ("river", "canal", "stream"):
                lines.append(from_wkb(factory.create_linestring(obj)))
        except (RuntimeError, ValueError, osmium.InvalidLocationError):
            skipped += 1
    print("Polygons, lines, skipped", len(water), len(lines), skipped)
    return STRtree(water), STRtree(lines)


def coords(line):
    return [[round(x, 1), round(y, 1)] for x, y in line.coords]


def build(source):
    here = Path(__file__).resolve().parent
    cat = here.parents[1] / "parks" / "catalog"
    parks = json.loads((cat / "parks.json").read_text("utf-8-sig"))
    all_geom = {}
    for f in cat.glob("trails-*.txt"):
        all_geom.update(json.loads(gzip.decompress(base64.b64decode(f.read_bytes()))))
    water, lines = collect(source)
    result = {}
    for park in parks:
        key = park["id"]
        lon, lat = park["center"]
        fx = 111320 * math.cos(math.radians(lat))
        trans = (fx, 0, 0, -111250, -fx * lon, 111250 * lat)
        mask = union_all([p for ring in all_geom[key]["b"]
                          for p in parts(make_valid(Polygon(ring)), "Polygon")])

        def clip(tree):
            hits = tree.query(mask, predicate="intersects")
            return affine_transform(union_all(tree.geometries[hits]).intersection(mask), trans)

        shore = clip(water).simplify(0.7)
        paths = clip(lines).difference(shore).simplify(0.7)
        polygons = [[coords(g.exterior)] + [coords(h) for h in g.interiors]
                    for g in parts(shore, "Polygon") if g.area >= 5]
        streams = [coords(g) for g in parts(paths, "LineString") if g.length >= 3]
        if polygons or streams:
            result[key] = {"p": polygons, "l": streams}
    out = here / "park-water.json"
    out.write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
    print("Parks, with polygons, with streams, bytes", len(result),
          sum(bool(w["p"]) for w in result.values()), sum(bool(w["l"]) for w in result.values()),
          out.stat().st_size)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
