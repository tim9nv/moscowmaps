"""Refresh passenger names, D2 links and station lists without a district rebuild.

Run after update_transport_map.py with the same dependencies as build_atlas_layers.
The existing grid-based district scores are historical and are not recalculated.
"""
import json
import re
from pathlib import Path

from shapely import union_all
from shapely.geometry import Point, shape

from build_atlas_layers import constant, rail_network, read_json
from build_sun_map_data import KIND_MAP, lonlat_to_xy
from update_transport_map import D2_POINTS, D3_POINTS, D4_POINTS, MCC_POINTS, correct_rail, mark_hubs

ROOT = Path(__file__).resolve().parents[1]
ATLAS = 'assets/atlas.js'
SOURCES = (
    ' Уточнены <a href="https://transport.mos.ru/mostrans/all_news/118988">станции МЦД-2</a>'
    ', <a href="https://transport.mos.ru/mostrans/oplata_proezda/ticket_rules">МЦК</a>'
    ' и <a href="https://transport.mos.ru/mostrans/all_news/132110">название «Москва-Сити»</a>.'
    ' Координаты платформ взяты из справочных статей о станциях '
    + ', '.join(f'<a href="https://ru.wikipedia.org/wiki/{s}_(платформа)">{s}</a>'
                for s in (*D2_POINTS, *D3_POINTS, *D4_POINTS))
    + ', ' + ', '.join(f'<a href="https://ru.wikipedia.org/wiki/{s}_(станция_МЦК)">{s}</a>' for s in MCC_POINTS)
    + '. Схема и расчёт до выбранной станции обновлены 21 декабря 2026 года.'
    ' Районные баллы, охват и время до центра рассчитаны по прежней сети.'
)


def dump(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':'))


def edit(path, transform):
    path = ROOT / path
    before = path.read_bytes().decode('utf-8')
    after = transform(before)
    if after != before:
        path.write_bytes(after.encode('utf-8'))
        print(path.relative_to(ROOT))


def replace_constant(text, name, data):
    marker = f'const {name} = '
    start = text.index(marker) + len(marker)
    _, length = json.JSONDecoder().raw_decode(text[start:])
    return text[:start] + dump(data) + text[start + length:]


def refresh_field(file, field, value):
    payload = read_json(file)
    payload[field] = value
    edit(file, lambda text: dump(payload) + text[len(text.rstrip()):])


def sync_districts(data, districts, key):
    for f in data['features']:
        p = f['properties']
        if p['n'] in districts:
            rec = p[key]
            rec['st'] = districts[p['n']]
            if key == 't':
                rec['nd'] = sum(kind == 'mcd' for _, kind, _ in rec['st'])
                rec['nc'] = sum(kind == 'mcc' for _, kind, _ in rec['st'])


def district_page(page, stations):
    # One detailed list plus the visible FAQ and its JSON-LD counterpart.
    prefix = 'Станции в районе: '
    long = '; '.join(f'{name} ({", ".join(lines)})' for name, _, lines in stations)
    short = ', '.join(dict.fromkeys(row[0] for row in stations))
    out, count = re.subn(prefix + r'[^.<]+\.', lambda m: prefix + (
        long if '; ' in m[0] else short) + '.', page)
    if count != 3 or out.count(prefix + long + '.') != 1:
        raise ValueError(f'Unexpected station list markup: {short}')
    return out


def drop_unopened_ermakova_roscha(rail):
    """Keep unopened planned Ermakova Roscha out of active METRO until launch."""
    idx = [i for i, s in enumerate(rail['s']) if s[4] == 'Ермакова Роща' and s[3] == 'mcd']
    if len(idx) != 1:
        return 0
    rm = idx[0]
    neighbors, new_e = [], []
    for a, b in rail['e']:
        if a == rm or b == rm:
            other = b if a == rm else a
            if other not in neighbors:
                neighbors.append(other)
            continue
        new_e.append([a - 1 if a > rm else a, b - 1 if b > rm else b])
    if len(neighbors) == 2:
        u, v = [x - 1 if x > rm else x for x in neighbors]
        if not any({a, b} == {u, v} for a, b in new_e):
            new_e.append([u, v])
    rail['s'].pop(rm)
    rail['e'] = new_e
    return 1


def drop_legacy_kakhovskaya(rail):
    """Remove the 3 duplicated legacy Kakhovskaya stations from METRO without touching BKL."""
    names = {'Каширская', 'Варшавская', 'Каховская'}
    candidates = {i for i, s in enumerate(rail['s'])
                  if s[2] == '#88CDCF' and s[3] == 'metro' and s[4] in names}
    if len(candidates) <= 3:
        return 0
    adj = {i: set() for i in candidates}
    external = {i: False for i in candidates}
    for a, b in rail['e']:
        if a in candidates:
            if b in candidates:
                adj[a].add(b)
            else:
                external[a] = True
        if b in candidates:
            if a in candidates:
                adj[b].add(a)
            else:
                external[b] = True
    seen, drop = set(), set()
    for node in sorted(candidates):
        if node in seen:
            continue
        comp, stack = set(), [node]
        while stack:
            cur = stack.pop()
            if cur in comp:
                continue
            comp.add(cur)
            stack.extend(adj[cur] - comp)
        seen |= comp
        if not any(external[x] for x in comp):
            drop |= comp
    if len(drop) != 3:
        raise ValueError(f'Unexpected legacy Kakhovskaya candidates: {drop} ({external})')
    keep_idx = [i for i in range(len(rail['s'])) if i not in drop]
    remap = {old: new for new, old in enumerate(keep_idx)}
    rail['s'] = [rail['s'][i] for i in keep_idx]
    rail['e'] = [[remap[a], remap[b]] for a, b in rail['e'] if a not in drop and b not in drop]
    return len(drop)


