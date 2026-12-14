"""Ночная тема и широкая раскладка «слева заголовок и управление, справа карта» (с 10.11.2026).
Запуск: python3 tools/night_theme.py — идемпотентно: блоки NIGHT-THEME и WIDE-LAYOUT заменяются целиком.
Вешает data-theme="dark" на <html> (включает тёмные шкалы страниц), поверх — ночные цвета и звёзды.
"""
import glob, os, re, random, urllib.parse
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GRID_SVG = "url('data:image/svg+xml," + urllib.parse.quote(
    '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192">'
    '<path d="M48.5 0v192M96.5 0v192M144.5 0v192M0 48.5h192M0 96.5h192M0 144.5h192" '
    'fill="none" stroke="#7FA2E4" stroke-opacity="0.075" stroke-width="1"/>'
    '<path d="M0.5 0v192M0 0.5h192" fill="none" stroke="#7FA2E4" stroke-opacity="0.155" stroke-width="1"/>'
    '<path d="M0.5 0v7M0.5 186v6M0 0.5h7M186 0.5h6" fill="none" stroke="#FFD86B" stroke-opacity="0.38" stroke-width="1"/>'
    '</svg>',
    safe='=:/,;"',
) + "')"
random.seed(7)
st = ''.join(
    f'<circle cx="{random.randint(0,899)}" cy="{random.randint(0,899)}" '
    f'r="{random.choice([.6,.6,.8,.8,1,1.3])}" '
    f'fill="{"#FFE7A0" if idx % 8 == 0 else "#fff"}" '
    f'opacity="{random.choice([.35,.5,.55,.72,.9])}"/>'
    for idx in range(70)
)
STARS_SVG = "url('data:image/svg+xml," + urllib.parse.quote(
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900">' + st + '</svg>',
    safe='=:/,;"',
) + "')"
NIGHT = ('/*NIGHT-THEME*/:root[data-theme="dark"]{--bg:#070D22;--surface:#0F1A3C;--fg:#F2F5FF;--muted:#B4C1E4;--line:#27376B;--soft:#16244D;'
         '--edge:#0F1A3C;--nodata:#2A3766;--rhalo:#0F1A3C;--nav-bg:#0A1230;--nav-fg:#F2F5FF;--nav-muted:#B4C1E4;--nav-line:#1F2D5C;--nav-hover:#16244D;--nav-accent:#FFD86B;'
         '--s1:#C85A53;--s2:#D98E4F;--s3:#DFC46B;--s4:#4CA88B;--s5:#8AD9B3;color-scheme:dark}'
         'body{background:#070D22}'
         '.topbar{background:rgb(10 18 48 / 92%);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}'
         '.topbar .tabs a[aria-current="page"]{background:#FFD86B;color:#0B1330}@media (min-width:1000px){.topbar .in{max-width:none;width:100%;box-sizing:border-box;padding-left:clamp(16px,2.2vw,36px);padding-right:clamp(16px,2.2vw,36px)}}'
         '::selection{background:#FFD86B;color:#0B1330}'
         'input,select,textarea{color-scheme:dark}'
         '.map .atlas-zoom{left:auto;right:12px}'   # кнопки масштаба справа: слева вверху вставка «ЗелАО» с подписью
         '.topbar .go-out{flex:none;align-self:center;display:inline-flex;align-items:center;gap:7px;margin-left:6px;padding:8px 14px;border:1.5px solid #FFD86B;border-radius:999px;color:#FFD86B;font:600 14px/1 "Golos Text",system-ui,sans-serif;text-decoration:none;white-space:nowrap;transition:background .15s ease,color .15s ease,transform .12s ease}.topbar .go-out svg{flex:none}@media (hover:hover){.topbar .go-out:hover{background:#FFD86B;color:#0B1330}}.topbar .go-out:active{transform:scale(.97)}.topbar .go-out[aria-current]{background:#FFD86B;color:#0B1330}@media (max-width:600px){.topbar .go-out{padding:7px 10px;font-size:13px;gap:5px;align-self:center;margin-left:0}}/*NIGHT-THEME-END*/')
WIDE = ('/*WIDE-LAYOUT*/.wrap>header>h1{white-space:normal;overflow-wrap:break-word;word-break:normal;hyphens:none;min-width:0}@media (min-width:1000px){'
        '.topbar .in{max-width:none;width:100%;box-sizing:border-box;padding-left:clamp(16px,2.2vw,36px);padding-right:clamp(16px,2.2vw,36px)}'
        '.wrap{max-width:none;width:100%;box-sizing:border-box;padding-left:clamp(16px,2.2vw,36px);padding-right:clamp(16px,2.2vw,36px);display:grid;grid-template-columns:minmax(340px,410px) minmax(0,1fr);grid-template-rows:repeat(11,auto) 1fr;column-gap:clamp(24px,2.4vw,44px);row-gap:0;align-items:start}'
        '.wrap>*{grid-column:1/-1;order:5;margin-top:0;margin-bottom:24px}'
        '.wrap>header{display:contents}'
        '.wrap>header>*,.wrap>.L,.wrap>.filt,.wrap>.seg,.wrap>.geo-controls,.wrap>#card,.wrap>.card,.wrap>.atlas-zoom-hint{grid-column:1;order:1}'
        '.wrap>header>h1{order:0}.wrap>.walks{order:5}'
        '.wrap>header>h1{text-align:left;white-space:normal;overflow-wrap:break-word;word-break:normal;hyphens:none;min-width:0;font-size:clamp(36px,3.8vw,52px);letter-spacing:-.04em;line-height:1;margin:6px 0 18px}'
        '.wrap>header>.lede{margin:0 0 20px;font-size:17px}'
        '.wrap>.map{grid-column:2;grid-row:1/span 12;order:1;position:sticky;top:76px}'
        '.wrap>.map>svg{max-height:calc(100vh - 115px);width:100%;display:block;margin:0 auto}'
        '.wrap>.card{grid-template-columns:minmax(0,1fr)}.wrap>.card>*{min-width:0;grid-row:auto;grid-column:1/-1}.wrap>.card .score{grid-row:auto}'
        '.wrap:has(>.wrap){display:block}.wrap>.wrap{margin:0;padding-left:0;padding-right:0;max-width:none}'   # «Цены» и «Транспорт»: обёртка в обёртке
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
    bg_tab = (
        f'/*STARS*/body{{background-color:#070D22;'
        f'background-image:radial-gradient(circle at 68% 36%,rgba(42,74,154,.28),transparent 58%),{STARS_SVG},{GRID_SVG};'
        f'background-repeat:no-repeat,repeat,repeat;background-attachment:fixed,scroll,scroll}}/*STARS-END*/'
    )
    bg_plain = (
        f'/*STARS*/body{{background-color:#070D22;'
        f'background-image:radial-gradient(circle at 68% 36%,rgba(42,74,154,.22),transparent 58%),{GRID_SVG};'
        f'background-repeat:no-repeat,repeat;background-attachment:fixed,scroll}}/*STARS-END*/'
    )
    add = NIGHT.replace('/*NIGHT-THEME-END*/', scale + '/*NIGHT-THEME-END*/') + ((WIDE + bg_tab) if tab else bg_plain)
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
