"""Generate offline district pages using only the Atlas house and map layers."""
from pathlib import Path
import math,json,re,html
from collections import defaultdict, Counter
from functools import lru_cache
from shapely.geometry import shape, Polygon
from shapely.ops import unary_union
from shapely.prepared import prep
from house_years import outline_fingerprint
root=Path(__file__).resolve().parents[1]
a=root/'assets'
read=lambda name:json.loads((a/name).read_bytes())
facts=json.loads((root/'tools/data/district_building_facts.json').read_bytes())
raw=(a/'atlas.js').read_text('utf8')
layer=lambda k:json.JSONDecoder().raw_decode(raw.split('const '+k+' =',1)[1].lstrip())[0]
geo=layer('DATA')
metro=layer('METRO')['s']
template=(root/'tools/otradnoe-view.html').read_text('utf8')
courts=json.loads((root/'tools/data/district_courts.json').read_bytes())
out=a/'district-view'
out.mkdir(exist_ok=True)
def decode(v,x=0,y=0):
    out=[]
    for i in range(0,len(v),2):
        x+=v[i]; y+=v[i+1];out.append((x,y))
    return out
@lru_cache(maxsize=180)
def index(cell):
    points=defaultdict(set)
    path=a/f'house-map/t{cell}.json'
    rows=[]
    if path.exists():
        for row in json.loads(path.read_bytes()):
            for poly in row[1]:
                r=set(decode(poly[0]))
                for pt in r:points[pt].add(len(rows))
                rows.append((r,row))
    return points,rows
def identify(cell,r):
    points,rows=index(cell)
    def covers(a,b):
        return all(any(abs(x-u)<=1 and abs(y-v)<=1 for u,v in b) for x,y in a)
    x,y=r[0]
    ids=set().union(*(points.get((x+i,y+j),()) for i in (-1,0,1) for j in (-1,0,1)))
    matches=[rows[i][1] for i in ids if covers(r,rows[i][0]) and covers(rows[i][0],r)]
    return matches[0] if len(matches)==1 else None
district_ids=read('house-map/index.json')['districts']
reviewed=json.loads((root/'tools/data/sun_house_review.json').read_bytes())['matches']
def recover(slug,cell,r,floors,year,key):
    """Reconcile differently simplified footprints, never the nearest address."""
    x,y=map(int,cell.split('-'))
    footprint=Polygon(r).buffer(0)
    if footprint.is_empty:return
    candidates={}
    for i in (-1,0,1):
        for j in (-1,0,1):
            tile=f'{x+i}-{y+j}'
            for vertices,row in index(tile)[1]:
                if row[0] in candidates or district_ids[row[6]][0]!=slug:continue
                if not any(abs(u-r[0][0])<140 and abs(v-r[0][1])<110 for u,v in vertices):continue
                other=unary_union([Polygon(decode(q[0]),[decode(hole) for hole in q[1:]]).buffer(0) for q in row[1]])
                if not footprint.intersects(other):continue
                overlap=footprint.intersection(other).area
                score=overlap/(footprint.area+other.area-overlap)
                candidates[row[0]]=(score,tile,row)
    best=sorted(candidates.values(),reverse=True)
    if not best:return
    score,tile,row=best[0]
    if len(best)>1 and best[1][0]>.4:
        # A combined outline for several sections can accompany a separate section.
        # Keep only a near-exact section of the same address, never its parent.
        if not (score>=.98 and best[1][0]<.55 and row[5] and row[5]==best[1][2][5]
                and floors and floors==row[3] and year and year==row[2]):return
    if year and row[2] and year!=row[2]:return
    if floors and row[3] and abs(floors-row[3])>3:return
    # Allow more generalisation only with matching building attributes.
    if score>=.8 or (score>=.6 and year and year==row[2] and floors and floors==row[3]):
        return tile,row
    check=reviewed.get(slug,{}).get(key)
    if (check and row[0]==check['id'] and score>=.4 and len(row[5])==1
            and ', '.join(row[5][0][:2])==check['address']):
        return tile,row

def outline_id(v):
    # Same integer hash as the district card in atlas.js.
    key=0
    for n in v:key=(key*31+n)&0xffffffff
    return 'district-'+str(key)

def save(path,text):
    content=text.encode('utf8')
    if path.exists() and path.read_bytes()==content:return
    temp=path.with_suffix(path.suffix+'.tmp')
    temp.write_bytes(content)
    temp.replace(path)

def distinct_buildings(buildings):
    """Merge byte-identical residential rings only with compatible attributes."""
    groups=defaultdict(list)
    for i,b in enumerate(buildings):
        if b[3]:groups[tuple(b[0])].append(i)
    skip=set()
    for group in groups.values():
        if len(group)<2:continue
        attributes=[{buildings[i][k] for i in group if buildings[i][k]} for k in (1,2)]
        if any(len(values)>1 for values in attributes):continue
        first=buildings[group[0]].copy()
        for k,values in enumerate(attributes,1):
            if values:first[k]=next(iter(values))
        buildings[group[0]]=first
        skip.update(group[1:])
    return [b for i,b in enumerate(buildings) if i not in skip]

