import * as T from 'three';
import {transport} from './sound.js';
const $=id=>document.getElementById(id);

function shaderPanel(w,h,x,y,z,side){
 const uniforms={clock:{value:0},energy:{value:new T.Vector3()}};
 const mat=new T.ShaderMaterial({uniforms,defines:{WINDOW_PANEL:side>0?1:0},vertexShader:`
 varying vec2 pos;
 void main(){pos=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
 `,fragmentShader:`
 varying vec2 pos;uniform float clock;uniform vec3 energy;
 vec2 wave(float x){return vec2(cos(x),sin(x));}
 // Advance a sine/cosine pair without repeating trig per layer.
 const mat2 nextWave=mat2(.5403023,.841471,-.841471,.5403023);
 const mat2 nextTint=mat2(.6371511,.7707389,-.7707389,.6371511);
 void main(){
   vec2 p=(pos-.5)*(WINDOW_PANEL==1?vec2(1.):vec2(.86,1.65));
   float t=clock*.32, r=length(p), a=atan(p.y,p.x);
   vec2 phaseWave=wave(3.*a+t),tint=wave(2.*r+t+energy.z);
   float shift=.35*sin(7.*a-2.*t)+energy.y*.58;
   #if WINDOW_PANEL
   vec2 ripple=.11*wave(7.*p.x+t)+(.04+.11*energy.x)*wave(11.*p.x-3.*t)+.19*wave(2.*t+1.5707963);
   #endif
   vec3 col=vec3(.012,.008,.054);
   for(int i=0;i<5;i++){
     float k=float(i);
     float phase=.6*phaseWave.y+shift;
     vec3 pal=.54+.46*(tint.x*vec3(.9950042,-.666276,-.4007992)-tint.y*vec3(.0998334,.7457052,-.9161659));
     #if WINDOW_PANEL
     float ribbon=abs(p.y+ripple.y);
     float d=ribbon*7.;
     float fan=.5+.5*sin(46.*r+phase*4.-6.*t+k*1.3);
     fan*=fan;fan*=fan;
     col+=pal*.095*fan*fan/(.34+ribbon*5.);
     ripple=nextWave*ripple;
     #else
     float d=abs(sin(19.*r-t*3.+phase+1.257*k-energy.x*1.3));
     #endif
     col+=pal*pal*(.017+.019*energy.y)/(d+.022);
     tint=nextTint*tint;
     phaseWave=nextWave*phaseWave;
   }
   col+=vec3(.03,.17,.18)*energy.x;
   gl_FragColor=vec4(col,1.);
 }`});
 const mesh=new T.Mesh(new T.PlaneGeometry(w,h),mat);
 mesh.position.set(x,y,z);if(side<0)mesh.rotation.y=Math.PI;mesh.visible=false;return mesh;
}

