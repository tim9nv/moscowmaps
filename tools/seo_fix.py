#!/usr/bin/env python3
"""Поисковые правки поверх собранных страниц (идемпотентно). Запускать последним, после night_theme.py.

- короткие title/description у страниц районов (Яндекс режет title после ~70 знаков, description после ~160);
- title, description и og-теги у вкладок;
- короткие title у парков, различимые title у парков-тёзок;
- ссылки на главную и на разделы ведут на адрес папки («../../»), а не на «index.html»: так у страницы один адрес;
- og:image (картинки 1200×630 из assets/og/, делает tools/og_images.py) там, где её нет.
"""
import glob, html, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = 'https://www.mskatlas.ru'
os.chdir(ROOT)

TABS = {
    'housing.html': ('Цены на квартиры и стоимость жилья по районам Москвы — м² 2026',
                     'Стоимость квадратного метра вторичного жилья во всех 125 районах Москвы (срез Циана, ноябрь 2026): карта цен, подбор района под бюджет, дешёвые и дорогие.'),
    'ecology.html': ('Экология районов Москвы — карта загрязнения воздуха и рейтинг',
                     'Экологическая карта 125 районов Москвы: чистые и загруженные районы, ТЭЦ, промзоны, трассы, роза ветров и прямые ссылки на станции воздуха Мосэкомониторинга.'),
    'transport.html': ('Будущее метро и МЦД Москвы 2027–2035 — карта станций и цен',
                       'Карта будущих станций метро и МЦД Москвы 2027–2035: круги 10 и 15 мин пешком, цены ₽/м² по районам и расчёт пути до вашей станции.'),
    'social.html': ('Школы и поликлиники по районам Москвы на карте',
                    'Школы, детские сады, поликлиники и больницы на 10 тысяч жителей. Карта 125 районов Москвы и ссылки на городские сервисы.'),
    'parks.html': ('Парки Москвы на карте по районам — тропы, прогулки и 3D-вид',
                   'Парки, лесопарки и усадьбы Москвы по 125 районам: доля зелени, пешеходные тропы, покрытия дорожек, детские площадки и интерактивные объёмные 3D-карты.'),
    'sport.html': ('Спорт в районах Москвы: бассейны, фитнес, площадки',
                   'Бассейны, спорткомплексы, фитнес-клубы, площадки и воркауты в каждом районе Москвы на жителей. Где удобнее всего заниматься спортом.'),
    'climate.html': ('Рельеф и микроклимат Москвы — карта высот Copernicus',
                     'Рельеф Москвы по Copernicus DEM, включая Зеленоград. Высоты, горизонтали, данные по районам и оценки микроклимата.'),
    'new-moscow.html': ('Новая Москва на карте: поселения, экология, транспорт',
                        'Поселения Новомосковского и Троицкого округов на карте: рельеф, экология и транспорт. Чем Новая Москва отличается от старой.'),
    'house-map.html': ('Год постройки дома по адресу — карта возраста 40 959 домов Москвы',
                       'Узнайте год постройки и этажность дома в Москве по адресу (40 959 зданий с источниками ГИС ЖКХ и Дом.МинЖКХ) и включите Машину времени застройки 1850–2026.'),
    'sun.html': ('Солнечная сторона дома по адресу: 3D-карта солнца и тени Москвы',
                 'Проверьте солнце в окнах по адресу, стороне дома и этажу: бесплатная 3D-карта теней 190 000+ зданий Москвы, Новой Москвы и Зеленограда по сезонам и часам.'),
    'index.html': (None, None),
}
OG = {'index.html': 'home', 'housing.html': 'housing', 'ecology.html': 'ecology', 'transport.html': 'transport',
      'roads.html': 'transport', 'social.html': 'social', 'parks.html': 'parks', 'sport.html': 'sport',
      'climate.html': 'climate', 'new-moscow.html': 'new-moscow', 'reyting/index.html': 'reyting',
      'rayon/index.html': 'home', 'house-map.html': 'home', 'nearby-home.html': 'home', 'atlas-map.html': 'home', 'sun.html': 'home',
      'parks/catalog/index.html': 'parks', 'parks/catalog/scene.html': 'parks'}
