"""Export an offline review copy of the exact site renderer without analytics."""
import base64
import json
import re
import sys
from pathlib import Path

catalog = Path(__file__).resolve().parents[2] / "parks/catalog"
html = (catalog / "scene.html").read_text(encoding="utf-8").split("<!-- Yandex.Metrika counter -->")[0]
index = json.loads((catalog / "scene/index.json").read_bytes())
layers = {"index": index}
for item in index["parks"]:
    key = item["id"]
    layers[key] = json.loads((catalog / "scene" / (key+".json")).read_bytes())
blob = json.dumps(layers, ensure_ascii=False, separators=(",",":")).replace("<",r"\u003c")
start = html.index("async function readFile(")
end = html.index("function pageAddress(",start)
html = html[:start]+"const offline="+blob+";\nasync function readFile(file){return offline[file]}\n"+html[end:]
html = html.replace('href="./"', 'href="https://www.mskatlas.ru/parks/catalog/"')
html = html.replace(".href='./'", ".href='https://www.mskatlas.ru/parks/catalog/'")
html = html.replace("return '../../zagorod/'", "return 'https://www.mskatlas.ru/zagorod/'")
html = html.replace("return '../'+slug", "return 'https://www.mskatlas.ru/parks/'+slug")
def font(match):
    data = (catalog / match[1]).read_bytes()
    return "url(data:font/woff2;base64,"+base64.b64encode(data).decode()+")"
html = re.sub(r"url\((\.\./\.\./assets/fonts/[^)]+)\)",font,html)
html = html.replace("../../assets/logo.svg?v=2", "data:,")
assert "mc.yandex.ru" not in html and "async function load()" in html
Path(sys.argv[1]).write_text(html+"\n</body></html>",encoding="utf-8")
print("Offline preview:",len(index["parks"]))
