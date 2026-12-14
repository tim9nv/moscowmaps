#!/usr/bin/env python3
"""Вид «атлас, а не дашборд» (идемпотентно). Запускать после night_theme.py, перед seo_fix.py.

Блок <!--ATLAS-STYLE-->…<!--ATLAS-STYLE-END--> в конце <head> всех страниц:
- шрифты (свои файлы в assets/fonts, кириллица + латиница): Literata — заголовки, IBM Plex Sans — текст,
  Fira Sans Extra Condensed — подписи, ярлыки, меню; цифры табличные;
- без «таблеток» и прыгающих карточек: скругления 0–4 px, ховер — жёлтое подчёркивание;
- списки-указатели вместо плашек; карта в рамке листа с колофоном, инфо-карточкой наведения и врезкой ЗелАО;
- сетка картографических инструментов по адресу, сортировка районов и панель сравнения районов.
Плюс переключатель «В Москве / За городом» на главной и в хабе «За город» (блок <!--WHERE-->).
Цвета «ночного неба» не меняются.
"""
import glob, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

FONTS = [('Literata', 'literata', ((300, 'normal'), (400, 'normal'), (400, 'italic'))),
         ('IBM Plex Sans', 'ibm-plex-sans', ((400, 'normal'), (500, 'normal'), (600, 'normal'))),
         ('Fira Sans Extra Condensed', 'fira-sans-extra-condensed', ((500, 'normal'), (600, 'normal')))]
LAT = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
CYR = 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'


def face(pre):
    out = []
    for fam, f, vs in FONTS:
        for w, st in vs:
            for sub, rng in (('cyrillic', CYR), ('latin', LAT)):
                out.append(f'@font-face{{font-family:"{fam}";font-style:{st};font-weight:{w};font-display:swap;'
                           f'src:url({pre}assets/fonts/{f}-{sub}-{w}-{st}.woff2) format("woff2");unicode-range:{rng}}}')
    return ''.join(out)


