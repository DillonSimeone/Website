function crackedRenderer(canvas) {
  const ctx = canvas.getContext('2d')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const memories=[0,1,2].map(i=>{
    const image=new Image()
    image.src='memory-'+i+'.jpg'
    return image
  })
  // Focal points inside the four frames of each contact sheet.
  const focusPoints=[
    [[.51,.44],[.60,.54],[.53,.36],[.56,.51]],
    [[.54,.41],[.48,.60],[.65,.51],[.53,.57]],
    [[.54,.41],[.29,.39],[.48,.40],[.46,.50]]
  ]
  const images = ['window','forest','study'].map((name,i) => {
    const img = new Image()
    img.src = paneTextures[i] || name + '.jpg'
    return img
  })
  const {sin,cos,min,max,abs,hypot} = Math
  const clamp = x => max(0,min(1,x))
  const ease = x => clamp(x)**2*(3-2*clamp(x))
  const mix = (a,b,t) => a+(b-a)*t
  let seed = 397
  const rand = () => (seed = seed*16807%2147483647)/2147483647
  const rain = Array.from({length:650},()=>[rand(),rand(),rand()])
  // Rays divide the pane into convex sectors. Secondary breaks cut just
  // one existing cell, so both fragments inherit the same cut endpoints.
  function fracture(cx,cy,count){
    const pieces=[],seams=[],center=[cx,cy]
    const angle=([x,y])=>Math.atan2(y-cy,x-cx)
    const corners=[[290,80],[1396,80],[1396,697],[290,697]]
    const rays=[]
    for(let i=0;i<count;i++){
      const a=(i+rand()*.76)*Math.PI*2/count
      const dx=cos(a),dy=sin(a)
      const r=min(((dx>0?1396:290)-cx)/dx,((dy>0?697:80)-cy)/dy)
      rays.push([cx+r*dx,cy+r*dy])
    }
    rays.sort((a,b)=>angle(a)-angle(b))
    function cut(a,b,start,width){
      seams.push({a,b,start,width,flash:rand()})
    }
    function divide(points,depth){
      const x=points.reduce((sum,p)=>sum+p[0],0)/points.length
      const y=points.reduce((sum,p)=>sum+p[1],0)/points.length
      const size=max(...points.map(([u,v])=>hypot(u-x,v-y)))
      const area=abs(points.reduce((s,[u,v],i)=>{
        const [a,b]=points[(i+1)%points.length]
        return s+u*b-v*a
      },0))/2
      if(depth<5 && size>32 && (depth===0 || area>4000+rand()*18000 || (hypot(x-cx,y-cy)<120 && rand()>.28))){
        const a=Math.atan2(y-cy,x-cx)+(rand()-.5)*1.65
        const k=(rand()-.5)*size*.64
        const dist=([u,v])=>(u-x)*cos(a)+(v-y)*sin(a)-k
        const halves=[[],[]],ends=[]
        points.forEach((p,i)=>{
          const q=points[(i+1)%points.length],d=dist(p),e=dist(q)
          halves[+(d>0)].push(p)
          if(d*e<0){
            const t=d/(d-e), hit=[mix(p[0],q[0],t),mix(p[1],q[1],t)]
            halves.forEach(h=>h.push(hit))
            ends.push(hit)
          }
        })
        if(ends.length===2){
          ends.sort((a,b)=>hypot(a[0]-cx,a[1]-cy)-hypot(b[0]-cx,b[1]-cy))
          cut(...ends,.19+depth*.09+rand()*.16,.36+rand()*.75)
          halves.forEach(h=>divide(h,depth+1))
          return
        }
      }
      pieces.push({points,x,y,dx:x-cx,dy:y-cy,size,area,spin:rand()*3-1.5,z:rand()*2-1,id:pieces.length})
    }
    rays.forEach((a,i)=>{
      const b=rays[(i+1)%rays.length]
      const delta=p=>(angle(p)-angle(a)+2*Math.PI)%(2*Math.PI)
      const between=corners.filter(p=>delta(p)<delta(b)).sort((p,q)=>delta(p)-delta(q))
      cut(center,a,rand()*.14,1+rand()*.7)
      divide([center,a,...between,b],0)
    })
    const score=p=>p.area/(p.size*p.size)*min(p.size,130)/(1+hypot(p.x-836,p.y-390)/200)
    const hero=pieces.reduce((a,b)=>score(a)>score(b)?a:b)
    return {pieces,seams,hero}
  }
  const patterns=[fracture(652,338,15),fracture(1324,565,11),fracture(853,109,9)]
  let impact=null, paint
  const backdrop=document.createElement('canvas')
  const copy=backdrop.getContext('2d')
  const fallback=document.createElement('canvas')
  fallback.width=520
  fallback.height=293
  function initPaint(){
    try{
      paint=panePainter(images)
    }catch(error){console.warn('Paint shader unavailable',error)}
    if(!paint)paint=i=>{
      fallback.getContext('2d').drawImage(images[i],0,0,520,293)
      return fallback
    }
  }
  let route=0, wanted=0, goal=0, hover=-1, phase=0, velocity=0, time=0, previous
  const cracks = [0,0,0]
  function advance(dt) {
    if(reduced.matches) {
      phase=goal
      velocity=0
      route=wanted
    }
    // A different impact can take over once the old pane has reassembled.
    if(route!==wanted && phase<.002){ phase=velocity=0; route=wanted }
    const target = route===wanted ? goal : 0
    const k = target===1 && phase<1 ? 8 : 4.6
    const delta = phase-target, v = velocity+k*delta, decay = Math.exp(-k*dt)
    phase = max(0,min(4,target+(delta+v*dt)*decay))
    velocity = (velocity-k*v*dt)*decay
    if(abs(phase-target)<.0005 && abs(velocity)<.003) {phase=target;velocity=0}
    cracks.forEach((c,i)=>{
      const on = phase>0 ? i===route : i===hover
      cracks[i] = reduced.matches ? +on : min(1,max(0,c+dt*(on?4:-6)))
    })
  }
  function photo(img,x,y,scale,alpha=1){
    ctx.globalAlpha=alpha
    ctx.drawImage(img,-x*scale,-y*scale,1672*scale,941*scale)
    ctx.globalAlpha=1
  }
  // Foreground silhouettes in the original 1672 × 941 room coordinates.
  // Keep the pane behind the flowers, pens, steam and hanging leaves.
  function clipPane(){
    polygon([[292,82],[1319,82],[1325,106],[1354,137],[1376,139],
      [1365,170],[1394,190],[1394,695],[589,695],[572,657],
      [558,621],[534,635],[538,695],[368,695],[378,656],[366,650],
      [345,671],[329,683],[324,653],[302,625],[306,607],[323,600],
      [318,577],[298,568],[305,543],[292,531]])
    ctx.clip()
  }
  function weather(x,y,w,h,scale){
    ctx.save()
    ctx.beginPath()
    ctx.rect(x,y,w,h)
    ctx.clip()
    ctx.lineWidth=1/scale
    ctx.strokeStyle='rgba(255,250,220,.38)'
    ctx.beginPath()
    for(const [a,b,d] of rain){
      const f=(b+time*(.32+d*.48))%1
      const u=x+a*w-f*21, v=y+h*f
      ctx.moveTo(u,v)
      ctx.lineTo(u-.6,v+4+d*12)
    }
    ctx.stroke()
    ctx.restore()
  }
  function drawCracks({seams},amount,alpha){
    if(!amount || !alpha)return
    ctx.save()
    for(const {a,b,start,width,flash} of seams){
      const t=ease((amount-start)/.26)
      if(!t)continue
      const x=mix(a[0],b[0],t),y=mix(a[1],b[1],t)
      ctx.globalAlpha=alpha*(.52+.45*flash)
      ctx.beginPath()
      ctx.moveTo(...a)
      ctx.lineTo(x,y)
      ctx.lineWidth=width*1.6
      ctx.strokeStyle='#0e2524'
      ctx.stroke()
      ctx.save()
      ctx.translate(.65,-.52)
      ctx.lineWidth=width*.83
      ctx.strokeStyle=flash>.42?'#fbfff6':'#b6cec7'
      ctx.stroke()
      ctx.restore()
      if(t<1){
        ctx.fillStyle='#fff9dc'
        ctx.fillRect(x-1,y-1,2,2)
      }
    }
    ctx.restore()
  }
  // Rz, Ry, Rx applied to a 5-unit extrusion. One unit is about a millimetre.
  function mesh(p,zoom,yaw,pitch,roll){
    const nx=sin(yaw),ny=-cos(yaw)*sin(pitch),nz=cos(yaw)*cos(pitch)
    const project=([u,v],z)=>{
      const a=(u-p.x)*cos(roll)-(v-p.y)*sin(roll)
      const b=(u-p.x)*sin(roll)+(v-p.y)*cos(roll)
      return [zoom*(a*cos(yaw)+nx*z),zoom*(a*sin(yaw)*sin(pitch)+b*cos(pitch)+ny*z)]
    }
    const face=z=>p.points.map(q=>project(q,z))
    const front=face(nz>=0?2.5:-2.5),back=face(nz>=0?-2.5:2.5)
    return {front,back,nx,ny,nz}
  }
  function polygon(points){
    ctx.beginPath()
    ctx.moveTo(...points[0])
    for(let i=1;i<points.length;i++)ctx.lineTo(...points[i])
    ctx.closePath()
  }
  function memory(front,nx,ny,opacity){
    const sheet=memories[route]
    if(!sheet.naturalWidth)return
    const left=min(...front.map(q=>q[0])),right=max(...front.map(q=>q[0]))
    const top=min(...front.map(q=>q[1])),bottom=max(...front.map(q=>q[1]))
    const frame=sheet.naturalWidth/2
    const page=max(0,phase-1),first=Math.floor(page)
    const blend=ease((page-first-.22)/.56)
    function reflect(i,weight){
      const [u,v]=focusPoints[route][i]
      const size=max(right-left,bottom-top)*1.03
      const dx=max(right-size,min(left,-size*(u+.034*nx)))
      const dy=max(bottom-size,min(top,-size*(v+.034*ny)))
      ctx.globalAlpha=opacity*weight
      ctx.drawImage(sheet,(i%2)*frame+3,Math.floor(i/2)*frame+3,
        frame-6,frame-6,dx,dy,size,size)
    }
    if(blend<1)reflect(first,(1-blend)/(1-opacity*blend))
    if(blend>0)reflect(first+1,blend)
  }
  // Secondary fragments retain their projected thickness. Only the larger
  // ones need a photographic reflection, and none need a full canvas copy.
  function fragment(front,back,nx,ny,nz,r,opacity){
    ctx.globalAlpha=opacity
    polygon(back)
    ctx.fillStyle='#31685d88'
    ctx.fill()
    polygon(front)
    ctx.fillStyle=ny>.2?'#ffdb9e45':'#bcf6f833'
    ctx.fill()
    ctx.lineWidth=1+abs(nx)
    ctx.strokeStyle=nx+ny>.45?'#fff6c9de':'#c5f4e795'
    ctx.stroke()
    if(r>min(canvas.width,canvas.height)*.106 && abs(nz)>.12){
      ctx.clip()
      ctx.globalAlpha=opacity*(.27+.42*(1-abs(nz)))
      const u=836+nx*nz*740,v=470+ny*nz*420
      ctx.drawImage(images[ny*nz>.14?1:2],u-216,v-216,432,432,-r,-r,2*r,2*r)
    }
  }
  function glass(p,x,y,zoom,yaw,pitch,roll,opacity,hero){
    const r=p.size*zoom+5*zoom
    if(x+r<0||x-r>canvas.width||y+r<0||y-r>canvas.height)return
    const {front,back,nx,ny,nz}=mesh(p,zoom,yaw,pitch,roll)
    ctx.save()
    ctx.translate(x,y)
    if(!hero){
      fragment(front,back,nx,ny,nz,r,opacity)
      ctx.restore()
      return
    }
    ctx.globalAlpha=opacity
    polygon(back)
    ctx.fillStyle='#24695c55'
    ctx.fill()
    for(let i=0;i<front.length;i++){
      const j=(i+1)%front.length,a=front[i],b=front[j]
      const dx=b[0]-a[0],dy=b[1]-a[1],length=hypot(dx,dy)||1
      const light=(dy*.68+dx*.73)/length
      polygon([a,b,back[j],back[i]])
      const strip=ctx.createLinearGradient(...a,...b)
      strip.addColorStop(0,'#154d46')
      strip.addColorStop(.32,light>.2?'#c3edd4':'#539783')
      strip.addColorStop(.37,light>.65?'#fffadc':'#78bcac')
      strip.addColorStop(1,'#103934')
      ctx.fillStyle=strip
      ctx.fill()
    }
    polygon(front)
    ctx.save()
    ctx.clip()
    // Sample the unbroken view with a thickness-dependent displacement.
    const shift=zoom*5/(.45+abs(nz))
    ctx.globalAlpha=opacity*.94
    ctx.drawImage(backdrop,-x+nx*shift,-y+ny*shift)
    const source=[2,1,0][route]
    const u=836+380*nx*nz*2+95*(x/canvas.width-.5)
    const v=470+225*ny*nz*2
    const scale=r/185
    ctx.scale(-1,1)
    const fresnel=.055+.88*(1-abs(nz))**4
    photo(images[source],u,v,scale,opacity*min(.97,fresnel+.22*ease(phase*2)))
    ctx.scale(-1,1)
    memory(front,nx,ny,opacity*.91*ease((phase-.16)/.64)*ease(abs(nz)*4))
    ctx.restore()
    const shine=ctx.createLinearGradient(-r,-r,r,r)
    const glint=.5+.38*sin(yaw*2+pitch)
    shine.addColorStop(0,'#5fcabe39')
    shine.addColorStop(glint-.08,'#f6fff501')
    shine.addColorStop(glint,'#fffbdc55')
    shine.addColorStop(glint+.025,'#fffaed08')
    shine.addColorStop(1,'#a1e5ea36')
    ctx.fillStyle=shine
    ctx.fill()
    front.forEach((a,i)=>{
      const b=front[(i+1)%front.length]
      const glimmer=abs(sin(Math.atan2(b[1]-a[1],b[0]-a[0])+yaw+.7))**8
      ctx.beginPath()
      ctx.moveTo(...a)
      ctx.lineTo(...b)
      ctx.globalAlpha=opacity*(.24+.76*glimmer)
      ctx.lineWidth=.5+min(2,zoom)*glimmer
      ctx.strokeStyle='#ffffec'
      ctx.stroke()
    })
    ctx.restore()
  }
  function draw(w,h){
    if(!paint)initPaint()
    ctx.imageSmoothingEnabled=false
    const {pieces,hero} = patterns[route]
    const inside = route===1, high = route===2
    if(phase<3.82)impact=null
    const burst = ease(phase), follow = ease((phase-.75)/1.15)
    const flight = clamp((phase-1)/3), fall = flight*flight
    const outside = inside ? 0 : ease((phase-1)/1.25)
    const land = ease((phase-3.55)/.45)
    const base = max(w/1672,h/941)
    const portrait = w<h
    const roomZoom = base*(1+follow*(inside?.32:1.12)+fall*(inside?.55:0))
    const aimX = mix(836,inside?945:hero.x,follow)
    const aimY = mix(470,inside?760:hero.y,follow)
    const roomX = min(0,max(w-1672*roomZoom,w/2-aimX*roomZoom))
    const roomY = min(0,max(h-941*roomZoom,h*.45-aimY*roomZoom))
    if(outside<1){
      ctx.save()
      ctx.translate(roomX,roomY)
      ctx.scale(roomZoom,roomZoom)
      photo(paint(0,time,0),0,0,1)
      clipPane()
      weather(290,80,1106,617,roomZoom)
      patterns.forEach((pattern,i)=>drawCracks(pattern,cracks[i],1-ease(phase*3)))
      ctx.restore()
    }
    if(outside){
      const s=base*(1.12+flight*.34+fall*.75)
      const x=min(1672-w/(2*s),high?1080:830+70*flight)
      const y=max(h/(2*s),min(941-h/(2*s),high?245+fall*320:354+fall*510))
      ctx.save()
      ctx.translate(w/2,h/2)
      photo(paint(1,time,flight),x,y,s,outside)
      ctx.globalAlpha=outside
      weather(-w/2,-h/2,w,h,1)
      ctx.restore()
    }
    if(!phase)return
    if(backdrop.width!==w || backdrop.height!==h){backdrop.width=w;backdrop.height=h}
    copy.drawImage(canvas,0,0)
    ctx.imageSmoothingEnabled=true
    // Project the cloud relative to the original pane, with depth toward the viewer.
    const t=phase
    const cloud=pieces.filter(p=>p!==hero).map(p=>{
      const depth = (p.z*.58+(inside?.18:-.14))*t
      const s = 1/max(.16,1-depth)
      return {p,depth,s}
    }).sort((a,b)=>a.depth-b.depth)
    for(const {p,depth,s} of cloud){
      const alpha=ease(t*5)*(1-ease((t-1.05)/1.24))*(1-ease((depth-.68)/.17))
      if(!alpha)continue
      const x=roomX+roomZoom*(836+(p.x-836+p.dx*t*.24)*s)
      const y=roomY+roomZoom*(390+(p.y-390+p.dy*t*.25+78*t*t-45*t)*s)
      // A receding fragment stays behind the desk objects.
      ctx.save()
      if(depth<=0 || t<.12){
        ctx.translate(roomX,roomY)
        ctx.scale(roomZoom,roomZoom)
        clipPane()
        ctx.scale(1/roomZoom,1/roomZoom)
        ctx.translate(-roomX,-roomY)
      }
      glass(p,x,y,roomZoom*s,p.spin*t,p.z*1.7*t,p.spin*t*.42,alpha,false)
      ctx.restore()
    }
    // Camera tracking takes over as the other fragments leave the frame.
    const focus = ease((phase-.14)/(portrait?.86:1.55))
    const radius = min(w*.36,h*.32)
    const zoom=mix(base,radius/hero.size,focus)*(1+(portrait?.14:.32)*sin(Math.PI*flight))
    let x=mix(w/2+(hero.x-836)*base,w*(.5+.065*sin(6*flight)*(1-land)),focus)
    let y=mix(h/2+(hero.y-470)*base,h*((portrait?.29:.41)+fall*(portrait?.09:.16)),focus)
    const turn=min(flight/.85,1)**1.35
    const yaw=(inside?-1:1)*(.36*burst*(1-turn)+2*Math.PI*turn+.66*sin(2*Math.PI*turn))
    const pitch=mix(.28*burst+sin(turn*7)*.46,1.13,land)
    const roll=(high?-1:1)*(.21*burst+turn*2.7)
    // Pivot on the first contacting back-face vertex. Retain that vertex
    // throughout settlement instead of recomputing a bounding-box shadow.
    if(land){
      const settled=mesh(hero,radius/hero.size,0,1.13,roll).back
      const index=settled.reduce((best,q,i)=>q[1]>settled[best][1]?i:best,0)
      const tip=mesh(hero,zoom,yaw,pitch,roll).back[index]
      const tx=w*.5+(portrait?settled[index][0]:0),ty=h*(portrait?.42:.64)
      const contact=ease((phase-3.55)/.27)
      x=mix(x,tx-tip[0],contact)
      y=mix(y,ty-tip[1],contact)
      if(phase>=3.82 && route===0){
        if(impact===null)impact=time
        ctx.save()
        ctx.translate(x+tip[0],y+tip[1])
        for(let i=0;i<3;i++){
          const r=(time-impact-i*.12)/1.55
          if(r<=0||r>=1)continue
          ctx.globalAlpha=(1-r)**2*.72
          ctx.beginPath()
          ctx.ellipse(0,0,radius*r*1.45,radius*r*.25,0,0,Math.PI*2)
          ctx.strokeStyle='#ffedbb'
          ctx.lineWidth=1.5
          ctx.stroke()
        }
        ctx.restore()
      }
    }
    glass(hero,x,y,zoom,yaw,pitch,roll,ease(t*5),true)
  }
  function frame(now){
    const dt=min(.055,(now-(previous??now))/1000)
    previous=now
    if(!reduced.matches)time+=dt
    advance(dt)
    if(images.every(img=>img.naturalWidth)){
      const dpr=min(devicePixelRatio,1.75)
      const w=Math.round(canvas.clientWidth*dpr),h=Math.round(canvas.clientHeight*dpr)
      if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h}
      if(w && h)draw(w,h)
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  return {
    preview(i){hover=i},
    go(i,level){wanted=i;goal=level;hover=-1}
  }
}
