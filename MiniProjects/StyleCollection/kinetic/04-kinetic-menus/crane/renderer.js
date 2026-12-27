// One continuous valley. +Y is up, flight proceeds along -Z.
// Route: altitude, camera azimuth, camera rise, horizontal range, bank, dusk.
function craneRenderer(canvas,card=false){
 const {sin,cos,PI,exp,hypot}=Math
 const mix=(a,b,t)=>a+(b-a)*t
 const clamp=x=>Math.min(1,Math.max(0,x))
 const blend=(a,b,t)=>a.map((n,i)=>mix(n,b[i],t))
 const add=(a,b,k=1)=>[a[0]+k*b[0],a[1]+k*b[1],a[2]+k*b[2]]
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
 const norm=a=>{const length=hypot(...a);return a.map(x=>x/length)}
 const random=n=>{const v=sin(n*93.719)*39141.21;return v-Math.floor(v)}
 const routes=[
  [[2.1,.71,-1.55,4.6,-.08,0],[1.48,-.38,-1.18,4.2,.1,0],[2.4,-1.3,.62,4.6,.03,0],[1.86,-2.82,-1.34,5.6,-.08,0]],
  [[5.1,-.56,1.45,5.1,.15,.2],[3.6,.33,-1.2,5.25,-.09,.25],[5.6,1.52,.62,4.6,-.14,.3],[9.4,2.56,3.6,4.1,.21,.23]],
  [[24,1.05,2.16,4.1,-.14,0],[15.6,.24,-1.5,4.8,.12,0],[23,-1.09,2.1,4.1,.05,0],[28,-2.55,6.1,1.9,-.25,0]],
  [[10.4,-1.96,1.4,4.45,.08,.78],[12,-.48,-.93,5,.06,.61],[18,1.28,1.6,4.5,-.08,1],[21,2.9,1.12,5.3,.13,.37]]
 ]
 const render=craneScene(canvas)
 let pose,goal,live,raf,last,time=0,w,h,selected,slot,rush=0
 const velocity=Array(8).fill(0)
 const smooth=x=>clamp(x)**2*(3-2*clamp(x))
 let buffer=new Float32Array(196608),used=0
 const ink=[.047,.079,.15],paper=[1,.973,.865],blue=[.66,.77,.84]
 const vertex=(p,c)=>{
  if(used+6>buffer.length){const b=new Float32Array(buffer.length*2);b.set(buffer);buffer=b}
  buffer[used++]=p[0];buffer[used++]=p[1];buffer[used++]=p[2]
  buffer[used++]=c[0];buffer[used++]=c[1];buffer[used++]=c[2]
 }
 function tri(a,b,c,color){vertex(a,color);vertex(b,color);vertex(c,color)}
 function quad(a,b,c,d,color){tri(a,b,c,color);tri(c,d,a,color)}
 function gem(p,rx,ry,rz,top,bottom,segments=7){
  const peak=add(p,[0,ry,0]),base=add(p,[0,-ry,0])
  const edge=a=>add(p,[rx*cos(a),0,rz*sin(a)])
  let prev=edge(0)
  for(let i=1;i<=segments;i++){
   const a=2*PI*i/segments,next=edge(a)
   tri(prev,peak,next,blend(top,bottom,.18*(1+cos(a))))
   tri(prev,base,next,blend(bottom,top,.12*(1+cos(a))))
   prev=next
  }
 }
 const path=z=>1.65*sin(z*.089)+.64*sin(z*.213)
 const width=z=>2.31+.42*sin(z*.24)+.18*cos(z*.53)
 const waterColor=dusk=>blend(blend([.12,.5,.59],[.53,.38,.39],clamp(dusk*1.43)),[.055,.12,.26],clamp(dusk*1.7-.7))
 const ground=(x,z)=>-.15+.1*cos(x*.85+z*.4)+Math.max(0,Math.abs(x-path(z))-5)*(.21+.09*sin(z*.32))
 function landscape(z0,dusk,eye,forward){
  const visible=(p,r)=>dot(add(p,eye,-1),forward)>-r
  const night=clamp(dusk*1.7-.7)
  const mint=blend([.28,.63,.52],[.08,.17,.27],night)
  const pine=blend([.034,.29,.28],[.04,.075,.17],night)
  const water=waterColor(dusk)
  const field=blend([.68,.77,.37],[.15,.2,.35],night)
  const lit=blend([.99,.8,.35],[.48,.45,.66],night)
  const cloud=blend([1,.97,.88],[.54,.54,.76],night)
  const shade=blend([.54,.72,.88],[.17,.19,.42],night)
  // Jagged snow line on both walls of the valley.
  const row=Math.floor(z0/9)
  for(let j=row-14;j<=row+14;j++)for(const side of [-1,1]){
   const z=j*9,seed=j*29+side*5
   const x=side*(30+random(seed)*29)
   const height=15+random(seed+1)*33
   const peak=[x,height,z]
   if(!visible(peak,32))continue
   const rim=a=>[x+cos(a)*22,-3,z+sin(a)*23]
   for(let k=0;k<8;k++){
    const a=rim(k*PI/4),b=rim((k+1)*PI/4)
    const left=blend(peak,a,.19+.21*random(seed+k)),right=blend(peak,b,.19+.21*random(seed+k+1))
    const rock=blend([.14,.24,.42],shade,.12+.49*random(seed+k))
    quad(a,b,right,left,rock)
    tri(peak,left,right,blend(shade,cloud,random(k+2)))
   }
  }
  const base=Math.floor(z0/3)
  for(let j=base-26;j<=base+26;j++){
   const z=j*3
   if(!visible([0,0,z],39))continue
   // Follow both banks with a continuous strip of shallow water.
   const bank=(d,side)=>[path(d)+side*width(d),0,d]
   const a=bank(z,-1),b=bank(z,1),c=bank(z+3,1),d=bank(z+3,-1)
   quad(a,b,c,d,water)
   for(const side of [-1,1]){
    const inner=bank(z,side),next=bank(z+3,side)
    const shore=add(inner,[side*.88,.12,0]),end=add(next,[side*.88,.12,0])
    quad(inner,next,end,shore,blend(mint,field,.43))
    const land=(k,t)=>[path(t)+side*k,ground(path(t)+side*k,t),t]
    for(let x=4;x<32;x+=4){
     const l=x===4?shore:land(x,z),r=x===4?end:land(x,z+3)
     const outer=land(x+4,z),far=land(x+4,z+3)
     const tint=blend(mint,field,clamp(1.1-x*.1))
     tri(l,outer,far,blend(tint,pine,random(x+j*103)*.16))
     tri(far,r,l,tint)
    }
   }
   // Ripples and rushes have stable world coordinates. Fade their
   // silhouettes to zero well inside the generated rows on both sides.
   if(Math.abs(z-eye[2])<46){
    for(let k=0;k<24;k++){
     const seed=j*131+k,tz=z+3*random(seed)
     const x=path(tz)+(random(seed+1)-.5)*width(tz)*1.76
     const fade=smooth((35-Math.abs(tz-eye[2]))/15)
     const r=(.04+.22*random(seed+3))*fade
     const y=.006+.004*sin(time*2+seed)
     const glint=blend(water,cloud,fade*(.21+.16*sin(time*1.8+seed)))
     tri([x-r,y,tz],[x+r,y,tz],[x,y,tz+.044*fade],glint)
    }
    for(let k=0;k<20;k++){
     const seed=j*97+k,tz=z+3*random(seed),side=k%2?1:-1
     const offset=random(seed+2)*1.2-.25
     const x=path(tz)+side*(width(tz)+offset)
     const y=Math.max(0,offset*.12)
     const fade=smooth((42-Math.abs(tz-eye[2]))/18)
     if(!fade)continue
     const height=fade*(.32+.66*random(seed+4))
     for(let n=-1;n<=1;n++){
      const top=[x+height*(n*.26+.12*sin(time*1.4+seed)),y+height*(1-.23*Math.abs(n)),tz+n*.12*fade]
      tri([x-.046*fade,y-.08,tz],[x+.046*fade,y-.08,tz],top,n===0?field:mint)
      if(!n&&k%4===0){
       tri(add(top,[-.032*fade,-.11*height,0]),add(top,[.032*fade,-.11*height,0]),add(top,[.025*fade,.15*height,0]),lit)
      }
     }
    }
   }
   for(const side of [-1,1])for(let k=0;k<5;k++){
    const seed=j*97+k*13+side*31
    const tz=z+random(seed)*3
    const x=path(tz)+side*(4.9+random(seed+1)*2.3+k*3.18)
    const y=ground(x,tz)-.42
    const fade=smooth((69-Math.abs(tz-eye[2]))/23)
    if(!fade)continue
    const size=(3.9+random(seed+2)*6.8)*fade
    if(!visible([x,y+size*.5,tz],size))continue
    const dark=blend(ink,pine,.42+random(seed+4)*.53)
    const light=blend(pine,mint,.23+.44*random(seed+3))
    const lean=fade*.13*sin(time*.73+seed)
    quad([x-.12,y,tz],[x+.12,y,tz],[x+.07,y+size*.63,tz],[x-.07,y+size*.63,tz],ink)
    quad([x,y,tz-.12],[x,y,tz+.12],[x,y+size*.63,tz+.07],[x,y+size*.63,tz-.07],ink)
    for(let n=0;n<3;n++){
     const r=size*(.17-.032*n),by=y+size*(.18+.21*n)
     const pt=a=>[x+r*cos(a),by+.12*fade*cos(3*a),tz+r*sin(a)]
     const apex=[x+lean,by+size*.4,tz]
     for(let m=0;m<5;m++){
      const a=m*PI*.4
      tri(pt(a),pt(a+PI*.4),apex,blend(dark,light,.5+.48*cos(a)))
     }
    }
   }
  }
  // Cloud banks are volumes in the valley, with an open flight corridor.
  for(let j=row-8;j<=row+8;j++)for(let k=-5;k<=5;k++){
   const seed=j*37+k*67,x=k*8+sin(seed)*1.6,z=j*9+cos(seed)*2
   const y=14+random(seed+3)*2
   if(!visible([x,y,z],9))continue
   const gap=Math.abs(x-path(z))<5
   if(gap){
    // Let low wisps fill the valley beyond the flight corridor.
    const bank=clamp((Math.abs(z-z0)-7)/10)
    if(bank>.02)gem([x,13.2,z],6*bank,bank*1.55,6*bank,cloud,shade)
    continue
   }
   const size=5.6
   gem([x,y,z],size,1.6,size,cloud,shade)
   gem([x+1,y+1,z],size*.65,1+random(seed+1)*2,size*.7,cloud,shade)
  }
 }
 const wakes=[[],[]]
 const rings=[]
 const lastTouch=[-1,-1]
 // The shoreline interpolates between the same vertices as the water mesh.
 function channel(x,z){
  const row=Math.floor(z/3)*3,t=(z-row)/3
  return mix(width(row),width(row+3),t)-Math.abs(x-mix(path(row),path(row+3),t))
 }
 function contact(p,index){
  if(p[1]>.029||channel(p[0],p[2])<.02||time-lastTouch[index]<.115)return
  lastTouch[index]=time
  rings.push({x:p[0],z:p[2],born:time})
 }
 function ripples(){
  while(rings.length&&time-rings[0].born>2.35)rings.shift()
  for(const {x,z,born} of rings){
   const age=time-born
   for(let band=0;band<2;band++){
    const t=age-band*.21
    if(t<0)continue
    const r=.035+.48*t,stroke=.032*(1-age/2.35)
    const at=(a,b)=>[x+cos(a)*b,.013+band*.001,z+sin(a)*b]
    const color=blend([.91,.98,.91],[.17,.48,.55],smooth(age/2.35))
    for(let i=0;i<32;i++){
     const a=i*PI/16,b=(i+1)*PI/16
     const p=at(a,r),q=at(b,r)
     if(channel(p[0],p[2])<stroke||channel(q[0],q[2])<stroke)continue
     quad(p,q,at(b,r-stroke),at(a,r-stroke),color)
    }
   }
  }
 }
 // Trace the ray from the eye to each mirrored vertex. Its intersection
 // with the water carries the reflected colour and a small wave displacement.
 function reflection(eye,first,last,dusk){
  const tint=waterColor(dusk)
  const reflected=[]
  for(let i=first;i<last;i+=18){
   const points=[]
   let distance=0
   for(let j=i;j<i+18;j+=6){
    const height=Math.max(0,buffer[j+1])
    const k=eye[1]/(eye[1]+height)
    const z=mix(eye[2],buffer[j+2],k)
    const x=mix(eye[0],buffer[j],k)+.018*sin(z*23+time*4)*Math.min(1,height*3)
    if(channel(x,z)<0)break
    points.push([x,.003,z])
    distance+=height
   }
   if(points.length===3)reflected.push({points,distance,i})
  }
  reflected.sort((a,b)=>b.distance-a.distance)
  for(const {points,distance,i} of reflected){
   const opacity=.64*(1-smooth(distance/13))*(.88+.12*sin(points[0][2]*29+time*3))
   if(opacity>0)tri(...points,blend(tint,buffer.subarray(i+3,i+6),opacity))
  }
 }
 function crane(origin,forward,side,up,flap,dt){
  const point=(along,across,rise)=>add(add(add(origin,forward,along),side,across),up,rise)
  function tube(sections,color){
   const at=(s,a)=>point(s[0],s[2]*cos(a),s[1]+s[3]*sin(a))
   for(let i=1;i<sections.length;i++)for(let j=0;j<8;j++){
    const a=j*PI/4,b=a+PI/4
    quad(at(sections[i-1],a),at(sections[i],a),at(sections[i],b),at(sections[i-1],b),blend(color,blue,.26*(1-sin(a))))
   }
  }
  tube([[-.97,.055,.018,.012],[-.47,.02,.14,.11],[.02,0,.22,.19],[.37,0,.14,.14],[.56,.035,.07,.065]],paper)
  tube([[.41,.024,.097,.089],[.75,.042,.062,.067],[1.08,.13,.058,.069],[1.25,.15,.098,.092],[1.39,.145,.052,.045]],ink)
  tube([[1.36,.143,.056,.04],[1.72,.12,.002,.003]],[1,.59,.095])
  gem(point(1.26,0,.23),.092,.032,.075,[1,.16,.06],[.8,.05,.02])
  const tips=[]
  for(const sign of [-1,1]){
   gem(point(1.29,.084*sign,.165),.018,.018,.018,paper,paper,5)
   const hip=point(-.35,sign*.076,-.05),ankle=point(-1.28,sign*.11,-.085)
   tri(hip,point(-.44,sign*.083,-.105),ankle,ink)
   tri(ankle,point(-1.18,sign*.106,-.063),point(-1.57,sign*.125,-.1),ink)
   // The wrist lags behind the shoulder. Long primaries fan from the wrist.
   function wing(r,sweep,bend=0){
    const outer=Math.max(0,r-.88)
    const lift=(r-outer)*sin(flap)+outer*sin(flap*.72-.27+.1*sin(time*1.6))
    const p=point(.24-.15*r-sweep,sign*((r-outer)*cos(flap)+outer*cos(flap*.72-.27)),lift+bend)
    // Flex the outer primaries along the surface during a low bank.
    if(p[1]<.07)p[1]=.07*exp((p[1]-.07)/.07)
    return p
   }
   let lowest=null
   for(let i=0;i<20;i++){
    const r=i*.091,next=r+.096
    const a=wing(r,0),b=wing(next,0),length=.83-.14*r-.22*Math.max(0,r-1.3)
    const tip=wing(next+(i>12?.13:0),length,-.07)
    const low=wing(r,length-.06,-.08)
    const root=wing(r,.36,.045),end=wing(next,.36,.045)
    quad(a,b,end,root,i%3?paper:[.95,.92,.83])
    quad(root,end,tip,low,i>12?ink:i%2?blue:[.8,.84,.85])
    const primary=wing(next-.04,length+.075,-.09)
    tri(low,tip,primary,i>12?ink:blue)
    if(i>12)for(const p of [tip,primary,low])if(!lowest||p[1]<lowest[1])lowest=p
   }
   tips.push(wing(1.9,.44))
   if(dt>0)contact(lowest,sign===1?0:1)
  }
  const endBird=used
  for(const sign of [-1,1]){
   const wingtip=tips[sign===1?1:0]
   // Store actual past wingtip positions. Reprojecting them on each
   // frame keeps the wake behind the bird, even in front-facing shots.
   const track=wakes[sign===1?0:1]
   if(dt>0)track.unshift({p:wingtip,t:time})
   while(track.length&&time-track.at(-1).t>.53)track.pop()
   for(let i=1;i<track.length;i++){
    const a=track[i-1].p,b=track[i].p
    const width=.012*(1-(time-track[i].t)/.53)
    const edge=add(side,up,.65)
    quad(add(a,edge,width),add(b,edge,width),add(b,edge,-width),add(a,edge,-width),[.95,.94,.82])
   }
  }
  return endBird
 }
 function frame(now){
  const dt=live?clamp((now-last)/80)*.08:0
  last=now;time+=dt
  // Exact critically damped response. A new target keeps the position,
  // velocity and bank of the flight already underway.
  for(let i=0;i<pose.length;i++){
   const rate=i===0?3.4:4.6
   const offset=pose[i]-goal[i],slope=velocity[i]+rate*offset
   const decay=exp(-rate*dt)
   pose[i]=goal[i]+(offset+slope*dt)*decay
   velocity[i]=(velocity[i]-rate*slope*dt)*decay
  }
  const speed=clamp(hypot(velocity[0]/17,velocity[1]/3,velocity[2]/6))
  rush=mix(rush,speed,1-exp(-dt*5))
  const [height,az,rise,range,roll,dusk]=pose
  const z=-time*4.7
  const skim=pose[7]*smooth((cos(time*1.04-2.5)-.07)/.93)
  const lean=sin((time*1.04-2.5)*.5+PI/2)
  const origin=[path(z),mix(height+.14*sin(time*.79),.65,skim),z]
  const vertical=velocity[0]
  const forward=norm([path(z-.3)-path(z+.3),.25*Math.tanh(vertical*.18)+.02*cos(time*.79),-.6])
  const lateral=norm(cross(forward,[0,1,0]))
  const bank=mix(.19*sin(time*.86)+.14*cos(time*.47)+.17*rush,.26*lean,skim)
  const flap=mix(.15+.24*sin(time*1.6)+.07*sin(time*3.2),.07,skim)
  const side=add(lateral,cross(lateral,forward),Math.tan(bank))
  const up=norm(cross(side,forward))
  const yaw=az+.12*sin(time*.45)+rush*.32
  const distance=range+ rush*1.4
  const camera=add(origin,[distance*sin(yaw),mix(rise+.09*sin(time*1.15)+rush*1.65,.23,skim*.72),distance*cos(yaw)])
  camera[1]=Math.max(.19,camera[1])
  // Keep low shots between trunks and leave both wings in view.
  const lane=path(camera[2])
  const margin=4.5+Math.max(0,camera[1]-6)*.46
  const lateralOffset=camera[0]-lane
  camera[0]=lane+Math.sign(lateralOffset)*Math.min(Math.abs(lateralOffset),margin)
  const look=norm(add(origin,camera,-1))
  const horizontal=norm(cross(look,[0,1,0]))
  const tilt=roll+.035*sin(time*.59)+.22*rush*sin(az)
  const right=add(horizontal.map(n=>n*cos(tilt)),cross(horizontal,look),sin(tilt))
  const verticalAxis=cross(right,look)
  const portrait=w/h<.85
  const cx=card||portrait?.5:mix(.65,.52,pose[6])
  const cy=card?.48:portrait?mix(.33,.43,pose[6]):mix(.49,.405,pose[6])
  const focal=Math.min(w*(card?.89:portrait?.75:.72),h*.93)*Math.min(1,hypot(...add(camera,origin,-1))/4.55)
  used=0
  landscape(z,dusk,camera,look)
  const birdStart=used
  const birdEnd=crane(origin,forward,norm(side),up,flap,dt)
  if(origin[1]<6)reflection(camera,birdStart,birdEnd,dusk)
  ripples()
  render(buffer.subarray(0,used),{camera,right,up:verticalAxis,look,frame:[cx,cy,focal],size:[w,h],dusk})
  if(live)raf=requestAnimationFrame(frame)
 }
 return (index,unused,moving,sub=-1)=>{
  if(!moving)cancelAnimationFrame(raf)
  const ratio=Math.min(devicePixelRatio,1.75)
  w=Math.max(1,Math.round(canvas.clientWidth*ratio));h=Math.max(1,Math.round(canvas.clientHeight*ratio))
  if(canvas.width!==w)canvas.width=w
  if(canvas.height!==h)canvas.height=h
  if(selected!==index||slot!==sub){
   goal=(card?routes[2][index?2:0]:routes[index][sub+1]).slice()
   goal.push(+(sub>=0),+(!card&&index===0))
   selected=index;slot=sub
   if(pose){
    const turn=goal[1]-pose[1]
    goal[1]=pose[1]+Math.atan2(sin(turn),cos(turn))
   }
  }
  if(!pose||!moving){
   pose=goal.slice();velocity.fill(0);rush=0
   rings.length=0;lastTouch.fill(-1)
   wakes.forEach(list=>list.length=0)
  }
  if(!live||!moving){
   live=moving
   last=performance.now()
   frame(last)
  }
 }
}

