"""Блок «Балл для жизни: из чего сложился» и верхний штамп-указатель на страницах районов (идемпотентно).

Данные — tools/data/life_parts.json (пишет tools/gen_pages.py). Запускать после district_layout.py.
"""
import argparse
import json
import os
from pathlib import Path
import re

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = json.load(open(f'{REPO}/tools/data/life_parts.json', encoding='utf-8'))
NAMES = [
    ('tr', 'На метро'),
    ('roads', 'На автомобиле'),
    ('eco', 'Экология'),
    ('soc', 'Школы и поликлиники'),
    ('green', 'Зелень и парки рядом'),
    ('quiet', 'Тишина'),
    ('height', 'Без высоток'),
    ('live', 'Кафе и магазины'),
    ('sport', 'Спорт'),
]
LIMN = {'eco': 'экология', 'tr': 'метро и электрички'}
fmt = lambda v: f'{v:.1f}'.replace('.', ',')

CSS = (
    '<style>.lifeb{box-sizing:border-box;max-width:100%;border:1px solid var(--border,#27376B);padding:16px 18px;margin:16px 0}'
    '.lifeb h2{margin:0 0 4px!important}'
    '.lifeb .tot{font-size:15px;color:var(--muted);margin:0 0 12px}.lifeb .tot b{color:#FFD86B;font-size:22px;font-weight:600}'
    '.lifeb ul{list-style:none;margin:0;padding:0;max-width:640px}.lifeb li{display:grid;grid-template-columns:190px minmax(0,1fr) 40px 44px;gap:0 12px;align-items:center;padding:4px 0;font-size:15px}'
    '.lifeb .v{font-variant-numeric:tabular-nums;text-align:right}.lifeb .bar{height:8px;background:#1a2752}.lifeb .bar i{display:block;height:100%;background:#FFD86B}'
    '.lifeb .bar.low i{background:#F59AB0}.lifeb .w{color:var(--muted);font-size:13px;text-align:right}.lifeb .n{font-size:13.5px;color:var(--muted);margin:10px 0 0;max-width:72ch}'
    'main section[id]{scroll-margin-top:4.5rem}'
    '@media (max-width:560px){.lifeb li{grid-template-columns:minmax(0,1fr) 40px 44px;gap:3px 10px}.lifeb .bar{grid-column:1/-1;grid-row:2}}</style>'
)

NEIGHBORHOOD = {
    'kapotnya': (
        'У Верхних Полей работает оптовый рынок «Садовод» с грузовым терминалом и отдельными стоянками крупного транспорта. '
        'Отдельный комплекс «МЕГА Белая Дача» находится за МКАД в Котельниках. '
        'Для жизни рядом важен конкретный маршрут: отзывы посетителей описывают очереди у парковок и разное время въезда. '
        '<a href="https://sadovodtk.ru/shema-parkovki/">Схема парковок рынка</a> · '
        '<a href="https://transport.mos.ru/mostrans/all_news/118946">Реконструкция развязки МКАД и Верхних Полей</a>.'
    ),
    'lyublino': (
        'Торгово-ярмарочный комплекс «Москва» на Тихорецком бульваре совмещает розницу, оптовую торговлю и грузовую разгрузку. '
        'Перевозчик указывает отдельные условия въезда грузовых машин. '
        '<a href="https://optmoskva.ru/contacts">Адрес и подъезды</a> · '
        '<a href="https://www.baikalsr.ru/services/types/mezhdugorodnie-gruzoperevozki/">Правила въезда грузового транспорта</a>.'
    ),
}


