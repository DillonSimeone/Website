import * as T from 'three';
import {hash,snapshot} from './data.mjs';
import {shader} from './celestial.js';

const axis=new T.Vector3(0,1,0);
const radius=r=>r.width*.41;
const ceiling=r=>Math.min(10,r.scale*.5-.04);
const local=(r,v)=>v.clone().sub(new T.Vector3(r.x,0,r.z)).applyAxisAngle(axis,-r.yaw);
const world=(r,v)=>v.applyAxisAngle(axis,r.yaw).add(new T.Vector3(r.x,0,r.z));
export const portal=(r,distance)=>world(r,new T.Vector3(0,1.62,radius(r)+distance));

export function crossing(city,a,b){
    let first=null;
    for(const r of city.nearSegment(a,b)){
        const p=local(r,a),q=local(r,b),z=radius(r);
        if(p.z<z-1e-7||q.z>=z||q.z>=p.z)continue;
        const t=(p.z-z)/(p.z-q.z);
        if(first&&first.t<=t)continue;
        const hit=p.lerp(q,t);
        if(Math.abs(hit.x)<.9&&hit.y>0&&hit.y<2.45)first={record:r,t};
    }
    return first;
}

export function kind(file){
    if(/^\.(png|gif|jpe?g|webp|avif|svg|bmp|mp4|webm|mov|m4v|mp3|wav|ogg|m4a)$/.test(file.ext))return 'Media';
    if(/^\.(html?|css|s[ac]ss|vue|jsx|tsx|svelte|glsl|frag|vert|wgsl|hlsl)$/.test(file.ext))return 'Observatory';
    if(/^\.(mdx?|txt|rst|pdf|docx?|cfg|conf|ini|toml|jsonc?|ya?ml|xml|env|lock)$/.test(file.ext)||
        /(^|\/)(readme|license|dockerfile|\.gitignore|config)(\.|\/|$)/i.test(file.path))return 'Reliquary';
    return 'Scriptorium';
}

export const propVertex=`
out vec3 color,N,P;
void main(){
    mat4 m=modelMatrix*instanceMatrix;
    P=(m*vec4(position,1.)).xyz;
    N=normalize(transpose(inverse(mat3(m)))*normal);
    color=instanceColor;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`;
export const propFragment=`
in vec3 color,N,P;
uniform float uTime,uTwilight,uRoomLight;
out vec4 result;
void main(){
    vec3 V=normalize(cameraPosition-P);
    vec3 L=normalize(vec3(.3,.8,.4));
    float flicker=.95+.045*sin(9.*uTime+P.x)+.025*sin(17.*uTime+P.z);
    float brush=.94+.06*sin(340.*P.y+sin(27.*P.x));
    vec3 lit=color*(.24+.45*max(0.,dot(N,L))+.14*flicker)*brush;
    lit+=vec3(1.,.64,.3)*pow(max(0.,dot(N,normalize(V+L))),26.)*.85;
    lit+=vec3(.18,.13,.32)*uTwilight*pow(1.-clamp(dot(V,N),0.,1.),3.);
    result=vec4((max(color.r,color.b)>1.?color*flicker:lit)*mix(.08,1.,uRoomLight),1.);
}`;

export function roomCache(renderer,camera,u){
    const shapes=[new T.BoxGeometry(),new T.OctahedronGeometry(.5)];
    const material=shader(u,propVertex,propFragment);
    const batch=i=>{
        const mesh=new T.InstancedMesh(shapes[i],material,i?48:256);
        mesh.count=0;
        mesh.frustumCulled=false;
        mesh.setColorAt(0,new T.Color());
        return mesh;
    };
    const warm=batch(0);
    renderer.compile?.(warm,camera);
    warm.dispose();
    function build(record,file){
        const r=record,d=radius(r),h=ceiling(r),type=kind(file);
        u.uRoomCeiling.value=h;
        let seed=hash(file.path);
        const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
        const group=new T.Group(),meshes=shapes.map((_,i)=>batch(i));
        group.position.set(r.x,0,r.z);
        group.rotation.y=r.yaw;
        group.add(...meshes);
        const obj=new T.Object3D();
        const brass=[.66,.325,.083],steel=[.39,.48,.59],wood=[.106,.046,.066];
        const flame=[3.4,1.05,.19],gem=()=>random()<.5?[1.6,.36,.08]:[.59,.21,1.36];
        function add(color,x,y,z,w,b,l,angle=0,i=0){
            const mesh=meshes[i];
            if(mesh.count>=mesh.instanceMatrix.count)throw Error('Room geometry cap exceeded');
            obj.position.set(x,y,z);
            obj.rotation.z=angle;
            obj.scale.set(w,b,l);
            obj.updateMatrix();
            mesh.setMatrixAt(mesh.count,obj.matrix);
            mesh.setColorAt(mesh.count++,new T.Color(...color));
        }
        const bays=3+Math.floor(4*r.metrics[1]),shelves=2+Math.floor(3*r.metrics[0]);
        add(wood,0,h,0,2*d,.05,2*d);
        add(wood,0,.023,0,2*d,.04,2*d);
        for(const s of [-1,1]){
            add(brass,s*d*.42,.048,0,.025,.01,2*d);
            add(brass,s*.94,1.24,d-.05,.066,2.48,.08);
            for(let j=0;j<bays;j++){
                const z=d*((2*j+1)/bays-1),x=s*d*.84;
                add(brass,x,h*.5,z,.065,h,.075);
                if(type==='Scriptorium'){
                    const rise=Math.min(.24*h,.49*d);
                    add(brass,x*.5,h-rise*.5-.08,z,Math.hypot(x,rise),.09,.1,-Math.atan(rise/x));
                    add(wood,x,.45,z,.23*d,.8,d/bays);
                    add(brass,x,.87,z,.3*d,.065,1.2*d/bays);
                    add(flame,x,.97,z,.095,.14+.07*random(),.095);
                }else if(type==='Reliquary'){
                    for(let k=0;k<shelves;k++){
                        const y=.36+k*(h-.8)/shelves;
                        add(steel,x,y,z,.23*d,.08,1.7*d/bays);
                        add(steel,x,y+.24,z,.14*d,.42,d/bays);
                        add(gem(),x-s*.074*d,y+.24,z,.023,.15,.12);
                    }
                }
            }
            if(type==='Scriptorium'){
                add(brass,s*.79*d,.69*h,0,.32*d,.09,1.8*d);
                add(brass,s*.63*d,.69*h+.39,0,.04,.04,1.8*d);
            }
        }
        if(type==='Observatory'||type==='Media'){
            for(let j=0;j<8+Math.floor(16*r.metrics[0]);j++){
                const x=(j%2?1:-1)*d*(.49+.29*random()),z=(random()-.5)*1.5*d;
                const length=(h-2.45)*random();
                add(brass,x,h-length/2,z,.012,length+.01,.012);
                add(gem(),x,h-length-.19,z,.17,.46,.17,0,1);
            }
        }
        return {record,group,type,enteredAt:u.uTime.value,dispose(){
            this.directory?.dispose();
            group.removeFromParent();
            for(const mesh of meshes)mesh.dispose();
            group.clear();
        }};
    }
    return {build,dispose(){material.dispose();for(const shape of shapes)shape.dispose();}};
}