CSS = r'''
:root{--display:"Literata",Georgia,"Times New Roman",serif;--body:"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif;--label:"Fira Sans Extra Condensed","Arial Narrow",sans-serif;--gold:#FFD86B}
html{scroll-behavior:smooth}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
html body{font-family:var(--body)!important;font-feature-settings:"kern"}
body h1,body h2,body h3,.hero h1,.wrap>header>h1{font-family:var(--display)!important;font-weight:400!important;letter-spacing:-.015em!important}
body h1{line-height:1!important}
body h2{font-size:clamp(22px,2.4vw,28px)!important;line-height:1.15}
body h3{font-size:19px!important;line-height:1.2}
.lede,.hero p:not(.eyebrow){font-family:var(--display);font-weight:300;line-height:1.5}
table,td,th,.v,.top6 b,.zg-facts,.meta,.stat .v{font-variant-numeric:tabular-nums lining-nums}
/* меню: подписи как на карте, активная вкладка — жёлтое подчёркивание */
.topbar .brand{font-family:var(--display)!important;font-weight:400!important;letter-spacing:-.01em}
.topbar .tabs a{font:500 13.5px/1 var(--label)!important;text-transform:uppercase;letter-spacing:.035em;border-radius:0!important;padding:9px 5px 7px!important;border-bottom:2px solid transparent}
.topbar .tabs a:hover{background:transparent!important;color:var(--gold)!important}
.topbar .tabs a[aria-current="page"]{background:transparent!important;color:var(--gold)!important;border-bottom-color:var(--gold)}.topbar .tabs a.nav-tm .tm-ico,.topbar .tabs a.nav-sun .sun-ico{color:var(--gold);font-size:10px;margin-right:3px;vertical-align:1px}
.topbar .tg{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;flex:none;margin-left:8px;border:1px solid rgba(255,216,107,.5);border-radius:3px;color:#FFD86B}.topbar .tg:hover{background:rgba(255,216,107,.12)}.topbar .go-out{border-radius:3px!important;font:600 14.5px/1 var(--label)!important;text-transform:uppercase;letter-spacing:.07em}
@media (max-width:600px){.topbar .tg{width:34px;height:34px;margin-left:4px}.topbar .in,.topbar .tabs{min-width:0}.topbar .tabs{overflow-x:auto;flex:1 1 auto}.topbar .go-out{letter-spacing:.03em!important;padding:7px 9px!important;align-self:center!important}}
/* ярлыки над заголовками и подписи к цифрам */
.eyebrow,.stat .l,.tile .l,.hsearch label,.legend b,.zg-note b{font-family:var(--label)!important;font-weight:500!important;text-transform:uppercase;letter-spacing:.12em;font-size:13px!important}
/* без таблеток и прыгающих карточек */
.allr,.top6 .allr,.chips a,.chip,.chips button,.filters button,.park-links a,.zg-facts li,.hsearch .search,.search,input[type=search]{border-radius:3px!important}
.top6 b{border-radius:2px!important}
.hero,.card,.zg-card,.zg-promo,.top6 a,#park-list a,.stat,.tile,.nb,.scores>*,section.map,.leaflet-container,#zgmap,.pc>div,.faq details,.filt,.geo-controls,.L,.eco-object,.eco-object-tools{border-radius:2px!important}
.filt,.geo-controls,.eco-object{border-color:#27376B!important}
/* единые переключатели режимов, кнопки и фильтры на всех вкладках */
.seg{display:flex!important;flex-wrap:wrap;gap:6px!important;border:0!important;padding:0!important;background:transparent!important;border-radius:0!important;overflow:visible!important}
.seg[hidden],.geo-scenario[hidden]{display:none!important}
.seg button,.geo-areas button,.togg{font:500 13px/1 var(--label)!important;letter-spacing:.05em!important;text-transform:uppercase!important;padding:8px 11px!important;min-height:36px;border:1px solid var(--line,#27376B)!important;border-radius:3px!important;background:var(--surface,#0F1A3C)!important;color:var(--fg,#F2F5FF)!important;cursor:pointer;transition:border-color .15s,background .15s,color .15s}
.seg button:hover,.geo-areas button:hover,.togg:hover{border-color:var(--gold)!important;color:var(--gold)!important}
.seg button[aria-pressed="true"],.geo-areas button[aria-pressed="true"],.togg[aria-pressed="true"]{background:var(--gold)!important;border-color:var(--gold)!important;color:#0B1330!important;font-weight:600!important}
.geo-modes{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:6px!important;padding:0!important}
.chip:hover{border-color:var(--gold)!important}
.chip[aria-pressed="true"]{background:var(--gold)!important;border-color:var(--gold)!important;color:#0B1330!important;font-weight:600!important}
.golink{border-radius:3px!important;background:var(--gold)!important;color:#0B1330!important;font:600 13.5px/1.2 var(--label)!important;letter-spacing:.06em;text-transform:uppercase}
.wrap select{border:1px solid #3a4a80!important;border-radius:3px!important;background:#070D22!important;color:var(--fg,#F2F5FF)!important}
.wtr{opacity:.72}
.ovl .ov-okr{stroke:#070D22;stroke-width:1.25;stroke-opacity:.62}
body:not(.tab-auto) .ovl .ov-r1{stroke:#DCE6FF;stroke-opacity:.36;vector-effect:non-scaling-stroke}
body:not(.tab-auto) .ovl .ov-r2{stroke:#DCE6FF;stroke-opacity:.16;vector-effect:non-scaling-stroke}
.zg-card:hover,.top6 a:hover,.nb:hover,#park-list a:hover{transform:none!important}
@media (hover:hover){.zg-card:hover h3,.nb:hover b,.top6 a:hover .nm,.top6 a:hover .tnm{text-decoration:underline;text-decoration-color:var(--gold);text-underline-offset:4px;text-decoration-thickness:2px}}
/* сетка картографических инструментов под поиском на главной */
.home-tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:10px}
.home-tools .home-house-map{display:flex;flex-direction:column;gap:2px;margin:0;padding:8px 10px;border:1px solid #2b3c70;border-radius:3px;background:rgba(15,26,60,.65);color:var(--fg,#F2F5FF);text-decoration:none;transition:border-color .15s ease,background .15s ease}
.home-tools .home-house-map b{font:500 14px/1.15 var(--label);letter-spacing:.05em;text-transform:uppercase;color:var(--gold)}
.home-tools .home-house-map span{font-size:12px;line-height:1.25;color:var(--muted)}
.home-tools .home-house-map:hover{border-color:var(--gold);background:rgba(255,216,107,.08)}
@media (max-width:340px){.home-tools{grid-template-columns:minmax(0,1fr)}}
/* «Лучшие для жизни» — указатель с ценой и метро */
.top6 ol{gap:0!important}
.top6 a{background:transparent!important;border:0!important;border-bottom:1px dotted var(--line,#27376B)!important;min-height:56px!important;padding:6px 2px!important}
.top6 a .tnm{font-family:var(--display);font-weight:400;font-size:18.5px;display:flex;flex-direction:column;gap:1px;line-height:1.15}
.top6 a .tsub{font:400 12px/1.25 var(--body);color:var(--muted);text-decoration:none!important}
.top6 a>*:first-child{font-family:var(--label);font-weight:500;color:var(--muted);font-variant-numeric:tabular-nums}
.top6 h2{font-size:22px!important}
.allr,.top6 .allr{background:transparent!important;color:var(--gold)!important;border:1px solid var(--gold)!important;font:600 14.5px/1 var(--label)!important;text-transform:uppercase;letter-spacing:.08em}
.zg-promo{background:transparent!important;border:1px solid var(--gold)!important}
/* карта — лист атласа: двойная рамка, читаемый колофон, врезка ЗелАО и живой паспорт района */
section.map{border:1px solid #3a4a80!important;outline:1px solid #27376B;outline-offset:5px;position:relative;overflow:hidden}
.atlas-home section.map::after{content:"Данные: OpenStreetMap, Росстат, Циан · ноябрь 2026";position:absolute;right:10px;top:10px;padding:4px 8px;background:rgba(7,13,34,.86);border:1px solid #27376B;border-radius:2px;font:500 11.5px/1 var(--label);letter-spacing:.07em;text-transform:uppercase;color:#9eb0de;pointer-events:none;z-index:2}
.zel-inset{position:absolute;left:10px;top:10px;z-index:2;display:inline-flex;flex-direction:column;gap:2px;padding:5px 9px;background:rgba(10,18,48,.88);border:1px solid #3a4a80;border-radius:2px;color:var(--fg,#F2F5FF);text-decoration:none}
.zel-inset b{font:600 13px/1 var(--label);letter-spacing:.07em;text-transform:uppercase;color:var(--gold)}
.zel-inset span{font-size:11.5px;line-height:1.15;color:var(--muted)}
.zel-inset:hover{border-color:var(--gold)}
.hm-zoom{position:absolute;right:10px;top:40px;z-index:3;display:flex;flex-direction:column;gap:5px}
.hm-zoom button,.atlas-zoom button{width:36px;height:36px;padding:0;border:1px solid #3a4a80;border-radius:3px;background:rgba(11,20,48,.92);color:#F2F5FF;font:500 19px/1 var(--label);cursor:pointer;display:grid;place-items:center}
.hm-zoom button:hover,.atlas-zoom button:hover{border-color:var(--gold);color:var(--gold)}
#hm .hm-world path{vector-effect:non-scaling-stroke}
svg .lbl.hm-dlbl{font:500 11px/1 var(--label)!important;fill:#F2F5FF;paint-order:stroke;stroke:#070D22;stroke-width:3px;letter-spacing:.02em}
@media (max-width:560px){.atlas-home section.map::after{font-size:10px;right:6px;top:6px;padding:3px 6px}.zel-inset{left:6px;top:6px;padding:4px 7px}.zel-inset span{display:none}.hm-zoom{right:6px;top:34px}.hm-zoom button{width:32px;height:32px}}
.hm-hover{padding:9px 14px;border-top:1px solid #223160;background:rgba(10,18,48,.75);min-height:52px;display:flex;flex-direction:column;justify-content:center;gap:3px}
.hm-hint{font-size:13px;color:var(--muted);line-height:1.35}
.hm-hv-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 9px}
.hm-hv-sc{padding:2px 7px;border-radius:2px;color:#0B1330;font:700 13.5px/1.15 var(--body);font-variant-numeric:tabular-nums}
.hm-hv-row strong{font:400 17.5px/1.15 var(--display);color:#F2F5FF}
.hm-hv-okr{font:500 12.5px/1 var(--label);letter-spacing:.07em;text-transform:uppercase;color:var(--gold)}
.hm-hv-facts{font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}
svg .lbl{font-family:var(--label)!important}
svg .lbl.okr{font-weight:600!important;font-size:13px!important;text-transform:uppercase}
section.map svg{overflow:hidden}
.leaflet-attribution-flag{display:none!important}
/* указатель всех 125 районов с сортировкой и метаданными */
.dl-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;margin-bottom:10px}
.dl-head h2{margin:0!important}
.dl-sort{display:flex;flex-wrap:wrap;gap:6px}
.dl-sort button{min-height:34px;padding:0 11px;border:1px solid #3a4a80;border-radius:3px;background:#0b1430;color:var(--fg,#F2F5FF);font:500 13.5px/1 var(--label);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.dl-sort button:hover{border-color:var(--gold);color:var(--gold)}
.dl-sort button[aria-pressed="true"]{background:var(--gold);border-color:var(--gold);color:#0B1330;font-weight:600}
.hl{grid-template-columns:repeat(auto-fill,minmax(min(100%,255px),1fr))!important;gap:8px!important}
.dcard{display:flex;align-items:stretch;border:1px solid #27376B;border-radius:3px;background:var(--surface,#0F1A3C);overflow:hidden;transition:border-color .15s ease}
.dcard:hover{border-color:#4b61a3}
.dcard-main{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:3px;padding:9px 11px!important;border:0!important;background:transparent!important;color:var(--fg,#F2F5FF)!important;text-decoration:none}
.dcard-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.dcard-nm{font:400 16px/1.2 var(--display);overflow:hidden;text-overflow:ellipsis}
.dcard-main:hover .dcard-nm{text-decoration:underline;text-decoration-color:var(--gold);text-underline-offset:4px}
.dcard-top b{flex:none;font:700 12.5px/1.2 var(--body);padding:2px 7px;border-radius:2px!important;color:#0B1330;font-variant-numeric:tabular-nums}
.dcard-meta{font-size:12px;color:var(--muted);line-height:1.25;font-variant-numeric:tabular-nums}
.dcard .cmp-toggle{border:0;border-left:1px solid #223160;border-radius:0;background:rgba(7,13,34,.45);min-width:36px;min-height:auto;padding:0}
.dcard .cmp-toggle[aria-pressed="true"]{background:var(--gold);color:#0B1330}
/* штамп балла жизни и быстрые переходы в шапке района */
.life-stamp{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin:14px 0 4px;padding:11px 14px;border:1px solid #3a4a80;border-radius:3px;background:rgba(15,26,60,.72)}
.ls-score{display:inline-flex;align-items:center;gap:10px;text-decoration:none;color:var(--fg,#F2F5FF);margin-right:auto}
.ls-score>b{display:inline-flex;align-items:center;justify-content:center;min-width:48px;height:40px;padding:0 8px;border-radius:2px;color:#0B1330;font:600 21px/1 var(--display);font-variant-numeric:tabular-nums}
.ls-score span{display:flex;flex-direction:column;gap:2px}
.ls-score span b{font:600 13.5px/1 var(--label);letter-spacing:.08em;text-transform:uppercase;color:var(--gold)}
.ls-score span small{font-size:12.5px;color:var(--muted)}
.ls-jumps{flex-basis:100%;display:flex;flex-wrap:wrap;gap:6px 14px;padding-top:8px;border-top:1px dotted #27376B}
.ls-jumps a{font:500 13.5px/1.2 var(--label);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);text-decoration:none;padding:3px 0}
.ls-jumps a:hover{color:var(--gold);text-decoration:underline;text-underline-offset:4px}
/* мобильная и десктопная раскладка главной */
.atlas-home .wrap>header>.where,.atlas-home .wrap>.where{grid-column:1}
@media (max-width:999px){
.atlas-home .wrap>header>h1{text-align:left!important;white-space:normal!important;font-size:clamp(34px,9vw,48px)!important;order:-5}
.atlas-home .wrap>header>.lede{order:-4;margin:4px 0 2px!important;font-size:15.5px}
.atlas-home .wrap>.hsearch{order:-3;margin-bottom:2px}
.atlas-home .wrap>.map{order:-2}
}
@media (min-width:1000px){
.topbar .in{max-width:none!important;width:100%;box-sizing:border-box;padding-left:clamp(16px,2.2vw,36px)!important;padding-right:clamp(16px,2.2vw,36px)!important}
.wrap{max-width:none;width:100%;box-sizing:border-box;padding-left:clamp(16px,2.2vw,36px);padding-right:clamp(16px,2.2vw,36px)}
.wrap>.wrap{padding-left:0;padding-right:0}
.atlas-feedback-footer{width:auto!important;max-width:none!important;margin-inline:clamp(16px,2.2vw,36px)!important}
.dhead p,.faq details p,.method p,.hist,.lede{max-width:74ch}
.dv-frame{height:clamp(540px,74svh,800px)}
.wrap>.map{position:relative!important;top:auto!important}
.wrap.home-v2{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:28px!important;max-width:none!important;width:100%!important;box-sizing:border-box;padding-left:clamp(16px,2.2vw,36px)!important;padding-right:clamp(16px,2.2vw,36px)!important}
}
@media (min-width:1100px){.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:44px}}
.zg-hub .where{max-width:none!important}
/* «Где остаёмся?» */
.where{margin:6px 0 22px}
.where .q{font:italic 300 17px/1.3 var(--display);color:var(--muted);margin:0 0 10px}
.where .wsg{display:grid;grid-template-columns:1fr 1fr;border:1px solid #3a4a80;border-radius:2px;overflow:hidden}
.where .wsg a{display:block;padding:18px 20px 16px;color:var(--fg,#F2F5FF);text-decoration:none;min-height:44px}
.where .wsg a+a{border-left:1px solid #3a4a80}
.where .wsg b{display:block;font:400 clamp(24px,3vw,38px)/1.05 var(--display);letter-spacing:-.015em}
.where .wsg span{display:block;margin-top:8px;font:500 12.5px/1 var(--label);text-transform:uppercase;letter-spacing:.12em;color:var(--muted)}
.where .wsg a[aria-current]{background:var(--gold);color:#0B1330}
.where .wsg a[aria-current] span{color:#3d3a26}
@media (max-width:560px){.where .wsg a{padding:13px 12px 12px}.where .wsg b{font-size:clamp(19px,5.2vw,25px);white-space:nowrap}.where .wsg span{font-size:11.5px;letter-spacing:.08em}}
@media (hover:hover){.where .wsg a:not([aria-current]):hover b{text-decoration:underline;text-decoration-color:var(--gold);text-underline-offset:5px;text-decoration-thickness:2px}}
.zg-hub .hero .eyebrow{display:none}
.zg-hub .where{max-width:480px;margin-top:22px}
/* поиск района и панель действий в карточках всех карт */
.atlas-tab-search{position:relative;margin-bottom:2px}
.atlas-tab-search input{width:100%;min-height:36px;padding:6px 10px;border:1px solid #3a4a80;border-radius:3px;background:#070D22;color:#F2F5FF;font:inherit;font-size:14px;box-sizing:border-box}
.atlas-tab-search input::placeholder{color:#B4C1E4;opacity:.78}
.atlas-tab-drop{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:30;background:#091230;border:1px solid var(--gold);border-radius:3px;box-shadow:0 10px 26px rgba(2,6,20,.88);overflow:hidden}
.atlas-tab-item{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:0;border-bottom:1px solid #1e2d59;background:transparent;color:#F2F5FF;font:inherit;font-size:13.5px;text-align:left;cursor:pointer}
.atlas-tab-item:last-child{border-bottom:0}
.atlas-tab-item:hover{background:rgba(255,216,107,.14);color:var(--gold)}
.atlas-tab-item small{color:#B4C1E4;font-size:12px}
.atlas-tab-empty{padding:9px 10px;color:#B4C1E4;font-size:13px}
.atlas-card-actions{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.atlas-share-btn{min-height:34px;padding:0 12px;border:1px solid #3a4a80;border-radius:3px;background:#0b1430;color:var(--gold);font:600 13px/1 var(--label);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.atlas-share-btn:hover{border-color:var(--gold);background:rgba(255,216,107,.12)}
/* Цены: калькулятор «За бюджет» */
.hs-bud-hd{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.hs-bud-hd label{font:500 13px/1.2 var(--label);letter-spacing:.08em;text-transform:uppercase;color:#B4C1E4}
.hs-bud-hd b{font:600 19px/1 var(--display);color:var(--gold);font-variant-numeric:tabular-nums}
#hs-budget-box input[type=range]{width:100%;height:20px;accent-color:var(--gold);cursor:pointer;margin:2px 0}
.hs-rooms{display:flex;flex-wrap:wrap;gap:6px}
.hs-bud-cnt{font-size:13px;color:#B4C1E4;font-variant-numeric:tabular-nums}
.hs-top5-box{border-top:1px solid #223160;padding-top:9px}
.hs-top5-lbl{font:500 12.5px/1 var(--label);letter-spacing:.09em;text-transform:uppercase;color:var(--gold);margin-bottom:6px}
.hs-top5{list-style:none!important;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.hs-top5 li{display:flex!important;align-items:center;justify-content:space-between;gap:8px;padding:6px 4px!important;border-bottom:1px dotted #223160!important;font-size:13.5px!important;cursor:pointer}
.hs-top5 li:last-child{border-bottom:0!important}
.hs-top5 li:hover span{color:var(--gold)}
.hs-top5 li b{font-size:13px;color:#8BEAB5;white-space:nowrap}
/* Парки: поиск и фильтр больших зелёных зон */
.pl-controls{display:flex;flex-wrap:wrap;align-items:center;gap:10px 12px;margin:0 0 14px}
.pl-controls input[type=search]{flex:1 1 240px;min-height:38px;padding:6px 11px;border:1px solid #3a4a80;background:#0b1430;color:#F2F5FF;font:inherit;font-size:14px}
.pl-kinds{display:flex;flex-wrap:wrap;gap:6px}
.pl-kinds button{font:500 13px/1 var(--label);letter-spacing:.05em;text-transform:uppercase;padding:8px 11px;min-height:36px;border:1px solid #27376B;border-radius:3px;background:#0F1A3C;color:#F2F5FF;cursor:pointer}
.pl-kinds button:hover{border-color:var(--gold);color:var(--gold)}
.pl-kinds button[aria-pressed="true"]{background:var(--gold);border-color:var(--gold);color:#0B1330;font-weight:600}
.pl-d{color:#B4C1E4;font-size:12.5px;font-weight:400}
/* Страницы районов: гистограмма возраста домов и похожие дешевле */
.dist-age,.dist-alt{margin-top:26px}
.age-bars{display:flex;flex-direction:column;gap:7px;margin:12px 0 10px;padding:12px 14px;border:1px solid #27376B;border-radius:2px;background:rgba(15,26,60,.55)}
.age-row{display:grid;grid-template-columns:minmax(84px,112px) minmax(0,1fr) minmax(72px,auto);align-items:center;gap:10px;font-size:13.5px}
.age-lbl{color:#B4C1E4;font-variant-numeric:tabular-nums}
.age-row.is-top .age-lbl,.age-row.is-top .age-val{color:var(--gold);font-weight:600}
.age-track{height:10px;background:#070D22;border:1px solid #223160;border-radius:2px;overflow:hidden}
.age-fill{display:block;height:100%;background:#3DB88F}
.age-row.is-top .age-fill{background:var(--gold)}
.age-val{text-align:right;font-variant-numeric:tabular-nums;color:#F2F5FF;white-space:nowrap}
.age-val em{font-style:normal;color:#B4C1E4;font-size:12px}
.age-actions{margin:10px 0 0}
.alt-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:10px}
@media (max-width:700px){.alt-grid{grid-template-columns:minmax(0,1fr)}}
.alt-card{display:flex;flex-direction:column;gap:5px;padding:12px 13px;border:1px solid #27376B;border-radius:2px;background:#0F1A3C}
.alt-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.alt-top a{font:400 18px/1.2 var(--display);color:#F2F5FF;text-decoration:underline;text-decoration-color:var(--gold);text-underline-offset:4px}
.alt-meta{font-size:12.5px;color:#B4C1E4;font-variant-numeric:tabular-nums}
.alt-nums{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px;margin-top:auto;padding-top:4px;font-variant-numeric:tabular-nums}
.alt-nums b{font-size:15px;color:#F2F5FF}
.alt-nums span{padding:2px 6px;border-radius:2px;background:rgba(139,234,181,.15);color:#8BEAB5;font:600 12.5px/1.1 var(--label)}
.alt-nums em{font-style:normal;color:var(--gold);font-size:13px;margin-left:auto}
/* парящий курсорный тултип на картах */
.atlas-float-tip{position:fixed;z-index:60;pointer-events:none;width:236px;padding:9px 11px;background:rgba(8,14,36,.95);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);border:1px solid #3a4a80;border-top:2px solid var(--gold);border-radius:3px;box-shadow:0 10px 26px rgba(2,6,20,.82);color:#F2F5FF;font-size:12.5px;line-height:1.3}
.atlas-float-tip[hidden]{display:none!important}
.aft-hd{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:2px}
.aft-hd strong{font:400 16px/1.15 var(--display);color:#F2F5FF}
.aft-hd span{font:600 12.5px/1 var(--label);color:#B4C1E4;white-space:nowrap}
.aft-hd span b{color:var(--gold);font-size:13.5px}
.aft-val{color:var(--gold);font-weight:600;font-size:13px;margin-bottom:2px}
.aft-sub{color:#B4C1E4;font-size:11.5px;margin-bottom:6px;font-variant-numeric:tabular-nums}
.aft-bars{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px}
.aft-b{display:grid;grid-template-columns:54px minmax(0,1fr) 22px;align-items:center;gap:4px;font-size:11px;color:#B4C1E4}
.aft-b i{height:4px;background:#16244D;border-radius:2px;overflow:hidden;display:block}
.aft-b i b{display:block;height:100%;background:#4CA88B}
.aft-b em{font-style:normal;text-align:right;color:#F2F5FF;font-variant-numeric:tabular-nums}
/* разгрузка иконок на экокарте */
#main:not(.eco-all) .eco-minor{display:none}
.eco-all-lbl{display:inline-flex;align-items:center;gap:6px;color:#F2F5FF;font-size:13px;cursor:pointer;margin-left:auto}
.eco-all-lbl input{accent-color:var(--gold);cursor:pointer}
/* транспорт: расчёт до моей станции */
#tr-dest-box[hidden]{display:none!important}
.tr-dest-hd{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:13.5px}
.tr-dest-hd b{font:500 13px/1.2 var(--label);letter-spacing:.08em;text-transform:uppercase;color:#B4C1E4}
.tr-dest-hd span{color:var(--gold);font-size:12.5px;text-align:right}
.tr-dest-inp-wrap{position:relative}
.tr-dest-inp-wrap input{width:100%;min-height:36px;padding:6px 10px;border:1px solid #3a4a80;background:#070D22;color:#F2F5FF;font:inherit;font-size:14px;box-sizing:border-box}
.tr-dest-drop{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:32;background:#091230;border:1px solid var(--gold);border-radius:3px;box-shadow:0 10px 26px rgba(2,6,20,.88);overflow:hidden}
.tr-dest-presets{display:flex;flex-wrap:wrap;gap:5px}
.tr-dest-presets button{padding:6px 9px!important;min-height:30px!important;font-size:12px!important}
.tr-dest-chk{display:flex;align-items:center;gap:7px;font-size:13px;color:#F2F5FF;cursor:pointer}
.tr-dest-chk input{accent-color:var(--gold);cursor:pointer}
.tr-dest-cnt{font-size:13px;color:#B4C1E4}
.tr-dest-top5-box{border-top:1px solid #223160;padding-top:8px}
.tr-dest-beacon .tr-dest-pulse{fill:rgba(255,216,107,.24);stroke:var(--gold);stroke-width:2}
.tr-dest-beacon .tr-dest-core{fill:#fff;stroke:#070D22;stroke-width:2}
/* главная: шторка 2 слоёв */
.home-swipe-stage{position:absolute;inset:4px;z-index:600;background:#070D22;display:flex;flex-direction:column;border-radius:2px;overflow:hidden}
.home-swipe-stage[hidden]{display:none!important}
.sw-bar{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:space-between;padding:8px 12px;background:#0B1430;border-bottom:1px solid #27376B}
.sw-bar label{display:flex;align-items:center;gap:7px;font:500 12.5px/1 var(--label);letter-spacing:.07em;text-transform:uppercase;color:#B4C1E4}
.sw-bar select{min-height:32px;padding:4px 8px;border:1px solid #3a4a80;border-radius:3px;background:#070D22;color:#F2F5FF;font:500 13px/1.2 var(--body)}
.sw-viewport{position:relative;flex:1;min-height:0;overflow:hidden;touch-action:pan-y;user-select:none}
.sw-svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.sw-layer-r{position:absolute;inset:0;pointer-events:none}
.sw-layer-r svg{pointer-events:auto}
.sw-d{cursor:pointer;vector-effect:non-scaling-stroke}
.sw-d:hover{stroke:#FFD86B!important;stroke-width:1.6!important}
.sw-divider{position:absolute;top:0;bottom:0;left:50%;width:2px;margin-left:-1px;background:#FFD86B;box-shadow:0 0 0 1px rgba(7,13,34,.85);z-index:5;pointer-events:none}
.sw-handle{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:42px;height:42px;border:2px solid #FFD86B;border-radius:50%;background:#0B1430;color:#FFD86B;font:700 18px/1 var(--body);cursor:ew-resize;pointer-events:auto;box-shadow:0 4px 16px rgba(0,0,0,.6)}
.sw-handle:focus-visible{outline:2px solid #fff;outline-offset:2px}
.sw-tip{position:absolute;z-index:8;pointer-events:none;max-width:240px;padding:8px 10px;background:rgba(7,13,34,.94);border:1px solid #FFD86B;border-radius:3px;font-size:12.5px;color:#F2F5FF}
.sw-tip-nm{display:flex;justify-content:space-between;gap:8px;margin-bottom:4px}
.sw-tip-nm b{font:400 16px/1.15 var(--display)}
.sw-tip-nm span{font:600 12px/1 var(--label);color:#FFD86B}
.sw-tip-vals{display:flex;flex-direction:column;gap:2px;color:#B4C1E4}
.sw-tip-vals b{color:#F2F5FF}
.sw-legends{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 14px;padding:7px 12px;background:#0B1430;border-top:1px solid #27376B;font-size:12px;color:#B4C1E4}
.sw-leg{display:flex;align-items:center;gap:7px}
.sw-leg b{font-weight:500;color:#F2F5FF}
.sw-leg span{display:inline-flex;gap:3px}
.sw-leg i{width:13px;height:10px;border-radius:2px;display:inline-block}
/* страницы районов: роза района и открытка PNG */
.dist-radar{margin:16px 0;padding:14px 16px;border:1px solid #27376B;border-radius:2px;background:rgba(15,26,60,.6)}
.radar-grid{display:grid;grid-template-columns:280px minmax(0,1fr);gap:14px 22px;align-items:center}
@media (max-width:680px){.radar-grid{grid-template-columns:minmax(0,1fr)}}
.radar-svg{display:block;width:100%;max-width:290px;margin:0 auto}
.rd-ring{fill:none;stroke:#27376B;stroke-width:.9}
.rd-spoke{stroke:#27376B;stroke-width:.8}
.rd-med{fill:rgba(180,193,228,.08);stroke:#9EB0DE;stroke-width:1.4;stroke-dasharray:4 3}
.rd-poly{fill:rgba(255,216,107,.24);stroke:#FFD86B;stroke-width:2}
.rd-lbl{font:500 11px/1 var(--label);fill:#F2F5FF}
.radar-info h2{margin:0 0 6px!important}
.radar-prof{margin:0 0 8px;font-size:15px;color:#F2F5FF;line-height:1.45}
.radar-leg{display:flex;align-items:center;gap:7px;margin:0 0 12px}
.rd-sw-d{width:14px;height:8px;background:rgba(255,216,107,.45);border:1px solid #FFD86B;display:inline-block}
.rd-sw-m{width:14px;height:0;border-top:2px dashed #9EB0DE;display:inline-block}
.postcard-btn{min-height:38px;padding:0 14px;border:1px solid var(--gold);border-radius:3px;background:var(--gold);color:#0B1330;font:600 13.5px/1 var(--label);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.postcard-btn:hover{filter:brightness(1.06)}
.postcard-btn:disabled{opacity:.7;cursor:wait}
/* страницы районов: метаданные, встроенный 3D-блок и отложенный рендер нижних секций */
.dhead .eyebrow{font-family:var(--body)!important;text-transform:none!important;letter-spacing:.01em!important;font-size:13.5px!important;color:var(--muted)}
.dv-box{margin:18px 0 22px;border:1px solid #3a4a80;border-radius:3px;background:rgba(11,20,48,.85);overflow:hidden}
.dv-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;padding:11px 14px;border-bottom:1px solid #27376B;background:rgba(7,13,34,.72)}
.dv-title{display:flex;flex-direction:column;gap:2px;min-width:0}
.dv-title b{font:400 18px/1.2 var(--display);color:#F2F5FF}
.dv-title span{font-size:13px;color:var(--muted)}
.dv-actions{display:flex;flex-wrap:wrap;gap:8px}
.dv-btn{display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:6px 12px;border:1px solid #3a4a80;border-radius:3px;background:#0F1A3C;color:#F2F5FF;font:500 13px/1 var(--label);letter-spacing:.06em;text-transform:uppercase;text-decoration:none}
.dv-btn:hover{border-color:var(--gold);color:var(--gold)}
.dv-btn-sun{background:var(--gold);border-color:var(--gold);color:#0B1330;font-weight:600}
.dv-btn-sun:hover{color:#0B1330;filter:brightness(1.06)}
.dv-frame{display:block;width:100%;height:clamp(500px,68svh,660px);border:0;background:#070D22}
.dv-foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 14px;padding:9px 14px;border-top:1px solid #27376B;background:rgba(7,13,34,.62);font-size:13.5px}
.dv-foot a{color:var(--gold);text-decoration:none;min-height:36px;display:inline-flex;align-items:center}
.dv-foot a:hover{text-decoration:underline;text-underline-offset:3px}
@media (max-width:600px){.dv-frame{height:clamp(420px,62svh,520px)}}
@media (pointer:coarse){.dv-btn,.dv-foot a{min-height:44px}}
.dist-age,.dist-alt,.faq,.relief{content-visibility:auto;contain-intrinsic-size:auto 360px}
.hero .actions a.hero-3d{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 15px;border:1px solid #FFD86B;border-radius:3px;background:#FFD86B;color:#0B1330!important;font:600 14px/1 var(--label);letter-spacing:.06em;text-transform:uppercase;text-decoration:none}
.hero .actions a.hero-3d:hover{filter:brightness(1.06)}
'''


