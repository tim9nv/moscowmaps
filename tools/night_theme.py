"""Ночная тема и широкая раскладка «слева заголовок и управление, справа карта» (с 10.11.2026).
Запуск: python3 tools/night_theme.py — идемпотентно: блоки NIGHT-THEME и WIDE-LAYOUT заменяются целиком.
Вешает data-theme="dark" на <html> (включает тёмные шкалы страниц), поверх — ночные цвета и звёзды.
"""
import glob, math, os, re, random, urllib.parse
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _build_topo_stars_svg():
    W, N = 900, 32
    step = W / N

    def h(u, v):
        return (
            1.00 * math.sin(u + 0.4) * math.cos(v - 0.3)
            + 0.72 * math.sin(2 * u - v + 1.1)
            + 0.55 * math.cos(u + 2 * v - 0.7)
            + 0.38 * math.sin(2 * u + 2 * v + 0.5)
            + 0.24 * math.cos(3 * u - 2 * v + 1.9)
        )

    G = [[h(2 * math.pi * (i % N) / N, 2 * math.pi * (j % N) / N) for i in range(N + 1)] for j in range(N + 1)]

    def lerp(p0, p1, v0, v1, t):
        dv = v1 - v0
        f = (t - v0) / dv if abs(dv) > 1e-9 else 0.5
        f = max(0.0, min(1.0, f))
        return p0 + f * (p1 - p0)

    def isoline_d(level):
        segs = []
        for j in range(N):
            y0, y1 = j * step, (j + 1) * step
            row0, row1 = G[j], G[j + 1]
            for i in range(N):
                x0, x1 = i * step, (i + 1) * step
                a, b, c, d = row0[i], row0[i + 1], row1[i + 1], row1[i]
                idx = (8 if a >= level else 0) | (4 if b >= level else 0) | (2 if c >= level else 0) | (1 if d >= level else 0)
                if idx == 0 or idx == 15:
                    continue
                top = (lerp(x0, x1, a, b, level), y0)
                right = (x1, lerp(y0, y1, b, c, level))
                bottom = (lerp(x0, x1, d, c, level), y1)
                left = (x0, lerp(y0, y1, a, d, level))
                if idx in (5, 10):
                    center = 0.25 * (a + b + c + d) >= level
                    if (idx == 5 and center) or (idx == 10 and not center):
                        segs.extend([(top, right), (bottom, left)])
                    else:
                        segs.extend([(top, left), (right, bottom)])
                else:
                    pairs = {
                        1: (left, bottom), 14: (left, bottom),
                        2: (bottom, right), 13: (bottom, right),
                        3: (left, right), 12: (left, right),
                        4: (top, right), 11: (top, right),
                        6: (top, bottom), 9: (top, bottom),
                        7: (top, left), 8: (top, left),
                    }
                    segs.append(pairs[idx])
        if not segs:
            return ''

        def key(pt):
            return (round(pt[0], 2), round(pt[1], 2))

        adj = {}
        for s_idx, (p, q) in enumerate(segs):
            kp, kq = key(p), key(q)
            adj.setdefault(kp, []).append((s_idx, q, kq))
            adj.setdefault(kq, []).append((s_idx, p, kp))

        used = [False] * len(segs)
        chains = []

        def walk(start_k, closed=False):
            pts = [start_k]
            cur_k = start_k
            while True:
                nxt = None
                for s_idx, other_pt, other_k in adj.get(cur_k, ()):
                    if not used[s_idx]:
                        nxt = (s_idx, other_pt, other_k)
                        break
                if nxt is None:
                    break
                s_idx, other_pt, other_k = nxt
                used[s_idx] = True
                pts.append(other_pt)
                cur_k = other_k
                if closed and cur_k == start_k:
                    break
            return pts

        for k, links in adj.items():
            if len(links) == 1 and any(not used[s[0]] for s in links):
                ch = walk(k, closed=False)
                if len(ch) >= 4:
                    chains.append((ch, False))
        for s_idx, (p, q) in enumerate(segs):
            if not used[s_idx]:
                kp = key(p)
                ch = walk(kp, closed=True)
                if len(ch) >= 5:
                    chains.append((ch, True))

        def pt_str(x, y):
            return f'{round(x)},{round(y)}'

        parts = []
        for ch, is_closed in chains:
            if is_closed and len(ch) > 4:
                pts = ch[:-1][::2] if len(ch) > 8 else ch[:-1]
                if len(pts) < 3:
                    continue
                m0 = ((pts[-1][0] + pts[0][0]) / 2, (pts[-1][1] + pts[0][1]) / 2)
                d_cmd = [f'M{pt_str(*m0)}']
                for k in range(len(pts)):
                    p_cur = pts[k]
                    p_nxt = pts[(k + 1) % len(pts)]
                    mid = ((p_cur[0] + p_nxt[0]) / 2, (p_cur[1] + p_nxt[1]) / 2)
                    d_cmd.append(f'Q{pt_str(*p_cur)},{pt_str(*mid)}')
                d_cmd.append('Z')
                parts.append(''.join(d_cmd))
            else:
                pts = [ch[0]] + ch[1:-1:2] + [ch[-1]] if len(ch) > 8 else ch
                if len(pts) < 3:
                    continue
                m0 = ((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2)
                d_cmd = [f'M{pt_str(*pts[0])}L{pt_str(*m0)}']
                for k in range(1, len(pts) - 1):
                    mid = ((pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2)
                    d_cmd.append(f'Q{pt_str(*pts[k])},{pt_str(*mid)}')
                d_cmd.append(f'L{pt_str(*pts[-1])}')
                parts.append(''.join(d_cmd))
        return ''.join(parts)

    tiers = [
        ((-1.35, -0.55, 0.25), 'stroke="#7FA2E4" stroke-opacity="0.115" stroke-width="1"'),
        ((-0.95, 0.65), 'stroke="#9DBDF5" stroke-opacity="0.19" stroke-width="1.25"'),
        ((1.18,), 'stroke="#FFD86B" stroke-opacity="0.17" stroke-width="1.1"'),
    ]
    paths = []
    for levels, attrs in tiers:
        d_all = ''.join(isoline_d(lv) for lv in levels)
        if d_all:
            paths.append(f'<path d="{d_all}" fill="none" {attrs}/>')

    random.seed(7)
    stars = ''.join(
        f'<circle cx="{random.randint(0, 899)}" cy="{random.randint(0, 899)}" '
        f'r="{random.choice([.6, .6, .8, .8, 1, 1.3])}" '
        f'fill="{"#FFE7A0" if idx % 6 == 0 else "#fff"}" '
        f'opacity="{random.choice([.38, .52, .58, .75, .92])}"/>'
        for idx in range(70)
    )
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900">{"".join(paths)}{stars}</svg>'
    return "url('data:image/svg+xml," + urllib.parse.quote(svg, safe='=:/,;"') + "')"


STARS = _build_topo_stars_svg()
NIGHT = ('/*NIGHT-THEME*/:root[data-theme="dark"]{--bg:#070D22;--surface:#0F1A3C;--fg:#F2F5FF;--muted:#B4C1E4;--line:#27376B;--soft:#16244D;'
         '--edge:#0F1A3C;--nodata:#2A3766;--rhalo:#0F1A3C;--nav-bg:#0A1230;--nav-fg:#F2F5FF;--nav-muted:#B4C1E4;--nav-line:#1F2D5C;--nav-hover:#16244D;--nav-accent:#FFD86B;'
         '--s1:#C85A53;--s2:#D98E4F;--s3:#DFC46B;--s4:#4CA88B;--s5:#8AD9B3;color-scheme:dark}'
         'body{background:#070D22}'
         '.topbar{background:rgb(10 18 48 / 92%);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}'
         '.topbar .tabs a[aria-current="page"]{background:#FFD86B;color:#0B1330}@media (min-width:1000px){.topbar .in{max-width:1240px}}'
         '::selection{background:#FFD86B;color:#0B1330}'
         'input,select,textarea{color-scheme:dark}'
         '.map .atlas-zoom{left:auto;right:12px}'   # кнопки масштаба справа: слева вверху вставка «ЗелАО» с подписью
         '.topbar .go-out{flex:none;align-self:center;display:inline-flex;align-items:center;gap:7px;margin-left:6px;padding:8px 14px;border:1.5px solid #FFD86B;border-radius:999px;color:#FFD86B;font:600 14px/1 "Golos Text",system-ui,sans-serif;text-decoration:none;white-space:nowrap;transition:background .15s ease,color .15s ease,transform .12s ease}.topbar .go-out svg{flex:none}@media (hover:hover){.topbar .go-out:hover{background:#FFD86B;color:#0B1330}}.topbar .go-out:active{transform:scale(.97)}.topbar .go-out[aria-current]{background:#FFD86B;color:#0B1330}@media (max-width:600px){.topbar .go-out{padding:7px 10px;font-size:13px;gap:5px;align-self:center;margin-left:0}}/*NIGHT-THEME-END*/')
WIDE = ('/*WIDE-LAYOUT*/.wrap>header>h1{white-space:normal;overflow-wrap:break-word;word-break:normal;hyphens:none;min-width:0}@media (min-width:1000px){'
        '.topbar .in{max-width:1240px}'
        '.wrap{max-width:1240px;display:grid;grid-template-columns:minmax(0,380px) minmax(0,1fr);grid-template-rows:repeat(11,auto) 1fr;column-gap:44px;row-gap:0;align-items:start}'
        '.wrap>*{grid-column:1/-1;order:5;margin-top:0;margin-bottom:24px}'
        '.wrap>header{display:contents}'
        '.wrap>header>*,.wrap>.L,.wrap>.filt,.wrap>.seg,.wrap>.geo-controls,.wrap>#card,.wrap>.card,.wrap>.atlas-zoom-hint{grid-column:1;order:1}'
        '.wrap>header>h1{order:0}.wrap>.walks{order:5}'
        '.wrap>header>h1{text-align:left;white-space:normal;overflow-wrap:break-word;word-break:normal;hyphens:none;min-width:0;font-size:clamp(36px,3.8vw,52px);letter-spacing:-.04em;line-height:1;margin:6px 0 18px}'
        '.wrap>header>.lede{margin:0 0 20px;font-size:17px}'
        '.wrap>.map{grid-column:2;grid-row:1/span 12;order:1;position:sticky;top:76px}'
        '.wrap>.map>svg{max-height:calc(100vh - 150px)}'
        '.wrap>.card{grid-template-columns:minmax(0,1fr)}.wrap>.card>*{min-width:0;grid-row:auto;grid-column:1/-1}.wrap>.card .score{grid-row:auto}'
        '.wrap:has(>.wrap){display:block}.wrap>.wrap{margin:0}'   # «Цены» и «Транспорт»: обёртка в обёртке
        '}/*WIDE-LAYOUT-END*/')
TABS = {'index.html', 'housing.html', 'ecology.html', 'transport.html', 'roads.html', 'social.html', 'parks.html', 'sport.html', 'climate.html', 'new-moscow.html'}
def strip(s, a, b): return re.sub(re.escape(a) + r'.*?' + re.escape(b), '', s, flags=re.S)
n = 0
pages = [p for p in glob.glob(f'{REPO}/*.html') + glob.glob(f'{REPO}/rayon/**/index.html', recursive=True) + glob.glob(f'{REPO}/reyting/**/index.html', recursive=True)
         if '<nav class="tabs"' in open(p, encoding='utf-8').read()]
for p in pages:
    s = open(p, encoding='utf-8').read(); o = s
    s = re.sub(r'<html lang="ru"[^>]*>', '<html lang="ru" data-theme="dark">', s, count=1)
    s = strip(s, '/*NIGHT-THEME*/', '/*NIGHT-THEME-END*/'); s = strip(s, '/*WIDE-LAYOUT*/', '/*WIDE-LAYOUT-END*/'); s = strip(s, '/*STARS*/', '/*STARS-END*/')
    s = re.sub(r"\n?body\{background:#070D22 url\('data:image/svg\+xml,[^']*'\) repeat\}", '', s)   # старые строки без меток
    GOOD = ['#C85A53', '#D98E4F', '#DFC46B', '#4CA88B', '#8AD9B3']   # благородная редакционная палитра: плохо → хорошо
    base = os.path.basename(p) if os.path.dirname(p) == REPO else ''
    sc = GOOD[::-1] if base == 'ecology.html' else GOOD               # в экологии 1 = чисто
    scale = ':root[data-theme="dark"]{' + ''.join(f'--c{i+1}:{c};' for i, c in enumerate(sc)) + ''.join(f'--e{i+1}:{c};' for i, c in enumerate(GOOD[::-1])) + '}'
    repo_norm = REPO.replace('\\', '/')
    p_norm = p.replace('\\', '/')
    rel = p_norm[len(repo_norm) + 1:] if p_norm.startswith(repo_norm + '/') else p_norm
    tab = (os.path.basename(p) in TABS and os.path.dirname(p) == REPO) or rel == 'reyting/index.html'
    bg_stars = f'/*STARS*/body{{background-color:#070D22;background-image:radial-gradient(circle at 68% 36%,rgba(42,74,154,.26),transparent 60%),{STARS};background-repeat:no-repeat,repeat;background-attachment:fixed,scroll}}/*STARS-END*/'
    add = NIGHT.replace('/*NIGHT-THEME-END*/', scale + '/*NIGHT-THEME-END*/') + ((WIDE + bg_stars) if tab else '')
    _cands = [x for x in (s.find('<!--ATLAS-STYLE-->'), s.find('<!-- Yandex.RTB -->'), s.find('<style>.adslot')) if x > 0]
    _a = min(_cands) if _cands else -1   # не писать внутрь блоков atlas_style и adslot: они пересобираются и стёрли бы тему
    i = s.rindex('</style>', 0, _a) if _a > 0 and '</style>' in s[:_a] else s.rindex('</style>', 0, s.index('</head>')) if '</head>' in s and '</style>' in s[:s.index('</head>')] else s.rindex('</style>')   # стили темы — в шапке, не в блоках внутри страницы
    s = s[:i] + add + '\n' + s[i:]
    h = s.find('</head>'); s = re.sub(r'\n{2,}', '\n', s[:h]) + s[h:] if h > 0 else s   # пустые строки от прошлых запусков
    if s != o: open(p, 'w', encoding='utf-8').write(s); n += 1
# парки: свой стиль guide.css
g = f'{REPO}/parks/vdnh/guide.css'; s = open(g, encoding='utf-8').read()
s = strip(s, '/*NIGHT-THEME*/', '/*NIGHT-THEME-END*/')
s += '\n' + '/*NIGHT-THEME*/:root{color-scheme:dark;--bg:#070D22;--surface:#0F1A3C;--ink:#F2F5FF;--muted:#B4C1E4;--border:#27376B;--green:#8BEAB5;--hero:#13235A;--onhero:#F2F5FF;--focus:#FFD86B}body{background:#070D22}.bar{background:#0A1230}.leaflet-tile-pane{filter:brightness(.9) saturate(.9)}.leaflet-container{background:#0A1230}::selection{{background:#FFD86B;color:#0B1330}}.leaflet-bar a,.leaflet-bar a:hover,.leaflet-touch .leaflet-bar a{background:#0F1A3C!important;color:#F2F5FF!important;border-color:#27376B!important}.leaflet-bar{border:1px solid #27376B!important}.leaflet-control-attribution,.leaflet-control-scale-line{background:rgb(10 18 48 / 85%)!important;color:#B4C1E4!important;border-color:#B4C1E4!important}.leaflet-control-attribution a{color:#8BEAB5!important}.leaflet-attribution-flag{display:none!important}/*NIGHT-THEME-END*/'   # светлая подложка (тёмная перевёрнутая владельцу не понравилась), без флажка Leaflet, ночные кнопки
open(g, 'w', encoding='utf-8').write(s)
print(n, 'страниц')
