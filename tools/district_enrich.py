"""Idempotent enrichment of the 125 district pages:
1. 6-axis District Rose radar + postcard PNG button (<!--DIST-RADAR-->) placed right after <!--LIFE-SCORE-END-->.
2. Residential building age histogram (<!--DIST-AGE-BAR-->) and source date from tools/data/house_age.json
   with link to house-map.html?district=<slug>.
3. Cheaper similar districts block (<!--DIST-ALT-CHEAPER-->) from assets/compare-data.json.
"""
import html
import json
import math
import re
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AGE_FILE = ROOT / "tools/data/house_age.json"
CMP_FILE = ROOT / "assets/compare-data.json"
ANCHORS = ("<section><h2>Соседние районы</h2>", '<section class="relief">')
RADAR_ANCHOR = "<!--LIFE-SCORE-END-->"

AXES = [
    ("tr", "Метро", lambda p: p.get("tr")),
    ("eco", "Экология", lambda p: p.get("eco")),
    ("soc", "Школы", lambda p: p.get("soc")),
    ("green", "Парки", lambda p: p.get("green")),
    ("quiet", "Тишина", lambda p: p.get("quiet")),
    ("life_sp", "Жизнь и спорт", lambda p: ((p["live"] + p["sport"]) / 2) if (p.get("live") is not None and p.get("sport") is not None) else None),
]


def fmt1(v):
    return "—" if v is None else f"{float(v):.1f}".replace(".", ",")


def fmt_int(v):
    return f"{int(v):,}".replace(",", "\u00a0")


def strip_block(text: str, key: str) -> str:
    return re.sub(rf"<!--{key}-->.*?<!--{key}-END-->", "", text, flags=re.S)


def compute_medians(districts: dict) -> dict[str, float]:
    med = {}
    for key, _, getter in AXES:
        vals = []
        for info in districts.values():
            v = getter(info.get("p") or {})
            if v is not None:
                vals.append(float(v))
        med[key] = round(statistics.median(vals), 2) if vals else 5.0
    return med


def radar_points(vals: list[float], cx: float, cy: float, radius: float) -> str:
    pts = []
    n = len(vals)
    for i, v in enumerate(vals):
        ang = -math.pi / 2 + i * (2 * math.pi / n)
        r = radius * max(0.0, min(1.0, float(v) / 10.0))
        pts.append(f"{cx + r * math.cos(ang):.1f},{cy + r * math.sin(ang):.1f}")
    return " ".join(pts)


def build_radar_section(slug: str, cur: dict | None, medians: dict[str, float]) -> str:
    if not cur:
        return ""
    p = cur.get("p") or {}
    axis_vals = []
    for key, label, getter in AXES:
        v = getter(p)
        axis_vals.append((key, label, float(v) if v is not None else 0.0, v is not None))

    if not any(ok for _, _, _, ok in axis_vals):
        return ""

    cx, cy, r_max = 150.0, 128.0, 82.0
    rings = []
    for lv in (2, 4, 6, 8, 10):
        pts = radar_points([lv] * 6, cx, cy, r_max)
        rings.append(f'<polygon points="{pts}" class="rd-ring"/>')

    spokes = []
    lbls = []
    for i, (_, label, v, ok) in enumerate(axis_vals):
        ang = -math.pi / 2 + i * (2 * math.pi / 6)
        x2 = cx + r_max * math.cos(ang)
        y2 = cy + r_max * math.sin(ang)
        spokes.append(f'<line x1="{cx:.1f}" y1="{cy:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" class="rd-spoke"/>')
        lx = cx + (r_max + 20) * math.cos(ang)
        ly = cy + (r_max + 15) * math.sin(ang)
        anchor = "middle" if abs(math.cos(ang)) < 0.25 else ("start" if math.cos(ang) > 0 else "end")
        lbls.append(
            f'<text x="{lx:.1f}" y="{ly:.1f}" text-anchor="{anchor}" dominant-baseline="middle" class="rd-lbl">'
            f'{html.escape(label)} {fmt1(v) if ok else "—"}</text>'
        )

    med_pts = radar_points([medians[k] for k, _, _ in AXES], cx, cy, r_max)
    dist_pts = radar_points([v for _, _, v, _ in axis_vals], cx, cy, r_max)

    valid_pairs = [(label, v) for _, label, v, ok in axis_vals if ok]
    valid_pairs.sort(key=lambda t: t[1], reverse=True)
    if len(valid_pairs) >= 3:
        strong = f"{valid_pairs[0][0]} ({fmt1(valid_pairs[0][1])}) и {valid_pairs[1][0].lower()} ({fmt1(valid_pairs[1][1])})"
        weak = f"{valid_pairs[-1][0].lower()} ({fmt1(valid_pairs[-1][1])})"
        profile_txt = f"Сильные стороны: {strong}; зона роста — {weak}."
    else:
        profile_txt = f"Балл для жизни: {fmt1(cur.get('v'))} из 10."

    svg_html = (
        f'<svg class="radar-svg" viewBox="-26 0 352 256" role="img" '
        f'aria-label="Роза показателей района {html.escape(cur["n"])}">'
        f'{"".join(rings)}{"".join(spokes)}'
        f'<polygon points="{med_pts}" class="rd-med"/>'
        f'<polygon points="{dist_pts}" class="rd-poly"/>'
        f'{"".join(lbls)}</svg>'
    )

    return (
        '<!--DIST-RADAR--><section class="dist-radar" aria-label="Роза показателей района">'
        '<div class="radar-grid">'
        f'<div class="radar-box">{svg_html}</div>'
        '<div class="radar-info">'
        '<h2>Роза района</h2>'
        f'<p class="radar-prof">{html.escape(profile_txt)}</p>'
        '<p class="small radar-leg"><span class="rd-sw-d"></span>район · <span class="rd-sw-m"></span>медиана Москвы</p>'
        f'<div class="radar-actions"><button type="button" class="postcard-btn" data-postcard-slug="{html.escape(slug)}">↓ Скачать открытку PNG</button></div>'
        '</div></div></section><!--DIST-RADAR-END-->'
    )


