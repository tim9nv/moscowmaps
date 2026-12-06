#!/usr/bin/env python3
"""Собирает компактный индекс парков и станций метро/МЦД для подсказок поиска на главной.

Запуск: python tools/build_home_search_extra.py
Выход: assets/home-search-extra.json (~25 КБ)
"""
import html
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent


def clean_park_title(s):
    s = html.unescape(s).strip()
    for suffix in (' — карта и что посмотреть', ' — карта', ': карта'):
        if s.endswith(suffix):
            s = s[:-len(suffix)].strip()
    return s


def build():
    parks = []
    for p in sorted((ROOT / 'parks').glob('*/index.html')):
        slug = p.parent.name
        if slug == 'catalog':
            continue
        txt = p.read_text(encoding='utf-8', errors='ignore')
        head = txt.partition('</head>')[0]
        if re.search(r'<meta\b[^>]*\bnoindex\b', head, re.I) or re.search(r'http-equiv\s*=\s*["\']?refresh\b', head, re.I):
            continue
        m_h1 = re.search(r'<h1[^>]*>([^<]+)</h1>', txt)
        m_ti = re.search(r'<title>([^<]+)</title>', txt)
        name = html.unescape(m_h1.group(1)).strip() if m_h1 else (clean_park_title(m_ti.group(1)) if m_ti else slug)
        if name:
            parks.append([slug, name])
    parks.sort(key=lambda item: item[1].lower())

    tr = (ROOT / 'transport.html').read_text(encoding='utf-8', errors='ignore')
    m_cfg = re.search(r'const\s+CFG\s*=\s*', tr)
    if not m_cfg:
        raise RuntimeError('const CFG not found in transport.html')
    cfg, _ = json.JSONDecoder().raw_decode(tr, m_cfg.end())

    stations = []
    seen = set()
    for idx, st in enumerate(cfg.get('st', [])):
        name = (st.get('n') or '').strip()
        line = (st.get('l') or '').strip()
        color = (st.get('c') or '#FFD86B').strip()
        if not name:
            continue
        key = (name.lower(), line.lower())
        if key in seen:
            continue
        seen.add(key)
        stations.append([idx, name, line, color])

    out = ROOT / 'assets' / 'home-search-extra.json'
    payload = {'parks': parks, 'stations': stations}
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'home-search-extra.json: parks={len(parks)}, stations={len(stations)}, bytes={out.stat().st_size}')


if __name__ == '__main__':
    build()
