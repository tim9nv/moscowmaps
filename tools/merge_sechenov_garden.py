"""Unify Sechenov Botanical Garden onto its Google-submitted canonical URL.

Merges active Krylatskoye map/data (id=198) into
parks/botanicheskiy-sad-pervogo-mgmu-imeni-i-m-sechenova/index.html and turns
parks/botanicheskiy-sad-sechenovskogo-universiteta/index.html into an instant
redirect without noindex. Idempotent.
"""
import json
import re
from pathlib import Path

from park_visit_guides import apply_visit_guide

ROOT = Path(__file__).resolve().parents[1]
MAIN_SLUG = 'botanicheskiy-sad-pervogo-mgmu-imeni-i-m-sechenova'
OLD_SLUG = 'botanicheskiy-sad-sechenovskogo-universiteta'
BASE = 'https://www.mskatlas.ru'


def write_if_changed(path, text):
    before = path.read_text(encoding='utf-8')
    if text != before:
        nl = '\r\n' if b'\r\n' in path.read_bytes() else '\n'
        path.write_bytes(text.replace('\r\n', '\n').replace('\n', nl).encode('utf-8'))
        print('Updated:', path.relative_to(ROOT).as_posix())


def main():
    # 1. Main canonical page -> active Krylatskoye campus PARK_ID="198"
    main_path = ROOT / 'parks' / MAIN_SLUG / 'index.html'
    page = main_path.read_text(encoding='utf-8')
    page = page.replace('window.PARK_ID="216";', 'window.PARK_ID="198";')
    page = re.sub(
        r'(<nav class="crumb"[^>]*><a href="\.\./catalog/">Все карты парков</a> / )[^<]+(</nav>)',
        r'\g<1>Ботанический сад Сеченовского университета\g<2>',
        page, count=1
    )
    page = page.replace('Прежняя площадка на карте</a>', 'Открыть карту</a>')
    page = page.replace('>Прежняя площадка сада</h2>', '>Карта сада в Крылатском</h2>')
    page = re.sub(
        r'<section class="park-sec"><h2>Парки у прежней площадки</h2>.*?</section>',
        '<section class="park-sec"><h2>Другие парки рядом</h2><ul class="park-names">'
        '<li><a href="../krylatskie-holmy/">Крылатские холмы</a></li></ul></section>',
        page, count=1, flags=re.S
    )
    page = re.sub(
        r'<section class="park-sec"><h2>Другие парки рядом</h2>.*?</section>',
        '<section class="park-sec"><h2>Другие парки рядом</h2><ul class="park-names">'
        '<li><a href="../krylatskie-holmy/">Крылатские холмы</a></li></ul></section>',
        page, count=1, flags=re.S
    )
    page = re.sub(
        r'<nav class="park-links" aria-label="Районы рядом">.*?</nav>',
        '<nav class="park-links" aria-label="Районы рядом"><a href="../../rayon/krylatskoe/">Район Крылатское</a></nav>',
        page, count=1, flags=re.S
    )
    page = page.replace('"dateModified": "2026-12-10"', '"dateModified": "2026-12-21"')
    page = apply_visit_guide(page, MAIN_SLUG)
    page = re.sub(
        r'"dateModified"\s*:\s*"2026-12-10"',
        '"dateModified": "2026-12-21"',
        page
    )
    write_if_changed(main_path, page)

    # 2. Old duplicate URL -> clean redirect without noindex
    old_path = ROOT / 'parks' / OLD_SLUG / 'index.html'
    redirect = (
        f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">'
        f'<title>Ботанический сад Сеченова: новый адрес и посещение</title>'
        f'<link rel="canonical" href="{BASE}/parks/{MAIN_SLUG}/">'
        f'<meta http-equiv="refresh" content="0; url=../{MAIN_SLUG}/">'
        f'<script>location.replace("../{MAIN_SLUG}/"+location.hash)</script>'
        f'<meta property="og:image" content="https://www.mskatlas.ru/assets/og/parks.jpg">'
        f'<meta name="twitter:card" content="summary_large_image"></head>'
        f'<body><p><a href="../{MAIN_SLUG}/">Ботанический сад Сеченовского университета — '
        f'адрес, карта в Крылатском и условия посещения →</a></p></body></html>\n'
    )
    write_if_changed(old_path, redirect)

    # 3. parks.html const PARKS and parkUrlById
    ph_path = ROOT / 'parks.html'
    ph = ph_path.read_text(encoding='utf-8')
    m = re.search(r'const PARKS = (.*?);\n', ph)
    assert m, 'const PARKS not found'
    parks_arr = json.loads(m.group(1))
    # id=198 -> index 197 (Krylatskoye), id=216 -> index 215 (old Presnensky)
    assert 'Сеченов' in parks_arr[197]['n'] and parks_arr[197]['d'] == ['Крылатское']
    assert 'Сеченов' in parks_arr[215]['n']
    parks_arr[197]['k'] = 'garden'
    parks_arr[197]['s'] = 'Ботанический сад Сеченова'
    parks_arr[215]['dup'] = 1
    parks_arr[215]['d'] = []
    ph = ph[:m.start(1)] + json.dumps(parks_arr, ensure_ascii=False, separators=(',', ':')) + ph[m.end(1):]
    if '"198":"parks/' not in ph:
        ph = ph.replace(
            'let parkUrlById={"14":"parks/botanicheskiy-sad/","21":"parks/vdnh/"}',
            f'let parkUrlById={{"14":"parks/botanicheskiy-sad/","21":"parks/vdnh/","198":"parks/{MAIN_SLUG}/"}}'
        )
    ph = re.sub(r'parks/catalog/parks\.json\?v=[^"\']+', 'parks/catalog/parks.json?v=20261221', ph)
    ph = re.sub(r'parks/catalog/scene/index\.json\?v=[^"\']+', 'parks/catalog/scene/index.json?v=20261221', ph)
    write_if_changed(ph_path, ph)

    # 4. parks/catalog/parks.json
    cat_path = ROOT / 'parks/catalog/parks.json'
    cat = json.loads(cat_path.read_text(encoding='utf-8'))
    new_cat = []
    for item in cat:
        if item['id'] == '216':
            continue
        if item['id'] == '198':
            item = dict(item, url=f'../{MAIN_SLUG}/', slug=MAIN_SLUG, short='Ботанический сад Сеченова')
        new_cat.append(item)
    write_if_changed(cat_path, json.dumps(new_cat, ensure_ascii=False, separators=(',', ':')))

    # 5. parks/catalog/index.html
    ci_path = ROOT / 'parks/catalog/index.html'
    ci = ci_path.read_text(encoding='utf-8')
    ci = ci.replace(f'href="../{OLD_SLUG}/"', f'href="../{MAIN_SLUG}/"')
    ci = re.sub(
        rf'<li><a href="\.\./{MAIN_SLUG}/">Ботанический сад Первого МГМУ имени И\. М\. Сеченова</a></li>',
        '',
        ci
    )
    # Remove duplicate entry only inside ЦАО if both exist; ensure ЗАО retains it.
    if ci.count(f'href="../{MAIN_SLUG}/"') == 0:
        raise ValueError('Lost canonical Sechenov link in parks/catalog/index.html')
    write_if_changed(ci_path, ci)

    # 6. parks/catalog/scene/index.json and parks/catalog/scene.html
    sc_idx_path = ROOT / 'parks/catalog/scene/index.json'
    sc_idx = json.loads(sc_idx_path.read_text(encoding='utf-8'))
    new_parks = []
    for item in sc_idx['parks']:
        if item['id'] == '216':
            continue
        if item['id'] == '198':
            item = dict(item, slug=MAIN_SLUG, alias='Ботанический сад Сеченова')
        new_parks.append(item)
    sc_idx['parks'] = new_parks
    write_if_changed(sc_idx_path, json.dumps(sc_idx, ensure_ascii=False, separators=(',', ':')))

    sc_path = ROOT / 'parks/catalog/scene.html'
    sc = sc_path.read_text(encoding='utf-8')
    alias_line = f"const [rawRoute,spot]=(location.hash.slice(1)||'vdnh').split('/');\n  const route=rawRoute==='{OLD_SLUG}'?'{MAIN_SLUG}':rawRoute;"
    if alias_line not in sc:
        old_line = "const [route,spot]=(location.hash.slice(1)||'vdnh').split('/');"
        assert old_line in sc, 'route parse line missing in scene.html'
        sc = sc.replace(old_line, alias_line, 1)
    write_if_changed(sc_path, sc)

    # 7. Static neighbor links
    for rel in ('rayon/krylatskoe/index.html', 'parks/krylatskie-holmy/index.html'):
        p = ROOT / rel
        t = p.read_text(encoding='utf-8')
        t = t.replace(f'{OLD_SLUG}/', f'{MAIN_SLUG}/')
        write_if_changed(p, t)

    for rel in (
        'rayon/presnenskiy/index.html',
        'parks/krasnogvardeyskie-prudy/index.html',
        'parks/park-dekabrskogo-vosstaniya/index.html',
        'parks/park-krasnaya-presnya/index.html',
    ):
        p = ROOT / rel
        t = p.read_text(encoding='utf-8')
        t = re.sub(rf'<li><a href="[^"]*{MAIN_SLUG}/">[^<]*</a></li>', '', t)
        write_if_changed(p, t)

    print('Sechenov garden merge complete.')


if __name__ == '__main__':
    main()
