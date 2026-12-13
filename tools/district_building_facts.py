"""Match OpenStreetMap heights and GIS ZhKH years to the existing district footprints.
Inputs: dated Moscow OSM .pbf and Moscow worksheet from https://tochno.st/datasets/gisgkh.
Dependencies: osmium, shapely. Outputs reviewed separately before inclusion in 3D.
"""
from pathlib import Path
import json,re,sys,zipfile,xml.etree.ElementTree as ET
from collections import defaultdict, Counter
import osmium
from shapely.geometry import Point,Polygon
from reconcile_house_years import address_key
from house_years import outline_fingerprint
from build_otradnoe_view import decode,identify,read,a
def gisrows(file):
    with zipfile.ZipFile(file) as z, z.open('xl/worksheets/sheet1.xml') as sheet:
        for _,row in ET.iterparse(sheet):
            if not row.tag.endswith('}row'):continue
            yield {re.sub('[0-9]','',c.get('r')):''.join(c.itertext()).strip() for c in row}
            row.clear()
def gis(file):
    by_key=defaultdict(list)
    for d in gisrows(file):
        m=re.fullmatch(r'г Москва, ([^,]+), д\. (.+)',d.get('A',''))
        if not m:continue
        street,num=m.groups()
        key=address_key(street.replace('пр-кт ','проспект ').replace('пр-д ','проезд '),num)
        if key and d.get('Q')=='Эксплуатация':by_key[key].append(d)
    return {k:v[0] for k,v in by_key.items() if len(v)==1 and v[0].get('J')=='Точные координаты'}
def number(t):
    m=re.fullmatch(r'(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|м)?',str(t).strip())
    return float(m[1].replace(',','.')) if m else None
def dates(d):
    return {int(v[:4]) for k,v in d.items() if k in ('start_date','building:start_date','year_of_construction','year_built','building:year_built') and re.fullmatch(r'(?:1[6-9]\d\d|20[012]\d)(?:-\d\d(?:-\d\d)?)?',v) and int(v[:4])<=2026}
def close(a,b):
    return all(any(abs(x-u)<=1 and abs(y-v)<=1 for u,v in b)for x,y in a)
def facts(pbf):
    data={}
    class Extract(osmium.SimpleHandler):
        def area(self,obj):
            t=obj.tags
            if t.get('building') in (None,'construction','proposed','ruins','roof','wall','bridge','carport','fake_ruins','shelter','no'):return
            if not any(k in t for k in ('height','building:height','roof:shape','start_date','building:start_date','year_of_construction','year_built','building:year_built')):return
            rings=[list(dict.fromkeys((round(n.lon*1e5),round(n.lat*1e5)) for n in r))for r in obj.outer_rings()]
            if len(rings)==1:data[str(obj.id)]=[dict(t),rings[0]]
    Extract().apply_file(pbf,locations=True,idx='flex_mem')
    return data
def collect(src,g,output):
    points=defaultdict(set)
    for uid,(_,r) in src.items():
        for pt in r:points[tuple(pt)].add(uid)
    records={};mapping=defaultdict(set);seen=set();counts=Counter()
    for path in sorted((a/'dmap').glob('*.json')):
        d=read('dmap/'+path.name)
        for v,f,y,res,*_ in d['b']:
            if not res and not v:continue
            r=decode(v,*[round(u*1e5) for u in d['o']])
            x,y0=r[0]
            ids=set().union(*(points.get((x+i,y0+j),()) for i in (-1,0,1) for j in (-1,0,1)))
            if not ids and (not res or y):continue
            ring=[(x/1e5,y1/1e5) for x,y1 in r]
            key=outline_fingerprint(ring)
            if key in seen:continue
            seen.add(key)
            exact=[i for i in ids if close(r,src[i][1]) and close(src[i][1],r)]
            match={}
            tagyear=set()
            if len(exact)==1:
                uid=exact[0]
                tags=src[uid][0]
                if tags.get('roof:shape') in ('gabled','hipped','pyramidal'):
                    match.update(osm=uid,roof=tags['roof:shape'])
                    counts['roof']+=1
                metres=number(tags.get('height') or tags.get('building:height'))
                if metres:
                    if 2<=metres<=550 and (not f or 2.25<=metres/f<=(10 if f<4 else 6)) and not re.search('estimate|levels|approx',tags.get('source:height',''),re.I):
                        match.update(osm=uid,m=metres)
                        counts['heights-res' if res else 'heights-other']+=1
                    else:counts['rejected-height']+=1
                tagyear=dates(tags)
            if res and not y:
                poly=Polygon(ring)
                pt=poly.representative_point()
                from math import floor,asinh,tan,radians,pi
                cell=f'{floor((pt.x+180)/360*32768)}-{floor((1-asinh(tan(radians(pt.y)))/pi)/2*32768)}'
                row=identify(cell,r)
                if row and row[2] and row[2]<=2026:
                    match.update(year=row[2],id=row[0],cell=cell,atlas=row[4] or 0)
                    counts['atlas']+=1
                elif row and not row[2] and len(row[5])==1:
                    addr=row[5][0]
                    record=g.get(address_key(*addr[:2]))
                    if record:
                        counts['registry']+=1
                        yr=record.get('S','')
                        if re.fullmatch(r'\d{4}',yr) and 1700<=int(yr)<=2026 and record.get('O') and record.get('H') and record.get('I'):
                            p=Point(float(record['I']),float(record['H']))
                            if poly.covers(p) and (not tagyear or tagyear=={int(yr)}) and (not record.get('R') or abs(int(record['R'])-int(yr))<=2):
                                match.update(year=int(yr),gis=record['O'],id=row[0],cell=cell,address=addr[:2])
                                mapping[record['O']].add(key)
                    if not record and len(exact)==1 and exact[0]==row[0] and len(tagyear)==1 and tags.get('building') in ('house','residential','apartments','dormitory','detached','terrace','semidetached_house'):
                        match.update(year=next(iter(tagyear)),osm=exact[0],id=row[0],cell=cell,address=addr[:2])
            if match:records[key]=match
    for keys in mapping.values():
        if len(keys)>1:
            for k in keys:
                for field in ('year','gis','id','cell','address'):records[k].pop(field,None)
    checked={'673526644':(354.2,363),'74892080':(213.3,1603),'40501485':(308.9,485),'105858736':(338.8,265),'105858754':(238.7,1017)}
    for rec in records.values():
        if rec.get('osm') in checked and 'm' in rec:
            rec['m'],rec['ctbuh']=checked[rec['osm']]
    # Once synced, existing dates no longer appear in the "missing" queue.
    # Preserve their attribution by footprint, including manual checks.
    original=Path(__file__).parent/'data/district_year_sources.json'
    if original.exists():
        for key,rec in json.loads(original.read_bytes()).items():
            existing=records.setdefault(key,{})
            if existing.get('year',rec['year'])!=rec['year']:
                raise ValueError(f'Check conflicting dates for {key}')
            existing.update(rec)
    records={k:v for k,v in records.items() if v}
    print(counts,'years',sum('year'in v for v in records.values()),'gis',sum('gis'in v for v in records.values()))
    Path(output).write_text(json.dumps(records,ensure_ascii=False,sort_keys=True,indent=1),encoding='utf8')
if __name__=='__main__':
    collect(facts(sys.argv[1]),gis(sys.argv[2]),sys.argv[3])
