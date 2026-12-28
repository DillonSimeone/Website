// Damped Gauss-Newton on the same landmark subset and robust objective as fit.py.
// Columns 0..382 are expressions, 383..394 local joint increments, then camera.
// Column 399 contains the negative residual. Pad 1458 rows to a multiple of 16.
const N=729, D=399, stride=1472
const shader=`
@group(0) @binding(0) var<storage,read> jac: array<f32>;
@group(0) @binding(1) var<storage,read_write> gram: array<f32>;
var<workgroup> a: array<array<f32,16>,16>;
var<workgroup> b: array<array<f32,16>,16>;
@compute @workgroup_size(16,16)
fn main(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_id) l: vec3u,
        @builtin(workgroup_id) block: vec3u) {
  if(block.x>block.y){return;}
  var sum=0.0;
  for(var k=0u;k<1472u;k+=16u){
    a[l.y][l.x]=jac[g.y*1472u+k+l.x];
    b[l.y][l.x]=jac[(block.x*16u+l.y)*1472u+k+l.x];
    workgroupBarrier();
    for(var i=0u;i<16u;i++){sum+=a[l.y][i]*b[l.x][i];}
    workgroupBarrier();
  }
  gram[g.y*400u+g.x]=sum;
}`

async function normalEquations(device){
  const module=device.createShaderModule({code:shader})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}})
  const U=GPUBufferUsage, size=400*400*4
  const jac=device.createBuffer({size:400*stride*4,usage:U.STORAGE|U.COPY_DST})
  const out=device.createBuffer({size,usage:U.STORAGE|U.COPY_SRC})
  const read=device.createBuffer({size,usage:U.COPY_DST|U.MAP_READ})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[jac,out].map((buffer,binding)=>({binding,resource:{buffer}}))})
  return async data=>{
    device.queue.writeBuffer(jac,0,data)
    const cmd=device.createCommandEncoder(), pass=cmd.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0,group)
    pass.dispatchWorkgroups(25,25)
    pass.end()
    cmd.copyBufferToBuffer(out,0,read,0,size)
    device.queue.submit([cmd.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const result=new Float64Array(new Float32Array(read.getMappedRange()))
    read.unmap()
    return result
  }
}

// Cholesky solve of the small regularized system on the CPU.
const penalty=i=>i<383?.025:.08
function solve(m,d){
  const x=new Float64Array(D)
  for(let i=0;i<D;i++){
    const row=i*400
    m[row+i]+=penalty(i)+.002*m[row+i]
    let rhs=m[D*400+i]-penalty(i)*d[i]
    // Four adjacent dot products share the current row. Finish the small
    // triangular tail in order so each subtraction matches scalar Cholesky.
    let j=0
    for(;j+3<i;j+=4){
      const a=j*400, b=a+400, c=b+400, e=c+400
      let p=m[row+j], q=m[row+j+1], r=m[row+j+2], t=m[row+j+3]
      for(let k=0;k<j;k++){
        const v=m[row+k]
        p-=v*m[a+k]
        q-=v*m[b+k]
        r-=v*m[c+k]
        t-=v*m[e+k]
      }
      p/=m[a+j]
      q=(q-p*m[b+j])/m[b+j+1]
      r=(r-p*m[c+j]-q*m[c+j+1])/m[c+j+2]
      t=(t-p*m[e+j]-q*m[e+j+1]-r*m[e+j+2])/m[e+j+3]
      m[row+j]=p
      m[row+j+1]=q
      m[row+j+2]=r
      m[row+j+3]=t
      rhs-=p*x[j]
      rhs-=q*x[j+1]
      rhs-=r*x[j+2]
      rhs-=t*x[j+3]
    }
    for(;j<=i;j++){
      let v=m[row+j]
      for(let k=0;k<j;k++)v-=m[row+k]*m[j*400+k]
      if(i===j)m[row+i]=Math.sqrt(v)
      else{
        m[row+j]=v/m[j*400+j]
        rhs-=m[row+j]*x[j]
      }
    }
    x[i]=rhs/m[row+i]
  }
  for(let i=D-1;i>=0;i--){
    for(let j=i+1;j<D;j++)x[i]-=m[j*400+i]*x[j]
    x[i]/=m[i*400+i]
  }
  return x
}

