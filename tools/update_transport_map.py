"""Обновляет сеть станций и линий метро/МЦК/МЦД в CFG и данные автодорог (rl) в DATA файла transport.html."""
import json
import math
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TRANSPORT_HTML = ROOT / 'transport.html'
ROAD_LOAD_JSON = ROOT / 'tools' / 'data' / 'road_load.json'
DISTRICTS_JSON = ROOT / 'tools' / 'data' / 'districts_list.json'
HH_URL = 'https://api.hh.ru/metro/1'
RING_LINES = {'Кольцевая', 'Большая кольцевая линия', 'МЦК'}
DEPRECATED_LINES = {'Каховская'}
DEPRECATED_IDS = {'11'}

LINE_META = {
    'Сокольническая': (1.0, '1', 'Сокольническая'),
    'Замоскворецкая': (2.0, '2', 'Замоскворецкая'),
    'Арбатско-Покровская': (3.0, '3', 'Арбатско-Покровская'),
    'Филевская': (4.0, '4', 'Филёвская'),
    'Филёвская': (4.0, '4', 'Филёвская'),
    'Кольцевая': (5.0, '5', 'Кольцевая'),
    'Калужско-Рижская': (6.0, '6', 'Калужско-Рижская'),
    'Таганско-Краснопресненская': (7.0, '7', 'Таганско-Краснопресненская'),
    'Калининская': (8.0, '8', 'Калининская'),
    'Солнцевская': (8.5, '8А', 'Солнцевская'),
    'Серпуховско-Тимирязевская': (9.0, '9', 'Серпуховско-Тимирязевская'),
    'Люблинско-Дмитровская': (10.0, '10', 'Люблинско-Дмитровская'),
    'Большая кольцевая линия': (11.0, '11', 'БКЛ'),
    'Бутовская': (12.0, '12', 'Бутовская'),
    'МЦК': (14.0, '14', 'МЦК'),
    'Некрасовская': (15.0, '15', 'Некрасовская'),
    'Троицкая': (16.0, '16', 'Троицкая'),
    'Рублёво-Архангельская': (17.0, '17', 'РАЛ'),
    'МЦД-1': (21.0, 'D1', 'МЦД-1'),
    'МЦД-2': (22.0, 'D2', 'МЦД-2'),
    'МЦД-3': (23.0, 'D3', 'МЦД-3'),
    'МЦД-4': (24.0, 'D4', 'МЦД-4'),
}


def haversine_m(lon1, lat1, lon2, lat2):
    dx = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    dy = math.radians(lat2 - lat1)
    return 6371000.0 * math.hypot(dx, dy)


def line_kind(name):
    if name == 'МЦК':
        return 'mcc'
    if name.startswith('МЦД-'):
        return 'mcd'
    return 'metro'


def line_group(name):
    if name in RING_LINES:
        return 'ring'
    if name.startswith('МЦД-'):
        return 'mcd'
    return 'metro'


def line_meta(name):
    return LINE_META.get(name, (99.0, name[:3].upper(), name))


def compute_road_load_props(data):
    rl_raw = json.loads(ROAD_LOAD_JSON.read_text(encoding='utf-8'))
    dl_raw = json.loads(DISTRICTS_JSON.read_text(encoding='utf-8'))
    name_to_slug = {n: s for s, n, _ in dl_raw}
    rl_dict = rl_raw['d']
    filled = 0
    for feat in data['features']:
        p = feat['properties']
        slug = name_to_slug.get(p['n'])
        r = rl_dict.get(slug) if slug else None
        if r:
            auto_score = round(max(0.0, min(10.0, 10.0 * (500.0 - r['per_lane_km']) / 400.0)), 1)
            fe = round(100 * r['flats_est'] / r['flats']) if r.get('flats') else 0
            p['rl'] = {
                'v': round(r['per_lane_km']),
                's': auto_score,
                'fl': int(r['flats']),
                'fe': int(fe),
                'lk': round(float(r['lane_km']), 1),
                'rd': list(r['roads'][:5]),
            }
            filled += 1
        else:
            p['rl'] = None
    return filled, rl_raw.get('k_m2_per_flat', 73.9)