export function interiors(city,camera,u,cache,release,select,stopZoom=()=>{}){
    let room=null,trip=null,walk=false;
    const state=()=>trip?.mode??(room?'inside':'outside');
    function close(){
        if(!room)return;
        room.dispose();
        room=null;
        u.uOccupied.value=-1;
        release();
    }
    function cancel(){trip=null;}
    function toggle(){
        stopZoom();
        if(trip)return cancel();
        const r=room?.record??city.records[u.uSelected.value];
        if(!r?.state)return;
        const stop=portal(r,room?-.32:1.2);
        const end=portal(r,room?1.2:-radius(r));
        const rotation=new T.Quaternion().setFromAxisAngle(axis,r.yaw);
        trip={mode:room?'leaving':'approaching',r,stop,end,rotation,
            from:camera.position.clone(),start:camera.quaternion.clone(),progress:0};
    }
    function seek(time){
        cancel();
        if(!room)return;
        const r=room.record;
        const next=snapshot(city.data.files[r.id],time,city.data.timeline.mode);
        if(!next||next.lastCommit!==r.state.lastCommit){
            camera.position.copy(portal(r,1.2));
            close();
        }
    }
    function update(previous,dt){
        const eye=camera.position;
        if(trip){
            const t=trip;
            t.progress=Math.min(1,t.progress+dt/1.15);
            const a=T.MathUtils.smoothstep(t.progress,0,.52);
            eye.lerpVectors(t.from,t.stop,a);
            camera.quaternion.slerpQuaternions(t.start,t.rotation,a);
            if(t.progress<=.52)return;
            previous.copy(t.stop);
            eye.lerp(t.end,T.MathUtils.smoothstep(t.progress,.52,1));
            if(t.progress===1)cancel();
        }
        if(walk)eye.y=1.62;
        if(!room){
            const hit=crossing(city,previous,eye);
            if(!hit)return;
            const r=hit.record;
            room=cache.build(r,city.data.files[r.id]);
            u.uOccupied.value=r.id;
            select(r.id);
        }
        const r=room.record,p=local(r,eye),d=radius(r);
        const door=Math.abs(p.x)<.9&&p.y<2.45;
        if(p.z>d+.055){
            const origin=local(r,previous);
            const cut=origin.lerp(p,T.MathUtils.clamp((d-origin.z)/Math.max(1e-7,p.z-origin.z),0,1));
            if(Math.abs(cut.x)<.9&&cut.y>0&&cut.y<2.45){close();return;}
        }
        p.x=T.MathUtils.clamp(p.x,.14-d,d-.14);
        p.y=T.MathUtils.clamp(p.y,.3,ceiling(r)-.13);
        p.z=T.MathUtils.clamp(p.z,.14-d,door?d+.055:d-.14);
        eye.copy(world(r,p));
    }
    function leave(){
        cancel();
        if(room)camera.position.copy(portal(room.record,1.2));
        close();
    }
    return {get room(){return room;},get walk(){return walk;},state,toggle,cancel,seek,update,leave,
        change(id){
            stopZoom();
            if(trip?.r.id!==id)cancel();
            if(room&&id!==null&&id!==room.record.id)leave();
        },
        toggleWalk(){stopZoom();cancel();walk=!walk;if(walk)camera.position.y=1.62;},
        dispose(){cancel();close();cache.dispose();}};
}
