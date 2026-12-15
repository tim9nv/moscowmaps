"""«Мой рейтинг» на странице reyting/ (вкладка «Рейтинги»): широкая раскладка как на всех вкладках
Атласа, ползунки «что мне важно», быстрые сценарии, бюджет за метр и большая векторная карта Атласа.
Идемпотентно (блок <!--MY-RATING-->…<!--MY-RATING-END-->), запускать после rating_hub.py.
Данные: tools/data/life_parts.json (шкалы) и assets/atlas.js (название, округ, цена метра, время до центра)."""
import json, os, re

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L = json.load(open(f'{REPO}/tools/data/life_parts.json', encoding='utf-8'))
s = open(f'{REPO}/assets/atlas.js', encoding='utf-8').read()
D, _ = json.JSONDecoder().raw_decode(s[s.index('{', s.index('const DATA')):])
K = [
    ('tr', 'На метро', 'метро, МЦК, МЦД и время до центра'),
    ('roads', 'На автомобиле', 'свободнее дороги рядом'),
    ('eco', 'Экология', 'воздух, заводы, ТЭЦ, свалки'),
    ('soc', 'Школы и поликлиники', 'на число жителей'),
    ('green', 'Парки и зелень', 'зелень и парки рядом с домом'),
    ('quiet', 'Тишина', 'дальше от магистралей и станций'),
    ('height', 'Без высоток', 'меньше домов от 18 этажей'),
    ('live', 'Кафе и магазины', 'рядом с домом'),
    ('sport', 'Спорт', 'залы, площадки, бассейны'),
]
SLUG = {n: sl for sl, n, _ in json.load(open(f'{REPO}/tools/data/districts_list.json', encoding='utf-8'))}
rows = []
for f in D['features']:
    p = f['properties']
    sl = p.get('slug') or SLUG.get(p['n'])
    d = L['d'].get(sl)
    if not d:
        continue
    tmed = p.get('tr', {}).get('tmed') or 0
    rows.append([sl, p['n'], p['o'], round(p['hp'] / 1000) if p.get('hp') else 0, [round(d['p'].get(k, -1), 2) for k, _, _ in K], tmed])
DEF = {k: round(v / 5) for k, v in L['w'].items()}
PRESETS = [
    ('default', 'Общий', DEF),
    ('family', 'Семья с детьми', {'tr': 3, 'roads': 1, 'eco': 4, 'soc': 5, 'green': 5, 'quiet': 4, 'height': 2, 'live': 1, 'sport': 2}),
    ('transit', 'Без машины', {'tr': 5, 'roads': 0, 'eco': 3, 'soc': 2, 'green': 3, 'quiet': 2, 'height': 1, 'live': 4, 'sport': 2}),
    ('green', 'Тишина и парки', {'tr': 2, 'roads': 1, 'eco': 5, 'soc': 2, 'green': 5, 'quiet': 5, 'height': 4, 'live': 1, 'sport': 2}),
    ('urban', 'Ритм и центр', {'tr': 5, 'roads': 1, 'eco': 2, 'soc': 2, 'green': 3, 'quiet': 1, 'height': 1, 'live': 5, 'sport': 3}),
]
LV = ['не важно', 'чуть-чуть', 'немного', 'важно', 'очень важно', 'главное']
preset_btns = ''.join(
    f'<button type="button" class="myr-preset" data-preset="{pid}" aria-pressed="{"true" if pid == "default" else "false"}">{label}</button>'
    for pid, label, _ in PRESETS
)
sliders = ''.join(
    f'<label class="r" title="{d}"><b>{n}</b><span class="v" id="v-{k}">{LV[DEF.get(k, 0)]}</span>'
    f'<input type="range" min="0" max="5" step="1" value="{DEF.get(k, 0)}" data-k="{k}" aria-label="{n}: насколько важно">'
    f'<small>{d}</small></label>'
    for k, n, d in K
)
bud = ''.join(
    f'<option value="{v}">{t}</option>'
    for v, t in (
        (0, 'любая'),
        (350, 'до 350 тыс. ₽'),
        (400, 'до 400 тыс. ₽'),
        (450, 'до 450 тыс. ₽'),
        (500, 'до 500 тыс. ₽'),
        (600, 'до 600 тыс. ₽'),
        (800, 'до 800 тыс. ₽'),
    )
)
data = json.dumps({
    'keys': [k for k, _, _ in K],
    'labels': {k: n.lower() for k, n, _ in K},
    'rows': rows,
    'cap': L['cap_plus'],
    'levels': LV,
    'defaults': DEF,
    'presets': {pid: weights for pid, _, weights in PRESETS},
}, ensure_ascii=False, separators=(',', ':')).replace('<', r'<')

