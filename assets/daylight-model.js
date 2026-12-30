import {K0,RAD,toXY,toLonLat,tileOf,decodeHouseMapTile,decodeDistrict,effMetres,ensureCCW,
        sunVector,targetFor,traceSun} from './sun-geometry.js?v=20261230a';

// Work in the same east/south projection as the city map. Never put the
// hypothetical neighbour in a block cache or in a real building's neighbours.
export const unitAt = b => K0 / Math.cos(b.lat*RAD);
export const bearing = f => (Math.round(Math.atan2(f.nx,-f.ny)/RAD)+360)%360;
export function scenario(b,face,floors,gap,offset) {
  const scale=unitAt(b);
  const at=(u,v)=>[face.x+scale*(face.nx*v+face.ny*u),face.y+scale*(face.ny*v-face.nx*u)];
  const c=at(offset,gap+10);
  return {c,lat:b.lat,lon:b.lon,radius:Math.SQRT2*10*scale,f:floors,m:floors*3,id:'model',
    ring:ensureCCW([at(offset-10,gap),at(offset+10,gap),at(offset+10,gap+20),at(offset-10,gap+20)])};
}
function inside([x,y],ring) {
  let yes=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [a,b]=ring[i],[c,d]=ring[j];
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a) yes=!yes;
  }
  return yes;
}
const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
export function overlaps(model,places) {
  for(const p of places){
    if(Math.hypot(model.c[0]-p.c[0],model.c[1]-p.c[1])>model.radius+p.radius) continue;
    if(inside(model.ring[0],p.ring)||inside(p.ring[0],model.ring)) return true;
    for(let i=0;i<4;i++){
      const a=model.ring[i],b=model.ring[(i+1)%4];
      for(let j=0;j<p.ring.length;j++){
        const c=p.ring[j],d=p.ring[(j+1)%p.ring.length];
        if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.min(a[0],b[0])>Math.max(c[0],d[0])||
           Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.min(a[1],b[1])>Math.max(c[1],d[1]))continue;
        if(cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0) return true;
      }
    }
  }
  return false;
}
export function compare(place,face,floors,date,model) {
  const {house,buildings}=place;
  const sun=Array.from({length:144},(_,i)=>sunVector(date,i*10+5,house.lat,house.lon));
  return floors.map(f=>{
    const ref=targetFor(house,face,f,buildings);
    const test=model?targetFor(house,face,f,[...buildings,model]):ref;
    let base=0,total=0;
    const steps=sun.map(v=>{
      if(traceSun(ref,v))return 0;
      base+=10;
      if(model&&traceSun(test,v))return 2;
      total+=10;
      return 1;
    });
    return {f,ref,test,steps,total,base,loss:base-total};
  });
}
const cache=new Map();
export async function readData(file){
  if(!cache.has(file)){
    const promise=fetch('assets/'+file+'.json?v=20261230a').then(r=>{
      if(!r.ok)throw Error('Не удалось загрузить данные. Попробуйте ещё раз.');
      return r.json();
    }).catch(e=>{cache.delete(file);throw e});
    cache.set(file,promise);
    if(cache.size>120)cache.delete(cache.keys().next().value);
  }
  return cache.get(file);
}
export async function loadPlace(cell,id) {
  const [index,heights]=await Promise.all([readData('house-map/index'),readData('sun-heights')]);
  const available=new Set(index.tiles);
  if(!available.has(cell))throw Error('Адрес вне доступной области. Выберите другой дом.');
  const tile=async key=>decodeHouseMapTile(key,await readData('house-map/t'+key),heights);
  const house=(await tile(cell)).find(b=>b.id===id);
  if(!house||!(house.f>=2)||!house.m)throw Error('Для сравнения нужны данные хотя бы о двух этажах. Выберите другой дом.');
  const [slug,district]=index.districts[house.distId]||[];
  const p=unitAt(house)*540+house.radius;
  const [ax,ay]=tileOf(...toLonLat(house.c[0]-p,house.c[1]-p));
  const [bx,by]=tileOf(...toLonLat(house.c[0]+p,house.c[1]+p));
  const files=[];
  for(let i=ax;i<=bx;i++)for(let j=ay;j<=by;j++){
    const key=i+'-'+j;
    if(available.has(key))files.push(tile(key));
  }
  const [tiles,dm,roads]=await Promise.all([Promise.all(files),
    slug?readData('dmap/'+slug).catch(()=>null):null,
    slug?readData('district-streets/'+slug).catch(()=>[]):[]]);
  const near=b=>Math.hypot(b.c[0]-house.c[0],b.c[1]-house.c[1])<p+b.radius;
  const homes=Array.from(new Map(tiles.flat().filter(near).map(b=>[b.id,b])).values());
  const {greens,nonRes}=dm?decodeDistrict(dm,slug):{greens:[],nonRes:[]};
  const rest=nonRes.filter(b=>near(b)&&!homes.some(h=>Math.hypot(b.c[0]-h.c[0],b.c[1]-h.c[1])<14));
  const streets=roads.map(([type,name,coords])=>({type,name,pts:coords.map(c=>toXY(...c))}));
  return {house,buildings:[...homes,...rest],greens,streets,district,partial:!dm,date:index.date};
}
