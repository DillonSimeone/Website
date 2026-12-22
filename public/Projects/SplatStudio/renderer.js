const vertex = `#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D dataTex;
uniform mat3 camera;
uniform vec3 eye;
uniform vec2 size;
uniform float focal;
layout(location=0) in uint id;
out vec4 color;
out vec2 offset;
void main(){
  ivec2 uv=ivec2(int(id%1024u)*2,int(id/1024u));
  uvec4 recordA=texelFetch(dataTex,uv,0);
  vec3 p=camera*(uintBitsToFloat(recordA.xyz)-eye);
  gl_Position=vec4(2.,2.,2.,1.);
  if(p.z<.12) return;
  vec2 center=p.xy*focal/p.z;
  if(any(greaterThan(abs(center),size*.5+300.))) return;
  uvec3 recordB=texelFetch(dataTex,uv+ivec2(1,0),0).xyz;
  vec2 a=unpackHalf2x16(recordB.x), b=unpackHalf2x16(recordB.y), c=unpackHalf2x16(recordB.z);
  mat3 cov=mat3(a.x,a.y,b.x,a.y,b.y,c.x,b.x,c.x,c.y);
  // Project the 3D covariance into screen space, then factor the ellipse.
  mat3x2 J=mat3x2(1.,0.,0.,1.,-p.x/p.z,-p.y/p.z)*camera*(.01*focal/p.z);
  mat2 S=J*cov*transpose(J)+mat2(.3);
  float x=sqrt(S[0].x), y=S[0].y/x;
  float z=sqrt(max(.01,S[1].y-y*y));
  offset=vec2(gl_VertexID&1,gl_VertexID>>1)*6.-3.;
  gl_Position=vec4((center+mat2(x,y,0.,z)*offset)*2./size,0.,1.);
  // GLSL ES 3.00 has no unpackUnorm4x8. Decode little-endian RGBA.
  color=vec4((uvec4(recordA.w)>>uvec4(0,8,16,24))&255u)/255.;
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 offset;
in vec4 color;
out vec4 pixel;
void main(){
  float a=color.a*exp(-.5*dot(offset,offset));
  if(a<.0039) discard;
  pixel=vec4(color.rgb*a,a);
}`;

function resizeStudio(canvas){
  const scale=Math.min(devicePixelRatio,Math.sqrt(3200000/(innerWidth*innerHeight)));
  const w=Math.round(innerWidth*scale),h=Math.round(innerHeight*scale);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  return [w,h];
}
let gpuReady;
function recoverGPU(error){
  if(!gpuReady)return;
  console.warn('Switching to WebGL 2',error);
  gpuReady=null;
  draw=null;
  scenes.clear();
  const replacement=canvas.cloneNode(false);
  canvas.replaceWith(replacement);
  canvas=replacement;
  bindCanvas();
  choose(selected);
}
async function createRenderer(canvas, file) {
  const response=await fetch(file);
  const bytes=await response.arrayBuffer();
  if(!response.ok || !bytes.byteLength || bytes.byteLength%28) throw Error('Incomplete studio capture');
  if(gpuReady===undefined)gpuReady=startGPU(canvas);
  if(gpuReady){
    try{
      const renderer=(await gpuReady)(bytes);
      $('#backend').textContent='WebGPU';
      return renderer;
    }catch(error){
      recoverGPU(error);
      throw error;
    }
  }
  $('#backend').textContent='WebGL 2';
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false});
  if(!gl) throw Error('WebGL 2 unavailable');
  const program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const points=new Float32Array(bytes), words=new Uint32Array(bytes);
  const count=words.length/7, rows=Math.ceil(count/1024);
  const texture=new Uint32Array(rows*2048*4);
  for(let i=0;i<count;i++) for(let j=0;j<7;j++) texture[i*8+j]=words[i*7+j];
  const atlas=gl.createTexture(), vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindTexture(gl.TEXTURE_2D,atlas);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32UI,2048,rows,0,gl.RGBA_INTEGER,gl.UNSIGNED_INT,texture);
  const indices=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,indices);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,0,0);
  gl.vertexAttribDivisor(0,1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(.06,.06,.06,1);
  const uniform=name=>gl.getUniformLocation(program,name);
  const eye=uniform('eye'), camera=uniform('camera'), size=uniform('size'), focal=uniform('focal');
  const order=new Uint32Array(count), depths=new Uint16Array(count), bins=new Uint32Array(65536);
  let lastYaw, lastPitch;
  return ([x,y,z,yaw,pitch,zoom])=>{
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.bindTexture(gl.TEXTURE_2D,atlas);
    const [w,h]=resizeStudio(canvas);
    gl.viewport(0,0,w,h);
    const rad=Math.PI/180;
    const s=Math.sin(yaw*rad),c=Math.cos(yaw*rad),t=Math.sin(pitch*rad),u=Math.cos(pitch*rad);
    const dx=s*u,dy=t,dz=-c*u;
    // Translation adds the same depth to every point. Only turns need a new order.
    if(yaw!==lastYaw||pitch!==lastPitch){
      bins.fill(0);
      for(let i=0,k=0;i<count;i++,k+=7){
        const depth=32768-8192*(points[k]*dx+points[k+1]*dy+points[k+2]*dz);
        depths[i]=Math.max(0,Math.min(65535,depth));
        bins[depths[i]]++;
      }
      let sum=0;
      for(let i=0;i<bins.length;i++){const n=bins[i];bins[i]=sum;sum+=n;}
      for(let i=0;i<count;i++) order[bins[depths[i]]++]=i;
      gl.bindBuffer(gl.ARRAY_BUFFER,indices);
      gl.bufferData(gl.ARRAY_BUFFER,order,gl.DYNAMIC_DRAW);
      lastYaw=yaw;lastPitch=pitch;
    }
    gl.uniformMatrix3fv(camera,false,[c,-s*t,dx,0,u,dy,s,c*t,dz]);
    gl.uniform3f(eye,x,y,z);
    gl.uniform2f(size,w,h);
    gl.uniform1f(focal,Math.max(w*.79,h*1.22)*zoom);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);
    if(gl.getError()!==gl.NO_ERROR) throw Error('Studio rendering failed');
  };
}