function blend(dst,basis,values){
  let p=0
  for(const value of values)for(let k=0;k<dst.length;k++)dst[k]+=basis[p++]*value
}
function mul(a,b,cols=3){
  const c=new Float64Array(3*cols)
  for(let i=0;i<3;i++)for(let j=0;j<cols;j++)
    for(let k=0;k<3;k++)c[i*cols+j]+=a[i*3+k]*b[k*cols+j]
  return c
}
function rotate(seed,x,y,z){
  let r=seed
  for(const [axis,t] of [x,y,z].entries()){
    const a=(axis+1)%3,b=(axis+2)%3
    const m=[1,0,0,0,1,0,0,0,1]
    m[a*3+a]=m[b*3+b]=Math.cos(t)
    m[a*3+b]=-Math.sin(t)
    m[b*3+a]=Math.sin(t)
    r=mul(m,r)
  }
  return r
}
export async function makeFitter(device,buffer){
  if(buffer.byteLength!==5911260)throw Error('Missing or incompatible fit.bin')
  const gram=await normalEquations(device)
  let offset=0
  function take(n){
    const part=new Float32Array(buffer,offset,n)
    offset+=n*4
    return part
  }
  const rest=take(12),bones=take(253*12),skin=take(4*N),template=take(3*N)
  const ids=take(253*3*N),expressions=take(383*3*N),correctives=take(36*3*N)
  const jac=new Float32Array(400*stride)
  return async (seed,points,variances,iterations=3,timings={})=>{
    const started=performance.now()
    let gpuMs=0,solveMs=0
    const joints=Float64Array.from(rest),base=Float64Array.from(template)
    blend(joints,bones,seed.identity)
    blend(base,ids,seed.identity)
    blend(base,expressions,seed.expression)
    const precision=Float64Array.from(variances,x=>1/Math.max(4,Math.min(x,4096)))
    const total=precision.reduce((a,b)=>a+b)
    function project(d,bind,uvOnly=false){
      const features=new Float64Array(36),rotations=new Float32Array(36)
      const world=[],shift=[]
      const translation=Float32Array.from(seed.translation,(x,i)=>x+.01*d[395+i])
      const focal=448*Math.exp(.15*d[398])
      for(let j=0;j<4;j++){
        const parent=[-1,0,1,1][j],p=383+3*j
        const r=rotate(seed.rotations.slice(j*9,j*9+9),.05*d[p],.05*d[p+1],.05*d[p+2])
        rotations.set(r,j*9)
        features.set(r,j*9)
        for(let k=0;k<3;k++)features[j*9+k*4]--
        world[j]=j?mul(world[parent],r):r
        const pivot=joints.slice(3*j,3*j+3)
        const center=j?mul(world[parent],pivot,1):pivot
        const local=mul(world[j],pivot,1)
        shift[j]=center.map((x,i)=>x-local[i]+(j?shift[parent][i]:translation[i]))
      }
      const vertices=bind.slice()
      blend(vertices,correctives,features)
      const uv=new Float64Array(N*2),deriv=uvOnly?null:new Float64Array(N*6)
      const r=new Float64Array(9)
      let rms=0,loss=0
      for(let i=0;i<N;i++){
        let x=0,y=0,z=0
        r.fill(0)
        for(let j=0;j<4;j++){
          const w=skin[i*4+j]
          if(!w)continue
          for(let k=0;k<9;k++)r[k]+=w*world[j][k]
          x+=w*shift[j][0]
          y+=w*shift[j][1]
          z+=w*shift[j][2]
        }
        for(let k=0;k<3;k++){
          const v=vertices[i*3+k]
          x+=r[k]*v
          y+=r[3+k]*v
          z+=r[6+k]*v
        }
        z=Math.max(z,.01)
        uv[2*i]=224+focal*x/z
        uv[2*i+1]=224+focal*y/z
        if(uvOnly)continue
        for(let k=0;k<3;k++){
          deriv[6*i+k]=focal/z*(r[k]-x/z*r[6+k])
          deriv[6*i+3+k]=focal/z*(r[3+k]-y/z*r[6+k])
        }
        const sq=(uv[2*i]-points[2*i])**2+(uv[2*i+1]-points[2*i+1])**2
        rms+=precision[i]*sq/total
        loss+=32*precision[i]*(Math.sqrt(1+sq/16)-1)/total
      }
      if(uvOnly)return uv
      for(let i=0;i<D;i++)loss+=penalty(i)*d[i]**2
      return {uv,deriv,rms:Math.sqrt(rms),loss,rotations,translation,focal}
    }
    function evaluate(d){
      const bind=base.slice()
      blend(bind,expressions,d.subarray(0,383))
      return {...project(d,bind),bind}
    }
    let d=new Float64Array(D),cur={...project(d,base),bind:base}
    const before=cur.rms
    for(let iter=0;iter<iterations;iter++){
      const {uv,deriv,bind}=cur
      for(let j=383;j<D;j++){
        const delta=d.slice()
        delta[j]+=.001
        const next=project(delta,bind,true)
        for(let i=0;i<2*N;i++)jac[j*stride+i]=(next[i]-uv[i])*1000
      }
      for(let i=0;i<N;i++){
        const x=points[2*i]-uv[2*i],y=points[2*i+1]-uv[2*i+1]
        const w=Math.sqrt(precision[i]/total/Math.sqrt(1+(x*x+y*y)/16))
        jac[D*stride+2*i]=w*x
        jac[D*stride+2*i+1]=w*y
        for(let k=6*i;k<6*i+6;k++)deriv[k]*=w
        for(let j=383;j<D;j++){
          jac[j*stride+2*i]*=w
          jac[j*stride+2*i+1]*=w
        }
      }
      // Stream each expression basis and Jacobian column contiguously.
      for(let j=0;j<383;j++){
        for(let i=0;i<N;i++){
          const p=3*(j*N+i), k=6*i, t=j*stride+2*i
          const x=expressions[p],y=expressions[p+1],z=expressions[p+2]
          jac[t]=deriv[k]*x+deriv[k+1]*y+deriv[k+2]*z
          jac[t+1]=deriv[k+3]*x+deriv[k+4]*y+deriv[k+5]*z
        }
      }
      const submitted=performance.now()
      const matrix=await gram(jac)
      const returned=performance.now()
      const step=solve(matrix,d)
      gpuMs+=returned-submitted
      solveMs+=performance.now()-returned
      let improved=false
      for(const scale of [1,.5,.25,.125]){
        const trial=d.map((x,i)=>Math.min(4,Math.max(-4,x+scale*step[i])))
        const next=evaluate(trial)
        if(next.loss<cur.loss && next.rms<=cur.rms){
          d=trial
          cur=next
          improved=true
          break
        }
      }
      if(!improved)break
    }
    timings['  Gram']=gpuMs
    timings['  Solve']=solveMs
    timings['  Other']=performance.now()-started-gpuMs-solveMs
    if(!Number.isFinite(cur.rms))throw Error('Invalid fit')
    return {expression:Float32Array.from(seed.expression,(x,i)=>x+d[i]),identity:seed.identity,
      rotations:cur.rotations,translation:cur.translation,focal:cur.focal,rms:[before,cur.rms]}
  }
}
