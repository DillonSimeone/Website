import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const $ = id=>document.getElementById(id)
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
oval(shell,0,0,0,1.16,1.04,.95)
oval(dark,0,-.04,.42,1.065,.83,.66)
oval(dark,0,1,0,.055,.29,.055)
oval(mint,0,1.32,0,.116,.116,.116,true)
oval(dark,0,-1,0,.43,.27,.43)
oval(shell,0,-1.28,0,.82,.21,.59)
const eyes=[], brows=[]
for(const side of [-1,1]){
  oval(dark,side*1.1,0,0,.21,.42,.36)
  oval(shell,side*1.21,0,0,.18,.34,.3)
  eyes.push(oval(mint,side*.4,.03,1.02,.09,.17,.05,true))
  brows.push(oval(mint,side*.4,.32,.986,.14,.025,.045,true))
  oval(0xff958f,side*.56,-.21,.96,.112,.041,.033,true)
}
const mouth=Array.from({length:33},()=>oval(mint,0,0,0,.026,.026,.026,true))
function animateMochi(w){
  const smile=((w.lip_corner_puller_l||0)+(w.lip_corner_puller_r||0))/2
  const jaw=w.jaw_drop||0
  for(const [i,s] of ['r','l'].entries()){
    eyes[i].scale.y=.018+.15*(1-(w['eyes_closed_'+s]||0))
    brows[i].position.y=.32+.12*(w['inner_brow_raiser_'+s]||0)
    brows[i].position.z=1.015-(brows[i].position.y-.3)*.45
  }
  mouth.forEach((dot,i)=>{
    const t=i*Math.PI/16, x=Math.cos(t)*(.14+.13*smile)
    const y=-.32+.105*smile*Math.cos(t)**2+jaw*.125*(Math.sin(t)-1)
    dot.position.set(x,y,.43+.66*Math.sqrt(1-(x/1.065)**2-( (y+.04)/.83 )**2))
  })
}
const names=(await (await fetch('gnm-expression-mapper-metadata.json')).json()).output_expression_names
const aliases={jaw_drop:'jawOpen',jaw_sideways_left:'jawLeft',jaw_sideways_right:'jawRight',jaw_thrust:'jawForward',tongue_out:'tongueOut',mouth_left:'mouthLeft',mouth_right:'mouthRight'}
for(const [s,side] of [['l','Left'],['r','Right']]){
  for(const [key,mp] of Object.entries({eyes_closed:'eyeBlink',lip_corner_puller:'mouthSmile',lip_corner_depressor:'mouthFrown',brow_lowerer:'browDown',outer_brow_raiser:'browOuterUp',upper_lid_raiser:'eyeWide',cheek_raiser:'cheekSquint',nose_wrinkler:'noseSneer',lid_tightener:'eyeSquint',dimpler:'mouthDimple',lip_stretcher:'mouthStretch'})) aliases[key+'_'+s]=mp+side
  aliases['inner_brow_raiser_'+s]='browInnerUp'
  aliases['cheek_puff_'+s]='cheekPuff'
  aliases['lip_pucker_'+s]='mouthPucker'
}
const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^xrfaceexpression2?/,'').replace(/fb$/,'')
const lookup=new Map()
for(const key of names){
  lookup.set(normalize(key),key)
  if(aliases[key]) lookup.set(normalize(aliases[key]),key)
}
let bindings=[], weights={}, imported
function pose(w){
  weights=w
  animateMochi(w)
  for(const [mesh,index,key] of bindings) mesh.morphTargetInfluences[index]=w[key]||0
}
function clearModel(){
  bindings=[]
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
$('default').onclick=()=>{
  clearModel()
  $('name').textContent='Mochi'
  $('info').textContent='Try a pose or import an OpenXR morph rig.'
  reset()
}
$('upload').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const file=e.target.files[0]
  if(!file)return
  e.target.value=''
  try{
    const manager=new T.LoadingManager()
    manager.setURLModifier(url=>{
      if(!/^(blob:|data:)/.test(url))throw Error('Use a self-contained GLB.')
      return url
    })
    const {scene:model}=await new GLTFLoader(manager).parseAsync(await file.arrayBuffer(),'')
    const box=new T.Box3().setFromObject(model)
    const size=Math.max(...box.getSize(new T.Vector3()).toArray())
    if(!(size>0))throw Error('No visible geometry.')
    clearModel()
    imported=new T.Group()
    imported.add(model)
    model.position.sub(box.getCenter(new T.Vector3()))
    imported.scale.setScalar(2.8/size)
    model.traverse(o=>{
      for(const [name,index] of Object.entries(o.morphTargetDictionary||{})){
        const key=lookup.get(normalize(name))
        if(key)bindings.push([o,index,key])
      }
    })
    mochi.visible=false
    rig.add(imported)
    $('name').textContent=file.name
    $('info').textContent=new Set(bindings.map(b=>b[2])).size+' of 68 channels matched. '+(bindings.length?'':'Static preview only.')
    pose(weights)
    reset()
  }catch(err){$('info').textContent='Import failed. '+err.message}
}
const manual={}
for(const [title,keys,value] of [['Smile',['lip_corner_puller_l','lip_corner_puller_r'],65],['Jaw',['jaw_drop'],0],['Blink',['eyes_closed_l','eyes_closed_r'],0],['Brows',['inner_brow_raiser_l','inner_brow_raiser_r'],0]]){
  const label=document.createElement('label')
  label.textContent=title
  const slider=document.createElement('input')
  slider.type='range'
  slider.value=value
  label.append(slider)
  $('sliders').append(label)
  slider.oninput=()=>{
    keys.forEach(k=>manual[k]=slider.value/100)
    pose({...manual})
  }
  slider.oninput()
}
renderer.setAnimationLoop(()=>renderer.render(scene,camera))
let captured, fitWorker, detector,worker,stream,session=0,busy=false,ready=false,lastTime=-1,gnm=false
const ctx=overlay.getContext('2d')
function stop(message='Frames stay on this device.'){
  session++
  fitWorker?.terminate()
  $('load').disabled=false
  worker?.terminate()
  worker=null
  stream?.getTracks().forEach(track=>track.stop())
  stream=null
  video.srcObject=null
  lastTime=-1
  ready=busy=gnm=false
  ctx.clearRect(0,0,overlay.width,overlay.height)
  $('offline').hidden=false
  $('camera').textContent='Start camera'
  $('engine').disabled=false
  $('state').textContent='Preview'
  document.querySelectorAll('#sliders input').forEach(s=>s.disabled=false)
  rig.rotation.set(0,0,0)
  pose({...manual})
  status(message)
}
function fallback(message){
  worker?.terminate()
  worker=null
  ready=gnm=false
  ctx.clearRect(0,0,overlay.width,overlay.height)
  status('Using MediaPipe. '+message)
}
function launch(engine){
  worker=new Worker('tracker.js')
  worker.onerror=e=>fallback(e.message||'Worker unavailable.')
  worker.onmessage=({data})=>{
    if(data.error)return fallback(data.error)
    if(data.status)return status(data.status)
    if(data.ready){
      ready=true
      status('Waiting for the first prediction…')
      return
    }
    busy=false
    const {points,weights:values,box:[x,y,size]}=data
    if(values){
      captured=data.fit
      $('save').disabled=false
      gnm=true
      pose(Object.fromEntries(names.map((k,i)=>[k,Math.min(1,Math.max(0,values[i]))])))
    }
    ctx.clearRect(0,0,overlay.width,overlay.height)
    ctx.fillStyle='#9affde'
    for(let i=0;i<points.length;i+=2)ctx.fillRect(x+points[i]*size/448,y+points[i+1]*size/448,3,3)
    status(gnm?'GNM Q4 · '+data.backend+' · 68 weights':'MediaPipe expressions · GLR landmarks')
  }
  worker.postMessage({engine})
}
async function crop(face,id){
  busy=true
  const xs=face.map(p=>p.x*video.videoWidth),ys=face.map(p=>p.y*video.videoHeight)
  const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y
  const size=Math.ceil(Math.max(w,h)*1.4)
  const box=[Math.round(x+(w-size)/2),Math.round(y+(h-size)/2),size]
  try{
    const frame=await createImageBitmap(video,...box,size)
    if(id!==session||!worker)return frame.close()
    worker.postMessage({frame,box},[frame])
  }catch(e){if(id===session)fallback(e.message)}
}
function tick(id){
  if(id!==session)return
  try{
    if(video.readyState>=2 && video.currentTime!==lastTime){
      lastTime=video.currentTime
      const result=detector.detectForVideo(video,performance.now())
      const face=result.faceLandmarks[0]
      $('state').textContent=face?'TRACKING':'LOOK AT CAMERA'
      if(face){
        if(!gnm){
          const scores=Object.fromEntries(result.faceBlendshapes[0].categories.map(c=>[c.categoryName,c.score]))
          pose(Object.fromEntries(names.map(k=>[k,scores[aliases[k]]||0])))
        }
        const matrix=new T.Matrix4().fromArray(result.facialTransformationMatrixes[0].data)
        const rot=new T.Euler().setFromRotationMatrix(matrix)
        rig.rotation.set(rot.x,-rot.y,-rot.z)
        if(ready&&!busy)crop(face,id)
      }else{
        ctx.clearRect(0,0,overlay.width,overlay.height)
        rig.rotation.set(0,0,0)
        pose({})
      }
    }
    requestAnimationFrame(()=>tick(id))
  }catch(e){stop(e.message)}
}
async function start(){
  const id=++session
  fitWorker?.terminate()
  captured=null
  $('save').disabled=true
  $('load').disabled=true
  $('camera').textContent='Stop camera'
  $('engine').disabled=true
  document.querySelectorAll('#sliders input').forEach(s=>s.disabled=true)
  status('Requesting camera access…')
  try{
    if(!navigator.mediaDevices)throw Error('Use HTTPS or localhost for webcam access.')
    const source=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:640},audio:false})
    if(id!==session)return source.getTracks().forEach(t=>t.stop())
    stream=source
    video.srcObject=source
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
$('camera').onclick=()=>$('engine').disabled?stop():start()
$('camera').disabled=false
window.addEventListener('pagehide',()=>stop())
stop()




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
      $('state').textContent='FRAME PREVIEW'
      finish(Array.isArray(rms)&&rms.length===2&&rms.every(Number.isFinite)
        ? 'JAX fit · '+rms.map(v=>v.toFixed(2)).join(' → ')+' px weighted error'
        : 'Loaded GNM expression.')
    }
    fitWorker.postMessage({engine:'fit',expression:new Float32Array(expression)})
  }catch(e){finish(e.message)}
}
