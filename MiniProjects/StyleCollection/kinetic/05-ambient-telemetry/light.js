import {edge} from './world.js'
import {gravelMap} from './gravel.js'
import * as T from 'three'
import {attribute,positionLocal,uniform,texture,vec2,vec3,vec4,uv,screenCoordinate,screenUV,normalize,mix,
  abs,float,clamp,smoothstep,dot,sin,cos,fract,exp,max,length,pow,varying,Fn,Loop} from 'three/tsl'
import {canopy} from './canopy.js'
import {water,level} from './water.js'

// Orthographic light-space occlusion shared by the ground and the mist.
export function sunlight(atlas,surface,camera,state,webgpu){
  const clock=uniform(0),eye=uniform(camera.position),night=uniform(0)
  const forward=uniform(new T.Vector3()),across=uniform(new T.Vector3()),vertical=uniform(new T.Vector3())
  const props={}
  for(const k of ['wind','fog','rays','exposure','warmth','mist','dust'])props[k]=uniform(state[k])
  const detail=attribute('detail','vec4')
  const motion=sin(positionLocal.x.mul(1.53).add(clock.mul(1.64))).add(sin(positionLocal.z.mul(.81).add(clock))).mul(props.wind).mul(detail.w).mul(detail.x.lessThan(-.5).select(0,1))
  const phase=positionLocal.z.mul(3).add(clock.mul(.6))
  const pollen=positionLocal.add(vec3(sin(phase).mul(props.wind),cos(phase.mul(1.4)).mul(.39),sin(phase.mul(.65))))
    .add(normalize(across).mul(detail.y)).add(normalize(vertical).mul(detail.z))
  const animated=detail.x.equal(3).select(pollen,positionLocal.add(vec3(motion,motion.mul(.18),motion.mul(.47))))
  // Preserve the blade and frond silhouettes. Thin out distant ground cover
  // with a screen-door fade instead of changing the scale of the plants.
  const clump=attribute('clump','vec4')
  const distance=length(eye.xz.sub(clump.xz))
  const opacity=varying(clump.w.greaterThan(0).select(
    float(1).sub(smoothstep(clump.w.mul(.8),max(.01,clump.w),distance)),float(1)))
  const point=animated
  const gravel=gravelMap()
  const mat=new T.NodeMaterial()
  mat.side=T.DoubleSide
  mat.positionNode=point
  const p=varying(point),d=varying(detail),col=varying(attribute('pigment','vec3'))
  const {render:cast,visibility:shadow,sun}=canopy(d,atlas,state,clock,props.wind,webgpu)
  const mirrorPass=uniform(0)
  const river=water(camera,eye,clock,sun,surface,mirrorPass)
  mat.fragmentNode=Fn(()=>{
    const threshold=fract(fract(dot(screenCoordinate.xy,vec2(.06711056,.00583715))).mul(52.982))
    opacity.lessThanEqual(threshold).discard()
    mirrorPass.equal(1).and(p.y.lessThan(level)).or(mirrorPass.equal(2).and(p.y.greaterThan(level))).discard()
    const grain=d.x.greaterThan(2.5).and(d.x.lessThan(3.5)),leaf=d.x.greaterThan(.5).and(d.x.lessThan(2.5))
    const coords=d.yz.mul(.49).add(vec2(d.x.sub(1).mul(.5).add(.005),.505))
    const sample=texture(atlas,coords).toVar()
    leaf.and(sample.a.lessThan(.39)).discard()
    // Let the sampler wrap continuous UVs so the mip derivatives stay local.
    const relief=texture(surface,d.yz).toVar()
    const fine=texture(surface,d.yz.mul(vec2(5,4))).toVar()
    // Continuous bark coordinates across separate trunk and fork meshes.
    const wood=texture(surface,vec2(p.x.mul(.74).add(p.z.mul(.51)),p.y.mul(.51))).rgb
    const knots=texture(surface,vec2(p.z.mul(2.7).sub(p.x.mul(1.8)),p.y.mul(1.63))).rgb
    const ridges=wood.r.mul(knots.r.add(.48)).mul(relief.r.mul(.18).add(.91))
    const moss=smoothstep(.52,.72,wood.g.add(knots.g.mul(.2)).sub(smoothstep(.15,3,p.y).mul(.19)))
    const bark=mix(vec3(.92,.71,.54).mul(ridges),vec3(.41,.64,.13).mul(knots.b.add(.12)),moss)
    const soil=relief.b.mul(.82).add(fine.b.mul(.88))
    const cobble=d.x.lessThan(-2.5).and(d.x.greaterThan(-3.5))
    const mineral=texture(gravel,p.xz.add(p.y.mul(.41)).mul(.06)).rgb
    const ground=col.mul(d.x.lessThan(-1.5).select(cobble.select(mineral.mul(.35).add(.73),vec3(soil)),
      d.x.lessThan(-.5).select(bark,leaf.select(sample.rgb,vec3(1)))))
    const gravelUV=p.xz.add(relief.gb.mul(.043))
    const fineStone=texture(gravel,gravelUV.mul(.27)).rgb
    const coarseStone=texture(gravel,vec2(gravelUV.y,gravelUV.x.negate()).mul(.156)).rgb
    const shingle=mix(fineStone,coarseStone,smoothstep(.34,.61,relief.g))
    const silt=vec3(.58,.43,.28).mul(fine.b.mul(.48).add(.61))
    const deposit=mix(shingle,silt,smoothstep(.59,.88,relief.b.add(fine.g.mul(.16))).mul(.82))
    const wet=smoothstep(-.86,-.44,p.y.add(fine.g.mul(.17)))
    const base=mix(ground,deposit.mul(wet.mul(.31).add(.72)),smoothstep(.0,.96,d.x.negate().sub(4)))
    const light=shadow(p,true).mul(.78).add(.045)
    const radius=length(d.yz).div(max(.001,d.w))
    grain.and(p.y.lessThan(level).or(radius.greaterThan(props.dust.mul(.83).mul(sin(p.x.add(clock)).mul(.22).add(.78))))).discard()
    const direct=vec3(1.37,1.07,.55).mul(light)
    const shade=vec3(.17,.34,.45).add(direct)
    const back=max(0,dot(normalize(p.sub(eye)),sun)).pow(4)
    const through=leaf.select(vec3(.47,.39,.08).mul(back).mul(light.add(.055)),vec3(0))
    // Diffuse skylight scattered back up through the shallow water.
    const bounce=vec3(.6,.6,.44).mul(float(1).sub(smoothstep(-1.45,level,p.y)))
    const color=base.mul(shade.add(through).add(bounce)).mul(cobble.select(vec3(.95,.92,.88),vec3(1))).mul(mix(vec3(1),vec3(.11,.18,.33),night))
    return vec4(grain.select(vec3(1,.85,.43).mul(light.add(.48)).mul(float(1.6).sub(radius)),color),length(p.sub(eye)).div(90))
  })()

  const target=new T.RenderTarget(1,1,{type:T.HalfFloatType})
  const post=new T.NodeMaterial()
  post.depthTest=post.depthWrite=false
  post.fragmentNode=Fn(()=>{
    const screen=vec2(screenUV.x,float(1).sub(screenUV.y)).mul(2).sub(1)
    const ray=normalize(forward.add(across.mul(screen.x)).add(vertical.mul(screen.y))).toVar()
    const scene=texture(target.texture,uv()).toVar()
    const depth=scene.a.mul(90).toVar()
    const face=max(0,dot(ray,sun))
    const day=float(1).sub(night)
    const gold=mix(vec3(1,.79,.52),vec3(1,.46,.19),props.warmth)
    const halo=pow(face,11).mul(.27).add(pow(face,200).mul(.8)).add(pow(face,3000).mul(2.8))
    const dawn=mix(vec3(.25,.42,.49),gold,face.pow(8).mul(.56))
    const haze=mix(dawn,vec3(.056,.094,.17),night)
    const low=exp(max(0,eye.y.add(ray.y.mul(depth).mul(.48))).mul(-.42)).mul(props.mist)
    const fog=float(1).sub(exp(depth.mul(props.fog).mul(low.add(1)).negate()))
    const sky=mix(mix(vec3(.98,.73,.57),vec3(.28,.54,.74),clamp(ray.y)),vec3(.008,.017,.06),night)
    const distant=sky.add(gold.mul(halo).mul(day))
    const final=mix(mix(scene.rgb,haze,fog),distant,smoothstep(53,68,depth)).toVar()
    const hash=q=>fract(sin(dot(q,vec2(41.31,289.7))).mul(43758.545))
    const jitter=hash(uv()).toVar()
    const step=depth.min(31).div(16)
    const sum=float(0).toVar()
    Loop(16,({i})=>{
      const range=step.mul(float(i).add(jitter))
      const q=eye.add(ray.mul(range))
      sum.addAssign(shadow(q).mul(exp(range.mul(-.066))))
    })
    final.addAssign(gold.mul(sum).mul(step).mul(props.rays).mul(day).mul(face.pow(6).add(.05)).mul(.032))
    // Only sunlit segments contribute forward scattering in front of solid geometry.
    const litPath=sum.mul(step).mul(.066)
    final.addAssign(gold.mul(day).mul(litPath).mul(pow(face,110)).mul(.47))
    // Pinpricks above the treeline.
    const grid=ray.xz.div(max(.15,ray.y)).mul(125)
    const stars=smoothstep(.95,1,hash(grid.floor())).mul(float(1).sub(smoothstep(0,.145,length(fract(grid).sub(.5)))))
    final.addAssign(vec3(stars.mul(night).mul(smoothstep(70,80,depth))))
    // Fade the whole frame before crossing. Both ends share this mist colour.
    const border=v=>max(abs(v.x),abs(v.z))
    const horizon=smoothstep(edge-7,edge+8,border(eye.add(ray.mul(depth))))
    const veil=smoothstep(edge-10,edge-2,border(eye))
    const mist=mix(vec3(.45,.55,.56),vec3(.73,.68,.58),face.pow(4))
    // Distant woodland fog belongs behind the water. Only the crossing
    // veil itself should cover reflections and the underwater volume.
    final.assign(mix(final,mist,horizon.mul(day)))
    river.compose(final,ray,depth,distant,day,props.rays)
    final.assign(mix(final,mist,veil.mul(day)))
    const vignette=float(1).sub(dot(screen,screen).mul(.143))
    const image=final.mul(vec3(props.warmth.mul(.14).add(1),1,props.warmth.mul(-.15).add(1)))
    const graded=image.mul(props.exposure).mul(vignette)
    const rolloff=max(vec3(0),graded.sub(.73))
    return vec4(graded.sub(rolloff).add(rolloff.div(rolloff.mul(3.1).add(1))).add(jitter.sub(.5).mul(.025)),1)
  })()
  const quad=new T.QuadMesh(post)
  function draw(renderer,scene,time,dark){
    clock.value=time; night.value=dark
    for(const k in props)props[k].value=state[k]
    const h=Math.tan(camera.fov*Math.PI/360)
    camera.getWorldDirection(forward.value)
    across.value.set(h*camera.aspect,0,0).applyQuaternion(camera.quaternion)
    vertical.value.set(0,h,0).applyQuaternion(camera.quaternion)
    cast(renderer,scene)
    river.reflect(renderer,scene)
    renderer.setRenderTarget(target)
    renderer.setClearColor(0,1)
    scene.userData.cullCover(camera)
    renderer.render(scene,camera)
    renderer.setRenderTarget(null)
    quad.render(renderer)
  }
  return {mat,draw,target}
}
