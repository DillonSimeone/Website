import * as T from 'three';
import {snapshot} from './data.mjs';
import {cathedral, forms, deform, fields, vertexShader, fragmentShader} from './tower.js';

const log = (x,max) => Math.min(1,Math.log1p(x)/Math.log1p(max));
const cell = x => Math.floor(x/12);
const key = (x,z) => x+','+z;
const recency = (state,time) => state.lastCommit==null ? -1 :
    2**(-Math.max(0,time-state.lastCommit)/7776000);

// Catalog-level assignment keeps each ID in one spatial batch throughout history.
function archetype(file){
    if(file.size<1024)return 0;
    const roll=file.seed%100;
    if(file.size>=64000||file.centrality>=.95)return roll<45?4:roll<72?3:2;
    return roll<15?0:roll<53?1:roll<77?2:3;
}

function attributes(file, state, time, density, limit, form) {
    const bytes = log(state.size,1e7);
    const lines = log(state.lines ?? state.size/50,20000);
    const churn = log(state.churn,10000);
    const seed=file.seed;
    const variation=(seed>>>8&255)/255;
    const mass=T.MathUtils.clamp(Math.log2(Math.max(1024,state.size)/1024)/8,0,1);
    const landmark=limit>10;
    const width=limit*(landmark?.89+.09*mass:.58+.31*mass+.1*variation);
    const height=landmark?42+.73*limit+11*mass+4*variation:state.size<1024?5.2+1.8*variation:
        7+mass*(17+6*density+4*variation)+3*lines+2*density+2*file.centrality;
    const pitch=[.12,.64,.62,.45,.52][form]+(seed>>>16&15)/40;
    const taper=(seed>>>20&15)*.014;
    const flare=(seed>>>24&15)*.003;
    const spire=form===4?.56+.44*variation:form===3&&variation>.62?.55+.4*variation:0;
    const peak=Math.max(.68+.14*pitch,.68+.32*spire);
    const scale=height/peak;
    const type = file.centrality >= .95 ? 1 :
        /^\.(html?|css|scss|vue|tsx|jsx|svelte|png|gif|webp|jpe?g|svg|avif|mp4|webm|mov|glsl|vert|frag|wgsl)$/.test(file.ext) ? 3 :
        /^\.(ini|cfg|toml|json|ya?ml|sh|bat|ps1|ino|h|cpp|tf)$/.test(file.ext) ||
        /(^|\/)(infra|firmware|config|dockerfile|\.github)(\/|$)/i.test(file.path) ? 2 : 0;
    const pattern = type===2 ? 3 : (file.seed%4+type+Math.floor(4*churn))%4;
    return {width,height,scale, values:{
        aShapeParams:[pitch,taper,flare,spire],
        aFileID:file.id, aMaterialType:type, aPatternID:pattern,
        aCommitRecency:recency(state,time),
        aCentrality:Math.round(file.centrality*65535),
        aFileMetrics:[bytes,lines,churn,file.seed/4294967296]
    }};
}

// Accumulate pending ranges until Three uploads them, including offscreen changes.
function write(attr,index,values) {
    const start = index*attr.itemSize;
    if (values.every((v,i)=>attr.array[start+i]===Math.fround(v))) return;
    attr.array.set(values,start);
    attr.needsUpdate=true;
    const last = attr.updateRanges.at(-1);
    if (last && last.start<=start && last.start+last.count>=start+values.length) return;
    if (last && last.start+last.count===start) last.count+=values.length;
    else attr.addUpdateRange(start,values.length);
    if (attr.updateRanges.length>256) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0,attr.array.length);
    }
}

function batch(ids,bases,material) {
    const attrs = {};
    for (const [name,[Type,n,normalized]] of Object.entries(fields))
        attrs[name]=new T.InstancedBufferAttribute(new Type(ids.length*n),n,normalized).setUsage(T.DynamicDrawUsage);
    const levels=bases.map(base=>{
        const g=new T.BufferGeometry();
        g.setIndex(base.index);
        for (const [name,attr] of Object.entries({...base.attributes,...attrs})) g.setAttribute(name,attr);
        g.boundingSphere=base.boundingSphere;
        g.boundingBox=base.boundingBox;
        return g;
    });
    const mesh=new T.InstancedMesh(levels[0],material,ids.length);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    // Initial bufferData uploads the full array without consuming updateRanges.
    for(const attr of [mesh.instanceMatrix,...Object.values(attrs)])
        attr.onUpload(()=>attr.clearUpdateRanges());
    mesh.frustumCulled=false;
    return {ids,attrs,levels,mesh,near:false,bounds:new T.Box3(),active:new Uint32Array(ids.length)};
}

