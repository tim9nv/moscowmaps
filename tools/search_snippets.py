"""Apply the editorial search landing-page copy without rebuilding unrelated pages."""
import argparse
from html import escape
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
HOME_TITLE = "Атлас Москвы — карта 125 районов и поиск по адресу"
HOME_DESCRIPTION = ("Найдите район, улицу или дом на карте Москвы. "
                    "Сравните цены на жильё, экологию и транспорт в 125 районах.")
SOLNTSEVO_TITLE = "Солнцево (ЗАО) — экология района, плюсы и минусы"
SOLNTSEVO_DESCRIPTION = ("Экология Солнцева: индекс загрязнения, источники рядом и где посмотреть свежие замеры воздуха. "
                         "Карта района, парки, цены и транспорт.")
SOLNTSEVO_INTRO = (
    '<p class="district-eco-guide">Индекс Атласа помогает сравнить Солнцево с другими районами Москвы. '
    'Для оценки воздуха у конкретного дома найдите ближайшую станцию и дату замера '
    'на <a href="https://mosecom.mos.ru/air-quality/">карте Мосэкомониторинга</a>. '
    'Ниже — источники, учтённые в индексе района.</p>'
)


def replace_required(document, pattern, replacement):
    document, count = re.subn(pattern, lambda _: replacement, document, count=1)
    if not count:
        raise ValueError(f"Page template changed: {pattern}")
    return document


def edit_metadata(document, title, description):
    title = escape(title, quote=True)
    description = escape(description, quote=True)
    for pattern, replacement in (
        (r'<title>[^<]*</title>', f'<title>{title}</title>'),
        (r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{description}">'),
        (r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{title}">'),
        (r'<meta property="og:description" content="[^"]*">', f'<meta property="og:description" content="{description}">'),
    ):
        document = replace_required(document, pattern, replacement)
    return document


def render_home(document):
    document = edit_metadata(document, HOME_TITLE, HOME_DESCRIPTION)
    return replace_required(document, r'<p class="home-lede">[^<]*</p>',
                            '<p class="home-lede">Найдите район, улицу или дом по адресу. '
                            'Переключайте слои карты, чтобы сравнить цены, экологию и транспорт во всех 125 районах Москвы.</p>')


def render_district_search_copy(document, slug):
    if slug != "solntsevo":
        return document
    document = edit_metadata(document, SOLNTSEVO_TITLE, SOLNTSEVO_DESCRIPTION)
    document = re.sub(r'<p class="district-eco-guide">.*?</p>', '', document, count=1)
    return replace_required(document, r'<h2>Экология района Солнцево</h2>',
                            '<h2>Экология района Солнцево</h2>' + SOLNTSEVO_INTRO)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lastmod", required=True, help="Publication date, YYYY-MM-DD")
    date = parser.parse_args().lastmod
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', date):
        parser.error("--lastmod must use YYYY-MM-DD")
    home = ROOT / "index.html"
    district = ROOT / "rayon/solntsevo/index.html"
    sitemap = ROOT / "sitemap.xml"
    xml = sitemap.read_bytes().decode("utf-8")
    for location in ("https://www.mskatlas.ru/", "https://www.mskatlas.ru/rayon/solntsevo/"):
        loc = f"<loc>{location}</loc>"
        xml = replace_required(xml, re.escape(loc) + r'<lastmod>[^<]+</lastmod>', loc + f'<lastmod>{date}</lastmod>')
    updates = {
        home: render_home(home.read_bytes().decode("utf-8")),
        district: render_district_search_copy(district.read_bytes().decode("utf-8"), "solntsevo"),
        sitemap: xml,
    }
    for path, document in updates.items():
        path.write_bytes(document.encode("utf-8"))


if __name__ == "__main__":
    main()
