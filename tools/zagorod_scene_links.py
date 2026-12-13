"""Refresh just the map hooks when updating the published trip pages."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
version = '20261212-explorer'
guides = {
    'arhangelskoe': ('Вход в парк по билету. До 11 апреля 2027 года действует зимнее расписание. Перед обратной поездкой сверьте остановку и время отправления до метро «Тушинская» или «Строгино».', 'https://arhangelskoe.su/for_visitor/working_hours/', 'Часы работы музея'),
    'losinaya-biostantsiya': ('Билет на территорию и экскурсии по тропам оплачиваются отдельно. Для возвращения откройте на карте остановку «4-я Парковая улица» и сверьте рейсы до ВДНХ или платформы Перловская.', 'https://losinyiostrov.ru/ekotsentry/ob-ekokomplekse-losinaya-biostantsiya/', 'Условия посещения и транспорт'),
}

def trip_map(page, slug):
    if 'window.ZG={points:' not in page or 'numbered:true' not in page:
        return page
    page = re.sub(r'<link rel="stylesheet" href="../zg-map.css[^"]*">', '', page)
    page = page.replace('</head>', f'<link rel="stylesheet" href="../zg-map.css?v={version}"></head>', 1)
    page = re.sub(r'\.\./zg.js\?v=[^"]+', '../zg.js?v=' + version, page)
    page = re.sub(r'<!--ZG-GUIDE-->.*?<!--/ZG-GUIDE-->', '', page)
    extra = ''
    if slug in guides:
        msg, url, title = guides[slug]
        extra = (f'<!--ZG-GUIDE--><p class="zg-access">{msg} <a href="{url}" rel="noopener" target="_blank">{title} ↗</a></p><!--/ZG-GUIDE-->')
    scene = f' data-scene="{slug}"' if (root / 'tools/data/zagorod_scene' / f'{slug}.json').exists() else ''
    return re.sub(r'<div id="zgmap"(?: data-scene="[^"]+")?', extra + '<div id="zgmap"'+scene, page)

if __name__ == '__main__':
    count = 0
    for path in (root / 'zagorod').glob('*/index.html'):
        source = path.read_bytes().decode('utf-8')
        target = trip_map(source, path.parent.name)
        if source != target:
            path.write_bytes(target.encode('utf-8'))
            count += 1
    print(count)
