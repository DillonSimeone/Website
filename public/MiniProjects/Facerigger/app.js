import {woodlandOgre} from './ogre.js'
import * as T from 'three'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const $ = id=>document.getElementById(id)
const samples=new Map(), clocks=new Map()
let faceEpoch=0, pipelined, parallel, landmarkBackend, lastReport=0
function measure(name,ms){
  if(!samples.has(name))samples.set(name,[])
  const list=samples.get(name)
  list.push(ms)
  if(list.length>60)list.shift()
}
function countFrame(name){
  const now=performance.now()
  if(clocks.has(name))measure(name,now-clocks.get(name))
  clocks.set(name,now)
}
function clearStats(){
  skipped=0
  samples.clear()
  clocks.clear()
  pipelined=landmarkBackend=parallel=undefined
  $('metrics').textContent='Waiting for measurements…'
}
$('clearProfile').onclick=clearStats
function report(now){
  if(!$('profile').open||now-lastReport<500)return
  lastReport=now
  const rows=[]
  for(const name of clocks.keys()){
    const list=samples.get(name)
    if(list)rows.push(name.padEnd(13)+(1000*list.length/list.reduce((a,b)=>a+b)).toFixed(1)+' fps')
  }
  if(lanes.length)rows.push(lanes.length+' active · '+skipped+' stale results')
  if(landmarkBackend)rows.push('GLR · '+landmarkBackend)
  if(parallel!==undefined)rows.push(parallel?'Parallel workers':'Single worker')
  if(pipelined!==undefined)rows.push(pipelined?($('overlap').value==='prefetch'?'Overlap + latest crop':'Overlapped fitting'):'Inline fitting')
  rows.push('','Stage          p50     p95   n')
  for(const [name,list] of samples){
    if(clocks.has(name))continue
    const sorted=list.slice().sort((a,b)=>a-b)
    const q=f=>sorted[Math.ceil(f*sorted.length)-1].toFixed(1).padStart(8)
    rows.push(name.padEnd(10)+q(.5)+q(.95)+String(list.length).padStart(4))
  }
  $('metrics').textContent=rows.join('\n')
}
const stage=$('stage'), video=document.querySelector('video'), overlay=$('overlay')
const status = message=>$('status').textContent=message
const renderer=new T.WebGLRenderer({alpha:true,antialias:true})
renderer.setPixelRatio(Math.min(devicePixelRatio,2))
stage.append(renderer.domElement)
const scene=new T.Scene(), camera=new T.PerspectiveCamera(34,1,.01,100)
const controls=new OrbitControls(camera,renderer.domElement)
controls.enablePan=false
controls.minDistance=2
controls.maxDistance=14
function reset(){
  camera.position.set(0,0,6/Math.min(1,camera.aspect))
  controls.update()
}
$('reset').onclick=reset
new ResizeObserver(()=>{
  camera.aspect=stage.clientWidth/stage.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(stage.clientWidth,stage.clientHeight,false)
  reset()
}).observe(stage)
scene.add(new T.HemisphereLight(0xfffaff,0x9390cc,1.9))
for(const [x,y,z,color,power] of [[-4,6,5,0xffeee0,2.5],[4,3,-3,0x93ffed,4]]){
  const light=new T.DirectionalLight(color,power)
  light.position.set(x,y,z)
  scene.add(light)
}
const rig=new T.Group(), mochi=new T.Group()
scene.add(rig)
rig.add(mochi)
function oval(color,x,y,z,a,b,c,glow=false){
  const mesh=new T.Mesh(new T.SphereGeometry(1,56,36),glow?new T.MeshBasicMaterial({color}):new T.MeshStandardMaterial({color,roughness:.32}))
  mesh.position.set(x,y,z)
  mesh.scale.set(a,b,c)
  mochi.add(mesh)
  return mesh
}
const shell=0xffac71, dark=0x202031, mint=0x90ffdc
const head=oval(shell,0,0,0,1.16,1.04,.95)
oval(dark,0,-.04,.42,1.065,.83,.66)
oval(dark,0,-1,0,.43,.27,.43)
const base=oval(shell,0,-1.28,0,.82,.21,.59)
const styles={
  Mochi:[shell,mint], Miso:[0xbb99ff,0xffde92],
  Clover:[0xff96b6,0xfff2ed], Pip:[0x76cfa5,0xeaff93]
}
const parts=new Map()
function part(name,mesh){
  parts.set(mesh,name)
  return mesh
}
part('Mochi',oval(dark,0,1,0,.055,.29,.055))
part('Mochi',oval(mint,0,1.32,0,.116,.116,.116,true))
const eyes=[], brows=[], cheeks=[], whiskers=[]
for(const side of [-1,1]){
  part('Mochi',oval(dark,side*1.1,0,0,.21,.42,.36))
  part('Mochi',oval(shell,side*1.21,0,0,.18,.34,.3))
  for(const inset of [false,true]){
    const ear=new T.Mesh(new T.ConeGeometry(inset?.24:.43,inset?.55:.89,4),
      new T.MeshStandardMaterial({color:inset?0xff9fb4:styles.Miso[0]}))
    ear.position.set(side*.78,.91,inset?.23:0)
    ear.rotation.z=-side*.32
    mochi.add(part('Miso',ear))
    part('Clover',oval(inset?0xffdddd:styles.Clover[0],side*.49,1.03,inset?.143:0,
      inset?.125:.215,inset?.47:.63,inset?.06:.19)).rotation.z=-side*.23
    part('Pip',oval(inset?0xffa457:styles.Pip[0],side*.96,.65,inset?.095:0,
      inset?.15:.24,inset?.15:.24,inset?.065:.14))
  }
  for(const dy of [-1,1]){
    const hair=part('Miso',oval(0xffde92,side*1.04,-.21+dy*.08,.66,.29,.014,.02,true))
    hair.rotation.z=side*dy*.18
    whiskers.push(hair)
  }
  eyes.push(oval(mint,side*.4,.03,1.02,.09,.17,.05,true))
  brows.push(oval(mint,side*.4,.32,.986,.14,.025,.045,true))
  cheeks.push(oval(0xff958f,side*.56,-.21,.96,.112,.041,.033,true))
}
const tongue=oval(0xff7898,0,0,0,.09,.1,.04,true)
const mouth=Array.from({length:64},()=>oval(mint,0,0,0,.026,.026,.026,true))
function surface(x,y){
  return .42+.66*Math.sqrt(Math.max(0,1-(x/1.065)**2-((y+.04)/.83)**2))
}
function animateMochi(w){
  const get=k=>w[k]||0
  const jaw=get('jaw_drop'), thrust=get('jaw_thrust')
  const shift=.15*(get('mouth_left')-get('mouth_right'))+.09*(get('jaw_sideways_left')-get('jaw_sideways_right'))
  for(const [i,s] of ['r','l'].entries()){
    const v=k=>get(k+'_'+s), sign=i*2-1
    const eye=eyes[i], brow=brows[i], cheek=cheeks[i]
    const squint=v('lid_tightener'), raise=v('cheek_raiser'), puff=v('cheek_puff')
    const ex=sign*.4+.115*(v('eyes_look_left')-v('eyes_look_right'))
    const ey=.03+.08*(v('eyes_look_up')-v('eyes_look_down'))+.03*raise
    eye.position.set(ex,ey,surface(ex,ey))
    eye.scale.y=.018+(.15+.07*v('upper_lid_raiser'))*(1-v('eyes_closed'))*(1-.7*squint)*(1-.3*raise)
    const inner=v('inner_brow_raiser'), outer=v('outer_brow_raiser'), down=v('brow_lowerer')
    const by=.32+.12*inner+.09*outer-.09*down
    brow.rotation.z=sign*(.48*outer-.48*inner+.5*down)
    brow.position.set(sign*.4,by,surface(.4,by))
    const cy=-.21+.09*raise+.07*v('nose_wrinkler')
    const cx=sign*(.56-.08*v('nose_wrinkler'))
    cheek.position.set(cx,cy,surface(cx,cy)+.02+.04*puff)
    cheek.scale.set(.112+.06*puff-.055*v('cheek_suck'),.041+.09*puff+.03*raise,.033+.05*puff)
    for(const hair of whiskers.slice(i*2,i*2+2))hair.position.y=cy+Math.sign(hair.rotation.z)*sign*.08
  }
  mouth.forEach((dot,i)=>{
    const t=i*Math.PI/32, u=Math.cos(t), a=Math.sin(t)
    const lip=a>0?'t':'b'
    // Crossfade left and right controls so the lip contour stays continuous.
    const v=(k,end='')=>((1+u)*get(k+'_l'+end)+(1-u)*get(k+'_r'+end))/2
    const funnel=.5*((1+a)*v('lip_funneler','t')+(1-a)*v('lip_funneler','b')), pucker=v('lip_pucker')
    const width=.155+.125*v('lip_corner_puller')+.1*v('lip_stretcher')+.04*v('dimpler')-.08*pucker-.045*funnel-.025*v('lip_tightener')
    const x=shift+u*width
    const bend=.115*v('lip_corner_puller')-.11*v('lip_corner_depressor')+.04*v('dimpler')
    const open=(1-get('lips_toward'))*(1-.8*v('lip_pressor'))
    const lift=a>0?.075*v('upper_lip_raiser'):.07*v('lower_lip_depressor')
    const y=-.32+bend*u*u+.02*((1+a)*get('chin_raiser_t')+(1-a)*get('chin_raiser_b'))+open*(jaw*.123*(a-1)+a*(lift+.075*funnel+.045*pucker))
    dot.position.set(x,y,surface(x,y)+.014+.065*pucker+.05*funnel+.04*thrust)
    dot.scale.setScalar(.026+.009*v('lip_pressor')-.014*v('lip_suck',lip))
  })
  const out=get('tongue_out')
  tongue.visible=out>.03
  tongue.scale.set(.085*out,.13*out,.035)
  tongue.position.set(shift+.12*(get('tongue_left')-get('tongue_right')),
    -.34-.17*jaw-.075*out+.1*(get('tongue_up')-get('tongue_down')),1.13)
}
const names=(await (await fetch('gnm-expression-mapper-metadata.json')).json()).output_expression_names
const aliases={jaw_drop:'jawOpen',jaw_sideways_left:'jawLeft',jaw_sideways_right:'jawRight',jaw_thrust:'jawForward',tongue_out:'tongueOut',mouth_left:'mouthLeft',mouth_right:'mouthRight'}
for(const [s,side] of [['l','Left'],['r','Right']]){
  for(const [key,mp] of Object.entries({eyes_closed:'eyeBlink',lip_corner_puller:'mouthSmile',lip_corner_depressor:'mouthFrown',brow_lowerer:'browDown',outer_brow_raiser:'browOuterUp',upper_lid_raiser:'eyeWide',cheek_raiser:'cheekSquint',nose_wrinkler:'noseSneer',lid_tightener:'eyeSquint',dimpler:'mouthDimple',lip_stretcher:'mouthStretch'})) aliases[key+'_'+s]=mp+side
  aliases['inner_brow_raiser_'+s]='browInnerUp'
  aliases['cheek_puff_'+s]='cheekPuff'
  aliases['lip_pucker_'+s]='mouthPucker'
  for(const [key,mp] of Object.entries({
    upper_lip_raiser:'mouthUpperUp',lower_lip_depressor:'mouthLowerDown',lip_pressor:'mouthPress',
    eyes_look_up:'eyeLookUp',eyes_look_down:'eyeLookDown',
    eyes_look_left:s==='l'?'eyeLookOut':'eyeLookIn',eyes_look_right:s==='r'?'eyeLookOut':'eyeLookIn'
  }))aliases[key+'_'+s]=mp+side
  for(const lip of ['t','b']){
    aliases['lip_funneler_'+s+lip]='mouthFunnel'
    aliases['lip_suck_'+s+lip]=lip==='t'?'mouthRollUpper':'mouthRollLower'
  }
}
Object.assign(aliases,{chin_raiser_b:'mouthShrugLower',chin_raiser_t:'mouthShrugUpper',lips_toward:'mouthClose'})
function bindName(name,key){
  const id=normalize(name)
  if(!lookup.has(id))lookup.set(id,new Set())
  lookup.get(id).add(key)
}
const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^xrfaceexpression2?/,'').replace(/fb$/,'')
const lookup=new Map()
for(const key of names){
  bindName(key,key)
  if(aliases[key]) bindName(aliases[key],key)
}
let bindings=[], weights={}, imported, neck, selection=0, sculpt, surfaceWorker
let latestFast={}, fittedWeights, correction={}, stableIdentity
const bridge=$('bridge')
const sensitivity=$('sensitivity')
sensitivity.oninput=()=>{
  const label=sensitivity.value+'%'
  $('gainValue').value=label
  sensitivity.setAttribute('aria-valuetext',label)
}
sensitivity.oninput()
function followMotion(){
  if(!fittedWeights)return drive(latestFast)
  if(!bridge.checked)return drive(fittedWeights)
  const combined={...fittedWeights}
  for(const key of names){
    if(aliases[key]&&key!=='tongue_out'){
      combined[key]=T.MathUtils.clamp(latestFast[key]+correction[key],0,1)
    }
  }
  drive(combined)
}
function receiveFit(values,cropWeights){
  fittedWeights={}
  for(const [i,key] of names.entries()){
    const weight=T.MathUtils.clamp(values[i],0,1)
    fittedWeights[key]=weight
    // Compare predictions on the same crop so a late fit cannot replay a blink.
    const offset=weight-cropWeights[key]
    correction[key]=T.MathUtils.lerp(correction[key]??offset,offset,.4)
  }
  followMotion()
}
function showScheduling(){
  const multiple=$('engine').value==='gmr'&&Number($('lanes').value)>1
  $('pace').hidden=$('laneNote').hidden=!multiple
  $('overlap').querySelector('[value="prefetch"]').disabled=multiple
  if(multiple&&$('overlap').value==='prefetch')$('overlap').value='direct'
}
// The compiled plan is specific to the full 252 px checkpoint.
$('variant').onchange=()=>{
  const option=$('gmrMode').querySelector('[value="native"]')
  option.disabled=$('variant').value!=='q4'
  if(option.disabled&&option.selected)$('gmrMode').value='tile'
}
$('variant').onchange()
$('lanes').onchange=showScheduling
$('engine').onchange=()=>{
  showScheduling()
  $('gainHelp').textContent=$('engine').value==='gmr'
    ?'100% is neutral. Try Maya, Aarav or Eli for tongue and brows.'
    :'100% is neutral. Choose GNM for tongue tracking.'
  $('landmarks').hidden=$('engine').value==='fast'
  $('concurrency').hidden=$('scheduling').hidden=$('resolution').hidden=$('kernel').hidden=$('assist').hidden=$('refine').hidden=$('engine').value!=='gmr'
}
$('engine').onchange()
let targetWeights={}, lastSeen=0, lastRender=0, previousCrop
const targetRotation=new T.Quaternion(), filteredRotation=new T.Quaternion()
function smoothAmount(){
  return Number($('smooth').value)/100
}
function drive(w){targetWeights=w}
function render(now){
  const started=performance.now()
  if(stream)countFrame('Display')
  const dt=Math.min(.08,(now-lastRender)/1000)
  lastRender=now
  const smooth=smoothAmount()
  const alpha=t=>smooth?1-Math.exp(-dt/(smooth*t)):1
  if(stream){
    const next={}
    const strength=sensitivity.valueAsNumber/100
    const smile=Number($('smileGain').value)/100
    for(const key of names){
      const gain=key.startsWith('lip_corner_puller')?smile:key.startsWith('lip_stretcher')?.5+.5*smile:1
      const from=weights[key]||0, delta=T.MathUtils.clamp(strength*gain*(targetWeights[key]||0),0,1)-from
      const tau=key.startsWith('eyes_closed')?.055:gnm&&!bridge.checked?.24:.14
      next[key]=from+delta*alpha(tau)
    }
    pose(next)
    const angle=filteredRotation.angleTo(targetRotation)
    filteredRotation.slerp(targetRotation,alpha(.21/(1+5*angle)))
  }
  if(neck){
    rig.quaternion.identity()
    neck.bone.quaternion.copy(neck.parentInverse).multiply(filteredRotation).multiply(neck.rest)
  }else rig.quaternion.copy(filteredRotation)
  if(sculpt?.goal){
    const attr=sculpt.geometry.attributes.position, a=alpha(.24)
    let distance=0
    for(let i=0;i<attr.array.length;i++){
      const delta=sculpt.goal[i]-attr.array[i]
      distance=Math.max(distance,Math.abs(delta))
      attr.array[i]+=a*delta
    }
    attr.needsUpdate=true
    sculpt.geometry.computeVertexNormals()
    sculpt.follow?.()
    if(distance<.00001)sculpt.goal=null
  }
  const draw=performance.now()
  renderer.render(scene,camera)
  if(stream){
    measure('Pose',draw-started)
    measure('Render',performance.now()-draw)
    report(draw)
  }
}
function pose(w){
  weights=w
  for(const [slider,keys] of sliders){
    if(stream && slider.parentElement.parentElement.tagName==='DETAILS'&&!slider.parentElement.parentElement.open)continue
    const value=Math.round(100*keys.reduce((sum,k)=>sum+(w[k]||0),0)/keys.length)
    if(slider.valueAsNumber!==value)slider.value=value
  }
  if(mochi.visible)animateMochi(w)
  for(const [mesh,index,keys] of bindings) mesh.morphTargetInfluences[index]=keys.reduce((sum,k)=>sum+(w[k]||0),0)/keys.length
}
function clearModel(){
  bindings=[]
  neck=null
  surfaceWorker?.terminate()
  surfaceWorker=sculpt=null
  if(imported){
    rig.remove(imported)
    imported.traverse(o=>{
      o.geometry?.dispose()
      for(const m of [o.material].flat().filter(Boolean)){
        Object.values(m).forEach(v=>{if(v?.isTexture)v.dispose()})
        m.dispose()
      }
    })
    imported=null
  }
  mochi.visible=true
}
const picker=$('avatar')
function updateSculpt(sentAt){
  if(!sculpt||!captured)return
  const gain=stream?sensitivity.valueAsNumber/100:1
  const expression=gain===1?captured.expression:captured.expression.map(x=>x*gain)
  const job={identity:stableIdentity||captured.identity,expression,sentAt,session}
  // Retain at most one replacement when mesh synthesis lags inference.
  if(sculpt.active)sculpt.latest=job
  else submitSculpt(job)
}
function submitSculpt(job){
  sculpt.active=job
  surfaceWorker.postMessage(job)
}
function openSurface(id,ogre=false){
  $('info').textContent='Loading GNM geometry…'
  surfaceWorker=new Worker('surface.js')
  surfaceWorker.onmessage=({data})=>{
    if(id!==selection)return
    if(data.error)return $('info').textContent=data.error
    if(!data.indices){
      const job=sculpt.active
      sculpt.active=null
      if(job.session===session){
        measure('Sculpt',data.ms)
        sculpt.shape?.(data.positions)
        sculpt.goal=data.positions
        if(job.sentAt!==undefined){
          countFrame('Mesh')
          measure('To mesh',performance.now()-job.sentAt)
        }
      }
      const next=sculpt.latest
      sculpt.latest=null
      if(next?.session===session)submitSculpt(next)
      return
    }
    const geometry=new T.BufferGeometry()
    geometry.setIndex(new T.BufferAttribute(data.indices,1))
    geometry.setAttribute('position',new T.BufferAttribute(data.positions,3))
    geometry.computeVertexNormals()
    imported=sculpt=new T.Mesh(geometry,new T.MeshStandardMaterial({color:0x9de1db,roughness:.6,side:T.DoubleSide}))
    if(ogre)woodlandOgre(sculpt)
    sculpt.scale.setScalar(ogre?7:8)
    sculpt.position.y=ogre?-1.88:-2
    mochi.visible=false
    rig.add(sculpt)
    $('name').textContent=ogre?'Bracken':'GNM Sculpt'
    $('info').textContent='Use GNM tracking for fitted shape and expression. Manual sliders only drive morph rigs.'
    updateSculpt()
    reset()
  }
  surfaceWorker.onerror=e=>{
    if(id===selection)$('info').textContent=e.message||'Could not start Sculpt worker.'
  }
  surfaceWorker.postMessage({init:true})
}
const characters={mpfb:'Maya',rpm:'Ivy',male:'Eli',aarav:'Aarav',omar:'Omar',kenji:'Kenji',tiger:'Tiger'}
picker.onchange=()=>{
  const id=++selection,name=picker.value
  $('license').hidden=name!=='rpm'
  if(Object.hasOwn(characters,name)){
    const url=name!=='rpm'?name+'.glb':'https://raw.githubusercontent.com/met4citizen/TalkingHead/main/avatars/brunette.glb'
    return loadAvatar({name:characters[name],arrayBuffer:async()=>{
      const response=await fetch(url)
      if(!response.ok)throw Error('Avatar download failed')
      return response.arrayBuffer()
    }},id,true)
  }
  clearModel()
  if(name==='surface'||name==='ogre')return openSurface(id,name==='ogre')
  const [color,accent]=styles[name]
  for(const [mesh,owner] of parts)mesh.visible=owner===name
  for(const mesh of [head,base])mesh.material.color.setHex(color)
  for(const mesh of [...eyes,...brows,...mouth])mesh.material.color.setHex(accent)
  $('name').textContent=name
  $('info').textContent='Switch characters while tracking. Stop the camera to test poses.'
  pose(weights)
  reset()
}
$('upload').onclick=()=>$('file').click()
$('file').onchange=e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(file)loadAvatar(file,++selection,false)
}
async function loadAvatar(file,id,builtin){
  $('info').textContent='Loading '+file.name+'…'
  try{
    const manager=new T.LoadingManager()
    manager.setURLModifier(url=>{
      if(!/^(blob:|data:)/.test(url))throw Error('Use a self-contained GLB.')
      return url
    })
    const {scene:model}=await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(),'')
    if(id!==selection)return
    const box=new T.Box3().setFromObject(model)
    const size=Math.max(...box.getSize(new T.Vector3()).toArray())
    if(!(size>0))throw Error('No visible geometry.')
    clearModel()
    imported=new T.Group()
    imported.add(model)
    const bone=model.getObjectByName('Head')
    if(bone?.isBone){
      const pivot=bone.getWorldPosition(new T.Vector3())
      const scale=builtin?(file.name==='Aarav'?6.1:7.2):12/size
      model.position.sub(pivot)
      model.position.y-=.25/scale
      imported.scale.setScalar(scale)
      neck={bone,rest:bone.getWorldQuaternion(new T.Quaternion()),
        parentInverse:bone.parent.getWorldQuaternion(new T.Quaternion()).invert()}
    }else{
      model.position.sub(box.getCenter(new T.Vector3()))
      imported.scale.setScalar(2.8/size)
    }
    const speech=builtin&&['Kenji','Omar','Tiger'].includes(file.name)
    const visemes={viseme_E:'mouthSmileLeft',viseme_O:'mouthFunnel',viseme_U:'mouthPucker',viseme_PP:'mouthClose',viseme_aa:'jawOpen'}
    model.traverse(o=>{
      for(const [name,index] of Object.entries(o.morphTargetDictionary||{})){
        let key=lookup.get(normalize(name))
        if(speech && Object.hasOwn(visemes,name)){
          if(name==='viseme_aa' && 'jawOpen' in o.morphTargetDictionary)continue
          key=name==='viseme_E'?['lip_corner_puller_l','lip_corner_puller_r']:lookup.get(normalize(visemes[name]))
        }
        if(key)bindings.push([o,index,[...key]])
      }
    })
    if(!builtin){
      picker.selectedIndex=-1
      $('license').hidden=true
    }
    mochi.visible=false
    rig.add(imported)
    $('name').textContent=file.name
    $('info').textContent=speech?'Speech shapes approximate mouth motion. '+(file.name==='Tiger'?'Mouth only.':'Blink and brow controls included.'):new Set(bindings.flatMap(b=>b[2])).size+' of 68 channels matched. '+(bindings.length?'':'Static preview only.')
    pose(weights)
    reset()
  }catch(err){if(id===selection)$('info').textContent='Import failed. '+err.message}
}
const manual={}, sliders=new Map()
const groups={
  Smile:'lip_corner_puller', Jaw:'jaw_drop', Blink:'eyes_closed', Brows:'inner_brow_raiser',
  Frown:'lip_corner_depressor', Pucker:'lip_pucker', Funnel:'lip_funneler',
  Squint:'lid_tightener', 'Wide eyes':'upper_lid_raiser', 'Puff cheeks':'cheek_puff',
  'Look left':'eyes_look_left','Look right':'eyes_look_right', Tongue:'tongue_out'
}
function addSlider(parent,title,keys){
  const label=document.createElement('label')
  label.textContent=title
  const slider=document.createElement('input')
  slider.type='range'
  label.append(slider)
  parent.append(label)
  sliders.set(slider,keys)
  slider.oninput=()=>{
    for(const k of keys)manual[k]=slider.value/100
    $('state').textContent='Preview'
    pose({...manual})
  }
}
for(const [title,prefix] of Object.entries(groups)){
  addSlider($('sliders'),title,names.filter(k=>k===prefix||k.startsWith(prefix+'_')))
}
const channels=document.createElement('details')
channels.innerHTML='<summary>All 68 channels</summary>'
$('sliders').append(channels)
for(const k of names)addSlider(channels,k.replaceAll('_',' '),[k])
$('neutral').onclick=()=>{
  for(const k of names)manual[k]=0
  $('state').textContent='Preview'
  pose({...manual})
}
manual.lip_corner_puller_l=manual.lip_corner_puller_r=.18
renderer.setAnimationLoop(render)
let latestFace, lastCropTime, clipURL, captured, fitWorker, detector,stream,session=0,lastTime=-1,gnm=false
const ctx=overlay.getContext('2d')
function stop(message='Frames stay on this device.'){
  session++
  fitWorker?.terminate()
  $('load').disabled=false
  closeLanes()
  stream?.getTracks().forEach(track=>track.stop())
  stream=null
  video.srcObject=null
  if(clipURL){
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(clipURL)
    clipURL=null
    video.loop=false
  }
  latestFace=null
  lastCropTime=-1
  lastTime=-1
  gnm=false
  ctx.clearRect(0,0,overlay.width,overlay.height)
  $('offline').hidden=false
  $('camera').textContent='Start camera'
  for(const key of ['spacing','lanes','overlap','loop','variant','gmrMode','steps','glrMode','engine'])$(key).disabled=false
  $('state').textContent='Preview'
  document.querySelectorAll('#sliders input, #neutral').forEach(s=>s.disabled=false)
  targetRotation.identity()
  filteredRotation.identity()
  previousCrop=null
  targetWeights={}
  fittedWeights=stableIdentity=null
  latestFast={}
  correction={}
  lastSeen=0
  pose({...manual})
  status(message)
}
let lanes=[], turn=0, dispatched=-Infinity, sequence=0, displayed=0, skipped=0
function closeLanes(){
  for(const lane of lanes){
    lane.port?.close()
    lane.worker.terminate()
  }
  lanes=[]
  dispatched=-Infinity
  turn=0
}
function schedule(){
  if(!latestFace||lastTime===lastCropTime||video.readyState<2||!lanes.length)return
  if(lanes.length>1 && performance.now()-dispatched<Number($('spacing').value))return
  for(let i=0;i<lanes.length;i++){
    const index=(turn+i)%lanes.length
    const lane=lanes[index]
    if(!lane.ready||lane.busy)continue
    turn=(index+1)%lanes.length
    dispatched=performance.now()
    lane.busy=true
    crop(latestFace,session,lane)
    return
  }
}
function fallback(message){
  closeLanes()
  fittedWeights=null
  gnm=false
  ctx.clearRect(0,0,overlay.width,overlay.height)
  status('Using MediaPipe. '+message)
}
function launch(engine){
  const count=engine==='gmr'?Number($('lanes').value):1
  for(let i=0;i<count;i++)openLane(engine)
}
function openLane(engine){
  const worker=new Worker('tracker.js')
  // Cap the three-lane stress test at three total frames to avoid queuing six GPU jobs.
  const lane={worker,ready:false,busy:false,holdUntilFit:engine==='gmr'&&Number($('lanes').value)===3}
  lanes.push(lane)
  function failLane(message){
    if(!lanes.includes(lane))return
    if(lanes.length===1)return fallback(message)
    lane.port?.close()
    worker.terminate()
    lanes=lanes.filter(other=>other!==lane)
    console.warn('Tracking lane stopped',message)
    status('Continuing with '+lanes.length+' lane(s). '+message)
  }
  worker.onerror=e=>failLane(e.message||'Worker unavailable.')
  worker.onmessage=({data})=>{
    if(!lanes.includes(lane))return
    if(data.error)return failLane(data.error)
    if(data.status)return status(data.status)
    if(data.ready){
      lane.ready=true
      status('Waiting for the first prediction…')
      return
    }
    if(data.accepted){
      lane.busy=false
      return
    }
    if(data.advance && lane.holdUntilFit)return
    if(data.advance||!data.pipelined||lane.holdUntilFit){
      lane.busy=false
      schedule()
    }
    if(data.advance)return
    if(data.stamp.seq<=displayed||data.stamp.epoch!==faceEpoch||performance.now()-lastSeen>250){
      skipped++
      return
    }
    displayed=data.stamp.seq
    pipelined=data.pipelined
    measure('Round trip',performance.now()-data.stamp.sentAt)
    countFrame(data.weights?'GNM':'GLR rate')
    landmarkBackend=data.glrBackend
    parallel=data.parallel
    for(const [key,value] of Object.entries(data.timings))measure(key,value)
    const {points,weights:values,box:[x,y,size]}=data
    if(values){
      captured=data.fit
      stableIdentity=stableIdentity?stableIdentity.map((x,i)=>T.MathUtils.lerp(x,captured.identity[i],.12)):captured.identity
      updateSculpt(data.stamp.sentAt)
      $('save').disabled=false
      gnm=true
      receiveFit(values,data.stamp.weights)
    }
    ctx.clearRect(0,0,overlay.width,overlay.height)
    ctx.fillStyle='#9affde'
    for(let i=0;i<points.length;i+=2)ctx.fillRect(x+points[i]*size/448,y+points[i+1]*size/448,3,3)
    const detail=captured?.rms?'WebGPU fit · '+captured.rms.map(x=>x.toFixed(1)).join(' → ')+' px':'Fit off · '+data.fitError
    status('GLR '+landmarkBackend+' · '+(gnm?'GMR Q4 '+data.backend+' · '+detail:'MediaPipe expressions'))
  }
  const overlap=engine==='gmr'&&$('overlap').value!=='inline'
  const channel=overlap?new MessageChannel():null
  if(channel){
    lane.port=channel.port1
    lane.port.onmessage=worker.onmessage
  }
  worker.postMessage({engine,overlap,prefetch:Number($('lanes').value)===1&&$('overlap').value==='prefetch',port:channel?.port2,mode:$('glrMode').value,
    variant:$('variant').value,native:$('gmrMode').value==='native',tiled:$('gmrMode').value!=='stock',steps:Number($('steps').value)},channel?[channel.port2]:[])
}
async function crop(face,id,lane){
  lastCropTime=lastTime
  const sentAt=performance.now()
  const stamp={seq:++sequence,sentAt,weights:latestFast,epoch:faceEpoch}
  const xs=face.map(p=>p.x*video.videoWidth),ys=face.map(p=>p.y*video.videoHeight)
  const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y
  const raw=[x+w/2,y+h/2,Math.max(w,h)*1.4]
  previousCrop=raw.map((v,i)=>{
    if(!previousCrop)return v
    const delta=v-previousCrop[i]
    return v-delta*smoothAmount()*.8*Math.exp(-Math.abs(delta)*25/raw[2])
  })
  const [cx,cy,span]=previousCrop,size=Math.ceil(span)
  const box=[Math.round(cx-size/2),Math.round(cy-size/2),size]
  try{
    const frame=await createImageBitmap(video,...box,size)
    if(id!==session||!lanes.includes(lane))return frame.close()
    measure('Crop',performance.now()-sentAt)
    stamp.created=performance.timeOrigin+performance.now()
    lane.worker.postMessage({frame,box,stamp},[frame])
  }catch(e){if(id===session)fallback(e.message)}
}
function tick(id){
  if(id!==session)return
  try{
    if(video.readyState>=2 && video.currentTime!==lastTime){
      lastTime=video.currentTime
      countFrame('Camera')
      const tracking=performance.now()
      const result=detector.detectForVideo(video,performance.now())
      measure('MediaPipe',performance.now()-tracking)
      const face=result.faceLandmarks[0]
      latestFace=face
      $('state').textContent=face?'TRACKING':'LOOK AT CAMERA'
      if(face){
        lastSeen=performance.now()
        const scores=Object.fromEntries(result.faceBlendshapes[0].categories.map(c=>[c.categoryName,c.score]))
        latestFast=Object.fromEntries(names.map(k=>[k,scores[aliases[k]]||0]))
        followMotion()
        const matrix=new T.Matrix4().fromArray(result.facialTransformationMatrixes[0].data)
        const rot=new T.Euler().setFromRotationMatrix(matrix)
        targetRotation.setFromEuler(rot.set(rot.x,-rot.y,-rot.z))
        schedule()
      }else if(performance.now()-lastSeen>250){
        ctx.clearRect(0,0,overlay.width,overlay.height)
        faceEpoch++
        fittedWeights=stableIdentity=null
        correction={}
        previousCrop=null
        targetRotation.identity()
        drive({})
      }
    }
    requestAnimationFrame(()=>tick(id))
  }catch(e){stop(e.message)}
}
async function start(file){
  clearStats()
  const id=++session
  fitWorker?.terminate()
  captured=null
  faceEpoch++
  $('save').disabled=true
  $('load').disabled=true
  $('camera').textContent='Stop camera'
  for(const key of ['spacing','lanes','overlap','loop','variant','gmrMode','steps','glrMode','engine'])$(key).disabled=true
  document.querySelectorAll('#sliders input, #neutral').forEach(s=>s.disabled=true)
  status(file?'Opening local video…':'Requesting camera access…')
  try{
    if(file){
      stream=new MediaStream()
      video.loop=true
      clipURL=URL.createObjectURL(file)
      video.src=clipURL
      $('camera').textContent='Stop video'
    }else{
      if(!navigator.mediaDevices)throw Error('Use HTTPS or localhost for webcam access.')
      const source=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:640},audio:false})
      if(id!==session)return source.getTracks().forEach(t=>t.stop())
      stream=source
      video.srcObject=source
    }
    await video.play()
    if(id!==session)return
    $('offline').hidden=true
    overlay.width=video.videoWidth
    overlay.height=video.videoHeight
    status('Loading face tracker…')
    if(!detector){
      const url='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304'
      const {FilesetResolver,FaceLandmarker}=await import(url+'/vision_bundle.mjs')
      const model=await FaceLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(url+'/wasm'),{
        baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'},
        runningMode:'VIDEO',outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true
      })
      if(id!==session)return model.close()
      detector=model
    }
    status('MediaPipe · Frames stay on this device.')
    if($('engine').value!=='fast')launch($('engine').value)
    tick(id)
  }catch(e){if(id===session)stop(e.message)}
}
$('loop').onclick=()=>$('clip').click()
$('clip').onchange=e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(file&&!$('engine').disabled)start(file)
}
$('camera').onclick=()=>$('engine').disabled?stop():start()
$('camera').disabled=false
window.addEventListener('pagehide',()=>stop())
stop()
picker.onchange()

