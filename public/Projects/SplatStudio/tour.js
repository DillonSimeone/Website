import * as T from 'three';
import {build} from './model.js';
import {performanceRig} from './live.js';
const $=s=>document.querySelector(s),canvas=$('canvas'),dialog=$('dialog'),status=$('output');
const sound=$('#sound'),react=$('#react');
const scene=new T.Scene(),rig=new T.Group(),camera=new T.PerspectiveCamera(65,1,.025,30);
scene.add(rig);rig.add(camera);
const model=build(true);scene.add(model);
const eye=new T.Vector3();
for(const bank of model.cableBanks){
 bank.bounds=new T.Box3().setFromObject(bank.mesh);
 bank.far.computeBoundingBox();
}
let renderer,perform,profile,lastDraw=0;
try{
 renderer=new T.WebGLRenderer({canvas,antialias:true});
}catch(e){
 status.textContent='WebGL 2 unavailable · Open the GLB in a 3D viewer';
}
scene.background=new T.Color(0x252229);
scene.add(new T.HemisphereLight(0xfff7ed,0xd1a68c,.64));
const sun=new T.DirectionalLight(0xffefd6,1.14);
sun.target.position.set(0,0,1.45);scene.add(sun.target);
sun.position.set(1.64,5.32,-3.03);sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.002;sun.shadow.bias=-.00015;
Object.assign(sun.shadow.camera,{left:-4.5,right:4.5,top:6.6,bottom:-4.5,near:.05,far:14});
sun.shadow.camera.updateProjectionMatrix();scene.add(sun);
const fill=new T.DirectionalLight(0xc8e5ff,.48);fill.position.set(-.6,1,-2.5);scene.add(fill);
for(const [x,y,z,color,power,range] of [
 [2,1.62,4.27,0xffad64,2.4,3.3],[0,3.69,4.41,0xbadfff,4,5.4],
 [0,1.96,-2.61,0xffeed6,3,4],[-1.52,2.62,-.34,0xffdeb4,1.4,3],
 [2.2,.51,-2.24,0xff621f,1.35,1.6]
]){
 const light=new T.PointLight(color,power,range,1.65);
 light.position.set(x,y,z);scene.add(light);
}
// One static radiance probe for diffuse bounce and rough specular reflections.
function captureRoom(){
 const target=new T.WebGLCubeRenderTarget(128,{type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType});
 const probe=new T.CubeCamera(.08,12,target);
 probe.position.set(.14,1.56,.12);
 probe.update(renderer,scene);
 const filter=new T.PMREMGenerator(renderer);
 scene.environment=filter.fromCubemap(target.texture).texture;
 scene.environmentIntensity=.74;
 filter.dispose();target.dispose();
}
const views=[
 ['The studio',.8,1.65,2.94,-.42,1.08,-.86,64],
 ['Synths & keys',-.98,1.59,-.59,-2,1.34,-.64,82],
 ['Mixing desk',0,1.54,-.47,0,1.23,-2.3,65]
];
const nav=[...document.querySelectorAll('nav button')],held=new Set(),pointers=new Map();
let current=0,dirty=true,previous=0;
function select(i){
 if(renderer?.xr.isPresenting)return;
 current=i;const [name,x,y,z,a,b,c,f]=views[i];
 rig.position.set(x,0,z);camera.position.set(0,y,0);camera.rotation.order='YXZ';camera.lookAt(a,b,c);
 camera.fov=f;camera.updateProjectionMatrix();
 $('h1').textContent=name;$('#number').textContent=String(i+1).padStart(2,'0');
 nav.forEach((el,j)=>el.setAttribute('aria-pressed',i===j));
 $('#still').src='model'+i+'.webp';dirty=true;
}
nav.forEach((el,i)=>el.onclick=()=>select(i));
function turn(x,y){
 camera.rotation.y+=x;camera.rotation.x=T.MathUtils.clamp(camera.rotation.x+y,-1.51,1.51);dirty=true;
}
function zoom(k){camera.fov=T.MathUtils.clamp(camera.fov*k,25,92);camera.updateProjectionMatrix();dirty=true}
$('#minus').onclick=()=>zoom(1.14);$('#plus').onclick=()=>zoom(.87);$('#reset').onclick=()=>select(current);
canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(Math.sign(e.deltaY)*.09))};
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e)};
canvas.onlostpointercapture=e=>pointers.delete(e.pointerId);
canvas.onpointermove=e=>{
 const last=pointers.get(e.pointerId);if(!last)return;
 pointers.set(e.pointerId,e);
 if(pointers.size===2){
   const p=[...pointers.values()].find(t=>t!==e);
   const dist=v=>Math.hypot(v.clientX-p.clientX,v.clientY-p.clientY);
   zoom(Math.max(1,dist(last))/Math.max(1,dist(e)));
 }else{
   const r=camera.fov*Math.PI/180/innerHeight;turn((e.clientX-last.clientX)*r,(e.clientY-last.clientY)*r);
 }
};
window.onkeydown=e=>{
 if(dialog.open||$('#media').open||e.target.tagName==='SELECT'||e.altKey||e.ctrlKey||e.metaKey)return;
 const k=e.key.toLowerCase();
 if(k==='r')select(current);
 else if(k==='+'||k==='=')zoom(.87);
 else if(k==='-')zoom(1.14);
 else if(/^(w|a|s|d|q|e|arrowup|arrowdown|arrowleft|arrowright)$/.test(k)){e.preventDefault();held.add(k)}
};
window.onkeyup=e=>held.delete(e.key.toLowerCase());window.onblur=()=>held.clear();
function info(about){held.clear();$('#story').hidden=!about;$('#guide').hidden=about;dialog.showModal()}
$('#about').onclick=()=>info(true);$('#help').onclick=()=>info(false);
async function exportStudio(){
 const {GLTFExporter}=await import('./package/examples/jsm/exporters/GLTFExporter.js');
 return new GLTFExporter().parseAsync(build(),{binary:true});
}
$('#export').onclick=async e=>{
 const btn=e.currentTarget;btn.disabled=true;
 try{
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([await exportStudio()],{type:'model/gltf-binary'}));
   a.download='UMD-Studio.glb';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }catch(error){btn.textContent='Export failed · Retry';console.error(error)}
 finally{btn.disabled=false}
};
function resize(){
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.setSize(innerWidth,innerHeight,false);
 camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();dirty=true;
}
function animate(now){
 const dt=Math.min(.05,(now-previous)/1000);previous=now;
 const vr=renderer.xr.isPresenting;
 if(!vr&&held.size){
   const axis=(a,b)=>Number(held.has(a))-Number(held.has(b));
   turn(axis('arrowleft','arrowright')*dt,axis('arrowup','arrowdown')*dt);
   const v=new T.Vector3(axis('d','a'),0,axis('s','w')).normalize().applyAxisAngle(new T.Vector3(0,1,0),camera.rotation.y);
   rig.position.addScaledVector(v,dt*1.15).clamp(new T.Vector3(-1.52,0,-1.55),new T.Vector3(2.12,.15,4.58));
   camera.position.y=T.MathUtils.clamp(camera.position.y+axis('e','q')*dt,.46,2.5);
 }
 // Keep the power-saving cadence only for quiet, stationary desktop views.
 const draw=vr||dirty||sound.ariaPressed==='true'||react.value==='mic'||now-lastDraw>=32;
 profile?.tick(now,draw);
 if(draw){
   const start=profile&&performance.now();
   perform(Math.min(.08,(now-lastDraw)/1000),vr,profile,held.size>0);lastDraw=now;
   // Use one detail level for both eyes. Hysteresis prevents rapid changes
   // while the listener is standing near the threshold.
   eye.setFromMatrixPosition((vr?renderer.xr.getCamera():camera).matrixWorld);
   for(const {mesh,bounds,near,far} of model.cableBanks){
     const threshold=(mesh.geometry===near?1.85:1.6)*65/(vr?65:camera.fov);
     mesh.geometry=bounds.distanceToPoint(eye)>threshold?far:near;
   }
   profile?.mark('updates',start);
   profile?.begin();
   const submit=profile&&performance.now();
   renderer.render(scene,camera);dirty=false;
   profile?.mark('submit',submit);
   profile?.end();
 }
}
if(renderer){
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
 try{captureRoom()}catch(error){console.warn("Using direct studio lights",error)}
 renderer.xr.enabled=true;
 canvas.hidden=false;$('#still').hidden=true;$('#controls').hidden=false;
 perform=performanceRig(model,scene,camera,canvas,renderer);
 if(new URLSearchParams(location.search).get('dev')==='1'){
   const {profiler}=await import('./profile.js');
   profile=profiler(renderer,()=>({xr:renderer.xr.isPresenting,xrHz:renderer.xr.getSession()?.frameRate??null,
     reducedBanks:model.cableBanks.filter(b=>b.mesh.geometry===b.far).length,
     rig:rig.position.toArray().map(x=>+x.toFixed(3)),sound:$('#sound').ariaPressed,
     react:$('#react').value,door:$('#door').ariaPressed,curtains:$('#curtains').ariaPressed}));
 }
 status.textContent='Click the curtains or door';
 select(0);resize();window.onresize=resize;renderer.setAnimationLoop(animate);
 const vr=$('#vr');
 if(await navigator.xr?.isSessionSupported('immersive-vr').catch(()=>false)){
   vr.hidden=false;
   vr.onclick=async()=>{
     try{
       const session=await navigator.xr.requestSession('immersive-vr',{requiredFeatures:['local-floor']});
       rig.rotation.y=camera.rotation.y;rig.position.y=0;
       held.clear();camera.position.set(0,0,0);camera.rotation.set(0,0,0);
       session.addEventListener('end',()=>{rig.rotation.y=0;select(current);resize()});
       await renderer.xr.setSession(session);
     }catch(error){rig.rotation.y=0;select(current);status.textContent=error.message}
   };
 }
}
export {exportStudio};