def block(pre):
    return ('<!--ATLAS-STYLE--><link rel="preload" href="' + pre + 'assets/fonts/literata-cyrillic-400-normal.woff2" as="font" type="font/woff2" crossorigin>'
            '<style>' + face(pre) + re.sub(r'\s*\n\s*', '', CSS) + '</style><!--ATLAS-STYLE-END-->')


def where(pre, here):
    a = 'aria-current="page" '
    return ('<!--WHERE--><nav class="where" aria-label="Где остаёмся"><p class="q">Где остаёмся?</p><div class="wsg">'
            f'<a {a if here == "msk" else ""}href="{pre}"><b>В Москве</b><span>125 районов: цены, экология, школы</span></a>'
            f'<a {a if here == "out" else ""}href="{pre}zagorod/"><b>За городом</b><span>63 места на день и выходные</span></a>'
            '</div></nav><!--WHERE-END-->')


NAV_ORDER = ['Районы', 'Рейтинги', 'Цены', 'Экология', 'Климат и рельеф', 'Транспорт', 'Школы и поликлиники', 'Парки и прогулки', 'Солнце 3D', 'Машина времени']
BASE_NAV = NAV_ORDER[:-2]


def nav_fix(s, pre, here):
    m = re.search(r'(<nav class="tabs"[^>]*>)(.*?)(</nav>)', s, re.S)
    if not m:
        return s
    links = {
        re.sub(r'^(?:▶|☀)\s*', '', re.sub('<[^>]+>', '', a).strip()): a
        for a in re.findall(r'<a[^>]*>.*?</a>', m.group(2), re.S)
    }
    if not all(k in links for k in BASE_NAV):
        return s
    sun_cur = ' aria-current="page"' if here == 'sun.html' else ''
    links['Солнце 3D'] = (
        f'<a class="nav-sun" href="{pre}sun.html"{sun_cur}>'
        '<span class="sun-ico" aria-hidden="true">☀</span>Солнце 3D</a>'
    )
    links['Машина времени'] = (
        f'<a class="nav-tm" href="{pre}house-map.html?mode=timemachine">'
        '<span class="tm-ico" aria-hidden="true">▶</span>Машина времени</a>'
    )
    return s[:m.start(2)] + ''.join(links[k] for k in NAV_ORDER) + s[m.end(2):]


