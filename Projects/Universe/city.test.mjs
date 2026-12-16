// Node 24. Run npm install --prefix .universe-tests once.
import {registerHooks,createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import {normalize} from './data.mjs';
import {diagnostics} from './diagnostics.mjs';


registerHooks({
    resolve(specifier,context,next){
        if(['./glass.js','./interiors.js','./ghosts.js','./weather.js','./hud.js','./city.js','./tower.js','./lighting.js','./facade.js','./surfaces.js','./celestial.js','./render.js','./post.js'].includes(specifier)) return {...next(specifier,context),format:'module'};
        return specifier==='three'?{url:process.env.THREE_MODULE?pathToFileURL(process.env.THREE_MODULE).href:new URL('./.universe-tests/node_modules/three/build/three.module.js',import.meta.url).href,shortCircuit:true}:next(specifier,context);
    }
});
const {link}=await import('./hud.js');
const T=await import('three');
const D=await import('./directory.mjs');
const I=await import('./interiors.js'),Glass=await import('./glass.js');
const {City}=await import('./city.js');
const {uniforms,fields,deform,vertexShader,fragmentShader}=await import('./tower.js');
assert.equal(T.REVISION,'187');
const data=normalize(JSON.parse(readFileSync('universe-data.json','utf8').replace(/^\uFEFF/,'')));
import {procession} from './procession.mjs';
import {climate} from './atmosphere.mjs';
const G=await import('./ghosts.js'), W=await import('./weather.js');
data.procession=procession(data);
const city=new City(data,uniforms());
const camera=new T.PerspectiveCamera(60,16/9,.08,8000);
const ray=new T.Raycaster();
const matrix=new T.Matrix4();

test('only the hem has open edges on the connected ghost shell',()=>{
    const u=uniforms(),mesh=G.processionMesh(data.procession.routes,u);
    const g=mesh.geometry,edges=new Map();
    g.index.array.forEach((a,i,index)=>{
        const b=index[i%3===2?i-2:i+1];
        const key=Math.min(a,b)*g.attributes.position.count+Math.max(a,b);
        edges.set(key,(edges.get(key)??0)+1);
    });
    let open=0;
    for(const [key,count] of edges){
        if(count===2)continue;
        assert.equal(count,1);
        assert.equal(g.attributes.position.getY(key%g.attributes.position.count),0);
        open++;
    }
    assert.equal(open,24);
    assert.equal(mesh.material.side,T.FrontSide);
    mesh.dispose();
    g.dispose();
    mesh.material.dispose();
    u.uRoutes.value.dispose();
});

test('frame reports ignore suspended tabs and adaptive scale waits for sustained load',()=>{
    const reports=[],changes=[];
    const sample=diagnostics(new URLSearchParams('scale=auto&dev=1'),r=>reports.push(r),d=>changes.push(d));
    sample(60,false);
    for(let i=0;i<160;i++)sample(1/32,true);
    assert.equal(reports[0].p95Ms,31.25);
    assert.equal(reports[0].fps,32);
    assert.deepEqual(changes,[]);
    for(let i=0;i<160;i++)sample(1/32,true);
    assert.deepEqual(changes,[-.1]);
    for(let i=0;i<1920;i++)sample(1/64,true);
    assert.deepEqual(changes,[-.1,.1]);
});

test('diagnostics stay silent without dev=1 while auto scaling still runs',()=>{
    for(const query of ['', '&dev=0', '&logs=1', '&dev=true']){
        const changes=[];
        const sample=diagnostics(new URLSearchParams('scale=auto'+query),()=>assert.fail('unexpected log'),d=>changes.push(d));
        for(let i=0;i<320;i++)sample(1/32,true);
        assert.deepEqual(changes,[-.1]);
    }
});

test('catalog IDs, both indexed shells, normals, portals and lot bounds',()=>{
    assert.equal(city.total,7078);
    assert.equal(Object.keys(fields).length+8,15);
    assert.equal(city.bases.length,5);
    const shapes=new Set(city.records.map(r=>[r.form,...r.shape].join()));
    console.log({shapes:shapes.size,forms:city.bases.map((_,i)=>city.records.filter(r=>r.form===i).length)});
    assert.ok(shapes.size>=40);
    assert.ok(city.chunks.length<=45);
    for(const [form,bases] of city.bases.entries())for(const level of [0,1]){
        const g=bases[level];
        const records=city.records.filter(r=>r.form===form);
        assert.ok(new Set(records.map(r=>r.shape.join())).size>=8);
        assert.ok(g.index);
        const {position,normal}=g.attributes;
        const sample=new T.Matrix4().makeRotationY(.71).scale(new T.Vector3(6,75,6));
        const inv=new T.Matrix3().getNormalMatrix(sample);
        for(let i=0;i<g.index.count;i+=3){
            const [a,b,c]=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(position,g.index.getX(i+j)).applyMatrix4(sample));
            const n=new T.Vector3().fromBufferAttribute(normal,g.index.getX(i));
            assert.ok(Math.abs(n.length()-1)<1e-6);
            assert.ok(n.applyNormalMatrix(inv).dot(b.sub(a).cross(c.sub(a)).normalize())>.99999);
        }
        for(const r of records){
            const {chunk:c,slot,id,x,z,limit,yaw}=r;
            c.mesh.geometry=c.levels[level];
            assert.equal(c.active[slot],id);
            assert.equal(c.attrs.aFileID.getX(slot),id);
            c.mesh.getMatrixAt(slot,matrix);
            const shape=Array.from(c.attrs.aShapeParams.array.slice(slot*4,slot*4+4));
            assert.deepEqual(shape,r.shape.map(Math.fround));
            const shell=deform(g,city.scratch.get(g),r.width,r.scale,shape);
            const box=shell.boundingBox.clone().applyMatrix4(matrix);
            const bound=limit*r.span;
            assert.ok(Math.abs(box.max.y-r.height)<.0001);
            if(limit>10){
                assert.ok(r.width>12&&r.height>50&&r.form===4);
                assert.ok(r.width*.71+3<Math.hypot(r.streetX-x,r.streetZ-z));
            }else if(r.state.size<1024)assert.ok(r.height<=7);
            if(r.state.size>=262144)assert.ok(r.height>24);
            assert.ok(box.min.x>=x-bound/2 && box.max.x<=x+bound/2 &&
                      box.min.z>=z-bound/2 && box.max.z<=z+bound/2 && box.min.y===0);
            ray.set(new T.Vector3(x,150,z),new T.Vector3(0,-1,0));
            assert.equal(city.pick(ray),id);
            const s=Math.sin(yaw),cYaw=Math.cos(yaw);
            const reach=Math.max(6,r.width*.57);
            ray.set(new T.Vector3(x+s*reach,1,z+cYaw*reach),new T.Vector3(-s,0,-cYaw));
            ray.far=reach;
            assert.equal(city.pick(ray),null);
            ray.ray.origin.y=2.44;
            assert.equal(city.pick(ray),null);
            ray.ray.origin.set(x+s*reach+cYaw*.91,2.44,z+cYaw*reach-s*.91);
            assert.equal(city.pick(ray),id);
            ray.ray.origin.set(x+s*reach,2.44,z+cYaw*reach);
            ray.ray.origin.y=2.46;
            assert.equal(city.pick(ray),id);
            ray.far=Infinity;
        }
    }
});

