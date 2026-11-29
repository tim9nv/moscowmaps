"""Build the address-neighbourhood index from the Atlas transport and ecology maps."""
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def constant(path, name):
    text = (ROOT / path).read_text(encoding="utf-8")
    match = re.search(rf"^const {name}\s*=\s*", text, re.M)
    if not match:
        raise ValueError(f"{path}: missing {name}")
    return json.JSONDecoder().raw_decode(text[match.end():])[0]


stations = constant("assets/atlas.js", "METRO")["s"]
ecology = constant("ecology.html", "DATA")["sources"]
index = {"stations": [[lon, lat, kind, name] for lon, lat, _, kind, name in stations],
         "ecology": [{field: site[field] for field in ("n", "t", "lon", "lat")} for site in ecology]}
(ROOT / "assets/nearby-home.json").write_text(
    json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


service_kinds = ("schools", "kindergartens", "clinics")
services = {kind: [] for kind in service_kinds}
dates = set()
for path in sorted((ROOT / "assets/places").glob("*.json")):
    district = json.loads(path.read_text(encoding="utf-8"))
    dates.add(district["date"])
    for kind in service_kinds:
        services[kind].extend(district[kind])
(ROOT / "assets/nearby-services.json").write_text(
    json.dumps({"dates": sorted(dates), **services}, ensure_ascii=False, separators=(",", ":")) + "\n",
    encoding="utf-8")


sitemap = ROOT / "sitemap.xml"
document = sitemap.read_text(encoding="utf-8")
updated = document
for page in ("nearby-home.html", "atlas-map.html"):
    url = "https://www.mskatlas.ru/" + page
    if f"<loc>{url}</loc>" not in updated:
        updated = updated.replace("</urlset>", f"  <url><loc>{url}</loc></url>\n</urlset>")
if updated != document:
    sitemap.write_text(updated, encoding="utf-8", newline="\n")
