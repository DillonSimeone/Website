import * as T from 'three'
import {float,vec2,vec3,texture,uv,mix,dot,length,abs,sin,cos,max,exp,clamp,
  smoothstep,pow,round,normalize,If,Loop} from 'three/tsl'
import {bank} from './world.js'

export const level=-.84
const channel=z=>sin(z.mul(.088)).mul(6).add(cos(z.mul(.21)).mul(2)).add(30)
const lateral=q=>{
  const a=q.x.sub(channel(q.z))
  return a.sub(round(a.div(112)).mul(112))
}

export function water(camera,eye,clock,sun,surface,mirrorPass){
  const reflected=camera.clone()
  const target=new T.RenderTarget(1,1,{type:T.HalfFloatType})
  function reflect(renderer,scene){
    if(bank(eye.value.x,eye.value.z)>54)return
    const canvas=renderer.domElement
    target.setSize(Math.ceil(canvas.width*.55),Math.ceil(canvas.height*.55))
    reflected.copy(camera)
    reflected.position.y=2*level-camera.position.y
    reflected.rotation.x=-camera.rotation.x
    mirrorPass.value=eye.value.y<level?2:1
    renderer.setRenderTarget(target)
    renderer.setClearColor(0,1)
    scene.userData.cullCover(reflected)
    renderer.render(scene,reflected)
    mirrorPass.value=0
  }

  function caustic(q){
    const t=clock.mul(.87)
    const a=q.x.add(q.y.mul(.35)).mul(12).add(sin(q.z.mul(8).sub(t)).mul(.42))
    const b=q.z.mul(13).add(cos(q.x.mul(9).add(t)).mul(.37))
    const crest=sin(a.add(sin(b.add(t)))).add(cos(b.sub(t).add(sin(a.sub(t))))).add(sin(a.mul(.76).sub(b.mul(.9)).add(t)).mul(.6))
    return float(1).sub(smoothstep(.0,.28,abs(crest)))
  }
  function compose(final,ray,depth,sky,day,rays){
    const height=eye.y.sub(level)
    const travel=height.negate().div(ray.y.add(.000001)).toVar()
    const q=eye.add(ray.mul(travel)).toVar()
    const under=height.lessThan(0).and(abs(lateral(eye)).lessThan(5.4))
    const crossing=travel.greaterThan(0).and(travel.lessThan(depth)).and(under.or(abs(lateral(q)).lessThan(5.4)))
    const submerged=under.select(crossing.select(travel,depth),crossing.select(depth.sub(travel),0)).toVar()
    If(submerged.greaterThan(0),()=>{
      const bed=eye.add(ray.mul(depth))
      const tint=mix(vec3(.009,.062,.107),vec3(.082,.51,.57),smoothstep(-.37,.91,ray.y))
      const caustics=caustic(bed).mul(under.select(.55,.17)).add(.035)
      const clarity=exp(submerged.mul(vec3(-.48,-.25,-.22)))
      const wet=final.mul(vec3(.98,1.18,1.08)).mul(caustics.mul(1.5).add(1)).add(vec3(.45,.76,.59).mul(caustics).mul(day).mul(.16))
      final.assign(mix(tint.mul(day.mul(.86).add(.14)),wet,clarity))
      If(under,()=>{
        const sum=float(0).toVar()
        const step=submerged.min(11).div(12)
        Loop(12,({i})=>{
          const pt=eye.add(ray.mul(step.mul(float(i).add(.5))))
          const along=pt.xz.add(sun.xz.mul(float(level).sub(pt.y).mul(.59)))
          const focus=sin(along.x.mul(5).add(sin(along.y.mul(2).add(clock.mul(.52))))).add(cos(along.y.mul(4.8).sub(clock.mul(.38))))
          sum.addAssign(smoothstep(.64,1.92,focus))
        })
        final.addAssign(vec3(.21,.34,.26).mul(sum).mul(step).mul(day).mul(rays).mul(.12))
        If(crossing,()=>{
          const window=smoothstep(.61,.78,ray.y.add(sin(q.x.mul(13).add(clock.mul(2))).mul(.04)))
          const waves=texture(surface,q.xz.mul(vec2(.16,.31)).add(vec2(0,clock.mul(.16)))).level(2).gb.sub(.5)
          const mirror=texture(target.texture,vec2(uv().x,float(1).sub(uv().y)).add(waves.mul(.068))).level(0)
          const underside=mix(tint.mul(.87),mirror.rgb.mul(vec3(.47,.93,1.12)),exp(mirror.a.mul(-12)).mul(.63))
          final.assign(mix(underside,final.add(sky.mul(.33)),window))
        })
      }).Else(()=>{
        // Distort stream coordinates around the same boulder centres as stones.js.
        const x=lateral(q).toVar(),z=q.z
        const row=round(z.div(8)).mul(8)
        const rz=row.add(sin(row.mul(2.35)).mul(.92))
        const rock=cos(row.mul(1.09)).mul(1.52).add(channel(rz)).sub(channel(z))
        const radius=sin(row.mul(1.6)).mul(.23).add(.61)
        const dx=x.sub(rock),dz=z.sub(rz)
        const dist=length(vec2(dx,dz.mul(1.14))).toVar()
        const push=radius.mul(radius).div(max(.06,dist.mul(dist))).mul(float(1).sub(smoothstep(1.35,2,abs(dz))))
        const flow=vec2(x.sub(dx.mul(push)),z.add(dz.mul(push)).add(clock.mul(.7)))
        const noise=texture(surface,flow.mul(vec2(.087,.23))).level(1).gb.sub(.5)
        const ripple=sin(flow.y.mul(13).add(sin(flow.x.mul(9))).add(noise.x.mul(4)))
        const offset=vec2(noise.x.mul(.009),ripple.mul(.004).add(noise.y.mul(.024))).mul(push.add(.62))
        const image=texture(target.texture,vec2(uv().x,float(1).sub(uv().y)).add(offset)).level(0)
        const reflection=mix(image.rgb,sky,smoothstep(.06,.58,image.a))
        const fresnel=clamp(float(1).sub(abs(ray.y)).pow(2).mul(.89).add(.15))
        const rim=float(1).sub(smoothstep(.01,.09,abs(dist.sub(radius.mul(.92)))))
        const wake=smoothstep(-1.94,-.66,dz).mul(float(1).sub(smoothstep(-.52,0,dz)))
          .mul(float(1).sub(smoothstep(.06,.23,abs(abs(dx).sub(radius).add(dz.mul(.13))))))
        const foam=rim.add(wake).mul(smoothstep(.08,.68,ripple.add(noise.y))).mul(day)
        const sheen=pow(max(0,dot(normalize(vec3(ray.x,ray.y.negate().add(ripple.mul(.048)),ray.z)),sun)),180)
        final.assign(mix(final,reflection,fresnel).add(vec3(.75,.92,.91).mul(foam.mul(.24))).add(vec3(1,.83,.57).mul(sheen).mul(day)))
      })
    })
  }
  return {reflect,compose}
}