test('fixed aerial and street submission counts, hysteresis and frustum',()=>{
    const s=city.extent.getSize(new T.Vector3()),d=Math.max(75,Math.max(s.x,s.z)*.58,s.y*1.6);
    for(const [eye,target] of [[[d*.31,d*.68,d*.85],[0,s.y*.23,0]],[[0,2,city.avenue],[300,3,city.avenue]]]){
        camera.position.set(...eye);
        camera.lookAt(...target);
        city.update(camera);
        console.log({eye,target,draws:city.draws,submitted:city.visible,near:city.chunks.filter(c=>c.mesh.visible&&c.near).length});
        assert.ok(city.draws>0 && city.visible<=city.total);
    }
    const c=city.chunks[0],center=c.bounds.getCenter(new T.Vector3());
    for(const [distance,near] of [[200,false],[110,false],[90,true],[110,true],[130,false]]){
        camera.position.copy(center);
        camera.position.y=c.bounds.max.y+distance;
        camera.lookAt(center);
        city.update(camera);
        assert.equal(c.near,near);
    }
    camera.lookAt(camera.position.clone().add(new T.Vector3(0,1,0)));
    city.update(camera);
    assert.equal(city.visible,0);
    city.dispose();
});

test('compact prefix, reappearance, filtering, recency and links',()=>{
    const files=[{path:'a',size:20,history:[[1,20,3,0],[3,null,null,null]]},{path:'b #',size:40,history:[[2,40,6,5]]}];
    const source=normalize({version:1,repo:'owner/repo',ref:'dev',files});
    const original=structuredClone(source);
    const view=new City(source,uniforms());
    for(const [time,ids] of [[3,[1]],[1,[0]],[2,[0,1]],[3,[1]],[0,[]]]){
        view.seek(time);
        const c=view.chunks[0];
        assert.deepEqual([...c.active.slice(0,c.mesh.count)],ids);
        for(const r of view.records){
            assert.equal(r.slot,ids.indexOf(r.id));
            ray.set(new T.Vector3(r.x,150,r.z),new T.Vector3(0,-1,0));
            for(const g of c.levels){
                c.mesh.geometry=g;
                assert.equal(view.pick(ray),r.slot<0?null:r.id);
            }
        }
    }
    view.seek(2+90*86400);
    assert.equal(view.chunks[0].attrs.aCommitRecency.getX(0),.5);
    assert.deepEqual(source,original);
    assert.equal(link(source,source.files[1]),'https://github.com/owner/repo/blob/dev/b%20%23');
    view.dispose();
    const local=normalize({version:1,files:[{path:'public/A/index.html',size:4,lastCommit:5},{path:'public/A/sub/b.png',size:2}]});
    const filter=new City(local,uniforms());
    filter.seek(4);
    assert.equal(filter.total,1);
    assert.equal(filter.records[1].slot,0);
    assert.equal(link(local,local.files[1]),'https://dillonsimeone.com/A/sub/b.png');
    filter.dispose();
});

