"""Вкладка «Транспорт → На автомобиле»: синхронизирует данные rl в transport.html и собирает roads.html.
Запускается идемпотентно; обе страницы делят единый интерфейс без перезагрузки при переключении вкладок.
"""
import html
import json
import os
import re

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = html.escape
RL = json.load(open(f'{REPO}/tools/data/road_load.json', encoding='utf-8'))
SLUG = {n: s for s, n, _ in json.load(open(f'{REPO}/tools/data/districts_list.json', encoding='utf-8'))}
ddmm = '.'.join(RL['date'].split('-')[::-1])


def inject_road_load(tr_html):
    j = tr_html.index('{', tr_html.index('const DATA = '))
    data, end = json.JSONDecoder().raw_decode(tr_html[j:])
    rl_dict = RL['d']
    for feat in data['features']:
        p = feat['properties']
        r = rl_dict.get(SLUG.get(p['n']))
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
        else:
            p['rl'] = None
    return tr_html[:j] + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + tr_html[j + end:]


def set_meta(s, attr, key, val):
    pat = re.compile(rf'<meta {attr}="{re.escape(key)}" content="[^"]*">')
    tag = f'<meta {attr}="{key}" content="{E(val)}">'
    return pat.sub(tag, s, count=1) if pat.search(s) else s.replace('</title>', '</title>' + tag, 1)


def main():
    tr_path = f'{REPO}/transport.html'
    tr = open(tr_path, encoding='utf-8').read()
    tr = inject_road_load(tr)
    open(tr_path, 'w', encoding='utf-8', newline='\n').write(tr)

    s = tr
    s = s.replace('const INITIAL_TAB = "metro";', 'const INITIAL_TAB = "auto";', 1)
    s = s.replace(
        '<h1 id="tr-h1">Транспорт</h1>',
        '<h1 id="tr-h1">На автомобиле</h1>',
        1,
    )
    s = re.sub(
        r'<p class="lede" id="tr-lede">.*?</p>',
        '<p class="lede" id="tr-lede">Где жилья настроили много, а дороги остались прежними — и утром и вечером тесно. '
        'Для каждого района: сколько квартир приходится на один полосо-километр крупных дорог в районе и в километре вокруг. '
        'Чем больше, тем теснее в час пик.</p>',
        s,
        count=1,
        flags=re.S,
    )
    s = s.replace('data-tab="metro" aria-selected="true"', 'data-tab="metro" aria-selected="false"', 1)
    s = s.replace('data-tab="auto" aria-selected="false"', 'data-tab="auto" aria-selected="true"', 1)
    s = s.replace('<section class="method" id="method-metro">', '<section class="method" id="method-metro" hidden>', 1)
    s = s.replace('<section class="method" id="method-auto" hidden>', '<section class="method" id="method-auto">', 1)
    s = s.replace('<p id="src-metro">', '<p id="src-metro" hidden>', 1)
    s = s.replace('<p id="src-auto" hidden>', '<p id="src-auto">', 1)
    s = s.replace('aria-label="Транспортная доступность районов Москвы"', 'aria-label="Нагрузка на дороги по районам Москвы"', 1)

    title = 'На автомобиле в районах Москвы: дороги и пробки'
    desc = 'Нагрузка на дороги в районах Москвы: сколько квартир приходится на крупные дороги вокруг. Карта магистралей и рейтинга для автомобиля.'
    s = re.sub(r'<title>.*?</title>', f'<title>{E(title)}</title>', s, count=1, flags=re.S)
    s = set_meta(s, 'name', 'description', desc)
    s = set_meta(s, 'property', 'og:title', title)
    s = set_meta(s, 'property', 'og:description', desc)
    s = set_meta(s, 'property', 'og:url', 'https://www.mskatlas.ru/roads.html')
    s = re.sub(r'<link rel="canonical" href="[^"]*">', '<link rel="canonical" href="https://www.mskatlas.ru/roads.html">', s)

    open(f'{REPO}/roads.html', 'w', encoding='utf-8', newline='\n').write(s)

    sm_path = f'{REPO}/sitemap.xml'
    sm = open(sm_path, encoding='utf-8').read()
    if '/roads.html<' not in sm:
        sm = sm.replace('</urlset>', f'  <url><loc>https://www.mskatlas.ru/roads.html</loc><lastmod>{RL["date"]}</lastmod></url>\n</urlset>')
        open(sm_path, 'w', encoding='utf-8', newline='\n').write(sm)
    print('transport.html и roads.html готовы, данные', ddmm)


if __name__ == '__main__':
    main()