$('save').onclick=()=>{
  if(!captured)return
  const data=Object.fromEntries(Object.entries(captured).map(([key,array])=>[key,Array.from(array)]))
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
  link.download='gnm-'+Date.now()+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
$('load').onclick=()=>$('fit').click()
$('fit').onchange=async event=>{
  const file=event.target.files[0]
  event.target.value=''
  if(!file || stream)return
  const id=++session
  $('load').disabled=true
  function finish(message){
    if(session!==id)return
    fitWorker?.terminate()
    $('load').disabled=false
    status(message)
  }
  try{
    if(file.size>1000000)throw Error('Choose a single GNM frame JSON file.')
    const {expression,rms}=JSON.parse(await file.text())
    if(session!==id)return
    if(!Array.isArray(expression)||expression.length!==383||!expression.every(Number.isFinite)){
      throw Error('Expected 383 GNM expression coefficients.')
    }
    fitWorker=new Worker('tracker.js')
    fitWorker.onerror=e=>finish(e.message||'Could not load mapper.')
    fitWorker.onmessage=({data})=>{
      if(session!==id)return
      if(data.status)return status(data.status)
      if(data.error)return finish(data.error)
      pose(Object.fromEntries(names.map((k,i)=>[k,Math.min(1,Math.max(0,data.weights[i]))])))
      Object.assign(manual,weights)
      $('state').textContent='FRAME PREVIEW'
      finish(Array.isArray(rms)&&rms.length===2&&rms.every(Number.isFinite)
        ? 'JAX fit · '+rms.map(v=>v.toFixed(2)).join(' → ')+' px weighted error'
        : 'Loaded GNM expression.')
    }
    fitWorker.postMessage({engine:'fit',expression:new Float32Array(expression)})
  }catch(e){finish(e.message)}
}
