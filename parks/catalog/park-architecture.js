/* Park architecture for the Atlas. Local coordinates in metres, +Y south,
   Z above the footprint. Geometry is an illustration, not a reconstruction.
   See tools/park_scene/ARCHITECTURE.md for references and uncertainty. */
(() => {
'use strict';
const rad = Math.PI / 180, tau = Math.PI * 2;
const records = {
  // key, interior point, name, model, rotation, height, short description
  '21': [
    ['main-arch',680.3,694.6,'Арка Главного входа','arch',-42,32,'Две арки стоят одна за другой. Наверху — скульптура «Тракторист и колхозница».'],
    ['pavilion-1',441.8,429.8,'№ 1 · Центральный','central',-42,97,'Над тремя ярусами поднимается 31-метровый шпиль с золотой звездой.'],
    ['cosmos',-338.8,-326.9,'№ 34 · Космос','cosmos',-42,75,'Центр «Космонавтика и авиация». За длинным сводом эллинга виден стеклянный купол.'],
    ['slovo',19.4,-27.1,'№ 58 · Слово','slovo',-42,42,'Музей славянской письменности. Над входом — ажурная золотая корона со шпилем.'],
    ['belarus',-64.8,54,'№ 18 · Беларусь','belarus',-132,0,'Ищите круглую башню со скульптурой над колоннадой.'],
    ['kazakhstan',131.7,268.6,'№ 11 · Казахстан','',0,0,''],
    ['uzbekistan',325.5,95.9,'№ 66 · Узбекистан','',0,0,''],
    ['karelia',363.5,156.9,'№ 67 · Карелия','',0,0,''],
    ['armenia',436.6,179,'№ 68 · Армения','',0,0,''],
    ['moskvarium',-486,-48.7,'№ 23 · Москвариум','',0,0,''],
    ['history',-8.1,-163.9,'№ 57 · Россия — моя история','',0,0,''],
    ['azerbaijan',12.5,175.7,'№ 14 · Азербайджан','',0,0,''],
    ['floriculture',-533.5,-359.3,'№ 29 · Цветоводство','',0,0,''],
    ['books',-424.2,283.4,'Книги · РОСИЗО','',0,0,''],
    ['meat-industry',-462.7,-525.5,'№ 51 · Мясная промышленность','',0,0,''],
    ['transport-museum',-327.6,-206.3,'№ 26 · Музей транспорта Москвы','',0,0,''],
    ['city-museum',185.3,415.3,'№ 5 · Музей городского хозяйства','',0,0,''],
    ['biology',-436.3,-277.5,'№ 31 · Биологический музей','',0,0,''],
    ['oriental',61.9,188.7,'№ 13 · Музей Востока','',0,0,''],
    ['biotech',-494.6,-289,'№ 30 · Биотех','',0,0,''],
    ['cinema',-619.7,-790.9,'№ 36 · Музей кино','',0,0,''],
    ['atom',-125.1,-.3,'№ 19 · АТОМ','',0,0,''],
    ['robostation',291.3,439.1,'№ 2 · Робостанция','',0,0,''],
    ['multpark',8.3,544.1,'№ 7 · Союзмультпарк','',0,0,'']
  ],
  '48': [
    ['main-arch',5.9,-171.5,'Арка Главного входа','gorky',28,0,'Узнаваемая колоннада парка Горького с двумя боковыми пилонами.'],
    ['garage',-114.3,245.5,'Музей «Гараж»','',0,0,''],
    ['hexagon',43.6,164.3,'Павильон «Шестигранник»','',0,0,'']
  ],
  '56': [
    ['museum-vasiliev',268.8,23,'Музей славянской культуры имени Константина Васильева','',0,0,'Череповецкая улица, 3Б.']
  ],
  '124': [
    ['museum-vasiliev',-388,134,'Музей славянской культуры имени Константина Васильева','',0,0,'Череповецкая улица, 3Б.']
  ],
  '19': [
    ['front-gate',-36.1,-946.3,'Передние ворота','frontGate',-67,0,'Под шатром находится ярус с колоколами, а под ним — часовая палата.'],
    ['spassky',-264.3,-1139.5,'Спасские ворота','backGate',-41,0,'Рядом с большой аркой для экипажей — маленькая, для пешеходов.']
  ]
};
function contains(ring,x,y){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [u,v]=ring[i],[r,s]=ring[j];
    if((v>y)!==(s>y)&&x<(r-u)*(y-v)/(s-v)+u)inside=!inside;
  }
  return inside;
}
function useString(rows,record){
  if(!record || typeof record[1]!=='string'||record[1].length!==rows.length)return '';
  let sig=0;
  for(const [,ring] of rows){
    sig=(Math.imul(sig,31)+ring.length)>>>0;
    for(const [x,y] of ring)sig=(Math.imul(Math.imul(sig,31)+x,31)+y)>>>0;
  }
  return sig===record[0]?record[1]:'';
}
function attach(park,blocks){
  const flags=useString(park.houses||[],park.useFlags);
  for(const b of blocks)b.residential=flags[b.idx]==='r';
  park.architecture=[];
  // A coordinate must still resolve to exactly one non-residential ring.
  for(const [key,x,y,name,model,rotation,height,note] of records[park.id]||[]){
    const match=blocks.filter(b=>!b.residential&&contains(b.v,x,y));
    if(match.length!==1)continue;
    const b=match[0];
    const poi=park.p.findIndex(p=>Math.hypot(p[0]-x,p[1]-y)<.7);
    b.landmark={key,x,y,name,model,rotation,height,note,poi,modelHeight:model?mesh(model,false).bounds[5]:0};
    park.architecture.push(b);
  }
  park.models=park.architecture.filter(b=>b.landmark.model);
}
function facade(ctx,b,u,v,w,dy,h,z,factor,night){
  if(h<=3||w<3)return;
  ctx.save();
  ctx.translate(u,v-h);ctx.transform(1,dy/w,0,1,0,0);
  const ledge=Math.min(1.35*z,h*.12),base=Math.min(h*.11,1.2*z);
  ctx.fillStyle=night?'#192b47':'#867e6980';ctx.fillRect(0,h-base,w,base);
  ctx.fillStyle=night?'#e6bb734a':'#fff8df82';ctx.fillRect(0,0,w,ledge*.49);
  ctx.fillStyle=night?'#16223855':'#5f56462e';ctx.fillRect(0,ledge*.49,w,ledge*.51);
  // A single order of pilasters in the park. Unknown uses stay neutral.
  if(b.inside&&w>17&&h>8&&z>.38){
    const span=Math.hypot(w,dy/Math.max(.25,factor))/z;
    const count=Math.floor(span/7),bay=w/Math.max(1,count),pad=Math.min(z,bay*.1);
    if(count>1&&bay>3){
      for(let i=0;i<count;i++){
        const x=bay*i;
        ctx.fillStyle=night?'#0c1a3166':'#5247321a';ctx.fillRect(x+pad,ledge,bay-pad*2,h-ledge-base);
        ctx.fillStyle=night?'#ffcd792e':'#fffcdd66';ctx.fillRect(x,ledge,pad,h-ledge-base);
      }
    }
  }
  ctx.restore();
}

// Materials use a separate twilight palette so that the light comes from
// the portals, cornices and glazed roofs and not from fake flat windows.
const palette={
  stone:[0xeee0bf,0xb19873],ivory:[0xfff8e6,0xffdca1],sand:[0xd6c49c,0x927c64],
  shade:[0xa09886,0x47445a],bronze:[0xad7034,0xc17e34],gold:[0xffc754,0xffc14e],
  glow:[0xffdf8d,0xffe6a3],glass:[0x6a9caa,0x276290],clear:[0x9fced1,0x458cb5],
  dusk:[0x2d5765,0x122840],metal:[0x52847e,0x305472],zinc:[0x948e80,0x4a5871],
  blue:[0x216c80,0x1b4159],red:[0xbd7147,0x995431],snow:[0xf8faf5,0x8da1bf],
  lamp:[0x9c8354,0xffce73],shadow:[0x414844,0x10213a],plum:[0x854d4a,0x682f32]
};
const meshes=new Map();
function makeMesh(kind,detail){
  const faces=[], pi=Math.PI;
  const face=(pts,mat,k=1)=>faces.push({pts,mat,k});
  const rect=(x,y,w,d,h)=>[[x-w/2,y-d/2,h],[x+w/2,y-d/2,h],[x+w/2,y+d/2,h],[x-w/2,y+d/2,h]];
  function skin(a,b,mat,roof,flip=false){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;
      const pts=[a[i],a[j],b[j],b[i]];
      face(flip?pts.reverse():pts,typeof mat==='function'?mat(i):mat);
    }
    if(roof)face(b,roof);
  }
  function box(x,y,z,w,d,h,mat='stone',roof=mat){
    skin(rect(x,y,w,d,z),rect(x,y,w,d,z+h),mat,roof);
  }
  const ring=(x,y,z,r,n,ry=r)=>Array.from({length:n},(_,i)=>[x+r*Math.cos(i*tau/n),y+ry*Math.sin(i*tau/n),z]);
  function drum(x,y,z,r,h,mat,r2=r,n=detail?20:10,roof=mat){
    skin(ring(x,y,z,r,n),ring(x,y,z+h,r2,n),mat,roof);
  }
  function column(x,y,z,h,r,mat='ivory'){
    if(!detail){box(x,y,z,r*1.7,r*1.7,h,mat);return;}
    drum(x,y,z,r*1.26,h*.07,'sand',r*1.26,8);
    drum(x,y,z+h*.07,r,h*.82,mat,r*.84,9);
    drum(x,y,z+h*.89,r*.91,h*.075,'stone',r*1.32,8);
    box(x,y,z+h*.965,r*2.7,r*2.7,h*.035,mat);
  }
  function stairs(x,y,w,d,n,height){
    const steps=detail?n:2;
    for(let i=0;i<steps;i++)box(x,y+d*(steps-i-.5)/steps,height*i/steps,w+(steps-i)*.32,d/steps+.06,height/steps,'sand','stone');
  }
  function ledge(x,y,z,w,d,h=1.2,mat='ivory',roof='zinc'){
    box(x,y,z,w,d,h,mat,roof);
    if(detail)box(x,y,z-.32,w-.46,d-.46,.36,'shade');
  }
  function goldStar(x,y,z,r){
    const pts=[];
    for(let i=0;i<10;i++){
      const a=i*pi/5,r1=r*(i%2?.43:1);
      pts.push([x+r1*Math.sin(a),y,z+r1*Math.cos(a)]);
    }
    for(let i=0;i<10;i++){
      const a=pts[i],b=pts[(i+1)%10];
      face([a,b,[x,y-r*.29,z]],i%2?'bronze':'gold');
      face([b,a,[x,y+r*.29,z]],i%2?'gold':'glow');
    }
  }
  function sphere(x,y,z,r,ry,rz,mat,n=detail?10:6){
    for(let j=0;j<6;j++){
      const row=t=>ring(x,y,z+rz*Math.sin(t),r*Math.cos(t),n,ry*Math.cos(t));
      skin(row((j-3)*pi/6),row((j-2)*pi/6),mat);
    }
  }
  function rod(a,b,width,mat){
    const [u,v,w]=b.map((t,i)=>t-a[i]),len=Math.hypot(u,v,w);
    if(!len)return;
    const d=Math.hypot(u,v);
    const n=d?[-v/d,u/d,0]:[1,0,0],m=[-w*n[1]/len,w*n[0]/len,(u*n[1]-v*n[0])/len];
    const end=p=>[[1,1],[-1,1],[-1,-1],[1,-1]].map(([i,j])=>p.map((t,k)=>t+width*(n[k]*i+m[k]*j)/2));
    skin(end(a),end(b),mat,mat);
  }
  // An actual void passes through the structure below the curved lintel.
  function arch(x,y,z,r,d,h,mat,rim='ivory'){
    const n=detail?24:10;
    for(let i=0;i<n;i++){
      const a=pi*(1-i/n),b=pi*(1-(i+1)/n);
      const at=(t,s,R=r)=>[x+R*Math.cos(t),y+s,z+R*Math.sin(t)];
      for(const side of [-1,1]){
        const v=side*d/2,A=at(a,v),B=at(b,v);
        const ps=[A,B,[B[0],B[1],z+h],[A[0],A[1],z+h]];
        face(side===1?ps.reverse():ps,mat);
        if(detail){
          const u=v+side*.09, border=[at(a,u),at(b,u),at(b,u,r+.68),at(a,u,r+.68)];
          face(side===1?border.reverse():border,i%2?'stone':rim);
        }
      }
      face([at(a,-d/2),at(a,d/2),at(b,d/2),at(b,-d/2)],'shade');
    }
  }
  function figure(x,y,z,size,mat,sign=1){
    const point=(u,v,h)=>[x+size*u*sign,y+size*v,z+size*h];
    drum(x,y,z,size*.127,size*.49,mat,size*.082,7);
    drum(x,y,z+size*.49,size*.085,size*.3,mat,size*.135,7);
    sphere(...point(0,0,.865),size*.075,size*.071,size*.085,mat,6);
    rod(point(.1,0,.74),point(.25,0,.98),size*.063,mat);
    rod(point(-.1,0,.72),point(-.19,0,.42),size*.055,mat);
  }
  if(kind==='central'){
    stairs(0,32,35,7,9,2);
    box(0,-2,0,57,76,2,'sand','stone');
    box(0,-8,2,54,60,16,'stone','zinc');
    // Recessed central entrance with two projecting porticos.
    box(0,24,2,33,10,14,'shade','stone');
    for(let i=-3;i<=3;i++){
      box(i*4.25,29.3,2,3.55,.7,10,'dusk');
      if(detail)box(i*4.25,29.74,2.1,2.95,.27,9,'lamp');
      column(i*4.25,31,2,13,.83);
    }
    for(const s of [-1,1]){
      box(s*21.5,26,2,13,16,15,'stone');
      box(s*21.5,35,2,11,2,13,'shade');
      for(const y of [33.8,38]){
        for(let i=0;i<4;i++)column(s*(15.8+i*3.94),y,2,13.2,1.04);
      }
      ledge(s*21.5,31,15.2,15,18,2.5);
      box(s*21.5,31,17.7,14,17,1.6,'stone','ivory');
      if(detail){
        for(let i=-3;i<=3;i++)box(s*21.5+i*1.76,39.6,17.9,1.18,.32,1,'bronze');
        for(let i=0;i<10;i++){
          const y=-34+i*6;
          box(s*27.06,y,2,1,1.25,14.7,'ivory');
          box(s*27.09,y+2.9,4,.34,2.5,9.3,'sand');
        }
      }
    }
    ledge(0,-3.3,16.3,57,72,2.3);
    box(0,-5,18.6,49,56,1.3,'sand','stone');
    // Tall central colonnade, with a square belvedere above it.
    box(0,-2,19.5,31,36,17.3,'sand');
    box(0,-2,20,29,37,15,'shade');
    for(let i=0;i<8;i++){
      const v=-15.75+i*4.5;
      for(const sign of [-1,1]){
        column(v,-2+sign*20.8,19.8,16,1.03);
        if(i!==0&&i!==7)column(sign*17.64,v-2,19.8,16,.91);
      }
    }
    ledge(0,-2,35.9,39.6,46,2.4,'ivory','stone');
    box(0,-2,38.3,38.6,44.8,3.3,'stone','stone');
    ledge(0,-2,41.6,39.6,45.6,.79);
    if(detail){
      for(const sign of [-1,1]){
        for(let j=-4;j<=4;j++)sphere(j*3.75,-2+sign*22.4,39.9,.94,.22,.94,'gold',8);
        for(let j=-4;j<=4;j++)sphere(19.45*sign,j*4-2,39.9,.19,.82,.82,'bronze',8);
        for(const x of [-16,16])figure(x,-2+sign*18.6,42.4,3.24,'ivory');
        sphere(0,15.96*sign-2,26,4.4,1.14,4.5,'gold');
      }
    }
    box(0,-2,42.35,20,22,3.5,'ivory','zinc');
    box(0,-2,45.85,13,13,11.3,'sand');
    for(const s of [-1,1]){
      for(let j=-2;j<=2;j++){
        column(j*3.56,-2+s*7.26,45.85,11.22,.71);
        if(Math.abs(j)<2)column(s*7.26,-2+j*3.56,45.85,11.22,.71);
      }
    }
    ledge(0,-2,57.04,17.6,17.6,1.55,'ivory','stone');
    skin(rect(0,-2,14.8,14.8,58.59),rect(0,-2,8.2,8.2,62.2),'stone','ivory');
    drum(0,-2,62,4,4,'gold',1.8,8);
    drum(0,-2,66,1.59,26.8,'gold',.22,10);
    for(const [alt,r] of [[66,2.2],[70.5,1.56],[91,.8]])drum(0,-2,alt,r,.68,'glow',r,9);
    goldStar(0,-2,94.1,2.9);
  }
  if(kind==='arch'){
    for(const sign of [-1,1]){
      box(23.05*sign,0,0,11.2,19,8.3,'stone','stone');
      ledge(23.05*sign,0,8.3,11.7,19.5,1.02);
      for(const s of [-1,1]){
        for(let j=0;j<3;j++){
          box(sign*(19.5+3.46*j),s*9.56,.36,2.2,.4,6.14,'dusk');
          if(detail)box(sign*(19.5+3.46*j),s*9.82,.64,1.84,.17,5.3,'lamp');
        }
      }
      for(const x of [10.6,15.3]){
        box(x*sign,0,0,3.65,20.6,21,'stone');
        for(const s of [-1,1]){
          box(x*sign,s*10.48,0,3.9,1.45,1.18,'sand');
          box(x*sign,s*10.65,1.18,3.66,1.12,12.65,'ivory');
          if(detail){
            for(let j=-3;j<=3;j++)box(x*sign+j*.43,s*11.23,1.6,.16,.12,11.73,'sand');
            box(x*sign,s*10.65,13.89,4.1,1.88,1.26,'ivory');
          }
        }
      }
      for(const j of [-1,1])box(sign*13,j*8.9,0,8.7,3.44,20.6,'stone');
    }
    for(const y of [-8.7,8.7]){
      arch(0,y,10.96,8.93,3.92,10.05,'stone');
      for(const sign of [-1,1]){
        box(13*sign,y,10.4,8.72,4.09,.73,'ivory');
        if(detail)sphere(11.04*sign,y+Math.sign(y)*2.09,17.46,1.75,.39,1.75,'gold');
      }
    }
    ledge(0,0,21,35.8,22.72,1.1,'ivory','stone');
    box(0,0,22.1,34.4,21.5,1.5,'sand','zinc');
    ledge(0,0,23.5,35,22,.55,'ivory');
    if(detail)for(let i=-8;i<=8;i++)for(const s of [-1,1])box(i*1.85,s*10.79,22.27,.55,.13,.98,'gold');
    box(0,0,24.04,8,4,.68,'sand','stone');
    figure(-1.38,0,24.68,6.03,'bronze');figure(1.38,0,24.68,6.03,'bronze',-1);
    drum(0,0,29.33,.46,2.67,'gold',1.6,9);
    if(detail)for(let i=-3;i<=3;i++)rod([0,.1,29.6],[i*.65,.1,31.9-Math.abs(i)*.08],.18,'glow');
  }
  if(kind==='gorky'){
    box(0,0,0,56.2,13.3,.73,'sand','ivory');
    for(const side of [-1,1]){
      box(22.5*side,0,.73,10.4,16,16.77,'stone');
      box(22.5*side,0,17.4,10.9,16.6,1.4,'ivory','zinc');
      box(22.5*side,0,18.7,9.7,14.8,2.9,'stone','ivory');
      for(const s of [-1,1]){
        box(22.5*side,7.99*s,1.1,4.96,.28,9.12,'shade');
        box(22.5*side,8.04*s,1.22,3.84,.3,7.98,'dusk');
        for(let i=0;i<6;i++)column(side*(5.1+(i%3)*5.4),s*(5.5-3.7*Math.floor(i/3)),.73,14.9,1);
      }
    }
    box(0,0,15.64,35.8,14.4,2.86,'stone');
    ledge(0,0,18.5,36,15,1.2,'ivory','zinc');
    if(detail)for(let i=-8;i<=8;i++)box(i*2,0,19.7,.25,14,.62,'ivory');
  }
  if(kind==='cosmos'){
    // Long barrel vault and the separate high dome at the north-west end.
    box(0,-68,0,80,81,13.4,'stone');
    ledge(0,-68,13.4,81,82,1.3,'ivory','metal');
    box(1,42,0,47,142,12.8,'stone','zinc');
    box(1,42,11.3,48,142,1.6,'ivory','stone');
    const n=detail?22:12;
    const vault=(i,v,r=1)=>[1-22.48*r*Math.cos(pi*i/n),v,12.84+16.52*r*Math.sin(pi*i/n)];
    for(let i=0;i<n;i++){
      const a=vault(i,-64),b=vault(i+1,-64),c=vault(i+1,114),d=vault(i,114);
      face([a,b,c,d],i===0||i===n-1?'metal':i%4===0?'clear':'glass');
      if(detail){
        rod(vault(i,-66,1.01),vault(i,113,1.01),i%4?.18:.38,'metal');
        for(let v=-29;v<114;v+=8.7)rod(vault(i,v,1.013),vault(i+1,v,1.013),.43,'ivory');
      }
    }
    for(let i=-1;i<=1;i+=2){
      for(let j=0;j<16;j++){
        const v=-23+j*8.6;
        box(1+i*23.49,v,.85,.67,6.83,9.7,'glass');
        if(detail){
          box(1+i*23.79,v,1,.48,.42,10.3,'ivory');
          box(i*40.06,-102+j*4.5,2,.75,3.8,9.2,'sand');
        }
      }
      for(const x of [19,26]){
        box(1+i*x,109,0,6.4,18,24.3,'stone');
        ledge(1+i*x,109,24.2,6.8,18.3,1.3);
      }
      box(1+i*20,112,23.5,10,15,4,'ivory','sand');
      for(const x of [17.6,21.6,25.6])column(1+i*x,119,1,20.56,1.4);
      if(detail)figure(1+i*20,113.5,27.28,4.6,'bronze',-i);
    }
    // Glazed arch at the entrance. Split the fan into tapered panes.
    for(let i=0;i<n;i++){
      const v=i=>[1-16.5*Math.cos(pi*i/n),115,12.12+16.24*Math.sin(pi*i/n)];
      const a=v(i),b=v(i+1);
      face([b,a,[1,115,12.12]],i%2?'glass':'clear');
      rod(a,b,1.5,'ivory');
      if(detail&&i%2===0)rod(a,[1,115,12.12],.29,'gold');
    }
    box(1,109,0,33,12,12.1,'dusk');
    for(let i=-3;i<=3;i++){
      box(1+i*4.46,115,.71,3.82,.81,10.24,'lamp');
      if(detail)column(1+i*4.46,116.8,.66,10.8,.46);
    }
    ledge(1,115.5,11.38,34.1,4,1.22,'ivory','gold');
    stairs(1,115.99,31,5.88,6,1);
    // Rotunda, drum, lantern and ribs. Height includes the lantern.
    const Y=-69.7;
    drum(0,Y,14.01,30,7.2,'stone',26,28,'zinc');
    drum(0,Y,21,23,11,'metal',22.4,30);
    drum(0,Y,32,23.3,1.3,'ivory',23.1,30);
    const lanes=detail?32:16,rows=detail?14:7;
    const cap=(u,v)=>[22*Math.cos(tau*u/lanes)*Math.cos(v*pi/2/rows),Y+22*Math.sin(tau*u/lanes)*Math.cos(v*pi/2/rows),33.28+34.48*Math.sin(v*pi/2/rows)];
    for(let i=0;i<lanes;i++){
      const dx=Math.cos(i*tau/lanes),dy=Math.sin(i*tau/lanes);
      if(detail)column(dx*23,Y+dy*23,21.5,10.5,.51,'ivory');
      for(let v=0;v<rows;v++){
        const a=cap(i,v),b=cap(i+1,v),c=cap(i+1,v+1),d=cap(i,v+1);
        face([a,b,c,d],i%4===0?'clear':'glass');
        if(detail||i%2===0)rod(a,d,i%2===0?.39:.18,'ivory');
        if(detail&&v>0)rod(a,b,v%3===0?.36:.17,'metal');
      }
    }
    drum(0,Y,67.1,4.5,1.21,'gold',4.5,16);
    drum(0,Y,68.3,3,3.8,'clear',2.93,12);
    drum(0,Y,72,3.51,2.1,'gold',.98,12);
    drum(0,Y,74,.68,.99,'glow',.13,8);
  }
  if(kind==='slovo'){
    box(0,0,0,51,25,11,'stone','metal');
    ledge(0,0,11,52.7,26.8,1.42,'ivory','metal');
    box(0,0,0,22.64,26.6,18.4,'stone','zinc');
    box(0,13.4,.74,12,.54,8.36,'dusk');
    for(let i=0;i<16;i++){
      const a=i/16*pi,b=(i+1)/16*pi;
      const at=t=>[6*Math.cos(t),13.56,9+6*Math.sin(t)];
      face([at(b),at(a),[0,13.56,9]],i%3?'glass':'lamp');
      rod(at(a),at(b),.66,'gold');
      if(detail)rod(at(a),[0,13.56,9],.13,'gold');
    }
    for(const s of [-1,1]){
      for(let i=0;i<3;i++)column(s*(13.9+i*4.55),13,1,9.3,.77);
      for(let i=0;i<2;i++)column(s*(7.58+i*2.7),13.65,0,17.55,1.01);
      if(detail)for(let i=0;i<5;i++)sphere(s*8.9,14.13,3+i*3.1,.94,.33,.94,'gold',7);
      box(s*19,0,12.4,11.6,16,2.04,'stone','metal');
    }
    ledge(0,0,18.4,24,27.3,1.1,'gold','stone');
    box(0,3.6,19.5,15,13,5.2,'stone','gold');
    for(let i=-4;i<=4;i++)column(i*1.72,10.36,19.6,4.8,.49);
    for(const w of [18.75,15.25,12.5])box(0,4.16,24.67+(19-w)*.29,w,10,.89,'ivory','gold');
    for(let i=0;i<12;i++){
      const a=i*tau/12,x=Math.cos(a),y=Math.sin(a);
      rod([3.56*x,4+3.56*y,26.21],[4.51*x,4+4.51*y,30.96],.39,'gold');
      rod([4.51*x,4+4.51*y,30.96],[0,4,32.6],.3,'glow');
    }
    drum(0,4,26.25,1.96,15.75,'gold',.12,9);
  }
  if(kind==='belarus'){
    box(0,-6,0,38,61,9.7,'sand','zinc');
    box(0,-23,0,54.2,21,10,'stone','metal');
    ledge(0,-23,10,55.6,22,1.1,'ivory','zinc');
    box(0,8,0,36,22,14,'stone','zinc');
    box(0,21,1,26,2,9,'dusk');
    box(0,30,0,38,19,.52,'sand','stone');
    for(let i=-4;i<=4;i++){
      const x=i*4.04,y=27+x*x*.049;
      if(i)column(x,y,.4,10.2,.97);
      if(detail&&i)for(let j=0;j<4;j++)drum(x,y,2.18+1.94*j,1.04,.36,'blue',1.04,10);
      if(i===4)continue;
      const u=x+4.04,v=27+u*u*.049;
      const lintel=z=>[[x,y-2.8,z],[u,v-2.8,z],[u,v+2.8,z],[x,y+2.8,z]];
      skin(lintel(10.49),lintel(12.48),'ivory','stone');
      skin(lintel(10.96),lintel(11.9),'gold','sand');
    }
    drum(0,10,12,11,2.12,'ivory',10,24);
    drum(0,10,14,7.4,10,'shade',7.4,18);
    for(let i=0;i<16;i++)column(9.46*Math.cos(tau*i/16),10+9.46*Math.sin(tau*i/16),14.12,9.4,.71);
    drum(0,10,23.6,10.8,1.58,'ivory',10.8,24);
    drum(0,10,25.1,9.6,3.11,'stone',3.3,24);
    drum(0,10,28.1,2.81,1.43,'gold',2.71,12);
    figure(0,10,29.52,5.01,'gold');
  }
  if(kind==='frontGate'||kind==='backGate'){
    const front=kind==='frontGate',X=front?-5:0,Y=front?-3.31:.12,D=front?7.1:6.48;
    const wall=front?'ivory':'stone';
    function wing(left,right,cy,depth,h){
      const w=right-left,x=(right+left)/2;
      box(x,cy,0,w,depth,h,wall);
      ledge(x,cy,h,w+.28,depth+.34,.4,'stone');
      skin(rect(x,cy,w+.81,depth+.96,h+.4),rect(x,cy,w-depth*.53,.23,h+depth*.28+.64),'metal','zinc');
      if(detail){
        const N=Math.floor(w/4);
        for(let i=0;i<N;i++)for(const r of [-1,1]){
          const u=left+w*(i+.5)/N,v=cy+r*depth/2;
          box(u,v,h*.25,1.31,.24,h*.51,'sand');
          box(u,v+r*.11,h*.31,.96,.16,h*.39,'lamp');
          box(u,v+r*.16,h*.74,1.61,.38,.27,'ivory');
        }
      }
    }
    const header=front?6.48:5.49;
    wing(front?-35.4:-23.18,X-6.49,front?.12:-2.93,front?15.73:6.56,front?5.42:3.18);
    wing(X+6.49,front?34.36:22.3,front?.18:3.29,front?15.58:7.22,front?5.42:3.18);
    for(const [x,w] of [[-5.62,1.77],[1.23,1.96],[5.72,1.58]])box(X+x,Y,0,w,D,header,wall);
    for(const [x,r,h] of [[-2.27,2.52,2.92],[3.58,1.4,1.99]]){
      arch(X+x,Y,h,r,D,header-h,wall,'stone');
      for(const s of [-1,1]){
        for(const k of [-1,1])column(X+x+k*(r+.32),Y+s*D/2,0,h,.28,'stone');
      }
    }
    ledge(X,Y,header,13.55,D+.5,.62,'ivory','metal');
    if(front){
      box(X,Y,7.1,11.44,6.6,4.7,'ivory');
      for(let i=-1;i<=1;i++)for(const r of [-1,1]){
        box(X+i*3.13,Y+r*3.32,8.17,1.27,.18,2.52,'sand');
        box(X+i*3.13,Y+r*3.42,8.3,.83,.21,2.04,'dusk');
        box(X+i*3.13,Y+r*3.52,10.43,1.52,.38,.32,'ivory');
      }
      skin(rect(X,Y,12.55,7.46,11.67),rect(X,Y,6.2,5.28,13.3),'metal','zinc');
      drum(X,Y,13.18,3.54,4.1,'ivory',3.54,8);
      for(const r of [-1,1]){
        sphere(X,Y+3.46*r,15.38,1.35,.17,1.35,'bronze');
        sphere(X,Y+3.54*r,15.38,1.14,.18,1.14,'dusk');
        for(const [u,v] of [[.72,.38],[-.18,.92]])rod([X,Y+3.77*r,15.38],[X+u,Y+3.77*r,15.38+v],.1,'gold');
      }
      drum(X,Y,17.26,3.86,.51,'stone',3.91,8);
      for(let k=0;k<8;k++)column(X+3.16*Math.sin(pi*k/4),Y+3.16*Math.cos(pi*k/4),17.76,3.22,.39);
      drum(X,Y,18.75,1.31,1.93,'bronze',.38,8);
      drum(X,Y,20.98,3.65,.43,'ivory',3.74,8);
      drum(X,Y,21.32,4.06,9.33,'metal',.26,8);
      drum(X,Y,30.51,.19,1.83,'gold',.17,7);
      sphere(X,Y,30.9,.61,.61,.61,'gold');
    }else{
      // The wooden transverse barrel roofs meet at right angles.
      for(const cross of [false,true]){
        const rows=[[4.1,0],[4.4,1.1],[4.04,2.21],[3.05,3.1],[1.4,3.71],[.08,4.82]];
        const edge=(x,h,t)=>cross?[X+x,Y+t*4.06,6.08+h]:[X+t*6.92,Y+x,6.08+h];
        for(const sign of [-1,1])for(let i=0;i<rows.length-1;i++){
          const [u,h]=rows[i],[v,k]=rows[i+1];
          const a=edge(u*sign,h,-1),b=edge(u*sign,h,1),c=edge(v*sign,k,1),d=edge(v*sign,k,-1);
          const roof=[a,b,c,d];
          face(sign===(cross?1:-1)?roof.reverse():roof,'zinc');
          face([a,d,edge(0,k,-1),edge(0,h,-1)],'sand');
          face([b,c,edge(0,k,1),edge(0,h,1)],'stone');
        }
      }
    }
  }

  return faces;
}

