import {riverStones} from './stones.js'
import {floor,shore,trail,tile,hash,sites,bank,hole} from './world.js'
import {reset,range,rand} from './random.js'
import {Vector3,CatmullRomCurve3} from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.core.js'
const {sin,cos,hypot,abs,max,min}=Math
const v=(...p)=>new Vector3(...p)
const radial=(a,r,h)=>v(r*cos(a),h,r*sin(a))

function build({i:I,j:J,lod}){
  const X=I*tile,Z=J*tile,x0=X-tile/2,z0=Z-tile/2
  const trees=sites(X,Z,tile/2+4),parts=[]
  const near=lod===2,detail=lod===2
  reset(hash(I,J))
  let pos=[],paint=[],data=[],indices=[],anchors=[]
  let clump=null,reach=0

  function vertex(p,col,t=0,u=0,w=0,wind=0){
    pos.push(p.x,p.y,p.z)
    paint.push(...col)
    data.push(t,u,w,wind)
    if(clump)anchors.push(clump.x,clump.y,clump.z,reach)
    return pos.length/3-1
  }
  function flush(caster=false){
    if(!pos.length)return
    const Index=pos.length/3>65535?Uint32Array:Uint16Array
    parts.push([new Float32Array(pos),new Float32Array(paint),new Float32Array(data),new Index(indices),caster,anchors.length?new Float32Array(anchors):null])
    pos=[]; paint=[]; data=[]; indices=[]; anchors=[]
  }
  function quad(i,j,k,l){ indices.push(i,j,k,k,l,i) }
  function spray(base,dir,a,size,type=1,anchor=0){
    const w=radial(a,size*.5,0),top=base.clone().add(dir)
    const brightness=range(.48,.96)
    const col=[brightness*.85,brightness,brightness*.83]
    const i=vertex(base.clone().sub(w),col,type,0,0,anchor)
    vertex(base.clone().add(w),col,type,1,0,anchor)
    vertex(top.clone().add(w),col,type,1,1,.095)
    vertex(top.clone().sub(w),col,type,0,1,.095)
    quad(i,i+1,i+2,i+3)
  }
  function limb(path,radii,sides,sway=0,anchor=0){
    let offset=0
    const axis=path.at(-1).clone().sub(path[0]).normalize()
    const b=axis.clone().cross(abs(axis.y)>.94?v(0,0,1):v(0,1,0)).normalize()
    const d=b.clone().cross(axis)
    const ridges=Array.from({length:sides},()=>range(.84,1.11))
    // Sweep round boughs through the fork. Keep the midpoint on the curve
    // so the daughter branch starts inside the parent, including at bends.
    if(path.length===3||path.length===5){
      const curve=new CatmullRomCurve3(path)
      const segments=(path.length-1)*(radii[0]>.12?4:2)
      const base=radii[0]
      sides=base>.12?8:5
      path=curve.getPoints(segments)
      radii=path.map((_,i)=>{
        const t=i/segments
        return base*(1-t)*(.98+.13*Math.exp(-((t-.25)**2)*120))
      })
      for(let i=0;i<sides;i++)ridges[i]=.99+.04*sin(5*i+base)
    }
    path.forEach((p,j)=>{
      if(j)offset+=p.distanceTo(path[j-1])
      // Transport the ring along the local tangent without rolling the bark.
      const tangent=path[min(path.length-1,j+1)].clone().sub(path[max(0,j-1)]).normalize()
      b.addScaledVector(tangent,-b.dot(tangent)).normalize()
      d.crossVectors(b,tangent).normalize()
      for(let i=0;i<=sides;i++){
        const a=(i%sides)/sides*Math.PI*2,r=radii[j]*ridges[i%sides]
        const p2=p.clone().addScaledVector(b,r*cos(a)).addScaledVector(d,r*sin(a))
        const l=(.59+.18*cos(a)*b.x+.18*sin(a)*d.x)*(.9+.1*ridges[i%sides])*(j||path.length!==12?.88:.56)
        const k=vertex(p2,[l,l*.95,l*.93],-1,i/sides*max(1,Math.round(radii[0]*2)),offset*.55,anchor+sway*j/(path.length-1))
        if(j&&i)quad(k-sides-2,k-sides-1,k,k-1)
      }
    })
  }
  function tree(x,z,r,h,lean){
    reset(hash(Math.floor(x*100),Math.floor(z*100)))
    const root=v(x,floor(x,z)-.54,z)
    const trunk=[root],width=[r*1.63]

    let a=range(0,6.28)
    for(let j=1;j<=10;j++){
      const u=j/10
      trunk.push(root.clone().add(v(lean*u+sin(a+j*.88)*r*.45,u*h,cos(a+j*.73)*r*.57)))
      width.push(r*(1.1-u*.94)*range(.88,1.1))
    }
    // Close the leader above the last fork.
    limb([...trunk,trunk.at(-1).clone().add(v(0,.55,0))],[...width,0],24)
    // Most roots remain buried. A few ridges emerge and follow the terrain.
    reset(hash(Math.round(x*351),Math.round(z*279)))
    const countRoots=Math.floor(range(0,6))
    if(detail)for(let i=0;i<countRoots;i++){
      const A=a+i*2.4+range(-.7,.7),reach=range(1.65,3.45)*r
      const path=[trunk[1].clone().lerp(root,.32)]
      const radius=range(.24,.49)*r, widths=[radius]
      for(let j=1;j<=7;j++){
        const t=j/7
        const p=root.clone().add(radial(A+.17*sin(t*5+i),reach*t,0))
        const w=radius*(1-t*.96)
        p.y=floor(p.x,p.z)-w*range(.15,.89)-max(0,t-.65)*.36
        path.push(p); widths.push(w)
      }
      limb(path,widths,6)
    }
    function leafyTwig(base,a,anchor){
      const tip=base.clone().add(radial(a,.82,.35))
      limb([base,tip],[.017,.003],3,.13,anchor)
      for(let j=1;j<=11;j++){
        const t=j/11,bend=anchor+.13*t,angle=a+(j%2?1:-1)*range(.54,1.32)
        const origin=base.clone().lerp(tip,t)
        const len=range(.105,.24),dir=radial(angle,len,range(-.12,.16))
        const blade=radial(angle+1.57,len*.24,.022)
        const mid=origin.clone().addScaledVector(dir,.47)
        const hue=range(.52,1)
        const green=[.41*hue,.72*hue,.14*hue]
        const k=vertex(origin,green,0,0,0,bend)
        vertex(mid.clone().sub(blade),green,0,0,0,bend+.025)
        vertex(mid,[.57*hue,.82*hue,.19*hue],0,0,0,bend+.03)
        vertex(mid.add(blade),green,0,0,0,bend+.025)
        vertex(origin.add(dir),green,0,0,0,bend+.05)
        indices.push(k,k+1,k+2,k,k+2,k+3,k+1,k+4,k+2,k+2,k+4,k+3)
      }
    }
    function crown(end,angle){
      const twigSeed=hash(Math.round(end.x*357),Math.round(end.z*823))
      leafyTwig(end,angle,0)
      reset(twigSeed)
      for(let j=0;j<3;j++){
        const A=angle+j*2.39,size=range(2.55,4.4)
        spray(end,radial(A,size*.74,size*range(-.32,.8)),A+1.57,size,1)
      }
    }
    function bough(start,angle,len,radius,lift){
      const mid=start.clone().add(radial(angle,len*.56,lift*.24))
      const elbow=mid.clone().add(radial(angle+range(-.6,.6),len*.47,lift*.76))
      // The leader and its extension share every ring at the elbow.
      for(const sign of [-1,1]){
        const a=angle+sign*range(.28,1.35),size=len*range(.43,.82)
        const base=sign<0?elbow:mid
        const knee=base.clone().add(radial(a,size*.56,lift*.15))
        const tip=knee.clone().add(radial(a+range(-.6,.6),size*.47,lift*.49))
        if(sign<0)limb([start,mid,elbow,knee,tip],[radius],6)
        else limb([mid,knee,tip],[radius*.46],3)
        crown(tip,a)
      }
    }
    const count=9
    for(let j=0;j<count;j++){
      reset(hash(Math.round(x*97)+j,Math.round(z*83)))
      const m=3+(j*3)%8
      a+=2.4
      bough(trunk[m],a,range(1.3,3.3),width[m]*.55,range(.4,2.5))
    }
    if(pos.length>210000)flush(true)
  }
  if(lod===2){
    // Identical edge samples at every level prevent cracks as detail changes.
    const grid=40
    for(let j=0;j<=grid;j++)for(let i=0;i<=grid;i++){
      const x=x0+i*tile/grid,z=z0+j*tile/grid
      const path=max(0,1-abs(x-trail(z))*.87+range(-.25,.25))
      const l=range(.73,1.09)*min(1,hole(x,z)*.78)**3
      const tint=[.22+path*.48,.29+path*.25,.13+path*.27]
      const margin=bank(x,z)-shore(x,z)
      const gravel=min(1,max(0,1.23-margin*.9+.22*sin(z*2+x)))
      const k=vertex(v(x,floor(x,z),z),tint.map(t=>t*l),-4-gravel,x*.18,z*.18)
      if(i&&j)quad(k-grid-2,k-grid-1,k,k-1)
    }
    // Broken patches of rushes along the high-water mark.
    if(detail&&bank(X,Z)<16){
      for(let i=0;i<920;i++){
        const x=x0+rand()*tile,z=z0+rand()*tile
        const depth=floor(x,z)+.84
        if(bank(x,z)>shore(x,z)+1.55||depth<-.23||depth>.83||sin(z*2.8+x*3)+sin(x*5-z)<-.32)continue
        const h=range(.29,1.06)
        for(let j=0;j<10;j++){
          const a=j*2.4+x
          const foot=v(x,depth-.94,z).add(radial(a,rand()*.13,0))
          const width=radial(a+1.57,.019,0)
          const k=vertex(foot.clone().add(width),[.09,.14,.052])
          vertex(foot.clone().sub(width),[.1,.13,.05])
          vertex(foot.add(radial(a,h*rand()*.52,h*range(.6,1.1))),[.54,.65,.26],0,0,0,.095)
          indices.push(k,k+1,k+2)
        }
      }
    }
    flush()
    if(bank(X,Z)<18)riverStones(x0,z0,near,vertex,quad)
    for(const [x,,z,h,r,lean] of trees){
      if(x>=x0&&x<x0+tile&&z>=z0&&z<z0+tile)tree(x,z,r,h,lean)
    }
    flush(true)
    return parts
  }
  function flowers(p,h){
    const top=p.clone().add(v(.08,h,.04))
    limb([p,top],[.009,.004],3)
    const pink=rand()<.36
    for(let j=0;j<7;j++){
      const a=j*2.4
      const b=top.clone().add(radial(a,.047,-j*.037))
      const color=pink?[1,.45+j*.036,.72]:[1,.97,.77]
      for(let k=0;k<5;k++){
        const t=k*1.257
        const i=vertex(b,[1,.59,.08])
        for(const l of [-.48,.48]) vertex(b.clone().add(radial(t+l,.038,.009+.019*cos(t+a))),color)
        indices.push(i,i+1,i+2)
      }
    }
  }
  function clear(x,z,padding){
    return bank(x,z)>shore(x,z)+.53+.35*sin(x+2*z)&&hole(x,z)>2.1&&!trees.some(([a,,b,,r])=>hypot(x-a,z-b)<r*1.38+padding)
  }
  {
    // Separate seeded populations coexist, so no plant changes when a chunk loads.
    const dense=lod===0
    reset(hash(I+152,J+lod*971))
    for(let i=0;i<(dense?3700:1750);i++){
      const x=x0+rand()*tile,z=z0+rand()*tile
      if(!clear(x,z,.096))continue
      const away=abs(x-trail(z))+.21*sin(x*4+z*3)
      const size=min(1,max(.04,away-.39))*(clear(x,z,.6)?1:.51)
      if(rand()>size)continue
      const y=floor(x,z),p=v(x,y-.032,z)
      clump=p
      reach=dense?range(20,25):range(33,41)
      const f=.6+.27*sin(x*2+z)+.13*sin(z*4)
      if(rand()<.012&&size>.8&&clear(x,z,.81)){
        reach=dense?25:41
        for(let j=0;j<9;j++){
          const a=j*2.4
          spray(p,radial(a,range(.28,.63),range(.26,.82)),a+1.57,.49,2)
        }
      }else if(rand()<.036&&f>.68)flowers(p,range(.37,.84)*size)
      const h=size*range(.17,.53)*(.41+f)
      for(let j=0;j<(dense?5:4);j++){
        const a=j*2.4+rand()
        const b=p.clone().add(radial(a,rand()*.083,0))
        const l=range(.58,1.2)*h,shade=range(.45,1)*(.75+f*.42)
        const w=radial(a+1.57,dense?.017:.026,0)
        const k=vertex(b.clone().sub(w),[.065,.12,.075])
        vertex(b.clone().add(w),[.065,.12,.075])
        vertex(b.add(radial(a+.7,l*rand()*.75,l)),[shade*.56,shade*.76,shade*.22],0,0,0,l*.24)
        indices.push(k,k+1,k+2)
      }
    }
    flush()
  }
  if(lod!==0)return parts
  // Small flints and fallen leaves break up the earth at the path edges.
  for(let j=0;j<1650;j++){
    const z=z0+rand()*tile,x=x0+rand()*tile
    if(bank(x,z)<shore(x,z)+1.4||hole(x,z)<1.45)continue
    const p=v(x,floor(x,z)+.011,z)
    clump=p; reach=range(16,23)
    const size=range(.012,.065),a=rand()*6.28
    const leaf=rand()<.54
    const tint=leaf?[.52,.32,.08]:[.37,.34,.29]
    const k=vertex(p.clone().add(v(0,size*.45,0)),tint.map(c=>c*1.6))
    for(let m=0;m<6;m++){
      const r=m*Math.PI/3
      const q=p.clone().add(radial(a,size*cos(r),0)).add(radial(a+1.57,size*sin(r)*(leaf?.33:.8),0))
      vertex(q,tint)
      indices.push(k,k+1+m,k+1+(m+1)%6)
    }
  }
  flush()
  for(let j=0;j<205;j++){
    const x=x0+rand()*tile,z=z0+rand()*tile
    const p=v(x,floor(x,z)+range(.12,6),z)
    clump=p; reach=range(15,21)
    const r=range(.012,.048)
    const i=vertex(p,[1,1,1],3,-r,-r,r)
    vertex(p,[1,1,1],3,r,-r,r)
    vertex(p,[1,1,1],3,r,r,r)
    vertex(p,[1,1,1],3,-r,r,r)
    quad(i,i+1,i+2,i+3)
  }
  flush()
  return parts
}

self.onmessage=({data})=>{
  const start=performance.now()
  const parts=build(data)
  self.postMessage({...data,parts,ms:performance.now()-start},parts.flat().filter(ArrayBuffer.isView).map(a=>a.buffer))
}
