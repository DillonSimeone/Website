import * as T from 'three';
import {FlyControls} from 'three/addons/controls/FlyControls.js';
import {City} from './city.js';
import {uniforms} from './tower.js';
import {pipeline} from './render.js';
import {hud} from './hud.js';
import {directory} from './directory.mjs';
import {diagnostics} from './diagnostics.mjs';
import {interiors,roomCache,kind,portal} from './interiors.js';

import {load,sourcePicker} from './sources.mjs';

function start(data){
    const canvas=document.createElement('canvas');
    // The canvas receives only the final fullscreen composite.
    const context=canvas.getContext('webgl2',{antialias:false});
    if(!context||context.getParameter(context.MAX_VERTEX_ATTRIBS)<15)
        throw new Error('WebGL2 with 15 vertex attributes required. Try ?legacy=1.');
    const renderer=new T.WebGLRenderer({canvas,context});
    document.getElementById('canvas-container').append(canvas);
    const scene=new T.Scene(), camera=new T.PerspectiveCamera(60,1,.08,8000);
    const shared=uniforms(),city=new City(data,shared);
    renderer.setClearColor(0,0);
    scene.add(city.group);
    const size=city.extent.getSize(new T.Vector3());
    const params=new URLSearchParams(location.search);
    let scale=Math.min(1,Math.max(.6,Number(params.get('scale'))||1));
    let passes;
    function resize(){
        camera.aspect=innerWidth/innerHeight;
        camera.updateProjectionMatrix();
        renderer.setDrawingBufferSize(innerWidth,innerHeight,scale);
        canvas.style.width=innerWidth+'px';
        canvas.style.height=innerHeight+'px';
        passes?.resize();
    }
    resize();
    const distance=Math.max(75,Math.max(size.x,size.z)*.58,size.y*1.6);
    camera.position.set(distance*.31,distance*.68,distance*.85);
    camera.lookAt(0,size.y*.23,0);
    if(!params.has('view'))city.startView(camera);
    if(params.get('view')==='street'){
        const z=city.avenue;
        camera.position.set(0,2,z);
        camera.lookAt(300,3,z);
    }
    if(params.get('view')==='procession'){
        const path=data.procession.routes;
        camera.position.set(path[0]-6,1.65,path[2]-7);
        camera.lookAt(path[0],1.22,path[2]);
    }
    if(params.get('view')==='hub'){
        const focus=city.records.filter(r=>r.state&&r.limit>10).sort((a,b)=>b.width-a.width)[0];
        if(focus){
            camera.position.set(focus.x+78,143,focus.z+186);
            camera.lookAt(focus.x,18,focus.z);
        }
    }
    if(params.get('view')==='side'){
        const focus=city.records.find(r=>r.state&&r.form===1&&r.type===0&&r.height>11&&r.height<16);
        if(focus){
            const {x,z,yaw,width,height}=focus;
            const side=Math.cos(yaw),front=Math.sin(yaw);
            const dist=.41*width+6.4;
            camera.position.set(x+side*dist+1.1*front,4,z-front*dist+1.1*side);
            camera.lookAt(x+side*.41*width,height*.42,z-front*.41*width);
        }
    }
    if(params.get('view')==='facade'){
        const type={copper:0,gold:1,steel:2,glass:3}[params.get('material')]??2;
        const candidates=city.records.filter(r=>r.state&&r.type===type);
        const focus=candidates.find(r=>r.height>10&&r.height<16&&Math.cos(r.yaw)>0)
            ??candidates[0]??city.records.find(r=>r.state);
        if(focus){
            const {x,z,width,yaw}=focus;
            const s=Math.sin(yaw),c=Math.cos(yaw);
            const range=Math.min(.41*width+6.25,Math.hypot(focus.streetX-x,focus.streetZ-z));
            camera.position.set(x+s*range+2.1*c,1.95,z+c*range-2.1*s);
            camera.lookAt(x+s*.41*width,3.5,z+c*.41*width);
        }
    }
    const listeners=new AbortController(), {signal}=listeners;
    const on=(target,event,fn)=>target.addEventListener(event,fn,{signal});
    on(window,'resize',resize);
    const controls=new FlyControls(camera,canvas);
    controls.dragToLook=true;
    controls.movementSpeed=30;
    controls.rollSpeed=Math.PI/8;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    let travel=null;
    function zoom(r){
        if(!r?.state) return;
        navigation.leave();
        const pose=camera.clone();
        pose.position.set(r.streetX,2.2,r.streetZ);
        pose.lookAt(r.x,Math.min(5,r.height*.2),r.z);
        if(navigation.walk){
            pose.position.copy(portal(r,1.2));
            pose.lookAt(r.x,1.62,r.z);
        }
        travel={pose,from:camera.position.clone(),rotation:camera.quaternion.clone(),progress:0};
    }
    const navigation=interiors(city,camera,shared,roomCache(renderer,camera,shared),
        ()=>passes.releaseRoom(),id=>ui.select(id),()=>{travel=null;});
    const ui=hud(city,shared,zoom,navigation);
    on(window,'keydown',e=>{
        boost=e.shiftKey;
        if(e.repeat||e.altKey||e.ctrlKey||e.metaKey)return;
        if(e.key==='Enter')navigation.toggle();
        if(e.code==='KeyG')navigation.toggleWalk();
        if(e.code==='KeyB')document.getElementById('files').click();
        if(e.key==='Escape'){travel=null;navigation.cancel();ui.select(null);}
    });
    const caster=new T.Raycaster(new T.Vector3(),new T.Vector3(),camera.near,camera.far);
    let down,lastTap;
    on(canvas,'pointerdown',e=>{
        document.activeElement?.blur();
        canvas.setPointerCapture(e.pointerId);
        down=e;
        travel=null;
        navigation.cancel();
    });
    on(canvas,'pointercancel',()=>{down=null;});
    on(canvas,'pointerup',e=>{
        if(e.button!==0||down?.pointerId!==e.pointerId ||
            Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>7) return;
        caster.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},camera);
        if(navigation.room?.directory?.pick(caster)){lastTap=null;return;}
        const id=city.pick(caster);
        ui.select(id);
        if(id!==null && lastTap?.id===id && e.timeStamp-lastTap.time<400) zoom(city.records[id]);
        lastTap={id,time:e.timeStamp};
    });
    on(document.getElementById('hud'),'keydown',e=>{
        e.stopPropagation();
        if(e.key==='Escape'){ui.select(null);e.target.blur();}
    });
    let boost=false;
    on(window,'keyup',e=>{boost=e.shiftKey;});
    // FlyControls r187 exposes no public setter for the touch pad.
    function move(name,value){
        controls._moveState[name]=value;
        controls._updateMovementVector();
        controls._updateRotationVector();
    }
    for(const [key,name] of Object.entries({w:'forward',a:'left',s:'back',d:'right',q:'rollLeft',e:'rollRight',r:'up',f:'down'})){
        const button=document.getElementById('btn-'+key);
        on(button,'pointerdown',e=>{
            e.preventDefault();
            button.setPointerCapture(e.pointerId);
            move(name,1);
        });
        on(button,'lostpointercapture',()=>move(name,0));
    }
    on(window,'blur',()=>{
        for(const key in controls._moveState) move(key,0);
        controls._status=0;
        boost=false;
    });
    let shaderError;
    renderer.debug.onShaderError=(gl,program,vs,fs)=>{
        shaderError=new Error([gl.getProgramInfoLog(program),gl.getShaderInfoLog(vs),gl.getShaderInfoLog(fs)].join(' '));
    };
    passes=pipeline(renderer,scene,city,shared);
    passes.resize();
    const review=params.get('room')?.toLowerCase();
    let cycles=params.get('roomTest')==='100'?100:0;
    const samples=[];
    let entered=false;
    if(review||cycles){
        const focus=city.records.find(r=>r.state&&(!review||kind(data.files[r.id]).toLowerCase()===review));
        if(focus){
            ui.select(focus.id);
            camera.position.copy(portal(focus,1.2));
            camera.lookAt(focus.x,1.62,focus.z);
        }else cycles=0;
    }
    let lastTick;
    const direction=new T.Vector3();
    const dev=params.get('dev')==='1';
    const debug=dev&&context.getExtension('WEBGL_debug_renderer_info');
    const gpu=context.getParameter(debug?debug.UNMASKED_RENDERER_WEBGL:context.RENDERER);
    const sample=diagnostics(params,(frames,cost)=>{
        const {room}=navigation,{info}=renderer;
        const snapshot={
            utc:new Date().toISOString(),simulationSeconds:shared.uTime.value,
            timelineUTC:data.timeline.mode==='disabled'?null:new Date(city.time*1000).toISOString(),
            source:data.repo??data.source,position:camera.position.toArray(),
            forward:camera.getWorldDirection(direction).toArray(),mode:navigation.state(),
            room:room?data.files[room.record.id].path:null,folder:room?.directory?.folder,
            ...ui.snapshot(),moon:shared.uTwilight.value,wetness:shared.uWetness.value,
            three:T.REVISION,gpu,speed:controls.movementSpeed,viewport:[innerWidth,innerHeight],buffer:[canvas.width,canvas.height],scale,
            frames,cost,passes:passes.stats(),draws:info.render.calls,triangles:info.render.triangles,
            submitted:city.visible,active:city.total,towerDraws:city.draws,
            resources:{...info.memory,programs:info.programs.length}
        };
        console.log('[Universe] '+JSON.stringify(snapshot,(_,v)=>
            typeof v==='number'?Number(v.toFixed(4)):v,2));
    },delta=>{
        const next=Math.min(1,Math.max(.6,Math.round((scale+delta)*10)/10));
        if(next!==scale){scale=next;resize();}
    });
    let resumed=false;
    on(document,'visibilitychange',()=>{resumed=true;passes.stats();});
    const previous=new T.Vector3();
    let frame;
    function tick(){
        const now=performance.now(),seconds=(now-(lastTick??now))/1000,dt=Math.min(seconds,.08);
        lastTick=now;
        if(ui.update(dt,resumed||document.hidden?0:seconds)||controls._moveVector.lengthSq()||controls._rotationVector.lengthSq()){
            cycles=0;
            travel=null;
            navigation.cancel();
        }
        previous.copy(camera.position);
        if(cycles){
            if(navigation.room)entered=true;
            navigation.toggle();
        }
        controls.movementSpeed=navigation.room?3.4:navigation.walk?(boost?10:3.4):(boost?180:30);
        controls.update(dt);
        if(travel){
            travel.progress=Math.min(1,travel.progress+(reduced.matches?1:dt/.9));
            const t=T.MathUtils.smoothstep(travel.progress,0,1);
            camera.position.lerpVectors(travel.from,travel.pose.position,t);
            camera.quaternion.slerpQuaternions(travel.rotation,travel.pose.quaternion,t);
            if(t===1) travel=null;
        }else navigation.update(previous,cycles||reduced.matches?2:dt);
        camera.position.y=Math.max(.3,camera.position.y);
        shared.uTime.value+=dt;
        const room=navigation.room;
        if(room){
            room.directory??=directory(city,room,camera,id=>ui.select(id,true));
            room.directory.update(innerWidth);
        }
        shared.uRoomLight.value=room&&!reduced.matches&&!cycles?
            T.MathUtils.smoothstep(shared.uTime.value-room.enteredAt,0,1.35):1;
        const cost=passes.render(camera,room,seconds);
        if(shaderError) throw shaderError;
        ui.stats(renderer.info.render.calls,cost);
        sample(seconds,!document.hidden&&!resumed,cost);
        resumed=false;
        if(cycles&&!navigation.room){
            if(!entered)throw Error('Room verification failed to enter the selected portal');
            entered=false;
            samples.push({cycle:101-cycles,...renderer.info.memory,programs:renderer.info.programs.length});
            cycles--;
            if(!cycles){
                if(dev)console.table(samples);
                const stable=samples.slice(1).every(s=>['textures','geometries','programs'].every(k=>s[k]===samples[0][k]));
                const report=document.createElement('output');
                report.textContent=stable?'100 cycles · stable counts':'100 cycles · resource counts changed';
                document.getElementById('navigation').append(report);
                if(dev)console.info('Room resource counts stable after first exit',stable);
            }
        }
        frame=requestAnimationFrame(tick);
    }
    function dispose(){
        cancelAnimationFrame(frame);
        listeners.abort();
        controls.dispose();
        ui.dispose();
        navigation.dispose();
        passes.dispose();
        city.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        canvas.remove();
    }
    on(window,'pagehide',e=>{if(!e.persisted)dispose();});
    try{tick();}catch(error){dispose();throw error;}
    return dispose;
}