# 17.12.2026. Passenger names and D2 openings:
# https://transport.mos.ru/mostrans/all_news/118988
# https://transport.mos.ru/mostrans/all_news/132110
# Platform centres (DMS rounded to 1″, not entrances):
# https://ru.wikipedia.org/wiki/Щукинская_(платформа)
# https://ru.wikipedia.org/wiki/Печатники_(платформа)
# https://ru.wikipedia.org/wiki/Покровское_(платформа)
D2_POINTS = {'Щукинская': (37.46056, 55.81111),
             'Печатники': (37.73278, 55.69222),
             'Покровское': (37.63194, 55.60306)}
# https://transport.mos.ru/mostrans/oplata_proezda/ticket_rules §5.1.1
# https://ru.wikipedia.org/wiki/Москва-Сити_(станция_МЦК)
# https://ru.wikipedia.org/wiki/Шелепиха_(станция_МЦК)
MCC_POINTS = {'Москва-Сити': (37.53222, 55.74722), 'Шелепиха': (37.52556, 55.75750)}
# 21.12.2026. Platform centres (DMS rounded to 1″, not entrances):
# https://ru.wikipedia.org/wiki/Фабричная_(платформа)
# https://ru.wikipedia.org/wiki/Раменское_(платформа)
# https://ru.wikipedia.org/wiki/Чухлинка_(платформа)
D3_POINTS = {'Фабричная': (38.20667, 55.57278), 'Раменское': (38.22611, 55.56528)}
D4_POINTS = {'Чухлинка': (37.76556, 55.73389)}


def correct_rail(stations, edges):
    """Keep existing station indices for saved ?station= links."""
    for s in stations:
        if s['l'] in ('МЦД-1', 'МЦД-4') and s['n'] == 'Тестовская':
            s['n'] = 'Москва-Сити'
        if s['l'] == 'МЦД-2' and s['n'] == 'Покровское-Стрешнево':
            s['n'] = 'Щукинская'
        if s['k'] == 'mcc' and s['n'] == 'Деловой центр':
            s['n'] = 'Москва-Сити'

    d2 = {s['n']: i for i, s in enumerate(stations) if s['l'] == 'МЦД-2'}
    if 'Печатники' not in d2:
        template = stations[d2['Люблино']]
        d2['Печатники'] = len(stations)
        stations.append({k: template[k] for k in ('c', 'k', 'l', 'lid', 'g', 'code')})
    for name, (lon, lat) in D2_POINTS.items():
        stations[d2[name]].update(n=name, x=lon, y=lat)

    # HH had a duplicate point in the north, disconnected southern tracks
    # and Марьина Роща appended after Подольск. Replace only affected edges.
    chains = [('Тушинская', 'Щукинская', 'Стрешнево'),
              ('Дмитровская', 'Марьина Роща', 'Рижская'),
              ('Текстильщики', 'Печатники', 'Люблино'),
              ('Царицыно', 'Покровское', 'Красный строитель')]
    centres = {d2[mid] for _, mid, _ in chains}
    shortcuts = [{d2[a], d2[b]} for a, _, b in chains]
    edges[:] = [[a, b] for a, b in edges
                if a not in centres and b not in centres and {a, b} not in shortcuts]
    for a, mid, b in chains:
        edges.extend([[d2[a], d2[mid]], [d2[mid], d2[b]]])

    mcc = {s['n'].replace('ё', 'е'): i for i, s in enumerate(stations) if s['k'] == 'mcc'}
    start, end = mcc['Кутузовская'], mcc['Хорошево']
    for name, (lon, lat) in MCC_POINTS.items():
        if name not in mcc:
            mcc[name] = len(stations)
            stations.append({k: stations[start][k] for k in ('c', 'k', 'l', 'lid', 'g', 'code')})
        stations[mcc[name]].update(n=name, x=lon, y=lat)
    via = [mcc['Москва-Сити'], mcc['Шелепиха']]
    edges[:] = [[a, b] for a, b in edges
                if a not in via and b not in via and {a, b} != {start, end}]
    edges.extend([[start, via[0]], via, [via[1], end]])

    d3 = {s['n']: i for i, s in enumerate(stations) if s.get('l') == 'МЦД-3' or s.get('c') == '#EA5B04'}
    if {'Есенинская', 'Фабричная', 'Раменское', 'Ипподром'} <= d3.keys():
        for name, (lon, lat) in D3_POINTS.items():
            stations[d3[name]].update(n=name, x=lon, y=lat)
        d3_fix = {d3['Фабричная'], d3['Раменское']}
        d3_shortcuts = [{d3['Есенинская'], d3['Ипподром']}, {d3['Есенинская'], d3['Раменское']}]
        edges[:] = [[a, b] for a, b in edges
                    if a not in d3_fix and b not in d3_fix and {a, b} not in d3_shortcuts]
        edges.extend([
            [d3['Есенинская'], d3['Фабричная']],
            [d3['Фабричная'], d3['Раменское']],
            [d3['Раменское'], d3['Ипподром']],
        ])

    d4 = {s['n']: i for i, s in enumerate(stations) if s.get('l') == 'МЦД-4' or s.get('c') == '#00CC66'}
    if {'Кусково', 'Чухлинка', 'Нижегородская'} <= d4.keys():
        for name, (lon, lat) in D4_POINTS.items():
            stations[d4[name]].update(n=name, x=lon, y=lat)
        d4_ch = d4['Чухлинка']
        edges[:] = [[a, b] for a, b in edges
                    if a != d4_ch and b != d4_ch and {a, b} != {d4['Кусково'], d4['Нижегородская']}]
        edges.extend([
            [d4['Кусково'], d4_ch],
            [d4_ch, d4['Нижегородская']],
        ])


