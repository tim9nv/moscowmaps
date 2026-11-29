"""Build the overview layers from the same data as the existing Atlas maps.

Requires Pillow, numpy and shapely >= 2. Run from any working directory.
"""
import base64
import io
import json
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image
from shapely import contains_xy, get_parts, union_all
from shapely.geometry import LineString, Point, shape

ROOT = Path(__file__).resolve().parents[1]


def read_json(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def constant(path, key):
    source = (ROOT / path).read_text(encoding="utf-8")
    start = re.search(rf"^const {key}\s*=\s*", source, flags=re.M)
    if start is None:
        raise ValueError(f"{key} missing from {path}")
    return json.JSONDecoder().raw_decode(source[start.end():])[0]


def terrain(grid, city):
    # Zero runs in CITY_RELIEF are the offset value; the district mask below
    # distinguishes coverage, even at the lowest elevation of the source grid.
    packed = iter(base64.b64decode(grid["bytes"]))
    raw = bytearray()
    for byte in packed:
        if byte:
            raw.append(byte)
        else:
            raw.extend(bytes(next(packed)))
    heights = np.frombuffer(raw, np.uint8).reshape(grid["ny"], grid["nx"])
    west, south, east, north = city.bounds
    x0, y0, x1, y1 = grid["bounds"]
    width = math.ceil((east - west) * grid["nx"] / (x1 - x0))
    height = math.ceil((north - south) * grid["ny"] / (y1 - y0))
    lons = west + (np.arange(width) + .5) * (east - west) / width
    # Leaflet stretches an image linearly in Web Mercator, not in latitude.
    top, bottom = np.arcsinh(np.tan(np.radians([north, south])))
    ys = top + (np.arange(height) + .5) * (bottom - top) / height
    lats = np.degrees(np.arctan(np.sinh(ys)))
    rows = np.floor((y1 - lats) * grid["ny"] / (y1 - y0)).astype(int)
    cols = np.floor((lons - x0) * grid["nx"] / (x1 - x0)).astype(int)
    coverage = contains_xy(city, lons[None, :], lats[:, None])
    pixels = np.zeros((height, width), dtype="uint8")
    samples = heights[rows[:, None], cols]
    if samples[coverage].max() == 255:
        raise ValueError("No space in elevation encoding for a missing-data marker")
    pixels[coverage] = samples[coverage] + 1
    buf = io.BytesIO()
    Image.fromarray(pixels).save(buf, format="PNG", optimize=True)
    return {"bounds": [[south, west], [north, east]], "offset": grid["offset"],
            "png": base64.b64encode(buf.getvalue()).decode("ascii")}


def rail_network(city):
    rail = constant("assets/atlas.js", "METRO")
    stations = [s for s in rail["s"] if city.covers(Point(s[:2]))]
    segments = []
    for i, j in rail["e"]:
        a, b = rail["s"][i], rail["s"][j]
        if a[:2] == b[:2]:
            continue
        inside = city.intersection(LineString([a[:2], b[:2]]))
        for line in get_parts(inside):
            if line.geom_type == "LineString" and not line.is_empty:
                points = [[round(x, 6), round(y, 6)] for x, y in (line.coords[0], line.coords[-1])]
                if points[0] != points[1]:
                    segments.append([a[2], a[3], points])
    return {"stations": stations, "segments": segments}


def build():
    districts = read_json("tools/data/districts.json")["features"]
    slugs = {name: slug for slug, name, _ in read_json("assets/house-map/index.json")["districts"]}
    life = read_json("tools/data/life_parts.json")["d"]
    prices = {f["properties"]["n"]: f["properties"]["v"] for f in constant("housing.html", "DATA")["features"]}
    eco = {f["properties"]["n"]: f["properties"]["i"] for f in constant("ecology.html", "DATA")["features"]}
    housing = constant("housing.html", "CFG")
    if len(districts) != 125 or any(f["properties"]["o"] in {"НАО", "ТАО"} for f in districts):
        raise ValueError("Unexpected overview coverage")
    shapes = []
    for feature in districts:
        p = feature["properties"]
        s = slugs[p["n"]]
        feature["properties"] = {"name": p["n"], "okrug": p["o"], "slug": s,
                                 "score": life[s]["v"], "rank": life[s]["rank"],
                                 "price": prices[p["n"]], "eco": eco[p["n"]]}
        shapes.append(shape(feature["geometry"]).buffer(0))
    city = union_all(shapes)
    relief = constant("assets/city-relief.js", "CITY_RELIEF")
    data = {"districts": districts, "rail": rail_network(city), "terrain": terrain(relief["grid"], city),
            "priceBands": housing["bins"], "priceCaption": housing["cardsub"]}
    target = ROOT / "assets/atlas-layers.json"
    target.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(districts)} districts; {len(data['rail']['stations'])} station records; {target.stat().st_size:,} bytes")


if __name__ == "__main__":
    build()