OG['zagorod/bez-mashiny/index.html'] = 'zagorod'
PARK_TWINS = {
    'park-nikulino': ('Парк Никулино у памятника Скобелеву',
                      'Карта участка парка Никулино в Тропарёве-Никулине. На ней отмечены памятник М. Д. Скобелеву и две детские площадки.'),
    'park-nikulino-192': ('Парк Никулино у храма Архангела Михаила',
                          'Участок парка Никулино у храма Архангела Михаила в Тропарёве. На карте можно найти храм, дорожки и две детские площадки.'),
    'park-v-poyme-reki-gorodni': ('Парк в пойме Городни в Братееве',
                                  'Карта участка в пойме реки Городни в районе Братеево. На ней отмечены кафе, три детские площадки и туалеты.'),
    'park-v-poyme-reki-gorodni-145': ('Парк в пойме Городни в Братееве и Зябликове',
                                      'Карта участка парка в районах Братеево и Зябликово. Найдите «Цаплю», детские площадки и туалеты в пойме Городни.'),
    'park-druzhby': ('Парк Дружбы в Левобережном и Головинском районах',
                     'Карта парка Дружбы в Левобережном и Головинском районах. Здесь отмечены памятники Сервантесу и Тагору, кафе и детские площадки.'),
    'park-druzhby-78': ('Парк Дружбы в Некрасовке',
                        'Парк Дружбы в районе Некрасовка: интерактивная 2D и 3D-карта пешеходных дорожек, смотровая площадка, кафе и удобные подходы для прогулки.'),
    'yablonevyy-sad': ('Яблоневый сад в Конькове',
                       'На карте Яблоневого сада в Конькове отмечены скульптуры «Косули», «Олени» и «Сердце», детские площадки и туалет.'),
    'yablonevyy-sad-195': ('Яблоневый сад в районе Орехово-Борисово Южное',
                           'Дорожки Яблоневого сада в районе Орехово-Борисово Южное. На карте обозначены граница сада и детская площадка.'),
    'yablonevyy-sad-214': ('Яблоневый сад в Восточном Бирюлёве',
                           'Карта Яблоневого сада в районе Бирюлёво Восточное с дорожками и тремя детскими площадками.'),
}
PARK_SNIPPETS = {
    'park-bittsa': ('Парк Битца в Северном Бутове — 2D/3D-карта прудов и площадок',
                    'Парк Битца у Ратной улицы (не путать с Битцевским лесом): 2D и 3D-карта Большого и Нижнего Качаловских прудов, 8 детских площадок, дорожки и ступени.'),
    'suvorovskiy-park': ('Суворовский парк в Москве — Кунцевское городище, тропы и 3D',
                         'Суворовский парк у Москвы-реки (Кунцево, Филёвский парк): где найти Кунцевское городище на 2D и 3D-карте, набережная, покрытия троп, лестницы и 7 площадок.'),
    'bittsevskiy-park': ('Битцевский парк (лес) — карта троп, входов, маршрутов и 3D',
                         'Битцевский лесопарк на карте Москвы (21,4 км²): 2D и 3D-карта аллей и грунтовых троп, 7 смотровых и 20 точек интереса, прогулка 4,3 км и входы из Ясенева.'),
    'park-nekrasovka': ('Парк «Некрасовка» — карта дорожек, детских площадок и 3D-вид',
                        'Парк «Некрасовка» рядом с метро Некрасовка: интерактивная 2D и 3D-карта аллей, покрытий дорожек для прогулки с коляской и детских площадок района.'),
    'park-shkolnikov': ('Парк Школьников в Тропарёве-Никулине — пруды, тропы и 3D',
                        'Парк Школьников на юго-западе Москвы (0,20 км²): 2D и 3D-карта дорожек вокруг прудов, покрытия аллей для колясок и 5 детских площадок в Тропарёве-Никулине.'),
    'pokrovskiy-park': ('Покровский парк в Южном Чертанове — карта пруда, аллей и 3D',
                        'Покровский парк у Дорожной улицы в Чертанове Южном: 2D и 3D-карта дорожек, Всехсвятская часовня, пруд и 3 детские площадки с типами покрытия.'),
    'biryulevskiy-lesopark': ('Бирюлёвский лесопарк — карта троп, смотровой и 3D-вид парка',
                              'Бирюлёвский лесопарк (2,5 км², ЮАО): интерактивная 2D и 3D-карта лесных троп и асфальтовых аллей, смотровая площадка, памятники и переход в дендропарк.'),
    'perovskiy-skver': ('Перовский сквер в Новогирееве — карта дорожек, площадки и 3D',
                        'Перовский сквер у Владимирской церкви (Перово и Новогиреево): 2D и 3D-карта аллей, детская площадка, памятники и типы покрытия дорожек.'),
    'park-na-zelenom-prospekte': ('Парк на Зелёном проспекте в Новогирееве — карта аллей и 3D',
                                  'Парк на Зелёном проспекте у метро Новогиреево: интерактивная 2D и 3D-карта прогулочных дорожек, памятник Скорбящим матерям и детские площадки.'),
    'park-kaskad-kirovogradskih-prudov': ('Каскад Кировоградских прудов в Чертанове — карта парка и 3D',
                                          'Парк «Каскад Кировоградских прудов» в Чертанове: 2D и 3D-карта набережных трёх прудов, покрытия дорожек, детские площадки и храм святителя Киприана.'),
    'krylatskie-holmy': ('Крылатские холмы — карта троп, смотровых площадок и 3D-рельеф',
                         'Ландшафтный парк «Крылатские холмы» (1,8 км²): 2D и 3D-карта рельефа, 3 смотровые площадки, родник, храм Рождества Богородицы, лестницы и 6 площадок.'),
    'park-sokolniki': ('Парк «Сокольники» — 2D и 3D-карта просек, прудов и маршрутов',
                       'Парк «Сокольники» в Москве (4,6 км²): объёмная 3D-модель и карта лучевых просек, Путяевских и Оленьих прудов, музеев, кафе и готовый маршрут на 3,6 км.'),
    'filevskiy-park': ('Филёвский парк у Москвы-реки — набережная, тропы и 3D-карта',
                       'Филёвский парк (1,3 км², ЗАО): интерактивная 2D и 3D-карта набережной Москвы-реки, усадьбы Нарышкиных, панда-парка, лестниц и прогулочного маршрута 2,1 км.'),
}
DESC_OVERRIDE = {
    'rayon/index.html': 'Все 125 районов Москвы по округам. У каждого своя страница: цена метра, экология, транспорт, школы, поликлиники и парки.',
    'reyting/index.html': 'Интерактивный рейтинг всех 125 районов Москвы: настройте важность метро, экологии, парков, школ и потолок цены за м², сравните округа и выберите район.',
    'parks/catalog/index.html': 'Каталог 216 парков, усадеб и лесопарков Москвы по районам: интерактивные 2D и объёмные 3D-карты аллей, покрытий дорожек, детских площадок и смотровых.',
    'parks/catalog/scene.html': 'Интерактивные 3D-карты всех парков Москвы и загородных усадеб: архитектура, аллеи, пруды, рельеф, 4 сезона, ночной режим, поворот и прогулочные маршруты.',
    'reyting/transport/index.html': None,
}
TITLE_OVERRIDE = {
    'reyting/index.html': 'Рейтинг 125 районов Москвы 2026 — какой район выбрать для жизни',
    'parks/catalog/index.html': 'Все парки Москвы на карте (216 парков): тропы, площадки и 3D',
    'parks/catalog/scene.html': 'Объёмные 3D-карты 386 парков и усадеб Москвы · Атлас Москвы',
    'reyting/transport/index.html': 'Транспортная доступность районов Москвы — рейтинг 2026',
    'reyting/dlya-semi-s-detmi/index.html': 'Лучшие районы Москвы для семьи с детьми — рейтинг 2026',
}
FAQ_SCHEMAS = {
    'house-map.html': [
        {
            '@type': 'Question',
            'name': 'Как узнать год постройки дома в Москве по адресу?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'Введите название улицы и номер дома в поиск или приблизьте карту квартала и нажмите на контур здания. В базе Атласа собраны 40 959 датированных зданий Москвы с указанием источника — ГИС ЖКХ, Дом.МинЖКХ, Викиданных или OpenStreetMap.'
            }
        },
        {
            '@type': 'Question',
            'name': 'Что показывает Машина времени застройки Москвы 1850–2026?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'Режим «Машина времени» анимирует появление 37 808 датированных зданий Москвы по шести архитектурным волнам — от дореволюционной застройки до 1917 года, конструктивизма, сталинок, хрущёвок и панельных кварталов до новостроек 2011–2026 годов.'
            }
        },
    ],
    'housing.html': [
        {
            '@type': 'Question',
            'name': 'Как посчитана стоимость квадратного метра по районам Москвы?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'Для каждого из 125 районов взята медиана цены квадратного метра по выборке свежих объявлений вторичного рынка Циана от 7 ноября 2026 года (до 84 объявлений на район).'
            }
        },
        {
            '@type': 'Question',
            'name': 'Почему в некоторых небольших районах цена считается по малому числу квартир?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'В небольших и малонаселённых районах предложений в продаже немного: например, в Восточном найдено 11 объявлений, а во Внукове — 15. В таких случаях медиана чувствительна к составу текущих объявлений, поэтому в карточке каждого района указано точное число объявлений.'
            }
        },
        {
            '@type': 'Question',
            'name': 'Как подобрать район Москвы под свой бюджет и комнатность?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'Переключите карту в режим «За бюджет», выберите сумму от 10 до 60 млн ₽ и нужную площадь (студия, 1к, 2к или 3к) — карта подсветит подходящие районы и покажет Топ-5 по качеству жизни в рамках бюджета.'
            }
        },
    ],
    'ecology.html': [
        {
            '@type': 'Question',
            'name': 'Как рассчитывается экологический балл района на карте Москвы?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'Индекс объединяет оценку EcoStandard (60%), исторические данные о воздухе и жалобах (40%), а также надбавки за близость промышленных зон, ТЭЦ и объектов в радиусе 3 км, загруженных магистралей, берега Москвы-реки и подветренное положение.'
            }
        },
        {
            '@type': 'Question',
            'name': 'Где посмотреть текущие замеры воздуха у конкретного дома?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'Районная оценка показывает общий фон и близость крупных источников. В карточке каждого района даны прямые ссылки на ближайшие автоматические станции контроля Мосэкомониторинга, где можно проверить концентрацию веществ в реальном времени.'
            }
        },
    ],
    'reyting/index.html': [
        {
            '@type': 'Question',
            'name': 'Как настроить рейтинг районов Москвы под свои требования?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'Сдвигайте ползунки важности цены метра, близости к метро и времени до центра, экологии, парков, школ, поликлиник, спорта и тишины, а также ограничьте бюджет за квадратный метр и отфильтруйте нужный административный округ.'
            }
        },
        {
            '@type': 'Question',
            'name': 'Сохраняются ли мои настройки рейтинга?',
            'acceptedAnswer': {
                '@type': 'Answer',
                'text': 'Да, выбранные веса критериев, потолок цены за м² и фильтр округа автоматически сохраняются в адресной строке и браузере — страницей с личным рейтингом можно поделиться по ссылке.'
            }
        },
    ],
}