// Project world geometry with a depth buffer so trees can pass between
// the lens and the crane. The sky uses the same camera axes as the terrain.
function craneScene(canvas){
 const gl=canvas.getContext('webgl',{alpha:false,antialias:true})
 if(!gl)return cranePainter(canvas)
 function program(vertex,fragment){
  const p=gl.createProgram()
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
   const shader=gl.createShader(type)
   gl.shaderSource(shader,source);gl.compileShader(shader)
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
   gl.attachShader(p,shader)
  }
  gl.bindAttribLocation(p,0,'position')
  gl.bindAttribLocation(p,1,'color')
  gl.linkProgram(p)
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
  const uniforms={}
  for(const key of ['camera','right','up','look','frame','size','dusk'])uniforms[key]=gl.getUniformLocation(p,key)
  return data=>{
   gl.useProgram(p)
   for(const key in uniforms){
    if(key==='size')gl.uniform2fv(uniforms[key],data[key])
    else if(key==='dusk')gl.uniform1f(uniforms[key],data[key])
    else gl.uniform3fv(uniforms[key],data[key])
   }
  }
 }
 const common=`
 precision highp float;
 uniform vec3 camera,right,up,look,frame;
 uniform vec2 size;
 uniform float dusk;
 vec3 horizon(){
  return mix(mix(vec3(1.,.88,.65),vec3(1.,.39,.23),smoothstep(.0,.67,dusk)),vec3(.23,.23,.49),smoothstep(.63,1.,dusk));
 }`
 const sky=program('attribute vec2 position;void main(){gl_Position=vec4(position,0.,1.);}',common+`
 void main(){
  vec2 offset=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y)-size*frame.xy;
  vec3 ray=normalize(look*frame.z+right*offset.x-up*offset.y);
  vec3 zenith=mix(vec3(.055,.38,.78),vec3(.025,.029,.16),dusk);
  vec3 tint=mix(horizon(),zenith,smoothstep(-.05,.68,ray.y));
  vec3 sun=normalize(vec3(-.62,.32,-.9));
  float d=distance(ray,sun);
  tint+=vec3(1.,.88,.54)*(.49*exp(-d*6.)+1.-smoothstep(.073,.076,d));
  vec2 tile=floor(ray.xz*512.);
  float seed=fract(sin(dot(tile,vec2(13.7,103.3)))*37143.);
  tint+=step(.998,seed)*smoothstep(.69,1.,dusk)*smoothstep(.0,.25,ray.y);
  gl_FragColor=vec4(tint,1.);
 }`)
 const mesh=program(common+`
 attribute vec3 position,color;
 varying vec3 pigment;
 void main(){
  vec3 d=position-camera;
  float z=dot(d,look);
  vec2 xy=vec2(dot(d,right),-dot(d,up))*frame.z/size+frame.xy*z;
  gl_Position=vec4(2.*xy.x-z,z-2.*xy.y,z*1.0016-.20016,z);
  vec3 shade=color*mix(vec3(1.),vec3(.64,.67,.94),dusk*.73);
  pigment=mix(shade,horizon(),smoothstep(13.,70.,length(d)));
 }`,'precision highp float; varying vec3 pigment;void main(){gl_FragColor=vec4(pigment,1.);}')
 const quad=gl.createBuffer(),triangles=gl.createBuffer()
 gl.bindBuffer(gl.ARRAY_BUFFER,quad)
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
 gl.enableVertexAttribArray(0)
 return (vertices,data)=>{
  gl.viewport(0,0,...data.size)
  gl.clear(gl.DEPTH_BUFFER_BIT)
  gl.disable(gl.DEPTH_TEST)
  gl.disableVertexAttribArray(1)
  sky(data)
  gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0)
  gl.drawArrays(gl.TRIANGLES,0,3)
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  mesh(data)
  gl.bindBuffer(gl.ARRAY_BUFFER,triangles);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.DYNAMIC_DRAW)
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0)
  gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,24,12)
  gl.drawArrays(gl.TRIANGLES,0,vertices.length/6)
 }
}

