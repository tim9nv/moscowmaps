"""Shared Copernicus relief markup for district pages and targeted rebuilds."""
import json
import math
import re
from html import escape, unescape
from pathlib import Path
from search_snippets import render_district_search_copy

ROOT = Path(__file__).resolve().parents[1]

# Direct links checked against the station directory on 17 December 2026.
AIR_STATIONS = {
    "Капотня": "kapotnya",
    "Люблино": "lyublino",
    "Новокосино": "novokosino",
    "Выхино-Жулебино": "m2-zhulebino",
    "Косино-Ухтомский": "kozhuxovo",
}


def air_note(properties):
    """Keep live station measurements separate from the district index."""
    note = escape(properties.get("t") or "")
    station = AIR_STATIONS.get(properties["n"])
    if station:
        note = (note.rstrip(".") + ". Эти замеры относятся к месту установки станции. "
                f'<a href="https://mosecom.mos.ru/{station}/">Последние измерения Мосэкомониторинга</a>.')
    return f'<p class="small" style="margin-top:10px">{note}</p>' if note else ""


def read_constant(path, name):
    document = path.read_text(encoding="utf-8")
    match = re.search(rf"^const {re.escape(name)}\s*=\s*", document, re.M)
    if match is None:
        raise ValueError(f"Missing {name} in {path}")
    obj, length = json.JSONDecoder().raw_decode(document[match.end():])
    return document, obj, (match.end(), match.end() + length)


RELIEF = read_constant(ROOT / "assets/city-relief.js", "CITY_RELIEF")[1]["stats"]


def js_round(value):
    return math.floor(value + 0.5)


def relief_section(properties, fmt):
    name = properties["n"]
    terrain = RELIEF[name]
    mean, low, high, share = (js_round(terrain[key]) for key in ("h", "hmin", "hmax", "low"))
    cards = [
        f'<div class="stat"><div class="l">Средняя высота поверхности</div><div class="v">{mean} м</div>'
        f'<div class="s">От {low} до {high} м по сетке · {share} % ячеек ниже 135 м</div></div>'
    ]
    notes = ['Высоты над геоидом EGM2008. Copernicus DEM GLO‑30 (2021), сетка Атласа около 110 м. '
             '<a href="../../climate.html#geo-method">Карта высот, точность и методика</a>.']
    climate = properties.get("cl")
    if climate and climate.get("uhi") is not None:
        cards.extend((
            f'<div class="stat"><div class="l">Теплее за год</div><div class="v">+{fmt(climate["uhi"])} °C</div>'
            f'<div class="s">к Подмосковью · ясной зимней ночью до +{fmt(climate["night"])} °C</div></div>',
            f'<div class="stat"><div class="l">Влажность и ветер</div><div class="v">{fmt(76.6+climate["rh"])} %</div>'
            f'<div class="s">ветер {fmt(climate["wind"])} м/с</div></div>',
            f'<div class="stat"><div class="l">Условия для тумана</div><div class="v">{fmt(climate["damp"])}</div>'
            '<div class="s">из 10 по модели Атласа</div></div>',
        ))
        notes.append("Температура, влажность, ветер и условия для тумана — модельные оценки для сравнения районов.")
    return ('<section class="relief"><details><summary><h2>Рельеф и микроклимат</h2></summary>'
            f'<div class="stats">{"".join(cards)}</div><p class="small" style="margin-top:10px">{" ".join(notes)}</p>'
            '</details></section>')


ECO_SECTION = re.compile(r'(<section[^>]*>)<h2>Экология района .*?</section>', re.S)
ECO_TILE = re.compile(r'<div class="tile"><div class="eyebrow">(?:Экология|Индекс загрязнения)[^<]+</div>'
                      r'<div class="big"[^>]*>[^<]+</div><div class="rk">[^<]+</div>'
                      r'<div class="bar"><i[^>]*></i></div></div>')
ECO_FAQ = re.compile(r'<details><summary>Какая экология в районе [^<]+</summary><p>(.*?)</p></details>', re.S)
ECO_LIST = re.compile(r'<li>(?:Экология лучше, чем в большинстве|Слабая экология:|Рядом источники загрязнения:)[^<]+</li>')


