"""Idempotent enrichment of the 125 district pages:
1. Residential building age histogram (<!--DIST-AGE-BAR-->) from tools/data/house_age.json (OSM 2026-12-05)
   with direct link to interactive house map centered on the district (`../../house-map.html?district=<slug>`).
2. Cheaper similar districts block (<!--DIST-ALT-CHEAPER-->) from assets/compare-data.json
   ("Похожие районы дешевле на 15–25%" or fallback "Близкие по цене с более высоким баллом").
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AGE_FILE = ROOT / "tools/data/house_age.json"
CMP_FILE = ROOT / "assets/compare-data.json"
ANCHORS = ("<section><h2>Соседние районы</h2>", '<section class="relief">')


def fmt1(v):
    return "—" if v is None else f"{float(v):.1f}".replace(".", ",")


def fmt_int(v):
    return f"{int(v):,}".replace(",", "\u00a0")


def strip_block(text: str, key: str) -> str:
    return re.sub(rf"<!--{key}-->.*?<!--{key}-END-->", "", text, flags=re.S)


def build_age_section(slug: str, age_bins: list[str], rec: dict | None) -> str:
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
            f"жилых домов ({cov_pct}% · OpenStreetMap, 05.12.2026)."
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

    # 1. Primary: 12-32% cheaper and score >= cur_v - 0.5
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
        # Fallback for affordable districts: similar price (±12%) with higher score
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

    pages = sorted((ROOT / "rayon").glob("*/index.html"))
    changed = 0
    for p in pages:
        slug = p.parent.name
        orig = p.read_text(encoding="utf-8")
        anchor = next((a for a in ANCHORS if a in orig), None)
        if not anchor:
            raise RuntimeError(f"Missing anchor in {p}")
        text = strip_block(orig, "DIST-AGE-BAR")
        text = strip_block(text, "DIST-ALT-CHEAPER")
        add = build_age_section(slug, age_bins, age_districts.get(slug)) + build_alt_section(slug, cmp_districts)
        text = text.replace(anchor, add + anchor, 1)
        if text != orig:
            p.write_text(text, encoding="utf-8", newline="\n")
            changed += 1
    print(f"district_enrich: проверено {len(pages)}, обновлено {changed}")


if __name__ == "__main__":
    main()
