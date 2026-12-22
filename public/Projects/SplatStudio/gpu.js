// Shared layout for sorting and drawing. The original binary stays packed at 28 bytes.
const splatShader = `
struct View { right:vec4f, up:vec4f, forward:vec4f, eye:vec4f }
@group(0) @binding(0) var<uniform> view:View;
@group(0) @binding(1) var<storage,read> data:array<u32>;
fn position(i:u32)->vec3f {
  return bitcast<vec3f>(vec3u(data[i],data[i+1],data[i+2]));
}
`;
const sortShader = splatShader + `
@group(0) @binding(2) var<storage,read_write> order:array<u32>;
@group(0) @binding(3) var<storage,read_write> bins:array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> ranks:array<vec2u>;
@group(0) @binding(5) var<storage,read_write> blocks:array<u32>;
@compute @workgroup_size(256)
fn histogram(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;
  if(i>=arrayLength(&order)){return;}
  let z=dot(position(i*7),view.forward.xyz);
  let k=u32(clamp(32768.-8192.*z,0.,65535.));
  ranks[i]=vec2u(k,atomicAdd(&bins[k],1u));
}
// Exclusive prefix sums within each 256-bin block, then over the block totals.
@compute @workgroup_size(64)
fn prefix(@builtin(global_invocation_id) id:vec3u){
  var sum=0u;
  for(var j=0u;j<256u;j++){
    let k=id.x*256+j;
    let n=atomicLoad(&bins[k]);
    atomicStore(&bins[k],sum);
    sum+=n;
  }
  blocks[id.x]=sum;
}
@compute @workgroup_size(1)
fn totals(){
  var sum=0u;
  for(var j=0u;j<256u;j++){
    let n=blocks[j];
    blocks[j]=sum;
    sum+=n;
  }
}
@compute @workgroup_size(256)
fn scatter(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=arrayLength(&order)){return;}
  let r=ranks[id.x];
  order[blocks[r.x>>8u]+atomicLoad(&bins[r.x])+r.y]=id.x;
}`;
const drawShader = splatShader + `
@group(0) @binding(2) var<storage,read> order:array<u32>;
struct Vertex { @builtin(position) pos:vec4f, @location(0) color:vec4f, @location(1) uv:vec2f }
@vertex fn vs(@builtin(vertex_index) corner:u32,@builtin(instance_index) index:u32)->Vertex {
  let i=7u*order[index];
  let camera=transpose(mat3x3f(view.right.xyz,view.up.xyz,view.forward.xyz));
  let p=camera*(position(i)-view.eye.xyz);
  let size=vec2f(view.right.w,view.up.w);
  let f=view.forward.w;
  var out:Vertex;
  out.pos=vec4f(2.,2.,2.,1.);
  if(p.z<.12){return out;}
  let center=p.xy*f/p.z;
  if(any(abs(center)>size*.5+vec2f(300.))){return out;}
  let a=unpack2x16float(data[i+4]);
  let b=unpack2x16float(data[i+5]);
  let c=unpack2x16float(data[i+6]);
  let cov=mat3x3f(a.x,a.y,b.x,a.y,b.y,c.x,b.x,c.x,c.y);
  let j=mat3x2f(1.,0.,0.,1.,-p.x/p.z,-p.y/p.z)*camera*(.01*f/p.z);
  let s=j*cov*transpose(j);
  let x=sqrt(s[0].x+.3);
  let y=s[0].y/x;
  let z=sqrt(max(.01,s[1].y+.3-y*y));
  out.uv=vec2f(vec2u(corner&1u,corner>>1u))*6.-vec2f(3.);
  out.pos=vec4f((center+mat2x2f(x,y,0.,z)*out.uv)*2./size,0.,1.);
  out.color=unpack4x8unorm(data[i+3]);
  return out;
}
@fragment fn fs(in:Vertex)->@location(0) vec4f {
  let alpha=in.color.a*exp(-.5*dot(in.uv,in.uv));
  if(alpha<.0039){discard;}
  return vec4f(in.color.rgb*alpha,alpha);
}`;

async function startGPU(canvas){
  const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
  if(!adapter)throw Error('No WebGPU adapter');
  const device=await adapter.requestDevice();
  const format=navigator.gpu.getPreferredCanvasFormat();
  const compute=device.createShaderModule({code:sortShader});
  const graphics=device.createShaderModule({code:drawShader});
  const stages=await Promise.all(['histogram','prefix','totals','scatter'].map(entryPoint=>
    device.createComputePipelineAsync({layout:'auto',compute:{module:compute,entryPoint}})));
  const blend={srcFactor:'one',dstFactor:'one-minus-src-alpha'};
  const render=await device.createRenderPipelineAsync({
    layout:'auto',vertex:{module:graphics,entryPoint:'vs'},
    fragment:{module:graphics,entryPoint:'fs',targets:[{format,blend:{color:blend,alpha:blend}}]},
    primitive:{topology:'triangle-strip'}
  });
  const context=canvas.getContext('webgpu');
  context.configure({device,format,alphaMode:'opaque'});
  device.lost.then(info=>recoverGPU(info.message));
  device.onuncapturederror=e=>recoverGPU(e.error);
  return bytes=>{
    const count=bytes.byteLength/28;
    const {STORAGE,COPY_DST,UNIFORM}=GPUBufferUsage;
    const buffer=(size,usage=STORAGE)=>device.createBuffer({size,usage});
    const bins=buffer(65536*4,STORAGE|COPY_DST);
    const buffers=[buffer(64,UNIFORM|COPY_DST),buffer(bytes.byteLength,STORAGE|COPY_DST),
      buffer(count*4),bins,buffer(count*8),buffer(1024)];
    device.queue.writeBuffer(buffers[1],0,bytes);
    const group=(pipeline,bindings)=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:bindings.map(binding=>({binding,resource:{buffer:buffers[binding]}}))});
    const groups=[[0,1,2,3,4],[3,5],[5],[2,3,4,5]].map((ids,i)=>group(stages[i],ids));
    const drawGroup=group(render,[0,1,2]);
    const n=Math.ceil(count/256);
    let yaw0,pitch0;
    return ([x,y,z,yaw,pitch,zoom])=>{
      const [w,h]=resizeStudio(canvas);
      const r=Math.PI/180,s=Math.sin(yaw*r),c=Math.cos(yaw*r),t=Math.sin(pitch*r),u=Math.cos(pitch*r);
      device.queue.writeBuffer(buffers[0],0,new Float32Array([
        c,0,s,w,-s*t,u,c*t,h,s*u,t,-c*u,Math.max(w*.79,h*1.22)*zoom,x,y,z,0]));
      const encoder=device.createCommandEncoder();
      if(yaw!==yaw0||pitch!==pitch0){
        encoder.clearBuffer(bins);
        const pass=encoder.beginComputePass();
        stages.forEach((pipeline,i)=>{
          pass.setPipeline(pipeline);
          pass.setBindGroup(0,groups[i]);
          pass.dispatchWorkgroups([n,4,1,n][i]);
        });
        pass.end();
        yaw0=yaw;pitch0=pitch;
      }
      const pass=encoder.beginRenderPass({colorAttachments:[{view:context.getCurrentTexture().createView(),
        loadOp:'clear',storeOp:'store',clearValue:[.06,.06,.06,1]}]});
      pass.setPipeline(render);
      pass.setBindGroup(0,drawGroup);
      pass.draw(4,count);
      pass.end();
      device.queue.submit([encoder.finish()]);
    };
  };
}