function scope(model){
 const screen=document.createElement('canvas');screen.width=384;screen.height=180;
 const c=screen.getContext('2d'),map=new T.CanvasTexture(screen);
 map.colorSpace=T.SRGBColorSpace;map.generateMipmaps=false;map.minFilter=T.LinearFilter;
 const plane=new T.Mesh(new T.PlaneGeometry(.19,.112),new T.MeshBasicMaterial({map}));
 plane.position.set(-.026,0,.036);model.getObjectByName('Waveform monitor').add(plane);
 const lcd=[];
 for(const name of ['YAMAHA   SY77','CASIO   CZ','Theremini','Desk pad sampler','Silver rhythm workstation','Record mixer']){
   const unit=model.getObjectByName(name);
   const m=unit.children.find(o=>o.material?.map&&o.geometry.parameters.width<.2);
   if(m)lcd.push([m,m.material,new T.MeshBasicMaterial({map})]);
 }
 let last=-1,wasActive=false;
 return s=>{
   if(s.t-last<1/24||(!s.active&&last>=0&&!wasActive))return;
   last=s.t;wasActive=s.active;
   for(const [m,base,live] of lcd)m.material=s.active?live:base;
   c.fillStyle='#041b20';c.fillRect(0,0,384,180);
   c.fillStyle='#154047';
   for(let i=0;i<385;i+=24)c.fillRect(i,0,1,180);
   for(let i=0;i<181;i+=18)c.fillRect(0,i,384,1);
   c.fillStyle='#8affdf';c.font='bold 15px monospace';c.fillText('CH 1   2 ms/div       '+(s.active?'RUN':'IDLE'),10,19);
   c.strokeStyle='#65ffbb';c.lineWidth=3;c.beginPath();
   for(let i=0;i<384;i++)c.lineTo(i,85-Math.tanh(s.wave[i]*5)*57);
   c.stroke();c.fillStyle='#ffbe65';
   for(let j=0;j<48;j++)c.fillRect(j*8,178,6,-s.spectrum[j*2]*.15);
   map.needsUpdate=true;
 };
}
function motion(model){
 const groups=new Map();
 for(const action of model.motion){
   const {host,start,end}=action;
   const pos=host.getObjectByName(host.name+' body').geometry.attributes.position;
   if(!groups.has(pos))groups.set(pos,[]);
   action.rest=pos.array.slice(start,end);groups.get(pos).push(action);
 }
 // Pendulum displacement increases towards the free ends. The hooks stay fixed.
 const swing={value:0},phase={value:0};
 for(const host of model.children.filter(h=>/Patch cable library|Wall leads|Eurorack|Patch synthesizer/.test(h.name))){
   const mesh=host.children.at(-1);
   mesh.material=mesh.material.map(base=>{
     const mat=base.clone(),patch=/Eurorack|Patch synthesizer/.test(host.name);
     mat.customProgramCacheKey=()=>patch?'patch-sway':'wall-sway';
     mat.onBeforeCompile=shader=>{
       shader.uniforms.swing=swing;shader.uniforms.phase=phase;
       shader.vertexShader='uniform float swing,phase;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        ${patch?`
        float freeEnd=smoothstep(.112,.139,position.y);
        transformed.z+=freeEnd*swing*.026*sin(phase+position.x*10.);
        `:`
        float len=max(0.,2.11-position.y);
        transformed.x+=swing*len*len*sin(phase+position.z*12.+position.x);
        transformed.z+=swing*len*.17;`}
       `);
     };
     return mat;
   });
 }
 let sway=0;
 return (s,dt)=>{
   const {t,i,bass,level,bright,notes,pulse}=s;
   sway=Math.max(sway*Math.exp(-dt*2.2),bass*.138+level*.057+bright*.04);
   swing.value=sway;phase.value=t*5.8;
   for(const [pos,items] of groups){
     const silent=!s.active&&Math.max(level,bass,bright)<.0001;
     if(silent&&items[0].silent)continue;
     if(items[0].kind==='speaker'||items[0].kind==='vest')items[0].silent=silent;
     const dst=pos.array;
     for(const {kind,x,y,z,id,start,rest,host} of items){
       let dx=0,dy=0,dz=0,angle=0;
       if(kind==='record')angle=-t*Math.PI*10/9;
       if(kind==='needle')dy=.002+.002*Math.sin(t*Math.PI*10/9)+.0011*Math.sin(t*67);
       if(kind==='speaker')dz=(id>.1?bass*.014:bright*.005)*(.44+.56*Math.sin(t*79));
       if(kind==='vest')dy=(bass+.24*level)*.008*Math.sin(t*73+id);
       if(kind==='dial'||kind==='frontDial')angle=2.28*Math.sin(t*2.13+id*.51)+level*.43;
       if(kind==='slider')dz=.043*Math.sin((i+id)*.32);
       if(kind==='key'){
         const piano=host.name.startsWith('YAMAHA');
         if(notes.some(([voice,n])=>voice===(piano?'piano':'lead')&&Math.round((n-36)*7/12)===id))dy=-.014*Math.sqrt(pulse);
       }
       const sn=Math.sin(angle),cs=Math.cos(angle);
       for(let j=0;j<rest.length;j+=3){
         const u=rest[j]-x,v=rest[j+2]-z;
         if(kind==='frontDial'){
           const height=rest[j+1]-y;
           dst[start+j]=x+u*cs-height*sn;
           dst[start+j+1]=y+height*cs+u*sn;
           continue;
         }
         dst[start+j]=x+u*cs+v*sn+dx;
         dst[start+j+1]=rest[j+1]+dy*(kind==='needle'?Math.max(0,v/.203):1);
         dst[start+j+2]=z+v*cs-u*sn+dz;
       }
     }
     pos.clearUpdateRanges();
     pos.addUpdateRange(0,items.at(-1).end);
     pos.needsUpdate=true;
   }
 };
}
// Project HTML displays with the same clip matrix as the room. Embedded players
// cannot be copied into a WebGL texture. The model keeps a textured XR fallback.
function displays(model,camera){
 const entries=[
   ['Arrangement display','Universal Music Design','https://cymaspace.github.io/Website/projects/universal-music-design.html',1],
   ['Apple laptop','DEAFNESS + MUSIC','https://www.youtube-nocookie.com/embed/c-mf0VGsriQ?enablejsapi=1&mute=1&autoplay=1&playsinline=1&rel=0&loop=1&playlist=c-mf0VGsriQ',.331]
 ];
 const modal=$('media'),slot=modal.querySelector('section');
 const clip=new T.Matrix4(),pixels=new T.Matrix4(),local=new T.Matrix4();
 const ray=new T.Raycaster(),center=new T.Vector3(),eye=new T.Vector3();
 // Only meshes along the finite eye-to-screen segment can hide a screen.
 // Test in local space so rotating the door never invalidates a world box.
 const obstacles=[],localRay=new T.Ray(),inverse=new T.Matrix4(),hits=[],entry=new T.Vector3();
 model.traverse(mesh=>{
   if(!mesh.isMesh||mesh.material.transparent||mesh.parent.name==='Studio shell')return;
   mesh.geometry.computeBoundingBox();
   obstacles.push(mesh);
 });
 function unobstructed(item,distance){
   ray.setFromCamera(center,camera);
   ray.far=distance-.001;
   for(const mesh of obstacles){
     if(mesh.parent===item.host||!mesh.visible)continue;
     localRay.copy(ray.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
     const box=mesh.geometry.boundingBox;
     if(!box.containsPoint(localRay.origin)){
       if(!localRay.intersectBox(box,entry))continue;
       if(entry.applyMatrix4(mesh.matrixWorld).distanceToSquared(eye)>ray.far**2)continue;
     }
     hits.length=0;
     mesh.raycast(ray,hits);
     if(hits.length)return false;
   }
   return true;
 }
 const cards=entries.map(([name,title,url,w])=>{
   const host=model.getObjectByName(name),face=host.children.find(o=>o.material?.map);
   const frame=document.createElement('iframe');
   frame.title=title;frame.className='display';frame.tabIndex=-1;frame.hidden=true;
   frame.allow='autoplay; fullscreen';frame.referrerPolicy='strict-origin-when-cross-origin';
   const W=w===1?960:480,H=Math.round(W*face.geometry.parameters.height/w);
   frame.width=W;frame.height=H;document.querySelector('main').append(frame);
   const open=()=>{
     const a=modal.querySelector('a');a.textContent=title+' ↗';a.href=w===1?url:'https://www.youtube.com/watch?v=c-mf0VGsriQ';
     const full=frame.cloneNode();full.className='';full.removeAttribute('style');full.tabIndex=0;full.hidden=false;full.src=url;
     slot.replaceChildren(full);modal.showModal();
   };
   let updatePlayback=()=>{};
   if(w!==1){
     const video=document.createElement('video');
     let playing=false;
     updatePlayback=()=>{
       if(!frame.hasAttribute('src'))playing=false;
       const embedded=playing&&!frame.hidden;
       frame.style.opacity=embedded?'1':'0';
       if(embedded)video.pause();
       else if(video.paused)video.play().catch(()=>{});
     };
     video.muted=true;video.loop=true;video.playsInline=true;
     video.src=new URL('./Studio-loop.mp4',import.meta.url);
     const texture=new T.VideoTexture(video);texture.colorSpace=T.SRGBColorSpace;
     video.onplaying=()=>{face.material.map=texture;face.material.needsUpdate=true};
     video.play().catch(()=>{});
     const origin=new URL(url).origin;
     frame.style.opacity='0';
     frame.onload=()=>frame.contentWindow.postMessage(JSON.stringify({event:'listening',id:'laptop'}),origin);
     window.addEventListener('message',e=>{
       if(e.origin!==origin||e.source!==frame.contentWindow)return;
       let data;try{data=JSON.parse(e.data)}catch{return}
       if(data.event==='onError'||data.info?.playerState===-1)playing=false;
       else if(data.info?.playerState===1)playing=true;
       else return;
       updatePlayback();
     });
   }
   host.pick=open;
   return {frame,face,host,W,H,w,url,updatePlayback,eye:new T.Vector3(Infinity,0,0)};
 });
 modal.onclose=()=>slot.replaceChildren();
 const last=new T.Matrix4();
 let projection=0,width=0,height=0,inXR=false,deferred=false;
 return (vr,doorMoving,walking)=>{
   if(vr){
     if(!inXR)for(const {frame,updatePlayback} of cards){
       frame.hidden=true;
       frame.removeAttribute('src');
       updatePlayback();
     }
     inXR=true;
     return;
   }
   if(!inXR&&!doorMoving&&!deferred&&last.equals(camera.matrixWorld)&&projection===camera.projectionMatrix.elements[0]&&width===innerWidth&&height===innerHeight)return;
   deferred=false;
   last.copy(camera.matrixWorld);projection=camera.projectionMatrix.elements[0];
   width=innerWidth;height=innerHeight;
   const a=innerWidth/2,b=innerHeight/2;
   pixels.set(a,0,0,a,0,-b,0,b,0,0,0,0,0,0,0,1);
   camera.getWorldPosition(eye);
   for(const item of cards){
     const {frame,face,host,W,H,w,url}=item;
     face.getWorldPosition(center);
     const distance=eye.distanceTo(center);
     center.project(camera);
     // Use the in-scene screens at a distance. Hysteresis avoids flickering
     // between the embedded players and textures near the transition.
     const close=distance<(frame.hidden?3.1:3.5)*65/camera.fov;
     const visible=close&&center.z<1&&center.z>0&&Math.abs(center.x)<1.35&&Math.abs(center.y)<1.35;
     if(visible&&walking&&!frame.hasAttribute('src')){
       deferred=true;
       continue;
     }
     // Looking around changes projection, but not the line of sight.
     if(visible&&(inXR||doorMoving||!item.eye.equals(eye))){
       item.eye.copy(eye);
       item.clear=unobstructed(item,distance);
     }
     const show=visible&&item.clear;
     if(frame.hidden===show){
       frame.hidden=!show;
       item.updatePlayback();
     }
     if(!show)continue;
     if(!frame.hasAttribute('src'))frame.src=url;
     local.makeScale(w/W,-w/W,1);local.setPosition(-w/2,H*w/W/2,.0001);
     clip.copy(pixels).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(face.matrixWorld).multiply(local);
     // Keep a nonzero Z column so CSS can invert the matrix.
     clip.elements[10]=1;
     frame.style.transform='matrix3d('+clip.elements.join(',')+')';
   }
   inXR=false;
 };
}

export function performanceRig(model,scene,camera,canvas,renderer){
 const sample=transport(msg=>document.querySelector('output').textContent=msg);
 const drawScope=scope(model),move=motion(model);
 const project=displays(model,camera);
 const door=model.getObjectByName('Acoustic door');
 const curtains=[-1,1].map(s=>model.getObjectByName('Curtain '+s));
 const windowArt=shaderPanel(2.73,2.74,0,1.41,-2.828,1);
 const doorArt=shaderPanel(1.135,2.17,1.22,1.09,4.897,-1);
 scene.add(windowArt,doorArt);
 let open=false,reveal=false,windowAmount=0,doorAmount=0;
 const toggleWindow=()=>{open=!open;$('curtains').setAttribute('aria-pressed',open)};
 let hinge=0,clockDelay=0;
 const toggleDoor=()=>{
   if(!reveal&&doorAmount===0)hinge=Math.floor(Math.random()*4);
   reveal=!reveal;
   $('door').setAttribute('aria-pressed',reveal);
   $('door').dataset.hinge=['left','right','top','bottom'][hinge];
 };
 $('curtains').onclick=windowArt.pick=toggleWindow;
 $('door').onclick=doorArt.pick=door.pick=toggleDoor;
 for(const cloth of curtains)cloth.pick=toggleWindow;
 door.children.at(-1).castShadow=false;
 const ray=new T.Raycaster();
 function pick(){
   const hit=ray.intersectObject(scene,true).find(h=>h.object.visible&&!h.object.material.transparent);
   const action=hit?.object.pick||hit?.object.parent?.pick;
   action?.();
 }
 let down;
 canvas.addEventListener('pointerdown',e=>{down=e.isPrimary?e:null});
 canvas.addEventListener('pointermove',e=>{if(down&&Math.hypot(down.clientX-e.clientX,down.clientY-e.clientY)>6)down=null});
 canvas.addEventListener('pointerup',e=>{
   if(down?.pointerId!==e.pointerId)return;
   down=null;ray.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},camera);pick();
 });
 for(let i=0;i<2;i++){
   const hand=renderer.xr.getController(i);camera.parent.add(hand);
   hand.addEventListener('select',()=>{ray.setFromXRController(hand);pick()});
 }
 return (dt,vr,profile,walking)=>{
   const start=profile&&performance.now();
   clockDelay-=dt;
   if(clockDelay<=0){
     if(model.updateClock())model.clockMap.needsUpdate=true;
     clockDelay=.5;
   }
   const s=sample(dt);
   profile?.mark('audio',start);
   const moving=profile&&performance.now();
   move(s,dt);drawScope(s);
   profile?.mark('motion',moving);
   windowAmount+=(+open-windowAmount)*(1-Math.exp(-5*dt));
   const oldDoor=doorAmount;
   doorAmount=T.MathUtils.clamp(doorAmount+(reveal?1:-1)*dt*1.14,0,1);
   curtains.forEach((cloth,i)=>{
     cloth.scale.x=1-.87*windowAmount;
     cloth.position.x=(i?1:-1)*(1.38-.69*cloth.scale.x);
   });
   const ease=doorAmount**2*(3-2*doorAmount),angle=ease*Math.PI/2;
   // Rotate around a fixed edge in door-local coordinates (local +Z faces the room).
   const sign=hinge%2?1:-1;
   door.position.set(1.22,0,4.89);
   door.rotation.set(0,Math.PI,0,'YXZ');
   if(hinge<2){
     door.rotation.y+=sign*angle;
     door.position.x-=sign*.57*(1-Math.cos(angle));
     door.position.z-=.57*Math.sin(angle);
   }else{
     door.rotation.x=sign*angle;
     if(hinge===2){
       door.position.y=2.18*(1-Math.cos(angle));
       door.position.z-=2.18*Math.sin(angle);
     }else{
       // Fold the facing and handle down against the carpet.
       door.scale.z=1-.5*ease;
       door.position.y=.207*door.scale.z*Math.sin(angle);
     }
   }
   const rig=camera.parent;
   if(!vr){
     const p=rig.position;
     const edge=Math.min(.57-Math.abs(p.x-1.22),p.z-2.71);
     const lift=hinge===3?.122*T.MathUtils.smoothstep(edge,-.085,.085)*T.MathUtils.smoothstep(ease,.93,1):0;
     p.y=T.MathUtils.damp(p.y,lift,22,dt);
   }
   windowArt.visible=open||windowAmount>.001;doorArt.visible=reveal||doorAmount>.001;
   for(const art of [windowArt,doorArt]){
     const u=art.material.uniforms;u.clock.value=s.t;u.energy.value.set(s.bass,s.level,s.bright);
   }
   camera.updateWorldMatrix(true,false);
   const projecting=profile&&performance.now();
   if(oldDoor!==doorAmount)door.updateMatrixWorld(true);
   project(vr,oldDoor!==doorAmount,walking);
   profile?.mark('displays',projecting);
 };
}