def build(slug,feat):
    name=feat['properties']['n']
    d=read(f'dmap/{slug}.json')
    g=feat['geometry']
    boundary=shape(g)
    if not boundary.is_valid:boundary=boundary.buffer(0)
    inside=prep(boundary)
    polys=[g['coordinates']] if g['type']=='Polygon' else g['coordinates']
    rings=[r for p in polys for r in p]
    ox,oy=d['o']
    scale=111320*math.cos(math.radians(oy))
    def xy(lon,lat):
        return [round((lon-ox)*scale),round((oy-lat)*111320)]
    def local(v):
        return decode(v,round(ox*1e5),round(oy*1e5))
    def project(r):
        return [xy(x/1e5,y/1e5) for x,y in r]
    district=[[xy(*p) for p in r] for r in rings]
    roads=[[k,n,[xy(*p) for p in r]] for k,n,r in read(f'district-streets/{slug}.json')]
    houses=[]
    pending=[]
    buildings=distinct_buildings(d['b'])
    for v,f,y,res,*_ in buildings:
        r=local(v)
        lon,lat=[sum(w)/len(r)/1e5 for w in zip(*r)]
        if res:
            footprint=Polygon([(x/1e5,y/1e5) for x,y in r])
            point=footprint.representative_point()
            lon,lat=point.x,point.y
            if not inside.covers(point):
                res=0
                y=0
        address=uid=cell=''
        if res:
            cell=f'{int((lon+180)/360*32768)}-{int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*32768)}'
            row=identify(cell,r)
            if row:
                uid=row[0]
                if row[5]:address=', '.join(row[5][0][:2])
            else:
                key=outline_id(v)
                match=recover(slug,cell,r,f,y,key)
                if match:pending.append((len(houses),key,*match))
        rec=facts.get(outline_fingerprint((x/1e5,y1/1e5) for x,y1 in r),{})
        item=[project(r),f,y,res,address,uid,cell,round(lat,6),round(lon,6)]
        if rec:
            if res and not y and rec.get('id')==uid and rec.get('year'):item[2]=rec['year']
            item.append({k:rec[k] for k in ('m','osm','roof','ctbuh') if k in rec})
            if res and rec.get('id')==uid and item[2]==rec.get('year'):
                if rec.get('manual'):item[-1]['manual']=rec['manual']
                if rec.get('gis'):item[-1]['gis']=True
        houses.append(item)
    homes=[b for b in houses if b[3]]
    occupied={b[5] for b in homes if b[5]}
    counts=Counter(row[0] for _,_,_,row in pending)
    outlines=Counter(outline_id(b[0]) for b in buildings if b[3])
    aliases={}
    for i,key,tile,row in pending:
        if counts[row[0]]!=1 or row[0] in occupied:continue
        houses[i][5:7]=[row[0],tile]
        if row[5]:houses[i][4]=', '.join(row[5][0][:2])
        if outlines[key]==1:aliases[key]=row[0]
    years=[b[2] for b in homes if b[2]]
    centers=[xy(b[8],b[7]) for b in homes]
    bins=Counter((x//400,y//400) for x,y in centers)
    i,j=max(bins,key=lambda z:sum(bins[(z[0]+u,z[1]+v)] for u in (-1,0,1) for v in (-1,0,1)))
    center=[i*400+200,j*400+200]
    if slug=='otradnoe':center=xy(37.60507,55.86427)
    stations=[[*xy(x,y),n] for x,y,_,t,n,*_ in metro if t=='metro' and abs(x-ox)<.25 and abs(y-oy)<.2]
    obj=dict(lat=round(oy-center[1]/111320,6),lon=round(ox+center[0]/scale,6),edge=district,roads=roads,h=houses,green=[project(local(r)) for r in d['g']],center=center,stations=stations)
    doc=template.replace('ОТРАДНОЕ',html.escape(name.upper())).replace('Отрадное',html.escape(name)).replace('__SLUG__',html.escape(slug)).replace('1952',str(min(years))).replace('2025',str(max(years)))
    doc=doc.replace('/*SUN*/',(root/'tools/district_sun.js').read_text('utf8'))
    doc=doc.replace('/*COURTS*/{}',json.dumps(courts.get(slug,{}),separators=(',',':')))
    doc=doc.replace('/*DATA*/',json.dumps(obj,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c'))
    save(out/(slug+'.html'),doc)
    # Only offer a direct shadow link for a home selectable by its exact map ID.
    ids=sorted(b[5] for b in homes if b[5])
    assert len(ids)==len(set(ids)),slug
    save(out/(slug+'.json'),json.dumps(dict(ids=ids,aliases=aliases),separators=(',',':')))
    if slug=='otradnoe':
        legacy=(doc.replace("'../../')+'nearby-home","'../')+'nearby-home")
                   .replace('../../assets/fonts/','./fonts/')
                   .replace('../district-panorama.js','./district-panorama.js')
                   .replace('../../rayon/','../rayon/')
                   .replace('../../sun.html','../sun.html')
                   .replace('href="../../"','href="../"'))
        save(a/'otradnoe-view.html',legacy)
    return len(homes),len(years),sum(bool(b[4]) for b in homes)
if __name__=='__main__':
    byname={f['properties']['n']:f for f in geo['features']}
    pages={}
    for p in (root/'rayon').glob('*/index.html'):
        title=html.unescape(re.search(r'<h1>Район (.*?)</h1>',p.read_text('utf8'))[1])
        pages[p.parent.name]=byname[title]
    assert len(pages)==len(byname)==125
    stats=[build(slug,f) for slug,f in sorted(pages.items())]
    print('Districts',len(stats),'homes, years, addresses:',[sum(v) for v in zip(*stats)])
