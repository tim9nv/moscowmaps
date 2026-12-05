"""Обновляет сеть станций и линий метро/МЦК/МЦД в CFG файла transport.html из api.hh.ru/metro/1."""
import json
import math
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TRANSPORT_HTML = ROOT / 'transport.html'
HH_URL = 'https://api.hh.ru/metro/1'
RING_LINES = {'Кольцевая', 'Большая кольцевая линия', 'МЦК'}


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
    if name.startswith(('Троицкая', 'Рублёво-Архангельская')):
        return 'troitsk'
    return 'metro'


def main():
    req = urllib.request.Request(HH_URL, headers={'User-Agent': 'mskatlas-transport/1.0'})
    with urllib.request.urlopen(req, timeout=20) as resp:
        hh = json.loads(resp.read().decode('utf-8'))

    html = TRANSPORT_HTML.read_text(encoding='utf-8')
    match = re.search(r'^const CFG = (\{.*?\});$', html, flags=re.M)
    if not match:
        raise RuntimeError('const CFG = ... not found in transport.html')
    cfg = json.loads(match.group(1))

    lc = dict(cfg.get('lc') or {})
    lines_out = []
    stations = []
    edges = []

    for ln in hh['lines']:
        name = ln['name'].strip()
        color = '#' + ln['hex_color'].lstrip('#').upper()
        lid = str(ln['id'])
        k = line_kind(name)
        g = line_group(name)
        lc[name] = color
        lines_out.append({'id': lid, 'n': name, 'c': color, 'k': k, 'g': g})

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

    cfg['lc'] = lc
    cfg['lines'] = lines_out
    cfg['st'] = stations
    cfg['e'] = edges

    new_line = 'const CFG = ' + json.dumps(cfg, ensure_ascii=False, separators=(',', ':')) + ';'
    updated = html[:match.start()] + new_line + html[match.end():]
    TRANSPORT_HTML.write_text(updated, encoding='utf-8', newline='\n')
    print(f'lines={len(lines_out)}, stations={len(stations)}, edges={len(edges)}, hubs={hubs}')


if __name__ == '__main__':
    main()