TG = ('<!--TG--><a class="tg" href="https://t.me/mskatlas_ru" target="_blank" rel="noopener" '
      'title="Атлас Москвы в Telegram" aria-label="Атлас Москвы в Telegram">'
      '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">'
      '<path d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.3 13.1l-4.8-1.5c-1-.3-1.1-1 .2-1.5L20.6 2.8c.9-.3 1.6.2 1.3 1.5z"/></svg></a><!--TG-END-->')

IG = ('<!--IG--><a class="tg instagram" href="https://www.instagram.com/msk_atlas/" target="_blank" rel="noopener" '
      'title="Атлас Москвы в Instagram" aria-label="Атлас Москвы в Instagram">'
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'
      '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/>'
      '<circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg></a><!--IG-END-->')


def social_links(document):
    """Keep the verified Instagram link beside Telegram without rebuilding page styles."""
    document = re.sub(r'<!--IG-->.*?<!--IG-END-->', '', document, flags=re.S)
    return re.sub(r'(<!--TG-->.*?<!--TG-END-->)', lambda m: m.group(1) + IG, document, count=1, flags=re.S)


def shared_widgets(document, prefix):
    if '<header class="topbar">' not in document:
        return document
    document = social_links(document)
    document = re.sub(r'<link rel="stylesheet" href="[^"]*assets/site-navigation\.css(?:\?[^"]*)?">', '', document)
    document = re.sub(r'<script defer src="[^"]*assets/site-navigation\.js(?:\?[^"]*)?"></script>', '', document)
    document = re.sub(r'<!--ATLAS-COMPARE-->.*?<!--ATLAS-COMPARE-END-->', '', document, flags=re.S)
    nav_assets = (f'<link rel="stylesheet" href="{prefix}assets/site-navigation.css?v=20261210-social">'
                  f'<script defer src="{prefix}assets/site-navigation.js?v=20261210-social"></script>')
    cmp_assets = (f'<!--ATLAS-COMPARE--><link rel="stylesheet" href="{prefix}assets/compare.css?v=20261206a">'
                  f'<script defer src="{prefix}assets/compare.js?v=20261206a"></script><!--ATLAS-COMPARE-END-->')
    return document.replace('</head>', nav_assets + cmp_assets + '</head>', 1)


