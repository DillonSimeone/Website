import {Vector3,CatmullRomCurve3,MathUtils} from 'three'
import {floor,river,sites} from './world.js'

const {sin,cos,atan2,PI}=Math
const {smoothstep,lerp,clamp}=MathUtils
const angle=(from,to,t)=>from+atan2(sin(to-from),cos(to-from))*t

function destination(name){
  switch(name){
    case 'river':return [new Vector3(river(4),.57,4),-.24,0,12]
    case 'dive':return [new Vector3(river(3)-.48,-2.16,3),-.39,.36,17]
    case 'burrow':return [new Vector3(-12,Math.max(floor(-12,-9.1)+2.35,.57),-9.1),-1.03,0,-13]
    default:return [new Vector3(0,1.52,5.65),.018,PI-.07,9]
  }
}

// Keep the route below the crown and steer the intermediate knots around boles.
function route(start,end){
  const delta=end.clone().sub(start)
  const count=Math.max(4,Math.ceil(delta.length()/1.15))
  const side=new Vector3(-delta.z,0,delta.x).normalize()
  const trees=sites((start.x+end.x)/2,(start.z+end.z)/2,delta.length()/2+4)
  const knots=[start]
  for(let i=1;i<count;i++){
    const t=i/count
    const p=start.clone().lerp(end,t)
    const lift=sin(PI*t)
    p.addScaledVector(side,lift*Math.min(2,delta.length()*.105))
    for(const [x,,z,,r] of trees){
      const dist=Math.hypot(p.x-x,p.z-z)
      if(dist>r+1.18)continue
      const sign=Math.sign((start.x-x)*side.x+(start.z-z)*side.z)||1
      p.addScaledVector(side,sign*(r+1.18-dist))
    }
    p.y=Math.max(p.y+lift*Math.min(1.25,delta.length()*.12),floor(p.x,p.z)+1.25*lift+.2)
    knots.push(p)
  }
  knots.push(end)
  return new CatmullRomCurve3(knots)
}

export function director(camera,state){
  let trip=null
  function go(name,arrive){
    const [end,pitch,yaw,pulse]=Array.isArray(name)?name:destination(name)
    const path=route(camera.position.clone(),end)
    const distance=path.getLength()
    trip={arrive,path,pitch,yaw,pulse,elapsed:0,initial:camera.rotation.clone(),
      duration:clamp(1.8+distance*.074,2.15,6),distance}
  }
  function stop(){
    trip=null
    camera.fov=state.fov
    camera.updateProjectionMatrix()
    delete state.travelSun
  }
  function update(dt){
    if(!trip)return false
    const {path,pitch,yaw,pulse,initial,duration,distance}=trip
    const t=clamp((trip.elapsed+=dt)/duration,0,1)
    const u=smoothstep(t,0,1)
    const p=path.getPointAt(u)
    camera.position.copy(p)
    const direction=path.getPointAt(Math.min(1,u+.22)).sub(p)
    const turn=smoothstep(t,0,.31)*(1-smoothstep(t,.53,.98))*smoothstep(distance,2,10)
    const heading=atan2(-direction.x,-direction.z)
    const aim=angle(initial.y,heading,turn)
    camera.rotation.y=angle(aim,yaw,smoothstep(t,.47,1))
    camera.rotation.x=lerp(lerp(initial.x,pitch,u),-.13,turn)
    camera.fov=clamp(state.fov+sin(PI*t)*8-13*sin(PI*smoothstep(t,.55,1)),25,105)
    camera.updateProjectionMatrix()
    // The editor's base exposure, lens and solar elevation survive every flight.
    const rise=sin(PI*smoothstep(t,0,.84))
    const rebound=sin(PI*smoothstep(t,.65,1))
    state.travelSun=clamp(state.elevation+pulse*(rise-.18*rebound),3,85)
    if(t===1){
      const done=trip.arrive
      stop()
      done?.()
    }
    return true
  }
  return {go,update,stop}
}