function cranePainter(canvas){
 const c=canvas.getContext('2d')
 return (v,{camera,right,up,look,frame,size,dusk})=>{
  const [w,h]=size,[cx,cy,f]=frame
  const gradient=c.createLinearGradient(0,0,0,h)
  gradient.addColorStop(0,dusk>.6?'#242044':'#287fc4')
  gradient.addColorStop(1,dusk>.6?'#f69165':'#f8dfab')
  c.fillStyle=gradient;c.fillRect(0,0,w,h)
  const faces=[]
  for(let i=0;i<v.length;i+=18){
   const pts=[]
   let depth=0
   for(let j=i;j<i+18;j+=6){
    const dot=a=>(v[j]-camera[0])*a[0]+(v[j+1]-camera[1])*a[1]+(v[j+2]-camera[2])*a[2]
    const z=dot(look)
    if(z<.12)break
    depth+=z
    pts.push([cx*w+f*dot(right)/z,cy*h-f*dot(up)/z])
   }
   if(pts.length===3)faces.push({pts,i,depth})
  }
  faces.sort((a,b)=>b.depth-a.depth)
  for(const {pts,i} of faces){
   c.beginPath()
   for(const p of pts)c.lineTo(...p)
   c.closePath()
   c.fillStyle=c.strokeStyle='rgb('+[3,4,5].map(k=>Math.round(v[i+k]*255)).join(',')+')'
   c.fill();c.stroke()
  }
 }
}
