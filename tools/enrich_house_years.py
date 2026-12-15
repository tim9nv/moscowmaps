"""Enrich missing building construction years from verified sources:
1. GIS ZhKH (../reports/gis-moscow.json): street aliases, expanded complex numbers,
   strict к vs с distinction, and unclaimed exact-coordinate spatial fallback.
2. Exact same-address dated sibling footprint propagation within 95 m.
3. Wikidata geolocated physical buildings (SPARQL box + strict allowlist/denylist + RU label guard)
   and OSM wikidata=Q... / wikipedia=ru:... tags.
4. Fresh OpenStreetMap (../reports/moscow-20261213.osm.pbf): direct tags, building:part overlap,
   and enclosing campus grounds with physical start_date/construction_date.

Never overwrites existing non-zero years in assets/house-map or assets/dmap.
Preserves and merges existing entries in tools/data/enriched_years.json.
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
WD_META_CACHE_PATH = ROOT / "tools/data/wikidata_building_meta.json"
WD_BOX_CACHE_PATH = ROOT / "tools/data/wikidata_moscow_box_cache.json"
ENRICHED_OUT = ROOT / "tools/data/enriched_years.json"

X, Y = 62649.0, 110540.0

WD_BLDG_ALLOW = {
    "Q2319498",   # памятник архитектуры
    "Q41176",     # здание
    "Q13402009",  # многоквартирное жилое здание
    "Q16970",     # христианский храм
    "Q2031836",   # православный храм
    "Q24354",     # здание театра
    "Q1021645",   # офисное здание
    "Q1975485",   # православная часовня
    "Q1802963",   # особняк
    "Q16560",     # дворец
    "Q11755880",  # доходный дом
    "Q3947",      # жилой дом
    "Q11315",     # торговый центр
    "Q27686",     # гостиница
    "Q41253",     # кинотеатр
    "Q12104567",  # жилой комплекс
    "Q1497364",   # комплекс зданий / ансамбль
    "Q1339195",   # вокзал
    "Q11303",     # небоскрёб
    "Q18142",     # высотное здание
}

WD_STRICT_DENY = {
    "Q19860854", "Q4989906", "Q721747", "Q5003624", "Q734271", "Q928830", "Q22808403",
    "Q22698", "Q1959314", "Q39614", "Q148571", "Q12280", "Q79007", "Q5", "Q179700",
    "Q13226383", "Q1441983", "Q1081138",
    "Q43229", "Q4830453", "Q6881511", "Q11812394", "Q3918", "Q38723", "Q31855",
    "Q2385804", "Q1664720", "Q4201890", "Q33506", "Q3914", "Q16917", "Q3917681",
    "Q327333", "Q783794", "Q891723", "Q163740", "Q83405", "Q55488", "Q22808404",
    "Q1371037", "Q207694", "Q7075", "Q18918145",
}

INST_RE = re.compile(
    r"\b(?:университет\w*|институт\w*|академи\w*|консерватори\w*|колледж\w*|школ\w*|гимнази\w*|лице\w*|"
    r"детск\w*\s+сад\w*|библиотек\w*|музе\w*|театр\w*|студи\w*|посольств\w*|министерств\w*|ведомств\w*|"
    r"фонд\w*|компани\w*|предприяти\w*|больниц\w*|поликлиник\w*|факультет\w*|кафедр\w*)\b",
    re.I,
)
BLDG_RE = re.compile(
    r"\b(?:здани\w*|дом\w*|особняк\w*|усадьб\w*|двор\w*|палат\w*|храм\w*|церк\w*|собор\w*|часовн\w*|"
    r"колокольн\w*|корпус\w*|павильон\w*|башн\w*|пассаж\w*|вокзал\w*|депо|гараж\w*|фабрик\w*-кухн\w*|клуб\w*|терем\w*)\b",
    re.I,
)


def to_float(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def load_street_aliases():
    aliases = defaultdict(set)
    st_path = ROOT / "assets/streets.json"
    if not st_path.exists():
        return aliases
    st_data = json.loads(st_path.read_bytes())
    for name, _, other in st_data.get("streets", ()):
        grp = [name, *other]
        keys = []
        for lbl in grp:
            ak = address_key(lbl, "1")
            if ak:
                keys.append((ak[0], " ".join(sorted(ak[1].split()))))
        for k1 in keys:
            for k2 in keys:
                aliases[k1].add(k2)
    return aliases


def sort_key(k):
    kind, street, num = k
    return (kind, " ".join(sorted(street.split())), num)


def sort_key_nokind(k):
    _, street, num = k
    return (" ".join(sorted(street.split())), num)


def expand_gis_keys(a: str):
    s = re.sub(r"^г\.?\s*Москва,\s*", "", str(a or "").strip())
    m_zel = re.match(r"^г\.?\s*Зеленоград,\s*(?:к\.?|корп\.?|корпус|д\.?)\s*(.+)$", s, re.I)
    if m_zel:
        k = address_key("Зеленоград", m_zel.group(1))
        return [(k, False)] if k else []
    parts = [p.strip() for p in s.split(",") if p.strip()]
    house_idx = None
    for idx, p in enumerate(parts):
        if re.match(r"^(?:д\.?|дом|вл\.?|владение|к\.?|корп\.?|корпус|стр\.?|строение)\s*\d", p, re.I):
            house_idx = idx
            break
    if house_idx is None or house_idx == 0:
        return []
    street = parts[house_idx - 1]
    street = re.sub(r"^(?:п\.?|пос\.?|д\.?|дер\.?|с\.?|мкр\.?|кв-л)\s+", "", street, flags=re.I)
    street = re.sub(r"\bпр-кт\b", "проспект", street, flags=re.I)
    street = re.sub(r"\bпр-д\b", "проезд", street, flags=re.I)
    street = re.sub(r"\bб-р\b", "бульвар", street, flags=re.I)
    street = re.sub(r"\bш\.?\b", "шоссе", street, flags=re.I)
    street = re.sub(r"\bнаб\.?\b", "набережная", street, flags=re.I)
    street = re.sub(r"\bпер\.?\b", "переулок", street, flags=re.I)
    street = re.sub(r"\bпл\.?\b", "площадь", street, flags=re.I)
    street = re.sub(r"\bал\.?\b", "аллея", street, flags=re.I)
    raw_num = " ".join(parts[house_idx:])
    out = []
    seen = set()
    k0 = address_key(street, raw_num)
    if k0:
        out.append((k0, False))
        seen.add(k0)
    clean_n = re.sub(r"^(?:д\.?|дом)\s*", "", raw_num.strip(), flags=re.I)
    m3 = re.fullmatch(r"(\d+[а-я]?)/(\d+[а-я]?)/(\d+[а-я]?)", clean_n, re.I)
    if m3:
        for v in (f"{m3.group(1)}к{m3.group(2)}с{m3.group(3)}", f"{m3.group(1)}к{m3.group(3)}", f"{m3.group(1)}с{m3.group(3)}"):
            kv = address_key(street, v)
            if kv and kv not in seen:
                out.append((kv, True))
                seen.add(kv)
    m2 = re.match(r"^(\d+[а-я]?)[/-](\d+[а-я]?)(.*)$", clean_n, re.I)
    if m2:
        tail = m2.group(3)
        for v in (m2.group(1) + tail, m2.group(2) + tail):
            kv = address_key(street, v)
            if kv and kv not in seen:
                out.append((kv, True))
                seen.add(kv)
    return out


def expand_osm_keys(st: str, num: str, aliases: dict):
    res = []
    k0 = address_key(st, num)
    if k0:
        res.append((k0, False))
        sk_base = (k0[0], " ".join(sorted(k0[1].split())))
        for ak in aliases.get(sk_base, ()):
            if ak != sk_base:
                res.append(((ak[0], ak[1], k0[2]), True))
    clean_n = str(num or "").strip()
    m2 = re.match(r"^(\d+[а-я]?)[/-](\d+[а-я]?)(.*)$", clean_n, re.I)
    if m2:
        tail = m2.group(3)
        for v in (m2.group(1) + tail, m2.group(2) + tail):
            kv = address_key(st, v)
            if kv:
                res.append((kv, True))
    return res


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


def load_gis(aliases):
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
        for k, is_exp in expand_gis_keys(rec.get("A", "")):
            item = (y, lat, lon, is_exp)
            sk = sort_key(k)
            gis_sk[sk].append(item)
            gis_nk[sort_key_nokind(k)].append(item)
            for ak in aliases.get((sk[0], sk[1]), ()):
                if ak != (sk[0], sk[1]):
                    gis_sk[(ak[0], ak[1], sk[2])].append((y, lat, lon, True))
        if lat is not None and lon is not None and rec.get("J") == "Точные координаты":
            gis_pts.append((y, lat, lon))
    return gis_sk, gis_nk, gis_pts


def extract_wikidata_year(entity: dict, min_year: int = 1400) -> int | None:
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
                if min_year <= yr <= 2026:
                    if rank == "preferred":
                        pref_years.append(yr)
                    else:
                        norm_years.append(yr)
        chosen = pref_years if pref_years else norm_years
        if chosen and max(chosen) - min(chosen) <= 3:
            return max(chosen)
    return None


def passes_label_guard(lbl_ru: str) -> bool:
    if not lbl_ru:
        return True
    if INST_RE.search(lbl_ru) and not BLDG_RE.search(lbl_ru):
        return False
    return True


def fetch_json_retry(url: str, timeout: int = 25):
    req = urllib.request.Request(url, headers={"User-Agent": "MskAtlas/1.0 (https://www.mskatlas.ru)"})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception:
            if attempt == 1:
                raise
            time.sleep(3.0)


def resolve_wikipedia_qids(titles: set[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    tlist = sorted(titles)
    for i in range(0, len(tlist), 40):
        batch = tlist[i : i + 40]
        url = (
            "https://ru.wikipedia.org/w/api.php?action=query&prop=pageprops&ppprop=wikibase_item&redirects=1&format=json&titles="
            + urllib.parse.quote("|".join(batch))
        )
        try:
            data = fetch_json_retry(url, timeout=18)
            qobj = data.get("query", {})
            norm_map = {n["from"]: n["to"] for n in qobj.get("normalized", ())}
            redir_map = {r["from"]: r["to"] for r in qobj.get("redirects", ())}
            pages = {}
            for p in qobj.get("pages", {}).values():
                qid = p.get("pageprops", {}).get("wikibase_item")
                if qid and p.get("title"):
                    pages[p["title"]] = qid
            for orig in batch:
                cur = norm_map.get(orig, orig)
                cur = redir_map.get(cur, cur)
                if cur in pages:
                    out[orig] = pages[cur]
        except Exception as exc:
            print(f"  Wikipedia batch {i} error: {exc}", flush=True)
        time.sleep(0.15)
    return out


def fetch_wikidata_entities(qids: set[str]):
    yr_cache: dict[str, int] = {}
    meta_cache: dict[str, dict] = {}
    if WD_CACHE_PATH.exists():
        yr_cache = json.loads(WD_CACHE_PATH.read_text(encoding="utf-8"))
    if WD_META_CACHE_PATH.exists():
        meta_cache = json.loads(WD_META_CACHE_PATH.read_text(encoding="utf-8"))

    missing = sorted(q for q in qids if q not in yr_cache or q not in meta_cache)
    if missing:
        print(f"Fetching {len(missing)} Wikidata entities (claims+labels) in batches of 50...", flush=True)
        for i in range(0, len(missing), 50):
            batch = missing[i : i + 50]
            url = (
                "https://www.wikidata.org/w/api.php?action=wbgetentities&ids="
                + urllib.parse.quote("|".join(batch))
                + "&props=claims|labels&languages=ru|en&format=json"
            )
            try:
                data = fetch_json_retry(url, timeout=20)
                entities = data.get("entities", {})
                for q in batch:
                    ent = entities.get(q, {})
                    yr = extract_wikidata_year(ent, min_year=1450)
                    yr_cache[q] = yr or 0
                    lbls = ent.get("labels", {})
                    lbl_ru = lbls.get("ru", {}).get("value", "")
                    claims = ent.get("claims", {})
                    types = []
                    for st in claims.get("P31", ()):
                        v = st.get("mainsnak", {}).get("datavalue", {}).get("value", {})
                        if isinstance(v, dict) and v.get("id"):
                            types.append(v["id"])
                    demolished = bool(claims.get("P576"))
                    meta_cache[q] = {"lbl": lbl_ru, "t": types, "dem": demolished}
            except Exception as exc:
                print(f"  Wikidata batch {i} error: {exc}", flush=True)
            time.sleep(0.15)
        WD_CACHE_PATH.write_text(json.dumps(yr_cache, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
        WD_META_CACHE_PATH.write_text(json.dumps(meta_cache, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    return yr_cache, meta_cache


def fetch_wikidata_moscow_box():
    if WD_BOX_CACHE_PATH.exists():
        bnds = json.loads(WD_BOX_CACHE_PATH.read_bytes())
    else:
        print("Querying Wikidata SPARQL Moscow architectural box...", flush=True)
        sparql = """
