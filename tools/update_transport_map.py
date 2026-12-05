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
        f'hubs={hubs}, hubLeads={len(lead_stations)}, badges={len(mcd_badges)}, rl={rl_count}'
    )


if __name__ == '__main__':
    main()