const C=await import('./celestial.js'),R=await import('./render.js'),S=await import('./surfaces.js'),P=await import('./post.js');
const {grid}=await import('./lighting.js');

test('weather interruptions, dwell, drying and long steps',()=>{
    const u=uniforms(), sky=climate(u);
    for(const name of ['rain','fog','snow','clear','rain']){
        const before=sky.weights.slice();
        sky.select(name);
        assert.deepEqual(sky.weights,before);
        sky.update(3);
        assert.ok(Math.abs(sky.weights.reduce((a,b)=>a+b)-1)<1e-8);
        assert.ok(sky.weights.every(w=>w>=0&&w<=1));
    }
    sky.update(100);
    assert.equal(u.uRainIntensity.value,1);
    sky.select('auto');
    sky.update(6);
    assert.ok(u.uWetness.value>.7);
    assert.deepEqual(sky.weights,[0,0,1,0]);
    sky.update(44);
    assert.deepEqual(sky.weights,[0,0,1,0]);
    sky.update(7+51*4);
    assert.ok(u.uSnow.value>.99999);
    sky.select('clear');
    sky.update(600);
    assert.ok(u.uWetness.value<1e-8);
});

test('wrapped lattice crosses each boundary while invisible',()=>{
    assert.ok(W.particleVertex.includes('mod(seed*extent+drift-cameraPosition'));
    for(const size of [52,32]){
        for(const sign of [-1,1]){
            const wrap=c=>c-size*Math.floor(c/size+.5);
            const a=wrap(sign*(size/2-.01)),b=wrap(sign*(size/2+.01));
            assert.ok(a*b<0&&Math.min(Math.abs(a),Math.abs(b))>.499*size);
            assert.ok(Math.abs(wrap(1+size*1000)-1)<1e-6);
        }
    }
});

test('closed routes have uniform spacing, continuous tangents and swept clearance',()=>{
    const {routes}=data.procession;
    assert.equal(routes.length,96*2048);
    for(let start=0;start<routes.length;start+=2048){
        const {x,z,half}=data.precincts[start/2048];
        const nearby=city.records.filter(r=>Math.abs(r.x-x)<half+35&&Math.abs(r.z-z)<half+35);
        for(let j=0;j<256;j++){
            const a=start+j*4,b=start+((j+1)%256)*4;
            const X=routes[a],Z=routes[a+2],dx=routes[b]-X,dz=routes[b+2]-Z;
            const step=Math.hypot(dx,dz);
            assert.ok(Math.abs(step*256/routes[a+3]-1)<.18);
            assert.ok(Math.abs(Math.hypot(routes[a+1024],routes[a+1026])-1)<1e-5);
            assert.ok(routes[a+1024]*routes[b+1024]+routes[a+1026]*routes[b+1026]>.3);
            for(const lot of nearby){
                const t=Math.min(1,Math.max(0,((lot.x-X)*dx+(lot.z-Z)*dz)/(step*step)));
                assert.ok(Math.hypot(X+t*dx-lot.x,Z+t*dz-lot.z)>lot.limit*Math.SQRT1_2+1);
            }
        }
    }
});

