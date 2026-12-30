import {effMetres,traceSun,RAD} from './sun-geometry.js?v=20261230a';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(x,b));
function mix(a,b,x) {
  let n=0;
  for(let i=0;i<24;i+=8)n|=Math.round(((a>>>i)&255)*(1-x)+((b>>>i)&255)*x)<<i;
  return '#'+n.toString(16).padStart(6,'0');
}
function colorScheme(date,sun){
  const month=Number(date.slice(5,7)), winter=month===12||month<3,autumn=month>=9&&!winter;
  const day=clamp((sun.alt+6)/16),glow=clamp(1-Math.abs(sun.alt-4)/11);
  const c=(night,noon)=>mix(night,noon,day);
  return {day,glow,c,land:c(0x1e3448,winter?0xe5edf5:autumn?0xdccda4:0xd9dfca),
    grass:c(0x143a38,winter?0xc7d6df:autumn?0xb7af76:0xa6c598),
    tree:c(0x1c4b46,winter?0x8fa6ac:autumn?0xce9144:0x639764),
    crown:c(0x366351,winter?0xf8fcff:autumn?0xf5c963:0xa5c570),
    road:c(0x394b60,winter?0xb8c5d0:0xb1baba),
    shadow:c(0x0a1429,0x354766),top:c(0x526581,0xf6f3e8),
    sky:c(0x0b1635,0x7dbad9),horizon:mix(0xffaf80,0xe6f3ee,1-glow)};
}
export function paint(canvas,state) {
  const {place,face,sun,model,collision,items,date,eye,zoom,yaw}=state;
  const ctx=canvas.getContext('2d'), W=canvas.clientWidth,H=canvas.clientHeight;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  if(!W||!H)return;
  if(canvas.width!==Math.round(W*ratio)||canvas.height!==Math.round(H*ratio)){
    canvas.width=W*ratio;canvas.height=H*ratio;
  }
  ctx.setTransform(ratio,0,0,ratio,0,0);
  const pal=colorScheme(date,sun),{day,c}=pal;
  const own=place.house,T=effMetres(own);
  const light=sun.alt>0,inside=eye!==null;
  const right=[face.ny,-face.nx],out=[face.nx,face.ny];
  const a=yaw*RAD,co=Math.cos(a),si=Math.sin(a);
  const rx=(inside?-1:1)*right[0]*co-out[0]*si, ry=(inside?-1:1)*right[1]*co-out[1]*si;
  const fx=out[0]*co+(inside?-1:1)*right[0]*si,fy=out[1]*co+(inside?-1:1)*right[1]*si;
  const proj=([x,y])=>[(x-face.x)*rx+(y-face.y)*ry,(x-face.x)*fx+(y-face.y)*fy];
  const maxH=Math.max(T,model?effMetres(model):0);
  const scale=Math.min(W/139,(H-92)/Math.max(74,.78*maxH+26))*zoom;
  const pitch=.53,up=Math.sqrt(1-pitch*pitch);
  const centerX=W*.54,centerY=H*.49+Math.min(T,75)*scale*.33;
  const fov=W*.63*zoom, horizon=H*.365;
  const zEye=inside?items[eye].test.z:0;
  const project=(u,v,z=0)=>inside?[W*.5+u*fov/v,horizon+(zEye-z)*fov/v]:
    [centerX+u*scale,centerY+(pitch*v-z*up)*scale];
  const p=(pt,z=0)=>project(...proj(pt),z);
  function polygon(poly,color){
    if(!poly.length)return;
    ctx.beginPath();ctx.moveTo(...poly[0]);
    for(let i=1;i<poly.length;i++)ctx.lineTo(...poly[i]);
    ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }
  function box(x,y,w,h,fill){ctx.fillStyle=fill;ctx.fillRect(x,y,w,h)}
  function oval(x,y,r,fill,ry=r){
    ctx.fillStyle=fill;ctx.beginPath();ctx.ellipse(x,y,r,ry,0,0,Math.PI*2);ctx.fill();
  }
  function stroke(line,col,width){
    ctx.beginPath();ctx.moveTo(...line[0]);for(let i=1;i<line.length;i++)ctx.lineTo(...line[i]);
    ctx.lineJoin='round';ctx.lineWidth=width;ctx.strokeStyle=col;ctx.stroke();
  }
  box(0,0,W,H,pal.land);
  let seed=683;
  const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  if(inside){
    const sky=ctx.createLinearGradient(0,0,0,horizon);
    sky.addColorStop(0,pal.sky);sky.addColorStop(1,day<.15?'#293954':pal.horizon);
    box(0,0,W,horizon+1,sky);
    if(day<.2)for(let i=0;i<80;i++)oval(rand()*W,rand()*horizon,rand()*.9,'#e1e9ffad');
    const forward=sun.x*fx+sun.y*fy;
    if(light&&forward>0){
      const x=W/2+(sun.x*rx+sun.y*ry)*fov/forward,y=horizon-sun.grade*fov/forward;
      if(x>-80&&x<W+80&&y>-120){
        const g=ctx.createRadialGradient(x,y,0,x,y,100);
        g.addColorStop(0,'#fff9c9');g.addColorStop(1,'#ffec9800');
        oval(x,y,100,g);oval(x,y,13,'#fffad1');
      }
    }
  }else{
    for(const ring of place.greens)polygon(ring.map(q=>p(q)),pal.grass);
    for(const road of place.streets){
      const ls=road.pts.map(q=>p(q));if(ls.length<2)continue;
      const width=(road.type===1?10:6)*scale;
      stroke(ls,c(0x526071,0xf1eddd),width+scale*2);stroke(ls,pal.road,width);
      if(scale>1){ctx.setLineDash([4*scale,4*scale]);stroke(ls,c(0x8b96ae,0xf1eddd),.5*scale);ctx.setLineDash([])}
    }
  }
  const blocks=place.buildings.filter(b=>b.m&&(!inside||b.id!==own.id));
  if(model&&!collision)blocks.push(model);
  const order=blocks.map(b=>{
    const [u,v]=proj(b.c);return {b,u,v,z:effMetres(b)};
  }).filter(({b,u,v,z})=>inside?v+b.radius>1&&Math.abs(u)<(v+b.radius)*W/fov+b.radius:
    Math.abs(u)<W*.65/scale+b.radius&&Math.abs(v)<H*.75/scale/pitch+b.radius+z*2);
  // Decorative courtyard planting. Its positions are not cadastral data.
  // Generate it once for this facade so the crowns stay put while rotating.
  const local=(u,v)=>[face.x+right[0]*u+out[0]*v,face.y+right[1]*u+out[1]*v];
  const trees=[];
  let hash=9041;
  const noise=()=>((hash=(1664525*hash+1013904223)>>>0)/4294967296);
  if(!state.garden||state.garden.face!==face){
    const plots=[];
    for(const v of [10,23,36,55,80,110]){
      for(let u=-105;u<106;u+=6+noise()*10){
        const q=local(u,v+noise()*5);
        const size=1.6+noise()*2.2;
        if(noise()>.84)continue;
        if(place.buildings.some(b=>b.id!==own.id&&Math.hypot(q[0]-b.c[0],q[1]-b.c[1])<b.radius*.73))continue;
        plots.push({q,size,tint:noise()});
      }
    }
    state.garden={face,plots};
  }
  for(const tree of state.garden.plots){
    const {q}=tree;
    if(model&&!collision&&Math.hypot(q[0]-model.c[0],q[1]-model.c[1])<model.radius+1)continue;
    const [u,v]=proj(q);
    if(inside&&v<7)continue;
    trees.push({...tree,u,v});
  }
  if(!inside){
    for(const v of [6,29]){
      stroke([p(local(-90,v)),p(local(90,v))],c(0x48576c,0xf4edda),2.1*scale);
    }
    for(const u of [-42,4,43]){
      stroke([p(local(u,6)),p(local(u,29))],c(0x48576c,0xf4edda),1.6*scale);
    }
    if(collision){
      const shape=model.ring.map(q=>p(q));
      polygon(shape,'#ff838459');ctx.setLineDash([6,3]);stroke([...shape,shape[0]],'#af3545',2);ctx.setLineDash([]);
    }
  }
  function drawTree({u,v,size,tint}){
    const [x,y]=project(u,v,0),R=size*(inside?fov/v:scale);
    if(x<-R||x>W+R||y<-R||y>H+4*R)return;
    const h=y-1.6*R;
    oval(x,y,R*1.1,'#0e293633',R*.37);
    box(x-.075*R,h,.15*R,R*1.6,c(0x273440,0x765d4f));
    oval(x,h,R,c(0x122933,0x406d60),R*1.06);
    oval(x+.08*R,h-.2*R,.96*R,pal.tree,1.05*R);
    oval(x-.3*R,h-.37*R,.76*R,pal.tree,.93*R);
    ctx.save();ctx.globalAlpha=.48+.45*tint;
    oval(x+.25*R,h-.67*R,.65*R,pal.crown,.73*R);
    ctx.restore();
  }
  if(!inside&&light){
    ctx.save();ctx.globalAlpha=.23*day;
    for(const {b,z} of order){
      const cast=q=>p([q[0]-sun.x*z/sun.grade,q[1]-sun.y*z/sun.grade]);
      const sides=b.ring.map(q=>p(q)),top=b.ring.map(cast);
      ctx.beginPath();
      for(let i=0;i<sides.length;i++){
        const j=(i+1)%sides.length;
        const [x,y]=sides[i],[u,v]=sides[j];
        if((u-x)*(top[i][1]-y)-(v-y)*(top[i][0]-x)<=0)continue;
        ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.lineTo(...top[j]);ctx.lineTo(...top[i]);ctx.closePath();
      }
      top.forEach((v,i)=>i?ctx.lineTo(...v):ctx.moveTo(...v));ctx.closePath();
      ctx.fillStyle=pal.shadow;ctx.fill();
    }
    ctx.restore();
  }
  // The illustrative crowns follow mapped green areas. They are never used as blockers.
  if(!inside)for(const ring of place.greens){
    for(let i=1;i<ring.length;i++){
      const [x,y]=ring[i-1],[u,v]=ring[i],len=Math.hypot(u-x,v-y);
      for(let t=0;t<len;t+=8+rand()*9){
        const r=(1.9+rand()*1.7)*scale;
        const [px,py]=p([x+(u-x)*t/len+rand()*3,y+(v-y)*t/len+rand()*3]);
        if(px<-20||px>W+20||py<-20||py>H+30)continue;
        oval(px,py,r*1.1,'#0c253240',r*.62);oval(px,py-r,r,pal.tree,r*1.12);
        oval(px-r*.2,py-r*1.5,r*.69,pal.crown);
      }
    }
  }
  // In the window view clip walls against the near plane before projection.
  const walls=[];
  for(const entry of order){
    const {b,z}=entry,flat=b.ring.map(proj);
    const faces=[];
    for(let i=0;i<flat.length;i++){
      let [u,v]=flat[i],[j,l]=flat[(i+1)%flat.length];
      const A=b.ring[i],B=b.ring[(i+1)%flat.length],dx=B[0]-A[0],dy=B[1]-A[1],L=Math.hypot(dx,dy);
      if(L<.01)continue;
      let start=0,end=1;
      if(inside){
        if(v<=.6&&l<=.6)continue;
        if((face.x-A[0])*dy-(face.y-A[1])*dx<=0)continue;
        if(v<=.6)start=(.6-v)/(l-v);
        if(l<=.6)end=(v-.6)/(v-l);
      }else if(j>=u)continue;
      const get=(r,h)=>project(u+(j-u)*r,v+(l-v)*r,h*z);
      const poly=[get(start,0),get(end,0),get(end,1),get(start,1)];
      if(poly.every(([x])=>x<-2)||poly.every(([x])=>x>W+2))continue;
      faces.push({b,get,start,end,poly,L,depth:(v+l)/2,dot:(sun.x*dy-sun.y*dx)/L,A,dx,dy,i});
    }
    entry.faces=faces.sort((x,y)=>x.depth-y.depth);
    if(inside)walls.push(...faces);
  }
  function paintWall({b,get,poly,L,dot,i,start,end,A,dx,dy}){
    const original=b.id===own.id,newBlock=b===model;
    const sunlit=light&&dot>0,night=day<.45;
    const skin=newBlock?(collision?0xc84a54:0xd58253):original?0xffedcd:0xd9dcd4;
    const bright=c(newBlock?0x744240:original?0x435777:0x384a67,skin);
    const dim=mix(newBlock?0xa35e50:0x7890a9,0x253651,1-day);
    const width=Math.abs(poly[1][0]-poly[0][0]),height=Math.abs(poly[0][1]-poly[3][1]);
    polygon(poly,sunlit?bright:dim);
    if(width<3||height<6||!b.f)return;
    const cols=Math.max(1,Math.min(95,Math.round(L/3.3)));
    const pane=(u,v,w,h,col)=>polygon([get(u,v),get(u+w,v),get(u+w,v+h),get(u,v+h)],col);
    if(height/b.f<1.6||width/cols<1.3)return;
    const lo=Math.ceil(start*cols),hi=Math.floor(end*cols),count=Math.min(120,b.f);
    for(let j=lo;j<hi;j++){
      const x=j/cols;
      if(j%6===0&&original)pane(x,0,1/cols,1,sunlit?c(0x324765,0xe0b28a):c(0x253349,0x68819a));
      const balcony=original&&j%6===3;
      const pu=get(x,0)[0];if(pu<-80||pu>W+80)continue;
      for(let k=0;k<count;k++){
        const y=k/count,v=((j*137+k*257+i*77+j*k*39)%101)/101;
        let glass=night?(v>.54?'#ffd88f':'#152b46'):sunlit?(v>.4?'#547892':'#779bb1'):(v>.3?'#3f5871':'#4c6886');
        if(original&&night&&v>.84)glass='#fff0bb';
        const wx=x+.17/cols,wy=y+.22/count;
        pane(wx,wy,.66/cols,.57/count,glass);
        if(width/cols>7&&height/count>5){
          pane(wx,wy+.48/count,.66/cols,.09/count,'#10223341');
          pane(wx+.25/cols,wy,.05/cols,.57/count,'#ebe6dc99');
          if(balcony)pane(x+.04/cols,y+.08/count,.92/cols,.21/count,c(0x556376,0xc3b7a7));
        }
      }
    }
    // Project the cap and sides of the scenario onto the selected facade.
    if(original&&model&&!collision&&sunlit&&dot>.001){
      const cap=[],base=[],h=effMetres(model);
      for(const [x,y] of model.ring){
        const t=((x-A[0])*dy-(y-A[1])*dx)/(L*dot);
        if(t<=0)return;
        const q=((x-t*sun.x-A[0])*dx+(y-t*sun.y-A[1])*dy)/(L*L);
        cap.push(get(q,(h-t*sun.grade)/T));base.push(get(q,-t*sun.grade/T));
      }
      const pts=[...cap,...base].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
      function half(arr){
        const list=[];
        for(const z of arr){
          while(list.length>=2){
            const x=list.at(-2),y=list.at(-1);
            if((y[0]-x[0])*(z[1]-x[1])>(y[1]-x[1])*(z[0]-x[0]))break;
            list.pop();
          }
          list.push(z);
        }
        list.pop();return list;
      }
      ctx.save();ctx.beginPath();poly.forEach((q,j)=>j?ctx.lineTo(...q):ctx.moveTo(...q));ctx.closePath();ctx.clip();
      polygon([...half(pts),...half(pts.reverse())],'#122e5685');ctx.restore();
    }
  }
  if(inside){
    const layers=walls.concat(trees.map(t=>({...t,depth:t.v})));
    layers.sort((a,b)=>b.depth-a.depth).forEach(x=>x.b?paintWall(x):drawTree(x));
    const haze=ctx.createLinearGradient(0,horizon-42,0,horizon+30);
    haze.addColorStop(0,'#b4d2ec00');haze.addColorStop(.60,day>.4?'#dcebf42b':'#9382b321');haze.addColorStop(1,'#cee5fc00');
    box(0,horizon-42,W,72,haze);
  }else{
    for(const layer of order.concat(trees).sort((a,b)=>a.v-b.v)){
      if(!layer.b){drawTree(layer);continue}
      const {b,z,faces}=layer;
      const isHome=b.id===own.id;
      const isModel=b===model;
      const pts=b.ring.map(q=>p(q,z));
      ctx.save();
      if(!isHome&&!isModel){
        const [x,y]=p(b.c,z/2);
        if(Math.abs(x-centerX)<b.radius*scale+25&&Math.abs(y-H/2)<z*scale*.5+60&&proj(b.c)[1]>0)ctx.globalAlpha=.12;
      }
      faces.forEach(paintWall);
      const roof=isModel?c(0x905655,collision?0xff6759:0xefad7b):isHome?pal.top:c(0x425770,0xd7deda);
      polygon(pts,roof);stroke([...pts,pts[0]],isHome?'#fff5ce':isModel?'#ffd3ab':'#758c9d88',isHome||isModel?1.6:.7);
      if((isHome||isModel)&&scale>1.3){
        const center=b.c;
        const lip=b.ring.map(([x,y])=>p([x+(center[0]-x)*.053,y+(center[1]-y)*.053],z));
        ctx.save();ctx.beginPath();pts.forEach(([a,q],j)=>j?ctx.lineTo(a,q):ctx.moveTo(a,q));ctx.closePath();ctx.clip();
        stroke([...lip,lip[0]],c(0x303f54,0xb7bbb5),1.1);
        for(let i=0;i<b.ring.length;i++){
          const [x,y]=b.ring[i],[u,v]=b.ring[(i+1)%b.ring.length];
          const L=Math.hypot(u-x,v-y);
          if(L<17)continue;
          for(let k=8;k<L-4;k+=19){
            const q=(r,h)=>p([x+((u-x)*r-(v-y)*h)/L,y+((v-y)*r+(u-x)*h)/L],z);
            polygon([q(k,1.4),q(k+3,1.4),q(k+3,3.8),q(k,3.8)],c(0x384459,0x959e9f));
            polygon([q(k,1.9),q(k+2.6,1.9),q(k+2.6,3.8),q(k,3.8)],c(0x697b93,0xe3e8e4));
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }
    const fog=ctx.createLinearGradient(0,0,0,H*.52);
    fog.addColorStop(0,day>.3?'#eef5f1ad':'#223555a6');fog.addColorStop(1,'#ced4d600');box(0,0,W,H*.52,fog);
  }
  if(pal.glow>0){ctx.globalAlpha=.16*pal.glow;box(0,0,W,H,'#ff9b56');ctx.globalAlpha=1}
  if(!inside){
    ctx.font='600 13px Plex,Arial,sans-serif';ctx.textBaseline='middle';
    const pts=items.map(d=>p([face.x,face.y],d.test.z));
    const onRight=model&&proj(model.c)[0]<0;
    for(let i=0;i<2;i++){
      const [x,y]=pts[i],f=items[i].f;
      if(x<0||x>W||y<0||y>H)continue;
      const label=f+' эт.',width=ctx.measureText(label).width+29;
      const rightSide=Math.abs(pts[1][1]-pts[0][1])<32?i===0:onRight;
      const x0=rightSide?x+21:x-width-21;
      const color=traceSun(items[i].test,sun)?'#9ab0d4':'#ffd76b';
      stroke([[x,y],[rightSide?x0:x0+width,y]],'#0c1a34',2);
      ctx.fillStyle='#0b1730';ctx.beginPath();ctx.roundRect(x0,y-13,width,26,6);ctx.fill();
      oval(x0+12,y,4,color);ctx.fillStyle='#fff';ctx.fillText(label,x0+21,y);
      oval(x,y,6,'#0b1835');oval(x,y,4,color);
    }
  }
}
