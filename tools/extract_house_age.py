"""Возраст жилых домов по районам из OpenStreetMap и Дом.МинЖКХ -> tools/data/house_age.json
Запуск: python3 tools/extract_house_age.py /tmp/moscow.osm.pbf
Берём только жилые дома (building=apartments|residential|house|detached|semidetached_house|terrace|dormitory)
с годом постройки в start_date / building:start_date / construction_date. Без года — не учитываем, долю таких пишем в файл.
"""
import osmium, json, sys, os, datetime
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
from house_years import RESIDENTIAL, load_verified, osm_year, outline_fingerprint, resolve_year
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
verified = load_verified()
with open(f'{REPO}/tools/data/district_year_sources.json', encoding='utf-8') as src:
    manual = {r['id']: (r.get('osm_outline', key), r['year'])
              for key, r in json.load(src).items() if r.get('manual')}
enriched_path = os.path.join(REPO, 'tools', 'data', 'enriched_years.json')
enriched = json.load(open(enriched_path, encoding='utf-8')) if os.path.exists(enriched_path) else {}
BINS = [
    (0, 1956, 'до 1957'),
    (1957, 1968, '1957–1968'),
    (1969, 1980, '1969–1980'),
    (1981, 1991, '1981–1991'),
    (1992, 2010, '1992–2010'),
    (2011, 9999, 'с 2011'),
]
pts = []
part_pts = []
class H(osmium.SimpleHandler):
    def area(self, a):
        b = a.tags.get('building')
        bp = a.tags.get('building:part')
        is_b = b in RESIDENTIAL or str(a.id) in verified['houses']
        if is_b:
            try:
                ring = [(n.lon, n.lat) for n in next(iter(a.outer_rings()))]
            except Exception:
                return
            if ring:
                is_res = b in RESIDENTIAL
                year, source_id = resolve_year(verified['houses'], a, ring, is_residential=is_res)
                # Count a document-backed date only for the same building and geometry.
                proof = manual.get(str(a.id))
                manual_match = bool(is_res and not year and proof and proof[0] == outline_fingerprint(ring))
                if manual_match:
                    year = proof[1]
                if not year and str(a.id) in enriched:
                    year = enriched[str(a.id)][0]
                if not is_res and source_id >= 0:
                    return
                geom = shape({'type': 'Polygon', 'coordinates': [ring]})
                pts.append([sum(x for x, _ in ring) / len(ring), sum(y for _, y in ring) / len(ring), year, source_id, geom, manual_match])
        if bp and bp not in ('no', 'construction', 'demolished', 'proposed', 'ruins'):
            py = osm_year(a.tags)
            if py:
                try:
                    ring = [(n.lon, n.lat) for n in next(iter(a.outer_rings()))]
                    if ring:
                        part_pts.append((Point(sum(x for x, _ in ring) / len(ring), sum(y for _, y in ring) / len(ring)), py))
                except Exception:
                    pass
source_path = sys.argv[1]
with osmium.io.Reader(source_path) as reader:
    source_timestamp = reader.header().get('osmosis_replication_timestamp')
H().apply_file(source_path, locations=True)
if part_pts:
    ptree = STRtree([pt for pt, _ in part_pts])
    for row in pts:
        if row[2] == 0:
            hits = ptree.query(row[4], predicate='covers')
            if len(hits):
                pys = [part_pts[i][1] for i in hits]
                if pys and max(pys) - min(pys) <= 3:
                    row[2] = max(pys)
                    row[3] = 0
feats = json.load(open(f'{REPO}/tools/data/districts.json', encoding='utf-8'))['features']
slugs = {n: s for s, n, _ in json.load(open(f'{REPO}/tools/data/districts_list.json', encoding='utf-8'))}
geoms = [shape(f['geometry']).buffer(0) for f in feats]; tree = STRtree(geoms)
res = {slugs[f['properties']['n']]: {'all': 0, 'dated': 0, 'verified': 0, 'bins': [0] * len(BINS)} for f in feats}
for lon, lat, y, source_id, _, manual_match in pts:
    p = Point(lon, lat)
    for i in tree.query(p):
        if geoms[i].contains(p):
            r = res[slugs[feats[i]['properties']['n']]]; r['all'] += 1
            if y:
                r['dated'] += 1
                r['verified'] += bool(source_id) or manual_match
                if source_id < 0 or manual_match:
                    r['reviewed'] = r.get('reviewed', 0) + 1
                for k, (a, b, _) in enumerate(BINS):
                    if a <= y <= b: r['bins'][k] += 1; break
            break
source_date = source_timestamp[:10] if source_timestamp else datetime.date.today().isoformat()
out = {'date': source_date, 'source': 'OpenStreetMap', 'bins': [b[2] for b in BINS], 'districts': res}
if verified['date']:
    out['verification'] = {'date': verified['date'], 'source': verified['source']}
json.dump(out, open(f'{REPO}/tools/data/house_age.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
tot = sum(r['all'] for r in res.values()); dt = sum(r['dated'] for r in res.values())
print(f'жилых домов {tot}, с годом {dt} ({dt / max(tot, 1):.0%})')
for s in ('otradnoe', 'arbat', 'kurkino', 'vostochnyy', 'kotlovka'): print(s, res[s])