export class City {
    constructor(data,uniforms) {
        this.data=data;
        this.group=new T.Group();
        this.material=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,glslVersion:T.GLSL3,side:T.DoubleSide});
        this.bases=forms.map((_,form)=>[cathedral(false,form),cathedral(true,form)]);
        this.scratch=new Map();
        for(const base of this.bases.flat())this.scratch.set(base,base.clone());
        this.grid=new Map();
        this.records=[];
        this.extent=new T.Box3();
        this.frustum=new T.Frustum();
        this.projection=new T.Matrix4();
        this.matrix=new T.Matrix4();
        this.point=new T.Vector3();
        this.probe=new T.Mesh(this.bases[0][0],this.material);
        const {lots,streets}=data;
        for (let i=0;i<streets.length;i+=2)
            this.extent.expandByPoint(this.point.set(streets[i],0,streets[i+1]));
        this.avenue=0;
        const span=this.extent.getSize(new T.Vector3());
        this.floor=new T.Mesh(new T.PlaneGeometry(span.x+240,span.z+240),new T.MeshBasicMaterial({color:0x15151e}));
        this.floor.rotation.x=-Math.PI/2;
        this.group.add(this.floor);
        for (const [,ids] of data.districts) for (const id of ids) {
            const [x,z,yaw,limit]=lots.subarray(id*4,id*4+4);
            const [streetX,streetZ]=data.approaches.subarray(id*2,id*2+2);
            const span=Math.abs(Math.cos(yaw))+Math.abs(Math.sin(yaw));
            const form=limit>10?4:archetype(data.files[id]);
            this.records[id]={id,x,z,yaw,limit,streetX,streetZ,span,form,density:log(ids.length,300)};
            for(let u=cell(x-limit*span/2);u<=cell(x+limit*span/2);u++)
                for(let v=cell(z-limit*span/2);v<=cell(z+limit*span/2);v++){
                    const k=key(u,v);
                    if(!this.grid.has(k)) this.grid.set(k,[]);
                    this.grid.get(k).push(id);
                }
        }
        this.chunks=[];
        // Median splits keep even narrow edge districts in full batches.
        const split=ids=>{
            if(ids.length>256){
                const span=axis=>{
                    let lo=Infinity,hi=-Infinity;
                    for(const id of ids){
                        const p=this.records[id][axis];
                        lo=Math.min(lo,p);
                        hi=Math.max(hi,p);
                    }
                    return hi-lo;
                };
                const axis=span('x')>span('z')?'x':'z';
                ids.sort((a,b)=>this.records[a][axis]-this.records[b][axis]);
                split(ids.slice(0,ids.length>>1));
                split(ids.slice(ids.length>>1));
                return;
            }
            const chunk=batch(ids,this.bases[this.records[ids[0]].form],this.material);
            this.chunks.push(chunk);
            this.group.add(chunk.mesh);
            for(const id of ids) this.records[id].chunk=chunk;
        };
        for(let form=0;form<forms.length;form++){
            const ids=this.records.filter(r=>r.form===form).map(r=>r.id);
            if(ids.length)split(ids);
        }
        this.seek(data.timeline.asOf);
    }

    *nearSegment(a,b){
        const seen=new Set();
        for(let x=cell(Math.min(a.x,b.x));x<=cell(Math.max(a.x,b.x));x++)
            for(let z=cell(Math.min(a.z,b.z));z<=cell(Math.max(a.z,b.z));z++)
                for(const id of this.grid.get(key(x,z))??[]){
                    if(seen.has(id))continue;
                    seen.add(id);
                    if(this.records[id].state)yield this.records[id];
                }
    }

    seek(time) {
        if(time===this.time) return;
        this.time=time;
        this.total=0;
        this.extent.max.y=0;
        for(const c of this.chunks){
            c.bounds.makeEmpty();
            let slot=0;
            for(const id of c.ids){
                const r=this.records[id], file=this.data.files[id];
                const prev=r.state;
                r.state=snapshot(file,time,this.data.timeline.mode);
                if(!r.state) {
                    r.slot=-1;
                    continue;
                }
                const {x,z,yaw,limit,density}=r;
                // For a fixed file, only an event boundary can change its metrics.
                if(r.slot===slot && prev.lastCommit===r.state.lastCommit){
                    write(c.attrs.aCommitRecency,slot,[recency(r.state,time)]);
                } else {
                    const {width,height,scale,values}=attributes(file,r.state,time,density,limit,r.form);
                    r.scale=scale;
                    r.shape=values.aShapeParams;
                    r.metrics=values.aFileMetrics;
                    r.type=values.aMaterialType;
                    r.width=width;
                    r.height=height;
                    this.matrix.makeRotationY(yaw).scale(this.point.set(width,scale,width)).setPosition(x,0,z);
                    write(c.mesh.instanceMatrix,slot,this.matrix.elements);
                    for(const [name,value] of Object.entries(values))
                        write(c.attrs[name],slot,Array.isArray(value)?value:[value]);
                }
                const {width,height}=r;
                r.slot=slot;
                c.active[slot]=id;
                c.bounds.expandByPoint(this.point.set(x-width*r.span/2,0,z-width*r.span/2));
                c.bounds.expandByPoint(this.point.set(x+width*r.span/2,height,z+width*r.span/2));
                this.extent.max.y=Math.max(this.extent.max.y,height);
                slot++;
            }
            c.mesh.count=slot;
            this.total+=slot;
        }
    }

    startView(camera) {
        // Keep the initial sightline over the central avenue on every snapshot.
        const span=this.extent.max.x-this.extent.min.x;
        camera.position.set(-Math.min(96,span*.25),12,this.avenue);
        camera.lookAt(55,5,this.avenue);
    }

    update(camera) {
        camera.updateMatrixWorld();
        this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
        this.visible=this.draws=0;
        for(const c of this.chunks){
            c.mesh.visible=c.mesh.count>0 && this.frustum.intersectsBox(c.bounds);
            if(!c.mesh.visible) continue;
            c.near=c.bounds.distanceToPoint(camera.position)<(c.near?125:95);
            c.mesh.geometry=c.levels[+c.near];
            this.visible+=c.mesh.count;
            this.draws++;
        }
    }

    pick(caster) {
        const {ray}=caster, d=ray.direction, o=ray.origin;
        const start=this.extent.containsPoint(o)?o:ray.intersectBox(this.extent,new T.Vector3());
        if(!start) return null;
        let x=cell(start.x),z=cell(start.z),best=null,end=caster.far;
        const next=(i,v,s)=>s===0?Infinity:((i+(s>0?1:0))*12-v)/s;
        const seen=new Set(), hits=[];
        // Traverse cells front to back. Mesh.raycast tests the transformed local
        // bounds and exact indexed faces, including roof, ribs and open portal.
        while(x>=cell(this.extent.min.x)&&x<=cell(this.extent.max.x)&&
              z>=cell(this.extent.min.z)&&z<=cell(this.extent.max.z)){
            for(const id of this.grid.get(key(x,z))??[]){
                const {chunk:c,slot}=this.records[id];
                if(slot<0||seen.has(id)||!c.mesh.visible) continue;
                seen.add(id);
                c.mesh.getMatrixAt(slot,this.probe.matrixWorld);
                const r=this.records[id];
                const base=this.bases[r.form][Number(c.mesh.geometry===c.levels[1])];
                this.probe.geometry=deform(base,this.scratch.get(base),r.width,r.scale,r.shape);
                hits.length=0;
                this.probe.raycast(caster,hits);
                for(const hit of hits) if(hit.distance<end && hit.point.y>=0){
                    end=hit.distance;
                    best=c.active[slot];
                }
            }
            const tx=next(x,o.x,d.x),tz=next(z,o.z,d.z);
            if(Math.min(tx,tz)>=end) break;
            if(tx<tz) x+=Math.sign(d.x);
            else z+=Math.sign(d.z);
        }
        return best;
    }

    dispose() {
        this.group.removeFromParent();
        for(const c of this.chunks){
            c.mesh.dispose();
            c.levels.forEach(g=>g.dispose());
        }
        this.bases.flat().forEach(g=>g.dispose());
        for(const g of this.scratch.values())g.dispose();
        this.material.dispose();
        this.floor.geometry.dispose();
        this.floor.material.dispose();
    }
}