def build_age_section(slug: str, age_bins: list[str], rec: dict | None, source_date: str) -> str:
    if not rec or not rec.get("all"):
        return ""
    total = int(rec.get("all", 0))
    dated = int(rec.get("dated", 0))
    bins = [int(x) for x in rec.get("bins", [0] * len(age_bins))]
    cov_pct = round(100 * dated / total) if total else 0

    rows_html = []
    if dated > 0:
        peak = max(bins) if bins else 0
        peak_idx = bins.index(peak) if peak > 0 else -1
        for i, label in enumerate(age_bins):
            cnt = bins[i] if i < len(bins) else 0
            pct = round(100 * cnt / dated)
            w = round(100 * cnt / peak, 1) if peak > 0 else 0
            is_top = " is-top" if i == peak_idx else ""
            rows_html.append(
                f'<div class="age-row{is_top}">'
                f'<span class="age-lbl">{html.escape(label)}</span>'
                f'<span class="age-track"><span class="age-fill" style="width:{w}%"></span></span>'
                f'<span class="age-val">{fmt_int(cnt)} <em>({pct}%)</em></span>'
                f"</div>"
            )
        peak_label = age_bins[peak_idx] if peak_idx >= 0 else ""
        summary = (
            f"Известен год постройки у <b>{fmt_int(dated)}</b> из <b>{fmt_int(total)}</b> "
            f"жилых домов ({cov_pct}% · OpenStreetMap, {'.'.join(reversed(source_date.split('-')))})."
        )
        if cov_pct < 50:
            summary += " Год указан меньше чем у половины домов — картина неполная."
        elif peak_label:
            summary += f" Чаще всего встречаются дома эпохи <b>{html.escape(peak_label)}</b>."
    else:
        summary = (
            f"В OpenStreetMap учтено {fmt_int(total)} жилых домов, но годы постройки пока не заполнены."
        )

    return (
        '<!--DIST-AGE-BAR--><section class="dist-age">'
        "<h2>Возраст жилых домов</h2>"
        f'<p class="small">{summary}</p>'
        + (f'<div class="age-bars">{"".join(rows_html)}</div>' if rows_html else "")
        + f'<p class="age-actions"><a class="golink" href="../../house-map.html?district={html.escape(slug)}">Смотреть дома района на карте →</a></p>'
        "</section><!--DIST-AGE-BAR-END-->"
    )


