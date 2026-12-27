// Brush cells stay anchored in photograph coordinates as the camera moves.
function panePainter(images){
  const surface=document.createElement('canvas')
  const gl=surface.getContext('webgl2',{alpha:false,antialias:false})
  if(!gl)return null
  const program=gl.createProgram()
  function shader(type,source){
    const s=gl.createShader(type)
    gl.shaderSource(s,source)
    gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(program,s)
  }
  shader(gl.VERTEX_SHADER,`#version 300 es
    out vec2 uv;
    void main(){
      vec2 p=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
      uv=vec2(p.x,1.-p.y);
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`)
  shader(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    in vec2 uv;
    out vec4 color;
    uniform sampler2D imageMap;
    uniform vec3 state;
    float hash(vec2 p){
      vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
      a+=dot(a,a.yzx+33.33);
      return fract((a.x+a.y)*a.z);
    }
    float lightness(vec3 c){return dot(c,vec3(.24,.65,.11));}
    void main(){
      vec2 size=vec2(1672.,941.);
      vec2 pixel=floor(uv*size*.5)*2.+1.;
      float forest=state.y;
      float pane=step(290.,pixel.x)*step(pixel.x,1396.)*step(80.,pixel.y)*step(pixel.y,697.);
      float leaves=max(forest,pane);
      // Approximate depth masks for the trunk, undergrowth and far canopy.
      float nearLayer=max(1.-smoothstep(.11,.26,uv.x),smoothstep(.48,.84,uv.y));
      float depth=mix(.2,nearLayer,forest);
      pixel+=forest*state.z*vec2(13.,24.)*(depth-.4);
      vec2 stepUV=vec2(5.)/size;
      vec2 p=pixel/size;
      float gx=lightness(texture(imageMap,p+vec2(stepUV.x,0)).rgb-texture(imageMap,p-vec2(stepUV.x,0)).rgb);
      float gy=lightness(texture(imageMap,p+vec2(0,stepUV.y)).rgb-texture(imageMap,p-vec2(0,stepUV.y)).rgb);
      vec2 tangent=normalize(vec2(-gy,gx)+vec2(.0001,.0002));
      float grain=hash(pixel);
      float stroke=mix(3.,6.-depth*2.,leaves);
      vec2 cell=floor(pixel/stroke);
      vec2 q=(cell+.5)*stroke+tangent*(grain-.5)*stroke;
      vec3 a=texture(imageMap,q/size).rgb;
      vec3 b=texture(imageMap,(q+tangent*stroke*.78)/size).rgb;
      vec3 base=texture(imageMap,p).rgb;
      vec3 c=mix(mix(a,b,.38),base,.34+.42*smoothstep(.13,.5,length(vec2(gx,gy))));
      c=(c-.25)*1.08+.25;
      c=mix(vec3(lightness(c)),c,1.13);
      c+=vec3(-.012,.02,.046)*(1.-lightness(c));
      c=floor(c*24.+grain*.68+hash(cell)*.32)/24.;
      float sun=exp(-18.*abs(uv.x+.44*uv.y-mix(.73,.91,forest)));
      c+=leaves*sun*vec3(.094,.071,.033)*(.8+.2*sin(state.x*.8));
      float gleam=pow(max(0.,sin(state.x*2.+hash(cell)*60.)),16.);
      c+=leaves*gleam*smoothstep(.62,.97,lightness(base))*vec3(.24,.19,.11);
      color=vec4(c,1.);
    }`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  surface.width=836
  surface.height=471
  gl.viewport(0,0,836,471)
  gl.useProgram(program)
  const state=gl.getUniformLocation(program,'state')
  const textures=images.slice(0,2).map(img=>{
    const tex=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img)
    for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    return tex
  })
  return (i,time,flight)=>{
    gl.bindTexture(gl.TEXTURE_2D,textures[i])
    gl.uniform3f(state,time,i,flight)
    gl.drawArrays(gl.TRIANGLES,0,3)
    return surface
  }
}