// Cached, procedurally generated geometry. One small depth buffer serves all
// buildings. When WebGL is unavailable the same faces are painted in Canvas.
function mesh(kind,detail){
  const key=kind+Number(detail);
  if(meshes.has(key))return meshes.get(key);
  const faces=makeMesh(kind,detail), data=[], bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  const rgb=color=>[color>>16&255,color>>8&255,color&255].map(t=>t/255);
  for(const f of faces){
    const [a,b]=f.pts,c=f.pts.at(-1),u=b.map((v,i)=>v-a[i]),v=c.map((w,i)=>w-a[i]);
    const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const s=Math.hypot(...n)||1;
    f.normal=n.map(t=>t/s);
    f.center=a.map((_,j)=>f.pts.reduce((n,p)=>n+p[j],0)/f.pts.length);
    for(const p of f.pts)for(let i=0;i<3;i++){bounds[i]=Math.min(p[i],bounds[i]);bounds[i+3]=Math.max(p[i],bounds[i+3])}
    const mat=palette[f.mat];
    const glow=['gold','glow','lamp','bronze'].includes(f.mat),glass=['clear','glass'].includes(f.mat);
    f.day=rgb(mat[0]);f.night=rgb(mat[1]);f.type=glow?1:glass?2:0;
    const attr=[...f.normal,...f.day,...f.night,f.type];
    for(let i=1;i<f.pts.length-1;i++)
      for(const p of [a,f.pts[i],f.pts[i+1]])data.push(...p,...attr);
  }
  const value={faces,data:new Float32Array(data),bounds};
  meshes.set(key,value);
  return value;
}
const vertex=`
attribute vec3 point, normal, dayColor, nightColor;
attribute float material;
uniform vec2 rot, tilt, ratio;
uniform vec2 pos;
uniform float night, winter;
varying vec3 color;
void main(){
  vec2 ground=vec2(dot(point.xy,vec2(rot.x,-rot.y)),dot(point.xy,rot.yx));
  float y=ground.y*tilt.x-point.z*tilt.y;
  float depth=ground.y*tilt.y+point.z*tilt.x;
  gl_Position=vec4((vec2(ground.x,y)+pos)*ratio,-depth/260.,1.);
  vec3 n=vec3(dot(normal.xy,vec2(rot.x,-rot.y)),dot(normal.xy,rot.yx),normal.z);
  float sun=dot(n,normalize(vec3(-.72,.38,.8)));
  float sheen=max(0.,dot(n,normalize(vec3(-.31,.81,.61))));
  float shine=pow(sheen,12.);
  vec3 light=mix(vec3(.64,.66,.72),vec3(1.12,1.08,1.01),.31+.69*sun);
  vec3 day=dayColor*max(light,vec3(.53,.58,.64));
  vec3 evening=nightColor*(.67+.27*sun);
  if(material>1.5){
    day+=vec3(.28,.29,.26)*shine;
    evening+=vec3(.27,.44,.55)*shine;
  }else if(material>.5){
    day+=vec3(.33,.31,.23)*shine;
    evening=nightColor*(.87+.22*sheen);
  }else{
    day=mix(day,vec3(.91,.95,.97),winter*smoothstep(.35,.91,n.z)*.89);
    float beam=pow(.5+.5*cos(point.x*1.52),2.)*max(0.,1.-point.z*.05);
    evening+=vec3(.38,.23,.074)*beam*max(.18,1.-abs(n.z));
    evening+=vec3(.033,.06,.12)*max(0.,n.z);
  }
  color=mix(day,evening,night);
}`;
let engine;
function getEngine(){
  if(engine!==undefined)return engine;
  engine=null;
  try{
    const c=document.createElement('canvas');
    const gl=c.getContext('webgl',{antialias:true,alpha:true,depth:true,stencil:false,powerPreference:'low-power'});
    if(!gl)return null;
    const program=gl.createProgram();
    function shader(type,src){
      const obj=gl.createShader(type);
      gl.shaderSource(obj,src);gl.compileShader(obj);
      if(!gl.getShaderParameter(obj,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(obj));
      gl.attachShader(program,obj);gl.deleteShader(obj);
    }
    shader(gl.VERTEX_SHADER,vertex);
    shader(gl.FRAGMENT_SHADER,'precision mediump float; varying vec3 color; void main(){gl_FragColor=vec4(color,1.0);}');
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(0,0,0,0);
    const attrs=['point','normal','dayColor','nightColor','material'].map(name=>gl.getAttribLocation(program,name));
    for(const n of attrs)gl.enableVertexAttribArray(n);
    const loc=Object.fromEntries(['rot','tilt','ratio','pos','night','winter'].map(name=>[name,gl.getUniformLocation(program,name)]));
    const buffers=new WeakMap();
    c.addEventListener('webglcontextlost',event=>{event.preventDefault();engine=null});
    c.addEventListener('webglcontextrestored',()=>{engine=undefined});
    engine={gl,c,program,attrs,loc,buffers};
  }catch{engine=null}
  return engine;
}
function raster(ctx,obj,t,clip){
  const gpu=getEngine();
  if(!gpu)return false;
  const {gl,c,attrs,loc,buffers}=gpu,{x,y,z,ca,sa,cp,sp,night,winter}=t;
  const [left,top,right,bottom]=clip,w=right-left,h=bottom-top;
  if(w<=0||h<=0)return true;
  const density=Math.min(2,Math.max(1.3,ctx.getTransform().a),1536/Math.max(w,h));
  const width=Math.ceil(w*density),height=Math.ceil(h*density);
  if(c.width<width)c.width=Math.ceil(width/128)*128;
  if(c.height<height)c.height=Math.ceil(height/128)*128;
  gl.viewport(0,0,width,height);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  let buf=buffers.get(obj);
  if(!buf){
    buf=gl.createBuffer();if(!buf)return false;
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.bufferData(gl.ARRAY_BUFFER,obj.data,gl.STATIC_DRAW);
    buffers.set(obj,buf);
  }else gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  attrs.forEach((v,i)=>gl.vertexAttribPointer(v,i===4?1:3,gl.FLOAT,false,52,12*i));
  gl.uniform2f(loc.rot,ca,sa);gl.uniform2f(loc.tilt,cp,sp);
  gl.uniform2f(loc.ratio,2*z/w,-2*z/h);
  gl.uniform2f(loc.pos,(x-left-w/2)/z,(y-top-h/2)/z);
  gl.uniform1f(loc.night,night?1:0);gl.uniform1f(loc.winter,winter?1:0);
  gl.drawArrays(gl.TRIANGLES,0,obj.data.length/13);
  ctx.drawImage(c,0,c.height-height,width,height,left,top,w,h);
  return true;
}
function project(t,[u,v,h]){
  return [t.x+t.z*(t.ca*u-t.sa*v),t.y+t.z*((t.sa*u+t.ca*v)*t.cp-h*t.sp)];
}
function flatRender(ctx,obj,t){
  const {ca,sa,cp,sp,night}=t,queue=[];
  for(const f of obj.faces){
    const [u,v,h]=f.center,[nx,ny,nz]=f.normal;
    const light=(ca*nx-sa*ny)*-.62+(sa*nx+ca*ny)*.34+nz*.7;
    const k=night&&f.type===1?1:.8+.24*light;
    queue.push({f,d:(sa*u+ca*v)*sp+h*cp,k});
  }
  ctx.save();ctx.lineJoin='round';ctx.lineWidth=.48;
  for(const {f,k} of queue.sort((a,b)=>a.d-b.d)){
    ctx.beginPath();
    for(const p of f.pts)ctx.lineTo(...project(t,p));
    ctx.closePath();
    ctx.fillStyle=ctx.strokeStyle='rgb('+(night?f.night:f.day).map(x=>Math.min(255,Math.round(255*k*x))).join(',')+')';
    ctx.fill();ctx.stroke();
  }
  ctx.restore();
}
function draw(ctx,b,x,y,z,angle,pitch,season,width,height){
  const l=b.landmark;
  if(!l?.model||z<.16)return false;
  const theta=angle+l.rotation*rad;
  const t={x,y,z,ca:Math.cos(theta),sa:Math.sin(theta),cp:Math.cos(pitch),sp:Math.sin(pitch),night:season===0,winter:season===3};
  let obj=mesh(l.model,z>=1.13);
  const [u,v,h,U,V,H]=obj.bounds;
  const corners=[u,U].flatMap(a=>[v,V].flatMap(c=>[h,H].map(k=>project(t,[a,c,k]))));
  const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]);
  const clip=[Math.max(0,Math.floor(Math.min(...xs))-1),Math.max(0,Math.floor(Math.min(...ys))-1),
    Math.min(width,Math.ceil(Math.max(...xs))+1),Math.min(height,Math.ceil(Math.max(...ys))+1)];
  if(clip[2]<=clip[0]||clip[3]<=clip[1])return true;
  if(!raster(ctx,obj,t,clip))flatRender(ctx,mesh(l.model,false),t);
  b.drawn={t,clip};
  return true;
}
function pick(blocks,x,y){
  for(const b of blocks){
    if(!b.drawn)continue;
    const {t,clip:[l,u,r,d]}=b.drawn;
    if(x<l||x>r||y<u||y>d)continue;
    const obj=mesh(b.landmark.model,t.z>=1.13);
    if(obj.faces.some(f=>contains(f.pts.map(p=>project(t,p)),x,y)))return b;
  }
}
/* Frame the projected model, not just its footprint. Keep room for the
   controls and compensate for the height as the camera turns. */