def stamp_html(slug, page):
    d = D['d'].get(slug)
    if not d:
        return ''
    tier = 5 - min(4, (d['rank'] - 1) // 25)
    has_parks = '<!--DISTRICT-PARKS-->' in page
    jumps = [
        ('#homes-map', 'Карта домов'),
        ('#life-score', 'Балл подробно'),
        ('#housing', 'Цены и метро'),
        ('#schools', 'Школы и сады'),
    ]
    if has_parks:
        jumps.append((' #parks'.strip(), 'Парки'))
    jumps.append(('#ecology', 'Экология'))
    links = ''.join(f'<a href="{href}">{label}</a>' for href, label in jumps)
    return (
        f'<!--LIFE-STAMP--><div class="life-stamp">'
        f'<a class="ls-score" href="#life-score" title="Перейти к разбору балла для жизни">'
        f'<b style="background:var(--s{tier})">{fmt(d["v"])}</b>'
        f'<span><b>Балл для жизни</b><small>{d["rank"]}-е место из 125 районов Москвы</small></span></a>'
        f'<button type="button" class="cmp-toggle" data-compare="{slug}" data-compare-label="full">⇄ Сравнить район</button>'
        f'<nav class="ls-jumps" aria-label="Разделы страницы района">{links}</nav>'
        f'</div><!--LIFE-STAMP-END-->'
    )


def ensure_section_ids(content):
    anchors = [
        ('homes-map', r'<section(?=[^>]*class="map")[^>]*>'),
        ('housing', r'<section[^>]*>(?=<h2>Жильё и транспорт</h2>)'),
        ('schools', r'<section[^>]*>(?=<h2>Школы, детские сады и поликлиники</h2>)'),
        ('parks', r'<section[^>]*>(?=<h2>Парки района [^<]+</h2>)'),
        ('ecology', r'<section[^>]*>(?=<h2>Экология района [^<]+</h2>)'),
    ]
    for anchor, pattern in anchors:
        m = re.search(pattern, content)
        if m and f'id="{anchor}"' not in m.group(0):
            tag = m.group(0)
            content = content[:m.start()] + tag[:-1] + f' id="{anchor}">' + content[m.end():]
    return content


def block(sl):
    d = D['d'].get(sl)
    if not d:
        return ''
    rows = ''.join(
        f'<li><span>{n}</span><span class="bar{" low" if d["p"][k] < 3 else ""}"><i style="width:{d["p"][k] * 10:.0f}%"></i></span><span class="v">{fmt(d["p"][k])}</span><span class="w">{D["w"][k]} %</span></li>'
        for k, n in NAMES if k in d['p']
    )
    note = (
        f'Без потолка вышло бы {fmt(d["raw"])}: балл ограничен, потому что {LIMN[d["lim"]]} здесь — слабое место '
        f'(итог не выше этого показателя плюс {D["cap_plus"]} балла). '
    ) if d.get('lim') else ''
    nearby = NEIGHBORHOOD.get(sl)
    context = (
        f'<p class="n"><b>Крупные объекты рядом.</b> {nearby} '
        'В балле нет отдельного показателя нагрузки от рынка.</p>'
    ) if nearby else ''
    return (
        '<!--LIFE-SCORE--><section class="lifeb" id="life-score">' + CSS + '<h2>Балл для жизни</h2>'
        f'<p class="tot"><b>{fmt(d["v"])}</b> из 10 · {d["rank"]}-е место из 125 районов</p><ul>{rows}</ul>'
        f'<p class="n">{note}Каждый показатель — от 0 до 10, справа его вес в общем балле. Цена жилья не учитывается. Тишина, высотность и «парки рядом» посчитаны по домам из OpenStreetMap (тишина — не замер шума, а расстояние до магистралей и станций; смотрите кнопки на карте района). «На автомобиле» — сколько квартир приходится на крупные дороги вокруг, <a href="../../roads.html">карта «На автомобиле»</a>. '
        '<a href="../../reyting/">Рейтинг районов: что важно вам →</a></p>' + context + '</section><!--LIFE-SCORE-END-->'
    )


def insert_block(page, slug):
    score = block(slug)
    if not score:
        return page
    content = re.sub(r'<!--LIFE-SCORE-->.*?<!--LIFE-SCORE-END-->', '', page, flags=re.S)
    content = re.sub(r'<!--LIFE-STAMP-->.*?<!--LIFE-STAMP-END-->', '', content, flags=re.S)
    content = re.sub(r'<!--DISTRICT-NAV-->.*?<!--DISTRICT-NAV-END-->', '', content, flags=re.S)
    content = content.replace(
        'Приближайте двумя пальцами или колесом с Ctrl.',
        'Приближайте колёсиком мыши, кнопками +/− или двумя пальцами.',
    )
    content = ensure_section_ids(content)
    h1_pos = content.find('<h1')
    header = content.find('</header>', h1_pos)
    if header < 0:
        return page
    stamp = stamp_html(slug, content)
    content = content[:header] + stamp + content[header:]
    header = content.find('</header>', h1_pos)
    end = header + len('</header>')
    tail = content[end:]
    district_map = re.search(r'<section class="map"[^>]*>.*?</section>', tail, re.S)
    if not district_map or 'id="dm"' not in district_map[0]:
        raise ValueError(f'На странице района {slug} не найдена карта')
    following = tail[:district_map.start()].strip('\n')
    return '\n'.join(part for part in (
        content[:end], district_map[0], score, following, tail[district_map.end():].lstrip('\n')
    ) if part)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--district', choices=sorted(D['d']))
    args = parser.parse_args()
    root = Path(REPO) / 'rayon'
    paths = [root / args.district / 'index.html'] if args.district else sorted(root.glob('*/index.html'))
    changed = 0
    for path in paths:
        original = path.read_text(encoding='utf-8')
        updated = insert_block(original, path.parent.name)
        if updated != original:
            path.write_text(updated, encoding='utf-8', newline='\n')
            changed += 1
    print('Балл для жизни: обновлено страниц', changed)
