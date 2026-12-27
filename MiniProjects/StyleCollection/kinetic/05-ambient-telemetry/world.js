const {sin,cos,hypot,abs,max,min,round}=Math
export const tile=12,edge=48
export const trail=z=>1.95*sin(.32*z-.65)+.4
export const river=z=>30+6*sin(z*.088)+2*cos(z*.21)
export const bank=(x,z)=>abs(x-river(z)-112*round((x-river(z))/112))
export const hole=(x,z)=>hypot(x+12-72*round((x+12)/72),z+11-72*round((z+11)/72))
export function floor(x,z){
  const ridge=min(1,max(0,(abs(x-trail(z))-1)*.22))
  const rolling=.23*sin(x*.46+z*.28)+.15*cos(.83*z)+ridge*(.63+.6*sin(z*.49+x*.56)+.09*cos(x*2-z))
    +.035*sin(2*x+z*3)+min(1,max(0,(hypot(x,z)-9)*.09))*(1.4*sin(x*.073)*cos(z*.1)+.72)
  const b=bank(x,z)
  const sink=hole(x,z)
  if(b>13)return rolling+.54*Math.exp(-((sink-1.66)**2)*3)-3.6*max(0,1-(sink/1.45)**2)
  // A meandering low shelf, followed by a gradual climb to the forest.
  const u=b/shore(x,z)
  // The deepest thread wanders from side to side. Leave shelves at inside bends.
  const offset=x-river(z)-112*round((x-river(z))/112)
  const core=max(0,1-u*u)
  const thread=min(1,abs(offset/shore(x,z)+core*.24*sin(z*.31+.7)))
  const channel=-.84-(2.23+.26*cos(z*.37))*max(0,1-thread**2.6)**1.45
  const margin=max(0,b-shore(x,z))
  const rise=min(1,margin/8)
  const bar=.16*sin(.8*x+.53*z)+.07*cos(2.16*z-.7*x)+.024*sin(4*x+z)
  const riffle=.11*sin(x*2.8+sin(z*.9)*2)+.06*cos(x*4.1-z*2.7)+.043*sin(x*6+z*4)
  let bed=channel+.29*margin+bar+core*(riffle+.27*max(0,sin(z*1.27+x*.47)))
  if(b<4.5){
    const row=round(z/8)*8,rz=row+.92*sin(row*2.35)
    const rx=river(rz)+112*round((x-river(rz))/112)+1.52*cos(row*1.09)
    const mound=max(0,1-hypot(x-rx,(z-rz)*1.15)/2.15)
    bed+=max(0,-1.36-bed)*mound**1.4
  }
  return bed+(rolling-bed)*rise*rise*(3-2*rise)
}
export function shore(x,z){
  return 4.22+.39*sin(.46*z+.24*x)+.32*cos(.82*x+.48*z)+.15*sin(z*1.12)
}
export function hash(x,z){
  let n=Math.imul(x,1597334677)^Math.imul(z,3812015801)
  n=Math.imul(n^(n>>>16),0x45d9f3b)
  return (n^(n>>>16))>>>0
}
const heroes=[[-4,1,.83,13,1.8],[4.8,-.6,.84,15,-1.9],[-6,-5,.69,12,2],[6,6,.63,16,-2],[-5,8,.85,13,-1]]
// One jittered candidate per cell. Shared with light projection and neighbouring ground tiles.
export function sites(X,Z,extent){
  const list=[]
  const put=([x,z,r,h,lean])=>{
    if(abs(x-trail(z))<1.85+r*1.9||bank(x,z)<shore(x,z)+1.35+r)return
    if(abs(X-x)<=extent&&abs(Z-z)<=extent)list.push([x,floor(x,z)-.24,z,h,r,lean])
  }
  heroes.forEach(put)
  const step=4.25
  for(let i=Math.floor((X-extent)/step);i<=(X+extent)/step;i++)
    for(let j=Math.floor((Z-extent)/step);j<=(Z+extent)/step;j++){
      const k=hash(i,j)
      const x=step*(i+.2+.6*(k&255)/255),z=step*(j+.2+.6*((k>>>8)&255)/255)
      if(hypot(x,z)<8||bank(x,z)<4.6||hole(x,z)<2.65||heroes.some(([a,b])=>hypot(a-x,b-z)<2.8))continue
      put([x,z,.21+.36*((k>>>16)&255)/255,10+((k>>>24)%12),2*sin(k)])
    }
  return list
}