const validator=process.env.GLSLANG??(process.platform==='win32'&&process.arch==='x64'?
    createRequire(new URL('./.universe-tests/package.json',import.meta.url))('glslang-validator-prebuilt-predownloaded').path:null);
test('offline GLSL ES 3 link with r187 built-ins',{skip:!validator},()=>{
    const common='#version 300 es\nprecision highp float;\nprecision highp int;\n';
    const vert=join(tmpdir(),'universe.vert'),frag=join(tmpdir(),'universe.frag');
    for(const [vs,fs] of [[vertexShader,fragmentShader],[vertexShader,R.transmission],
        [vertexShader,C.captureFragment],[C.skyVertex,C.skyFragment],[C.skyVertex,C.filterFragment],
        [S.floorVertex,S.floorFragment],[P.screen,P.blur],[P.screen,P.final],
        [vertexShader,Glass.glassFragment],[P.screen,Glass.copyScene],[P.screen,R.arrival],[I.propVertex,I.propFragment],
        [G.ghostVertex,G.ghostFragment],[W.particleVertex,W.particleFragment]]){
    const samplers=[...fs.matchAll(/uniform (?:highp )?u?sampler\w+ ([^;]+);/g)].reduce((n,m)=>n+m[1].split(',').length,0);
    assert.ok(samplers<=12);
    writeFileSync(vert,common+'in vec3 position,normal,instanceColor; uniform vec3 cameraPosition; in vec2 uv; in mat4 instanceMatrix; uniform mat4 projectionMatrix,viewMatrix,modelMatrix;\n'+vs);
    writeFileSync(frag,common+'uniform vec3 cameraPosition;\n'+T.ShaderChunk.colorspace_pars_fragment+
        '\nvec4 linearToOutputTexel(vec4 v){return sRGBTransferOETF(v);}\n'+fs);
    execFileSync(validator,['-l',vert,frag],{stdio:'inherit'});
    }
});

test('cycle endpoints, snapped shadow projection and mirror half-space',()=>{
    const u=uniforms();
    u.uShadow={value:new T.Matrix4()};
    const sun=new T.OrthographicCamera(-200,200,120,-120,.1,2000.1);
    const mirror=new T.PerspectiveCamera(), matrix=new T.Matrix4();
    for(const [phase,t] of [[0,0],[.25,.5],[.5,1],[.75,.5],[1,0]]){
        C.phaseAt(u,phase);
        assert.ok(Math.abs(u.uTwilight.value-t)<1e-6);
        assert.ok(Math.abs(u.uLightDir.value.length()-1)<1e-6);
        assert.ok(Math.abs(Math.asin(u.uLightDir.value.y)*180/Math.PI-4-10*t)<1e-6);
        for(const [eye,target] of [[[0,2,city.avenue],[300,3,city.avenue]],[[213,467,584],[0,23,0]]]){
            camera.position.set(...eye);
            camera.lookAt(...target);
            C.fit(camera,sun,u);
            for(const i of [12,13]){
                const pixel=u.uShadow.value.elements[i]*1024;
                assert.ok(Math.abs(pixel-Math.round(pixel))<1e-6);
            }
            assert.ok(R.reflectCamera(camera,mirror,matrix));
            assert.equal(mirror.position.y,-eye[1]);
            for(const y of [-1,1]){
                const p=new T.Vector3(...target);
                p.y=y;
                assert.equal(p.applyMatrix4(matrix).z>=-1,y>0);
            }
        }
    }
});

