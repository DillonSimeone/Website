// Fixed-shape GMR v4. The offline plan references raw weights in the original
// Q4 file. No ORT session, graph traversal, or per-node bindings at frame time.
function shader(kernel,p,tile){
  const {m,n,k,row,bias,mode}=p
  function make(names,threads,groups,count,body,globals=''){
    const vars=names.map((name,i)=>{
      const [key,type='f32']=name.split(':')
      return `@group(0) @binding(${i}) var<storage,${i===names.length-1?'read_write':'read'}> ${key}:array<${type}>;`
    })
    const source=vars.join('\n')+globals+`
    @compute @workgroup_size(${threads})
    fn main(@builtin(global_invocation_id) gid:vec3u,
            @builtin(local_invocation_index) tid:u32,
            @builtin(workgroup_id) wg:vec3u){
      let id=gid.x;
      ${body}
    }`
    return {source,groups,count}
  }
  if(kernel==='patch')return make(['pixels:u32','weights','bias','pos','tokens','y'],128,326*8,326*1024,`
    if(id<2048u){y[id]=tokens[id];return;}
    let patchId=id/1024u-2u;
    let col=id%1024u;
    let start=(patchId/18u*252u+patchId%18u)*14u*3u;
    var sum=0.0;
    for(var j=0u;j<588u;j++){
      let addr=start+j%196u/14u*756u+j%14u*3u+j/196u;
      let v=f32((pixels[addr/4u]>>((addr%4u)*8u))&255u);
      sum+=v*weights[col*588u+j];
    }
    y[id]=sum+bias[col]+pos[id-2048u];`)
  if(kernel==='prefix')return make(['token','x','y'],128,327*8,327*1024,`
    if(id<1024u){y[id]=token[id];}else{y[id]=x[id-1024u];}`)
  if(kernel==='queries')return make(['centered','second','sq','gain','bias','y'],128,72,9*1024,`
    let r=id/1024u;
    y[id]=centered[id]*inverseSqrt(second[r]-sq[r]+1e-6)*gain[id%1024u]+bias[id%1024u];`)
  if(kernel==='norm')return make(['x:vec4f','gain:vec4f','bias:vec4f','y:vec4f'],256,m,m*1024,`
    let v=x[id];
    stats[tid]=vec2f(dot(v,vec4f(1)),dot(v,v));
    workgroupBarrier();
    for(var d=128u;d>0u;d/=2u){
      if(tid<d){stats[tid]+=stats[tid+d];}
      workgroupBarrier();
    }
    let t=stats[0]/1024.0;
    y[id]=(v-t.x)*inverseSqrt(max(0.0,t.y-t.x*t.x)+1e-6)*gain[tid]+bias[tid];`,
    'var<workgroup> stats:array<vec2f,256>;')
  // One 16x16 workgroup shares 16 queries and 16 keys across 256 scores.
  if(kernel==='scores')return make(['q:vec4f','keys:vec4f','y'],256,16*Math.ceil(m/16)*Math.ceil(n/16),16*m*n,`
    let h=wg.x%16u;
    let tile=wg.x/16u;
    let row=tid/16u;
    let col=tid%16u;
    let r=tile/${Math.ceil(n/16)}u*16u;
    let c=tile%${Math.ceil(n/16)}u*16u;
    qq[tid]=q[(min(r+row,${m-1}u)*16u+h)*16u+col];
    kk[tid]=keys[(min(c+row,${n-1}u)*16u+h)*16u+col];
    workgroupBarrier();
    if(r+row>=${m}u||c+col>=${n}u){return;}
    var v=0.0;
    for(var j=0u;j<16u;j++){v+=dot(qq[row*16u+j],kk[col*16u+j]);}
    y[(h*${m}u+r+row)*${n}u+c+col]=v;`,
    'var<workgroup> qq:array<vec4f,256>;var<workgroup> kk:array<vec4f,256>;')
  if(kernel==='softmax')return make(['x','y'],128,m*16,16*m*n,`
    let offset=wg.x*${n}u;
    var peak=-3.4e38;
    for(var j=tid;j<${n}u;j+=128u){peak=max(peak,x[offset+j]);}
    partial[tid]=peak;
    workgroupBarrier();
    for(var d=64u;d>0u;d/=2u){
      if(tid<d){partial[tid]=max(partial[tid],partial[tid+d]);}
      workgroupBarrier();
    }
    let high=partial[0];
    workgroupBarrier();
    var sum=0.0;
    for(var j=tid;j<${n}u;j+=128u){
      let w=exp(x[offset+j]-high);
      scores[j]=w;
      sum+=w;
    }
    partial[tid]=sum;
    workgroupBarrier();
    for(var d=64u;d>0u;d/=2u){
      if(tid<d){partial[tid]+=partial[tid+d];}
      workgroupBarrier();
    }
    for(var j=tid;j<${n}u;j+=128u){y[offset+j]=scores[j]/partial[0];}`,
    `var<workgroup> scores:array<f32,${n}>;var<workgroup> partial:array<f32,128>;`)
  if(kernel==='weighted')return make(['x','values:vec4f','y:vec4f'],256,16*Math.ceil(m/16),m*1024,`
    let h=wg.x%16u;
    let row=tid/16u;
    let col=tid%16u;
    let r=wg.x/16u*16u+row;
    var result=vec4f(0);
    for(var j=0u;j<${n}u;j+=16u){
      let idx=(h*${m}u+min(r,${m-1}u))*${n}u;
      prob[tid]=select(0.0,x[idx+min(j+col,${n-1}u)],j+col<${n}u);
      vv[tid]=values[(min(j+row,${n-1}u)*16u+h)*16u+col];
      workgroupBarrier();
      for(var i=0u;i<16u;i++){result+=prob[row*16u+i]*vv[i*16u+col];}
      workgroupBarrier();
    }
    if(r<${m}u){y[(r*16u+h)*16u+col]=result;}`,
    'var<workgroup> prob:array<f32,256>;var<workgroup> vv:array<vec4f,256>;')

  if(kernel==='head')return make(['x','weights','bias','y'],64,Math.ceil(n/64),n,`
    if(id>=${n}u){return;}
    var sum=0.0;
    for(var j=0u;j<1024u;j++){sum+=x[${row*1024}u+j]*weights[j*${n}u+id];}
    y[id]=sum+bias[id];`)
  if(kernel!=='q4')throw Error('Unknown GMR kernel')
  const names=['a:vec4f','b:vec4u','scales:vec4f']
  if(bias)names.push('bias:vec4f')
  if(mode==='Add')names.push('skip:vec4f')
  names.push('output:vec4f')
  // Reuse the tuned 32x32 kernel. Fold bias, residual and GELU into its stores.
  let body=tile.slice(tile.indexOf(' let lane'),tile.lastIndexOf('}'))
    .replace(/let q=vec4u.*?;/,'let q=b[(tile*4u+word)*columns+left+tx];')
    .replace(/let factor=vec4f.*?;/,'let factor=scales[tile*columns+left+tx];')
    .replace('local_id.x','tid').replace('global_idx','id')
    .replace('uniforms.output_shape[2]',n/4+'u')
    .replace(/let blocks=.*?;/,'let blocks='+k/32+'u;')
    .replace(/let rows=.*?;/,'let rows='+m+'u;')
    .replace(/output\[(.*?)\]=(s\d);/g,(_,index,acc)=>{
      let v=acc+(bias?'+bias[left+tx]':'')
      if(mode==='Add')v+='+skip['+index+']'
      if(mode==='FastGelu')return `let v=${v};output[${index}]=0.5*v*(1.0+tanh(0.79788456*v*(1.0+0.044715*v*v)));`
      return `output[${index}]=${v};`
    })
  return make(names,64,Math.ceil(m/32)*n/32,m*n,body,tile.slice(0,tile.indexOf('$')))
}

