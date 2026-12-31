"""Generate the search index and loadable map layers. Run python tools/park_scene/build.py."""
from pathlib import Path
from streets import street_lines, local_roads
from buildings import load_buildings, near_park
import base64, json, gzip, re, math, html

here = Path(__file__).resolve().parent
site = here.parents[1]
catalog = site / 'parks' / 'catalog'
def read(filename):
    return json.loads((catalog / filename).read_text('utf-8-sig'))

parks = read('parks.json')
places = read('places.json')
walks = read('walks.json')
geometry = {}
for path in catalog.glob('trails-*.txt'):
    geometry.update(json.loads(gzip.decompress(base64.b64decode(path.read_bytes()))))

def project(lon, lat):
    return [round((lon - lng) * factor, 1), round((y - lat) * 111250, 1)]

def compile_data(p):
    global lng, y, factor
    i = p['id']
    lng, y = p['center']
    factor = 111320 * math.cos(math.radians(y))
    g = geometry[i]
    slug = p['url'].strip('./')
    source = (catalog.parent / slug / 'index.html').read_text('utf-8')
    lead = (re.findall(r'<p id="intro">(.*?)</p>', source) or [''])[0]
    district = (re.findall(r'в район(?:е|ах) (.*?), площадь', lead) or [''])[0]
    district = {'9':'Свиблово, Ростокино и Медведково','76':'Бабушкинский и Южное Медведково','86':'Южное Медведково и Отрадное','134':'Отрадное','64':'Северное Бутово','84':'Котловка','216':'Прежняя площадка · Пресненский'}.get(i, district)
    name = p['name'][0].upper() + p['name'][1:]
    area = (re.findall(r'([\d,]+) км²', lead) or [''])[0]
    district = {'85':'Аэропорт', '14':'СВАО · Ботаническая улица'}.get(i, district)
    note = ''
    if i in {'64','84','85','134','216'}:
        note = html.unescape(re.sub('<.*?>','',lead)).replace('; ','. ').replace('На карте ниже','На карте').replace(': она','. Она').replace('. дату','. Дату').replace('. подтверждения','. Подтверждения')
    elif i == '198':
        note = 'Новая площадка сада Сеченовского университета на Крылатской улице, 18а. Уточните условия посещения перед поездкой.'
    points = []
    for stop in walks.get(i, {}).get('places', []):
        points.append([*project(stop['lon'],stop['lat']), 'story',stop['name'],stop.get('description','')])
    for lat, lon, kind, title in places['parks'].get(i, []):
        points.append([*project(lon, lat), kind, title])
    # Named links from the guides must survive changes in OSM order.
    highlights = {}
    if slug == 'suvorovskiy-park':
        highlights['gorodische'] = next(j for j,p in enumerate(points) if p[3]=='Кунцевское городище')
    if slug == 'chobotovskiy-les':
        play = sorted((p[0],j) for j,p in enumerate(points) if p[2]=='play')
        assert len(play)==3, 'Review west, central and east playgrounds in Chobotovskiy Les'
        highlights = dict(zip(('west','middle','east'),(j for x,j in play)))
    if slug == 'park-bittsa':
        highlights['memorial'] = next(j for j,p in enumerate(points) if p[2]=='sight' and 'Павшим' in p[3])
        highlights['play'] = max((p[0],j) for j,p in enumerate(points) if p[2]=='play')[1]
    rings = [[project(*xy) for xy in ring] for ring in g['b']]
    lines = {k:[[project(lon,lat) for lat,lon in seg] for seg in v] for k,v in g['t'].items()}
    assert rings and all(len(x)>2 for x in rings)
    alias = p.get('short', '') + (' Цицина Марфино Останкинский' if i == '14' else '')
    extra_aliases = {
        '21': ' ВДНХ Выставка достижений народного хозяйства',
        '3': ' Царицыно',
        '8': ' Царицыно',
        '48': ' Парк Горького ЦПКиО Музеон Нескучный сад',
        '9': ' Парк Яуза Отрадное Свиблово Медведково',
        '86': ' Долина Чермянки Яуза Отрадное',
        '134': ' Парк Отрадное Яуза',
    }
    alias += extra_aliases.get(i, '')
    return dict(id=i,slug=slug,name=name,alias=alias,d=district,area=area,note=note,c=p['center'],b=rings,t=lines,p=points,highlights=highlights)