test('grid ownership, radius coverage, opposing pairs and timeline changes',()=>{
    const u=uniforms();
    const g=grid(city,u);
    const lamps=u.uLights.value.image.data, files=u.uOwners.value.image.data;
    assert.equal(u.uPairs.value.internalFormat,'RG32UI');
    const pairs=u.uPairs.value.image.data;
    const w=u.uGrid.value.x;
    let count=0;
    for(let i=0;i<pairs.length/2;i++){
        const a=pairs[2*i]-1,b=pairs[2*i+1]-1;
        if(a>=0&&b>=0){
            count++;
            assert.ok(Math.cos(city.records[a].yaw-city.records[b].yaw)<-.72);
        }
        for(let j=i*32;j<i*32+32;j+=8){
            if(!lamps[j+3])continue;
            assert.equal(files[lamps[j+7]*12+7],1);
            const dx=Math.max(0,Math.abs(lamps[j]-u.uOrigin.value.x-i%w*12-6)-6);
            const dz=Math.max(0,Math.abs(lamps[j+2]-u.uOrigin.value.y-Math.floor(i/w)*12-6)-6);
            assert.ok(dx*dx+dz*dz<=lamps[j+3]**2+.001);
        }
    }
    console.log({candidates:g.count,overflow:g.overflow,opposingCells:count});
    assert.ok(count>0&&g.count>=256&&g.overflow>0);
    assert.ok(g.crowded>0&&g.crowded<=g.overflow&&g.crowded<g.lit);
    g.dispose();
    const small=new City(normalize({version:1,asOf:3,files:[{path:'a',size:7,history:[[1,7,1,0],[2,null,null,null]]}]}),u);
    const h=grid(small,u);
    small.data.procession=procession(small.data);
    const rain=W.precipitation(small,u);
    u.uRainIntensity.value=1;
    for(const [t,n] of [[1,256],[2,0],[1,256]]){
        small.seek(t);
        h.update();
        rain.update();
        const roof=u.uRoofs.value.image.data;
        assert.equal(roof[4]>0,n>0);
        if(n)assert.equal(roof[5],Math.fround(small.records[0].height));
        assert.equal(h.count,n);
        assert.equal(u.uOwners.value.image.data[7],Number(n>0));
    }
    for(const item of [rain,rain.mesh,rain.mesh.material,rain.mesh.geometry])item.dispose();
    h.dispose();
    small.dispose();
});

