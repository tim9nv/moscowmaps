"""Synchronise new verified dates into existing layers without replacing nonempty dates."""
from pathlib import Path
import json
from build_otradnoe_view import decode,identify,read,a,facts
from house_years import outline_fingerprint

def write(path,d):
    path.write_bytes(json.dumps(d,ensure_ascii=False,separators=(',',':')).encode())

def sync():
    city={}
    for path in sorted((a/'dmap').glob('*.json')):
        d=json.loads(path.read_bytes())
        changed=False
        for b in d['b']:
            if not b[3]:continue
            r=decode(b[0],*[round(u*1e5) for u in d['o']])
            key=outline_fingerprint((x/1e5,y/1e5) for x,y in r)
            rec=facts.get(key,{})
            if 'year' not in rec:continue
            row=identify(rec['cell'],r)
            if not row or row[0]!=rec['id']:continue
            source=rec.get('atlas') or ('gis' if 'gis' in rec else 'review2026' if 'manual' in rec else 0)
            if not b[2]:
                b[2]=rec['year']
                if source:b[5:]=[source]
                changed=True
            if (rec.get('manual') or rec.get('gis')) and b[2]==rec['year']:
                city[row[0]]=(rec['year'],source,rec['address'])
        if changed:write(path,d)
    for path in sorted((a/'house-map').glob('t*-*.json')):
        d=json.loads(path.read_bytes())
        changed=False
        for row in d:
            if row[0] not in city or row[2]:continue
            y,source,addr=city[row[0]]
            if addr not in row[5]:continue
            row[2],row[4]=y,source
            changed=True
        if changed:write(path,d)
    print('Synced',len(city))
if __name__=='__main__':sync()
