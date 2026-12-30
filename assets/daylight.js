import {wallsOf,compassName,sunVector,sunTimes,traceSun,hm,period} from './sun-geometry.js?v=20261230a';
import {loadPlace,readData,scenario,overlaps,compare,bearing} from './daylight-model.js?v=20261230a';
import {paint} from './daylight-view.js?v=20261230a';
import {bucket,displayAddress,addressMatches,label} from './house-address.js';
import {normalize} from './street-search.js?v=20261122-house-map';

const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
const cv=$('#scene'),minute=$('#minute'),date=$('#date'),wall=$('#wall'),enable=$('#enabled');
const addr=$('#query'),notice=$('#notice'),matches=$('#results'),isPreview=document.body.hasAttribute('data-preview');
const fields=['height','gap','shift'].map(s=>$('#'+s));
const sample={cell:'19807-10224',id:'55008164'};
const state={place:null,yaw:35,zoom:1,eye:null};
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h));
let token=0,searchToken=0,playing=0,frame=0,copied=0;
const levels=[0,1].map(i=>{
  const part=document.createElement('div');
  part.innerHTML='<div class="numbers"><select aria-label="Этаж для сравнения '+(i+1)+'"></select><strong></strong><output></output></div><div class="strip" role="img"></div>';
  $('.levels').append(part);
  const input=part.querySelector('select');
  input.onchange=()=>{
    if(input.value===levels[1-i].input.value)levels[1-i].input.value=String(state.items[i].f);
    refresh();
  };
  return {input,strip:part.querySelector('.strip'),hours:part.querySelector('strong'),loss:part.querySelector('output')};
});
function draw(){
  if(!state.items||frame)return;
  frame=requestAnimationFrame(()=>{
    frame=0;paint(cv,state);
  });
}
let hashTimer;
function sync(immediate=false){
  clearTimeout(hashTimer);
  if(!immediate){hashTimer=setTimeout(()=>sync(true),170);return}
  const {house:b}=state.place;
  const p=new URLSearchParams({cell:b.cell,id:b.id,w:state.face.i,f:levels[0].input.value,
    f2:levels[1].input.value,d:date.value,m:minute.value,h:fields[0].value,
    gap:fields[1].value,x:fields[2].value,on:enable.checked?1:0});
  if(state.eye!==null)p.set('eye',state.eye);
  history.replaceState(null,'','#'+p);
  const map=new URLSearchParams({at:b.lat.toFixed(5)+','+b.lon.toFixed(5),id:b.id,k:2.1,w:state.face.i,
    f:levels[state.eye??0].input.value,d:date.value,m:minute.value});
  $('#back').href=(isPreview?'https://www.mskatlas.ru/':'')+'sun.html#'+map;
  $('#manual').hidden=true;
}
function clock(){
  const m=+minute.value,{house:b}=state.place;
  state.sun=sunVector(date.value,m,b.lat,b.lon);
  $('#clock').textContent=hm(m);
  minute.setAttribute('aria-valuetext',hm(m)+' МСК');
  const current=state.items.map((d,i)=>{
    levels[i].strip.querySelector('i').style.left=100*m/1440+'%';
    return traceSun(d.test,state.sun);
  });
  const point=state.eye===null?current:current.slice(state.eye,state.eye+1);
  $('#point').textContent=state.sun.grade<=0?'Солнце за горизонтом':point.every(v=>!v)?'На солнце':
    point.every(Boolean)?'В тени':state.items[current[0]?0:1].f+'-й этаж в тени';
  cv.setAttribute('aria-label',(state.eye===null?'Двор. ':'Вид из окна. ')+hm(m)+' МСК. '+current.map((v,i)=>state.items[i].f+' этаж '+(v?'в тени':'на солнце')).join('. '));
  draw();
}
function resetCamera(){
  state.yaw=state.eye===null?(+fields[2].value>0?-35:35):0;state.zoom=1;draw();
}
function switchView(eye){
  state.eye=eye;
  $('#yard').setAttribute('aria-pressed',String(eye===null));$('#window').setAttribute('aria-pressed',String(eye!==null));
  $('#eye').hidden=eye===null;$('#point').hidden=eye!==null;
  $('#hint').textContent=eye===null?'Поверните двор пальцем или мышью. Два пальца меняют масштаб.':'Вид из окна схематичный. Проведите в сторону, чтобы осмотреться.';
  if(eye!==null)$('#viewfloor').value=String(eye);
  resetCamera();clock();sync();
}
function refresh(){
  const {house,buildings}=state.place;
  state.face=wallsOf(house).find(f=>f.i===Number(wall.value))||wallsOf(house)[0];
  const [height,gap,x]=fields.map(el=>Number(el.value));
  $('#heightVal').textContent=height+' эт. · '+height*3+' м';
  $('#gapVal').textContent=gap+' м';
  $('#shiftVal').textContent=x?(x>0?'Вправо ':'Влево ')+Math.abs(x)+' м':'По центру';
  fields.forEach(el=>el.style.setProperty('--part',(el.value-el.min)*100/(el.max-el.min)+'%'));
  $('#settings').disabled=!enable.checked;
  $('#quick').setAttribute('aria-pressed',String(enable.checked));
  state.model=enable.checked?scenario(house,state.face,height,gap,x):null;
  state.collision=!!state.model&&overlaps(state.model,buildings);
  $('#collision').hidden=!state.collision;
  $('#collision').textContent=state.collision?'Контуры пересекаются. Измените расстояние или сдвиг. Сейчас показаны часы без башни.':'';
  $('#description').textContent=state.collision?'Башня попала на другой дом. Измените положение.':'Модель 20 × 20 м. Положение и высоту задаёте вы.';
  $('.legend span:last-child').hidden=!state.model||state.collision;
  state.date=date.value;
  state.items=compare(state.place,state.face,levels.map(x=>+x.input.value),date.value,state.collision?null:state.model);
  $('#viewfloor').replaceChildren(...state.items.map((d,i)=>new Option(d.f,i)));
  $('#viewfloor').value=String(state.eye??0);
  state.items.forEach((result,i)=>{
    const row=levels[i];
    row.hours.textContent='≈ '+period(result.total);
    row.loss.textContent=state.model&&!state.collision?period(result.loss):'—';
    row.strip.innerHTML=result.steps.map(v=>'<span class="s'+v+'"></span>').join('')+'<i></i>';
    row.strip.setAttribute('aria-label',result.f+' этаж. За день '+period(result.total)+', без условного дома '+period(result.base));
  });
  all('[data-md]').forEach(btn=>btn.setAttribute('aria-pressed',String(date.value.endsWith(btn.dataset.md))));
  const {rise,set}=sunTimes(date.value),r=rise/14.4,s=set/14.4;
  minute.style.setProperty('--track','linear-gradient(90deg,#475b84 '+(r-5)+'%,#f49b5b '+r+'%,#ffda76 '+(r+5)+'%,#ffda76 '+(s-5)+'%,#eb8551 '+s+'%,#475b84 '+(s+5)+'%)');
  clock();sync();
}
function initialize(opt={}){
  const {house:b,district,partial}=state.place,faces=wallsOf(b);
  $('#address').textContent=b.title||'Дом на карте';
  $('#meta').textContent=[district,b.yr?b.yr+' г.':'',b.f+' эт.',partial?'Без слоя нежилых зданий':''].filter(Boolean).join(' · ');
  $('#vintage').textContent='Карта домов от '+state.place.date.split('-').reverse().join('.');
  wall.replaceChildren(...faces.map(f=>{
    const angle=bearing(f);
    return new Option(compassName(angle)+' '+angle+'° · '+Math.max(1,Math.round(f.L))+' м',f.i);
  }));
  wall.value=String(faces.find(f=>f.i===Number(opt.w))?.i??faces[0].i);
  const floor=(v,def)=>Number.isInteger(+v)&&+v>=1&&+v<=b.f?+v:def;
  const first=floor(opt.f,Math.min(3,b.f-1));
  let second=floor(opt.f2,Math.min(12,b.f));
  if(second===first)second=first===1?b.f:1;
  levels.forEach(({input},i)=>{
    input.replaceChildren(...Array.from({length:b.f},(_,n)=>new Option(n+1,n+1)));
    input.value=String(i?second:first);
  });
  date.value=opt.d||'2026-03-21';
  if(!date.value||!date.validity.valid)date.value='2026-03-21';
  minute.value=opt.m??740;
  fields.forEach((el,i)=>el.value=[opt.h??20,opt.gap??40,opt.x??-15][i]);
  enable.checked=opt.on!=='0';
  if(opt.x===undefined&&opt.gap===undefined) {
    // Look for a free footprint only on first opening. Never move a saved scenario.
    const face=faces.find(f=>String(f.i)===wall.value);
    outer:for(const gap of [40,30,50,60,80,100])for(const x of [-15,15,0,-30,30,-55,55]){
      if(!overlaps(scenario(b,face,20,gap,x),state.place.buildings)){
        fields[1].value=gap;fields[2].value=x;break outer;
      }
    }
  }
  $('.layout').hidden=false;
  state.eye=opt.eye==='1'?1:opt.eye==='0'?0:null;
  refresh();switchView(state.eye);
}
async function openHome(opt){
  ++searchToken;const id=++token;pause();notice.textContent='Загружаем застройку…';matches.hidden=true;
  try{
    const place=await loadPlace(opt.cell,opt.id);
    if(id!==token)return;
    if(isPreview&&place.house.distId!==58)throw Error('В этой версии доступны дома Отрадного.');
    state.place=place;notice.textContent='';addr.value=place.house.title.split(' · ')[0];initialize(opt);
  }catch(e){
    if(id!==token)return;
    if(!state.place&&(opt.id!==sample.id||opt.cell!==sample.cell)){
      await openHome(sample);notice.textContent='Дом по ссылке недоступен. Открыт пример на Бестужевых.';return;
    }
    notice.textContent=e.message;
  }
}
function results(list){
  matches.replaceChildren();
  for(const entry of list.slice(0,12)){
    const btn=document.createElement('button');btn.type='button';btn.textContent=entry.title+(list.filter(r=>r.title===entry.title).length>1?' · контур '+entry.id:'');
    btn.onclick=()=>openHome(entry);matches.append(btn);
  }
  matches.hidden=!list.length;
}
async function search(submit){
  const seq=++searchToken;
  matches.hidden=true;
  const query=addr.value.trim();
  if(!submit&&(!isPreview||query.length<2)){matches.hidden=true;return}
  try{
    let list=[];
    if(isPreview){
      const catalog=await readData('preview-addresses');
      const parsed=displayAddress(query);
      const key=normalize(parsed?parsed.street+' '+parsed.number:query).replaceAll(' ','');
      const entries=catalog.filter(r=>normalize(r.title).replaceAll(' ','').includes(key));
      const exact=entries.filter(r=>normalize(r.title).replaceAll(' ','')===key);
      list=submit&&exact.length?exact:entries;
    }else{
      const address=displayAddress(query);
      if(!address){notice.textContent='Введите улицу и номер дома.';return}
      const [index,rows]=await Promise.all([readData('house-map/index'),readData('house-map/a'+bucket(address.street))]);
      const {results:hits,variants}=addressMatches(rows,address,hit=>!!hit[3]&&!!hit[4]);
      list=(hits.length?hits:[...variants.values()]).map(r=>({
        title:label(r.name,r.number)+' · '+(index.districts[r.hit[2]]?.[1]||'Москва'),cell:r.hit[3],id:String(r.hit[4])
      }));
    }
    if(seq!==searchToken)return;
    notice.textContent='';
    if(submit&&list.length===1){addr.blur();await openHome(list[0]);return}
    results(list);
    if(!list.length&&submit)notice.textContent=isPreview?'В предпросмотре доступны многоэтажные дома Отрадного. Например, Отрадная, 5.':'Дом не найден. Уточните адрес или корпус.';
  }catch{notice.textContent='Не удалось загрузить список адресов.'}
}
$('#lookup').onsubmit=e=>{e.preventDefault();search(true)};
addr.oninput=()=>search(false);
addr.onfocus=()=>addr.select();
document.addEventListener('pointerdown',e=>{if(!$('#lookup').contains(e.target)&&!matches.hidden){++searchToken;matches.hidden=true}});
document.addEventListener('keydown',e=>{if(e.key==='Escape')matches.hidden=true});
fields.forEach(el=>el.oninput=refresh);
fields[2].onchange=()=>{if(state.eye===null&&Math.sign(state.yaw)===Math.sign(+fields[2].value))resetCamera()};
enable.onchange=refresh;
$('#quick').onclick=()=>{enable.checked=!enable.checked;refresh()};
wall.onchange=()=>{refresh();resetCamera()};
date.onchange=()=>{if(!date.value||!date.validity.valid)date.value=state.date;refresh()};
all('[data-md]').forEach(btn=>btn.onclick=()=>{date.value=date.value.slice(0,4)+'-'+btn.dataset.md;refresh()});
function pause(){
  clearInterval(playing);playing=0;$('#play').setAttribute('aria-pressed','false');$('#play').setAttribute('aria-label','Показать день');
}
minute.oninput=()=>{pause();clock();sync()};
$('#play').onclick=()=>{
  if(playing){pause();sync();return}
  $('#play').setAttribute('aria-pressed','true');$('#play').setAttribute('aria-label','Пауза');
  if(+minute.value>=1430)minute.value=0;
  playing=setInterval(()=>{
    minute.value=Number(minute.value)+10;clock();
    if(+minute.value>=1430){pause();sync()}
  },135);
};
$('#back').onclick=()=>{if(state.items)sync(true)};
$('#yard').onclick=()=>switchView(null);$('#window').onclick=()=>switchView(0);
$('#viewfloor').onchange=e=>switchView(+e.target.value);
$('#plus').onclick=()=>{state.zoom=clamp(state.zoom*1.23,.58,2.7);draw()};
$('#minus').onclick=()=>{state.zoom=clamp(state.zoom/1.23,.58,2.7);draw()};
$('#home').onclick=resetCamera;
$('#reset').onclick=()=>{pause();initialize()};
$('#info').onclick=()=>$('#method').showModal();
$('#copy').onclick=async()=>{
  sync(true);const url=location.href;
  try{
    await navigator.clipboard.writeText(url);
    $('#copy').textContent='Скопировано';clearTimeout(copied);copied=setTimeout(()=>$('#copy').textContent='Скопировать ссылку',1800);
  }catch{$('#manual').hidden=false;$('#manual').value=url;$('#manual').select()}
};
const fingers=new Map();
const span=()=>{const [a,b]=[...fingers.values()];return Math.hypot(a[0]-b[0],a[1]-b[1])};
cv.onpointerdown=e=>{cv.setPointerCapture(e.pointerId);fingers.set(e.pointerId,[e.clientX,e.clientY])};
cv.onpointermove=e=>{
  const old=fingers.get(e.pointerId);if(!old)return;
  const before=fingers.size===2?span():0;
  fingers.set(e.pointerId,[e.clientX,e.clientY]);
  if(before>1)state.zoom=clamp(state.zoom*span()/before,.58,2.7);
  else if(fingers.size===1){
    const limit=state.eye===null?180:76;
    state.yaw=clamp(state.yaw-(e.clientX-old[0])*.42,-limit,limit);
  }
  draw();
};
cv.onlostpointercapture=cv.onpointercancel=cv.onpointerup=e=>fingers.delete(e.pointerId);
cv.addEventListener('wheel',e=>{e.preventDefault();state.zoom=clamp(state.zoom*Math.exp(-e.deltaY*.0012),.58,2.7);draw()},{passive:false});
new ResizeObserver(draw).observe(cv);
const params=Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
openHome(params.id&&params.cell?params:sample);