E = lambda s: html.escape(s, quote=True)


def set_tag(s, kind, value):
    """kind: title | description | og:title | og:description | og:url | og:image | og:type"""
    v = E(value)
    if kind == 'title':
        return re.sub(r'<title>[^<]*</title>', f'<title>{v}</title>', s, count=1)
    if kind == 'description':
        if re.search(r'<meta name="description" content="[^"]*">', s):
            return re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{v}">', s, count=1)
        return s.replace('</title>', f'</title>\n<meta name="description" content="{v}">', 1)
    pat = rf'<meta property="{kind}" content="[^"]*">'
    tag = f'<meta property="{kind}" content="{v}">'
    if re.search(pat, s):
        return re.sub(pat, tag, s, count=1)
    return s.replace('</head>', f'{tag}\n</head>', 1)


def get(s, kind):
    if kind == 'title':
        m = re.search(r'<title>([^<]*)</title>', s)
    elif kind == 'description':
        m = re.search(r'<meta name="description" content="([^"]*)">', s)
    else:
        m = re.search(rf'<meta property="{kind}" content="([^"]*)">', s)
    return html.unescape(m.group(1)) if m else None


def district(s):
    t = get(s, 'title') or ''
    m = re.match(r'Район (.+) \(([^)]+)\): цены на квартиры', t)
    if not m:
        return s  # уже исправлено или другой шаблон
    n, o = m.groups()
    d = get(s, 'description') or ''
    title = f'{n} ({o}): плюсы и минусы, цены, экология'
    if len(title) > 70:
        title = f'{n} ({o}): плюсы и минусы, цены'
    hp = re.search(r'около ([\d  ]+) тыс\. ₽', d)
    eco = re.search(r'(\d+)-е место по чистоте', d)
    tc = re.search(r'до центра около (\d+) мин', d)
    parts = []
    if hp: parts.append(f'метр ~{hp.group(1).strip()} тыс. ₽')
    if eco: parts.append(f'{eco.group(1)}-е место из 125 по чистоте')
    if tc: parts.append(f'до центра {tc.group(1)} мин')
    desc = f'Район {n} ({o}): ' + ', '.join(parts) + '. Плюсы и минусы, школы, парки, транспорт.'
    if len(desc) > 160:
        desc = f'{n} ({o}): ' + ', '.join(parts) + '. Плюсы и минусы, школы, парки.'
    for k, v in (('title', title), ('og:title', title), ('description', desc), ('og:description', desc)):
        s = set_tag(s, k, v)
    return s


