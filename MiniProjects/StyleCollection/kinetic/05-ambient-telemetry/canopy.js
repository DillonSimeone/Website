import * as T from 'three'
import {positionLocal,varying,uniform,texture,vec2,vec4,dot,smoothstep,mix,float,Fn,sin,cos,min} from 'three/tsl'

// One forest-wide depth map, independent of the view and streaming ground cover.
export function canopy(d,atlas,state,clock,wind,webgpu){
  const size=webgpu?4096:3072,span=192
  const makeTarget=()=>new T.RenderTarget(size,size,{type:T.HalfFloatType,
    format:webgpu?T.RGFormat:T.RedFormat,depthBuffer:!webgpu,
    minFilter:T.NearestFilter,magFilter:T.NearestFilter})
  const target=makeTarget(),foliage=webgpu?target:makeTarget()
  const layer=uniform(0)
  const sun=uniform(new T.Vector3()),right=uniform(new T.Vector3()),up=uniform(new T.Vector3())
  let bakedKey
  const light=new T.OrthographicCamera(-span/2,span/2,span/2,-span/2,.1,240)
  light.layers.set(1)
  const caster=new T.NodeMaterial()
  // MAX stores the nearest light-space depth separately for timber and foliage.
  // No depth test: a leaf in front of wood must never erase the wood behind it.
  caster.side=T.DoubleSide
  if(webgpu){
    caster.depthTest=caster.depthWrite=false
    caster.blending=T.CustomBlending
    caster.blendEquation=T.MaxEquation
    caster.blendSrc=caster.blendDst=T.OneFactor
  }
  const p=varying(positionLocal)
  caster.fragmentNode=Fn(()=>{
    const leaf=d.x.greaterThan(-.5)
    const alpha=texture(atlas,d.yz.mul(.49).add(vec2(.005,.505))).a
    d.x.greaterThan(.5).and(alpha.lessThan(.77)).discard()
    const depth=dot(p,sun).add(110)
    // WebGL uses a depth-tested pass per layer to avoid float MAX blending.
    if(!webgpu){
      leaf.select(1,0).notEqual(layer).discard()
      return vec4(depth,0,0,1)
    }
    return vec4(leaf.select(0,depth),leaf.select(depth,0),0,1)
  })()
  function visibility(q,soft=false){
    const v=q.toVar()
    const xy=vec2(dot(v,right),dot(v,up).negate()).div(span).add(.5).toVar()
    const z=dot(v,sun).add(110)
    // Drift in the plane perpendicular to the sun, shared by receivers and shafts.
    const a=xy.x.mul(span),b=xy.y.mul(span)
    const gust=sin(a.mul(.61).add(b.mul(.4)).add(clock.mul(1.23)))
    const sway=vec2(gust.add(sin(b.mul(1.7).sub(clock.mul(.94))).mul(.48)),
      cos(a.mul(1.28).add(clock.mul(.88))).mul(.68).add(gust.mul(.32)))
      .mul(wind).mul(.137/span).toVar()
    function sample(dx,dy){
      const tap=xy.add(vec2(dx/size,dy/size))
      const timber=texture(target.texture,tap).level(0).r.sub(z)
      const leafDepth=texture(foliage.texture,tap.add(sway)).level(0)
      const leaves=(webgpu?leafDepth.g:leafDepth.r).sub(z)
      const woodLight=mix(float(1),float(.025),smoothstep(.035,.18,timber))
      const filtered=mix(float(1),smoothstep(19,50,leaves).mul(.19).add(.205),smoothstep(.035,.18,leaves))
      return min(woodLight,filtered)
    }
    if(!soft)return sample(0,0)
    return sample(-.5,-.5).add(sample(.5,-.5)).add(sample(-.5,.5)).add(sample(.5,.5)).mul(.25)
  }
  function render(renderer,scene){
    const elevation=state.travelSun??state.elevation
    const key=state.azimuth+','+elevation
    if(bakedKey===key)return
    const az=state.azimuth*Math.PI/180,el=elevation*Math.PI/180
    const s=sun.value.set(Math.sin(az)*Math.cos(el),Math.sin(el),-Math.cos(az)*Math.cos(el))
    const r=right.value.set(-Math.cos(az),0,-Math.sin(az))
    const u=up.value.crossVectors(s,r)
    light.position.copy(s).multiplyScalar(120)
    light.up.copy(u)
    light.lookAt(0,0,0)
    scene.overrideMaterial=caster
    layer.value=0
    renderer.setRenderTarget(target)
    renderer.setClearColor(0,1)
    renderer.render(scene,light)
    if(!webgpu){
      layer.value=1
      renderer.setRenderTarget(foliage)
      renderer.render(scene,light)
    }
    scene.overrideMaterial=null
    bakedKey=key
  }
  return {render,visibility,sun}
}