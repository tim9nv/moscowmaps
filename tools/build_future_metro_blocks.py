#!/usr/bin/env python3
"""Inject idempotent 'Скоро откроется рядом (план)' blocks into affected rayon/ pages."""
import html
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = ROOT / 'assets/future-transport-data.json'
STATUS_LABELS = {
    'building': 'Строят сейчас',
    'design': 'Проект',
    'plan': 'В планах',
}
MONTH_LABEL = 'дек. 2026'


def render_block(stations):
    rows = []
    for st in sorted(stations, key=lambda x: (x.get('year', 9999), x.get('name', ''))):
        sid = html.escape(st['id'], quote=True)
        name = html.escape(st['name'])
        year = html.escape(str(st.get('year', '')))
        status = st.get('status', 'plan')
        st_lbl = STATUS_LABELS.get(status, 'В планах')
        color = html.escape(st.get('color') or '#FFD86B', quote=True)
        impact = html.escape(st.get('impact') or '')
        dot_cls = 'fm-dot is-build' if status == 'building' else 'fm-dot is-plan'
        dot_style = f'background:{color};border-color:{color}' if status == 'building' else f'border-color:{color}'
        rows.append(
            f'<li class="fm-row">'
            f'<span class="{dot_cls}" style="{dot_style}" aria-hidden="true"></span>'
            f'<div class="fm-body">'
            f'<div class="fm-top"><a class="fm-st-link" href="../../transport.html?st={sid}#future">{name} · {year}</a>'
            f'<span class="fm-badge fm-{html.escape(status, quote=True)}">{html.escape(st_lbl)}</span></div>'
            f'<p class="fm-impact">{impact}</p>'
            f'</div></li>'
        )
    first_id = html.escape(sorted(stations, key=lambda x: (x.get('year', 9999), x.get('name', '')))[0]['id'], quote=True)
    return (
        '<!--FUTURE-METRO-->'
        '<aside class="fm-box" aria-label="Будущие станции метро и МЦД">'
        '<div class="fm-head"><h3>Скоро откроется рядом (план)</h3>'
        f'<span class="fm-meta">данные: {MONTH_LABEL}, сроки плановые</span></div>'
        f'<ul class="fm-list">{"".join(rows)}</ul>'
        f'<a class="fm-cta" href="../../transport.html?st={first_id}#future">На карте с кругами 10/15 мин →</a>'
        '</aside>'
        '<!--FUTURE-METRO-END-->'
    )


def main():
    data = json.loads(DATA_PATH.read_text(encoding='utf-8'))
    by_district = defaultdict(list)
    for st in data['stations']:
        d = st.get('district')
        if d:
            by_district[d].append(st)

    updated = []
    for slug in sorted(by_district):
        page = ROOT / 'rayon' / slug / 'index.html'
        if not page.exists():
            raise FileNotFoundError(f'Missing rayon page: {page}')
        txt = page.read_text(encoding='utf-8')
        block = render_block(by_district[slug])
        if '<!--FUTURE-METRO-->' in txt:
            txt_new = re.sub(r'<!--FUTURE-METRO-->.*?<!--FUTURE-METRO-END-->', block, txt, count=1, flags=re.S)
        else:
            anchor = '<p class="small">7 ноября 2026'
            if anchor not in txt:
                raise RuntimeError(f'Anchor not found in {slug}')
            txt_new = txt.replace(anchor, block + anchor, 1)
        # Bump site-navigation.css version on affected pages
        txt_new = re.sub(r'(assets/site-navigation\.css\?v=)[^"\']+', r'\g<1>20261228', txt_new)
        if txt_new != txt:
            page.write_text(txt_new, encoding='utf-8', newline='')
            updated.append(slug)

    print(f'Updated {len(updated)}/{len(by_district)} rayon pages: {", ".join(updated)}')


if __name__ == '__main__':
    main()
