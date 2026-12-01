"""Add the site's single inline RSYA placement, or remove it with --remove."""

import argparse
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SECTIONS = (
    'index', 'climate', 'ecology', 'housing', 'new-moscow',
    'parks', 'social', 'sport', 'transport',
)
LOADER = '''<!-- Yandex.RTB -->
<script>window.yaContextCb=window.yaContextCb||[]</script>
<script src="https://yandex.ru/ads/system/context.js" async></script>
<!-- /Yandex.RTB -->
'''
CSS = '''<style>.adslot{
  display:flow-root; position:static; clear:both; box-sizing:border-box;
  width:100%; max-width:1100px; margin-inline:auto; overflow:clip;
}</style>
'''
BLOCK = '''<section class="adslot" aria-label="Реклама"><!-- Yandex.RTB R-A-20355368-1 --><div id="yandex_rtb_R-A-20355368-1"></div><script>window.yaContextCb.push(()=>{Ya.Context.AdvManager.render({"blockId":"R-A-20355368-1","renderTo":"yandex_rtb_R-A-20355368-1"})})</script></section>
'''
REDIRECT = re.compile(r'''<meta\b[^>]*\bhttp-equiv\s*=\s*["']?refresh\b''', re.I)


def clean(html):
    html = re.sub(r'<!-- Yandex.RTB -->.*?<!-- /Yandex.RTB -->\r?\n?', '', html, flags=re.S)
    html = re.sub(r'<style>\.adslot\{[^<]*</style>\r?\n?', '', html)
    return re.sub(r'<section class="adslot".*?</section>\r?\n?', '', html, flags=re.S)


def update(html, remove):
    source = clean(html)
    if remove or REDIRECT.search(source.partition('</head>')[0]):
        return source

    head = source.index('</head>')
    body = source.rindex('</body>')
    if head >= body:
        raise ValueError('closing </head> must precede closing </body>')

    newline = '\r\n' if '\r\n' in source else '\n'
    assets = (LOADER + CSS).replace('\n', newline)
    block = BLOCK.replace('\n', newline)
    return source[:head] + assets + source[head:body] + block + source[body:]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--remove', action='store_true', help='remove the placement')
    args = parser.parse_args()
    pages = [ROOT / f'{section}.html' for section in SECTIONS]
    for folder in ('rayon', 'reyting'):
        pages.extend(sorted((ROOT / folder).rglob('index.html')))

    changes = []
    for path in pages:
        html = path.read_bytes().decode('utf-8')
        try:
            revised = update(html, args.remove)
        except ValueError as error:
            parser.exit(1, f'{path.relative_to(ROOT)}: {error}\n')
        if revised != html:
            changes.append((path, revised))

    for path, html in changes:
        path.write_bytes(html.encode('utf-8'))
    print(f'Updated {len(changes)} pages')


if __name__ == '__main__':
    main()
