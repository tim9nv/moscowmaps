// NOAA General Solar Position Calculations, Moscow UTC+3. World coordinates: east, south, up.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
let solar=false,probe=null,sunFrame=null,blocker=null,daytimer=null;
const minute=$('#minute'),dateInput=$('#sunDate'),floorInput=$('#sunFloor');
const RAD=Math.PI/180;
function sunVector(date,minutes){
 const d=new Date(date+'T00:00:00Z'),y=d.getUTCFullYear(),t0=Date.UTC(y,0,1);
 const gamma=2*Math.PI*((d-t0)+(minutes-720)*60000)/(Date.UTC(y+1,0,1)-t0);
 const c=Math.cos,s=Math.sin;
 const eq=229.18*(.000075+.001868*c(gamma)-.032077*s(gamma)-.014615*c(2*gamma)-.040849*s(2*gamma));
 const dec=.006918-.399912*c(gamma)+.070257*s(gamma)-.006758*c(2*gamma)+.000907*s(2*gamma)-.002697*c(3*gamma)+.00148*s(3*gamma);
 const lat=data.lat*RAD,ha=((minutes+eq+4*data.lon-180)/4-180)*RAD;
 const east=-c(dec)*s(ha),south=s(lat)*c(dec)*c(ha)-c(lat)*s(dec),up=s(lat)*s(dec)+c(lat)*c(dec)*c(ha);
 const horiz=Math.hypot(east,south);
 return {x:east/horiz,y:south/horiz,grade:up/horiz,alt:Math.asin(up)/RAD}
}
function wallsOf(b){
 if(b.walls)return b.walls;
 const v=b[0],faces=[];
 for(let i=0;i<v.length;i++){
  const [x,y]=v[i],[u,w]=v[(i+1)%v.length],dx=u-x,dy=w-y,L=Math.hypot(dx,dy);
  if(!L)continue;
  const nx=dy/L,ny=-dx/L;
  faces.push({i,x:(x+u)/2+nx*.08,y:(y+w)/2+ny*.08,nx,ny,L,dx,dy})
 }
 return b.walls=faces.sort((a,b)=>b.L*Math.max(.06,.6+b.ny)-a.L*Math.max(.06,.6+a.ny))
}
function targetFor(b,face,floor){
 const z=b[1]?(floor-.5)*metres(b)/b[1]:1.5;
 const near=[];
 for(const a of data.h){
  const high=metres(a)-z;if(high<=0)continue;
  const dx=a.c[0]-face.x,dy=a.c[1]-face.y;
  if(dx*face.nx+dy*face.ny < -a.radius)continue;
  near.push({a,dx,dy,high})
 }
 return {b,face,z,near}
}
// Test the line from a specific facade point to the sun against each footprint.
function traceSun(target,sun){
 if(sun.grade<=0)return 'night';
 const {face,near}=target,{x,y,grade}=sun;
 if(x*face.nx+y*face.ny<=0)return 'back';
 let first=null,best=Infinity;
 for(const {a,dx,dy,high} of near){
  const along=dx*x+dy*y;
  if(along+a.radius<=0||along-a.radius>=Math.min(best,high/grade)||Math.abs(dx*y-dy*x)>a.radius)continue;
  const v=a[0];
  for(let i=0,j=v.length-1;i<v.length;j=i++){
   const ux=v[i][0]-v[j][0],uy=v[i][1]-v[j][1],den=x*uy-y*ux;
   if(Math.abs(den)<1e-8)continue;
   const ax=v[j][0]-face.x,ay=v[j][1]-face.y;
   const t=(ax*uy-ay*ux)/den,frac=(ax*y-ay*x)/den;
   if(t>.01&&t<best&&frac>=0&&frac<=1&&t*grade<high){best=t;first=a}
  }
 }
 return first
}
function daily(target,date){
 let lit=0,possible=0;
 const hours=[];
 for(let m=5;m<1440;m+=10){
  const shade=traceSun(target,sunVector(date,m));
  hours.push(shade);
  if(!shade)lit+=10;
  if(shade!=='night'&&shade!=='back')possible+=10
 }
 return {lit,possible,hours}
}
const hm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const period=m=>m<60?m+' мин':Math.floor(m/60)+' ч'+(m%60?' '+m%60+' мин':'');
function sunInfo(){
 if(!solar)return;
 const m=+minute.value;
 sunFrame=sunVector(dateInput.value,m);
 const shade=probe&&traceSun(probe,sunFrame);
 blocker=Array.isArray(shade)?shade:null;
 $('#clock').textContent=hm(m);
 $('#earlier').disabled=m<=+minute.min;
 $('#later').disabled=m>=+minute.max;
 minute.setAttribute('aria-valuetext',hm(m)+' МСК');
 $('#alt').textContent=sunFrame.grade<=0?'Ночь':'Солнце '+sunFrame.alt.toFixed(0)+'°';
 $('#shadeStatus').textContent=shade==='night'?'Солнце за горизонтом':shade==='back'?'Солнце с другой стороны':blocker?'Тень · '+(blocker===selected?'свой дом':blocker[4]||'соседнее здание'):'Прямое солнце';
 $('#influence').hidden=!blocker||blocker===selected;
 $('#timeline').style.setProperty('--pos',(m/14.4)+'%');
 request()
}
// Group consecutive straight edges, including a wall split at the ring origin.
// Retain the original segments for point-specific shadow calculations.
function wallRuns(b){
 if(b.runs)return b.runs;
 const edges=wallsOf(b).slice().sort((a,b)=>a.i-b.i),runs=[];
 const aligned=(a,b)=>a.nx*b.nx+a.ny*b.ny>.985;
 for(const f of edges){
  const last=runs.at(-1);
  if(last&&aligned(last[0],f))last.push(f);else runs.push([f])
 }
 if(runs.length>1&&runs.at(-1).every(f=>aligned(runs[0][0],f)))runs[0].unshift(...runs.pop());
 return b.runs=runs
}
function nearestWall(b,click){
 let face,distance=Infinity;
 for(const w of wallsOf(b)){
  const [x,y]=screen([w.x,w.y]),u=click[0]-x,v=click[1]-y;
  const d=Math.hypot(Math.max(0,Math.abs((u*w.dx+v*w.dy)/w.L)-k*w.L/2),u*w.nx+v*w.ny);
  if(d<distance){distance=d;face=w}
 }
 return {face,distance}
}
function updateProbe(b,face){
 if(!b){probe=null;$('#sample').hidden=true;$('#hint').hidden=false;$('#hint').textContent='Выберите жилой дом для расчёта по этажам';sunInfo();return}
 const floors=Math.floor(b[1]||0);
 const f=Math.max(1,Math.min(+floorInput.value||1,floors||1));
 if(probe?.b!==b){
  floorInput.replaceChildren(...Array.from({length:floors||1},(_,i)=>new Option(floors?(i+1)+' этаж':'1,5 м',i+1)));
 }
 floorInput.value=f;floorInput.disabled=floors<2;
 $('#lower').disabled=f<=1;
 $('#higher').disabled=f>=floors;
 probe=targetFor(b,face||wallsOf(b)[0],f);
 $('#sample').hidden=false;$('#hint').hidden=true;
 $('#sampleName').textContent=b[4]||'Жилой дом';
 const day=daily(probe,dateInput.value);
 $('#hours').textContent='≈ '+period(day.lit)+' за день';
 $('#timeline').replaceChildren(...day.hours.map(a=>{let i=document.createElement('i');i.style.background=!a?'#ffcf68':a==='night'?'#060f22':a==='back'?'#334663':'#927bbf';return i}));
 sunInfo()
}
function sunSelect(b,focus,click){
 let faces=wallsOf(b);
 if(!faces.length)return;
 const face=click?nearestWall(b,click).face:faces[0];
 updateProbe(b,face)
 const space=H-$('#sample').offsetHeight-6;
 if(focus){
  const [l,t,r,d]=bounds(b[0]);
  k=Math.max(.035,Math.min(3,(W-118)/(r-l+10),Math.max(40,space-48)/(d-t+50)));
  x0=-b.c[0]*k;y0=-b.c[1]*k+space*.46-H*.53
 }else{
  const [x,y]=screen([face.x,face.y]);
  x0+=Math.max(20,Math.min(W-68,x))-x;
  y0+=Math.max(24,Math.min(space-20,y))-y
 }
}
function sunShadows(){
 if(sunFrame.grade<=0){ctx.fillStyle='#06102ad6';ctx.fillRect(0,0,W,H);return}
 const cast=new Path2D(),{x,y,grade}=sunFrame;
 for(const b of data.h){
  if(!metres(b))continue;
  const size=k*metres(b)/grade,dx=-x*size,dy=-y*size;
  const [u,v]=screen(b.c),pad=b.radius*k;
  if(Math.max(u,u+dx)<-pad||Math.min(u,u+dx)>W+pad||Math.max(v,v+dy)<-pad||Math.min(v,v+dy)>H+pad)continue;
  const a=b[0].map(screen);
  for(let i=0;i<a.length;i++){
   const [l,t]=a[i],[r,s]=a[(i+1)%a.length];
   if((r-l)*dy-(s-t)*dx<=0)continue;
   cast.moveTo(l,t);cast.lineTo(r,s);cast.lineTo(r+dx,s+dy);cast.lineTo(l+dx,t+dy);cast.closePath()
  }
  const cap=path(a.map(([r,s])=>[r+dx,s+dy]));cap.closePath();cast.addPath(cap)
 }
 fill(cast,'#141F3F8C')
}
function sunMark(){
 if(!probe)return;
 const [x,y]=screen([probe.face.x,probe.face.y]);
 if(sunFrame.grade>0){
  ctx.save();ctx.setLineDash([6,5]);ctx.lineWidth=2;ctx.strokeStyle='#ffcb54';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+sunFrame.x*(W+H),y+sunFrame.y*(W+H));ctx.stroke();ctx.restore()
 }
 const ring=probe.b[0],run=wallRuns(probe.b).find(parts=>parts.includes(probe.face));
 ctx.save();ctx.lineJoin=ctx.lineCap='round';ctx.beginPath();
 ctx.moveTo(...screen(ring[run[0].i]));
 for(const f of run)ctx.lineTo(...screen(ring[(f.i+1)%ring.length]));
 ctx.strokeStyle='#101731';ctx.lineWidth=7;ctx.stroke();
 ctx.strokeStyle='#ffda50';ctx.lineWidth=4;ctx.stroke();ctx.restore();
 ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.fillStyle='#ffcf68';ctx.fill();ctx.strokeStyle='#101731';ctx.lineWidth=2;ctx.stroke()
}
function pauseSun(){clearInterval(daytimer);daytimer=null;$('#runDay').textContent='▶'}
function toggleSun(on){
 stop();pauseSun();pinned=null;solar=on;$('#sample').hidden=true;$('#detail').hidden=true;$('#sunPanel').hidden=!on;$('#history').hidden=on;$('#sun').setAttribute('aria-pressed',on);$('#heading').textContent=on?'Свет и тень':'Хронология застройки';
 if(on){
  mode(false);$('#plan').setAttribute('aria-pressed',false);angle=pitch=0;
  if(selected)sunSelect(selected,true);else{reset(true);updateProbe(null)}
 }else{probe=null;blocker=null;hint()}
 request()
}
$('#sun').onclick=()=>{if(!solar)toggleSun(true)};
for(const [id,delta] of [['prevWall',-1],['nextWall',1]]){
 $('#'+id).onclick=()=>{
  const runs=wallRuns(selected),i=runs.findIndex(parts=>parts.includes(probe.face));
  const next=runs[(i+delta+runs.length)%runs.length];
  const f=next.reduce((a,b)=>a.L>=b.L?a:b);
  updateProbe(selected,f);
  const [x,y]=screen([f.x,f.y]),bottom=H-$('#sample').offsetHeight-24;
  x0+=Math.max(18,Math.min(W-64,x))-x;
  y0+=Math.max(18,Math.min(bottom,y))-y
 }
}
$('#clearSun').onclick=()=>clearChoice();
floorInput.onchange=()=>updateProbe(selected,probe.face);
for(const [id,delta] of [['lower',-1],['higher',1]]){
 $('#'+id).onclick=()=>{floorInput.selectedIndex+=delta;floorInput.onchange()}
}
dateInput.onchange=()=>{if(!dateInput.value||!dateInput.validity.valid)dateInput.value='2026-03-21';$('#seasons').value=dateInput.value;updateProbe(selected,probe?.face)};
minute.oninput=()=>{pauseSun();sunInfo()};
$('#earlier').onclick=()=>{minute.stepDown();minute.oninput()};
$('#later').onclick=()=>{minute.stepUp();minute.oninput()};
$('#runDay').onclick=()=>{if(daytimer)return pauseSun();$('#runDay').textContent='Ⅱ';if(+minute.value>1200)minute.value=240;daytimer=setInterval(()=>{minute.stepUp();sunInfo();if(+minute.value>=1430)pauseSun()},130)};
$('#seasons').onchange=e=>{dateInput.value=e.target.value;dateInput.onchange()};
$('#method').onclick=()=>$('#howSun').showModal();
function sunShareUrl(){
 const base=location.origin==='null'?location.href.split('#')[0]:location.origin+location.pathname;
 if(!selected||!selected[5]||!probe)return base+'#sun';
 return base+'#sun/'+[encodeURIComponent(selected[5]),floorInput.value||1,probe.face.i,dateInput.value,minute.value].join('/');
}
let shareTimer;
$('#shareSun').onclick=async()=>{
 const url=sunShareUrl(),btn=$('#shareSun');
 try{
  if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(url);
  else{const t=document.createElement('textarea');t.value=url;document.body.append(t);t.select();document.execCommand('copy');t.remove()}
  btn.textContent='Скопировано ✓';
 }catch{
  prompt('Скопируйте ссылку на расчёт:',url);
  return;
 }
 clearTimeout(shareTimer);
 shareTimer=setTimeout(()=>{btn.textContent='Поделиться'},2000);
};
function yieldToMain(){
 return 'scheduler' in window&&'yield' in scheduler?scheduler.yield():new Promise(r=>setTimeout(r,0));
}
$('#darker').onclick=async()=>{
 const dialog=$('#shadowList'),items=$('#candidates');items.textContent='Считаем…';dialog.showModal();
 const result=[],dates=['2026-03-21','2026-06-21','2026-09-23','2026-12-21'];
 const samples=dates.map(d=>Array.from({length:72},(_,i)=>sunVector(d,i*20+10)).filter(v=>v.grade>0));
 for(let i=0;i<homes.length;i++){
  if(i%20===0){await yieldToMain();if(!dialog.open)return}
  const b=homes[i],face=wallsOf(b)[0];if(!b[4]||!b[1]||!face)continue;
  const t=targetFor(b,face,1);
  const fraction=samples.map(vectors=>{
   const available=vectors.filter(v=>v.x*face.nx+v.y*face.ny>0);
   return available.length<6?1:available.filter(v=>!traceSun(t,v)).length/available.length
  });
  const max=Math.max(...fraction);
  if(max<=.5)result.push({b,max})
 }
 items.replaceChildren();
 for(const {b,max} of result.sort((a,b)=>a.max-b.max).slice(0,15)){
  const el=document.createElement('button');el.textContent=b[4]+' · до '+Math.ceil(max*100)+'%';
  el.onclick=()=>{dialog.close();floorInput.value=1;q.value=b[4];select(b,true)};items.append(el)
 }
 if(!result.length)items.textContent='На четырёх контрольных датах таких точек не найдено.'
};
$('#influence').onclick=()=>{
 if(!probe||!blocker||selected===blocker)return;
 pauseSun();
 const other=blocker,without={...probe,near:probe.near.filter(o=>o.a!==other)};
 $('#blockingName').textContent=other[4]||'Здание напротив';
 $('#blockingInfo').textContent=(other[9]?.m?'Высота ':'Расчётная высота ≈ ')+metres(other).toLocaleString('ru-RU')+' м. Сравнение для выбранной точки на фасаде дома '+(selected[4]||'без адреса')+'.';
 const body=$('#impactRows');body.replaceChildren();
 const year=dateInput.value.slice(0,4);
 for(const d of new Set([dateInput.value, ...['03-21','06-21','09-23','12-21'].map(md=>year+'-'+md)])){
  const row=body.insertRow(),a=daily(probe,d).lit,b=daily(without,d).lit;
  for(const text of [d.slice(5).split('-').reverse().join('.'),period(a),period(b)])row.insertCell().textContent=text
 }
 $('#impact').showModal()
};