BLOCK = f"""<!--MY-RATING-->
<link rel="stylesheet" href="../assets/my-rating.css?v=20261215c">
<section class="L myr-controls" id="myr" aria-label="Настройка критериев рейтинга">
  <div class="myr-presets" role="group" aria-label="Быстрые сценарии приоритетов">
    <span class="myr-presets-lbl">Сценарий</span>
    <div class="myr-preset-row">{preset_btns}</div>
  </div>
  <div class="sl">{sliders}</div>
  <div class="bud">
    <label><span>Округ</span><select id="myr-okrug"><option value="">все округа</option><option value="ЦАО">ЦАО</option><option value="САО">САО</option><option value="СВАО">СВАО</option><option value="ВАО">ВАО</option><option value="ЮВАО">ЮВАО</option><option value="ЮАО">ЮАО</option><option value="ЮЗАО">ЮЗАО</option><option value="ЗАО">ЗАО</option><option value="СЗАО">СЗАО</option><option value="ЗелАО">ЗелАО</option></select></label>
    <label><span>Цена м² (вторичка)</span><select id="myr-budget">{bud}</select></label>
    <button type="button" class="rs">Сбросить</button>
  </div>
</section>
<section class="map myr-map-sec" id="myr-map-panel" aria-label="Карта районов Москвы по вашему рейтингу">
  <div class="myr-zel-box" aria-label="Зеленоград (ЗелАО)">
    <div class="myr-zel-hd"><b>ЗелАО</b><span>5 районов</span></div>
    <svg id="myr-zel" viewBox="0 0 116 96" role="group" aria-label="Районы Зеленограда"></svg>
  </div>
  <svg id="myr-map" viewBox="0 0 600 620" role="img" aria-label="Карта районов Москвы по вашим настройкам"></svg>
  <div class="myr-podium-strip" id="myr-podium-strip" aria-label="Тройка лидеров по вашим настройкам"></div>
  <div class="myr-selection" id="myr-selection" aria-live="polite">Наведите курсор на район для предпросмотра или нажмите, чтобы закрепить его разбор.</div>
  <div class="legend myr-key" id="myr-key" aria-label="Баллы районов на карте"></div>
</section>
<section class="myr-results" id="myr-results" aria-label="Лидеры и список районов">
  <div class="myr-live-top" aria-label="Пятёрка лидеров по вашим настройкам">
    <div class="myr-live-hd"><h2>Лидеры по вашим условиям</h2><span class="myr-live-cnt"></span></div>
    <ol class="myr-top5"></ol>
  </div>
  <div class="myr-all-head">
    <div class="myr-all-top">
      <h2>Все подходящие районы</h2>
      <div class="myr-sort" role="group" aria-label="Сортировка списка"><button type="button" data-sort="score" aria-pressed="true">По баллу</button><button type="button" data-sort="price" aria-pressed="false">Дешевле м²</button><button type="button" data-sort="center" aria-pressed="false">Ближе к центру</button></div>
    </div>
    <p class="cnt" aria-live="polite"></p>
  </div>
  <ol class="myr-list"></ol>
  <button type="button" class="rs more" hidden></button>
  <p class="nt">Цена — медианная цена метра в объявлениях о продаже квартир на вторичном рынке (Циан, ноябрь 2026), как во вкладке «Цены». Тишина, высотность и парки рядом — по домам из OpenStreetMap.</p>
  <script type="application/json" id="myr-data">{data}</script>
  <script>window.ATLAS_DATA_ONLY=true;window.ATLAS_ROOT="../";</script>
  <script defer src="../assets/d3/d3-7.8.5.min.js"></script>
  <script defer src="../assets/atlas.js?v=20261215c"></script>
  <script defer src="../assets/my-rating.js?v=20261215c"></script>
</section>
<!--MY-RATING-END-->"""

p = f'{REPO}/reyting/index.html'
h = open(p, encoding='utf-8').read()
h = re.sub(r'<!--MY-RATING-->.*?<!--MY-RATING-END-->', '', h, flags=re.S)
i = h.index('</header>', h.index('<main')) + len('</header>')
h = h[:i] + BLOCK + h[i:]
open(p, 'w', encoding='utf-8', newline='\n').write(h)
print('мой рейтинг: районов', len(rows))