def required_replace(pattern, document, replacement):
    updated, count = pattern.subn(lambda _: replacement, document, count=1)
    if count != 1:
        raise ValueError(f"Cannot locate required district markup: {pattern.pattern}")
    return updated


def update_pros_cons(document, generated):
    pattern = re.compile(r'<section class="pc">.*?</section>', re.S)
    section = pattern.search(document)
    candidate = pattern.search(generated)
    if not section or not candidate:
        return document
    fragment = ECO_LIST.sub("", section[0])
    item = ECO_LIST.search(candidate[0])
    if item:
        kind = "pcp" if item[0].startswith("<li>Экология лучше") else "pcm"
        label = "Плюсы" if kind == "pcp" else "Минусы"
        start = f'<div class="{kind}"><h3>{label}</h3><ul>'
        if start in fragment:
            fragment = fragment.replace(start, start + item[0], 1)
        else:
            fragment = fragment.replace("</div></section>", start + item[0] + "</ul></div></div></section>", 1)
    fragment = re.sub(r'<div class="pc[pm]"><h3>[^<]*</h3><ul></ul></div>', "", fragment)
    return required_replace(pattern, document, fragment)


def update_faq_json(document, answer):
    def replace(match):
        data = json.loads(match[1])
        if data.get("@type") != "FAQPage":
            return match[0]
        for question in data["mainEntity"]:
            if question["name"].startswith("Какая экология в районе "):
                question["acceptedAnswer"]["text"] = answer
        return '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=False) + '</script>'
    return re.sub(r'<script type="application/ld\+json">(.*?)</script>', replace, document, flags=re.S)


def refresh_pages(features, eco_rank, page, fmt):
    """Update the affected sections of already styled and edited district pages."""
    for feature in features:
        properties = feature["properties"]
        slug = properties["slug"]
        path = ROOT / "rayon" / slug / "index.html"
        original = path.read_text(encoding="utf-8")
        generated = page(feature)
        output = original
        relief = relief_section(properties, fmt)
        old_relief = re.compile(r'<section class="relief">.*?</section>', re.S)
        if old_relief.search(output):
            output = required_replace(old_relief, output, relief)
        else:
            output = required_replace(re.compile(r'<p class="foot">'), output, relief + '\n<p class="foot">')
        original_eco = ECO_SECTION.search(original)
        eco = ECO_SECTION.search(generated)[0].replace("<section>", original_eco[1], 1)
        stage = re.search(r'<!--STAGE1-ECO-->.*?<!--STAGE1-ECO-END-->', original_eco[0], re.S)
        if stage:
            eco = eco.replace("Итоговый балл", "Индекс загрязнения").replace("</section>", stage[0] + "</section>")
        output = required_replace(ECO_SECTION, output, eco)
        tile = ECO_TILE.search(generated)[0]
        if 'Индекс загрязнения · 10 — хуже' in original:
            tile = tile.replace('Экология · 10 грязно', 'Индекс загрязнения · 10 — хуже')
        output = required_replace(ECO_TILE, output, tile)
        faq = ECO_FAQ.search(generated)[0]
        if stage:
            faq = faq.replace("Экологический балл района", "Индекс загрязнения района")
        output = required_replace(ECO_FAQ, output, faq)
        output = update_faq_json(output, unescape(ECO_FAQ.search(faq)[1]))
        output = update_pros_cons(output, generated)
        rank = eco_rank.index(feature) + 1
        output = re.sub(r'\d+-е место(?= (?:из \d+(?: районов)? )?по чистоте)',
                        f"{rank}-е место", output)
        output = re.sub(r'((?:Экологический балл|Индекс загрязнения) )\d+(?:,\d+)?(?= из 10)',
                        lambda m: m[1] + fmt(properties["i"]), output)
        output = re.sub(r'assets/atlas\.js\?v=[\w-]+', 'assets/atlas.js?v=20261203-tap', output)
        script = '<script src="../../assets/city-relief.js?v=20261123"></script>'
        if script not in output:
            output = output.replace("<script>window.ATLAS_ROOT=", script + "\n<script>window.ATLAS_ROOT=", 1)
        output = render_district_search_copy(output, slug)
        if output != original:
            path.write_text(output, encoding="utf-8", newline="\n")
    print("Синхронизированы карточки рельефа и экологии:", len(features))