def home_links(s):
    # href="../../index.html" → href="../../", href="index.html" → href="./"
    s = re.sub(r'href="((?:\.\./)+)index\.html"', r'href="\1"', s)
    s = re.sub(r'href="index\.html"', 'href="./"', s)
    return s


def og_image(s, name):
    p = f'assets/og/{name}.jpg'
    if not os.path.exists(p):
        return s
    url = f'{BASE}/{p}'
    if get(s, 'og:image') == url:
        return s
    s = set_tag(s, 'og:image', url)
    if 'twitter:card' not in s:
        s = s.replace('</head>', '<meta name="twitter:card" content="summary_large_image">\n</head>', 1)
    return s


def search_landing(s, path):
    if path == 'rayon/lefortovo/index.html':
        title = 'Район Лефортово (ЮВАО) — границы, метро и цены'
        description = 'Лефортово входит в Юго-Восточный административный округ Москвы. Карта границ и домов, транспорт, цены на жильё и Лефортовский парк.'
        if 'id="lefortovo-location"' not in s:
            s = s.replace('<h1>Район Лефортово</h1>',
                          '<h1>Район Лефортово</h1><p id="lefortovo-location">Лефортово входит в Юго-Восточный административный округ Москвы (ЮВАО). '
                          '<a href="#dm">Смотрите границы района и дома на карте</a> или откройте <a href="../../parks/lefortovskiy-park/">карту Лефортовского парка</a>.</p>', 1)
    elif path == 'parks/chobotovskiy-les/index.html':
        title = 'Чоботовский лес в Москве — карта троп и как добраться'
        description = 'Чоботовский лес в Ново-Переделкине. Карта троп и детских площадок, ориентиры от метро «Боровское шоссе» и со стороны станции Переделкино.'
        if 'id="chobotovo-visit"' not in s:
            s = s.replace('  <p id="load-error"', '''  <section class="park-sec" aria-labelledby="chobotovo-visit">
    <h2 id="chobotovo-visit">Как добраться до Чоботовского леса</h2>
    <p>Если едете на метро, ориентир — станция «Боровское шоссе» и Чоботовская улица. С юга удобнее подъехать на МЦД-4 до станции Переделкино. От станции есть наземный переход в сторону 9-й Чоботовской аллеи. Сверьте подход к лесу с картой троп.</p>
    <p><a href="#map-section">Открыть карту троп и площадок</a> · <a href="https://mtp.mos.ru/projects/proekt-transportnogo-i-peshehodnogo-obslujivaniia-novyh-stancii-metro-i-mcd">Схема подходов к станции Переделкино</a></p>
  </section>
  <p id="load-error"''', 1)
    elif path == 'rayon/zyuzino/index.html':
        title = 'Район Зюзино (ЮЗАО Москвы): какой округ, метро, цены и парки'
        description = 'Зюзино входит в Юго-Западный административный округ Москвы (ЮЗАО). Станции БКЛ «Зюзино» и «Каховская», цены за м², экология, школы и парк Зюзино.'
        if 'id="zyuzino-location"' not in s:
            s = s.replace('<h1>Район Зюзино</h1>',
                          '<h1>Район Зюзино</h1><p id="zyuzino-location">Район Зюзино входит в Юго-Западный административный округ Москвы (ЮЗАО). В районе работают станции БКЛ «Зюзино» и «Каховская», а также «Севастопольская» и «Нахимовский проспект». '
                          '<a href="#dm">Карта границ и домов Зюзина</a> · <a href="../../parks/park-zyuzino/">Парк Зюзино</a>.</p>', 1)
    elif path == 'rayon/kapotnya/index.html':
        title = 'Район Капотня (ЮВАО): экология, цены на квартиры, плюсы и минусы'
        description = 'Район Капотня на юго-востоке Москвы (ЮВАО): самый доступный метр в старой Москве (~288 тыс. ₽), разбор экологии у МНПЗ, обновлённая набережная и транспорт.'
    elif path == 'rayon/sviblovo/index.html':
        title = 'Район Свиблово (СВАО): плюсы и минусы, цены, парк Яуза и метро'
        description = 'Район Свиблово на северо-востоке Москвы (СВАО): метр ~484 тыс. ₽, метро «Свиблово» и «Ботанический сад», усадьба Свиблово, пойма Яузы, школы и экология.'
    elif path == 'rayon/kotlovka/index.html':
        title = 'Район Котловка (ЮЗАО): плюсы и минусы, цены, Коршуниха и МЦК'
        description = 'Район Котловка в ЮЗАО Москвы: метр ~471 тыс. ₽, до центра 29 мин, МЦК «Крымская», природный парк «Коршуниха» со смотровыми площадками, школы и экология.'
    else:
        return s
    for tag, value in (('title', title), ('og:title', title), ('description', description), ('og:description', description)):
        s = set_tag(s, tag, value)
    return s


