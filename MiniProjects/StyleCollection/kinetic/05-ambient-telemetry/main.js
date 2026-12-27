import {trails} from './trails.js'
import * as T from 'three'
import {foliage,surface} from './flora.js'
import {reset} from './random.js'
import {director} from './travel.js'
import {edge,floor} from './world.js'
import {forest} from './stream.js'
import {monitor} from './monitor.js'
import {sunlight} from './light.js'

const $=id=>document.getElementById(id)
const defaults={azimuth:180,elevation:21,exposure:.93,warmth:1,fog:.05,mist:.47,rays:2.98,wind:.56,dust:.27,speed:4,fov:71,scale:1}
const state={...defaults}
const camera=new T.PerspectiveCamera(state.fov,1,.035,88)
camera.rotation.order='YXZ'
const travel=director(camera,state)
const canvas=$('view')
const renderer=new T.WebGPURenderer({canvas,forceWebGL:location.search.includes('webgl')})
await renderer.init()
renderer.outputColorSpace=T.LinearSRGBColorSpace
const scene=new T.Scene()
reset()
const light=sunlight(foliage(),surface(),camera,state,renderer.backend.isWebGPUBackend)
const world=forest(scene,light.mat)
const log=monitor(renderer,world,state,camera)
renderer.info.autoReset=false

function resize(){
  camera.aspect=innerWidth/innerHeight
  camera.fov=state.fov
  camera.updateProjectionMatrix()
  const ratio=Math.min(devicePixelRatio,1.5)*state.scale
  renderer.setSize(Math.round(innerWidth*ratio),Math.round(innerHeight*ratio),false)
  light.target.setSize(canvas.width,canvas.height)
}
window.onresize=resize
resize()

let drag,shot,frame,stored,elapsed=0,frames=0,time=0
const velocity=new T.Vector3(),keys=new Set()
const atlas=trails(camera,travel,()=>{release();velocity.setScalar(0)})
function home(){
  travel.stop()
  velocity.setScalar(0)
  camera.position.set(0,1.52,5.65)
  camera.rotation.set(.018,Math.PI-.07,0)
}
home()
function pose(){
  return {position:camera.position.toArray(),pitch:camera.rotation.x,yaw:camera.rotation.y}
}
const snapshot=()=>({settings:{...state,travelSun:undefined},...pose()})
const sliders=[]
function slider(key,name,min,max,step=.01){
  const label=document.createElement('label')
  label.innerHTML=name+'<input type="range"><output></output>'
  const input=label.firstElementChild
  Object.assign(input,{min,max,step})
  const update=()=>{
    input.value=state[key]
    label.lastElementChild.value=state[key]
  }
  input.oninput=()=>{
    state[key]=Number(input.value)
    if(key==='scale'||key==='fov')resize()
    update()
  }
  sliders.push(update)
  update()
  $('settings').append(label)
}
slider('azimuth','Sun bearing',-180,180,1)
slider('elevation','Sun height',3,85,1)
slider('exposure','Exposure',.25,2)
slider('warmth','Warmth',-1,1)
slider('fog','Distance fog',0,.12,.001)
slider('mist','Low mist',0,5)
slider('rays','Godrays',0,3)
slider('dust','Pollen',0,2)
slider('wind','Wind',0,2)
slider('speed','Fly speed',.5,18,.5)
slider('fov','Lens °',30,100,1)
slider('scale','Resolution',.4,1.5,.05)
function sync(){
  sliders.forEach(fn=>fn())
  resize()
}
$('edit').onclick=()=>{
  const panel=document.querySelector('aside')
  $('overlay').hidden=false
  panel.hidden=!panel.hidden
  $('edit').textContent=panel.hidden?'Live editor   F2':'Close   F2'
}
$('reset').onclick=()=>{ Object.assign(state,defaults); home(); sync() }
for(const name of ['home','river','dive','burrow']){
  $(name).onclick=()=>{
    release()
    velocity.setScalar(0)
    travel.go(name)
  }
}
try{stored=JSON.parse(localStorage.getItem('forest05'))}catch{}
$('restore').disabled=!stored
$('save').onclick=()=>{
  stored=snapshot()
  try{localStorage.setItem('forest05',JSON.stringify(stored))}catch{}
  $('restore').disabled=false
  $('save').textContent='Saved ✓'
  setTimeout(()=>$('save').textContent='Save view',1300)
}
$('restore').onclick=()=>{
  if(!stored)return
  travel.stop()
  Object.assign(state,stored.settings)
  camera.position.fromArray(stored.position)
  camera.rotation.set(stored.pitch,stored.yaw,0)
  velocity.setScalar(0)
  sync()
}
$('export').onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}))
  a.download='midsummer.json'; a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