def write(path, value):
    body = json.dumps(value,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
    if not path.exists() or path.read_bytes()!=body:
        path.write_bytes(body)


def main():
    directory = catalog / 'scene'
    directory.mkdir(exist_ok=True)
    metadata = []
    water = json.loads((here / 'park-water.json').read_text('utf-8'))
    paths = json.loads((here / 'park-paths.json').read_text('utf-8'))
    extras = json.loads((here / 'park-extras.json').read_text('utf-8'))
    feat_path = here / 'park-features.json'
    features = json.loads(feat_path.read_text('utf-8')) if feat_path.exists() else {}
    roads, houses = list(street_lines()), load_buildings()

    def pt_in_ring(x, y, ring):
        inside = False
        n = len(ring)
        j = n - 1
        for i in range(n):
            xi, yi = ring[i]
            xj, yj = ring[j]
            if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-9) + xi):
                inside = not inside
            j = i
        return inside

    def apply_features(obj):
        f = features.get(obj['id'])
        if not f:
            return
        hs = obj.get('houses') or []
        bstyles = f.get('bstyle') or []
        if hs and bstyles:
            # Precompute building centroids & radii
            bmeta = []
            for h in hs:
                ring = h[1]
                xs = [pt[0] for pt in ring]; ys = [pt[1] for pt in ring]
                cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
                rad = math.hypot(max(xs) - min(xs), max(ys) - min(ys)) / 2
                bmeta.append((h, ring, cx, cy, rad))
            for bx, by, code in bstyles:
                hit = None
                for h, ring, cx, cy, rad in bmeta:
                    if pt_in_ring(bx, by, ring):
                        hit = h
                        break
                if hit is None:
                    best_d = 1e9
                    for h, ring, cx, cy, rad in bmeta:
                        d = math.hypot(bx - cx, by - cy)
                        if d < max(rad, 28.0) and d < best_d:
                            best_d = d; hit = h
                if hit is not None:
                    while len(hit) < 5:
                        hit.append(0 if len(hit) != 4 else '')
                    hit[4] = code
        lm = f.get('lm') or []
        if lm:
            clean_lm = []
            for item in lm:
                lx, ly = item[0], item[1]
                if any(pt_in_ring(lx, ly, h[1]) for h in hs):
                    continue
                clean_lm.append(item)
            if clean_lm:
                obj['lm'] = clean_lm
        if f.get('woods'):
            obj['woods'] = f['woods']

    def save(obj):
        uid = obj['id']
        assert re.fullmatch(r'(?:\d+|z-[a-z0-9-]+)', uid) and re.fullmatch(r'[a-z0-9-]+',obj['slug'])
        assert obj['b'] and all(len(r) >= 3 for r in obj['b'])
        assert all(p[2] in {'play','sight','wc','food','art','view','museum','story','water'} for p in obj['p'])
        apply_features(obj)
        meta = {k:obj.pop(k) for k in ('id','name','alias','slug','d','area','c')}
        for opt_k in ('np', 'ds'):
            if opt_k in obj:
                meta[opt_k] = obj.pop(opt_k)
        metadata.append(meta)
        write(directory / (uid+'.json'), obj)

    for p in parks:
        uid = p['id']
        obj = compile_data(p)
        obj['p'].extend(extras.get(uid,[]))
        if uid in paths:
            obj['t']=paths[uid]
            obj['pathDate']='13.12.2026'
        outline = geometry[uid]['b']
        obj['roads'] = local_roads(p, outline, roads)
        obj['houses'] = near_park(p, outline, houses)
        if uid in water:
            obj['water'] = water[uid]
        save(obj)
    extra_path = here / 'extra-parks.json'
    extra_parks = json.loads(extra_path.read_text('utf-8')) if extra_path.exists() else []
    for obj in extra_parks:
        save(dict(obj))
    for path in sorted((site/'tools/data/zagorod_scene').glob('*.json')):
        obj = json.loads(path.read_text(encoding='utf-8-sig'))
        assert obj['id']=='z-'+path.stem and obj['slug']==path.stem
        obj['slug'] = obj['id']
        save(obj)
    assert len({p['slug'] for p in metadata})==len({p['id'] for p in metadata})==len(metadata)
    write(directory/'index.json', {'date': places['date'], 'parks':metadata})
    # Keep the use flags and the published set of rings in sync.
    import building_use
    building_use.main()
    print('Urban',len(parks)+len(extra_parks),'Extra',len(extra_parks),'All',len(metadata),'Water',len(water))

if __name__ == '__main__':
    main()
