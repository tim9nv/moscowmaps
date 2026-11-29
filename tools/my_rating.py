"""«Мой рейтинг» на странице reyting/ (вкладка «Рейтинги», с 13.11.2026 там только он): ползунки «что мне важно» и бюджет за метр,
рейтинг пересчитывается у посетителя в браузере по тем же шкалам 0–10, что и балл «для жизни».
Идемпотентно (блок <!--MY-RATING-->…<!--MY-RATING-END-->), запускать после life_block.py.
Данные: tools/data/life_parts.json (шкалы) и assets/atlas.js (название, округ, цена метра)."""
import json, os, re
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L = json.load(open(f'{REPO}/tools/data/life_parts.json', encoding='utf-8'))
s = open(f'{REPO}/assets/atlas.js', encoding='utf-8').read()
D, _ = json.JSONDecoder().raw_decode(s[s.index('{', s.index('const DATA')):])
K = [('tr', 'На метро', 'метро, МЦК, МЦД рядом и время до центра'),
     ('roads', 'На автомобиле', 'мало жилья на дороги — меньше пробок'),
     ('eco', 'Экология', 'воздух, заводы, ТЭЦ, свалки'),
     ('soc', 'Школы и поликлиники', 'на число жителей'),
     ('green', 'Парки и зелень', 'доля зелени и парки рядом с домом'),
     ('quiet', 'Тишина', 'дома далеко от магистралей и станций'),
     ('height', 'Без высоток', 'мало домов от 18 этажей'),
     ('live', 'Кафе и магазины', 'сколько их рядом'),
     ('sport', 'Спорт', 'залы, площадки, бассейны')]
SLUG = {n: sl for sl, n, _ in json.load(open(f'{REPO}/tools/data/districts_list.json', encoding='utf-8'))}
rows = []
for f in D['features']:
    p = f['properties']; sl = p.get('slug') or SLUG.get(p['n'])
    d = L['d'].get(sl)
    if not d: continue
    rows.append([sl, p['n'], p['o'], round(p['hp'] / 1000) if p.get('hp') else 0, [d['p'].get(k, -1) for k, _, _ in K]])
DEF = {k: round(v / 5) for k, v in L['w'].items()}
LV = ['не важно', 'чуть-чуть', 'немного', 'важно', 'очень важно', 'главное']
sliders = ''.join(f'<label class="r"><b>{n}</b><span class="v" id="v-{k}">{LV[DEF.get(k, 0)]}</span><input type="range" min="0" max="5" step="1" value="{DEF.get(k, 0)}" data-k="{k}" aria-label="{n}: насколько важно"><small>{d}</small></label>' for k, n, d in K)
bud = ''.join(f'<option value="{v}">{t}</option>' for v, t in ((0, 'любая'), (350, 'до 350 тыс. ₽'), (400, 'до 400 тыс. ₽'), (450, 'до 450 тыс. ₽'), (500, 'до 500 тыс. ₽'), (600, 'до 600 тыс. ₽'), (800, 'до 800 тыс. ₽')))
data = json.dumps({'keys': [k for k, _, _ in K], 'rows': rows, 'cap': L['cap_plus'], 'levels': LV, 'defaults': DEF},
                  ensure_ascii=False, separators=(',', ':')).replace('<', r'<')
BLOCK = f"""<!--MY-RATING-->
<link rel="stylesheet" href="../assets/leaflet/leaflet.css">
<link rel="stylesheet" href="../assets/my-rating.css?v=2">
<section class="myr" id="myr" aria-labelledby="myr-h">
  <h2 id="myr-h">Что важно вам</h2>
  <p class="sub">Подвиньте ползунки, чтобы пересчитать баллы на карте и в списке. Настройки запоминаются в этом браузере.</p>
  <div class="myr-workspace">
    <div class="myr-criteria">
      <div class="sl">{sliders}</div>
      <div class="bud"><label>Цена метра (вторичка) <select>{bud}</select></label>
        <button type="button" class="rs">Как в общем рейтинге</button>
      </div>
    </div>
    <div class="myr-map-panel" id="myr-map-panel">
      <div class="myr-map-frame">
        <div id="myr-map" role="region" aria-label="Карта районов Москвы по вашему рейтингу"></div>
        <p class="myr-map-message" role="status">Загружаем границы районов…</p>
      </div>
      <ul class="myr-key" aria-label="Баллы районов на карте"></ul>
      <div class="myr-selection" aria-live="polite">Нажмите на район, чтобы увидеть его балл и место.</div>
    </div>
  </div>
  <h3>Районы по вашему баллу</h3>
  <p class="cnt" aria-live="polite"></p>
  <ol class="myr-list"></ol>
  <button type="button" class="rs more" hidden></button>
  <p class="nt">Цена — медианная цена метра в объявлениях о продаже квартир на вторичном рынке (Циан, ноябрь 2026), как во вкладке «Цены». Тишина, высотность и парки рядом — по домам из OpenStreetMap.</p>
  <script type="application/json" id="myr-data">{data}</script>
  <script defer src="../assets/leaflet/leaflet.js"></script>
  <script defer src="../assets/my-rating.js?v=2"></script>
</section>
<!--MY-RATING-END-->"""
p = f'{REPO}/reyting/index.html'
h = open(p, encoding='utf-8').read()
h = re.sub(r'<!--MY-RATING-->.*?<!--MY-RATING-END-->', '', h, flags=re.S)
i = h.index('</header>', h.index('<main')) + len('</header>')
h = h[:i] + BLOCK + h[i:]
open(p, 'w', encoding='utf-8').write(h)
print('мой рейтинг: районов', len(rows))