function release(){drag=null; keys.clear()}
window.addEventListener('blur',release)
window.onkeydown=e=>{
  if(atlas.open)return
  if(e.code==='Escape'&&shot){leave();return}
  if(shot||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.code==='F2'){e.preventDefault();$('edit').click()}
  if(e.code==='KeyH'&&!e.repeat)$('overlay').hidden=!$('overlay').hidden
  if(/^(Key[WASDQE]|Escape)$/.test(e.code))travel.stop()
  keys.add(e.code)
}
window.onkeyup=e=>keys.delete(e.code)
canvas.onpointerdown=e=>{
  if(shot)return
  travel.stop()
  canvas.setPointerCapture(e.pointerId)
  drag=[e.clientX,e.clientY]
}
canvas.onlostpointercapture=()=>drag=null
canvas.onpointermove=e=>{
  if(!drag||shot)return
  camera.rotation.y-=(e.clientX-drag[0])*.004
  camera.rotation.x=T.MathUtils.clamp(camera.rotation.x-(e.clientY-drag[1])*.004,-1.55,1.55)
  drag=[e.clientX,e.clientY]
}
const axis=(a,b)=>Number(keys.has('Key'+a))-Number(keys.has('Key'+b))
let crossing=false
function fly(dt){
  if(crossing&&!world.visible)return
  crossing=false
  const dir=new T.Vector3(axis('D','A'),0,axis('S','W')).applyQuaternion(camera.quaternion)
  dir.y+=axis('E','Q')
  dir.normalize().multiplyScalar(state.speed*(keys.has('ShiftLeft')?3:1))
  velocity.lerp(dir,1-Math.exp(-9*dt))
  const p=camera.position.addScaledVector(velocity,dt)

  // Crossing opposite faces preserves yaw, momentum and steering, including
  // diagonal or backward travel. The destination loads behind opaque fog.
  for(const axis of ['x','z']){
    if(Math.abs(p[axis])>=edge){
      p[axis]=-Math.sign(p[axis])*(edge-.12)
      crossing=true
    }
  }
  p.y=T.MathUtils.clamp(p.y,floor(p.x,p.z)+.16,42)
}

$('night').onclick=$('sky').onclick=()=>{
  travel.stop()
  release()
  velocity.setScalar(0)
  shot={...pose(),t:0,direction:1}
  $('overlay').hidden=true
  $('back').hidden=false
}
function leave(){
  if(frame){frame.remove(); frame=null}
  shot.direction=-1
  $('back').hidden=true
}
$('back').onclick=leave
function flight(dt){
  shot.t=T.MathUtils.clamp(shot.t+shot.direction*dt/4,0,1)
  const t=T.MathUtils.smoothstep(shot.t,0,1)
  camera.position.fromArray(shot.position)
  camera.position.y+=(Math.max(34,shot.position[1])-shot.position[1])*t
  camera.rotation.x=T.MathUtils.lerp(shot.pitch,1.44,t)
  camera.rotation.y=shot.yaw+t*.55
  state.travelSun=T.MathUtils.lerp(state.elevation,3,t)
  if(t===1&&!frame){
    frame=document.createElement('iframe')
    frame.title='Ambient spatial field'
    frame.src='./stars.html'
    frame.onload=()=>frame?.contentWindow.addEventListener('keydown',e=>{if(e.key==='Escape')leave()})
    document.body.append(frame)
  }
  if(t===0&&shot.direction<0){shot=null;delete state.travelSun;$('overlay').hidden=false}
  return T.MathUtils.smoothstep(t,0,.88)
}
let started=false,last=performance.now()
function tick(now){
  const delta=(now-last)/1000,dt=Math.min(.1,delta)
  last=now
  time+=dt
  const begin=performance.now()
  if(!frame&&!atlas.reading){
    if(started&&!shot&&!travel.update(dt))fly(dt)
    const dark=shot?flight(dt):0
    const stream=performance.now()
    world.update(camera.position,time)
    if(!started){
      if(!world.visible){
        requestAnimationFrame(tick)
        return
      }
      started=true
      $('loading')?.remove()
    }
    renderer.info.reset()
    const submit=performance.now()
    light.draw(renderer,scene,time,dark)
    if(!shot)atlas.update()
    log(delta,begin,stream,submit,true)
  }else log(delta,begin,0,0,false)
  elapsed+=delta;frames++
  if(elapsed>.45){
    $('stats').textContent=[renderer.backend.isWebGPUBackend?'WebGPU':'WebGL 2',Math.round(frames/elapsed)+' FPS',...camera.position.toArray().map(n=>n.toFixed(1))].join(' · ')
    elapsed=frames=0
  }
  requestAnimationFrame(tick)
}
tick(performance.now())
