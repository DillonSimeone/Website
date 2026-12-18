import {processionMesh} from './ghosts.js';
import {precipitation} from './weather.js';
import * as T from 'three';
import {vertexShader,panes} from './tower.js';
import {grid} from './lighting.js';
import {bake,dome,fit,fitWide,shader} from './celestial.js';
import {floorVertex,floorFragment} from './surfaces.js';
import {screen,blur,final,meter} from './post.js';
import {copyScene,glassFragment} from './glass.js';

export const arrival=`
in vec2 coord;
uniform highp sampler2D bare;
uniform float light;
out vec4 result;
void main(){result=vec4(texture(bare,coord).rgb,1.-light);}
`;

export const transmission=`
in vec2 meters;
flat in vec4 metrics;
flat in vec4 detail;
flat in vec4 category;
uniform bool blockers;
out vec4 result;
${panes}
void main(){
    vec4 g=pane(meters,metrics.w*51.);
    if(detail.x!=0.)g=vec4(0);
    if(blockers && g.a>.001 && max(g.r,max(g.g,g.b))>.001)discard;
    result=vec4(g.rgb*g.a,g.a);
}`;

export function reflectCamera(camera,mirror,matrix){
    mirror.copy(camera);
    mirror.position.y*=-1;
    mirror.up.set(0,1,0).applyQuaternion(camera.quaternion);
    mirror.up.y*=-1;
    const forward=camera.getWorldDirection(new T.Vector3());
    forward.y*=-1;
    mirror.lookAt(forward.add(mirror.position));
    mirror.updateMatrixWorld();
    const plane=new T.Plane(new T.Vector3(0,1,0),-.002).applyMatrix4(mirror.matrixWorldInverse);
    const clip=new T.Vector4(...plane.normal,plane.constant);
    const q=new T.Vector4(Math.sign(clip.x),Math.sign(clip.y),1,1).applyMatrix4(mirror.projectionMatrixInverse);
    if(clip.dot(q)<=1e-6)return false;
    clip.multiplyScalar(2/clip.dot(q));
    const e=mirror.projectionMatrix.elements;
    e[2]=clip.x; e[6]=clip.y; e[10]=clip.z+1; e[14]=clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    matrix.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
    return true;
}

