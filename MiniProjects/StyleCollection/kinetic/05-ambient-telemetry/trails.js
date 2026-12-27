import {Vector3} from 'three'
import {floor,river,sites,trail} from './world.js'
import {shelves} from './pages.js'

const $=id=>document.getElementById(id)
const root=new URL('../../../../',import.meta.url)
const names=[
  ['The first light','Portfolio',trail(13),13],
  ['The mill','Projects',river(5),5],
  ['Foxglove hollow','Mini projects',-12,-11],
  ['The looking glass','Style collection',trail(-19),-19],
  ['The high bough','Writing',-23,19,7],
  ['The old school','Course archive',-26,-20],
  ['The crossroads','Work',trail(31),31],
  ['Firefly bend','Electronics',river(-21),-21],
  ['The singing ford','Universal Music Design',river(26),26],
  ['The workshop','Glue & tools',14,-12]
]
function landmark([name,topic,x,z,height=1.6],index){
  // Find a clear landing and line of sight to the lantern.
  const nearby=sites(x,z,11)
  let score=-Infinity,arrival,point
  for(let i=0;i<64;i++){
    const yaw=i*2.4,r=i*.054
    const p=new Vector3(x+r*Math.sin(yaw),0,z+r*Math.cos(yaw))
    const q=p.clone().add(new Vector3(3*Math.sin(yaw),0,3*Math.cos(yaw)))
    const mid=p.clone().lerp(q,.5)
    const clearance=Math.min(3,...nearby.flatMap(([a,,b,,w])=>[p,q,mid].map(v=>Math.hypot(v.x-a,v.z-b)-w)))
    const value=clearance-r*.85
    if(value<=score)continue
    score=value
    p.y=Math.max(floor(p.x,p.z)+height,.7)
    q.y=Math.max(floor(q.x,q.z)+height,.7,floor(mid.x,mid.z)+1.3)
    point=p
    arrival=[q,Math.atan2(p.y-q.y,3),yaw,index%2?-10:13]
  }
  const pin=document.createElement('button')
  pin.className='lantern'
  pin.hidden=true
  pin.innerHTML='<span>✧</span><em>'+name+'</em>'
  pin.setAttribute('aria-label',topic)
  $('lights').append(pin)
  return {name,topic,point,arrival,pin,pages:shelves[index]}
}

function label(path){
  if(!path)return 'Dillon Simeone'
  if(path==='#shop')return 'Shop'
  return path.replace(/\/index\.html?$/i,'').split('/').pop().replace(/\.html?$/i,'')
    .replace(/[-_]+/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2')
}
export function trails(camera,travel,release){
  const stops=names.map(landmark)
  const guide=$('guide'),list=$('paths'),search=$('find'),reader=$('reader')
  let location=null,iframe=null
  function read(path){
    const url=new URL(path==='#shop'?path:path.split('/').map(encodeURIComponent).join('/'),root)
    $('external').href=url
    $('pageName').textContent=label(path)
    iframe=document.createElement('iframe')
    iframe.title=label(path)
    iframe.src=url
    iframe.onload=()=>{
      try{iframe.contentWindow.addEventListener('keydown',e=>{
        if(e.key==='Escape')reader.close()
      })}catch{} // Off-site navigation keeps the return bar available.
    }
    reader.append(iframe)
    reader.showModal()
  }
  reader.onclose=()=>{iframe.remove();iframe=null}
  $('return').onclick=()=>reader.close()
  function row(title,note,action){
    const b=document.createElement('button')
    const sub=document.createElement('span')
    b.textContent=title
    sub.textContent=note
    b.append(sub)
    b.onclick=action
    list.append(b)
  }
  function visit(stop,path){
    guide.close()
    release()
    travel.go(stop.arrival,()=>{
      show(stop)
      if(path!==undefined)read(path)
    })
  }
  function render(){
    const query=search.value.trim().toLowerCase()
    list.replaceChildren()
    $('heading').textContent=location?.name??'Woodland atlas'
    $('all').hidden=!location
    for(const stop of location?[location]:stops){
      if(!location&&!query){
        row(stop.name,stop.topic+'  ·  '+stop.pages.length+'  ↗',()=>visit(stop))
        continue
      }
      for(const path of stop.pages){
        const title=label(path)
        if(![title,path,stop.topic].join(' ').toLowerCase().includes(query))continue
        row(title,path||'Portfolio home',()=>location?read(path):visit(stop,path))
      }
    }
    if(!list.childElementCount)list.textContent='No matching pages'
    list.scrollTop=0
  }
  function show(stop){
    release()
    travel.stop()
    location=stop
    search.value=''
    search.placeholder=stop?'Search '+stop.topic:'Search every page'
    render()
    if(!guide.open)guide.showModal()
  }
  $('atlas').onclick=$('all').onclick=()=>show(null)
  $('closeGuide').onclick=()=>guide.close()
  search.oninput=render
  const projected=new Vector3()
  for(const stop of stops)stop.pin.onclick=()=>visit(stop)
  function update(){
    for(const {pin,point} of stops){
      const dist=camera.position.distanceTo(point)
      const p=projected.copy(point).project(camera)
      pin.hidden=dist>13||p.z>1||p.z<0||Math.abs(p.x)>.94||Math.abs(p.y)>.86
      if(pin.hidden)continue
      pin.style.left=(50+p.x*50)+'%'
      pin.style.top=(50-p.y*50)+'%'
      pin.style.opacity=Math.min(1,(13-dist)/4)
    }
  }
  return {update,get reading(){return !!iframe},get open(){return guide.open||reader.open}}
}
