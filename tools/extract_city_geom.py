"""Extract shared OV_ROADS/OV_OKR/OV_WATER and 125-district GeoJSON geometries into assets/city-geom.js.

Idempotent:
- Reads OV_ROADS, OV_OKR, OV_WATER and CITY_GEOM from the 8 SVG map pages (or existing assets/city-geom.js).
- Writes compact assets/city-geom.js with window.OV_ROADS, window.OV_OKR, window.OV_WATER,
  window.CITY_GEOM, and window.__attachCityGeom(fc).
- Strips the inline `const OV_ROADS=..., OV_OKR=..., OV_WATER=...;` line and feature `"geometry"`
  inside `const DATA = ...;` on the 8 map pages, keeping `const DATA = <one-line JSON>;` intact
  for downstream build scripts, and injects `<script src="assets/city-geom.js?v=..."></script>`
  plus `window.__attachCityGeom(DATA);`.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GEOM_JS = ROOT / "assets/city-geom.js"
VERSION = "20261206a"
MAP_PAGES = [
    "housing.html",
    "ecology.html",
    "climate.html",
    "transport.html",
    "roads.html",
    "social.html",
    "parks.html",
    "sport.html",
]


def extract_json_after(text: str, marker: str, start_at: int = 0):
    idx = text.index(marker, start_at)
    pos = idx + len(marker)
    while pos < len(text) and text[pos] in " \t":
        pos += 1
    obj, end = json.JSONDecoder().raw_decode(text, pos)
    if end < len(text) and text[end] == ";":
        end += 1
    return obj, idx, end


def parse_ov_statement(text: str):
    """Parse `const OV_ROADS=..., OV_OKR=..., OV_WATER=...;` statement and return values + span."""
    idx = text.index("const OV_ROADS=")
    ov_roads, _, e1 = extract_json_after(text, "const OV_ROADS=", idx)
    ov_okr, _, e2 = extract_json_after(text, "OV_OKR=", e1)
    ov_water, _, e3 = extract_json_after(text, "OV_WATER=", e2)
    if e3 < len(text) and text[e3] == "\n":
        e3 += 1
    return ov_roads, ov_okr, ov_water, idx, e3


def load_shared_geometry():
    for page in MAP_PAGES:
        txt = (ROOT / page).read_text(encoding="utf-8")
        if "const OV_ROADS=" in txt:
            ov_roads, ov_okr, ov_water, _, _ = parse_ov_statement(txt)
            data, _, _ = extract_json_after(txt, "const DATA =") if "const DATA =" in txt else extract_json_after(txt, "const DATA=")
            city_geom = {}
            for feat in data.get("features", []):
                name = (feat.get("properties") or {}).get("n")
                geom = feat.get("geometry")
                if name and geom:
                    city_geom[name] = geom
            if len(city_geom) == 125:
                return ov_roads, ov_okr, ov_water, city_geom

    if GEOM_JS.exists():
        js = GEOM_JS.read_text(encoding="utf-8")
        ov_roads, _, _ = extract_json_after(js, "window.OV_ROADS=")
        ov_okr, _, _ = extract_json_after(js, "window.OV_OKR=")
        ov_water, _, _ = extract_json_after(js, "window.OV_WATER=")
        city_geom, _, _ = extract_json_after(js, "window.CITY_GEOM=")
        if len(city_geom) == 125:
            return ov_roads, ov_okr, ov_water, city_geom

    raise RuntimeError("Could not locate full OV_* and 125-district CITY_GEOM")


def build_geom_js(ov_roads, ov_okr, ov_water, city_geom) -> str:
    dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
    return (
        f"window.OV_ROADS={dump(ov_roads)};\n"
        f"window.OV_OKR={dump(ov_okr)};\n"
        f"window.OV_WATER={dump(ov_water)};\n"
        f"window.CITY_GEOM={dump(city_geom)};\n"
        "window.__attachCityGeom=function(fc){\n"
        "  if(!fc||!fc.features)return fc;\n"
        "  for(var i=0;i<fc.features.length;i++){\n"
        "    var f=fc.features[i];\n"
        "    if(!f.geometry&&f.properties&&window.CITY_GEOM[f.properties.n]){\n"
        "      f.geometry=window.CITY_GEOM[f.properties.n];\n"
        "    }\n"
        "  }\n"
        "  return fc;\n"
        "};\n"
    )


def process_page(path: Path, expected_names: set) -> tuple[bool, int, int]:
    orig = path.read_text(encoding="utf-8")
    before_kb = round(len(orig.encode("utf-8")) / 1024)
    text = orig

    # 1. Ensure <script src="assets/city-geom.js?v=..."></script> is immediately before main inline script
    text = re.sub(r'<script\s+src="assets/city-geom\.js(?:\?v=[A-Za-z0-9_-]+)?"></script>\s*', "", text)
    scripts = list(re.finditer(r"<script(?:\s[^>]*)?>(.*?)</script>", text, flags=re.S))
    big = max(scripts, key=lambda m: len(m.group(1)))
    tag_line_start = text.rfind("\n", 0, big.start()) + 1
    text = text[:tag_line_start] + f'<script src="assets/city-geom.js?v={VERSION}"></script>\n' + text[tag_line_start:]

    # 2. Remove inline `const OV_ROADS=..., OV_OKR=..., OV_WATER=...;`
    if "const OV_ROADS=" in text:
        _, _, _, s_idx, e_idx = parse_ov_statement(text)
        text = text[:s_idx] + text[e_idx:]

    # 3. Strip "geometry" inside const DATA = {...}; and ensure window.__attachCityGeom(DATA);
    data_marker = "const DATA = " if "const DATA = " in text else ("const DATA=" if "const DATA=" in text else "const DATA =")
    data, d_start, d_end = extract_json_after(text, data_marker)
    changed_geom = False
    for feat in data.get("features", []):
        name = (feat.get("properties") or {}).get("n")
        if name not in expected_names:
            raise RuntimeError(f"{path.name}: unexpected district {name!r}")
        if "geometry" in feat:
            del feat["geometry"]
            changed_geom = True

    if changed_geom:
        compact_data = "const DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";"
        text = text[:d_start] + compact_data + text[d_end:]
        d_end = d_start + len(compact_data)

    attach_call = "window.__attachCityGeom(DATA);"
    if attach_call not in text[d_end:d_end + 80]:
        text = text[:d_end] + "\n" + attach_call + text[d_end:]

    after_kb = round(len(text.encode("utf-8")) / 1024)
    if text != orig:
        path.write_text(text, encoding="utf-8", newline="\n")
        return True, before_kb, after_kb
    return False, before_kb, after_kb


def main():
    ov_roads, ov_okr, ov_water, city_geom = load_shared_geometry()
    geom_content = build_geom_js(ov_roads, ov_okr, ov_water, city_geom)
    GEOM_JS.write_text(geom_content, encoding="utf-8", newline="\n")
    geom_kb = round(len(geom_content.encode("utf-8")) / 1024)
    print(f"assets/city-geom.js: {geom_kb} KB ({len(city_geom)} districts, {len(ov_roads)} roads)")

    expected = set(city_geom.keys())
    for rel in MAP_PAGES:
        p = ROOT / rel
        if p.exists():
            changed, b_kb, a_kb = process_page(p, expected)
            status = "updated" if changed else "unchanged"
            print(f"  {rel:16s} {status:9s} {b_kb:4d} KB -> {a_kb:4d} KB")


if __name__ == "__main__":
    main()
