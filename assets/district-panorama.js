/* A perspective on the selected house, using the existing district view's
   coordinates, years and stable address ids. No third-party tiles or SDKs. */
(() => {
'use strict';
const assets=new URL('.',document.currentScript.src),version='20261231d';
const url=path=>new URL(path+'?v='+version,assets).href;
const get=s=>document.querySelector(s);
const detail=get('#detail'),inspect=get('#inspect');
if(!detail||!inspect||typeof data==='undefined')return;
const button=document.createElement('button');
button.id='viewHouse';button.type='button';button.textContent='Панорама';
button.setAttribute('aria-label','Панорама дома и окрестностей');
inspect.before(button);
inspect.title='Крупнее на карте';inspect.setAttribute('aria-label',inspect.title);
inspect.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" fill="none" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="M7 10h6M10 7v6M15 15l6 6"/></svg><span>Крупнее</span>';
const style=document.createElement('style');
style.textContent=`
#detail #viewHouse{font-weight:600;background:#ffd86b;border-color:#ffd86b;color:#0b1533}
#detail #viewHouse:hover{background:#ffedab}
#detail #viewHouse:disabled{opacity:.68}
#detail nav :is(a,button)[hidden]{display:none}
#detail #inspect svg{display:none}
#viewProblem{display:block;color:#ffdf92;margin-top:8px;font-size:13px}
#viewProblem[hidden]{display:none}
@media(max-width:520px){
 #detail nav{gap:5px;display:flex}
 #detail nav :is(button,a){justify-content:center;min-height:39px;font:500 15px/1.1 var(--label);padding:4px 8px;white-space:nowrap;flex:1}
 #detail #inspect{flex:0 0 36px;padding:4px}
 #detail #inspect span{display:none}
 #detail #inspect svg{display:inline}
}
@media(max-width:360px){
 #detail{left:6px;right:6px;padding:8px}
 #detail nav{gap:4px}
 #detail nav :is(button,a){padding-inline:4px;font-size:14px}
 #detail #inspect{flex-basis:32px}
 .is-embed h1{font-size:13px}
}
@media(max-width:305px){
 #detail nav{display:grid;grid-template-columns:1fr 1fr}
 #detail #inspect span{display:inline}
 #detail #inspect svg{display:none}
}
#sample{max-height:calc(100% - 14px);overflow-y:auto;overscroll-behavior:contain}
#sample .status{overflow-wrap:anywhere}
@media(max-width:370px){
 #sample{left:4px;right:4px;max-width:none;padding:6px;--target:33px}
 #sample .row{gap:3px}
 #windows{gap:1px;width:40%;font-size:12px}
 #level{gap:2px;max-width:57%}
 #level select{width:75px;flex-shrink:1;padding-inline:1px;font-size:12px}
 #level button{flex:none}
 #sample #clearSun{flex:none}
 #sunPanel input[type=date]{max-width:42%;padding:3px}
 #sunPanel select,#sunPanel button{padding-inline:4px}
 #sunPanel #seasons{min-width:50px}
 #sunPanel .row{gap:3px}
}
@media(max-height:605px) and (max-width:700px){
 #sample{max-height:min(65%,215px);bottom:4px}
 #sample .row:first-child{position:sticky;top:-7px;z-index:3;background:var(--surface)}
 #sample #shadeStatus{font-size:12px}
 #sample #wallHint{font-size:11px;line-height:1.05;margin:3px 0}
 #sunPanel .time-buttons{margin-top:1px}
 #sunPanel{padding:4px 6px}
 #sunPanel button,#sunPanel select,#sunPanel input{min-height:32px}
}
@media(max-height:500px) and (orientation:landscape) and (max-width:690px){
 body:has(#sunPanel:not([hidden])){grid-template-columns:1fr min(46vw,300px)}
 #sample{left:4px;right:4px;max-width:none;padding:6px;--target:33px}
 #sample .row{gap:3px}
 #windows{gap:1px;max-width:42%;font-size:12px}
 #level{gap:2px;max-width:56%}
 #level select{width:72px;flex-shrink:1;padding-inline:0;font-size:12px}
 #level button,#clearSun{flex:none}
 #sunPanel input[type=date]{max-width:42%;padding:2px}
 #sunPanel select,#sunPanel button{padding-inline:3px;white-space:normal}
 #sunPanel #seasons{min-width:45px}
}
`;
document.head.append(style);
const failure=document.createElement('small');
failure.setAttribute('role','status');failure.id='viewProblem';failure.hidden=true;detail.append(failure);
const district=get('header .head-top small').textContent.replace(/\s*·\s*3D\s*$/i,'');
const host=(()=>{
  // A modal in the containing district page uses the full phone display,
  // beyond the small embedded map. Cross-origin embeds remain self-contained.
  try{
    if(window!==parent&&frameElement?.classList.contains('dv-frame')&&parent.location.origin===location.origin)
      return parent.document;
  }catch{}
  return document;
})();
if(host!==document){
  const css=host.createElement('style');
  css.textContent='@media(max-width:590px){.dv-box .dv-frame{height:clamp(530px,72svh,640px)}}';
  host.head.append(css);
  addEventListener('pagehide',()=>css.remove(),{once:true});
}
const pad=(n,min,max)=>Math.min(max,Math.max(min,n));
let resources;
function load(){
  if(resources)return resources;
  const shared=new Promise((ok,fail)=>{
    if(window.AtlasPerspective)return ok();
    const s=document.createElement('script');s.src=url('../parks/catalog/park-perspective.js');
    s.onload=()=>window.AtlasPerspective?ok():fail();s.onerror=()=>{s.remove();fail()};document.head.append(s);
  });
  const appearance=new Promise((ok,fail)=>{
    const css=url('atlas-perspective.css');
    if([...host.styleSheets].some(s=>s.href===css))return ok();
    const link=host.createElement('link');link.rel='stylesheet';link.href=css;
    link.onload=()=>ok();link.onerror=()=>{link.remove();fail()};host.head.append(link);
  });
  const water=location.protocol==='file:'?null:fetch(url('panorama-water.json'),{signal:AbortSignal.timeout?.(4200)})
    .then(r=>r.ok?r.json():null).catch(()=>null);
  resources=Promise.all([shared,appearance,water]);
  return resources;
}
function asBlock(h){
  const [v,f,y,res,address,id]=h;
  const c=h.c,m=metres(h),rad=h.radius;
  const key=Math.abs(Math.round(c[0]*137+c[1]*1237));
  const palette=!res?[0xb3b6b5,0xc5c5b8,0xbdafa6]:
    y>=2000?[0xddd5bb,0xbca99d,0xcfd4d8,0xccbca9]:
    y>0&&y<1960?[0xe5c197,0xe6d5aa,0xe7cdac,0xbb9074]:
    [0xdddbcf,0xd3c8b6,0xc5c9c8,0xdac6af,0xe4dbcd,0xb4aea9];
  return {c,rad,v,f,m,year:y,residential:!!res,address,id,source:h,holes:h.courts,mesh:h.roofMesh,seed:(key%229)/229,roof:h[9]?.roof,
          color:palette[key%palette.length],roofColor:res?0x858786:0x9b9c9b,inside:true};
}
function distance(c,p){return Math.hypot(c[0]-p[0],c[1]-p[1])}
function localWater(water,c){
  if(!water)return {p:[],l:[]};
  const lat0=data.lat+data.center[1]/111320;
  const scale=111320*Math.cos(lat0*Math.PI/180);
  function project([x,y]){return [data.center[0]+(x-data.lon)*scale,data.center[1]-(y-data.lat)*111320]}
  function near(ring){
    const [x,y,a,b]=bounds(ring);
    return x<c[0]+725&&a>c[0]-725&&y<c[1]+725&&b>c[1]-725;
  }
  return {p:water.p.map(r=>r.map(p=>p.map(project))).filter(r=>r.some(near)),
    l:water.l.map(([k,a])=>[k,a.map(project)]).filter(r=>near(r[1]))};
}
function contains([x,y],v){
  let inside=false;
  for(let i=0,j=v.length-1;i<v.length;j=i++){
    const [a,b]=v[i],[l,t]=v[j];
    if((b>y)!==(t>y)&&x<(l-a)*(y-b)/(t-b)+a)inside=!inside;
  }
  return inside;
}
// Choose a view of the broad facade. For each tested bearing, compare
// the house silhouette with the projected height of closer buildings.
function opening(home,blocks){
  const R=Math.max(9,home.rad),H=home.m||4;
  const neighbours=blocks.filter(b=>b!==home&&distance(home.c,b.c)<Math.max(290,R*3.4)+b.rad);
  let best={score:-Infinity,turn:0,tilt:1};
  for(let i=0;i<36;i++){
    const turn=i*Math.PI/18,s=Math.sin(turn),c=Math.cos(turn);
    const relative=([x,y])=>[(x-home.c[0])*c-(y-home.c[1])*s,(x-home.c[0])*s+(y-home.c[1])*c];
    const [l,back,r,front]=bounds(home.v.map(relative));
    const dx=Math.max(1,r-l),dz=front-back;
    const visibility=[];
    for(const b of neighbours){
      const [x,y]=relative(b.c);
      if(y+b.rad<0||x+b.rad<l||x-b.rad>r)continue;
      const [a,u,z,d]=bounds(b.v.map(relative));
      if(d<0||z<l||a>r)continue;
      visibility.push([Math.min(1,(Math.min(z,r)-Math.max(a,l))/dx),Math.max(1,u),b.m||3.6]);
    }
    for(const tilt of [64,54,44,34]){
      const slope=1/Math.tan(tilt*Math.PI/180);
      let score=dx/(2*R)+.17*dz/(2*R)+Math.min(.11,dz/dx*.32)+.078*(s*.34+c)-Math.abs(60-tilt)*.009;
      for(const [coverage,d,m] of visibility){
        score-=coverage*pad((m-d*slope)/H,0,1.3)*2.9;
      }
      if(score>best.score)best={score,turn,tilt:tilt*Math.PI/180};
    }
  }
  return best;
}
const cameras=new WeakMap();
window.atlasHouseCamera=h=>{
  if(cameras.has(h))return cameras.get(h);
  const view=opening(asBlock(h),data.h.filter(o=>o!==h&&distance(h.c,o.c)<Math.max(300,h.radius*3.4)+o.radius).map(asBlock));
  cameras.set(h,view);return view;
};
// Only the tiles intersecting this 1024 m scene are requested. These local
// OSM shapes do not change the street hierarchy on the overview or routing.
const groundCache=new Map();
async function groundTile(name){
  if(groundCache.has(name))return groundCache.get(name);
  if(groundCache.size>12)groundCache.delete(groundCache.keys().next().value);
  const pending=fetch(url('panorama-ground/'+name+'.json'),{signal:AbortSignal.timeout?.(4200)})
    .then(r=>r.ok?r.json():null).catch(()=>null);
  groundCache.set(name,pending);
  const result=await pending;
  if(!result)groundCache.delete(name);
  return result;
}
async function terrainAt(h){
  if(location.protocol==='file:')return {};
  const meta=await groundTile('index');
  if(!meta)return {};
  const {width:w,height:t,scale:s}=meta;
  const [u,v]=data.center;
  const mx=111320*Math.cos((data.lat+v/111320)*Math.PI/180);
  const x=data.lon+(h.c[0]-u)/mx,y=data.lat-(h.c[1]-v)/111320;
  const requests=[];
  for(let i=Math.floor((x-530/mx)*s/w);i<=Math.floor((x+530/mx)*s/w);i++){
    for(let j=Math.floor((y-530/111320)*s/t);j<=Math.floor((y+530/111320)*s/t);j++){
      const name=i+'-'+j;
      if(name in meta.tiles)requests.push(groundTile(name).then(d=>[i*w,j*t,d]));
    }
  }
  const result={},seen=new Set();
  for(const [a,b,tile] of await Promise.all(requests)){
    if(!tile)continue;
    for(const [kind,rows] of Object.entries(tile)){
      const list=result[kind]||(result[kind]=[]);
      for(const row of rows){
        let X=a,Y=b,j=0;
        function read(){
          let value=0,shift=0,k;
          do{k=row.charCodeAt(j++)-63;value|=(k&31)<<shift;shift+=5}while(k>=32);
          return (value>>>1)^-(value&1);
        }
        let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,key;
        const line=[];
        while(j<row.length){
          X+=read();Y+=read();
          if(!key)key=kind+X+':'+Y+row.slice(j);
          const px=u+(X/s-data.lon)*mx,py=v+(data.lat-Y/s)*111320;
          line.push([px,py]);
          left=Math.min(left,px);right=Math.max(right,px);top=Math.min(top,py);bottom=Math.max(bottom,py);
        }
        if(seen.has(key)||left>h.c[0]+522||right<h.c[0]-522||top>h.c[1]+522||bottom<h.c[1]-522)continue;
        seen.add(key);list.push(line);
      }
    }
  }
  return result;
}
function landscape(home,blocks,water,extra){
  const c=home.c,near=ring=>{
    const [x,y,a,b]=bounds(ring);
    return x<c[0]+615&&a>c[0]-615&&y<c[1]+615&&b>c[1]-615;
  };
  const green=data.green.filter(near);
  const wet=localWater(water,c);
  const roads=data.roads.filter(r=>near(r[2]));
  const lights=roads.map(r=>r[2]).concat(extra.d||[]);
  for(const kind of ['s','o','i']){
    for(const [p] of extra[kind]||[]){
      const b=blocks.find(b=>!b.residential&&distance(b.c,p)<b.rad+1&&contains(p,b.v));
      if(!b)continue;
      b.use=kind;b.seed=((Math.abs(Math.round(b.c[0]+b.c[1]*15)))%101)/101;
      if(!b.f&&b.m>3)b.bays=Math.max(1,Math.round(b.m/4));
      b.color=kind==='s'?0xc6aa8d:kind==='o'?0x999faa:0xbdb6a9;
      b.roofColor=kind==='s'?0x947d6c:kind==='o'?0x787d81:0x9b9792;
    }
  }
  let seed=147;
  const rand=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  const trees=[];
  const surface=(g,paint,centre,shown)=>{
    const x=c[0]-512,y=c[1]-512;
    g.fillStyle='#a5af81';g.fillRect(x,y,1024,1024);
    // Stipple varies grass colour. No invented roads, entrances or locations.
    for(let i=0;i<2200;i++){
      const radius=rand()*11+6;
      g.beginPath();g.arc(x+rand()*1024,y+rand()*1024,radius,0,Math.PI*2);
      g.fillStyle=rand()>.5?'#8a9b5b0d':'#d7c59f13';g.fill();
    }
    for(const ring of green)paint([ring],'#7e995d');
    for(const ring of extra.g||[])paint([ring],'#8ba968');
    for(const ring of extra.w||[])paint([ring],'#708b54');
    for(const p of wet.p){paint(p,'#9baf97',4);paint(p,'#548f9e')}
    for(const [type,pts] of wet.l)paint([pts],'#548d96',[2.2,5.5,10][type]||4);
    for(const b of shown)if(distance(c,b.c)-b.rad<528)paint([b.v],b===home?'#e4d3aa':'#c3c0ac',6.5);
    for(const ring of extra.a||[])paint([ring],'#95958b');
    for(const ring of extra.k||[])paint([ring],'#d6a177');
    for(const ring of extra.f||[]){
      paint([ring],'#588b70');paint([[...ring,ring[0]]],'#f4e3c9',.44);
    }
    paint(extra.p||[],'#b1aa8d',2.4);paint(extra.p||[],'#ded1b4',1.8);
    paint(extra.d||[],'#ccc7b2',5.9);paint(extra.d||[],'#878882',4.4);
    paint(extra.r||[],'#c7c1af',9.8);paint(extra.r||[],'#80807c',7.6);
    for(const [k,,line] of roads){
      const size=[23,21,15,9,7][k]||8;
      paint([line],'#cecab6',size+3);
      paint([line],'#646766',size+.86);
      paint([line],k<=2?'#74777a':'#818381',size);
    }
    for(const [k,,line] of roads){
      if(k<=2)paint([line],'#d3cba4',.52);
      g.setLineDash([3,5]);paint([line],'#f4ecce9e',k>2?.38:.62);g.setLineDash([]);
    }
    // A small pool of reflected colour at the selected building's footprint.
    paint([home.v,...(home.holes||[])].map(r=>[...r,r[0]]),'#ffd368',2);
  };
  const used=new Set();
  function tree(p){
    const key=Math.round(p[0]/5)+':'+Math.round(p[1]/5);
    if(used.has(key)||trees.length>1150)return;
    used.add(key);
    trees.push({x:p[0],y:p[1],size:rand()*.78+.73,k:Math.floor(rand()*6),level:.24});
  }
  for(const [p] of extra.t||[])tree(p);
  for(const row of extra.l||[]){
    for(let i=1;i<row.length;i++){
      const a=row[i-1],b=row[i],n=Math.ceil(distance(a,b)/7);
      for(let j=0;j<n;j++)tree([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n]);
    }
  }
  for(const ring of [...(extra.w||[]),...green]){
    if(trees.length>880)break;
    const step=(extra.w||[]).includes(ring)?8:14;
    const [left,top,right,bottom]=bounds(ring);
    for(let x=Math.max(left,c[0]-525);x<Math.min(right,c[0]+525);x+=step){
      for(let y=Math.max(top,c[1]-525);y<Math.min(bottom,c[1]+525);y+=step){
        const p=[x+rand()*step,y+rand()*step],d=distance(c,p);
        if(d>525||d>210&&rand()<.49||!contains(p,ring))continue;
        if(wet.p.some(r=>r[0]&&contains(p,r[0]))||blocks.some(b=>distance(b.c,p)<b.rad+3&&contains(p,b.v)))continue;
        tree(p);
        if(trees.length>880)break;
      }
      if(trees.length>880)break;
    }
    if(trees.length>880)break;
  }
  return {park:{id:'district',urban:true,name:district,b:[],t:{},lights,surface,detail:roofDetails},trees};
}
function roofDetails(b,h,quad,face,marked){
  if(!b.residential||b.f<2||h<=5)return;
  // Building trim and roof structures are illustrative, never used in
  // the solar calculation or the measurements shown to the visitor.
  const v=b.v;
  let previous=null;
  for(let i=0;i<v.length;i++){
    const p=v[i],q=v[(i+1)%v.length],len=distance(p,q);
    if(len<.15)continue;
    const dx=(q[0]-p[0])/len,dy=(q[1]-p[1])/len;
    const point=(t,u,z)=>[p[0]+dx*t-dy*u,p[1]+dy*t+dx*u,z];
    const trim=marked?0xffdb83:0xd9d3c2;
    quad(point(0,0,h+.14),point(len,0,h+.14),point(len,.48,h+.14),point(0,.48,h+.14),trim,marked?0xffbb4a:0x848692,marked?1:5);
    if(len<10||h<10)continue;
    const n=Math.max(1,Math.floor(len/23));
    for(let j=0;j<n;j++){
      const t=len*(j+.5)/n;
      const ring=[point(t-1.6,3,h),point(t+1.6,3,h),point(t+1.6,5.4,h),point(t-1.6,5.4,h)];
      const mid=point(t,4,h);
      if(!ring.every(q=>contains(q,v)&&!b.holes?.some(r=>contains(q,r)))||previous&&distance(mid,previous)<6)continue;
      previous=mid;
      const cap=ring.map(([x,y])=>[x,y,h+1.45]);
      for(let k=0;k<4;k++)quad(ring[k],ring[(k+1)%4],cap[(k+1)%4],cap[k],0xc3bbaa,0x646177);
      quad(...cap,0x99978c,0x3d4d62);
    }
  }
}
function bestFit(b){
  const H=b.m||4,rad=Math.max(10,...b.v.map(p=>distance(b.c,p)));
  return (camera,aspect)=>{
    const cp=Math.cos(camera.tilt),sp=Math.sin(camera.tilt);
    return Math.max(50,rad*2.35/aspect+rad*.35,(H*.69*sp+rad*cp)*2.02+rad*sp+H*.45*cp);
  };
}
// Identify the first actual wall or roof on the viewing ray. In particular,
// a tap in a courtyard must not select the roof surrounding the courtyard.
function buildingAt(view,camera,x,y,w,h){
  const co=Math.cos(camera.turn),si=Math.sin(camera.turn),cp=Math.cos(camera.tilt),sp=Math.sin(camera.tilt);
  const sx=(2*x/w-1)*(w/h)/1.94,sy=(1-2*y/h-(w<600?.04:.048))/1.94;
  const dx=co*sx-si*(sp+sy*cp),dy=-si*sx-co*(sp+sy*cp),dz=-cp+sy*sp;
  const ox=view.b.c[0]+si*sp*camera.range,oy=view.b.c[1]+co*sp*camera.range,oz=camera.level+cp*camera.range;
  let time=dz<0?-oz/dz:2400,hit=null;
  for(const block of view.blocks){
    const height=block.m||(block.f?block.f*3:3.6);
    if(Math.abs((block.c[0]-ox)*dy-(block.c[1]-oy)*dx)>block.rad*Math.hypot(dx,dy)+.01)continue;
    const roof=(height-oz)/dz;
    if(roof>0&&roof<time){
      const p=[ox+dx*roof,oy+dy*roof];
      if(contains(p,block.v)&&!block.holes?.some(r=>contains(p,r))){hit=block;time=roof}
    }
    for(const ring of [block.v,...(block.holes||[])])for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length],u=b[0]-a[0],v=b[1]-a[1];
      const den=dx*v-dy*u;
      if(Math.abs(den)<1e-8)continue;
      const t=((a[0]-ox)*v-(a[1]-oy)*u)/den;
      if(t<=0||t>=time||oz+dz*t<0||oz+dz*t>height)continue;
      const pos=((a[0]-ox)*dy-(a[1]-oy)*dx)/den;
      if(pos>=0&&pos<=1){time=t;hit=block}
    }
  }
  return hit;
}
function neighbours(view,api,signal){
  const {dialog,camera,rotate}=api,cv=dialog.querySelector('canvas');
  let box=dialog.querySelector('.walk-neighbour');
  if(!box){
    dialog.insertAdjacentHTML('beforeend','<div class="walk-neighbour" role="status" hidden><div><strong></strong><span></span></div><button class="walk-to" type="button">К дому →</button><button type="button" class="walk-dismiss" aria-label="Закрыть сведения">×</button></div>');
    box=dialog.querySelector('.walk-neighbour');
  }
  const hide=()=>{box.hidden=true};
  hide();
  box.querySelector('.walk-dismiss').onclick=hide;
  let start=null;
  cv.addEventListener('pointerdown',e=>{
    hide();
    start=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;
  },{signal});
  cv.addEventListener('pointermove',e=>{
    if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>6)start=null;
  },{signal});
  cv.addEventListener('pointercancel',()=>start=null,{signal});
  cv.addEventListener('wheel',hide,{signal,passive:true});
  for(const node of dialog.querySelectorAll('.walk-nav,.walk-zoom'))node.addEventListener('click',hide,{signal});
  cv.addEventListener('pointerup',e=>{
    if(!start||!e.isPrimary||Math.hypot(e.clientX-start[0],e.clientY-start[1])>6)return;
    start=null;
    const r=cv.getBoundingClientRect();
    const b=buildingAt(view,camera,e.clientX-r.left,e.clientY-r.top,r.width,r.height);
    if(!b||!b.residential||b===view.b)return;
    rotate(false);
    box.querySelector('strong').textContent=b.address||'Жилой дом';
    box.querySelector('span').textContent=[b.year?b.year+' г.':'Год неизвестен',b.f?b.f+' эт.':''].filter(Boolean).join(' · ');
    const go=box.querySelector('.walk-to');
    go.onclick=()=>{
      if(busy)return;
      const next=b.source;
      q.value=b.address||'';select(next,true);
      openHome(next,true,!!camera.dark);
    };
    box.hidden=false;
  },{signal});
}
function addControls(view,home,all,limit,api){
  const {dialog,camera,queue,rotate,refresh}=api;
  dialog.classList.add('home-walk');
  const q=s=>dialog.querySelector(s),nav=q('.walk-nav');
  if(!q('#walkPast')){
    nav.insertAdjacentHTML('afterbegin','<button type="button" id="walkPast"></button><button type="button" id="walkHigh" aria-pressed="false">Сверху</button>');
    q('.walk-poster').insertAdjacentHTML('beforeend','<p id="walkYearNote" role="status"></p>');
  }
  const past=q('#walkPast'),aerial=q('#walkHigh'),note=q('#walkYearNote');
  const newer=all.filter(b=>b.residential&&b.year>limit),count=newer.length;
  past.hidden=!(limit&&count);
  const state=()=>{
    past.setAttribute('aria-pressed',String(view.past));
    past.textContent=view.past?'Все дома':limit+' год';
    past.title=view.past?'Показать все дома':'Скрыть жилые дома, построенные после '+limit+' года';
    note.hidden=!view.past;
    note.textContent='Скрыты дома, построенные после '+limit+' г. ('+count+'). Улицы и здания без даты оставлены.';
  };
  state();
  past.onclick=()=>{
    view.past=!view.past;
    view.blocks=view.past?all.filter(b=>!b.residential||b.year<=limit):all;
    state();refresh();
  };
  let tween=0;
  function high(active){
    aerial.setAttribute('aria-pressed',String(active));aerial.textContent=active?'К дому':'Сверху';
  }
  high(false);
  const cancel=()=>{cancelAnimationFrame(tween);high(false)};
  aerial.onclick=()=>{
    cancelAnimationFrame(tween);rotate(false);
    const active=aerial.getAttribute('aria-pressed')!=='true';
    high(active);
    const angle=camera.tilt,zoom=camera.zoom,then=performance.now();
    const tilt=active?.49:view.start.tilt,scale=active?1.31:1;
    function animate(now){
      if(!dialog.open)return;
      const t=reduceMotion?1:pad((now-then)/520,0,1),v=t*t*(3-2*t);
      camera.tilt=angle+(tilt-angle)*v;camera.zoom=zoom+(scale-zoom)*v;queue();
      if(t<1)tween=requestAnimationFrame(animate);
    }
    tween=requestAnimationFrame(animate);
  };
  const handles=new AbortController();
  neighbours(view,api,handles.signal);
  for(const node of [q('canvas'),q('#walkReset')])node.addEventListener('pointerdown',cancel,{signal:handles.signal});
  q('#walkReset').addEventListener('click',cancel,{signal:handles.signal});
  view.dispose=()=>{cancelAnimationFrame(tween);handles.abort()};
}
let busy=false;
function problem(){
  failure.hidden=false;
  failure.textContent='Не удалось открыть панораму. Город, план и расчёт солнца доступны на карте.';
}
async function openHome(h,deep=false,night=false){
  if(!h||busy||solar)return;
  stop();busy=true;failure.hidden=true;button.disabled=true;button.textContent='Открываю…';
  let failed=false;
  const previous=deep?'':location.hash;
  const restoreURL=()=>{if(host===document&&location.hash.startsWith('#view/'))history.replaceState(history.state,'',location.pathname+location.search+previous)};
  try{
    const [[,,water],extra]=await Promise.all([load(),terrainAt(h).catch(()=>({}))]);
    if(selected!==h||solar){restoreURL();return}
    const home=asBlock(h);
    const blocks=data.h.filter(t=>t!==h&&distance(t.c,home.c)<=800+t.radius).map(asBlock);
    blocks.push(home);home.color=0xffdb9c;home.roofColor=0xd19c68;home.duskColor=0xa46948;
    const start=window.atlasHouseCamera(h);
    const {park,trees}=landscape(home,blocks,water,extra);
    const yearLabel=home.year?home.year+' г.':'год неизвестен';
    const height=home.m?(h[9]?.m?'':'≈ ')+home.m.toLocaleString('ru-RU')+' м':'';
    const stats=[yearLabel,home.f?home.f+' эт.':'',height].filter(Boolean).join(' · ');
    home.landmark={name:home.address||'Жилой дом',note:'Схематичный вид застройки района',rotation:0,model:''};
    park.name=stats;
    const today=+year.max,cutoff=+year.value<today?+year.value:home.year;
    const timeline=cutoff>0&&cutoff!==today&&+year.value<today;
    const view={host,park,trees,b:home,items:[home],past:timeline,
      blocks:timeline?blocks.filter(b=>!b.residential||b.year<=cutoff):blocks,
      start,distance:bestFit(home),level:(home.m||4)*.43,night,
      description:'Панорама района. Поверните дом мышью или пальцем. Колесо и щипок меняют масштаб.',
      controls:api=>addControls(view,home,blocks,cutoff,api),
      failed:()=>{failed=true;restoreURL();problem()},
      closed:()=>{restoreURL();if(!failed)button.focus({preventScroll:true})}
    };
    const ok=window.AtlasPerspective.open(view);
    if(ok&&host===document&&location.protocol!=='file:'){
      if(home.id)history.replaceState(history.state,'','#view/'+encodeURIComponent(home.id));
      else restoreURL();
    }
    if(ok&&typeof host.defaultView.ym==='function')host.defaultView.ym(114123900,'reachGoal','district_panorama_open');
  }catch(e){
    resources=null;problem();restoreURL();console.warn('Панорама дома',e);
  }finally{
    busy=false;button.disabled=false;button.textContent='Панорама';
  }
}
button.onclick=()=>openHome(selected);
function route(){
  const m=location.hash.match(/^#view\/([a-zA-Z0-9._-]+)$/);
  if(!m)return;
  if(!(W&&H&&k>0)){requestAnimationFrame(route);return}
  const h=homes.find(t=>t[5]===m[1]);
  if(!h)return;
  if(solar)toggleSun(false);
  q.value=h[4];select(h,true);openHome(h,true);
}
window.addEventListener('hashchange',route);
if(location.hash.startsWith('#view/'))requestAnimationFrame(route);
})();