test('r187 cube cameras, mip schedule, passes and resize without a GPU',()=>{
    const u=uniforms(), scene=new T.Scene();
    const model=new City(data,u);
    scene.add(model.group);
    const calls=[];
    let target=null;
    const renderer={
        domElement:Object.assign(new EventTarget(),{width:1280,height:720}),
        info:{reset(){}},capabilities:{maxTextureSize:8192,maxTextures:16},
        coordinateSystem:T.WebGLCoordinateSystem,xr:{enabled:false},
        getContext:()=>({getExtension:name=>name==='EXT_color_buffer_float'}),
        getRenderTarget:()=>target,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
        getViewport(){},setViewport(){},
        setRenderTarget(rt){target=rt;},
        render(obj,cam){
            const mat=obj.material;
            const effects=obj.children.filter(o=>o.visible&&o.isInstancedMesh);
            for(const mesh of effects){
                assert.ok(mesh.material.forceSinglePass&&mesh.material.depthTest&&!mesh.material.depthWrite);
                assert.equal(mesh.geometry.groups.length,0);
            }
            calls.push({target,cam,effects:effects.map(m=>m.count),floor:model.floor.visible,shadow:!!obj.overrideMaterial,
                blockers:u.blockers.value,rough:mat?.uniforms.rough?.value,
                width:target?.viewport.z,source:mat?.uniforms.sourceCube?.value});
            if(mat)for(const uniform of Object.values(mat.uniforms)){
                if(uniform.value?.isTexture)assert.notEqual(uniform.value,target?.texture);
            }
        }
    };
    const passes=R.pipeline(renderer,scene,model,u);
    assert.equal(calls.length,108);
    for(let endpoint=0;endpoint<2;endpoint++){
        const base=endpoint*54;
        for(let i=0;i<48;i++){
            const draw=calls[base+6+i],mip=Math.floor(i/6);
            assert.equal(draw.width,128>>mip);
            assert.equal(draw.rough,mip/7);
            assert.equal(draw.source,calls[base].target.texture);
            assert.equal(draw.target.texture.generateMipmaps,false);
        }
    }
    assert.equal(model.group.parent,scene);
    for(const width of [1280,945]){
        calls.length=0;
        renderer.domElement.width=width;
        passes.resize();
        C.phaseAt(u,width===1280?0:.25);
        camera.position.set(0,2,0);
        camera.lookAt(300,3,0);
        u.uRainIntensity.value=width===1280?1:0;
        passes.render(camera);
        assert.equal(calls.length,15);
        const [far,mid,first,opaque,mirror,main]=calls;
        assert.equal(far.target.depthTexture,u.uFarDepth.value);
        assert.equal(mid.target.depthTexture,u.uMidDepth.value);
        assert.ok(first.shadow&&!first.blockers&&opaque.shadow&&opaque.blockers);
        assert.equal(first.target.texture.type,T.HalfFloatType);
        assert.equal(first.target.texture,u.uTransmission.value);
        assert.equal(opaque.target.depthTexture,u.uOpaque.value);
        assert.ok(!mirror.floor&&main.floor);
        for(const pass of [far,mid,first,opaque])assert.deepEqual(pass.effects,[]);
        assert.deepEqual(mirror.effects,[96]);
        assert.deepEqual(main.effects,width===1280?[96,30000]:[96]);
        assert.equal(mirror.target.texture,u.uMirror.value);
        assert.equal(mirror.width,width>>1);
        assert.equal(main.width,width);
        assert.equal(target,null);
        assert.equal(scene.overrideMaterial,null);
    }
    calls.length=0;
    passes.render(camera);
    assert.equal(calls.length,11);
    passes.stats();
    for(let i=0;i<2;i++)passes.render(camera,null,.05);
    // Switching from undefined to null invalidates the previous room key.
    assert.equal(passes.stats().reflections,1);
    passes.render(camera,null,.05);
    camera.position.x+=6;
    passes.render(camera,null,.05);
    const moved=passes.stats();
    assert.equal(moved.reflections,2);
    assert.equal(moved.mid,1);
    assert.equal(moved.near,0);
    passes.render(camera,null,.05);
    assert.equal(passes.stats().near,1);
    // The old reuse threshold admitted both of these movements.
    for(let i=0;i<4;i++){
        camera.position.x+=.02;
        passes.render(camera,null,.05);
        camera.rotateY(.002);
        passes.render(camera,null,.05);
    }
    assert.equal(passes.stats().reflections,8);
    calls.length=0;
    C.phaseAt(u,.5);
    camera.position.set(0,600,600);
    camera.lookAt(0,0,0);
    passes.render(camera);
    assert.equal(calls.length,12);
    assert.equal(calls[1].width,945>>2);
    const cache=I.roomCache(renderer,camera,u);
    const record=model.records[0];
    u.uOccupied.value=record.id;
    camera.position.copy(I.portal(record,-1));
    camera.lookAt(record.x,1.62,record.z);
    for(let cycle=0;cycle<100;cycle++){
        const room=cache.build(record,data.files[0]);
        const rain=cycle%2;
        calls.length=0;
        u.uRainIntensity.value=rain;
        u.uRoomLight.value=cycle%2?.35:1;
        passes.render(camera,room);
        const i=calls.findIndex(c=>c.target?.texture===u.roomColor.value);
        assert.ok(i>=0);
        assert.equal(calls[i].target.depthTexture,u.roomDepth.value);
        assert.deepEqual(calls[i].effects,rain?[96,30000]:[96]);
        assert.notEqual(calls[i].target,calls[i+1].target);
        assert.equal(calls[i+1].target,calls[i+2].target);
        if(u.uRoomLight.value<1){
            assert.equal(calls[i+3].target,calls[i+1].target);
            assert.notEqual(calls[i-1].target,calls[i+1].target);
            assert.equal(u.uOccupied.value,record.id);
        }else assert.notEqual(calls[i+3].target,calls[i+1].target);
        assert.equal(room.group.parent,null);
        assert.equal(record.chunk.mesh.material,model.material);
        assert.equal(u.uInsideView.value,false);
        let freed=0;
        calls[i].target.addEventListener('dispose',()=>freed++);
        passes.releaseRoom();
        assert.equal(freed,1);
        assert.equal(u.roomDepth.value,null);
        room.dispose();
    }
    cache.dispose();
    passes.dispose();
    model.dispose();
});

test('room directory reaches every visible project file without crossing into siblings',()=>{
    const f=data.files.find(f=>f.path.endsWith('/values_values.arsc.flat'));
    const root=D.projectRoot(f);
    assert.equal(root,'/public/Projects/VideoRecordingPlatform/');
    assert.equal(D.projectRoot(f,'test/repo'),'/');
    const walk=folder=>D.entries(city,folder).flatMap(item=>item.id==null?walk(item.path):item.id);
    assert.deepEqual(new Set(walk(root)),new Set(data.files.filter(file=>file.path.startsWith(root)).map(file=>file.id)));
    const model={data:{files:[f]},records:{[f.id]:{state:null}}};
    assert.deepEqual(D.entries(model,root),[]);
});