def ensure_schema(s, path):
    s = re.sub(r'<!--SEO-SCHEMA-->.*?<!--SEO-SCHEMA-END-->\r?\n?', '', s, flags=re.S)
    head = s.partition('</head>')[0]
    if 'application/ld+json' in s and '"@type":"WebApplication"' in s:
        return s
    if 'application/ld+json' in s and path != 'sun.html':
        return s
    if re.search(r'<meta\b[^>]*\bcontent\s*=\s*["\'][^"\']*\bnoindex\b', head, re.I):
        return s
    if re.search(r'<meta\b[^>]*\bhttp-equiv\s*=\s*["\']?refresh\b', head, re.I):
        return s
    if '</head>' not in s:
        return s
    title = get(s, 'title') or 'Атлас Москвы'
    desc = get(s, 'description') or ''
    m_can = re.search(r'<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"', s)
    url = m_can.group(1) if m_can else (f'{BASE}/' if path == 'index.html' else f'{BASE}/{path.removesuffix("index.html")}')

    if path.startswith('parks/') and path not in ('parks/catalog/index.html', 'parks/catalog/scene.html'):
        m_h1 = re.search(r'<h1[^>]*>([^<]+)</h1>', s)
        name = html.unescape(m_h1.group(1)).strip() if m_h1 else title
        data = {
            '@context': 'https://schema.org',
            '@graph': [
                {
                    '@type': 'Park',
                    'name': name,
                    'description': desc,
                    'url': url,
                    'address': {'@type': 'PostalAddress', 'addressLocality': 'Москва', 'addressCountry': 'RU'},
                },
                {
                    '@type': 'BreadcrumbList',
                    'itemListElement': [
                        {'@type': 'ListItem', 'position': 1, 'name': 'Главная', 'item': f'{BASE}/'},
                        {'@type': 'ListItem', 'position': 2, 'name': 'Парки и прогулки', 'item': f'{BASE}/parks.html'},
                        {'@type': 'ListItem', 'position': 3, 'name': name, 'item': url},
                    ],
                },
            ],
        }
    else:
        kind = 'WebApplication' if path in ('house-map.html', 'nearby-home.html', 'atlas-map.html', 'sun.html', 'parks/catalog/scene.html') else 'WebPage'
        node = {'@type': kind, 'name': title, 'description': desc, 'url': url, 'inLanguage': 'ru'}
        if kind == 'WebApplication':
            node['applicationCategory'] = 'UtilitiesApplication'
            node['operatingSystem'] = 'Web'
        bc = [
            {'@type': 'ListItem', 'position': 1, 'name': 'Главная', 'item': f'{BASE}/'},
            {'@type': 'ListItem', 'position': 2, 'name': title.split('—')[0].strip(), 'item': url},
        ]
        graph = [node, {'@type': 'BreadcrumbList', 'itemListElement': bc}]
        if path in FAQ_SCHEMAS:
            graph.append({'@type': 'FAQPage', 'mainEntity': FAQ_SCHEMAS[path]})
        data = {
            '@context': 'https://schema.org',
            '@graph': graph,
        }

    tag = '<!--SEO-SCHEMA--><script type="application/ld+json">' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '</script><!--SEO-SCHEMA-END-->\n'
    anchor = '<!--ATLAS-STYLE-->' if '<!--ATLAS-STYLE-->' in s else '</head>'
    return s.replace(anchor, tag + anchor, 1)


