// World units are metres. The water plane is y = 0.
function koiRenderer(canvas,card=false){
 const c=canvas.getContext('2d')
 const {sin,cos,PI,exp,sqrt}=Math
 const mix=(a,b,t)=>a+(b-a)*t
 const clamp=x=>Math.max(0,Math.min(1,x))
 const ease=x=>clamp(x)**2*(3-2*clamp(x))
 const add=(p,d,k=1)=>[p[0]+k*d[0],p[1]+k*d[1],p[2]+k*d[2]]
 const dot=(p,d)=>p[0]*d[0]+p[1]*d[1]+p[2]*d[2]
 const unit=p=>p.map(v=>v/Math.hypot(...p))
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
 const blend=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t))
 const pool=pondSurface()
 let scene=0,slot=-1,live=true,raf,last=0,time=0,w,h
 let heading=-.35,angle=-.35,radius=5,center=[0,0,0],phase=0,jump=null
 let preview=0,spiral=0,dive=0,light=0,pan=0,view=0,depth=.24
 const trail=[],splashes=[]
 let pads=new Map()
 const swimDepth=()=>mix(.24,2.61+1.96*view,dive)
 const circle=()=>add(center,[sin(angle),0,cos(angle)],radius)
 const tangent=()=>[cos(angle),0,-sin(angle)]
 const head=()=>add(circle(),[0,-depth,0])
 // Keep a spatial history independent of frame rate. Each joint samples
 // a fixed distance behind the nose, even at the crest of a jump.
 function record(p){
  const prev=trail[0]
  const distance=prev?Math.hypot(...add(p,prev.p,-1)):0
  if(prev&&distance<.00001)return
  trail.unshift({p,s:(prev?.s||0)+distance})
  while(trail.length>2&&trail[0].s-trail.at(-2).s>3.3)trail.pop()
 }
 function seed(){
  trail.length=0
  angle-=3.4/radius
  for(let i=0;i<171;i++){record(head());angle+=.02/radius}
  angle-=.02/radius
 }
 seed()
 function sample(d){
  const s=trail[0].s-d
  let i=1
  while(i<trail.length-1&&trail[i].s>s)i++
  const a=trail[i-1],b=trail[i]
  return blend(a.p,b.p,(a.s-s)/(a.s-b.s))
 }
 function launch(){
  jump={start:head(),dir:tangent(),s:0,release:false}
 }
 function advance(dt){
  const open=slot>=0,leap=open&&scene===1
  const follow=(a,b,k=3)=>mix(a,b,1-exp(-dt*k))
  if(leap&&!jump&&depth<.34)launch()
  if(jump&&!leap)jump.release=true
  preview=follow(preview,open||jump?0:[-.15,.58,-.95,1.05][scene])
  pan=follow(pan,leap?slot-1:0,4)
  spiral=follow(spiral,!jump&&open&&scene===2?1:0)
  dive=follow(dive,!jump&&open&&scene===3?1:0)
  light=follow(light,!jump&&open&&scene===0?1:0)
  view=follow(view,open?slot-1:0)
  if(jump){
   const j=jump
   // Positive travel throughout. Hold the centre of the body at the apex.
   const old=j.s
   j.s=Math.min(j.release?10:5.12,j.s+dt*(j.release?3.85:2.45))
   const height=s=>1.6*sin(PI*clamp((s-1)/6))**2
   const p=add(j.start,j.dir,j.s)
   p[1]+=height(j.s)
   record(p)
   const crossing=6/PI*Math.asin(Math.sqrt(-j.start[1]/1.6))
   for(const s of [1+crossing,7-crossing])if(old<s&&j.s>=s){
    const origin=add(j.start,j.dir,s);origin[1]=0
    splashes.push({origin,t:time})
   }
   phase+=(j.s-old)*1.7
   if(j.s>=10){
    center=add(p,[sin(angle),0,cos(angle)],-radius)
    center[1]=0
    jump=null
   }
  }else{
   const next=follow(radius,mix(5,1.53-.42*view,spiral),1.6)
   radius=next
   // Move the stored path with the dive so a steep descent never folds
   // the spine into a vertical stack of samples.
   const nextDepth=follow(depth,swimDepth(),2.6)
   for(const point of trail)point.p[1]+=depth-nextDepth
   depth=nextDepth
   const speed=.58+spiral*.67+light*.63
   angle+=dt*speed/radius
   phase+=dt*(2.2+speed)
   heading=follow(heading,heading+Math.atan2(sin(angle-heading),cos(angle-heading)),(1-spiral)*3)
   record(head())
  }
  while(splashes.length&&time-splashes[0].t>2)splashes.shift()
 }
 function frame(now){
  let dt=Math.min(.08,(now-last)*.001);last=now
  const elapsed=dt
  if(live)while(dt>0){
   const step=Math.min(.012,dt)
   time+=step;advance(step);dt-=step
  }
  const s=jump?.s||0
  const low=ease(s/3.6)*(1-ease((s-5.85)/4.15))
  const tall=!card&&w/h<.8
  const mid=sample(1.12)
  const target=blend(mid,center,spiral*.92)
  target[1]=mix(mid[1],0,spiral)
  const yaw=heading+low*pan*.91+preview
  // Pitch follows actual depth so a quick ascent cannot drive the eye
  // below the pond bed while the fish is still near the bottom.
  const level=clamp((depth-.65)/3.92)*2-1
  const underwaterAngle=-.27+.17*level+.085*level*level
  const elevation=mix(mix(1.12+.38*spiral-.41*preview-.24*light,underwaterAngle,dive),.145,low)
  const back=[sin(yaw)*cos(elevation),sin(elevation),cos(yaw)*cos(elevation)]
  const right=[cos(yaw),0,-sin(yaw)],up=cross(back,right)
  const dist=4.3+spiral*(2.4-view*.85)-light*.6
  const eye=add(target,back,dist)
  const focal=Math.min(w*(card?1.26:tall?1.26:1),h*(card?1.28:tall?.78:1.22))
  const baseX=card||tall?.5:.675
  const cx=w*mix(baseX-dive*(tall?0:.37)-light*(tall?0:.18),.5+.18*pan+.046*(s-5.12),low)
  const cy=h*mix(card?.49:tall?.31:.49,.54,low)
  function project(p){
   const rel=add(p,eye,-1),z=-dot(rel,back),k=focal/z
   return [cx+dot(rel,right)*k,cy-dot(rel,up)*k,z]
  }
  function ripple(origin,r,alpha){
   c.beginPath()
   for(let i=0;i<=64;i++){
    const a=i*PI/32
    const [x,y,z]=project(add(origin,[sin(a),0,cos(a)],r))
    if(z>.2)c.lineTo(x,y)
   }
   c.strokeStyle='rgba(255,249,205,'+alpha+')';c.lineWidth=Math.max(1,w*.001);c.stroke()
  }

  // Local frames follow the spine. The side fins share their attachment
  // points with the moving body, including during pitch changes.
  const joints=[]
  for(let i=0;i<=64;i++){
   const u=i/64,p=sample(u*2.66)
   const f=unit(add(sample(u*2.66-.04),sample(u*2.66+.04),-1))
   const side=unit(cross(f,[0,1,0]))
   const dorsal=cross(side,f)
   const wave=sin(phase-u*7)*(.025+.36*u*u)*(1-.62*low)
   joints.push({p:add(p,side,wave),side,dorsal})
  }
  function local(i,b=0,d=0){
   const j=joints[i]
   return add(add(j.p,j.dorsal,b),j.side,d)
  }
  let plantOpacity=1
  const faces=[]
  function face(color,...pts){
   const xy=pts.map(project)
   if(xy.some(p=>p[2]<.24))return
   if(xy.every(p=>p[0]<0)||xy.every(p=>p[0]>w)||xy.every(p=>p[1]<0)||xy.every(p=>p[1]>h))return
   faces.push([xy.reduce((a,p)=>a+p[2],0)/pts.length,color,xy,plantOpacity])
  }
  // A root owns its pads. Water drag and passing joints deflect the
  // floating ends, while the bottom of every stem stays in place.
  const blockers=[]
  function plants(){
   const below=eye[1]<0
   const cell=2.5,ix=Math.floor(eye[0]/cell),iz=Math.floor(eye[2]/cell)
   const random=n=>{const v=sin(n*171.31)*7383.13;return v-Math.floor(v)}
   const next=new Map()
   const ribbon=(a,b,r,color)=>{
    const width=add([0,0,0],right,r)
    face(color,add(a,width),add(b,width),add(b,width,-1),add(a,width,-1))
   }
   for(let i=ix-7;i<=ix+7;i++)for(let j=iz-7;j<=iz+7;j++){
    const seed=i*1237+j*307
    if(random(seed+51)<.32)continue
    const root=[cell*(i+.17+.66*random(seed+3)),-5,cell*(j+.17+.66*random(seed+4))]
    const distance=Math.hypot(root[0]-eye[0],root[2]-eye[2])
    if(distance>16.5)continue
    const alpha=1-ease((distance-9)/5)
    const [sx,,z]=project([root[0],0,root[2]])
    const visible=distance<14&&z>=-2&&(z<=2||sx>=-2*focal/z&&sx<=w+2*focal/z)
    const detailed=z<8
    const count=3+Math.floor(random(seed+5)*3)
    const shade=below?alpha*(.22+.67*exp(-distance*.13)):alpha
    plantOpacity=shade
    if(visible&&below&&distance<11){
     // Blades of eelgrass around the rhizome.
     for(let n=0;n<9;n++){
      const a=n*2.4+seed,size=.28+random(seed+n)*.86
      const foot=add(root,[cos(a),0,sin(a)],.43)
      const elbow=add(foot,[.12*cos(a),size*.55,.12*sin(a)])
      const tip=add(foot,[.24*cos(a)+.09*sin(time+a),size,.25*sin(a)])
      face(n%2?'#498052':'#326752',foot,add(elbow,right,.052),tip,add(elbow,right,-.052))
     }
    }
    for(let k=0;k<count;k++){
     const id=i+','+j+','+k
     const a=seed+k*2*PI/(count-1),r=.38-.041*k
     const anchor=add(root,[cos(a),0,sin(a)],k?.79:0)
     anchor[1]=0
     const dx=anchor[0]-center[0],dz=anchor[2]-center[2],rad=Math.hypot(dx,dz)
     const flow=spiral*(1-ease((rad-1.3)/3.2))
     // Water drag has no stored momentum. The return is slow and capped,
     // even when the fish has pushed a pad far from its resting position.
     const twist=flow*(.75+.17*sin(time*.85+rad))
     const desired=[anchor[0]+.035*cos(time+a)+flow*(dz*.32-dx*.13),
                    0,anchor[2]+.035*sin(time*.9+a)-flow*(dx*.32+dz*.13)]
     const previous=pads.get(id)
     const pos=live&&previous?previous.pos:desired.slice()
     const gap=Math.hypot(desired[0]-pos[0],desired[2]-pos[2])
     const drift=Math.min(1-exp(-elapsed*(.52+.32*flow)),elapsed*.26/Math.max(.001,gap))
     pos[0]+=drift*(desired[0]-pos[0])
     pos[2]+=drift*(desired[2]-pos[2])
     // Part the water ahead of the nose. This also clears the landing
     // path while the fish is still in the air.
     const nose=joints[0],side=nose.side
     const dxHead=pos[0]-nose.p[0],dzHead=pos[2]-nose.p[2]
     const ahead=dxHead*side[2]-dzHead*side[0]
     const lateral=dxHead*side[0]+dzHead*side[2]
     if(ahead>0&&ahead<2.25&&Math.abs(lateral)<r+.5){
      const reach=jump?ease((jump.s-4.1)/1.1)+1-ease((jump.s-1)/1.2):1-ease((depth-.24)/.55)
      const strength=reach*ease((2.25-ahead)/1.25)*ease((r+.5-Math.abs(lateral))/.52)
      const offset=elapsed*strength*(jump?1.32:.68)*(lateral<0?-1:1)
      pos[0]+=side[0]*offset
      pos[2]+=side[2]*offset
     }
     const state={pos,r,a,k,root,twist,flow,dz,shade,detailed,visible,seed}
     next.set(id,state)
    }
   }

   // Solve contacts on actual floating positions before drawing any stems.
   // Keep offscreen neighbours in the simulation as the camera turns.
   const leaves=Array.from(next.values()).sort((a,b)=>a.pos[0]-b.pos[0])
   const pairs=[],near=[]
   for(let i=0;i<leaves.length;i++){
    const leaf=leaves[i],p=leaf.pos
    if(Math.abs(p[0]-mid[0])<3&&Math.abs(p[2]-mid[2])<3)near.push(leaf)
    for(let j=i+1;j<leaves.length;j++){
     const other=leaves[j],q=other.pos
     if(q[0]-p[0]>1.5)break
     if(Math.abs(q[2]-p[2])<1.5)pairs.push([p,q,1.03*(leaf.r+other.r)+.025])
    }
   }
   // A chain of overlapping cross sections lets each leaf slide along
   // the flank without switching sides as the nearest joint changes.
   const hull=[]
   for(let i=0;i<=64;i+=3){
    const p=joints[i].p
    const width=i<8?.26:i<27?.39:i<44?.27:.19
    if(Math.abs(p[1])<width+.46){
     const clearance=width+.12-.52*ease((Math.abs(p[1])-.24)/(width+.22))
     hull.push([p,clearance])
    }
   }
   for(let pass=0;pass<16;pass++){
    let error=0
    for(const [p,q,limit] of pairs){
     const x=p[0]-q[0],z=p[2]-q[2],d2=x*x+z*z
     if(d2>=limit*limit)continue
     const d=sqrt(d2),f=(limit-d)*.5/Math.max(.00001,d)
     p[0]+=x*f;p[2]+=z*f
     q[0]-=x*f;q[2]-=z*f
     error=Math.max(error,limit-d)
    }
    for(const {pos:p,r} of near)for(const [q,width] of hull){
     const x=p[0]-q[0],z=p[2]-q[2],limit=Math.max(0,r+width),d2=x*x+z*z
     if(d2>=limit*limit)continue
     const d=sqrt(d2),f=(limit-d)/Math.max(.00001,d)
     p[0]+=x*f;p[2]+=z*f
     error=Math.max(error,limit-d)
    }
    if(error<.001)break
   }
   for(const {pos:top,r,a,k,root,twist,flow,dz,shade,detailed,visible,seed} of leaves){
     if(!visible)continue
     plantOpacity=shade
     if(below)blockers.push([top[0],top[2],r,Math.hypot(top[0]-mid[0],top[2]-mid[2])])
     if(below){
      let prev=root
      const steps=detailed?12:5
      for(let n=1;n<=steps;n++){
       const f=n/steps,bow=sin(f*PI)
       const p=blend(root,top,f)
       p[0]+=bow*(.22*sin(a+f*4+time*.65)+flow*dz*.18)
       p[2]+=bow*.17*cos(a+f*3+time*.52)
       for(let m=0;m<=64;m+=8){
        const delta=add(p,joints[m].p,-1),d=Math.hypot(...delta)
        if(d<.58){
         const force=(.58-d)*Math.min(1,bow*5)/Math.max(.05,d)
         p[0]+=delta[0]*force;p[2]+=delta[2]*force
        }
       }
       ribbon(prev,p,.014+.009*(1-f),k%2?'#416c45':'#325844')
       prev=p
      }
     }
     const rotation=a+twist+.1*sin(time+a)
     const pt=(theta,size,y=0)=>add(top,[size*cos(theta+rotation),y,size*sin(theta+rotation)])
     const segments=detailed?18:9
     const leaf=below?'#143f38':['#819637','#638334','#92a742','#527739'][k%4]
     const rim=n=>pt(.18+(PI*2-.36)*n/segments,r*(1+.025*sin(n*13+a)),.012)
     for(let n=0;n<segments;n++){
      face(n%3||below?leaf:'#a9b85a',top,rim(n),rim(n+1))
     }
     if(!below&&k===0&&random(seed+8)>.32){
      for(let n=0;n<12;n++){
       const theta=n*2.4
       const length=n<7?.23:.14
       face(n<7?'#ed8093':'#ffe1d8',pt(theta,.01,.044),pt(theta-.6,length*.52,.08),
        pt(theta,length,n<7?.115:.17),pt(theta+.6,length*.52,.08))
      }
      face('#ffcf59',pt(0,.056,.148),pt(1.57,.056,.148),pt(3.14,.056,.148),pt(4.71,.056,.148))
     }
   }
   plantOpacity=1
   pads=next
  }
  plants()
  // Use the actual moving pads nearest the fish as light blockers.
  blockers.sort((a,b)=>a[3]-b[3])
  const canopy=new Float32Array(24)
  for(let i=0;i<Math.min(8,blockers.length);i++)canopy.set(blockers[i].slice(0,3),i*3)
  pool(c,w,h,{canopy,lighting:[view,dive,depth],eye,right,up,back,frame:[cx,cy,focal],clock:[time,spiral,light],vortex:center,focus:mid})
  for(const {origin,t} of splashes){
   const age=time-t
   for(let i=0;i<4;i++)ripple(origin,.07+age*(.75+.17*i),.62*(1-age/2))
  }
  const rings=[]
  for(let i=0;i<=52;i++){
   const u=i/52,r=.31*Math.sqrt(Math.max(0,sin(PI*u)))*(1.62-1.19*u)+.036*u
   const ring=[]
   for(let k=0;k<24;k++){
    const a=k*PI/12
    ring.push(local(i,r*cos(a),r*.78*sin(a)))
   }
   rings.push(ring)
  }
  const copper=1-Math.abs(view)
  const tint=[1,.69-.41*copper+.19*view,.26-.15*copper+.14*view]
  const sunDir=unit(add(back,add([-.3,1,.45],right,view*light*1.3)))
  for(let i=0;i<52;i++)for(let j=0;j<24;j++){
   const k=(j+1)%24,a=(j+.5)*PI/12
   const normal=add([0,0,0],joints[i].dorsal,cos(a))
   const n=add(normal,joints[i].side,sin(a))
   const blotch=sin(i*.32+sin(a)*2)+cos(a*3+i*.25)+.26*sin(i*2+j*3)
   const dye=blotch>.58?[245,60,12]:blotch< -1.03?[29,34,39]:[255,246,213]
   const diffuse=.53+.42*Math.max(0,dot(n,[-.36,.85,.38]))+.05*cos(j*3+i*7)
   const wet=clamp(.5-local(i)[1]*5)
   const sheen=Math.max(0,dot(n,sunDir))**22
   const flash=110*sheen+(35+light*88)*Math.max(0,sin(i*.53+a*3-time*3))**7
   const color='rgb('+dye.map((v,l)=>Math.round(v*diffuse*(1-dive*depth*[.09,.045,.012][l])+flash*mix(1-l*.18,tint[l],light)+wet*[-21,5,13][l])).join(',')+')'
   face(color,rings[i][j],rings[i+1][j],rings[i+1][k],rings[i][k])
  }
  for(const sign of [-1,1]){
   for(let i=0;i<16;i++){
    const tail=k=>blend(local(58,sign*(.015+.41*k),.06*sin(phase+k)),local(64,sign*(.015+.41*k),.06*sin(phase+k)),k)
    const fin=k=>blend(local(15,-.08,sign*(.22+.4*sin(k*2.4+.25))),local(28,-.17,sign*(.22+.4*sin(k*2.4+.25))),k)
    face(i%4?'#f6deb7':'#df8c53',local(49),tail(i/16),tail((i+1)/16))
    face(i%4?'#f8d698':'#c34b23',local(12,0,.18*sign),fin(i/16),fin((i+1)/16))
   }
   const pupil=local(5,.065,.207*sign)
   const edge=a=>add(add(pupil,joints[5].dorsal,.038*cos(a)),unit(add(joints[4].p,joints[6].p,-1)),.045*sin(a))
   for(let k=0;k<12;k++)face('#111c20',pupil,edge(k*PI/6),edge((k+1)*PI/6))
  }
  faces.sort((a,b)=>b[0]-a[0])
  c.lineWidth=.75;c.lineJoin='round'
  for(const [,color,points,opacity] of faces){
   c.globalAlpha=opacity
   c.beginPath()
   for(const [x,y] of points)c.lineTo(x,y)
   c.closePath();c.fillStyle=c.strokeStyle=color;c.fill();c.stroke()
  }
  c.globalAlpha=1
  for(const {origin,t} of splashes){
   const age=time-t
   for(let i=0;i<85;i++){
    const a=i*2.4,r=age*(.28+.54*sin(i*73))
    const y=age*(1.6+1.4*cos(i*61)-3.4*age)
    if(y<=0)continue
    const [x,b,z]=project(add(origin,[cos(a)*r,y,sin(a)*r]))
    c.fillStyle='#fff8e0c9';c.beginPath()
    c.arc(x,b,focal*.009/z,0,PI*2);c.fill()
   }
  }
  if(live)raf=requestAnimationFrame(frame)
 }
 return (index,unused,moving,sub=-1)=>{
  cancelAnimationFrame(raf)
  scene=index;slot=sub;live=moving
  const ratio=Math.min(1.6,devicePixelRatio)
  w=Math.max(1,Math.round(canvas.clientWidth*ratio))
  h=Math.max(1,Math.round(canvas.clientHeight*ratio))
  if(canvas.width!==w)canvas.width=w
  if(canvas.height!==h)canvas.height=h
  if(!live){
   splashes.length=0;preview=0
   jump=null;spiral=+(scene===2&&slot>=0);view=pan=slot<0?0:slot-1
   light=+(scene===0&&slot>=0);dive=+(scene===3&&slot>=0)
   radius=spiral?1.53-view*.42:5
   depth=swimDepth()
   seed()
   if(scene===1&&slot>=0){launch();while(jump.s<5.12)advance(.01)}
  }
  last=performance.now();frame(last)
 }
}
// Cast camera rays into the same plane used by the fish and splash rings.
function pondSurface(){
 const surface=document.createElement('canvas')
 const gl=surface.getContext('webgl',{alpha:false,antialias:false})
 function fallback(c,w,h,{back,eye,clock,lighting}){
  const [setting]=lighting
  if(eye[1]<0){
   const g=c.createLinearGradient(0,0,0,h)
   g.addColorStop(0,'#adcfc3');g.addColorStop(.42,'#246579');g.addColorStop(.65,'#0b3045')
   g.addColorStop(1,eye[1]<-4?'#81754c':'#081c2c')
   c.fillStyle=g;c.fillRect(0,0,w,h)
   return
  }
  const horizon=clampHeight(h*(.56-back[1]))
  function clampHeight(n){return Math.max(0,n)}
  c.fillStyle='#eeb989';c.fillRect(0,0,w,h)
  const g=c.createLinearGradient(0,horizon,0,h)
  g.addColorStop(0,'#5eaca4');g.addColorStop(1,'#10343d')
  c.fillStyle=g;c.fillRect(0,horizon,w,h)
  if(clock[2]>.01){
   const x=w*(.5+setting*.24)
   const glow=c.createLinearGradient(x-w*.26,0,x+w*.26,0)
   glow.addColorStop(0,'transparent')
   glow.addColorStop(.5,['#ff932ead','#ed4415ad','#ffe069c9'][Math.round(setting)+1])
   glow.addColorStop(1,'transparent')
   c.fillStyle=glow;c.fillRect(0,horizon,w,h)
  }
 }
 if(!gl)return fallback
 const program=gl.createProgram()
 function shader(type,src){
  const part=gl.createShader(type)
  gl.shaderSource(part,src);gl.compileShader(part)
  if(!gl.getShaderParameter(part,gl.COMPILE_STATUS)){
   console.warn(gl.getShaderInfoLog(part));return false
  }
  gl.attachShader(program,part);return true
 }
 if(!shader(gl.VERTEX_SHADER,'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}')||
 !shader(gl.FRAGMENT_SHADER,`
 precision highp float;
 uniform vec3 lighting,eye,right,up,back,frame,clock,vortex,focus;
 uniform vec2 size;
 uniform vec3 canopy[8];
 float hash(vec2 p){return fract(sin(dot(p,vec2(17.17,95.47)))*42578.45);}
 float noise(vec2 p){
  vec2 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
 }
 float ridge(vec2 p){
  return noise(p)*.58+noise(p*2.7)*.26+noise(p*7.5)*.12+noise(p*23.)*.04;
 }
 vec3 sky(vec3 r){
  float y=r.y;
  vec3 gold=vec3(1.,.74,.48);
  vec3 col=mix(gold,vec3(.16,.45,.56),smoothstep(.0,.63,y));
  float d=distance(r,normalize(vec3(-.24,.21,-1.)));
  col+=vec3(1.,.81,.44)*(.32*exp(-d*5.)+1.-smoothstep(.071,.074,d));
  for(int i=0;i<3;i++){
   float k=float(i);
   float crest=(.23-.058*k)*ridge(r.xz*(4.+k*4.)+k*17.);
   vec3 forest=mix(vec3(.06,.21,.23),vec3(.91,.57,.4),.62-.25*k);
   col=mix(col,forest+(crest-y)*.85,1.-smoothstep(crest-.003,crest+.003,y));
  }
  return col;
 }
 // Stable cells in the horizontal plane hold clusters of pads and blossoms.
 vec3 lilies(vec3 color,vec2 p,float distanceToEye,bool below){
  float padDistance=length(p-eye.xz);
  if(padDistance<9.||padDistance>67.)return color;
  vec3 surfaceColor=color;
  vec2 cell=floor(p/2.65);
  float seed=hash(cell+7.);
  if(seed<.36)return color;
  vec2 local=p-2.65*(cell+.5)-.43*vec2(sin(seed*73.),cos(seed*89.));
  for(int i=0;i<4;i++){
   float k=float(i),a=seed*16.+k*2.4;
   float radius=.38-.057*k;
   vec2 v=(local-(i==0?0.:.55)*vec2(cos(a),sin(a)))/radius;
   float r=length(v),theta=atan(v.y,v.x)+a+.045*sin(clock.x+a);
   float rim=1.+.019*sin(theta*9.)+.014*cos(theta*17.);
   if(r>rim+.13||cos(theta)>.973)continue;
   vec3 leaf=mix(vec3(.075,.26,.16),vec3(.53,.69,.23),.56+.23*cos(theta)+.19*seed);
   leaf+=.085*pow(abs(cos(theta*7.)),26.)+.11*smoothstep(.9,1.,r);
   if(below)leaf*=vec3(.24,.49,.48);
   color=mix(color,vec3(.012,.09,.075),.56*(1.-smoothstep(.91,1.13,r)));
   color=mix(color,leaf,1.-smoothstep(rim-.035,rim,r));
  }
  if(!below&&seed>.57){
   vec2 v=(local-vec2(.12,.07))/.24;
   float r=length(v),a=atan(v.y,v.x)+seed*9.;
   for(int i=0;i<3;i++){
    float k=float(i);
    float petal=.81-.21*k+.19*cos(8.*a+2.5*k);
    vec3 pink=mix(vec3(.77,.19,.37),vec3(1.,.95,.87),smoothstep(.03,petal,r));
    color=mix(color,pink,1.-smoothstep(petal-.06,petal,r));
   }
   color=mix(color,vec3(1.,.74,.17),1.-smoothstep(.12,.2,r));
  }
  return mix(surfaceColor,color,smoothstep(9.,14.,padDistance)*(1.-smoothstep(31.,67.,padDistance)));
 }
 vec3 submerged(vec3 ray){
  float t=clock.x,depth=-eye.y;
  float murk=smoothstep(.4,5.,depth);
  vec3 water=mix(vec3(.025,.36,.37),vec3(.008,.068,.12),murk);
  vec3 color=water;
  if(ray.y>.001){
   float travel=depth/ray.y;
   vec2 p=eye.xz+ray.xz*travel;
   vec2 waves=vec2(noise(p*vec2(1.3,3.)+t*.57),noise(p*vec2(2.,4.)-t*.42))-.5;
   vec3 beyond=normalize(vec3(ray.x+waves.x*.14,ray.y*.62+waves.y*.18,ray.z+waves.y*.11));
   vec3 ceiling=sky(beyond);
   ceiling=lilies(ceiling,p,travel,true);
   color=mix(water,ceiling*vec3(.78,1.,.98),exp(-.045*travel-.14*depth)*smoothstep(.015,.18,ray.y));
   color+=vec3(.06,.17,.16)*pow(1.-abs(waves.x-waves.y),10.)*smoothstep(.01,.4,ray.y);
  }else if(ray.y<-.001){
   float travel=max(.01,5.-depth)/(-ray.y);
   vec2 p=eye.xz+ray.xz*travel;
   float sand=ridge(p*2.6);
   vec3 bed=mix(vec3(.04,.12,.13),vec3(.63,.52,.31),sand);
   vec2 tile=p*4.;
   vec2 pebble=fract(tile)-.5;
   float rock=hash(floor(tile));
   if(rock>.52){
    float d=length(pebble*vec2(1.,1.36));
    bed=mix(bed,vec3(.15,.21,.19)*(.9-pebble.y+rock*.4),1.-smoothstep(.32,.37,d));
   }
   float lace=abs(noise(p*2.1+t*.28)-noise(p*3.2-t*.24));
   bed+=vec3(.21,.27,.18)*pow(1.-lace,15.);
   color=mix(water,bed,exp(-.22*travel));
  }
  // Integrate slanted light columns up to the bed or the surface.
  float span=min(11.,ray.y>0.?depth/max(.001,ray.y):(5.-depth)/max(.001,-ray.y));
  float shafts=0.;
  for(int i=0;i<8;i++){
   float d=(float(i)+.5)*span*.125;
   vec3 pos=eye+ray*d;
   vec2 opening=pos.xz+pos.y*vec2(.46,.24);
   float beam=noise(opening*vec2(1.8,.64)+vec2(t*.07,0.));
   float glint=noise(opening*4.+t*.14);
   float transmission=1.;
   for(int j=0;j<8;j++){
    vec3 pad=canopy[j];
    vec2 delta=opening-pad.xy;
    transmission*=smoothstep(.25,1.35,dot(delta,delta)/max(.0001,pad.z*pad.z));
   }
   shafts+=transmission*smoothstep(.43,.84,beam)*(.58+.42*glint)*exp(pos.y*.26-d*.16);
  }
  return color+vec3(.12,.21,.155)*shafts*span*.125;
 }
 void main(){
  vec2 pixel=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
  vec3 ray=normalize((pixel.x-frame.x)*right+(frame.y-pixel.y)*up-frame.z*back);
  vec3 col;
  if(eye.y<0.)col=submerged(ray);
  else if(ray.y>=-.001)col=sky(ray);
  else{
   float t=clock.x;
   float travel=min(90.,eye.y/(-ray.y));
   vec2 p=eye.xz+ray.xz*travel;
   vec2 v=p-vortex.xz;
   float r=length(v);
   float swirl=clock.y;
   float a=atan(v.y,v.x)+r*2.2+t*1.35;
   vec2 q=mix(p,vec2(cos(a),sin(a))*r,swirl);
   float f=noise(q*vec2(3.,9.)+t*.53);
   float g=noise(q*vec2(7.,17.)-t*.67);
   float ring=length(p-focus.xz);
   float wake=sin(23.*ring-t*5.)*exp(-ring*1.5);
   vec3 n=normalize(vec3((f-.5)*.24,1.,(g-.5)*.19+wake*.1));
   vec3 refl=reflect(ray,n);
   refl.y=abs(refl.y);
   float caustic=pow(1.-abs(f-g),14.);
   vec3 bed=mix(vec3(.016,.132,.159),vec3(.09,.46,.44),ridge(q*.74));
   bed+=vec3(.08,.14,.1)*caustic;
   bed+=vec3(.57,.73,.62)*swirl*pow(abs(sin(a*3.+f*2.)),16.)*smoothstep(.2,1.,r);
   bed*=1.-swirl*.8*exp(-r*r);
   col=mix(bed,sky(refl),.08+.86*pow(1.-abs(ray.y),2.));
   float sparkle=pow(max(0.,dot(refl,normalize(vec3(-.24,.21,-1.)))),190.);
   col+=vec3(1.,.78,.41)*sparkle;
   if(clock.z>.001){
    float setting=lighting.x;
    float copper=1.-abs(setting);
    vec3 hue=mix(vec3(1.,.43,.09),vec3(1.,.88,.38),setting*.5+.5);
    hue=mix(hue,vec3(1.,.19,.045),copper);
    float across=dot(p-focus.xz,right.xz)-setting*1.02;
    float jitter=(f-g)*(.46+setting*.16);
    float streak=exp(-abs(across+jitter)*(2.7+copper*2.-setting));
    float glitter=pow(clamp(.62*f+.62*g,0.,1.),7.);
    col=mix(col,col*(.55+hue*.65)+hue*(.12+streak*(.55+glitter*3.)),clock.z);
   }
   col=lilies(col,p,travel,false);
   col=mix(col,sky(vec3(ray.x,.01,ray.z)),smoothstep(35.,90.,travel));
  }
  col=mix(col,vec3(.42,.79,.73),.76*(1.-smoothstep(0.,.18,abs(eye.y))));
  col+=(hash(pixel)-.5)*.024;
  gl_FragColor=vec4(col,1.);
 }`))return fallback
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))return fallback
 gl.useProgram(program)
 const buffer=gl.createBuffer()
 gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
 const attr=gl.getAttribLocation(program,'p')
 gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0)
 const uniforms={canopy:gl.getUniformLocation(program,'canopy[0]')}
 for(const key of 'size lighting eye right up back frame clock vortex focus'.split(' '))uniforms[key]=gl.getUniformLocation(program,key)
 return (c,w,h,data)=>{
  const ratio=Math.min(1,1280/w,960/h)
  const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio))
  if(surface.width!==width||surface.height!==height){
   surface.width=width;surface.height=height;gl.viewport(0,0,width,height)
  }
  gl.uniform2f(uniforms.size,width,height)
  for(const [name,value] of Object.entries(data))gl.uniform3fv(uniforms[name],name==='frame'?value.map(n=>n*ratio):value)
  gl.drawArrays(gl.TRIANGLES,0,3)
  c.drawImage(surface,0,0,w,h)
 }
}