test('directory paging, file inspection, up, toggle and resource cleanup',t=>{
    const old=globalThis.document;
    t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document;});
    const ctx={fillRect(){},strokeRect(){},fillText(){},measureText(){return {width:20};}};
    globalThis.document={createElement:()=>({getContext:()=>ctx})};
    const files=Array.from({length:9},(_,id)=>({id,name:id+'.js',path:'/app/src/'+id+'.js'}));
    const model={time:1,data:{files},records:files.map(()=>({state:{}}))};
    const room={record:{id:0,width:5},group:new T.Group()};
    let picked=null,disposed=0;
    const board=D.directory(model,room,camera,id=>picked=id);
    board.update();
    const mesh=room.group.children[0];
    for(const item of [mesh.geometry,mesh.material,mesh.material.map])item.addEventListener('dispose',()=>disposed++);
    const click=(x,y)=>board.pick({intersectObject:()=>[{uv:{x,y:1-y/768}}]});
    assert.equal(board.folder,'/app/src/');
    click(.9,725);
    click(.5,140);
    assert.equal(picked,7);
    click(.1,725);
    click(.5,140);
    assert.equal(picked,0);
    click(.1,45);
    assert.equal(board.folder,'/app/');
    click(.5,140);
    click(.5,220);
    assert.equal(picked,1);
    board.toggle();
    assert.equal(click(.5,140),false);
    board.dispose();
    assert.equal(disposed,3);
    assert.equal(room.group.children.length,0);
});

test('baked Git catalog loads, scrubs and restores the committed tree',()=>{
    const manifest=JSON.parse(readFileSync('universe-manifest.json','utf8'));
    const baked=normalize(manifest);
    assert.equal(baked.timeline.mode,'history');
    assert.equal(baked.unresolved,0);
    baked.procession=procession(baked);
    const u=uniforms(),model=new City(baked,u),lighting=grid(model,u);
    const {start,asOf}=baked.timeline;
    for(const t of [start,Math.floor((start+asOf)/2),asOf]){
        model.seek(t);
        lighting.update();
        const count=manifest.files.filter(f=>f.history.findLast(e=>e[0]<=t)?.[1]!=null).length;
        assert.equal(model.total,count);
        assert.ok(count>0);
    }
    assert.ok(u.uLights.value.image.height<=2048);
    const opening=new T.PerspectiveCamera(60,1528/732,.08,8000);
    model.startView(opening);
    model.update(opening);
    assert.ok(model.visible>0&&model.visible<model.total);
    for(const r of model.records){
        if(r.state)assert.ok(Math.abs(r.z-opening.position.z)>r.width*Math.SQRT1_2);
    }
    console.log('Opening view',model.visible,'of',model.total,'towers,',model.draws,'draws.',
        lighting.crowded,'of',lighting.lit,'lit cells exceed four lamps.',lighting.overflow,'discarded assignments.');
    lighting.dispose();
    model.dispose();
});

test('swept portals across every oriented lot, aperture bounds and earliest hit',()=>{
    for(const r of city.records){
        const a=I.portal(r,.4),b=I.portal(r,-r.width);
        assert.equal(I.crossing(city,a,b)?.record,r);
        assert.equal(I.crossing(city,I.portal(r,-.1),a),null);
        a.y=b.y=2.46;
        assert.equal(I.crossing(city,a,b),null);
    }
    const r={x:0,z:0,width:5,yaw:0},other={...r,z:-8};
    const candidates={nearSegment:()=>[other,r]};
    const a=I.portal(r,1),b=I.portal(other,-2);
    assert.equal(I.crossing(candidates,a,b).record,r);
    a.x=b.x=.91;
    assert.equal(I.crossing(candidates,a,b),null);
});

