#!/usr/bin/env python3
"""Merge 7 pure OSM duplicate park pages onto canonical URLs via clean redirects.

Pattern matches tools/merge_sechenov_garden.py:
- Keeps historical estate usadba-izmaylovo separate.
- Redirect pages have NO noindex and NO RSYA adslot.
- Never pops middle elements from parks.html const PARKS (preserves id = index + 1).
- Idempotent.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://www.mskatlas.ru'

MERGES = {
    'oopt-tsaritsyno': ('muzey-zapovednik-tsaritsyno', 'Музей-заповедник «Царицыно»', 2, 7),
    'dvortsovo-parkovyy-ansambl-tsaritsyno': ('muzey-zapovednik-tsaritsyno', 'Музей-заповедник «Царицыно»', 22, 7),
    'angliyskiy-park-tsaritsyna': ('muzey-zapovednik-tsaritsyno', 'Музей-заповедник «Царицыно»', 56, 7),
    'oopt-izmaylovo': ('izmaylovskiy-park', 'Измайловский парк', 3, 4),
    'pkio-izmaylovo': ('izmaylovskiy-park', 'Измайловский парк', 9, 4),
    'prirodno-istoricheskiy-park-sokolniki': ('park-sokolniki', 'Парк Сокольники', 21, 6),
    'landshaftnyy-park-yuzhnoe-butovo-188': ('landshaftnyy-park-yuzhnoe-butovo', 'Ландшафтный парк «Южное Бутово»', 187, 155),
}
OLD_SLUGS = set(MERGES.keys())
CANON_SHOW_INDICES = {4, 7}  # Измайловский парк (id 5), Музей-заповедник «Царицыно» (id 8)


def write_if_changed(path, text, newline='\n'):
    before = path.read_text(encoding='utf-8')
    if text != before:
        path.write_text(text, encoding='utf-8', newline=newline)
        return True
    return False


def dump_compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))


def redirect_html(canon, canon_name):
    return (
        f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">'
        f'<title>{canon_name} — Атлас Москвы</title>'
        f'<link rel="canonical" href="{BASE}/parks/{canon}/">'
        f'<meta http-equiv="refresh" content="0; url=../{canon}/">'
        f'<script>location.replace("../{canon}/"+location.hash)</script>'
        f'<meta property="og:image" content="{BASE}/assets/og/parks.jpg">'
        f'<meta name="twitter:card" content="summary_large_image"></head>'
        f'<body><p><a href="../{canon}/">{canon_name} — карта, дорожки и места рядом →</a></p></body></html>\n'
    )


def rewrite_links_in_html(html_text, own_slug=None):
    # First handle <li><a href="...{old}/">...</a></li> cleanly with deduplication
    for old, (canon, canon_name, _, _) in MERGES.items():
        li_pat = re.compile(rf'<li><a href="([^"]*/)?{re.escape(old)}/">[^<]*</a></li>')
        def repl_li(m):
            prefix = m.group(1) or ''
            # Drop if pointing to own page or if canonical already linked on this page
            if own_slug == canon or re.search(rf'href="[^"]*{re.escape(canon)}/"', html_text):
                return ''
            return f'<li><a href="{prefix}{canon}/">{canon_name}</a></li>'
        html_text = li_pat.sub(repl_li, html_text)
        # Replace any remaining href pointing to old/
        href_pat = re.compile(rf'href="([^"]*/)?{re.escape(old)}/"')
        html_text = href_pat.sub(lambda m: f'href="{m.group(1) or ""}{canon}/"', html_text)
    return html_text


def main():
    changed = 0

    # 1. Replace 7 duplicate park pages with clean instant redirects (no noindex, no RSYA)
    for old, (canon, canon_name, _, _) in MERGES.items():
        p = ROOT / 'parks' / old / 'index.html'
        if write_if_changed(p, redirect_html(canon, canon_name)):
            changed += 1

    # 2. Remove 7 old URLs from sitemap.xml (426 -> 419, pure LF)
    sm_p = ROOT / 'sitemap.xml'
    sm_lines = sm_p.read_text(encoding='utf-8').splitlines()
    drop_urls = {f'{BASE}/parks/{old}/' for old in OLD_SLUGS}
    canon_urls = {f'{BASE}/parks/{v[0]}/' for v in MERGES.values()}
    new_sm = []
    for l in sm_lines:
        m = re.search(r'<loc>(.*?)</loc>', l)
        if m and m.group(1) in drop_urls:
            continue
        if m and m.group(1) in canon_urls:
            l = re.sub(r'<lastmod>.*?</lastmod>', '<lastmod>2026-12-28</lastmod>', l)
        new_sm.append(l)
    sm_out = '\n'.join(new_sm) + '\n'
    assert sm_out.count('<url>') == 419, f'Expected 419 sitemap URLs, got {sm_out.count("<url>")}'
    if write_if_changed(sm_p, sm_out):
        changed += 1

    # 3. parks/catalog/parks.json (215 -> 208)
    pj_p = ROOT / 'parks/catalog/parks.json'
    pj = json.loads(pj_p.read_text(encoding='utf-8'))
    pj_new = [item for item in pj if item.get('slug') not in OLD_SLUGS]
    assert len(pj_new) == 208, f'Expected 208 parks.json entries, got {len(pj_new)}'
    if write_if_changed(pj_p, dump_compact(pj_new) + '\n'):
        changed += 1

    # 4. parks/catalog/scene/index.json (385 -> 378) + parks/catalog/scene.html alias map
    sc_idx_p = ROOT / 'parks/catalog/scene/index.json'
    sc_idx = json.loads(sc_idx_p.read_text(encoding='utf-8'))
    sc_idx['parks'] = [item for item in sc_idx['parks'] if item.get('slug') not in OLD_SLUGS]
    assert len(sc_idx['parks']) == 378, f'Expected 378 scenes, got {len(sc_idx["parks"])}'
    sc_idx['date'] = '28.12.2026'
    if write_if_changed(sc_idx_p, dump_compact(sc_idx) + '\n'):
        changed += 1

    sc_p = ROOT / 'parks/catalog/scene.html'
    sc = sc_p.read_text(encoding='utf-8')
    aliases = {'botanicheskiy-sad-sechenovskogo-universiteta': 'botanicheskiy-sad-pervogo-mgmu-imeni-i-m-sechenova'}
    for old, (canon, _, _, _) in MERGES.items():
        aliases[old] = canon
    old_alias_line = "  const route=rawRoute==='botanicheskiy-sad-sechenovskogo-universiteta'?'botanicheskiy-sad-pervogo-mgmu-imeni-i-m-sechenova':rawRoute;"
    new_alias_line = f'  const routeAliases={dump_compact(aliases)};\n  const route=routeAliases[rawRoute]||rawRoute;'
    if old_alias_line in sc:
        sc = sc.replace(old_alias_line, new_alias_line, 1)
    elif 'const routeAliases=' in sc:
        sc = re.sub(r'  const routeAliases=\{.*?\};', f'  const routeAliases={dump_compact(aliases)};', sc, count=1)
    else:
        raise RuntimeError('Alias line not found in scene.html')
    sc = sc.replace('385 парков', '378 парков')
    if write_if_changed(sc_p, sc):
        changed += 1

    # 5. parks.html const PARKS (keep length 215, only toggle dup/d)
    ph_p = ROOT / 'parks.html'
    ph = ph_p.read_text(encoding='utf-8')
    m = re.search(r'(const PARKS = )(\[.*?\])(;)', ph)
    assert m, 'const PARKS not found'
    parks_arr = json.loads(m.group(2))
    assert len(parks_arr) == 215, f'Expected 215 entries in parks.html PARKS, got {len(parks_arr)}'
    for old, (_, _, old_idx, _) in MERGES.items():
        parks_arr[old_idx]['dup'] = 1
        parks_arr[old_idx]['d'] = []
    for cidx in CANON_SHOW_INDICES:
        parks_arr[cidx]['dup'] = 0
    ph_new = ph[:m.start(2)] + dump_compact(parks_arr) + ph[m.end(2):]
    ph_new = re.sub(r'parks/catalog/parks\.json\?v=[^"\']+', 'parks/catalog/parks.json?v=20261228', ph_new)
    ph_new = re.sub(r'parks/catalog/scene/index\.json\?v=[^"\']+', 'parks/catalog/scene/index.json?v=20261228', ph_new)
    if write_if_changed(ph_p, ph_new):
        changed += 1

    # 6. assets/district-parks.json & assets/home-search-extra.json
    dp_p = ROOT / 'assets/district-parks.json'
    dp = json.loads(dp_p.read_text(encoding='utf-8'))
    dp_new = [row for row in dp if row[1].strip('/') not in OLD_SLUGS]
    assert len(dp_new) == len(dp) - len(OLD_SLUGS)
    if write_if_changed(dp_p, dump_compact(dp_new) + '\n'):
        changed += 1

    hse_p = ROOT / 'assets/home-search-extra.json'
    hse = json.loads(hse_p.read_text(encoding='utf-8'))
    before_hp = len(hse['parks'])
    hse['parks'] = [row for row in hse['parks'] if row[0] not in OLD_SLUGS]
    assert len(hse['parks']) == before_hp - len(OLD_SLUGS)
    if write_if_changed(hse_p, dump_compact(hse) + '\n'):
        changed += 1

    # 7. Rewrite/deduplicate inbound links across parks/catalog/index.html, rayon/*/, non-redirect parks/*/
    # Update counts in index.html and parks/catalog/index.html too
    idx_p = ROOT / 'index.html'
    idx_t = idx_p.read_text(encoding='utf-8').replace('385 парков', '378 парков')
    if write_if_changed(idx_p, idx_t):
        changed += 1

    html_targets = [ROOT / 'parks/catalog/index.html']
    html_targets.extend(sorted((ROOT / 'rayon').glob('*/index.html')))
    html_targets.extend(
        p for p in sorted((ROOT / 'parks').glob('*/index.html'))
        if p.parent.name not in OLD_SLUGS and 'http-equiv="refresh"' not in p.read_text(encoding='utf-8')
    )
    for p in html_targets:
        t = p.read_text(encoding='utf-8')
        own = p.parent.name if p.parent.parent.name == 'parks' else None
        t2 = rewrite_links_in_html(t, own_slug=own)
        if p == ROOT / 'parks/catalog/index.html':
            t2 = t2.replace('215 парков', '208 парков').replace('385 парков', '378 парков')
        if t2 != t:
            p.write_text(t2, encoding='utf-8', newline='')
            changed += 1

    # Verify ZERO inbound links from non-redirect HTML pages to any redirected slug
    bad = []
    for p in html_targets:
        t = p.read_text(encoding='utf-8')
        for old in OLD_SLUGS:
            if f'/{old}/"' in t or f'"{old}/"' in t or f'../{old}/"' in t:
                bad.append((p.relative_to(ROOT).as_posix(), old))
    assert not bad, f'Remaining inbound links to redirected slugs: {bad}'
    print(f'OK merge_duplicate_parks: updated {changed} files, sitemap=419, parks.json=208, scenes=378, 0 inbound old links')


if __name__ == '__main__':
    main()
