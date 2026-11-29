"""Apply the reviewed industrial source list to the Atlas and ecology map."""
import json
import math

from shapely.affinity import scale
from shapely.geometry import Point, shape

from district_environment import ROOT, read_constant


def load_policy():
    return json.loads((ROOT / "tools/data/eco_industry.json").read_text(encoding="utf-8"))


def revise(data, policy):
    weights = policy["weights"]
    excluded = policy["excluded"]
    changes = []
    additions = {source["n"]: source for source in policy["additions"]}
    known = {source["n"] for source in data["sources"]}
    data["sources"].extend(source.copy() for name, source in additions.items() if name not in known)
    for source in data["sources"]:
        name = source["n"]
        if name not in weights:
            raise ValueError(f"Missing score weight for {name}")
        if name in excluded:
            source["scoreExcluded"] = excluded[name]
        else:
            source.pop("scoreExcluded", None)
        if name in policy["descriptions"]:
            source["d"] = policy["descriptions"][name]
    for feature in data["features"]:
        p = feature["properties"]
        candidates = [row for row in p["s"] + p.get("sExcluded", []) if row[1] not in additions]
        for source in additions.values():
            longitude_scale = 111.32 * math.cos(math.radians(source["lat"]))
            region = scale(shape(feature["geometry"]), xfact=longitude_scale, yfact=111.32, origin=(0, 0))
            location = Point(source["lon"] * longitude_scale, source["lat"] * 111.32)
            distance = region.distance(location)
            if distance <= policy["distance_cutoff_km"]:
                candidates.append([source["t"], source["n"], round(distance, 1)])
        candidates.sort(key=lambda row: row[2])
        active = [row for row in candidates if row[1] not in excluded]
        removed = [row for row in candidates if row[1] in excluded]
        p["s"] = active
        if removed:
            p["sExcluded"] = removed
        else:
            p.pop("sExcluded", None)
        penalty = min(policy["cap"], sum(
            weights[name] * (1 - distance / policy["falloff_km"])
            for _, name, distance in active if distance <= policy["distance_cutoff_km"]
        ))
        # The published totals already contain rounding. Keep them when the
        # displayed industrial component is identical to the prior version.
        displayed = round(penalty, 1)
        if p["pb"] == displayed:
            continue
        old = p["i"]
        p["pb"] = displayed
        raw = .6 * p["a"] + .4 * p["b"] + penalty + p["rb"] + p["tb"] + p["wb"]
        p["raw"] = round(raw, 1)
        p["i"] = round(raw if raw <= 8 else 8 + 2 * (1 - math.exp(-(raw - 8) / 2.5)), 1)
        if p["i"] != old:
            changes.append((p["n"], old, p["i"]))
    return changes


def write_atlas():
    policy = load_policy()
    results = []
    for name in ("assets/atlas.js", "ecology.html"):
        path = ROOT / name
        text, data, (start, end) = read_constant(path, "DATA")
        changes = revise(data, policy)
        results.append(changes)
        serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        updated = text[:start] + serialized + text[end:]
        if updated != text:
            path.write_text(updated, encoding="utf-8", newline="\n")
    if results[0] != results[1]:
        raise ValueError("The two published ecology datasets disagree")
    for name, old, new in results[0]:
        print(f"{name}: {old:.1f} → {new:.1f}")
    print("Изменились баллы районов:", len(results[0]))


if __name__ == "__main__":
    write_atlas()