def main():
    req = urllib.request.Request(HH_URL, headers={'User-Agent': 'mskatlas-transport/1.0'})
    with urllib.request.urlopen(req, timeout=20) as resp:
        hh = json.loads(resp.read().decode('utf-8'))

    html = TRANSPORT_HTML.read_text(encoding='utf-8')
    m_data = re.search(r'^const DATA = (\{.*?\});$', html, flags=re.M)
    m_cfg = re.search(r'^const CFG = (\{.*?\});$', html, flags=re.M)
    if not m_data or not m_cfg:
        raise RuntimeError('const DATA or const CFG not found in transport.html')

    data = json.loads(m_data.group(1))
    cfg = json.loads(m_cfg.group(1))

    lc = dict(cfg.get('lc') or {})
    lines_out = []
    stations = []
    edges = []
    mcd_badges = []

    raw_lines = [
        ln for ln in hh['lines']
        if str(ln['id']) not in DEPRECATED_IDS and ln['name'].strip() not in DEPRECATED_LINES
    ]
    raw_lines.sort(key=lambda ln: line_meta(ln['name'].strip())[0])

    for ln in raw_lines:
        name = ln['name'].strip()
        color = '#' + ln['hex_color'].lstrip('#').upper()
        lid = str(ln['id'])
        k = line_kind(name)
        g = line_group(name)
        _, code, short_name = line_meta(name)
        lc[name] = color
        lines_out.append({'id': lid, 'n': name, 's': short_name, 'code': code, 'c': color, 'k': k, 'g': g})

        ordered = sorted(ln['stations'], key=lambda s: s.get('order', 0))
        start_idx = len(stations)
        for s in ordered:
            stations.append({
                'x': round(float(s['lng']), 5),
                'y': round(float(s['lat']), 5),
                'c': color,
                'k': k,
                'n': s['name'].strip(),
                'l': name,
                'lid': lid,
                'g': g,
                'code': code,
            })
        end_idx = len(stations)

        for i in range(start_idx, end_idx - 1):
            a, b = stations[i], stations[i + 1]
            if haversine_m(a['x'], a['y'], b['x'], b['y']) <= 9000:
                edges.append([i, i + 1])

        if name in RING_LINES and end_idx - start_idx >= 3:
            first, last = stations[start_idx], stations[end_idx - 1]
            if haversine_m(last['x'], last['y'], first['x'], first['y']) <= 9000:
                edges.append([end_idx - 1, start_idx])

        if k == 'mcd':
            in_mow = [
                s for s in stations[start_idx:end_idx]
                if 37.36 <= s['x'] <= 37.85 and 55.56 <= s['y'] <= 55.90
            ]
            if len(in_mow) >= 2:
                idx_a = max(0, min(len(in_mow) - 1, round(len(in_mow) * 0.12)))
                idx_b = max(0, min(len(in_mow) - 1, round(len(in_mow) * 0.88)))
                sa, sb = in_mow[idx_a], in_mow[idx_b]
                mcd_badges.append({'code': code, 'l': name, 'c': color, 'x': sa['x'], 'y': sa['y']})
                if haversine_m(sa['x'], sa['y'], sb['x'], sb['y']) >= 6000:
                    mcd_badges.append({'code': code, 'l': name, 'c': color, 'x': sb['x'], 'y': sb['y']})
            elif in_mow:
                s0 = in_mow[0]
                mcd_badges.append({'code': code, 'l': name, 'c': color, 'x': s0['x'], 'y': s0['y']})

    correct_rail(stations, edges)
    hubs, leads = mark_hubs(stations)

    cfg['lc'] = lc
    cfg['lines'] = lines_out
    cfg['st'] = stations
    cfg['e'] = edges
    cfg['badges'] = mcd_badges

    rl_count, k_m2 = compute_road_load_props(data)
    cfg['k_m2'] = k_m2

    new_data_line = 'const DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';'
    new_cfg_line = 'const CFG = ' + json.dumps(cfg, ensure_ascii=False, separators=(',', ':')) + ';'

    updated = html[:m_data.start()] + new_data_line + html[m_data.end():]
    m_cfg2 = re.search(r'^const CFG = (\{.*?\});$', updated, flags=re.M)
    updated = updated[:m_cfg2.start()] + new_cfg_line + updated[m_cfg2.end():]
    TRANSPORT_HTML.write_text(updated, encoding='utf-8', newline='\n')
    print(
        f'lines={len(lines_out)}, stations={len(stations)}, edges={len(edges)}, '
        f'hubs={hubs}, hubLeads={leads}, badges={len(mcd_badges)}, rl={rl_count}'
    )