def main():
    shapes = {f['properties']['n']: shape(f['geometry']).buffer(0)
              for f in read_json('tools/data/districts.json')['features']}
    targets = {s: next(n for n, geom in shapes.items() if geom.covers(Point(xy)))
               for s, xy in D2_POINTS.items()}
    if targets != {'Щукинская': 'Щукино', 'Печатники': 'Текстильщики', 'Покровское': 'Чертаново Южное'}:
        raise ValueError(f'Check station boundaries before updating: {targets}')
    if not all(shapes['Пресненский'].covers(Point(xy)) for xy in MCC_POINTS.values()):
        raise ValueError('Check MCC district boundaries')
    if not shapes['Нижегородский'].covers(Point(D4_POINTS['Чухлинка'])):
        raise ValueError('Check Chukhlinka district boundary')

    data = constant(ATLAS, 'DATA')
    districts = {}
    for f in data['features']:
        p = f['properties']
        if p['n'] not in (*targets.values(), 'Пресненский', 'Нижегородский'):
            continue
        rows = [s for s in p['tr']['st'] if not (
            s[1] == 'mcd' and s[0] in (*targets, 'Покровское-Стрешнево'))]
        for st in rows:
            if st[:2] == ['Тестовская', 'mcd']:
                st[0] = 'Москва-Сити'
        rows.extend([name, 'mcd', ['МЦД-2']] for name, area in targets.items() if area == p['n'])
        if p['n'] == 'Пресненский':
            rows = [s for s in rows if not (s[1] == 'mcc' and s[0] in MCC_POINTS)]
            rows.extend([name, 'mcc', ['МЦК']] for name in MCC_POINTS)
        if p['n'] == 'Нижегородский':
            rows = [s for s in rows if not (s[1] == 'mcd' and s[0] == 'Чухлинка')]
            rows.append(['Чухлинка', 'mcd', ['МЦД-4']])
        districts[p['n']] = sorted(rows, key=lambda x: x[0])

    for file in ('transport.html', 'roads.html'):
        info, cfg = constant(file, 'DATA'), constant(file, 'CFG')
        sync_districts(info, districts, 't')
        correct_rail(cfg['st'], cfg['e'])
        mark_hubs(cfg['st'])

        def update(text):
            text = replace_constant(replace_constant(text, 'DATA', info), 'CFG', cfg)
            marker = ' Границы районов — OpenStreetMap. Время в пути рассчитано по модели.'
            if text.count(marker) != 1:
                raise ValueError('Check transport source note')
            prior = re.search(r' Уточнены <a href="https://transport\.mos\.ru/mostrans/all_news/118988">.*?по прежней сети\.', text)
            if prior:
                text = text[:prior.start()] + SOURCES + text[prior.end():]
            else:
                text = text.replace(marker, SOURCES + marker)
            return text

        edit(file, update)

    # The compact network uses its own station indices. Never copy CFG edges.
    rail = constant(ATLAS, 'METRO')
    lines = {s['c']: s['l'] for s in cfg['st'] if s['k'] in ('mcd', 'mcc')}
    stations = [dict(x=x, y=y, c=c, k=kind, n=n, l=lines.get(c) if kind in ('mcd', 'mcc') else '',
                     lid='', g='', code='') for x, y, c, kind, n in rail['s']]
    correct_rail(stations, rail['e'])
    rail['s'] = [[s[k] for k in ('x', 'y', 'c', 'k', 'n')] for s in stations]
    drop_legacy_kakhovskaya(rail)
    drop_unopened_ermakova_roscha(rail)
    sync_districts(data, districts, 'tr')
    edit(ATLAS, lambda text: replace_constant(replace_constant(text, 'DATA', data), 'METRO', rail))

    slugs = {name: slug for slug, name, _ in read_json('tools/data/districts_list.json')}
    for area, rows in districts.items():
        edit(f'rayon/{slugs[area]}/index.html', lambda text: district_page(text, rows))

    refresh_field('assets/atlas-layers.json', 'rail', rail_network(union_all(list(shapes.values()))))
    refresh_field('assets/nearby-home.json', 'stations', [[x,y,k,n] for x,y,_,k,n in rail['s']])
    refresh_field('assets/sun-overview.json', 'metro',
                  [[*map(round, lonlat_to_xy(x,y)),c,KIND_MAP[k],n] for x,y,c,k,n in rail['s']])
    refresh_field('assets/home-search-extra.json', 'stations',
                  [[i,s['n'],s['l'],s['c']] for i,s in enumerate(constant('transport.html','CFG')['st'])])


if __name__ == '__main__':
    main()
