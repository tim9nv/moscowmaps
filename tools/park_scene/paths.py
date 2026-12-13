"""Extract walkable ways for 3D park scenes, without changing original park maps.
python tools/park_scene/paths.py moscow.osm.pbf
"""
from pathlib import Path
import math,sys,json,osmium,re
from collections import defaultdict, Counter
from shapely import Polygon,LineString,STRtree,union_all
from build import geometry,parks,here
types={'footway','path','pedestrian','steps','track','cycleway','bridleway'}
paved={'asphalt','concrete','concrete:plates','paving_stones','sett','paved','cobblestone','rubber','concrete:lanes'}
natural={'earth','ground','unpaved','dirt','sand','mud','grass','fine_gravel','gravel','compacted','woodchips','pebblestone'}
shapes=[union_all([Polygon(r).buffer(0) for r in geometry[p['id']]['b'] if len(r)>2]) for p in parks]
tree=STRtree(shapes)
trails=defaultdict(lambda:defaultdict(list))
def lines(geom):
    if geom.geom_type=='LineString':yield geom
    elif hasattr(geom,'geoms'):
        for part in geom.geoms:yield from lines(part)
class Extract(osmium.SimpleHandler):
    def way(self,w):
        t=w.tags; k=t.get('highway')
        if k not in types or t.get('area')=='yes' or t.get('indoor')=='yes' or t.get('foot') in ('no','private','use_sidepath') or t.get('access') in ('private','no','customers','permit','military') or t.get('construction'):return
        if k in ('cycleway','track','bridleway') and t.get('foot') not in ('yes','designated','permissive'):return
        if len(w.nodes)<2 or not all(n.location.valid() for n in w.nodes):return
        route=LineString([(n.lon,n.lat) for n in w.nodes])
        surface=t.get('surface')
        width=t.get('width','')
        wide=bool(re.fullmatch(r'\d+(?:\.\d+)?',width)) and float(width)>=3
        kind=('steps' if k=='steps' else 'boardwalk' if surface=='wood' or t.get('bridge')=='boardwalk' else 'avenue' if k=='pedestrian' or wide and surface in paved else 'unpaved' if surface in natural else 'paved' if surface in paved else 'unknown')
        for idx in tree.query(route,predicate='intersects'):
            park=parks[idx];lng,lat=park['center'];factor=111320*math.cos(math.radians(lat))
            for part in lines(route.intersection(shapes[idx])):
                points=[[round((x-lng)*factor,1),round((lat-y)*111250,1)] for x,y in part.coords]
                if len(points)>1 and LineString(points).length>.3:trails[park['id']][kind].append(points)
Extract().apply_file(sys.argv[1],locations=True,idx='flex_mem')
selected={}
for p in parks:
    uid=p['id']
    total=sum(LineString(l).length for ls in trails[uid].values() for l in ls)
    old=sum(LineString([(x*62600,y*111250) for y,x in l]).length for ls in geometry[uid]['t'].values() for l in ls if len(l)>1)
    if total>0 and total>=old*.85:selected[uid]=trails[uid]
print('Refreshed parks:',len(selected),'Otradnoe:',{k:len(v)for k,v in selected.get('134',{}).items()})
(here/'park-paths.json').write_text(json.dumps(selected,ensure_ascii=False,separators=(',',':')),encoding='utf8')