SELECT ?item ?coord ?type ?d571 ?d1619 WHERE {
  SERVICE wikibase:box {
    ?item wdt:P625 ?coord .
    bd:serviceParam wikibase:cornerWest "Point(36.8 55.1)"^^geo:wktLiteral .
    bd:serviceParam wikibase:cornerEast "Point(38.0 56.1)"^^geo:wktLiteral .
  }
  FILTER NOT EXISTS { ?item wdt:P576 ?end }
  FILTER NOT EXISTS { ?item wdt:P276 ?container }
  OPTIONAL { ?item wdt:P31 ?type }
  OPTIONAL { ?item wdt:P571 ?d571 }
  OPTIONAL { ?item wdt:P1619 ?d1619 }
  FILTER(BOUND(?d571) || BOUND(?d1619))
}
"""
        url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(sparql)
        data = fetch_json_retry(url, timeout=30)
        bnds = data["results"]["bindings"]
        WD_BOX_CACHE_PATH.write_bytes(json.dumps(bnds, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

    items = defaultdict(lambda: {"types": set(), "years": set(), "coord": None})
    for b in bnds:
        qid = b["item"]["value"].split("/")[-1]
        if "type" in b:
            items[qid]["types"].add(b["type"]["value"].split("/")[-1])
        if "coord" in b and not items[qid]["coord"]:
            m = re.match(r"Point\(([-\d.]+)\s+([-\d.]+)\)", b["coord"]["value"])
            if m:
                items[qid]["coord"] = (float(m.group(1)), float(m.group(2)))
        for dk in ("d571", "d1619"):
            if dk in b:
                ym = re.match(r"^[+-]?(\d{4})-", b[dk]["value"])
                if ym and 1450 <= int(ym.group(1)) <= 2026:
                    items[qid]["years"].add(int(ym.group(1)))

    filtered = {}
    for qid, info in items.items():
        if not info["coord"] or not info["years"]:
            continue
        if info["types"] & WD_STRICT_DENY:
            continue
        if not (info["types"] & WD_BLDG_ALLOW):
            continue
        yr = min(info["years"])
        if max(info["years"]) - yr > 25:
            continue
        filtered[qid] = (info["coord"][0], info["coord"][1], yr)
    return filtered


def parse_physical_date(tags):
    for key in ("start_date", "building:start_date", "construction_date"):
        m = re.search(r"(1[5-9]\d\d|20[0-2]\d)", tags.get(key) or "")
        if m:
            y = int(m.group(1))
            if 1500 <= y <= 2026:
                return y
    return 0


def scan_osm(undated_ids: set[str]):
    osm_wd: dict[str, str] = {}
    osm_wp: dict[str, str] = {}
    osm_direct_yr: dict[str, int] = {}
    osm_raw_addr: dict[str, list[tuple[str, str]]] = {}
    part_polys = []
    part_years = []
    site_polys = []
    site_years = []

    CAMPUS_AMENITY = {"school", "kindergarten", "hospital", "clinic", "university", "college"}

    class Handler(osmium.SimpleHandler):
        def area(self, a):
            t = a.tags
            oid = str(a.id)
            b = t.get("building")
            if oid in undated_ids:
                wd = t.get("wikidata", "")
                m_wd = re.fullmatch(r"Q\d+", wd.strip())
                if m_wd:
                    osm_wd[oid] = m_wd.group(0)
                wp = t.get("wikipedia", "")
                if wp.startswith("ru:"):
                    osm_wp[oid] = wp[3:].split("#", 1)[0].strip()
                yr = osm_year(t)
                if yr:
                    osm_direct_yr[oid] = yr
                st = t.get("addr:street") or t.get("addr:place")
                hn = t.get("addr:housenumber")
                if st and hn:
                    osm_raw_addr[oid] = [(st, part.strip()) for part in hn.split(";") if part.strip()]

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
            elif not b:
                am = t.get("amenity")
                if am in CAMPUS_AMENITY or "historic" in t:
                    sy = parse_physical_date(t)
                    if sy:
                        try:
                            ring = [(n.lon * X, n.lat * Y) for n in next(iter(a.outer_rings()))]
                        except Exception:
                            return
                        if len(ring) >= 3:
                            poly = Polygon(ring).buffer(0)
                            if not poly.is_empty and poly.area > 0:
                                site_polys.append(poly)
                                site_years.append(sy)

    Handler().apply_file(str(REPORTS / "moscow-20261213.osm.pbf"), locations=True)
    part_tree = STRtree(part_polys) if part_polys else None
    site_tree = STRtree(site_polys) if site_polys else None
    return osm_wd, osm_wp, osm_direct_yr, osm_raw_addr, part_polys, part_years, part_tree, site_polys, site_years, site_tree


def main():
    aliases = load_street_aliases()
    print("Loading GIS ZhKH...", flush=True)
    gis_sk, gis_nk, gis_pts = load_gis(aliases)

    tile_paths = sorted(HM_DIR.glob("t*.json"))
    hm_rows: dict[str, list] = {}
    for p in tile_paths:
        for r in json.loads(p.read_bytes()):
            if r[0] not in hm_rows:
                hm_rows[r[0]] = r

    undated_ids = {oid for oid, r in hm_rows.items() if not r[2]}
    prev_dated_count = len(hm_rows) - len(undated_ids)
    print(f"House-map unique: {len(hm_rows)}, dated: {prev_dated_count}, undated: {len(undated_ids)}", flush=True)

    print("Scanning OSM PBF...", flush=True)
    osm_wd, osm_wp, osm_direct_yr, osm_raw_addr, part_polys, part_years, part_tree, site_polys, site_years, site_tree = scan_osm(undated_ids)
    print(f"  OSM wd={len(osm_wd)}, wp={len(osm_wp)}, direct_yr={len(osm_direct_yr)}, parts={len(part_polys)}, sites={len(site_polys)}", flush=True)

    wp_qids = resolve_wikipedia_qids(set(osm_wp.values())) if osm_wp else {}
    for oid, title in osm_wp.items():
        if oid not in osm_wd and title in wp_qids:
            osm_wd[oid] = wp_qids[title]

    wd_box = fetch_wikidata_moscow_box()
    all_qids = set(osm_wd.values()) | set(wd_box.keys())
    wd_yr_cache, wd_meta_cache = fetch_wikidata_entities(all_qids)
    print(f"  Wikidata box candidates: {len(wd_box)}, cached entities: {len(wd_meta_cache)}", flush=True)

    hm_polys: dict[str, Polygon] = {}
    hm_centers: dict[str, tuple[float, float]] = {}
    dated_polys_list = []
    dated_meta_list = []
    undated_poly_ids = []
    undated_poly_list = []

    for oid, r in hm_rows.items():
        outer = decode_hm_ring(r[1][0][0])
        if len(outer) < 3:
            continue
        poly = Polygon([(u * X, v * Y) for u, v in outer]).buffer(0)
        if poly.is_empty or poly.area <= 0:
            continue
        hm_polys[oid] = poly
        hm_centers[oid] = (sum(u for u, _ in outer) / len(outer), sum(v for _, v in outer) / len(outer))
        if r[2]:
            dated_polys_list.append(poly)
            dated_meta_list.append((oid, r[2], r[4]))
        else:
            undated_poly_ids.append(oid)
            undated_poly_list.append(poly)

    dated_tree = STRtree(dated_polys_list)
    undated_tree = STRtree(undated_poly_list) if undated_poly_list else None

    # Precompute spatial matches from unclaimed GIS points (not within 18m of an already-dated polygon)
    unclaimed_gis_pts = []
    for y, lat, lon in gis_pts:
        pt = Point(lon * X, lat * Y)
        if len(dated_tree.query(pt.buffer(18), predicate="intersects")):
            continue
        unclaimed_gis_pts.append((y, pt))
    unclaimed_gis_tree = STRtree([p for _, p in unclaimed_gis_pts]) if unclaimed_gis_pts else None

    # Precompute nearest undated >=100m2 footprint for buffered unclaimed GIS points
    unclaimed_closest_oid: dict[int, set[str]] = defaultdict(set)
    if undated_tree is not None:
        for gi, (gy, gpt) in enumerate(unclaimed_gis_pts):
            # Exact containment first
            exact = [undated_poly_ids[i] for i in undated_tree.query(gpt, predicate="within") if hm_polys[undated_poly_ids[i]].area >= 100 and hm_rows[undated_poly_ids[i]][3] != 1]
            if len(exact) == 1:
                unclaimed_closest_oid[gi].add(exact[0])
            elif not exact:
                near = [(hm_polys[undated_poly_ids[i]].distance(gpt), undated_poly_ids[i]) for i in undated_tree.query(gpt.buffer(10), predicate="intersects") if hm_polys[undated_poly_ids[i]].area >= 100 and hm_rows[undated_poly_ids[i]][3] != 1]
                if near:
                    near.sort()
                    if len(near) == 1 or near[1][0] - near[0][0] >= 3.0:
                        unclaimed_closest_oid[gi].add(near[0][1])

    # Precompute Wikidata spatial point-in-polygon hits (filtered by label guard & strict P31)
    wd_spatial_hits: dict[str, list[tuple[int, str]]] = defaultdict(list)
    if undated_tree is not None:
        for qid, (lon, lat, yr_box) in wd_box.items():
            meta = wd_meta_cache.get(qid, {})
            if meta.get("dem"):
                continue
            types = set(meta.get("t", ()))
            if types & WD_STRICT_DENY or not (types & WD_BLDG_ALLOW):
                continue
            if not passes_label_guard(meta.get("lbl", "")):
                continue
            yr = wd_yr_cache.get(qid) or yr_box
            if not (1450 <= yr <= 2026):
                continue
            pt = Point(lon * X, lat * Y)
            cands = [undated_poly_ids[i] for i in undated_tree.query(pt, predicate="within")]
            if not cands:
                cands = [undated_poly_ids[i] for i in undated_tree.query(pt.buffer(3.0), predicate="intersects") if hm_polys[undated_poly_ids[i]].area >= 60]
            if len(cands) == 1:
                wd_spatial_hits[cands[0]].append((yr, qid))

    # Precompute existing campus sites safe from disagreement with already-dated footprints inside them
    valid_site_indices = set()
    for si, spoly in enumerate(site_polys):
        sy = site_years[si]
        inside_dated = [dated_meta_list[i][1] for i in dated_tree.query(spoly, predicate="intersects") if dated_polys_list[i].intersection(spoly).area >= 0.5 * dated_polys_list[i].area]
        if inside_dated and any(abs(dy - sy) > 5 for dy in inside_dated):
            continue
        valid_site_indices.add(si)

    updates: dict[str, tuple[int, object]] = {}
    stats = Counter()

    # Pass 1: Tier 1 (GIS), Tier 3 (Wikidata direct + spatial), Tier 4 (OSM direct, parts, campus)
    for oid, r in hm_rows.items():
        if r[2] or oid not in hm_polys:
            continue
        poly = hm_polys[oid]
        cx, cy = hm_centers[oid]
        area_m2 = poly.area
        lvl = r[3]

        new_y = 0
        new_cit: object = 0

        # Tier 1: Enhanced GIS ZhKH address + distance check
        sk_ys = set()
        nk_ys = set()
        raw_pairs = list(r[5]) + list(osm_raw_addr.get(oid, ()))
        for st, num in raw_pairs:
            for k, is_osm_exp in expand_osm_keys(st, num, aliases):
                for y, la, lo, is_gis_exp in gis_sk.get(sort_key(k), ()):
                    exp = is_osm_exp or is_gis_exp
                    if exp and (lvl == 1 or area_m2 < 100 or la is None):
                        continue
                    max_d = 55.0 if exp else 120.0
                    if la is None or math.hypot((lo - cx) * X, (la - cy) * Y) <= max_d:
                        sk_ys.add(y)
                for y, la, lo, is_gis_exp in gis_nk.get(sort_key_nokind(k), ()):
                    exp = is_osm_exp or is_gis_exp
                    if la is None:
                        continue
                    if exp and (lvl == 1 or area_m2 < 100):
                        continue
                    max_d = 55.0 if exp else 80.0
                    if math.hypot((lo - cx) * X, (la - cy) * Y) <= max_d:
                        nk_ys.add(y)

        if len(sk_ys) == 1:
            new_y, new_cit = next(iter(sk_ys)), "gis"
            stats["gis_addr"] += 1
        elif len(nk_ys) == 1:
            new_y, new_cit = next(iter(nk_ys)), "gis"
            stats["gis_nk_addr"] += 1
        elif unclaimed_gis_tree is not None and area_m2 >= 100 and lvl != 1:
            ug_hits = unclaimed_gis_tree.query(poly.buffer(10), predicate="intersects")
            ug_ys = {unclaimed_gis_pts[gi][0] for gi in ug_hits if oid in unclaimed_closest_oid.get(gi, ())}
            if len(ug_ys) == 1:
                new_y, new_cit = next(iter(ug_ys)), "gis"
                stats["gis_unclaimed_pt"] += 1

        # Tier 3A: Direct OSM wikidata/wikipedia tag
        if not new_y and oid in osm_wd:
            qid = osm_wd[oid]
            yr = wd_yr_cache.get(qid, 0)
            meta = wd_meta_cache.get(qid, {})
            if yr and not meta.get("dem") and not (set(meta.get("t", ())) & {"Q19860854"}) and passes_label_guard(meta.get("lbl", "")):
                new_y, new_cit = yr, f"wd:{qid}"
                stats["wd_direct"] += 1

        # Tier 3B: Wikidata spatial point-in-polygon
        if not new_y and oid in wd_spatial_hits:
            wh = wd_spatial_hits[oid]
            wyrs = [y for y, _ in wh]
            if max(wyrs) - min(wyrs) <= 5:
                new_y = min(wyrs)
                new_cit = f"wd:{wh[0][1]}"
                stats["wd_spatial"] += 1

        # Tier 4A: Direct OSM tag or building:part overlap
        if not new_y and oid in osm_direct_yr:
            new_y, new_cit = osm_direct_yr[oid], 0
            stats["osm_direct"] += 1
        if not new_y and part_tree is not None:
            phits = part_tree.query(poly, predicate="intersects")
            pys = [part_years[idx] for idx in phits if poly.intersection(part_polys[idx]).area >= 0.5 * part_polys[idx].area]
            if pys and max(pys) - min(pys) <= 3:
                new_y, new_cit = max(pys), 0
                stats["osm_part"] += 1

        # Tier 4B: Enclosing campus ground with physical start_date
        if not new_y and site_tree is not None and area_m2 >= 160 and lvl != 1:
            shits = [si for si in site_tree.query(poly, predicate="intersects") if si in valid_site_indices and poly.intersection(site_polys[si]).area >= 0.85 * area_m2]
            sys_set = {site_years[si] for si in shits}
            if len(sys_set) == 1:
                new_y, new_cit = next(iter(sys_set)), 0
                stats["osm_campus"] += 1

        if new_y:
            updates[oid] = (new_y, new_cit)

    # Pass 2 (Tier 2): Exact same-address dated sibling propagation within 95 m
    dated_by_addr = defaultdict(list)
    for oid, r in hm_rows.items():
        yr = r[2] or updates.get(oid, (0, 0))[0]
        cit = r[4] if r[2] else updates.get(oid, (0, 0))[1]
        if not yr or oid not in hm_polys or len(r[5]) != 1:
            continue
        ak = address_key(r[5][0][0], r[5][0][1])
        if ak:
            sk = (r[6], ak[0], " ".join(sorted(ak[1].split())), ak[2])
            dated_by_addr[sk].append((yr, r[3], cit, hm_centers[oid], hm_polys[oid].area))

    for oid, r in hm_rows.items():
        if r[2] or oid in updates or oid not in hm_polys or len(r[5]) != 1:
            continue
        area_m2 = hm_polys[oid].area
        if area_m2 < 90:
            continue
        ak = address_key(r[5][0][0], r[5][0][1])
        if not ak:
            continue
        sk = (r[6], ak[0], " ".join(sorted(ak[1].split())), ak[2])
        cx, cy = hm_centers[oid]
        lvl = r[3]
        near = [
            it for it in dated_by_addr.get(sk, ())
            if math.hypot((it[3][0] - cx) * X, (it[3][1] - cy) * Y) <= 95.0
            and area_m2 >= 0.2 * it[4]
            and not (lvl == 1 and it[1] >= 3)
        ]
        ys = {it[0] for it in near}
        if len(ys) == 1:
            updates[oid] = (next(iter(ys)), near[0][2])
            stats["same_addr_sibling"] += 1

    print(f"House-map NEW enrichment stats: {dict(stats)} (new +{len(updates)})", flush=True)

    # Add new updates to dated lists for dmap IoU sync
    for oid, (ny, ncit) in updates.items():
        if oid in hm_polys:
            dated_polys_list.append(hm_polys[oid])
            dated_meta_list.append((oid, ny, ncit))

    # Write updated house-map tiles (strictly never overwrite existing non-zero r[2])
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

    # Sync enriched years into assets/dmap/*.json (strictly never overwrite existing non-zero b[2])
    hm_tree = STRtree(dated_polys_list)
    ug_dmap_tree = unclaimed_gis_tree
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
                other = dated_polys_list[idx]
                inter = poly.intersection(other).area
                iou = inter / (poly.area + other.area - inter)
                if iou > best_iou:
                    best_iou, best_meta = iou, dated_meta_list[idx]
            new_y = 0
            new_cit: object = 0
            if best_iou >= 0.72 and best_meta is not None:
                _, new_y, new_cit = best_meta
                dmap_stats["from_hm_iou"] += 1
            elif b[3] and ug_dmap_tree is not None and poly.area >= 100 and b[1] != 1:
                in_ys = {unclaimed_gis_pts[i][0] for i in ug_dmap_tree.query(poly, predicate="contains")}
                if len(in_ys) == 1:
                    new_y, new_cit = next(iter(in_ys)), "gis"
                    dmap_stats["from_gis_in"] += 1
            if new_y:
                b[2] = new_y
                if new_cit:
                    b[5:] = [new_cit]
                changed = True
        if changed:
            dmap_stats["districts"] += 1
            p.write_bytes(json.dumps(dm, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

    print(f"Updated dmap: {dict(dmap_stats)}", flush=True)

    # Preserve and merge tools/data/enriched_years.json!
    prev_enriched = {}
    if ENRICHED_OUT.exists():
        prev_enriched = json.loads(ENRICHED_OUT.read_text(encoding="utf-8"))
    for oid, (yr, cit) in updates.items():
        if oid not in prev_enriched or not prev_enriched[oid][0]:
            prev_enriched[oid] = [yr, cit]
    ENRICHED_OUT.write_text(json.dumps(prev_enriched, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    final_total = len(hm_rows)
    final_dated = prev_dated_count + len(updates)
    final_old_total = sum(1 for r in hm_rows.values() if r[6] < 125)
    final_old_dated = sum(1 for oid, r in hm_rows.items() if r[6] < 125 and (r[2] or oid in updates))
    print(f"FINAL house-map dated: {final_dated}/{final_total} (Old Moscow: {final_old_dated}/{final_old_total})", flush=True)


if __name__ == "__main__":
    main()
