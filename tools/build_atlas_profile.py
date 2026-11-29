"""Build the two-river cross section from the original Copernicus GLO-30 tile.

Usage: python tools/build_atlas_profile.py [path/to/Copernicus_..._DEM.tif]
Requires Pillow. Without a file, download the public GeoTIFF to a temporary directory.
"""
import argparse
import json
import math
from pathlib import Path
import shutil
import tempfile
from urllib.request import urlopen

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
TILE = "Copernicus_DSM_COG_10_N55_00_E037_00_DEM"
TILE_URL = f"https://copernicus-dem-30m.s3.amazonaws.com/{TILE}/{TILE}.tif"
LATITUDE = 55.8685
# Intersections with the district road geometries and the OV_WATER river
# centrelines used on the climate map, ordered west to east.
LANDMARKS = [
    (37.61288, "Улица Бестужевых", "Бестужевых", "street"),
    (37.62925, "Река Чермянка", "Чермянка", "river"),
    (37.63913, "Полярная улица", "Полярная", "street"),
    (37.64937, "Река Яуза", "Яуза", "river"),
    (37.65160, "Чукотский проезд", "Чукотский пр.", "street"),
]
METRES_PER_DEGREE = math.radians(1) * 6371008.8 * math.cos(math.radians(LATITUDE))


def build(path):
    samples, marks = [], []
    with Image.open(path) as tile:
        dx, dy, _ = tile.tag_v2[33550]
        i0, j0, _, x0, y0, _ = tile.tag_v2[33922]
        if (tile.size, tile.mode, x0, y0) != ((2400, 3600), "F", 37., 56.):
            raise ValueError("Expected the original GLO-30 N55 E037 point-sampled tile")
        for i, (lon, name, short, kind) in enumerate(LANDMARKS):
            if i:
                prev = LANDMARKS[i - 1][0]
                intervals = max(1, round((lon - prev) * METRES_PER_DEGREE / 30))
                longitudes = [prev + (lon - prev) * j / intervals for j in range(1, intervals + 1)]
            else:
                longitudes = [lon]
            for x in longitudes:
                col = round(i0 + (x - x0) / dx)
                row = round(j0 + (y0 - LATITUDE) / dy)
                h = tile.getpixel((col, row))
                if not math.isfinite(h) or h < -1000:
                    raise ValueError(f"Missing elevation at {LATITUDE}, {x}")
                dist = round((x - LANDMARKS[0][0]) * METRES_PER_DEGREE)
                samples.append([dist, round(x, 7), round(h)])
            marks.append({"i": len(samples) - 1, "name": name, "short": short, "kind": kind})
    product = {
        "source": "Copernicus DEM GLO-30 Public (2021)",
        "sourceUrl": "https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM",
        "tileUrl": TILE_URL,
        "latitude": LATITUDE,
        "samples": samples,
        "marks": marks,
    }
    target = ROOT / "assets/atlas-profile.json"
    target.write_text(json.dumps(product, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(samples)} samples, {samples[-1][0]} m, {target}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tile", type=Path, nargs="?")
    args = parser.parse_args()
    if args.tile:
        build(args.tile)
    else:
        with tempfile.TemporaryDirectory() as tmp:
            raster = Path(tmp) / (TILE + ".tif")
            with urlopen(TILE_URL, timeout=60) as src, raster.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            build(raster)
