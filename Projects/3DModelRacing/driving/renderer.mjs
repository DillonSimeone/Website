import {source} from './shaders.mjs';
import {scenery,carMesh} from './models.mjs';
import {GRID,SIZE,surface,clamp} from './world.mjs';

const levels=[
    // pixel budget, grass range, blades per patch, shadow size
    [230000,22,9,256],[440000,32,16,512],[750000,42,26,768],
    [1200000,52,38,1024],[2100000,64,52,1536],[3600000,78,68,2048]
];
const {sin,cos}=Math;
export async function startRenderer(canvas,onLoss){
    const adapter=await navigator.gpu?.requestAdapter();
    if(!adapter)throw Error('No WebGPU adapter');
    const device=await adapter.requestDevice();
    try{
        device.pushErrorScope('validation');
        const renderer=new Renderer(canvas,device);
        await renderer.build();
        const error=await device.popErrorScope();
        if(error)throw error;
        device.lost.then(info=>{if(info.reason!=='destroyed')onLoss(info.message)});
        return renderer;
    }catch(error){device.destroy();throw error}
}
class Renderer {
    constructor(canvas,d){
        this.canvas=canvas;this.d=d;
        this.format=navigator.gpu.getPreferredCanvasFormat();
        this.ctx=canvas.getContext('webgpu');
        this.ctx.configure({device:d,format:this.format,alphaMode:'opaque'});
        this.data=new Float32Array(164);
        this.instanceData=new Float32Array(4096*12);
        this.frame=0;
    }
    buffer(size,usage,data){
        const b=this.d.createBuffer({size,usage:usage|GPUBufferUsage.COPY_DST});
        if(data)this.d.queue.writeBuffer(b,0,data);
        return b;
    }
    mesh(name,data){
        const vertices=new Float32Array(data);
        this.meshes[name]?.buffer.destroy();
        this.meshes[name]={buffer:this.buffer(vertices.byteLength,GPUBufferUsage.VERTEX,vertices),count:vertices.length/4};
    }
    async build(){
        const d=this.d,B=GPUBufferUsage,S=GPUShaderStage;
        const module=d.createShaderModule({code:source});
        const errors=(await module.getCompilationInfo()).messages.filter(m=>m.type==='error');
        if(errors.length)throw Error(errors.map(m=>m.lineNum+' '+m.message).join('\n'));
        this.meshes={};
        for(const [name,data] of Object.entries({...scenery(),car:carMesh()}))this.mesh(name,data);
        const index=[];
        for(let z=0;z<GRID;z++)for(let x=0;x<GRID;x++){
            const k=z*(GRID+1)+x;index.push(k,k+1,k+GRID+1,k+1,k+GRID+1,k+GRID+2);
        }
        this.index=this.buffer(index.length*2,B.INDEX,new Uint16Array(index));
        this.uniform=this.buffer(this.data.byteLength,B.UNIFORM);
        this.grid=this.buffer(25*4225*4,B.STORAGE);
        this.instances=this.buffer(this.instanceData.byteLength,B.STORAGE);
        const patches=this.buffer(4096*9*32,B.STORAGE);
        this.args=this.buffer(16,B.STORAGE|B.INDIRECT|B.COPY_SRC);
        const layout=(list,visibility)=>d.createBindGroupLayout({
            entries:list.map((item,binding)=>({binding,visibility,...(typeof item==='string'?{buffer:{type:item}}:item)}))
        });
        const common=layout(['uniform','read-only-storage','read-only-storage'],S.VERTEX|S.COMPUTE|S.FRAGMENT);
        const compute=layout(['storage','storage'],S.COMPUTE);
        const grass=layout(['read-only-storage'],S.VERTEX);
        const empty=layout([],S.VERTEX);
        const lights=layout([{texture:{}},{sampler:{}},{texture:{sampleType:'depth'}},{sampler:{type:'comparison'}}],S.FRAGMENT);
        this.lightLayout=lights;
        const group=(layout,...buffers)=>d.createBindGroup({layout,entries:buffers.map((buffer,binding)=>({binding,resource:{buffer}}))});
        this.scene=group(common,this.uniform,this.grid,this.instances);
        this.cull=group(compute,patches,this.args);
        this.grass=group(grass,patches);
        this.blank=group(empty);
        const pipe=(...bindGroupLayouts)=>d.createPipelineLayout({bindGroupLayouts});
        this.compute=await d.createComputePipelineAsync({layout:pipe(common,compute),compute:{module,entryPoint:'cull'}});
        const draw=pipe(common,empty,grass,lights),filter=pipe(common,empty,grass);
        const add={srcFactor:'one',dstFactor:'one'};
        const pipeline=(vertex,fragment,layout=draw)=>{
            const blend=fragment==='absorb'?{color:add,alpha:add}:fragment==='rain'?
                {color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{}}:undefined;
            const buffers=['solid','caster'].includes(vertex)?[{arrayStride:16,attributes:[
                {shaderLocation:0,offset:0,format:'float32x4'}]}]:[];
            return d.createRenderPipelineAsync({layout,vertex:{module,entryPoint:vertex,buffers},
                fragment:fragment?{module,entryPoint:fragment,targets:[{format:fragment==='absorb'?'rgba8unorm':this.format,blend}]}:undefined,
                depthStencil:fragment==='absorb'?undefined:{format:'depth24plus',depthWriteEnabled:fragment!=='rain',
                    depthCompare:fragment==='rain'?'always':'less'}});
        };
        [this.sky,this.ground,this.solid,this.blades,this.transmit,this.shadow,this.rain]=await Promise.all([
            pipeline('sky','atmosphere'),pipeline('ground','land'),pipeline('solid','material'),
            pipeline('grass','leaf'),pipeline('filterLight','absorb',filter),pipeline('caster',null,pipe(common)),pipeline('sky','rain')
        ]);
    }
    targets(level){
        const [budget,,,size]=levels[level],c=this.canvas,d=this.d;
        const w=Math.max(1,c.clientWidth),h=Math.max(1,c.clientHeight);
        const scale=Math.min(Math.sqrt(budget/(w*h)),devicePixelRatio,d.limits.maxTextureDimension2D/Math.max(w,h));
        const x=Math.max(1,Math.round(w*scale)),y=Math.max(1,Math.round(h*scale));
        const texture=(width,height,format)=>d.createTexture({size:[width,height],format,
            usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
        if(!this.depth||x!==c.width||y!==c.height){
            c.width=x;c.height=y;this.depth?.destroy();this.depth=texture(x,y,'depth24plus');
        }
        if(this.sunDepth?.width!==size){
            this.sunDepth?.destroy();this.lightMap?.destroy();
            this.sunDepth=texture(size,size,'depth24plus');
            this.lightMap=texture(size/2,size/2,'rgba8unorm');
            const opts={minFilter:'linear',magFilter:'linear'};
            this.lights=d.createBindGroup({layout:this.lightLayout,entries:[
                this.lightMap.createView(),d.createSampler(opts),this.sunDepth.createView(),d.createSampler({...opts,compare:'less-equal'})
            ].map((resource,binding)=>({resource,binding}))});
        }
    }
    // Static props retain tile-local positions until a tile is recycled. A
    // per-frame update now touches 25 origins and the moving vehicles only.
    cacheWorld(tiles){
        this.tiles=tiles;
        this.lamps=[];
        this.batches=[];
        const groups={pine:[],oak:[],stone:[],lamp:[],loop:[],gate:[]};
        for(const [i,t] of tiles.entries()){
            this.d.queue.writeBuffer(this.grid,i*4225*4,t.grid);
            if(t.stunt===2)groups.loop.push([0,surface(t,0,30),30,1,i]);
            if(t.stunt===3)groups.gate.push([0,surface(t,0,30),30,1,i]);
            for(const prop of t.props){
                groups[prop.type].push([prop.x,prop.y,prop.z,prop.size,i]);
                if(prop.type==='lamp')this.lamps.push({i,prop,d:0});
            }
        }
        let n=0;
        for(const [name,items] of Object.entries(groups)){
            const first=n;
            for(const [x,y,z,size,i] of items){
                this.instanceData.set([x,y,z,size,0,0,0,i+1,1,1,1,0],12*n++);
            }
            if(n>first)this.batches.push([name,first,n-first]);
        }
        this.staticCount=n;
        this.d.queue.writeBuffer(this.instances,0,this.instanceData,0,n*12);
    }
    populate(run,settings){
        const {p,world}=run,data=this.data;
        if(this.tiles!==world.ordered)this.cacheWorld(world.ordered);
        for(let i=0;i<25;i++){
            const t=this.tiles[i];
            data.set([t.i*SIZE-p.x,t.j*SIZE-p.z,t.a,t.b],64+4*i);
        }
        for(const l of this.lamps){
            l.x=data[64+l.i*4]+l.prop.x-1.9;
            l.z=data[65+l.i*4]+l.prop.z;
            l.d=l.x*l.x+l.z*l.z;
        }
        this.lamps.sort((a,b)=>a.d-b.d);
        for(let i=0;i<8;i++){
            const l=this.lamps[i];
            data.set(l?[l.x,l.prop.y+5.9,l.z,0]:[0,-1000,0,0],32+4*i);
        }
        const first=this.staticCount,batches=this.batches.slice();
        let n=first;
        if(!settings.garage)for(const car of run.traffic){
            const color=[[.9,.1,.05],[.1,.31,.9],[.93,.63,.08],[.08,.79,.5]][car.index%4];
            if(car.ready)this.instanceData.set([car.x-p.x,car.y,car.z-p.z,1,car.yaw,car.pitch,0,0,...color,0],12*n++);
        }
        if(n>first)batches.push(['car',first,n-first]);
        batches.push(['player',n,1]);
        this.instanceData.set([0,p.y,0,1,p.yaw,p.pitch,p.roll,0,...settings.color,settings.pattern],12*n++);
        this.d.queue.writeBuffer(this.instances,first*48,this.instanceData,first*12,(n-first)*12);
        return batches;
    }
    render(run,s){
        const d=this.d,p=run.p,level=s.level;
        this.targets(level);
        const [,range,density]=levels[level],a=p.yaw+s.orbit;
        const pitch=s.garage?-.26:clamp(sin(p.pitch)*.46-.22,-.6,.3);
        const portrait=this.canvas.width<this.canvas.height;
        const dist=s.garage?(portrait?7.8:4.8):s.zoom;
        const ex=-sin(a)*dist,ez=-cos(a)*dist;
        const ey=Math.max(p.y+(s.garage?1.98:dist*.29+1.05),run.world.height(p.x+ex,p.z+ez)+1.25);
        const angle=s.clock*Math.PI*2/85+.84,day=clamp(sin(angle)*1.75+.26,0,1);
        const data=this.data;
        data.set([ex,ey,ez,this.canvas.width/this.canvas.height,
            cos(a),0,-sin(a),s.garage?2.05:1.48,
            -sin(a)*sin(pitch),cos(pitch),-cos(a)*sin(pitch),s.clock,
            sin(a)*cos(pitch),sin(pitch),cos(a)*cos(pitch),day,
            cos(angle),Math.max(.45,sin(angle)),.54,0,
            s.rain,s.theme,range,density,...s.color,s.pattern,p.y,
            s.garage&&!portrait?.37:0,s.garage&&portrait?(s.menu?-.52:.43):0,0]);
        const batches=this.populate(run,s);
        d.queue.writeBuffer(this.uniform,0,data);
        d.queue.writeBuffer(this.args,0,new Uint32Array([12*density,0,0,0]));
        const encoder=d.createCommandEncoder();
        const compute=encoder.beginComputePass();
        compute.setPipeline(this.compute);compute.setBindGroup(0,this.scene);compute.setBindGroup(1,this.cull);
        compute.dispatchWorkgroups(9*64);compute.end();
        const depth=t=>({view:t.createView(),depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'});
        const color=t=>({view:t.createView(),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]});
        const objects=pass=>{
            for(const [name,first,count] of batches){
                const mesh=this.meshes[name];pass.setVertexBuffer(0,mesh.buffer);pass.draw(mesh.count,count,0,first);
            }
        };
        const bind=pass=>{
            pass.setBindGroup(0,this.scene);pass.setBindGroup(1,this.blank);pass.setBindGroup(2,this.grass);
        };
        const shadows=encoder.beginRenderPass({colorAttachments:[],depthStencilAttachment:depth(this.sunDepth)});
        shadows.setPipeline(this.shadow);shadows.setBindGroup(0,this.scene);objects(shadows);shadows.end();
        const light=encoder.beginRenderPass({colorAttachments:[color(this.lightMap)]});
        light.setPipeline(this.transmit);bind(light);light.drawIndirect(this.args,0);light.end();
        const main=encoder.beginRenderPass({colorAttachments:[color(this.ctx.getCurrentTexture())],depthStencilAttachment:depth(this.depth)});
        main.setPipeline(this.sky);bind(main);main.setBindGroup(3,this.lights);main.draw(3);
        main.setPipeline(this.ground);main.setIndexBuffer(this.index,'uint16');main.drawIndexed(GRID*GRID*6,25);
        main.setPipeline(this.solid);objects(main);
        main.setPipeline(this.blades);main.drawIndirect(this.args,0);
        if(s.rain>.01){main.setPipeline(this.rain);main.draw(3)}
        main.end();d.queue.submit([encoder.finish()]);
        this.frame++;
    }
    destroy(){this.ctx.unconfigure();this.d.destroy()}
}