export function pipeline(renderer,scene,city,u){
    const gl=renderer.getContext();
    const float=!!gl.getExtension('EXT_color_buffer_float');
    if(renderer.capabilities.maxTextureSize<2048||renderer.capabilities.maxTextures<12)
        throw new Error('Insufficient WebGL2 texture limits. Try ?legacy=1.');
    // RGBA16F is linearly filterable in WebGL2. Float32 data tables use nearest only.
    const hdr={type:float?T.HalfFloatType:T.UnsignedByteType};
    const target=(n=1,opts={})=>new T.WebGLRenderTarget(n,n,{...hdr,...opts});
    const depth=()=>target(2048,{depthTexture:new T.DepthTexture(2048,2048,T.UnsignedIntType)});
    const first=depth(),opaque=depth(),main=target();
    // The second pass only retains depth.
    opaque.texture.type=T.UnsignedByteType;
    const mirror=target(1,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
    const light=new T.OrthographicCamera(-200,200,120,-120,.1,2000.1);
    const radius=city.extent.getSize(new T.Vector3()).length()*.5+240;
    const midCamera=light.clone(),farCamera=light.clone();
    const wide=w=>new T.WebGLRenderTarget(w,1024,{depthTexture:new T.DepthTexture(w,1024)});
    const mid=wide(1024),far=wide(2048);
    const solid=shader(u,vertexShader,'out vec4 result;void main(){result=vec4(0.);}',{side:T.DoubleSide,colorWrite:false});
    const reflected=new T.PerspectiveCamera();
    const timer=meter(gl);
    const lights=grid(city,u);
    for(const [key,value] of Object.entries({
        uMidMatrix:new T.Matrix4(),uFarMatrix:new T.Matrix4(),uAltitude:0,uDepthRange:2*radius+199.9,
        uMidDepth:mid.depthTexture,uFarDepth:far.depthTexture,
        uInsideView:false,roomColor:null,roomDepth:null,
        baking:false,blockers:false,uShadow:new T.Matrix4(),uFirst:first.depthTexture,
        uOpaque:opaque.depthTexture,uTransmission:first.texture,uSunEnv:null,uMoonEnv:null,
        uMaxMip:0,uMirror:mirror.texture,uMirrorMatrix:new T.Matrix4(),uMirrorMip:0,reduced:false
    }))u[key]={value};
    const sky=dome(u);
    scene.add(sky);
    const caster=shader(u,vertexShader,transmission,{side:T.DoubleSide});
    const floor=city.floor;
    floor.material.dispose();
    floor.material=shader(u,floorVertex,floorFragment);
    let cubes=bake(renderer,city,u,hdr);
    const ghosts=processionMesh(city.data.procession.routes,u);
    const weather=precipitation(city,u);
    scene.add(ghosts,weather.mesh);
    // Cache each map together with the exact matrix that produced it.
    // Bounded light/pose drift is smaller than the cascade's transition band.
    const cache=new Map();
    function dirty(name,camera,angle,travel){
        let state=cache.get(name);
        const dir=u.uLightDir.value;
        if(state&&state.time===city.time&&state.dir.distanceToSquared(dir)<angle*angle&&
            (!camera||(state.eye.distanceToSquared(camera.position)<travel*travel&&
            state.rotation.angleTo(camera.quaternion)<.025)))return false;
        if(!state){
            state={dir:new T.Vector3(),eye:new T.Vector3(),rotation:new T.Quaternion()};
            cache.set(name,state);
        }
        state.time=city.time;
        state.dir.copy(dir);
        if(camera){state.eye.copy(camera.position);state.rotation.copy(camera.quaternion);}
        return true;
    }
    let initialized=false,mirrorValid=false,skipped=false,average=.016;
    const mirrorEye=new T.Vector3(),mirrorRotation=new T.Quaternion();
    let mirrorTime,mirrorRoom,mirrorPhase,mirrorSelection;
    const counts={frames:0,reflections:0,near:0,mid:0,far:0};
    function stats(){
        const sample={...counts,discardedLampAssignments:lights.overflow,
            crowdedCells:lights.crowded,litCells:lights.lit};
        for(const key in counts)counts[key]=0;
        return sample;
    }
    function restore(){
        cache.clear();
        mirrorValid=false;
        initialized=false;
        for(const cube of cubes)cube.dispose();
        cubes=bake(renderer,city,u,hdr);
    }
    renderer.domElement.addEventListener('webglcontextrestored',restore);
    const levels=Array.from({length:4},()=>[target(1,{depthBuffer:false}),target(1,{depthBuffer:false})]);
    const blurInputs={inputImage:{value:null},axis:{value:new T.Vector2()},extract:{value:false}};
    const composite={mainImage:{value:main.texture},reduced:u.reduced,outline:{value:false}};
    levels.forEach((pair,i)=>composite['b'+i]={value:pair[1].texture});
    const options={depthWrite:false,depthTest:false};
    const blurPass=shader(blurInputs,screen,blur,options);
    const output=shader(composite,screen,final,options);
    const plane=new T.Mesh(new T.PlaneGeometry(2,2),blurPass);
    plane.frustumCulled=false;
    const glass=shader(u,vertexShader,glassFragment,{side:T.BackSide,depthWrite:false});
    const copy=shader(u,screen,copyScene,{depthFunc:T.AlwaysDepth});
    plane.material=copy;
    renderer.compile?.(plane,reflected);
    plane.material=blurPass;
    // Borrow the occupied chunk's exact deformation, LOD and attributes.
    function windows(mesh,drawWindows){
        const material=mesh.material;
        mesh.material=glass;
        try{drawWindows(mesh);}finally{mesh.material=material;}
    }
    if(city.chunks.length)windows(city.chunks[0].mesh,m=>renderer.compile?.(m,reflected));
    // Blend a live, unfurnished view from the same moving camera before bloom.
    const fade=shader({bare:{value:null},light:u.uRoomLight},screen,arrival,
        {...options,transparent:true});
    let resolved=null,bare=null;
    function releaseBare(){
        bare?.dispose();
        bare=null;
        fade.uniforms.bare.value=null;
    }
    function releaseRoom(){
        releaseBare();
        resolved?.dispose();
        resolved=null;
        u.roomColor.value=u.roomDepth.value=null;
    }
    const rect=new T.Vector4();
    renderer.info.autoReset=false;
    function draw(rt,object,camera){
        renderer.setRenderTarget(rt);
        renderer.render(object,camera);
    }
    let aerial=false;
    function resize(){
        mirrorValid=false;
        const {width,height}=renderer.domElement;
        main.setSize(width,height);
        resolved?.setSize(width,height);
        bare?.setSize(width,height);
        levels.forEach((pair,i)=>{
            for(const rt of pair)rt.setSize(Math.max(1,width>>(i+1)),Math.max(1,height>>(i+1)));
        });
        const size=levels[aerial?1:0][0];
        mirror.setSize(size.width,size.height);
        u.uMirrorMip.value=Math.floor(Math.log2(Math.max(mirror.width,mirror.height)));
    }
    function cull(camera,casting=false){
        city.frustum.setFromProjectionMatrix(city.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
        for(const c of city.chunks){
            // View LOD must never change the silhouettes in cached light maps.
            c.mesh.geometry=c.levels[casting?0:+c.near];
            c.mesh.visible=c.mesh.count>0&&city.frustum.intersectsBox(c.bounds);
        }
    }
    function render(camera,room,seconds=0){
        counts.frames++;
        if(seconds>0)average+=.08*(Math.min(seconds,.05)-average);
        renderer.info.reset();
        timer.begin();
        lights.update();
        const previous=renderer.getRenderTarget();
        renderer.getViewport(rect);
        const y=camera.position.y;
        u.uAltitude.value=y;
        if(aerial?y<140:y>190){aerial=!aerial;resize();}
        // Allocate inactive depth attachments too, so every sampler has a valid texture.
        if(!initialized){
            for(const rt of [first,opaque,mid])renderer.setRenderTarget(rt);
            initialized=true;
        }
        city.update(camera);
        ghosts.visible=weather.mesh.visible=false;
        floor.visible=sky.visible=false;
        scene.overrideMaterial=solid;
        // Defer routine cascade updates by at most two frames. Never postpone
        // initial fills, timeline edits, teleports or abrupt light changes.
        let busy=false;
        function refresh(name,eye,angle,travel){
            const old=cache.get(name);
            if(busy&&old&&old.time===city.time&&old.dir.distanceToSquared(u.uLightDir.value)<.0001&&
                (!eye||(old.eye.distanceToSquared(eye.position)<400&&old.rotation.angleTo(eye.quaternion)<.15))&&
                (old.wait??0)<2){
                old.wait=(old.wait??0)+1;
                return false;
            }
            if(old)old.wait=0;
            if(!dirty(name,eye,angle,travel))return false;
            busy=true;
            counts[name]++;
            return true;
        }
        if(refresh('far',null,.0014,0)){
            timer.pass('far');
            fitWide(camera,farCamera,u,radius,false);
            cull(farCamera,true);
            draw(far,scene,farCamera);
        }
        if(y<320&&refresh('mid',camera,.00072,5)){
            timer.pass('mid');
            fitWide(camera,midCamera,u,radius,true);
            cull(midCamera,true);
            draw(mid,scene,midCamera);
        }
        if(y<145&&refresh('near',camera,.00048,3)){
            fit(camera,light,u);
            scene.overrideMaterial=caster;
            cull(light,true);
            timer.pass('glass');
            u.blockers.value=false;
            draw(first,scene,light);
            timer.pass('opaque');
            u.blockers.value=true;
            draw(opaque,scene,light);
        }
        scene.overrideMaterial=null;
        ghosts.visible=sky.visible=true;
        // A cached projection cannot correct parallax from a moving eye.
        // Even a small turn exposes stale pixels at the edge of the mirror.
        skipped=mirrorValid&&!skipped&&(busy||average>.0175)&&
            mirrorTime===city.time&&mirrorRoom===room&&mirrorSelection===u.uSelected.value&&
            Math.abs(mirrorPhase-u.uTwilight.value)<.01&&
            mirrorEye.equals(camera.position)&&mirrorRotation.equals(camera.quaternion);
        if(!skipped){
            timer.pass('mirror');
            mirrorValid=reflectCamera(camera,reflected,u.uMirrorMatrix.value);
            if(mirrorValid){
                mirrorEye.copy(camera.position);
                mirrorRotation.copy(camera.quaternion);
                mirrorTime=city.time;
                mirrorRoom=room;
                mirrorPhase=u.uTwilight.value;
                mirrorSelection=u.uSelected.value;
                cull(reflected,true);
                draw(mirror,scene,reflected);
                counts.reflections++;
            }else u.uMirrorMatrix.value.makeTranslation(0,1e6,0);
        }
        timer.pass('main');
        weather.update();
        floor.visible=true;
        cull(camera);
        if(room){
            resolved??=new T.WebGLRenderTarget(main.width,main.height,{...hdr,
                depthTexture:new T.DepthTexture(main.width,main.height,T.UnsignedIntType)});
            if(u.uRoomLight.value<1){
                bare??=new T.WebGLRenderTarget(main.width,main.height,hdr);
                const id=u.uOccupied.value;
                u.uOccupied.value=-1;
                try{draw(bare,scene,camera);}finally{u.uOccupied.value=id;}
                fade.uniforms.bare.value=bare.texture;
            }else if(bare)releaseBare();
            scene.add(room.group);
            u.uInsideView.value=true;
            try{draw(resolved,scene,camera);}finally{
                u.uInsideView.value=false;
                scene.remove(room.group);
            }
            timer.pass('refraction');
            u.roomColor.value=resolved.texture;
            u.roomDepth.value=resolved.depthTexture;
            plane.material=copy;
            draw(main,plane,camera);
            const clear=renderer.autoClear;
            renderer.autoClear=false;
            try{
                windows(room.record.chunk.mesh,m=>draw(main,m,camera));
                if(bare){
                    plane.material=fade;
                    draw(main,plane,camera);
                }
            }
            finally{renderer.autoClear=clear;}
        }else draw(main,scene,camera);
        timer.pass('bloom');
        plane.material=blurPass;
        let input=main;
        for(const [a,b] of levels){
            blurInputs.extract.value=input===main;
            blurInputs.inputImage.value=input.texture;
            blurInputs.axis.value.set(1/a.width,0);
            draw(a,plane,camera);
            blurInputs.extract.value=false;
            blurInputs.inputImage.value=a.texture;
            blurInputs.axis.value.set(0,1/b.height);
            draw(b,plane,camera);
            input=b;
        }
        timer.pass('display');
        composite.outline.value=!room&&u.uSelected.value>=0;
        plane.material=output;
        renderer.setRenderTarget(previous);
        renderer.setViewport(rect);
        renderer.render(plane,camera);
        return (float?'HDR':'LDR')+' / '+timer.end()+' / crowded light cells '+lights.crowded+'/'+lights.lit;
    }
    return {render,resize,releaseRoom,stats,dispose(){
        releaseRoom();
        fade.dispose();
        glass.dispose();
        copy.dispose();
        renderer.domElement.removeEventListener('webglcontextrestored',restore);
        scene.remove(sky,ghosts,weather.mesh);
        weather.dispose();
        u.uRoutes.value.dispose();
        for(const mesh of [ghosts,weather.mesh]){
            mesh.dispose();
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
        for(const resource of [timer,lights,solid,mid,far,first,opaque,main,mirror,...levels.flat(),...cubes,
            caster,sky.material,sky.geometry,blurPass,output,plane.geometry])resource.dispose();
    }};
}
