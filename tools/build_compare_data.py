#!/usr/bin/env python3
"""Собирает компактный клиентский справочник районов assets/compare-data.json для панели сравнения."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
life = json.load((ROOT / 'tools/data/life_parts.json').open(encoding='utf-8'))
atlas_text = (ROOT / 'assets/atlas.js').read_text(encoding='utf-8')
data, _ = json.JSONDecoder().raw_decode(atlas_text[atlas_text.index('{', atlas_text.index('const DATA')):])
slug_by_name = {n: sl for sl, n, _ in json.load((ROOT / 'tools/data/districts_list.json').open(encoding='utf-8'))}

districts = {}
for feat in data['features']:
    p = feat['properties']
    slug = p.get('slug') or slug_by_name.get(p['n'])
    lp = life['d'].get(slug)
    if not slug or not lp:
        continue
    tr = p.get('tr') or {}
    districts[slug] = {
        'n': p['n'],
        'o': p['o'],
        'v': round(lp['v'], 1),
        'rk': lp['rank'],
        'hp': round(p['hp'] / 1000) if p.get('hp') else None,
        'tc': tr.get('tmed'),
        'wk': tr.get('walk'),
        'pop': p.get('pop'),
        'p': {k: round(val, 1) for k, val in lp['p'].items() if val is not None and val >= 0},
    }

out = {
    'date': '2026-11',
    'weights': life['w'],
    'districts': districts,
}
target = ROOT / 'assets/compare-data.json'
target.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='\n')
print(f'compare-data.json: {len(districts)} районов ({target.stat().st_size} байт)')
