// Flat triangle lists. Vertex data stores XYZ and a material code.
export function box(out,x,y,z,w,h,d,m){
    const corners=Array.from({length:8},(_,i)=>[
        x+(i&1?w:-w)/2,y+(i&2?h:-h)/2,z+(i&4?d:-d)/2]);
    for(const [a,b,c,e] of [[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]])
        for(const i of [a,b,c,a,c,e])out.push(...corners[i],m);
}
// Loft a symmetric shell through width and height profiles along the chassis.
function shell(out,sections,m){
    let prev;
    for(const [z,width,base,roof,topWidth] of sections){
        const section=[[-width,base,z],[width,base,z],[topWidth,roof,z],[-topWidth,roof,z]];
        if(prev)for(let i=0;i<4;i++){
            const j=(i+1)%4;
            for(const p of [prev[i],prev[j],section[i],section[i],section[j],prev[j]])out.push(...p,m);
        }
        if(!prev||z===sections.at(-1)[0])for(const i of [0,1,2,0,2,3])out.push(...section[i],m);
        prev=section;
    }
}
function wheel(out,x,z,side){
    const point=(a,r,w)=>[x+w*side,.265+Math.sin(a)*r,z+Math.cos(a)*r];
    for(let i=0;i<14;i++){
        const a=i*Math.PI/7,b=a+Math.PI/7;
        for(const [r,s,u,v,m] of [[.265,.265,-.113,.113,1],[.265,.175,.113,.128,1],
            [.175,.06,.128,.13,i%2?4:1],[.06,0,.13,.14,4],[.265,0,-.113,-.113,1]]){
            for(const p of [point(a,r,u),point(a,s,v),point(b,r,u),point(b,r,u),point(b,s,v),point(a,s,v)])out.push(...p,m);
        }
    }
}
export function carMesh(){
    const out=[];
    shell(out,[[-1.44,.66,.13,.48,.65],[-1.05,.72,.12,.56,.66],
        [.52,.71,.12,.47,.62],[1.28,.67,.12,.37,.64],[1.46,.56,.14,.27,.55]],0);
    shell(out,[[-1.08,.57,.49,.54,.53],[-.55,.56,.49,.85,.46],
        [.07,.56,.46,.83,.47],[.74,.54,.43,.47,.51]],1);
    box(out,0,.85,-.25,.94,.044,.67,0);
    box(out,0,.18,-1.45,1.12,.12,.05,1);
    box(out,0,.31,-1.45,.36,.09,.04,4);
    box(out,0,.64,-1.36,1.66,.09,.26,1);
    for(const s of [-1,1]){
        box(out,s*.47,.51,-1.32,.07,.23,.07,1);
        box(out,s*.43,.39,-1.45,.39,.067,.04,2);
        box(out,s*.44,.32,1.39,.32,.082,.08,3);
        box(out,s*.745,.22,0,.055,.14,1.24,1);
        box(out,s*.64,.62,.18,.23,.072,.12,0);
        for(const z of [-.92,.92]){
            wheel(out,s*.665,z,s);
        }
    }
    return new Float32Array(out);
}
export function orient(src,yaw,pitch,roll){
    const mesh=src.slice(),min=[Infinity,Infinity,Infinity],max=min.map(v=>-v);
    const {sin,cos}=Math;
    for(let i=0;i<mesh.length;i+=4){
        let x=src[i],y=src[i+1],z=src[i+2];
        [x,z]=[x*cos(yaw)+z*sin(yaw),z*cos(yaw)-x*sin(yaw)];
        [y,z]=[y*cos(pitch)-z*sin(pitch),z*cos(pitch)+y*sin(pitch)];
        [x,y]=[x*cos(roll)-y*sin(roll),x*sin(roll)+y*cos(roll)];
        mesh[i]=x;mesh[i+1]=y;mesh[i+2]=z;
        for(let j=0;j<3;j++){
            min[j]=Math.min(min[j],mesh[i+j]);max[j]=Math.max(max[j],mesh[i+j]);
        }
    }
    const scale=3/Math.max(...max.map((v,i)=>v-min[i]));
    if(!Number.isFinite(scale)||scale<=0)throw Error('No usable triangles');
    for(let i=0;i<mesh.length;i+=4){
        mesh[i]=(mesh[i]-(max[0]+min[0])/2)*scale;
        mesh[i+1]=(mesh[i+1]-min[1])*scale;
        mesh[i+2]=(mesh[i+2]-(max[2]+min[2])/2)*scale;
    }
    const [w,h,l]=max.map((v,i)=>(v-min[i])*scale);
    const mass=Math.min(7.5,Math.max(.45,w*h*l*1.6));
    return {mesh,w,h,l,mass,top:29+7*l-2*w*h,accel:10+30/(mass+1),turn:1.4+.52*w/(.7+h)};
}
const decode=buf=>new TextDecoder().decode(buf);
function glb(buf,view,add){
    if(view.getUint32(4,true)!==2)throw Error('Requires GLB 2.0');
    const end=20+view.getUint32(12,true);
    const doc=JSON.parse(decode(buf.slice(20,end)));
    if(view.getUint32(end+4,true)!==0x004e4942)throw Error('Missing embedded buffer');
    function reader(index,position){
        const a=doc.accessors[index],v=doc.bufferViews[a.bufferView];
        const size=({5121:1,5123:2,5125:4,5126:4})[a.componentType];
        if(!size||a.sparse||v.buffer!==0||(position?(a.componentType!==5126||a.type!=='VEC3'):
            (a.type!=='SCALAR'||a.componentType===5126)))throw Error('Unsupported GLB accessor');
        const stride=v.byteStride||size*(position?3:1);
        return i=>{
            if(i>=a.count)throw Error('Invalid GLB index');
            const k=end+8+(v.byteOffset||0)+(a.byteOffset||0)+stride*i;
            if(position)return [0,4,8].map(o=>view.getFloat32(k+o,true));
            return size===1?view.getUint8(k):size===2?view.getUint16(k,true):view.getUint32(k,true);
        };
    }
    const seen=new Set();
    function visit(id,parent){
        if(seen.has(id)||seen.size>4096)throw Error('Invalid scene graph');
        seen.add(id);
        const n=doc.nodes[id];
        const [x,y,z,w]=n.rotation||[0,0,0,1];
        const m=n.matrix||[1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0,
            2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0,
            2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0,...(n.translation||[0,0,0]),1];
        function transform(p){
            const [a,b,c]=p.map((v,i)=>v*(n.scale?.[i]??1));
            return parent([0,1,2].map(i=>a*m[i]+b*m[i+4]+c*m[i+8]+m[i+12]));
        }
        if(n.mesh!==undefined)for(const prim of doc.meshes[n.mesh].primitives){
            if((prim.mode??4)!==4)continue;
            const pos=reader(prim.attributes.POSITION,true);
            const idx=prim.indices===undefined?i=>i:reader(prim.indices,false);
            const count=doc.accessors[prim.indices??prim.attributes.POSITION].count;
            for(let i=0;i<count;i++)add(...transform(pos(idx(i))));
        }
        for(const child of n.children||[])visit(child,transform);
    }
    for(const node of doc.scenes[doc.scene??0].nodes)visit(node,p=>p);
}
export function parseModel(buf,name){
    if(buf.byteLength>32000000)throw Error('Choose a file under 32 MB');
    const v=new DataView(buf),out=[];
    function add(x,y,z){
        if(!Number.isFinite(x+y+z))throw Error('Invalid coordinates');
        if(out.length>=6000000)throw Error('Limit 500,000 triangles');
        out.push(x,y,z,0);
    }
    if(/\.glb$/i.test(name)&&v.getUint32(0,true)===0x46546c67)glb(buf,v,add);
    else if(/\.obj$/i.test(name)){
        const points=[];
        for(const line of decode(buf).split('\n')){
            const [op,...args]=line.split('#')[0].trim().split(/\s+/);
            if(op==='v')points.push(args.slice(0,3).map(Number));
            if(op==='f'){
                const face=args.map(k=>{const i=Number(k.split('/')[0]);return points[i<0?points.length+i:i-1]});
                for(let i=2;i<face.length;i++)for(const p of [face[0],face[i-1],face[i]])add(...p);
            }
        }
    }else if(/\.stl$/i.test(name)){
        const count=buf.byteLength>=84?v.getUint32(80,true):0;
        if(count&&84+50*count<=buf.byteLength){
            for(let i=0;i<count;i++)for(let k=96+50*i;k<132+50*i;k+=12)
                add(v.getFloat32(k,true),v.getFloat32(k+4,true),v.getFloat32(k+8,true));
        }else for(const m of decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi))add(+m[1],+m[2],+m[3]);
    }
    if(!out.length||out.length%12)throw Error('Expected STL, OBJ or uncompressed GLB triangles');
    return new Float32Array(out);
}
function cone(out,x,y,z,r,h,m,top=0){
    const p=(a,b)=>[x+Math.cos(a)*b,z+Math.sin(a)*b];
    for(let i=0;i<8;i++){
        const a=i*Math.PI/4,b=a+Math.PI/4;
        for(const [angle,up] of [[a,0],[b,0],[a,1],[b,0],[b,1],[a,1]]){
            const [px,pz]=p(angle,up?top:r);out.push(px,y+h*up,pz,m);
        }
    }
}
export function scenery(){
    const pine=[],oak=[],stone=[],lamp=[],loop=[];
    for(const tree of [pine,oak])cone(tree,0,0,0,.32,4,5,.18);
    for(let i=0;i<4;i++)cone(pine,0,1.4+i*1.5,0,2.4-i*.41,3.5,6);
    for(const [x,z,y] of [[-1,0,3],[1,.4,3.3],[0,-1,3.7],[0,0,4.6]]){
        cone(oak,x,y-1,z,.3,1.6,7,2);cone(oak,x,y+.6,z,2,1.7,7,.5);
    }
    cone(stone,0,0,0,1.35,1.3,8,.71);cone(stone,0,1.3,0,.71,.4,8);
    box(lamp,0,3,0,.12,6,.12,1);box(lamp,-1,6,0,2.1,.12,.12,1);box(lamp,-1.9,5.9,0,.72,.15,.44,3);
    for(let i=0;i<72;i++)for(const [x0,x1,m] of [[-5,5,9],[-5.25,-5,10],[5,5.25,10]]){
        for(const [x,j] of [[x0,i],[x1,i],[x0,i+1],[x0,i+1],[x1,i],[x1,i+1]]){
            const a=j*Math.PI/36;
            loop.push(x,10*(1-Math.cos(a)),10*Math.sin(a),m);
        }
    }
    const gate=[];
    for(const x of [-5,5])box(gate,x,3,0,.24,6,.24,10);
    box(gate,0,6,0,10.25,.26,.28,10);
    for(let i=0;i<10;i++){
        const a=i*Math.PI/5,b=(i+1)*Math.PI/5;
        gate.push(0,4.3,0,3);
        for(const [angle,r] of [[a,i%2?.64:1.4],[b,i%2?1.4:.64]])
            gate.push(Math.sin(angle)*r,4.3+Math.cos(angle)*r,0,3);
    }
    return {pine,oak,stone,lamp,loop,gate};
}
