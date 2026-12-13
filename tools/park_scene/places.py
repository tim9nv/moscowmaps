"""Supplement scene POIs from the same Moscow OSM .pbf as paths.py."""
import math,json,sys,osmium
from collections import defaultdict
from shapely import Point,Polygon,union_all,STRtree
from build import geometry,parks,here,compile_data
shapes=[union_all([Polygon(r).buffer(0) for r in geometry[p['id']]['b'] if len(r)>2]) for p in parks]
tree=STRtree(shapes)
extras=defaultdict(list)
previous={p['id']:compile_data(p)['p'] for p in parks}
def add(t,location):
    if t.get('access') in ('private','no','customers') or t.get('construction'):return
    k,n=None,None
    if t.get('leisure')=='playground':k,n='play','Детская площадка'
    elif t.get('amenity')=='toilets':k,n='wc','Туалет'
    elif t.get('tourism')=='viewpoint':k,n='view','Смотровая площадка'
    elif t.get('amenity')=='fountain':k,n='sight','Фонтан'
    elif t.get('tourism')=='artwork' and t.get('name'):k='art'
    elif (t.get('historic') in ('memorial','monument') or t.get('tourism') in ('museum','attraction')) and t.get('name'):k='sight'
    if not k:return
    loc=location()
    if not loc or loc.is_empty:return
    for i in tree.query(loc,predicate='within'):
        p=parks[i];uid=p['id'];lng,lat=p['center'];x=round((loc.x-lng)*111320*math.cos(math.radians(lat)),1);y=round((lat-loc.y)*111250,1)
        title=t.get('name') or n
        if any((v[2]==k or title==v[3]) and math.hypot(v[0]-x,v[1]-y)<28 for v in previous[uid]+extras[uid]):continue
        extras[uid].append([x,y,k,title])
class Extract(osmium.SimpleHandler):
    def node(self,n):
        if len(n.tags):add(n.tags,lambda:Point(n.location.lon,n.location.lat))
    def way(self,w):
        if not w.is_closed() or len(w.nodes)<4:return
        add(w.tags,lambda:Polygon([(v.lon,v.lat) for v in w.nodes]).representative_point() if all(v.location.valid() for v in w.nodes) else None)
Extract().apply_file(sys.argv[1],locations=True,idx='flex_mem')
print(len(extras),sum(len(v)for v in extras.values()),extras['134'][:5])
(here/'park-extras.json').write_text(json.dumps(extras,ensure_ascii=False,separators=(',',':')),encoding='utf8')
