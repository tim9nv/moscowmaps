"""Build the multi-scale atlas basemap. Usage: python tools/build_atlas_base.py moscow.osm.pbf"""
import argparse
from collections import defaultdict
import json
from pathlib import Path

import osmium
from shapely.geometry import LineString, mapping, shape
from shapely.ops import linemerge, unary_union
from shapely.prepared import prep

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def lines(geom):
    if geom.geom_type == "LineString" and not geom.is_empty:
        yield geom
    elif hasattr(geom, "geoms"):
        for part in geom.geoms:
            yield from lines(part)


def compact(points):
    return [[round(x, 5), round(y, 5)] for x, y in points]


def build(source):
    names = {name: slug for slug, name, _ in read(ROOT / "tools/data/districts_list.json")}
    shapes = []
    index = []
    roads = []
    for feature in read(ROOT / "tools/data/districts.json")["features"]:
        name = feature["properties"]["n"]
        district = shape(feature["geometry"]).buffer(0)
        shapes.append(district)
        slug = names[name]
        index.append([slug, name, compact([district.bounds[:2], district.bounds[2:]]),
                      compact(district.representative_point().coords)[0]])
        for rank, _, coords in read(ASSETS / "district-streets" / (slug + ".json")):
            if rank == 1:
                roads.append(LineString(coords))
    area = unary_union(shapes)
    prepared = prep(area)
    ways = defaultdict(list)

    class TransportWater(osmium.SimpleHandler):
        def way(self, way):
            t = way.tags
            if t.get("railway") == "rail" and not t.get("service"):
                kind = "rail"
            elif t.get("waterway") in {"river", "canal", "stream"} and not t.get("tunnel"):
                kind = "river"
            else:
                return
            if len(way.nodes) < 2 or not all(n.location.valid() for n in way.nodes):
                return
            line = LineString([(n.lon, n.lat) for n in way.nodes])
            if prepared.intersects(line):
                ways[kind].extend(lines(line.intersection(area)))

    TransportWater().apply_file(str(source), locations=True, idx="flex_mem")
    ways["road"] = roads
    base = {"areas": index, "outline": mapping(area.simplify(.0007))}
    for kind, segments in ways.items():
        merged = linemerge(segments)
        base[kind] = [compact(part.simplify(.00009).coords) for part in lines(merged)]
    target = ASSETS / "atlas-base.json"
    target.write_text(json.dumps(base, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(target.name, target.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    build(parser.parse_args().source)
