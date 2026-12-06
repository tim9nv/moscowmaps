"""Build compact Moscow Time Machine dataset (assets/timemachine-houses.json)
from assets/house-map/*.json tile files.

Encodes all dated buildings (1700 <= year <= 2026) filtered to Moscow (125 districts),
sorted chronologically by build year as a flat array:
{"o": [37.1, 55.45], "s": 10000, "n": <count>, "h": [dx0, dy0, yr0, ...]}
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HM_DIR = ROOT / "assets/house-map"
OUT_FILE = ROOT / "assets/timemachine-houses.json"
O_LON, O_LAT = 37.10, 55.45
SCALE = 10000


def decode_centroid(rings):
    if not rings or not rings[0]:
        return None
    ring = rings[0][0] if isinstance(rings[0][0], list) else rings[0]
    if not ring or len(ring) < 2 or not isinstance(ring[0], (int, float)):
        return None
    x = ring[0]
    y = ring[1]
    sx = x
    sy = y
    cnt = 1
    for i in range(2, len(ring), 2):
        x += ring[i]
        y += ring[i + 1]
        sx += x
        sy += y
        cnt += 1
    lon = (sx / cnt) / 1e5
    lat = (sy / cnt) / 1e5
    return lon, lat


def main():
    idx = json.loads((HM_DIR / "index.json").read_text(encoding="utf-8"))
    # Include all tiles listed in index.json['tiles']
    tiles = idx.get("tiles", [])
    districts = idx.get("districts", [])
    valid_dids = {i for i, d in enumerate(districts) if d and d[0]}

    seen = set()
    rows = []
    for tile_name in tiles:
        p = HM_DIR / f"t{tile_name}.json"
        if not p.exists():
            continue
        data = json.loads(p.read_text(encoding="utf-8"))
        if not isinstance(data, list):
            continue
        for r in data:
            if not isinstance(r, list) or len(r) < 3:
                continue
            bid = r[0]
            if bid in seen:
                continue
            yr = r[2]
            if not isinstance(yr, int) or yr < 1700 or yr > 2026:
                continue
            if len(r) > 6 and isinstance(r[6], int) and valid_dids and r[6] not in valid_dids:
                # Keep buildings with valid district slug when boundary filter exists;
                # if districtId belongs to Moscow without slug? Wait: district[0] is slug for all 125!
                continue
            c = decode_centroid(r[1])
            if not c:
                continue
            lon, lat = c
            if not (37.10 <= lon <= 38.05 and 55.45 <= lat <= 56.05):
                continue
            seen.add(bid)
            dx = round((lon - O_LON) * SCALE)
            dy = round((lat - O_LAT) * SCALE)
            rows.append((yr, dx, dy))

    rows.sort(key=lambda t: t[0])
    flat = []
    for yr, dx, dy in rows:
        flat.extend((dx, dy, yr))

    out = {"o": [O_LON, O_LAT], "s": SCALE, "n": len(rows), "h": flat}
    txt = json.dumps(out, separators=(",", ":"))
    OUT_FILE.write_text(txt, encoding="utf-8", newline="\n")
    print(f"timemachine-houses.json: {len(rows)} houses, {round(len(txt)/1024)} KB")


if __name__ == "__main__":
    main()
