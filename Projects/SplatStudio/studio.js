const $=selector=>document.querySelector(selector);
let canvas=$('canvas');
const dialog=$('dialog'), still=$('#still');
const presets=[
  ['The studio',[.025,.045,.035,-6,-9,1],'Keyboards, patch cables and mixing desk in the studio'],
  ['Synths & keys',[0,0,0,4,4,1.165],'Synthesizers and patch cables below a keyboard'],
  ['Mixing desk',[.075,0,0,0,-4,1.34],'Studio desk between two wooden speakers']
];
// Each independently registered capture has its own camera coordinates.
const files=['room.bin','synth.bin','desk.bin'];
const limits=[
  [[-.16,.26],[-.065,.085],[-22,9],[-23,4],1],
  [[-.07,.07],[-.06,.04],[-6,14],[-13,19],1.1],
  [[0,.18],[-.08,.03],[-9,14],[-14,7],1.15]
];
const scenes=new Map();
const buttons=[...document.querySelectorAll('nav button')];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const keys=new Set(), touches=new Map();
let selected=0, current=presets[0][1].slice(), target=current.slice(), draw, pending=false, last=0;
function fallback(error){
  console.warn(error);
  draw=null;
  canvas.hidden=true;
  still.hidden=false;
  $('#controls').hidden=true;
  $('output').textContent=location.protocol==='file:'?'Open via localhost for 3D':error.message||String(error);
}
function wake(){
  if(draw&&!pending){pending=true;requestAnimationFrame(frame);}
}
async function choose(i){
  const reset=i===selected && draw;
  selected=i;
  const [name,pose,description]=presets[i];
  target=pose.slice();
  still.src='view'+i+'.webp';
  still.alt=description;
  $('h1').textContent=name;
  $('#number').textContent='0'+(i+1);
  buttons.forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
  if(reset){wake();return;}
  draw=null;
  keys.clear();
  touches.clear();
  canvas.hidden=true;
  still.hidden=false;
  $('#controls').hidden=true;
  $('output').textContent='Loading 3D…';
  if(!scenes.has(i))scenes.set(i,createRenderer(canvas,files[i]));
  const task=scenes.get(i);
  try{
    const render=await task;
    if(selected!==i||task!==scenes.get(i))return;
    draw=render;
    current=pose.slice();
    wake();
  }catch(error){
    if(task!==scenes.get(i))return;
    scenes.delete(i);
    if(selected===i)fallback(error);
  }
}
buttons.forEach((button,i)=>button.onclick=()=>choose(i));
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
function frame(now){
  pending=false;
  if(!draw)return;
  const dt=Math.min(.05,(now-last)/1000);
  last=now;
  const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b));
  target[0]+=axis('d','a')*.25*dt;
  target[2]+=axis('s','w')*.4*dt;
  target[3]+=axis('arrowright','arrowleft')*35*dt;
  target[4]+=axis('arrowup','arrowdown')*35*dt;
  const bounds=limits[selected];
  target[0]=clamp(target[0],...bounds[0]);
  target[2]=clamp(target[2],...bounds[1]);
  target[3]=clamp(target[3],...bounds[2]);
  target[4]=clamp(target[4],...bounds[3]);
  let moving=false;
  const blend=reduced.matches?1:1-Math.exp(-12*dt);
  current=current.map((v,i)=>{
    const delta=target[i]-v;
    if(Math.abs(delta)<.0005||blend===1)return target[i];
    moving=true;
    return v+delta*blend;
  });
  try{draw(current);}catch(error){if(gpuReady)recoverGPU(error);else fallback(error);return;}
  canvas.hidden=false;
  still.hidden=true;
  $('#controls').hidden=false;
  $('output').textContent=matchMedia('(pointer: coarse)').matches?'Drag to look · Pinch to zoom':'Drag to look · Scroll to zoom';
  if(moving||keys.size)wake();
}
function zoom(factor){
  target[5]=clamp(target[5]*factor,limits[selected][4],2.6);
  wake();
}
$('#plus').onclick=()=>zoom(1.2);
$('#minus').onclick=()=>zoom(1/1.2);
$('#reset').onclick=()=>choose(selected);
function bindCanvas(){
canvas.onwebglcontextlost=()=>fallback('WebGL context lost');
canvas.onwheel=e=>{
  e.preventDefault();
  zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-120,120)*.0018));
};
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId);
  touches.set(e.pointerId,e);
};
const distance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
canvas.onpointermove=e=>{
  const prev=touches.get(e.pointerId);
  if(!prev)return;
  touches.set(e.pointerId,e);
  if(touches.size===2){
    const other=[...touches.values()].find(p=>p.pointerId!==e.pointerId);
    zoom(distance(e,other)/Math.max(1,distance(prev,other)));
  }else if(touches.size===1){
    const rate=60/Math.min(innerHeight,innerWidth)/target[5];
    target[3]-=(e.clientX-prev.clientX)*rate;
    target[4]+=(e.clientY-prev.clientY)*rate;
    wake();
  }
};
canvas.onlostpointercapture=e=>touches.delete(e.pointerId);
}
window.onkeydown=e=>{
  if(!draw||dialog.open||e.ctrlKey||e.metaKey||e.altKey)return;
  const key=e.key.toLowerCase();
  if(['w','a','s','d','arrowleft','arrowright','arrowup','arrowdown'].includes(key)){
    e.preventDefault();keys.add(key);wake();
  }else if(key==='r')choose(selected);
  else if(key==='+'||key==='=')zoom(1.15);
  else if(key==='-')zoom(1/1.15);
};
window.onkeyup=e=>keys.delete(e.key.toLowerCase());
window.onblur=()=>{keys.clear();touches.clear();};
window.onresize=wake;
function showInfo(about){
  keys.clear();
  $('#story').hidden=!about;
  $('#guide').hidden=about;
  dialog.showModal();
}
$('#about').onclick=()=>showInfo(true);
$('#help').onclick=()=>showInfo(false);
bindCanvas();
choose(0);
