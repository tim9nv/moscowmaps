/* MSK Atlas. A perspective camera over the same park footprints as the plan.
   The miniature is intentionally stylised. No photographic panoramas or
   external model files. Buffers and shadows are prepared only on demand. */
(() => {
'use strict';
const rad=Math.PI/180, tau=2*Math.PI;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const skyVS=`
attribute vec2 p;
varying vec2 uv;
void main(){uv=p;gl_Position=vec4(p,1.,1.);}
`;
const skyFS=`
precision highp float;
varying vec2 uv;
uniform float time;
uniform vec3 lens;
uniform vec2 rot;
float hash(vec2 p){return fract(sin(dot(mod(p,26.67),vec2(12.9898,78.233)))*43758.5453);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);
}
void main(){
  float y=(uv.y-lens.z)/lens.y;
  vec3 ray=normalize(vec3(uv.x/lens.x,1.,y));
  float h=ray.z;
  vec3 sunset=mix(vec3(1.,.839,.65),vec3(.39,.66,.85),1.-exp(-max(0.,h)*4.0));
  vec3 evening=mix(vec3(.585,.403,.526),vec3(.042,.083,.203),1.-exp(-max(0.,h)*7.4));
  vec3 col=mix(sunset,evening,time);
  vec2 k=vec2(atan(ray.x,ray.y)+atan(rot.y,rot.x),h);
  vec2 q=k*vec2(2.6,12.);
  float clouds=noise(q)*.55+noise(q*2.6)*.3+noise(q*5.5)*.15;
  col+=smoothstep(.48,.78,clouds)*vec3(.14,.125,.11)*mix(1.,.3,time)*smoothstep(0.,.16,h);
  vec2 sun=vec2(sin(k.x-.31),h-.23);
  float glare=exp(-length(sun)*6.8)*.45;
  col+=glare*vec3(1.,.84,.5)*(1.-time);
  vec2 cell=k*161.;
  float star=step(.992,hash(floor(cell)))*(1.-smoothstep(.03,.25,length(fract(cell)-.5)));
  col+=star*time*smoothstep(.04,.31,h)*.79;
  gl_FragColor=vec4(col,1.);
}
`;
const attrs=`
attribute vec3 p,n,day,night;
attribute float material;
uniform vec2 center;
const vec2 ray=vec2(.34,1.08);
`;
const shadowVS=attrs+`
varying float h;
void main(){
  h=p.z/600.;
  gl_Position=vec4((p.xy-center-ray*p.z)/192.,1.-2.*h,1.);
}
`;
const shadowFS=`
precision highp float;
varying float h;
void main(){gl_FragColor=vec4(floor(h*255.)/255.,fract(h*255.),0.,1.);}
`;
const sceneVS=attrs+`
uniform vec2 rot,tilt;
uniform float distanceToTarget,level,fogStart;
uniform vec3 lens;
varying vec3 world,normal,lightDay,lightNight,shadowPos;
varying float type,depth,fade;
void main(){
  vec3 d=p-vec3(center,level);
  float side=d.x*rot.x-d.y*rot.y;
  float front=dot(d.xy,rot.yx);
  float up=d.z*tilt.y-front*tilt.x;
  float w=distanceToTarget-front*tilt.y-d.z*tilt.x;
  gl_Position=vec4(side*lens.x,up*lens.y+lens.z*w,w*1.00066-1.6,w);
  world=p;
  normal=n;
  type=material;
  depth=w;
  fade=length(d.xy);
  lightDay=day;lightNight=night;
  shadowPos=vec3((p.xy-center-ray*p.z)/384.+.5,p.z);
}
`;
const sceneFS=`
precision highp float;
uniform float time;
uniform vec2 groundOrigin;
uniform float groundWidth;
uniform sampler2D terrain;
uniform sampler2D shadows;
uniform vec3 eye;
varying vec3 world,normal,lightDay,lightNight,shadowPos;
varying float type,depth,fade;
float shadowAt(vec2 uv,float z) {
  vec2 raw=texture2D(shadows,uv).rg;
  return step(z+.29,(raw.r+raw.g/255.)*600.);
}
void main(){
  vec3 n=normalize(normal),v=normalize(eye-world);
  if(dot(n,v)<0.)n=-n;
  vec3 sun=normalize(vec3(.34,1.08,1.)),halfway=normalize(sun+v);
  float highlight=pow(max(0.,dot(n,halfway)),24.);
  float diffuse=max(0.,dot(n,sun));
  vec2 st=shadowPos.xy;float shade=0.;
  if(max(abs(st.x-.5),abs(st.y-.5))<.493){
    vec2 k=vec2(.00042,0.);
    shade=(shadowAt(st-k.xy,shadowPos.z)+shadowAt(st+k.xy,shadowPos.z)+shadowAt(st+k.yx,shadowPos.z)+shadowAt(st-k.yx,shadowPos.z))*.25;
  }
  float lit=(1.-shade*.84);
  vec3 day=lightDay*(vec3(.59,.62,.7)+vec3(.55,.48,.36)*diffuse*lit);
  vec3 dusk=lightNight*(vec3(.61,.65,.79)+vec3(.49,.43,.33)*diffuse*lit);
  if(type<.5){
    float uplight=exp(-mod(max(.01,world.z),18.)*.108);
    float beam=.5+.5*cos((world.x-world.y)*1.12);
    dusk+=vec3(.5,.32,.115)*uplight*(.43+.57*beam)*(1.-abs(n.z));
    dusk+=vec3(.032,.066,.136)*max(n.z,0.);
    day*=.84+.16*smoothstep(0.,14.,world.z);
  }else if(type<1.5){
    day+=vec3(1.,.91,.56)*highlight*.57*lit;
    dusk=lightNight*(.81+.34*diffuse)+highlight*vec3(.6,.5,.3);
  }else if(type<2.5){
    float rim=pow(1.-abs(dot(v,n)),2.);
    vec3 r=reflect(-v,n);
    float gleam=smoothstep(.92,.98,cos(18.*r.z))*.17;
    day=lightDay*vec3(.86,.95,1.)+(.32*rim+.52*highlight+gleam)*lit;
    dusk=lightNight*(.59+.42*abs(n.z))+vec3(.38,.57,.76)*(rim+.49*highlight+gleam);
  }else if(type<3.5){
    vec2 t=(world.xy-groundOrigin)/groundWidth+.5;
    vec4 ink=texture2D(terrain,t);
    // Let distant paths dissolve into the skyline before the texture edge.
    float edge=smoothstep(.40,.50,max(abs(t.x-.5),abs(t.y-.5)));
    float warm=ink.a*(1.-edge);
    vec3 ground=mix(ink.rgb,vec3(.69,.69,.62),edge);
    day=ground*mix(vec3(.61,.64,.76),vec3(1.08,1.02,.92),lit);
    dusk=ground*vec3(.21,.32,.47)+vec3(.042,.047,.107)+vec3(.65,.38,.119)*warm;
  }else if(type<4.5){
    day=lightDay*(.75+.4*diffuse*lit);
    dusk=lightNight*(.6+.5*diffuse);
  }else if(type<5.5){
    day*=.92;dusk*=.79;
  }else if(type<6.5){
    float ripples=sin((world.x*.84+world.y*2.15)*4.)*sin(world.y*.34+world.x*4.);
    day=vec3(.21,.51,.61)+.14*ripples;dusk=vec3(.075,.234,.34)+.06*ripples;
  }
  if(type>11.5){
    // Narrow vertical glazing and bands for tall modern towers.
    vec2 g=fract(lightNight.xy);
    vec3 mirrored=reflect(-v,n);
    float sill=smoothstep(.04,.085,g.y)*(1.-smoothstep(.88,.965,g.y));
    float mullion=smoothstep(.018,.064,g.x)*smoothstep(.018,.064,1.-g.x);
    float panel=fract(sin(floor(lightNight.x*.5)*2.12+lightNight.z)*321.43);
    float gleam=pow(max(0.,dot(mirrored,sun)),12.);
    vec3 tint=type>12.5?vec3(.59,.53,.42):vec3(.26,.46,.59);
    vec3 glass=mix(tint,vec3(.81,.8,.75),clamp(.24+mirrored.z*.39+.27*panel,0.,1.));
    day=mix(lightDay*.78,glass*(.7+.24*diffuse)+gleam*.38,sill*mullion);
    float inside=step(.73,fract(sin(dot(floor(lightNight.xy*vec2(.31,1.)),vec2(17.37,63.31)))*4819.23));
    dusk=mix(vec3(.16,.19,.28),mix(tint*.37,vec3(.96,.75,.47),inside),sill*mullion);
  }else if(type>8.5){
    // Glazing, a long ribbon or loading bays on known public buildings.
    // The effect is deliberately distinct from an apartment window grid.
    vec2 g=fract(lightNight.xy);
    float line=smoothstep(.02,.07,g.x)*smoothstep(.02,.07,1.-g.x);
    float band=smoothstep(.17,.22,g.y)*(1.-smoothstep(.78,.83,g.y));
    if(type>10.5)band=smoothstep(.64,.69,g.y)*(1.-smoothstep(.85,.90,g.y));
    else if(type>9.5)band=smoothstep(.04,.08,g.y)*(1.-smoothstep(.91,.97,g.y));
    float windows=band*line*(1.-smoothstep(220.,500.,depth));
    day=mix(day,vec3(.29,.393,.49)*(.72+.42*lit)+vec3(.24,.18,.1)*highlight,windows);
    dusk=mix(day*vec3(.27,.32,.46)+vec3(.025,.034,.052),vec3(.22,.32,.475)+vec3(.48,.22,.086)*step(.82,fract(sin(floor(lightNight.x)*13.)*41.)),windows);
  }else if(type>6.5){
    // On residential walls the last colour attribute carries local bay,
    // actual storey and a building seed. Smooth out windows at a distance.
    vec2 grid=lightNight.xy;
    float seed=lightNight.z;
    vec2 cell=floor(grid);
    vec2 uv=fract(grid);
    float detail=1.-smoothstep(235.,705.,depth);
    float aa=clamp(.004+depth*.00017,.009,.19);
    float bay=abs(uv.x-.5),floorY=abs(uv.y-.515);
    float glass=max(bay-.245,floorY-.25);
    float win=(1.-smoothstep(-aa,aa,glass))*detail;
    float casing=1.-smoothstep(-aa,aa,glass-.044);
    float hash=fract(sin(dot(cell,vec2(67.31,13.7))+seed*23.)*817.31);
    float row=fract((cell.x+seed*3.)*.25);
    float seam=1.-smoothstep(0.,aa+.015,min(.5-bay,abs(uv.y-.008)));
    float stair=1.-step(.22,row);
    float panel=step(7.5,type);
    vec3 base=day;
    base*=1.-.068*seam*detail;
    base=mix(base,base*vec3(.75,.775,.82),stair*.59);
    base=mix(base,base*vec3(.81,.8,.785),panel*step(.49,row));
    base+=vec3(.082)*casing*detail;
    vec3 reflected=mix(vec3(.21,.29,.35),vec3(.54,.65,.72),.38*hash+max(.0,v.z)*.43);
    reflected*=.58+.39*lit;
    float bar=(1.-smoothstep(.0,.019+aa,bay))*step(.42,detail);
    day=mix(base,mix(reflected,base,.54*bar),win);
    float on=step(.51,hash);
    vec3 room=mix(vec3(.92,.54,.22),vec3(1.,.844,.535),fract(seed+hash*8.));
    dusk=mix(base*vec3(.245,.31,.465)+vec3(.014,.02,.048),mix(vec3(.052,.098,.172),room,on),win);
    dusk+=room*on*max(0.,.26-glass)*.19*detail;
    day*=.72+.28*smoothstep(0.,7.,world.z);
  }
  float radius=length(world.xy-groundOrigin);
  float fog=1.-exp(-pow(max(0.,radius-78.)*.00203,1.72));
  vec3 horizon=mix(vec3(1.,.839,.65),vec3(.585,.403,.526),time);
  vec3 rgb=mix(day,dusk,time);
  gl_FragColor=vec4(mix(rgb,horizon,clamp(fog,0.,1.)),1.);
}
`;
function shaderProgram(gl,vs,fs){
  const prog=gl.createProgram();
  for(const [type,txt] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
    const sh=gl.createShader(type);
    gl.shaderSource(sh,txt);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(prog,sh);gl.deleteShader(sh);
  }
  gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
  const loc={};
  for(let i=0;i<gl.getProgramParameter(prog,gl.ACTIVE_UNIFORMS);i++){
    const name=gl.getActiveUniform(prog,i).name;
    loc[name]=gl.getUniformLocation(prog,name);
  }
  return {prog,loc};
}
// Every ground layer uses the same metre grid as the directory of parks.
function groundTexture(park,blocks,trees,center){
  const c=document.createElement('canvas'),s=2048,w=1024;
  c.width=c.height=s;
  const g=c.getContext('2d',{alpha:false});
  const [x0,y0]=center;g.scale(s/w,s/w);g.translate(w/2-x0,w/2-y0);
  g.lineJoin=g.lineCap='round';
  g.fillStyle='#b9b8a8';g.fillRect(x0-w/2,y0-w/2,w,w);
  function paint(paths,color,width=0){
    g.beginPath();
    for(const pts of paths){
      if(!pts?.length)continue;
      g.moveTo(...pts[0]);
      for(let j=1;j<pts.length;j++)g.lineTo(...pts[j]);
      if(!width)g.closePath();
    }
    if(width){g.strokeStyle=color;g.lineWidth=width;g.stroke()}
    else {g.fillStyle=color;g.fill('evenodd')}
  }
  paint(park.b,'#96ac77');
  paint(park.woods||[],'#678658');
  park.surface?.(g,paint,center,blocks);
  const roads=(park.roads||[]).map(r=>r[1]);
  paint(roads,'#d7cdb5',12);paint(roads,'#7c7c75',9);paint(roads,'#d6ceae',.26);
  for(const [k,lines] of Object.entries(park.t)){
    const width=k==='avenue'?9:k==='paved'?3.3:1.75;
    paint(lines,'#777c6494',width+.9);paint(lines,k==='unpaved'?'#d2b88e':'#dfd2b5',width);
  }
  const lamp=[];
  for(const b of blocks){
    if(!b.landmark?.model)continue;
    g.save();g.translate(...b.c);g.rotate(b.landmark.rotation*rad);
    const xs=[],ys=[];
    for(const [x,y] of b.v){
      const a=b.landmark.rotation*rad,u=x-b.c[0],v=y-b.c[1];
      xs.push(u*Math.cos(a)+v*Math.sin(a));ys.push(v*Math.cos(a)-u*Math.sin(a));
    }
    const a=Math.min(...xs)-4,f=Math.max(...xs)+4,l=Math.min(...ys)-3,r=Math.max(...ys)+7;
    g.fillStyle='#d2c7af';g.fillRect(a,l,f-a,r-l);
    const xx=b.landmark.model==='cosmos'?34:Math.min(f,30);
    g.fillStyle='#e7dabe';g.fillRect(-xx,r-7,xx*2,24);
    g.strokeStyle='#bfb298';g.lineWidth=.27;
    for(let i=-xx;i<xx;i+=4){g.beginPath();g.moveTo(i,r-7);g.lineTo(i,r+17);g.stroke()}
    for(let i=r-7;i<=r+17;i+=4){g.beginPath();g.moveTo(-xx,i);g.lineTo(xx,i);g.stroke()}
    const m=g.getTransform();
    for(const x of [-xx+1,xx-1])for(const y of [r+12,r]){
      const p=m.transformPoint({x,y});lamp.push([Math.round(p.x),Math.round(p.y)]);
    }
    g.restore();
  }
  for(const lake of park.water?.p||[])paint(lake,'#538592');
  paint(park.water?.l||[],'#588995',4);
  for(const b of blocks){
    const footprint=b.holes?[b.v,...b.holes]:[b.v];
    paint(footprint,'#68664d70',2.24);paint(footprint,'#77735d');
  }
  g.fillStyle='#39542e6b';
  for(const t of trees){
    if(Math.max(Math.abs(t.x-x0),Math.abs(t.y-y0))>520)continue;
    g.beginPath();g.ellipse(t.x,t.y,3.8*t.size,3.8*t.size,0,0,tau);g.fill();
  }
  for(const line of park.lights||Object.values(park.t).flat()){
    let carry=0;
    for(let i=1;i<line.length;i++){
      const [x,y]=line[i-1],[u,v]=line[i],len=Math.hypot(u-x,v-y);
      if(!len)continue;
      for(let j=22-carry;j<len;j+=22){
        const px=x+(u-x)*j/len,py=y+(v-y)*j/len;
        if(Math.max(Math.abs(px-x0),Math.abs(py-y0))<325)lamp.push([Math.round((px-x0)*2+s/2),Math.round((py-y0)*2+s/2)]);
      }
      carry=(carry+len)%22;
    }
  }
  const data=g.getImageData(0,0,s,s),a=data.data;
  for(let i=3;i<a.length;i+=4)a[i]=0;
  for(const [x,y] of lamp){
    if(x<26||x>=s-26||y<26||y>=s-26)continue;
    for(let j=-22;j<=22;j++)for(let i=-22;i<=22;i++){
      const n=((y+j)*s+x+i)*4+3;
      a[n]=Math.max(a[n],Math.round(171*Math.exp(-(i*i+j*j)*.009)));
    }
  }
  return {data,w};
}
const rgb=v=>[(v>>16)/255,(v>>8&255)/255,(v&255)/255];
function scenery(park,blocks,trees,focus){
  const out=[],models=[],origin=focus.c;
  const dist=(x,y)=>Math.hypot(x-origin[0],y-origin[1]);
  function face(p,q,r,mat,night,type=5,norm){
    const u=q.map((x,i)=>x-p[i]),v=r.map((x,i)=>x-p[i]);
    const n=norm||[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const d=Math.hypot(...n)||1,attr=[...n.map(x=>x/d),...rgb(mat),...rgb(night),type];
    for(const pt of [p,q,r])out.push(pt[0],pt[1],pt[2],...attr);
  }
  function quad(a,b,c,d,mat,night,type){
    face(a,b,c,mat,night,type);face(a,c,d,mat,night,type);
  }
  const R=2410,[x,y]=origin;
  quad([x-R,y-R,0],[x+R,y-R,0],[x+R,y+R,0],[x-R,y+R,0],0xffffff,0x737373,3);
  function tube(x,y,z,r,h,r1,steps,mat,night,type){
    for(let i=0;i<steps;i++){
      const at=(k,r,dz)=>[x+r*Math.cos(tau*k/steps),y+r*Math.sin(tau*k/steps),z+dz];
      quad(at(i,r,0),at(i+1,r,0),at(i+1,r1,h),at(i,r1,h),mat,night,type);
      if(r1)face(at(i,r1,h),at(i+1,r1,h),[x,y,z+h],mat,night,type);
    }
  }
  function wall(p,q,h,colour,b){
    const dx=q[0]-p[0],dy=q[1]-p[1],length=Math.hypot(dx,dy);
    if(length<.1)return;
    const attr=[dy/length,-dx/length,0,...rgb(colour)];
    const tower=h>=128&&(!b.year||b.year>=1990)&&b.use!=='i';
    const bays=Math.max(1,Math.round(length/(tower?1.52:b.use==='o'?2.22:b.year>=2000?3.15:3.34)));
    const type=tower?(b===focus?13:12):b.use==='o'?10:b.use==='i'?11:b.use==='s'?9:b.year>=2000?8:7;
    const levels=b.f||b.bays||(tower?Math.round(h/3.75):1);
    const a=[...p,0,...attr,0,0,b.seed,type],d=[...p,h,...attr,0,levels,b.seed,type];
    const c=[...q,h,...attr,bays,levels,b.seed,type],r=[...q,0,...attr,bays,0,b.seed,type];
    out.push(...a,...r,...c,...a,...c,...d);
  }
  for(const b of blocks){
    const d=dist(...b.c);
    if(d>840+b.rad)continue;
    if(b.landmark?.model){
      const l=b.landmark,a=l.rotation*rad,c=Math.cos(a),s=Math.sin(a);
      const data=ParkArchitecture.geometry(l.model,b===focus||d<210).slice();
      for(let j=0;j<data.length;j+=13){
        const x=data[j],y=data[j+1],nx=data[j+3],ny=data[j+4];
        data[j]=b.c[0]+x*c-y*s;data[j+1]=b.c[1]+x*s+y*c;
        data[j+3]=nx*c-ny*s;data[j+4]=nx*s+ny*c;
      }
      models.push(data);continue;
    }
    const h=b.m||(b.f?b.f*3:b.inside?3.6:1.6);
    const color=b.color||(b.inside?0xddd0b4:0xc2bbb0);
    for(const outline of [b.v,...(b.holes||[])])for(let i=0;i<outline.length;i++){
      const p=outline[i],q=outline[(i+1)%outline.length];
      if((b.use||b.residential&&b.f>=1||park.urban&&h>=128)&&b.seed!=null&&h>2.2&&d<580)wall(p,q,h,color,b);
      else quad([...p,0],[...q,0],[...q,h],[...p,h],color,0x4c5064);
      if(h>4&&d<320){
        const selected=b===focus&&park.urban;
        quad([...p,h-(selected?1.1:.35)],[...q,h-(selected?1.1:.35)],[...q,h+.01],[...p,h+.01],selected?0xffbb4a:0xf7edd8,selected?0xffb640:0x9c8b7b,selected?1:5);
      }
    }
    if(park.urban&&d<380)park.detail?.(b,h,quad,face,b===focus);
    if(b.mesh&&b.holes){
      const v=[b.v,...b.holes].flat().map(([x,y])=>[x,y,h]);
      for(let j=0;j<b.mesh.length;j+=3)face(v[b.mesh[j]],v[b.mesh[j+1]],v[b.mesh[j+2]],b.roofColor,b.duskColor||0x3f5069);
      continue;
    }
    // Ear clipping supports concave plans, never a fan across a courtyard.
    const ring=b.v.slice(),roofColor=b.roofColor||0xb8b3a5,duskColor=b.duskColor||0x3f5069;
    const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    while(ring.length>2){
      let ear=false;
      for(let i=0;i<ring.length;i++){
        const a=ring[(i+ring.length-1)%ring.length],b=ring[i],c=ring[(i+1)%ring.length];
        if(cross(a,b,c)<0)continue;
        if(ring.some(p=>p!==a&&p!==b&&p!==c&&cross(a,b,p)>0&&cross(b,c,p)>0&&cross(c,a,p)>0))continue;
        face([...a,h],[...b,h],[...c,h],roofColor,duskColor);
        ring.splice(i,1);ear=true;break;
      }
      if(!ear)break;
    }
  }
  for(const t of trees){
    const d=dist(t.x,t.y);
    if(d>540||t.level>.6&&d>180)continue;
    const r=2.83*t.size;
    const day=[0x63833c,0x779444,0x47724d,0x658856,0x8caa4a,0x50724e][t.k];
    tube(t.x,t.y,.05,r*.088,r*1.12,r*.07,4,0x71583a,0x30303a,4);
    if(t.k<=1){
      tube(t.x,t.y,r*.61,r*.8,r*2.52,0,7,day,0x213f3d,4);
      tube(t.x,t.y,r*1.46,r*.61,r*2.16,0,7,day,0x244439,4);
    }else{
      tube(t.x,t.y,r*.69,r*.31,r*.91,r,7,day,0x203f3b,4);
      tube(t.x,t.y,r*1.6,r,r*1.01,r*.63,7,day,0x2d4943,4);
      tube(t.x,t.y,r*2.61,r*.63,r*.29,r*.09,7,day,0x385345,4);
    }
  }
  for(const [x,y,k,r] of park.lm||[]){
    if(k!=='fountain'||dist(x,y)>420)continue;
    tube(x,y,0,r,.63,r,26,0xafa595,0x516180,5);
    tube(x,y,.64,r*.93,.04,r*.93,26,0x448990,0x255375,6);
    tube(x,y,.69,r*.19,Math.min(3,r*.28),r*.072,10,0xdbb567,0xdeb566,1);
  }
  const all=new Float32Array(out.length+models.reduce((n,m)=>n+m.length,0));
  all.set(out);let offset=out.length;
  for(const m of models){all.set(m,offset);offset+=m.length}
  return all;
}

function engine(canvas){
  const gl=canvas.getContext('webgl',{antialias:true,alpha:false,depth:true,powerPreference:'high-performance'});
  if(!gl)return null;
  const scene=shaderProgram(gl,sceneVS,sceneFS),shadow=shaderProgram(gl,shadowVS,shadowFS),sky=shaderProgram(gl,skyVS,skyFS);
  const buffer=gl.createBuffer(),backdrop=gl.createBuffer(),ground=gl.createTexture(),depth=gl.createTexture();
  gl.bindBuffer(gl.ARRAY_BUFFER,backdrop);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  function tex(t,u,f){
    gl.activeTexture(gl.TEXTURE0+u);gl.bindTexture(gl.TEXTURE_2D,t);
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
    for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,f);
  }
  tex(depth,1,gl.NEAREST);
  const size=Math.min(1536,gl.getParameter(gl.MAX_TEXTURE_SIZE));
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  const fb=gl.createFramebuffer(),rb=gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.bindRenderbuffer(gl.RENDERBUFFER,rb);
  gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,size,size);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,depth,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return null;
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  let length=0,center=[0,0],width=1;
  function enable({prog},attr,n,step=0,offset=0){
    const i=gl.getAttribLocation(prog,attr);
    if(i===-1)return;
    gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,step,offset);
  }
  function apply(program){
    gl.useProgram(program.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(const [j,key] of ['p','n','day','night','material'].entries())enable(program,key,j===4?1:3,52,12*j);
    gl.uniform2f(program.loc.center,...center);
  }
  function setup(view,b){
    center=b.c;
    const geo=scenery(view.park,view.blocks,view.trees,b);
    length=geo.length/13;
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,geo,gl.STATIC_DRAW);
    const map=groundTexture(view.park,view.blocks,view.trees,center);width=map.w;
    tex(ground,0,gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,map.data.width,map.data.height,0,gl.RGBA,gl.UNSIGNED_BYTE,map.data.data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.viewport(0,0,size,size);
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    apply(shadow);gl.drawArrays(gl.TRIANGLES,0,length);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.useProgram(scene.prog);
    gl.uniform1i(scene.loc.terrain,0);gl.uniform1i(scene.loc.shadows,1);
    gl.uniform2f(scene.loc.groundOrigin,...center);gl.uniform1f(scene.loc.groundWidth,width);
  }
  function render(camera){
    const {turn,tilt,range,level,dark}=camera;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    const dpr=Math.min(devicePixelRatio,2,Math.sqrt(2350000/(w*h)));
    const W=Math.round(w*dpr),H=Math.round(h*dpr);
    if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
    const focal=1.94,aspect=w/h,sx=focal/aspect,sy=focal,offset=w<600?.04:.048;
    const co=Math.cos(turn),si=Math.sin(turn),cp=Math.cos(tilt),sp=Math.sin(tilt);
    gl.viewport(0,0,W,H);
    gl.clearColor(.47,.67,.91,1);gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);gl.useProgram(sky.prog);gl.bindBuffer(gl.ARRAY_BUFFER,backdrop);
    for(let i=0;i<5;i++)gl.disableVertexAttribArray(i);
    enable(sky,'p',2);
    gl.uniform2f(sky.loc.rot,co,si);gl.uniform1f(sky.loc.time,dark);
    gl.uniform3f(sky.loc.lens,sx,sy,offset+sy*cp/Math.max(.05,sp));
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.enable(gl.DEPTH_TEST);apply(scene);
    const u=scene.loc;
    gl.uniform2f(u.rot,co,si);gl.uniform2f(u.tilt,cp,sp);
    gl.uniform3f(u.eye,center[0]+range*si*sp,center[1]+range*co*sp,level+range*cp);
    gl.uniform3f(u.lens,sx,sy,offset);
    gl.uniform1f(u.time,dark);gl.uniform1f(u.distanceToTarget,range);gl.uniform1f(u.level,level);
    gl.drawArrays(gl.TRIANGLES,0,length);
  }
  return {render,setup};
}

