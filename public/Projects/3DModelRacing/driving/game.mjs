import {startRenderer} from './renderer.mjs';
import {carMesh,parseModel,orient} from './models.mjs';
import {newRun,simulate,curve,SIZE,TAU,clamp,cell} from './world.mjs';
import {AudioSynth} from '../three.js/js/audio.js';
import {PerformanceGovernor,detectHardwareProfile} from '../shared/grass/perf_governor.js';

const $=id=>document.getElementById(id);
const canvas=$('view'),map=$('map').getContext('2d'),audio=new AudioSynth();
const profile=detectHardwareProfile();
const governor=new PerformanceGovernor({hardwareProfile:profile});
const settings={garage:true,clock:0,rain:0,level:2,orbit:0,zoom:8,pattern:0,color:[1,.1,.015],theme:0};
const modes={drive:'Endless Drive',rogue:'Roguelite Run'};
const themes=['Meadow','Neon','Toon','Savanna','Frost'];
const input={left:false,right:false,forward:false,reverse:false,boost:false,drift:false};
let run=newRun('drive'),renderer,screen='boot',mode='drive',lost=false,frames=0;
let last=0,acc=0,elapsed=0,stats,original=carMesh(),rot=[0,0,0],drag=null,dirty=false;
function clearKeys(){for(const key in input)input[key]=false;document.querySelectorAll('.held').forEach(el=>el.classList.remove('held'))}
function show(name){
    clearKeys();
    screen=name;document.body.dataset.screen=name;
    for(const id of ['boot','menu','garage','paused','upgrade'])$(id).hidden=id!==name;
    $('guide').hidden=name!=='garage';$('hud').hidden=name!=='drive';
    settings.garage=name==='garage'||name==='menu';
    settings.orbit=name==='menu'?-.82:0;
    if(name!=='drive')audio.silence();
    if(name==='garage'||name==='menu'){
        run=newRun(mode,38127);
        settings.clock=0;
    }
    last=0;acc=0;
}
function setModel(){
    stats=orient(original,...rot);
    renderer.mesh('player',stats.mesh);
    $('stats').textContent=[stats.l,stats.w,stats.h].map(n=>n.toFixed(2)).join(' × ')+' m · Mass '+stats.mass.toFixed(1)
        +' | '+Math.round(stats.top*3.6)+' km/h · '+stats.accel.toFixed(1)+' m/s²';
}
function choose(next){
    mode=next;$('mode').textContent=modes[mode];show('garage');
}
function launch(){
    audio.ensureContext();
    run=newRun(mode);
    settings.clock=0;
    $('progress').hidden=mode!=='rogue';
    governor.reset();show('drive');
}
function pause(){
    if(screen==='paused'&&!run.finished){show('drive');return}
    if(screen!=='drive')return;
    $('result').textContent=run.finished?'STAR ASCENSION':'PIT STOP';
    $('resume').hidden=$('recover').hidden=!!run.finished;
    $('report').textContent=$('rank').textContent+' · Level '+run.level+' · '+modes[mode];
    $('summary').textContent=(run.distance/1000).toFixed(2)+' km · '+Math.floor(run.time)+' s';
    show('paused');
}
function recover(){
    const {world,p}=run;
    p.x=cell(p.x)*SIZE;p.z=cell(p.z)*SIZE;
    world.update(p.x,p.z);
    Object.assign(p,{speed:0,slip:0,vy:0,air:false,loop:null,pitch:0,roll:0,yaw:0,y:world.height(p.x,p.z)+.18});
    run.ascend=0;show('drive');
}
$('endless').onclick=()=>choose('drive');
$('rogue').onclick=()=>choose('rogue');
$('back').onclick=$('quit').onclick=()=>show('menu');
$('mode').onclick=()=>{mode=mode==='drive'?'rogue':'drive';$('mode').textContent=modes[mode]};
$('start').onclick=$('retry').onclick=launch;
$('pause').onclick=$('resume').onclick=pause;
$('recover').onclick=recover;
$('return').onclick=()=>choose(mode);
$('audio').onclick=()=>{
    audio.silence();audio.muted=!audio.muted;
    $('audio').textContent=audio.muted?'Sound off':'Sound on';
};
$('theme').onclick=()=>{settings.theme=(settings.theme+1)%themes.length;$('theme').textContent=themes[settings.theme]};
$('quality').onclick=()=>{governor.cycleMode();$('quality').textContent=governor.mode};
$('quality').textContent=governor.mode;
$('color').oninput=()=>{settings.color=$('color').value.slice(1).match(/../g).map(v=>(parseInt(v,16)/255)**2)};
$('pattern').onchange=()=>{settings.pattern=$('pattern').selectedIndex};
$('stock').onclick=()=>{original=carMesh();$('filename').textContent='Stock racer';$('reset').click()};
$('reset').onclick=()=>{rot=[0,0,0];setModel()};
['yaw','pitch','roll'].forEach((key,i)=>$(key).onclick=()=>{rot[i]+=Math.PI/2;setModel()});
$('model').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    e.target.value='';
    try{
        if(file.size>32000000)throw Error('Choose a file under 32 MB');
        const src=parseModel(await file.arrayBuffer(),file.name);
        orient(src,0,0,0);
        original=src;$('reset').click();$('filename').textContent=file.name;
    }catch(err){$('filename').textContent='Import failed · '+err.message}
};
canvas.onpointerdown=e=>{
    if(screen!=='garage'&&screen!=='drive')return;
    canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];
};
canvas.onpointermove=e=>{
    if(!drag)return;
    const x=e.clientX-drag[0],y=e.clientY-drag[1];drag=[e.clientX,e.clientY];
    if(screen==='garage'){
        if(e.shiftKey)rot[2]-=x*.01;
        else{rot[0]+=x*.01;rot[1]-=y*.01}
        dirty=true;
    }else if(screen==='drive')settings.orbit+=x*.01;
};
canvas.onlostpointercapture=()=>{drag=null;settings.orbit=0};
canvas.onwheel=e=>{if(screen==='drive')settings.zoom=clamp(settings.zoom+e.deltaY*.01,4,16)};
for(const el of document.querySelectorAll('[data-key]')){
    el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);input[el.dataset.key]=true;el.classList.add('held')};
    el.onlostpointercapture=()=>{input[el.dataset.key]=false;el.classList.remove('held')};
}
for(const el of document.querySelectorAll('[data-up]'))el.onclick=()=>{
    if(screen!=='upgrade')return;
    run.upgrades[Number(el.dataset.up)]++;run.level++;run.xp-=run.goal;
    run.goal+=145;run.pending=false;show('drive');
};
const keys={KeyW:'forward',ArrowUp:'forward',KeyS:'reverse',ArrowDown:'reverse',
    KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',ShiftLeft:'boost',ShiftRight:'boost',Space:'drift'};
window.onkeydown=e=>{
    if(e.code==='Escape'&&!e.repeat)pause();
    if(screen!=='drive')return;
    if(keys[e.code]){e.preventDefault();input[keys[e.code]]=true}
    if(!e.repeat){
        if(e.code==='KeyR')recover();
        if(e.code==='KeyV')$('theme').click();
        if(e.code==='KeyQ')$('quality').click();
    }
};
window.onkeyup=e=>{if(keys[e.code])input[keys[e.code]]=false};
window.onblur=clearKeys;
document.onvisibilitychange=()=>{last=0;clearKeys();if(document.hidden&&screen==='drive')pause()};
function radar(){
    const {world,p,traffic}=run;
    map.clearRect(0,0,224,224);
    map.save();map.translate(112,112);map.beginPath();map.arc(0,0,110,0,TAU);map.clip();
    map.fillStyle='#203b36';map.fillRect(-112,-112,224,224);
    map.rotate(-p.yaw);map.scale(.84,-.84);
    map.strokeStyle='#8bafb0';map.lineWidth=8;map.beginPath();
    for(const tile of world.ordered){
        const x=tile.i*SIZE-p.x,z=tile.j*SIZE-p.z;
        if(Math.abs(x)>200||Math.abs(z)>200)continue;
        for(let i=-64;i<=64;i+=4)map[i===-64?'moveTo':'lineTo'](x+curve(i,tile.a),z+i);
        for(let i=-64;i<=64;i+=4)map[i===-64?'moveTo':'lineTo'](x+i,z+curve(i,tile.b));
        if(tile.stunt===3||tile.stunt===2){
            map.fillStyle=tile.stunt===3?'#ffcc40':'#47d7ff';
            map.fillRect(x-5,z+25,10,10);
        }
    }
    map.stroke();map.fillStyle='#ff8e66';
    for(const car of traffic)map.fillRect(car.x-p.x-3,car.z-p.z-3,6,6);
    map.restore();map.fillStyle='#d8ff53';map.beginPath();map.moveTo(112,97);
    map.lineTo(122,124);map.lineTo(112,119);map.lineTo(102,124);map.fill();
}
function hud(dt){
    const p=run.p;
    $('speed').textContent=Math.round(Math.abs(p.speed)*3.6);
    $('boost').value=p.boost;
    $('distance').textContent=(run.distance/1000).toFixed(2)+' KM';
    const ahead=run.traffic.filter(car=>(car.x-p.x)*Math.sin(p.yaw)+(car.z-p.z)*Math.cos(p.yaw)>3).length;
    $('rank').textContent='Position '+(ahead+1)+' / '+(run.traffic.length+1);
    const gate=run.world.tile(p.x,p.z)?.stunt===3;
    $('state').textContent=run.ascend?'ASCENDING':gate?'BOOST AT ★':p.loop?'LOOP':p.air?'AIR':p.boosting?'NITRO':p.drift?'DRIFT':p.speed<0?'REVERSE':'CRUISE';
    $('level').textContent='LV '+run.level+' · '+Math.floor(run.xp)+' XP';
    $('xp').value=run.xp/run.goal;
    frames++;elapsed+=dt;
    if(elapsed>.5){
        $('perf').textContent=Math.round(frames/elapsed)+' FPS · '+(settings.level+1)+'/6';
        frames=0;elapsed=0;
    }
    if(frames%4===0)radar();
}
function frame(now){
    if(lost)return;
    const raw=last?(now-last)/1000:0;
    last=now;
    const dt=Math.min(raw,.1);
    if(screen==='drive'||settings.garage){
        governor.update(raw);
        settings.level=clamp(Math.floor(governor.densityScale*6),0,5);
        if(dirty){setModel();dirty=false}
        if(screen==='drive'){
            acc+=dt;
            while(acc>=1/120&&!run.pending){
                simulate(run,input,stats,1/120);
                acc-=1/120;
            }
            const p=run.p;
            settings.clock=run.time;
            settings.rain=clamp((Math.sin(run.time*.114-1.9)-.52)*3,0,1);
            audio.update(Math.abs(p.speed),stats.top,+input.forward,p.boosting,p.drift);
            audio.updateWeather(settings.rain,1);
            hud(dt);
            if(run.finished){pause();audio.playChime()}
            else if(run.pending){show('upgrade');audio.playChime()}
        }else{
            settings.rain=0;
            if(screen==='menu')settings.orbit=-.9+Math.sin(now*.00031)*.38;
        }
        settings.menu=screen==='menu';
        renderer.render(run,settings);
    }
    requestAnimationFrame(frame);
}
function fallback(error){
    console.warn('WebGPU startup failed',error);
    location.replace('../three.js/index.html');
}
try{
    renderer=await startRenderer(canvas,message=>{
        lost=true;show('boot');$('loading').textContent='Graphics connection lost. Reload to retry.';
        console.warn(message);
    });
    setModel();show('menu');requestAnimationFrame(frame);
}catch(error){fallback(error)}