MAP_TAB_UX_FILES = {
    'housing.html', 'ecology.html', 'climate.html', 'transport.html',
    'roads.html', 'social.html', 'parks.html', 'sport.html',
}


def tab_ux_widget(document, fname):
    document = re.sub(r'<!--ATLAS-TAB-UX-->.*?<!--ATLAS-TAB-UX-END-->', '', document, flags=re.S)
    if fname not in MAP_TAB_UX_FILES:
        return document
    return document.replace(
        '</head>',
        '<!--ATLAS-TAB-UX--><script defer src="assets/atlas-tab-ux.js?v=20261206a"></script><!--ATLAS-TAB-UX-END--></head>',
        1,
    )


def postcard_widget(document, fname):
    document = re.sub(r'<!--DIST-POSTCARD-->.*?<!--DIST-POSTCARD-END-->', '', document, flags=re.S)
    if not (fname.startswith('rayon/') and fname != 'rayon/index.html'):
        return document
    return document.replace(
        '</head>',
        '<!--DIST-POSTCARD--><script defer src="../../assets/district-card-export.js?v=20261206a"></script><!--DIST-POSTCARD-END--></head>',
        1,
    )


def main():
    n = 0
    raw_files = glob.glob('*.html') + glob.glob('*/index.html') + glob.glob('*/*/index.html')
    files = sorted({p.replace('\\', '/') for p in raw_files})
    for f in files:
        if os.path.basename(f).startswith(('yandex_', 'google')):
            continue
        s0 = s = open(f, encoding='utf-8').read()
        if '</head>' not in s:
            continue
        pre = '../' * f.count('/')
        s = nav_fix(s, pre, f)
        s = re.sub(r'<!--ATLAS-STYLE-->.*?<!--ATLAS-STYLE-END-->', '', s, flags=re.S)
        # старые шрифты и preconnect к Google Fonts больше не грузим
        s = re.sub(r'<link[^>]*fonts\.googleapis\.com[^>]*>\s*', '', s)
        s = re.sub(r'<link[^>]*fonts\.gstatic\.com[^>]*>\s*', '', s)
        # обновляем cache-buster у общих скриптов и стилей карт
        atlas_version = '20261214s' if f.startswith('rayon/') else '20261205h'
        s = re.sub(r'assets/atlas\.js\?v=[A-Za-z0-9_-]+', 'assets/atlas.js?v=' + atlas_version, s)
        s = re.sub(r'assets/street-search\.js\?v=[A-Za-z0-9_-]+', 'assets/street-search.js?v=20261205c', s)
        s = re.sub(r'assets/map-controls\.css(?:\?v=[A-Za-z0-9_-]+)?', 'assets/map-controls.css?v=20261205h', s)
        s = re.sub(r'assets/map-controls\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/map-controls.js?v=20261205g', s)
        s = re.sub(r'assets/my-rating\.css(?:\?v=[A-Za-z0-9_-]+)?', 'assets/my-rating.css?v=20261206a', s)
        s = re.sub(r'assets/my-rating\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/my-rating.js?v=20261206a', s)
        s = re.sub(r'assets/house-map\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/house-map.js?v=20261213s', s)
        s = re.sub(r'assets/city-geom\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/city-geom.js?v=20261206a', s)
        s = re.sub(r'assets/timemachine\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/timemachine.js?v=20261206a', s)
        s = re.sub(r'assets/timemachine\.css(?:\?v=[A-Za-z0-9_-]+)?', 'assets/timemachine.css?v=20261206f', s)
        s = re.sub(r'assets/home-swipe\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/home-swipe.js?v=20261206a', s)
        s = re.sub(r'assets/home-intro-tm\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/home-intro-tm.js?v=20261206e', s)
        s = re.sub(r'assets/house-map\.css(?:\?v=[A-Za-z0-9_-]+)?', 'assets/house-map.css?v=20261209-header', s)
        s = re.sub(r'assets/atlas-map\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/atlas-map.js?v=20261205f', s)
        s = re.sub(r'assets/atlas-map\.css(?:\?v=[A-Za-z0-9_-]+)?', 'assets/atlas-map.css?v=20261205c', s)
        s = re.sub(r'assets/home-atlas\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/home-atlas.js?v=20261206f', s)
        s = re.sub(r'assets/home-atlas\.css(?:\?v=[A-Za-z0-9_-]+)?', 'assets/home-atlas.css?v=20261213s', s)
        s = re.sub(r'assets/nearby-home\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/nearby-home.js?v=20261205c', s)
        s = re.sub(r'assets/leaflet/leaflet\.js(?:\?v=[A-Za-z0-9_-]+)?', 'assets/leaflet/leaflet.js?v=20261205b', s)
        s = s.replace('</head>', block(pre).replace('<!--ATLAS-STYLE-END-->', f'<link rel="icon" type="image/svg+xml" href="{pre}assets/logo.svg?v=2"><!--ATLAS-STYLE-END-->') + '</head>', 1)
        s = re.sub(r'<!--WHERE-->.*?<!--WHERE-END-->', '', s, flags=re.S)
        # ссылка на Telegram-канал справа от «За город» (с 14.11.2026)
        s = re.sub(r'<!--TG-->.*?<!--TG-END-->', '', s, flags=re.S)
        s = re.sub(r'(<a class="go-out"[^>]*>.*?</a>)', lambda m: m.group(1) + TG, s, count=1, flags=re.S)
        if f == 'zagorod/index.html':
            s = s.replace('<body>', '<body class="zg-hub">', 1) if '<body>' in s else s
            s = re.sub(r'(<header class="hero[^"]*">.*?</header>)', lambda m: m.group(1) + where('../', 'out'), s, count=1, flags=re.S)
        s = shared_widgets(s, pre)
        s = tab_ux_widget(s, f)
        s = postcard_widget(s, f)
        if s != s0:
            with open(f, 'w', encoding='utf-8', newline='\n') as out_f:
                out_f.write(s)
            n += 1
    print('atlas_style: страниц', n)


if __name__ == '__main__':
    main()