const markup=`
<dialog id="walkView" aria-labelledby="walkTitle">
 <canvas tabindex="0" aria-label="Обзор парка. Поворачивайте мышью или пальцем. Колесо и щипок меняют масштаб."></canvas>
 <div class="walk-head">
  <button type="button" class="walk-back" aria-label="На карту">← На карту</button>
  <div class="walk-time" aria-label="Свет">
   <button type="button" data-light="0">День</button><button type="button" data-light="1">Вечер</button>
  </div>
 </div>
 <div class="walk-zoom">
  <button data-zoom="1" aria-label="Приблизить" type="button">+</button>
  <button data-zoom="-1" aria-label="Отдалить" type="button">−</button>
  <button id="walkReset" aria-label="Исходный вид" type="button">↺</button>
 </div>
 <div class="walk-foot">
  <div class="walk-poster"><div id="walkPark"></div><h2 id="walkTitle"></h2><p id="walkHint"></p></div>
  <div class="walk-nav">
   <button data-shift="-1" aria-label="Предыдущий вид" type="button">‹</button>
   <span id="walkNumber"></span><button aria-label="Следующий вид" data-shift="1" type="button">›</button>
   <button id="walkOrbit" type="button" aria-pressed="false">▶ Облёт</button>
  </div>
 </div>
 <div class="walk-credit">Схематичная модель · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>
</dialog>`;
let dialog,gpu,canvas,card,index=0,sceneView,items=[],frame=0,lastDraw=0;
const camera={turn:0,tilt:1,range:140,level:25,dark:0,zoom:1,orbit:false};
const find=s=>dialog.querySelector(s);
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
function paint(now){
  frame=0;
  if(!dialog?.open||!gpu)return;
  if(camera.orbit){
    if(now-lastDraw>=30){
      camera.turn-=Math.min(56,Math.max(0,now-lastDraw))*.000178;
      lastDraw=now;
    }else{queue();return}
    queue();
  }
  const b=card,l=b.landmark,w=canvas.clientWidth,h=canvas.clientHeight,aspect=w/h;
  const breadth=l.model==='cosmos'?Math.min(230,68+190*Math.abs(Math.sin(camera.turn+l.rotation*rad))):Math.max(30,b.rad*1.72);
  const height=l.modelHeight||b.m||b.f*3||8;
  const wide=aspect>1.3;
  const far=l.model==='cosmos'?60:0;
  const range=sceneView.distance?.(camera,aspect)||Math.max(breadth*(wide?1.31:1.15)/aspect+far,height*1.65,b.rad*1.74,58);
  camera.range=range*camera.zoom;
  camera.level=sceneView.level??(l.model?height*(l.model==='cosmos'?.34:.395):Math.min(28,height*.43));
  gpu.render(camera);
}
function queue(){if(!frame)frame=requestAnimationFrame(paint)}
function rotate(on){
  camera.orbit=on;lastDraw=performance.now();
  const b=find('#walkOrbit');b.setAttribute('aria-pressed',String(on));
  b.textContent=on?'Ⅱ Пауза':'▶ Облёт';queue()
}
function restore(){
  const l=card.landmark;
  camera.turn=rad*((l.model==='cosmos'?34:l.model==='arch'||l.model==='gorky'?12:20)-l.rotation);
  camera.tilt=rad*(l.model==='cosmos'?70:l.model==='central'?81:l.model?78:54);
  if(sceneView.start){camera.turn=sceneView.start.turn;camera.tilt=sceneView.start.tilt}
  camera.zoom=1;queue();
}
function light(dark){
  camera.dark=dark;
  for(const a of dialog.querySelectorAll('[data-light]'))a.setAttribute('aria-pressed',String(+a.dataset.light===dark));
  queue();
}
function show(indexRequested){
  index=(indexRequested+items.length)%items.length;
  card=items[index];const l=card.landmark;
  gpu.setup(sceneView,card);
  const name=sceneView.park.id==='21'?'ВДНХ':sceneView.park.name;
  find('#walkPark').textContent=name;
  find('#walkTitle').textContent=l.name;
  find('#walkNumber').textContent=(index+1)+' / '+items.length;
  find('#walkHint').textContent=[l.height?l.height+' м':'',l.note].filter(Boolean).join('  ·  ');
  for(const el of dialog.querySelectorAll('[data-shift],#walkNumber'))el.hidden=items.length<2;
  sceneView.selected?.(card);
  restore();
}
function changeZoom(f){camera.zoom=clamp(camera.zoom*f,.52,2.4);queue()}
function install(host){
  host.body.insertAdjacentHTML('beforeend',markup);
  dialog=host.body.lastElementChild;canvas=find('canvas');
  if(host!==document)window.addEventListener('pagehide',()=>{
    if(dialog.open)dialog.close();
    host.body.classList.remove('walk-lock');dialog.remove();
  });
  const pointers=new Map();
  const point=e=>[e.clientX,e.clientY];
  function gesture(){
    const [a,b]=pointers.values();
    return b?[.5*(a[0]+b[0]),.5*(a[1]+b[1]),Math.hypot(a[0]-b[0],a[1]-b[1]),Math.atan2(b[1]-a[1],b[0]-a[0])]:a;
  }
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{
    rotate(false);canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,point(e));
  };
  canvas.onpointermove=e=>{
    if(!pointers.has(e.pointerId))return;
    const prev=gesture();pointers.set(e.pointerId,point(e));const pos=gesture();
    const scale=canvas.clientWidth<680?.0066:.0047;
    camera.turn-=(pos[0]-prev[0])*scale;
    camera.tilt=clamp(camera.tilt-(pos[1]-prev[1])*.004,25*rad,89*rad);
    if(pos.length===4&&pos[2]>8&&prev[2]>8){
      camera.turn+=pos[3]-prev[3];changeZoom(prev[2]/pos[2]);
    }
    queue();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>pointers.delete(e.pointerId);
  canvas.onwheel=e=>{e.preventDefault();changeZoom(Math.exp(clamp(e.deltaY*.0012,-.25,.25)))};
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();gpu=null;
    if(dialog.open){dialog.close();sceneView.failed(card)}
  });
  find('.walk-back').onclick=()=>dialog.close();
  find('#walkReset').onclick=()=>{rotate(false);restore()};
  find('#walkOrbit').onclick=()=>rotate(!camera.orbit);
  for(const el of dialog.querySelectorAll('[data-shift]'))el.onclick=()=>show(index+Number(el.dataset.shift));
  for(const el of dialog.querySelectorAll('[data-light]'))el.onclick=()=>light(+el.dataset.light);
  for(const el of dialog.querySelectorAll('[data-zoom]'))el.onclick=()=>changeZoom(+el.dataset.zoom>0?.83:1.2);
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Escape'){e.preventDefault();dialog.close();return}
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      rotate(false);camera.turn+=e.key==='ArrowRight'?-.23:.23;
    }else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      rotate(false);camera.tilt=clamp(camera.tilt+(e.key==='ArrowUp'?.12:-.12),25*rad,89*rad);
    }else if(e.key==='+'||e.key==='-')changeZoom(e.key==='+'?.83:1.2);
    else if(e.key==='Home')restore();
    else return;
    e.preventDefault();queue();
  };
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    rotate(false);pointers.clear();cancelAnimationFrame(frame);frame=0;
    sceneView.dispose?.();
    host.body.classList.remove('walk-lock');sceneView.closed(card);
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&dialog.open)rotate(false)});
  new ResizeObserver(queue).observe(canvas);
}
function open(view){
  const host=view.host||document;
  if(!dialog)install(host);
  if(dialog.open)sceneView?.dispose?.();
  sceneView=view;
  try{
    if(!gpu)gpu=engine(canvas);
    if(!gpu)return view.failed();
    items=view.items;
    if(!items.length)return;
    host.body.classList.add('walk-lock');
    if(!dialog.open)dialog.showModal();
    canvas.setAttribute('aria-label',view.description||'Обзор парка. Поворачивайте мышью или пальцем. Колесо и щипок меняют масштаб.');
    show(Math.max(0,items.indexOf(view.b)));light(view.night?1:0);
    view.controls?.({dialog,camera,queue,rotate,restore,refresh:()=>{gpu.setup(view,card);queue()}});
    rotate(false);canvas.focus({preventScroll:true});
    return true;
  }catch(e){
    if(dialog.open)dialog.close();
    host.body.classList.remove('walk-lock');view.failed();console.warn('Панорама недоступна',e)
  }
}
window.AtlasPerspective=window.ParkPerspective={open,close(){if(dialog?.open)dialog.close()}};

})();