function decode({pose,camera,expression,identity},constants){
  const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
  const unit=v=>{
    const d=Math.sqrt(Math.max(1e-7,v.reduce((s,x)=>s+x*x,0)))
    return v.map(x=>x/d)
  }
  const rotations=new Float32Array(36)
  for(let i=0;i<4;i++){
    const a=unit(pose.slice(i*6,i*6+3))
    const c=unit(cross(a,pose.slice(i*6+3,i*6+6)))
    const b=cross(c,a)
    for(let j=0;j<3;j++)rotations.set([a[j],b[j],c[j]],i*9+j*3)
  }
  const [x,y,v]=camera
  const z=constants[0]/Math.max(1.1920929e-7,Math.max(0,v)+Math.log1p(Math.exp(-Math.abs(v))))
  const translation=new Float32Array([x*constants[1]*z,y*constants[1]*z,z])
  return {rotations,translation,expression,identity}
}

export async function createNative(bytes){
  const [adapter,plan,tile]=await Promise.all([
    navigator.gpu.requestAdapter(),
    fetch('gmr-plan.json').then(r=>r.json()),
    fetch('gmr-tile.wgsl.in').then(r=>r.text())
  ])
  if(!adapter||bytes.length!==plan.bytes)throw Error('GMR model or adapter mismatch')
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  if(Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')!==plan.sha256)
    throw Error('GMR plan requires the pinned Q4 graph')
  const device=await adapter.requestDevice()
  try{
    const U=GPUBufferUsage
    const alloc=(size,usage)=>device.createBuffer({size,usage})
    const rgb=alloc(252*252*3,U.STORAGE|U.COPY_DST)
    const buffers=new Map([['rgb',rgb]])
    const last=new Map(),free=[],pipelines=new Map(),steps=[]
    plan.ops=plan.ops.flatMap(step=>{
      const [op,out,[q,k,v],p]=step
      if(op!=='attention')return [step]
      return [['scores',out+'S',[q,k],p],['softmax',out+'P',[out+'S'],p],['weighted',out,[out+'P',v],p]]
    })
    plan.ops.forEach(([, ,src],i)=>src.forEach(x=>last.set(x,i)))
    device.pushErrorScope('validation')
    // Transpose the packed words once, without changing a single Q4 value.
    // Adjacent invocations load adjacent channels instead of striding by K.
    const layout=new Map()
    for(const [op,,src,p] of plan.ops)if(op==='q4'){
      layout.set(src[1],[p.k/32,p.n,4])
      layout.set(src[2],[p.k/32,p.n,1])
    }
    for(const [name,[offset,size]] of Object.entries(plan.weights)){
      const buffer=device.createBuffer({size,usage:U.STORAGE,mappedAtCreation:true})
      const mapped=buffer.getMappedRange()
      if(layout.has(name)){
        const [blocks,width,words]=layout.get(name)
        const source=new Uint32Array(bytes.slice(offset,offset+size).buffer)
        const dest=new Uint32Array(mapped)
        for(let c=0;c<width;c++){
          for(let i=0;i<blocks*words;i++)dest[i*width+c]=source[c*blocks*words+i]
        }
      }else new Uint8Array(mapped).set(bytes.subarray(offset,offset+size))
      buffer.unmap()
      buffers.set(name,buffer)
    }
    // Fixed lifetimes let us recycle scratch buffers across all 24 blocks.
    for(const [i,[op,out,src,p]] of plan.ops.entries()){
      const key=op+JSON.stringify(p)
      if(!pipelines.has(key)){
        const {source,groups,count}=shader(op,p,tile)
        const module=device.createShaderModule({code:source,label:key})
        const pipeline=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'main'},label:key})
        pipelines.set(key,{pipeline,groups,count})
      }
      const {pipeline,groups,count}=pipelines.get(key)
      const slot=free.findIndex(b=>b.size===count*4)
      const dst=slot<0?alloc(count*4,U.STORAGE|U.COPY_SRC):free.splice(slot,1)[0]
      buffers.set(out,dst)
      const entries=[...src,out].map((name,binding)=>({binding,resource:{buffer:buffers.get(name)}}))
      const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries})
      steps.push({pipeline,bind,groups})
      for(const name of new Set(src)){
        if(last.get(name)===i&&!plan.weights[name]&&name!=='rgb'){
          free.push(buffers.get(name))
          buffers.delete(name)
        }
      }
    }
    const err=await device.popErrorScope()
    if(err)throw Error(err.message)
    const outputs=['pose','camera','identity','expression'].map(name=>[name,buffers.get(name)])
    const read=alloc(outputs.reduce((n,[,b])=>n+b.size,0),U.MAP_READ|U.COPY_DST)
    return {
      release:()=>device.destroy(),
      async predict(input,timings){
        const start=performance.now()
        device.queue.writeBuffer(rgb,0,input)
        const cmd=device.createCommandEncoder()
        const pass=cmd.beginComputePass()
        for(const {pipeline,bind,groups} of steps){
          pass.setPipeline(pipeline)
          pass.setBindGroup(0,bind)
          pass.dispatchWorkgroups(groups)
        }
        pass.end()
        let offset=0
        for(const [,b] of outputs){
          cmd.copyBufferToBuffer(b,0,read,offset,b.size)
          offset+=b.size
        }
        device.queue.submit([cmd.finish()])
        const submitted=performance.now()
        await read.mapAsync(GPUMapMode.READ)
        try{
          const data=new Float32Array(read.getMappedRange())
          const heads={}
          offset=0
          for(const [name,b] of outputs){
            heads[name]=data.slice(offset,offset+b.size/4)
            offset+=b.size/4
          }
          timings['  Encode']=submitted-start
          timings['  GPU wait']=performance.now()-submitted
          const params=decode(heads,plan.camera)
          if(!Object.values(params).every(v=>v.every(Number.isFinite)))throw Error('Nonfinite GMR prediction')
          return params
        }finally{read.unmap()}
      }
    }
  }catch(e){device.destroy();throw e}
}

