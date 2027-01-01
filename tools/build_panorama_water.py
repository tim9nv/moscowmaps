"""Publish the Atlas hydrography without loading the complete city atlas in a 3D view."""
import json
from pathlib import Path
import re

assets = Path(__file__).resolve().parents[1] / 'assets'


def main():
    source = (assets / 'atlas.js').read_text(encoding='utf-8-sig')
    start = re.search(r'\bWATER_F\s*=\s*', source)
    water, _ = json.JSONDecoder().raw_decode(source[start.end():])
    assert water.get('p') and water.get('l')
    (assets / 'panorama-water.json').write_text(
        json.dumps(water, separators=(',', ':')) + '\n', encoding='utf-8'
    )
    print(len(water['p']), 'water areas,', len(water['l']), 'lines')


if __name__ == '__main__':
    main()