function frame(b,angle,pitch,w,h,top,base,iso,orbit=false){
  const l=b.landmark,x0=w*.5-Math.min(17,w*.04),y0=(h-(w<560?38:14))/2;
  const cp=Math.cos(pitch),sp=Math.sin(pitch),a=angle+l.rotation*rad;
  const ca=Math.cos(angle),sa=Math.sin(angle);
  const corners=iso&&l.model?mesh(l.model,false).bounds:null;
  let points;
  if(corners){
    const [u,v,z,U,V,Z]=corners;
    points=[u,U].flatMap(x=>[v,V].flatMap(y=>[z,Z].map(t=>[x*Math.cos(a)-y*Math.sin(a),(y*Math.cos(a)+x*Math.sin(a))*cp-t*sp])));
  }else{
    points=b.v.map(([x,y])=>[(x-b.c[0])*ca-(y-b.c[1])*sa,((y-b.c[1])*ca+(x-b.c[0])*sa)*cp]);
  }
  const xs=points.map(t=>t[0]),ys=points.map(t=>t[1]),left=Math.min(...xs),right=Math.max(...xs),up=Math.min(...ys),down=Math.max(...ys);
  const breadth=Math.max(38,right-left),height=Math.max(36,down-up);
  const maxZ=Math.min(base*64,iso?11.2:5.2);
  const z=Math.max(.01,Math.min(maxZ,Math.max(52,w-(w<560?98:140))/breadth,Math.max(48,h-(w<560?189:207))/height));
  const du=(left+right)*.5+(w/2-x0)/z,dv=((up+down)*.5+(top-y0)/z)/cp;
  return [b.c[0]+ca*du+sa*dv,b.c[1]+ca*dv-sa*du,z];
}

function has(key,parkId='21'){
  return (records[parkId]||[]).some(record=>record[0]===key);
}
window.ParkArchitecture={attach,facade,draw,pick,frame,has,geometry:(name,detail=true)=>mesh(name,detail).data};
})();