test('room types, cancellation, selection, manual traversal, timeline eviction and 100 cycles',()=>{
    const source=normalize({version:1,asOf:10,files:['a.js','b.html','c.md','public/d.png'].map(path=>({
        path,size:8192,history:[[2,8192,100,1]]
    }))});
    const u=uniforms(),model=new City(source,u),eye=new T.PerspectiveCamera();
    const cache=I.roomCache({},eye,u);
    let released=0,disposed=0;
    const nav=I.interiors(model,eye,u,cache,()=>released++,id=>u.uSelected.value=id);
    const advance=dt=>nav.update(eye.position.clone(),dt);
    const types=new Set(),layouts=new Map();
    for(let i=0;i<100;i++){
        const r=model.records[i%4];
        u.uSelected.value=r.id;
        nav.toggle();
        advance(.25);
        assert.equal(nav.state(),'approaching');
        assert.equal(nav.room,null);
        nav.cancel();
        assert.equal(nav.state(),'outside');
        nav.toggle();
        for(let j=0;j<16;j++)advance(.08);
        assert.equal(nav.state(),'inside');
        assert.equal(u.uOccupied.value,r.id);
        types.add(nav.room.type);
        const layout=nav.room.group.children.map(m=>{
            m.addEventListener('dispose',()=>disposed++);
            assert.ok(m.count<=m.instanceMatrix.count);
            return Array.from(m.instanceMatrix.array.slice(0,m.count*16));
        });
        if(i>=4)assert.deepEqual(layout,layouts.get(r.id));
        layouts.set(r.id,layout);
        nav.toggle();
        assert.equal(nav.state(),'leaving');
        advance(2);
        assert.equal(nav.state(),'outside');
        assert.equal(u.uOccupied.value,-1);
        assert.ok(eye.position.distanceTo(I.portal(r,1.2))<1e-5);
    }
    assert.equal(released,100);
    assert.equal(disposed,200);
    assert.deepEqual(types,new Set(['Scriptorium','Observatory','Media','Reliquary']));
    const r=model.records[0];
    nav.toggleWalk();
    eye.position.copy(I.portal(r,-10));
    nav.update(I.portal(r,1),.08);
    assert.equal(nav.room.record,r);
    assert.equal(eye.position.y,1.62);
    const prev=eye.position.clone();
    eye.position.copy(I.portal(r,.01));
    nav.update(prev,.08);
    assert.ok(nav.room);
    eye.position.copy(I.portal(r,.2));
    nav.update(prev,.08);
    assert.equal(nav.room,null);
    nav.toggle();
    advance(2);
    nav.change(1);
    assert.equal(nav.room,null);
    nav.toggle();
    advance(2);
    nav.seek(1);
    assert.equal(nav.room,null);
    assert.ok(r.state);
    model.seek(1);
    assert.equal(r.state,null);
    nav.dispose();
    model.dispose();
});

test('small configuration file, large glass hub and timeline resizing',()=>{
    const source=normalize({version:1,asOf:3,files:[
        {path:'settings.ini',size:332,history:[[1,332,18,0],[2,64000,1200,2],[3,332,18,1]]},
        {path:'large.html',size:524288,history:[[1,524288,6000,3]]}
    ]});
    const u=uniforms(),model=new City(source,u);
    const ini=model.records.find(r=>source.files[r.id].ext==='.ini');
    const glass=model.records.find(r=>r!==ini);
    assert.equal(ini.type,2);
    assert.equal(ini.form,0);
    assert.equal(glass.type,3);
    assert.ok(glass.height>=4*ini.height);
    const h=grid(model,u), base=ini.height, chunk=ini.chunk;
    for(const t of [1,2,3]){
        model.seek(t);
        h.update();
        assert.equal(ini.chunk,chunk);
        assert.equal(ini.height===base,t!==2);
        assert.equal(u.uOwners.value.image.data[12*ini.id+6],Math.fround(ini.height));
    }
    h.dispose();
    model.dispose();
});

test('whole-city cascade contains the floor and peaks at both endpoints and dusk',()=>{
    const u=uniforms(),wide=new T.OrthographicCamera();
    u.uFarMatrix={value:new T.Matrix4()};
    const size=city.extent.getSize(new T.Vector3());
    for(const phase of [0,.25,.5]){
        C.phaseAt(u,phase);
        C.fitWide(camera,wide,u,size.length()*.5+240,false);
        for(const x of [-1,1])for(const z of [-1,1])for(const y of [0,85]){
            const v=new T.Vector3(x*(size.x/2+120),y,z*(size.z/2+120)).applyMatrix4(u.uFarMatrix.value);
            assert.ok(Math.max(Math.abs(v.x),Math.abs(v.y),Math.abs(v.z))<1);
        }
    }
});

test('GPU samples use nonoverlapping per-pass queries and discard disjoint frames',()=>{
    let open=false,disjoint=false,disposed=0;
    const gl={getExtension:()=>({GPU_DISJOINT_EXT:2,TIME_ELAPSED_EXT:3}),
        getParameter:()=>disjoint,createQuery:()=>({}),deleteQuery:()=>disposed++,
        QUERY_RESULT_AVAILABLE:4,QUERY_RESULT:5,
        getQueryParameter:(q,k)=>k===4?true:2500000,
        beginQuery(){assert.equal(open,false);open=true;},endQuery(){assert.ok(open);open=false;}};
    for(disjoint of [false,true]){
        const timer=P.meter(gl);
        timer.begin();timer.pass('main');timer.pass('bloom');timer.end();
        timer.begin();
        assert.equal(timer.end(),disjoint?'Measuring':'GPU 5.00 ms / main 2.50 / bloom 2.50 ms');
        timer.dispose();
    }
    assert.equal(disposed,4);
});
