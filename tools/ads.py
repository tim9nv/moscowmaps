"""Add the site's single inline RSYA placement, or remove it with --remove."""

import argparse
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SECTIONS = (
    'index', 'climate', 'ecology', 'housing', 'new-moscow',
    'parks', 'social', 'sport', 'transport', 'roads',
    'house-map', 'nearby-home', 'atlas-map', 'metro-history',
)
LOADER = '''<!-- Yandex.RTB -->
<script>window.yaContextCb=window.yaContextCb||[]</script>
<script src="https://yandex.ru/ads/system/context.js" async></script>
<!-- /Yandex.RTB -->
'''
CSS = '''<style>.adslot{
  display:flow-root; position:static; clear:both; box-sizing:border-box;
  width:100%; max-width:1100px; margin:20px auto; padding-inline:16px; overflow:clip;
}</style>
'''
BLOCK = '''<section class="adslot" aria-label="Реклама"><!-- Yandex.RTB R-A-20355368-1 --><div id="yandex_rtb_R-A-20355368-1"></div><script>window.yaContextCb.push(()=>{Ya.Context.AdvManager.render({"blockId":"R-A-20355368-1","renderTo":"yandex_rtb_R-A-20355368-1"})})</script></section>
'''
REDIRECT = re.compile(r'''<meta\b[^>]*\bhttp-equiv\s*=\s*["']?refresh\b''', re.I)
NOINDEX = re.compile(r'''<meta\b[^>]*\bcontent\s*=\s*["'][^"']*\bnoindex\b''', re.I)


def clean(html):
    html = re.sub(r'<!-- Yandex.RTB -->.*?<!-- /Yandex.RTB -->\r?\n?', '', html, flags=re.S)
    html = re.sub(r'<style>\.adslot\{[^<]*</style>\r?\n?', '', html)
    return re.sub(r'<section class="adslot".*?</section>\r?\n?', '', html, flags=re.S)


def update(html, remove, rel_path=''):
    source = clean(html)
    head_part = source.partition('</head>')[0]
    if remove or REDIRECT.search(head_part) or NOINDEX.search(head_part):
        return source

    head = source.index('</head>')
    body = source.rindex('</body>')
    if head >= body:
        raise ValueError('closing </head> must precede closing </body>')

    newline = '\r\n' if '\r\n' in source else '\n'
    assets = (LOADER + CSS).replace('\n', newline)
    block = BLOCK.replace('\n', newline)
    mid = source[head:body]

    if rel_path == 'index.html' and '<section class="dl-sec">' in mid:
        mid = mid.replace('<section class="dl-sec">', block + '<section class="dl-sec">', 1)
    elif rel_path.startswith('rayon/') and '<!--DIST-RADAR-END-->' in mid:
        mid = re.sub(r'<!--DIST-RADAR-END-->(?:\r?\n)*', '<!--DIST-RADAR-END-->', mid, count=1)
        mid = mid.replace('<!--DIST-RADAR-END-->', '<!--DIST-RADAR-END-->' + block, 1)
    elif '</main>' in mid:
        idx = mid.rfind('</main>')
        mid = mid[:idx] + block + mid[idx:]
    else:
        mid = mid + block

    return source[:head] + assets + mid + source[body:]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--remove', action='store_true', help='remove the placement')
    args = parser.parse_args()
    pages = [ROOT / f'{section}.html' for section in SECTIONS if (ROOT / f'{section}.html').exists()]
    if (ROOT / 'parks/catalog/scene.html').exists():
        pages.append(ROOT / 'parks/catalog/scene.html')
    for folder in ('rayon', 'reyting', 'parks', 'zagorod'):
        pages.extend(sorted((ROOT / folder).rglob('index.html')))

    changes = []
    for path in pages:
        rel_path = path.relative_to(ROOT).as_posix()
        html = path.read_bytes().decode('utf-8')
        try:
            revised = update(html, args.remove, rel_path)
        except ValueError as error:
            parser.exit(1, f'{rel_path}: {error}\n')
        if revised != html:
            changes.append((path, revised))

    for path, html in changes:
        path.write_bytes(html.encode('utf-8'))
    print(f'Updated {len(changes)} pages')


if __name__ == '__main__':
    main()