const template=document.getElementById('hud').cloneNode(true);
const initial=new URLSearchParams(location.search);
load({repo:initial.get('repo'),ref:initial.get('ref')}).then(data=>{
    let dispose=start(data);
    document.getElementById('loading-screen').remove();
    sourcePicker((next,source)=>{
        const url=new URL(location.href);
        for(const key of ['repo','ref','view','room','roomTest'])url.searchParams.delete(key);
        if(source.repo)url.searchParams.set('repo',source.repo);
        const previous=location.href;
        history.replaceState(null,'',url);
        dispose();
        document.getElementById('hud').replaceWith(template.cloneNode(true));
        try{
            dispose=start(next);
            data=next;
        }catch(error){
            history.replaceState(null,'',previous);
            document.getElementById('hud').replaceWith(template.cloneNode(true));
            dispose=start(data);
            throw error;
        }
    });
}).catch(error=>{
    if(new URLSearchParams(location.search).get('dev')==='1')console.error(error);
    document.querySelector('.spinner').remove();
    const report=document.querySelector('.loader p');
    report.textContent='Unable to load Universe. '+error.message;
    if(initial.has('repo')){
        const reset=document.createElement('a');
        reset.href='./index.html';
        reset.className='link-value';
        reset.textContent='Open Dillon’s universe';
        report.after(reset);
    }
});