def mark_hubs(stations):
    for station in stations:
        for key in ('hub', 'tr', 'hubLead'):
            station.pop(key, None)
    hubs = 0
    for i, a in enumerate(stations):
        tr = []
        seen_lines = {a['l']}
        for j, b in enumerate(stations):
            if i == j or b['lid'] == a['lid']:
                continue
            if abs(a['x'] - b['x']) > 0.006 or abs(a['y'] - b['y']) > 0.004:
                continue
            if haversine_m(a['x'], a['y'], b['x'], b['y']) <= 360 and b['l'] not in seen_lines:
                seen_lines.add(b['l'])
                tr.append(b['l'])
        if tr:
            a['hub'] = 1
            a['tr'] = tr
            hubs += 1

    # Greedy deduplication: 1 representative hubLead per 360 m interchange cluster
    hub_candidates = [i for i, s in enumerate(stations) if s.get('hub')]
    hub_candidates.sort(
        key=lambda i: (
            0 if stations[i]['g'] in ('ring', 'metro') else 1,
            -len(stations[i]['tr']),
            i,
        )
    )
    lead_stations = []
    for i in hub_candidates:
        a = stations[i]
        if any(
            abs(a['x'] - b['x']) <= 0.006
            and abs(a['y'] - b['y']) <= 0.004
            and haversine_m(a['x'], a['y'], b['x'], b['y']) <= 360
            for b in lead_stations
        ):
            continue
        a['hubLead'] = 1
        lead_stations.append(a)

    return hubs, len(lead_stations)


if __name__ == '__main__':
    main()
