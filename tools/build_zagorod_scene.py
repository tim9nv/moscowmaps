"""Rebuild verified park outlines from local OSM API map.json extracts.

uv run --python 3.14 --with shapely python tools/build_zagorod_scene.py <extract-dir> <YYYY-MM-DD>

Supply <slug>.source.tmp files from https://api.openstreetmap.org/api/0.6/map.json?bbox=
Arkhangelskoye 37.2673,55.7770,37.302,55.7980
Elk station    37.7590,55.870,37.808,55.893
Abramtsevo     37.956,56.231,37.976,56.242
Ethnomir       36.405,55.235,36.443,55.261
Vorobi         36.763,55.151,36.799,55.166
Only import matching closed relation rings. Never connect points by guessed paths.
"""
import json
import math
import sys
from pathlib import Path
from datetime import date
from shapely import LineString, Point, Polygon, polygonize, union_all

root = Path(__file__).resolve().parents[1]
out = root / 'tools/data/zagorod_scene'
config = {
    'marfino': ('Усадьба Марфино', 'Московская область', [16770036], 'На карте показана территория, включая участки, которые могут быть закрыты для посетителей.'),
    'muranovo': ('Усадьба Мураново', 'Московская область', ['way/102526627'], 'На карте показана территория, включая участки, которые могут быть закрыты для посетителей.'),
    'ostafevo': ('Усадьба Остафьево', 'Москва', [2030479], 'На карте показана территория, включая участки, которые могут быть закрыты для посетителей.'),
    'shahmatovo': ('Усадьба Шахматово', 'Московская область', ['way/132573668'], 'На карте показана территория, включая участки, которые могут быть закрыты для посетителей.'),
    'vyazemy-zaharovo': ('Усадьба Вязёмы', 'Московская область', [11784677], 'На карте показана территория, включая участки, которые могут быть закрыты для посетителей.'),
    'yaropolec': ('Ярополец · две усадьбы', 'Московская область', [20424405, 20424407], 'На карте показана территория, включая участки, которые могут быть закрыты для посетителей.'),
    'gorki-leninskie': ('Горки Ленинские · парк', 'Московская область', [5580896], 'На карте показана территория, включая участки, которые могут быть закрыты для посетителей.'),
    'serednikovo': ('Парк Середниково', 'Московская область', [17037479], 'На карте показана территория, включая участки, которые могут быть закрыты для посетителей.'),
    'arhangelskoe': ('Архангельское', 'Красногорск · Московская область', [2874968],
        'Вход в парк по билету. Проверьте зимний режим и открытые входы на сайте музея arhangelskoe.su.'),
    'losinaya-biostantsiya': ('Лосиная биостанция', 'Лосиный остров · Московская область', [19451228, 7068283],
        'Показан участок биостанции и вольеров. Посещение платное, условия доступа к тропам и запись уточните на losinyiostrov.ru.'),
    'abramtsevo': ('Музей-заповедник «Абрамцево»', 'Абрамцево · Московская область', [2253389],
        'Перед выездом уточните часы работы музея и парка и условия посещения усадебного дома.'),
    'etnomir': ('Этномир', 'Боровский район · Калужская область', [8334682],
        'Вход по билету. Уточните, какие программы входят в стоимость на выбранную дату.'),
    'vorobi': ('Парк птиц «Воробьи»', 'Калужская область', ['way/93553238'],
        'Показан участок парка, для которого есть размеченная граница. Проверьте условия посещения обеих территорий на сайте парка.')
}


def build(slug, folder, stamped):
    name, district, ids, note = config[slug]
    data = json.loads((folder / (slug + '.source.tmp')).read_text('utf-8'))['elements']
    nodes = {a['id']: (a['lon'], a['lat']) for a in data if a['type'] == 'node'}
    ways = {a['id']: a for a in data if a['type'] == 'way'}
    rels = {a['id']: a for a in data if a['type'] == 'relation'}
    coords = lambda w: [nodes[n] for n in ways[w]['nodes']]
    parts = []
    for r in ids:
        if isinstance(r, str):
            seq = coords(int(r.split('/')[1]))
            assert seq[0] == seq[-1]
            parts.append(Polygon(seq))
            continue
        assert all(m['role'] == 'outer' and m['type'] == 'way' for m in rels[r]['members'])
        paths = [LineString(coords(m['ref'])) for m in rels[r]['members']]
        shape = polygonize(paths)
        assert not shape.is_empty and all(shape.covers(x) for x in paths)
        parts += list(shape.geoms)
    area = union_all(parts)
    assert area.is_valid
    c = list(area.centroid.coords[0])
    factor = 111320 * math.cos(math.radians(c[1]))
    def project(lon, lat):
        return [round((lon - c[0]) * factor, 1), round((c[1] - lat) * 111250, 1)]
    def line(ls):
        return [project(x, y) for x, y in ls.coords]
    rings = [line(g.exterior) for g in (area.geoms if area.geom_type == 'MultiPolygon' else [area])]
    trails = {}
    def add(part, k):
        if part.is_empty:
            return
        if part.geom_type == 'LineString':
            seg = line(part)
            if len(set(map(tuple, seg))) > 1:
                trails.setdefault(k, []).append(seg)
        elif hasattr(part, 'geoms'):
            for geom in part.geoms:
                add(geom, k)
    for w, way in ways.items():
        t = way.get('tags', {})
        hw, surf = t.get('highway'), t.get('surface')
        if hw not in ('path', 'footway', 'pedestrian', 'steps') or t.get('area') == 'yes':
            continue
        if t.get('access') in ('private','no') or t.get('foot') in ('private','no'):
            continue
        kind = 'steps' if hw == 'steps' else 'unknown'
        if kind != 'steps':
            if surf in ('paved','asphalt','concrete','paving_stones'):
                kind = 'paved'
            elif surf in ('gravel','dirt','earth','ground','unpaved','sand'):
                kind = 'unpaved'
            elif surf == 'wood':
                kind = 'boardwalk'
        add(LineString(coords(w)).intersection(area), kind)
    text = (root / 'zagorod' / slug / 'index.html').read_text('utf-8')
    marks, _ = json.JSONDecoder().raw_decode(text.split('window.ZG={points:')[1])
    allpoints = json.loads((root / 'zagorod'/slug/'places.json').read_text('utf-8'))['places']
    points = []
    for lat, lon, title, info, *_ in marks:
        if area.distance(Point(lon,lat))>.0005:
            continue
        points.append([*project(lon,lat), 'story', title, info])
    for lat,lon,k,title,*_ in allpoints:
        if k not in ('sight','museum','art','wc','food','view','church') or not title or not area.covers(Point(lon,lat)):
            continue
        x,y = project(lon,lat)
        if any(math.hypot(x-a[0],y-a[1])<20 for a in points):
            continue
        points.append([x,y,'sight' if k=='church' else k,title])
    assert trails and points
    obj = dict(id='z-'+slug,slug=slug,name=name,alias='',d=district,area='',c=c,b=rings,t=trails,p=points,
               source='Контуры и дорожки © OpenStreetMap, выгрузка '+stamped.strftime('%d.%m.%Y')+'.',
               note=note+' Уточняйте доступность проходов перед поездкой.')
    out.mkdir(exist_ok=True,parents=True)
    (out/(slug+'.json')).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    print(slug, len(rings),sum(map(len,trails.values())),len(points))

if __name__ == '__main__':
    for slug in config:
        build(slug, Path(sys.argv[1]), date.fromisoformat(sys.argv[2]))
