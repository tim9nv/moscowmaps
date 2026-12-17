"""Apply reviewed visitor notes without rebuilding unrelated park pages."""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GUIDES = json.loads((ROOT / 'tools/data/garden_guides.json').read_text(encoding='utf-8'))


def guide_ready(slug):
    guide = GUIDES.get(slug, {})
    note = ROOT / 'tools/data/park_notes' / (slug + '.html')
    return bool(guide.get('checked') and note.exists() and len(re.sub('<[^>]+>', '', note.read_text(encoding='utf-8'))) > 600)


def apply_visit_guide(page, slug):
    if slug == 'muzey-zapovednik-tsaritsyno':
        # Show the dated notice until the last affected day ends in Moscow.
        notice = '''<section class="park-sec" id="holiday-hours" aria-labelledby="holiday-title">
  <h2 id="holiday-title">Царицыно в новогодние праздники</h2>
  <p><b>31 декабря 2026 года</b> парк открыт с 06:00 до 22:00. В остальные дни праздников можно гулять с 06:00 до полуночи.</p>
  <p><b>31 декабря и 1 января</b> Большой дворец, Хлебный и Оперный дома, Третий Кавалерский корпус и оранжереи закрыты. С 2 по 10 января 2027 года они открыты с 10:00 до 18:00. <a href="https://tsaritsyno-museum.ru/the_museum/press-center/news/rezhim-raboty-muzeya-i-parka-v-novogodnie-prazdniki/">Расписание музея и касс</a></p>
</section>
<script>if(Date.now()>=Date.parse("2027-01-11T00:00:00+03:00"))document.getElementById("holiday-hours").remove()</script>'''
        page = re.sub(r'<!--PARK-HOURS-->.*?<!--/PARK-HOURS-->', '', page, flags=re.S)
        return re.sub(r'(<h1 id="title">.*?</header>)',
                      lambda m: m[1] + '<!--PARK-HOURS-->' + notice + '<!--/PARK-HOURS-->',
                      page, count=1, flags=re.S)
    if not guide_ready(slug):
        return page
    guide = GUIDES[slug]
    note = (ROOT / 'tools/data/park_notes' / (slug + '.html')).read_text(encoding='utf-8').strip()
    block = '<!--PARK-VISIT-->' + note + '<!--PARK-VISIT-END-->'
    if '<!--PARK-VISIT-->' in page:
        page = re.sub(r'<!--PARK-VISIT-->.*?<!--PARK-VISIT-END-->', lambda _: block, page, flags=re.S)
    elif note in page:
        page = page.replace(note, block, 1)
    else:
        page, count = re.subn(r'(?=<p id="load-error")', lambda _: block + '\n', page, count=1)
        if count != 1:
            raise ValueError(f'No visitor-note anchor: {slug}')
    for pattern, value in [
        (r'(<title>).*?(</title>)', guide['title']),
        (r'(<h1 id="title">).*?(</h1>)', guide['heading']),
        (r'(<p id="intro">).*?(</p>)', guide['intro']),
        (r'(<meta name="description" content=").*?(">)', guide['description']),
        (r'(<meta property="og:title" content=").*?(">)', guide['title']),
        (r'(<meta property="og:description" content=").*?(">)', guide['description']),
    ]:
        page = re.sub(pattern, lambda m: m[1] + html.escape(value, quote=True) + m[2], page, count=1, flags=re.S)
    page = re.sub(r'<meta name="robots" content="noindex, follow">', '', page)
    if guide.get('historic_map'):
        page = page.replace('Открыть карту</a>', 'Прежняя площадка на карте</a>')
        page = page.replace('>Карта парка</h2>', '>Прежняя площадка сада</h2>')
        page = page.replace('Прогулки по Москве · Пресненский', 'Новый адрес · Крылатское')
        page = page.replace('Другие парки рядом</h2>', 'Парки у прежней площадки</h2>')
        page = page.replace('Район Пресненский</a>', 'Прежняя площадка: Пресненский</a>')
        def schema(match):
            data = json.loads(match[1])
            if data.get('@type') == 'Park':
                data = {'@context': 'https://schema.org', '@type': 'WebPage', 'url': 'https://www.mskatlas.ru/parks/' + slug + '/', 'name': guide['title'], 'description': guide['description']}
            return '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=False) + '</script>'
        page = re.sub(r'<script type="application/ld\+json">(.*?)</script>', schema, page, flags=re.S)
    if 'application/ld+json' not in page:
        data = {'@context': 'https://schema.org', '@type': 'WebPage',
                'url': 'https://www.mskatlas.ru/parks/' + slug + '/',
                'name': guide['title'], 'description': guide['description'],
                'dateModified': guide['checked']}
        page = page.replace('</head>', '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=False) + '</script>\n</head>', 1)
    return page


if __name__ == '__main__':
    sitemap_path = ROOT / 'sitemap.xml'
    sitemap = sitemap_path.read_text(encoding='utf-8')
    for slug, guide in GUIDES.items():
        if not guide_ready(slug):
            continue
        target = ROOT / 'parks' / slug / 'index.html'
        before = target.read_text(encoding='utf-8')
        after = apply_visit_guide(before, slug)
        if after != before:
            target.write_text(after, encoding='utf-8')
        url = 'https://www.mskatlas.ru/parks/' + slug + '/'
        entry = f'  <url><loc>{url}</loc><lastmod>{guide["checked"]}</lastmod></url>\n'
        pattern = r'\s*<url><loc>' + re.escape(url) + r'</loc>.*?</url>\s*'
        if re.search(pattern, sitemap, re.S):
            sitemap = re.sub(pattern, lambda _: '\n' + entry, sitemap, count=1, flags=re.S)
        else:
            sitemap = sitemap.replace('</urlset>', entry + '</urlset>')
    sitemap_path.write_text(sitemap, encoding='utf-8')
    print('Reviewed garden pages and Sitemap updated:', len(GUIDES))