def main(files=None):
    changed = 0
    if files is None:
        files = sorted(set(glob.glob('*.html') + glob.glob('*/index.html') + glob.glob('*/*/index.html')))
        if os.path.exists('parks/catalog/scene.html'):
            files.append('parks/catalog/scene.html')
    for f in files:
        f = f.replace(os.sep, '/')
        if os.path.basename(f).startswith(('yandex_', 'google')):
            continue
        s0 = s = open(f, encoding='utf-8').read()
        s = home_links(s)
        if f.startswith('rayon/') and f.count('/') == 2 and not f.startswith('rayon/gerb'):
            s = district(s)
        if f in TABS and TABS[f][0]:
            t, d = TABS[f]
            url = f'{BASE}/{f}'
            for k, v in (('title', t), ('description', d), ('og:title', t), ('og:description', d), ('og:url', url), ('og:type', 'website')):
                s = set_tag(s, k, v)
            if 'og:site_name' not in s:
                s = s.replace('</head>', '<meta property="og:site_name" content="Атлас Москвы">\n<meta property="og:locale" content="ru_RU">\n</head>', 1)
        if f in ('parks/catalog/index.html', 'parks/catalog/scene.html'):
            url = f'{BASE}/parks/catalog/' if f.endswith('index.html') else f'{BASE}/{f}'
            for k, v in (('og:type', 'website'), ('og:url', url)):
                if not get(s, k):
                    s = set_tag(s, k, v)
            if 'og:site_name' not in s:
                s = s.replace('</head>', '<meta property="og:site_name" content="Атлас Москвы">\n<meta property="og:locale" content="ru_RU">\n</head>', 1)
        if f in DESC_OVERRIDE and DESC_OVERRIDE[f]:
            s = set_tag(s, 'description', DESC_OVERRIDE[f])
            if get(s, 'og:description') or get(s, 'og:title') or f in ('parks/catalog/index.html', 'parks/catalog/scene.html'):
                s = set_tag(s, 'og:description', DESC_OVERRIDE[f])
        if f in TITLE_OVERRIDE:
            s = set_tag(s, 'title', TITLE_OVERRIDE[f])
            if get(s, 'og:title') or f in ('parks/catalog/index.html', 'parks/catalog/scene.html'):
                s = set_tag(s, 'og:title', TITLE_OVERRIDE[f])
        if f.startswith('parks/') and f.split('/')[1] in PARK_TWINS:
            name, description = PARK_TWINS[f.split('/')[1]]
            title = name + ' — карта'
            for tag, value in (('title', title), ('og:title', title), ('description', description), ('og:description', description)):
                s = set_tag(s, tag, value)
            s = re.sub(r'<h1 id="title">[^<]+</h1>', f'<h1 id="title">{E(name)}</h1>', s, count=1)
        elif f.startswith('parks/') and f.split('/')[1] in PARK_SNIPPETS:
            title, description = PARK_SNIPPETS[f.split('/')[1]]
            for tag, value in (('title', title), ('og:title', title), ('description', description), ('og:description', description)):
                s = set_tag(s, tag, value)
        elif f.startswith('parks/') and f not in ('parks/catalog/index.html', 'parks/catalog/scene.html'):
            t = get(s, 'title') or ''
            m_dup = re.match(r'^(.+?)\s*\(([^)]+)\)(\s*[—:-].*)$', t)
            if m_dup and m_dup.group(1).strip().lower() == m_dup.group(2).strip().lower():
                t = f'{m_dup.group(1).strip()} в Москве{m_dup.group(3)}'
                s = set_tag(s, 'title', t)
                if get(s, 'og:title'):
                    s = set_tag(s, 'og:title', t)
            if len(t) > 70 and t.endswith(' — карта и что посмотреть'):
                t2 = t[:-len(' — карта и что посмотреть')] + ': карта'
                if len(t2) > 70:
                    t2 = t[:-len(' — карта и что посмотреть')]
                s = set_tag(s, 'title', t2)
                if get(s, 'og:title'):
                    s = set_tag(s, 'og:title', t2)
        if f in OG:
            s = og_image(s, OG[f])
        elif f.startswith('reyting/'):
            s = og_image(s, 'reyting')
        elif f.startswith('parks/'):
            s = og_image(s, 'parks')
        elif f.startswith('zagorod/'):
            slug = f.split('/')[1] if f.count('/') == 2 else 'zagorod'
            cand = 'zagorod-' + slug if slug != 'zagorod' else 'zagorod'
            s = og_image(s, cand if os.path.exists(f'assets/og/{cand}.jpg') else ('zagorod' if os.path.exists('assets/og/zagorod.jpg') else 'home'))
        s = search_landing(s, f)
        s = ensure_schema(s, f)
        if s != s0:
            open(f, 'w', encoding='utf-8').write(s)
            changed += 1
    print('seo_fix: изменено страниц', changed)


if __name__ == '__main__':
    main()