def build_alt_section(slug: str, districts: dict) -> str:
    cur = districts.get(slug)
    if not cur:
        return ""
    cur_hp = cur.get("hp")
    cur_v = cur.get("v")
    if not cur_hp or cur_v is None:
        return ""

    cands = []
    for o_slug, info in districts.items():
        if o_slug == slug:
            continue
        hp = info.get("hp")
        v = info.get("v")
        if not hp or v is None:
            continue
        drop = (cur_hp - hp) / cur_hp
        if 0.12 <= drop <= 0.32 and v >= cur_v - 0.5:
            cands.append((o_slug, info, drop))

    cands.sort(key=lambda t: (-t[1]["v"], abs(t[2] - 0.20), -abs(t[1].get("rk", 999))))
    heading = "Похожие районы дешевле на 15–25%"
    note = f"Балл для жизни сопоставим с районом «{cur['n']}» ({fmt1(cur_v)}), а медианная цена квадратного метра заметно ниже (~{cur_hp} тыс. ₽/м² здесь)."

    if not cands:
        for o_slug, info in districts.items():
            if o_slug == slug:
                continue
            hp = info.get("hp")
            v = info.get("v")
            if not hp or v is None:
                continue
            diff = (cur_hp - hp) / cur_hp
            if -0.12 <= diff <= 0.12 and v >= cur_v + 0.1:
                cands.append((o_slug, info, diff))
        cands.sort(key=lambda t: (-t[1]["v"], abs(t[2])))
        if not cands:
            return ""
        heading = "Близкие по цене с более высоким баллом"
        note = f"Сопоставимый бюджет на квадратный метр (~{cur_hp} тыс. ₽/м² здесь), но выше итоговый балл для жизни."

    cards = []
    for o_slug, info, diff in cands[:3]:
        pct = round(diff * 100)
        diff_badge = f"−{pct}%" if pct > 0 else (f"+{abs(pct)}%" if pct < 0 else "≈ та же цена")
        tc = f" · {info['tc']} мин" if info.get("tc") else ""
        cards.append(
            f'<div class="alt-card">'
            f'<div class="alt-top"><a href="../{html.escape(o_slug)}/">{html.escape(info["n"])}</a>'
            f'<button type="button" class="cmp-toggle" data-compare="{html.escape(o_slug)}" data-compare-label="icon" aria-label="Сравнить район {html.escape(info["n"])}">⇄</button></div>'
            f'<div class="alt-meta">{html.escape(info["o"])}{tc}</div>'
            f'<div class="alt-nums"><b>~{info["hp"]} тыс. ₽/м²</b><span>{diff_badge}</span><em>балл {fmt1(info["v"])}</em></div>'
            f"</div>"
        )

    return (
        '<!--DIST-ALT-CHEAPER--><section class="dist-alt">'
        f"<h2>{heading}</h2>"
        f'<p class="small">{html.escape(note)}</p>'
        f'<div class="alt-grid">{"".join(cards)}</div>'
        "</section><!--DIST-ALT-CHEAPER-END-->"
    )


def main():
    age_data = json.loads(AGE_FILE.read_text(encoding="utf-8"))
    cmp_data = json.loads(CMP_FILE.read_text(encoding="utf-8"))
    age_bins = age_data["bins"]
    age_districts = age_data["districts"]
    cmp_districts = cmp_data["districts"]
    medians = compute_medians(cmp_districts)

    pages = sorted((ROOT / "rayon").glob("*/index.html"))
    changed = 0
    for p in pages:
        slug = p.parent.name
        orig = p.read_text(encoding="utf-8")
        anchor = next((a for a in ANCHORS if a in orig), None)
        if not anchor or RADAR_ANCHOR not in orig:
            raise RuntimeError(f"Missing anchor in {p}")
        text = strip_block(orig, "DIST-RADAR")
        text = strip_block(text, "DIST-AGE-BAR")
        text = strip_block(text, "DIST-ALT-CHEAPER")
        radar_html = build_radar_section(slug, cmp_districts.get(slug), medians)
        text = text.replace(RADAR_ANCHOR, RADAR_ANCHOR + radar_html, 1)
        add = build_age_section(slug, age_bins, age_districts.get(slug), age_data["date"]) + build_alt_section(slug, cmp_districts)
        text = text.replace(anchor, add + anchor, 1)
        if text != orig:
            p.write_text(text, encoding="utf-8", newline="\n")
            changed += 1
    print(f"district_enrich: проверено {len(pages)}, обновлено {changed}")


if __name__ == "__main__":
    main()
