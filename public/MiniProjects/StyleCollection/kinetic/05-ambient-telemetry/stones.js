import {Vector3} from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.core.js'
import {bank,floor,shore,river,tile} from './world.js'
import {range,rand} from './random.js'

export function riverStones(x0,z0,near,vertex,quad){
  function stone(x,y,z,r,h,n){
    const tone=range(.31,.71),tint=rand()
    const rock=n>7,rings=rock?8:4
    const spin=range(-.54,.54),aspect=rock?range(.89,1.05):range(.64,.94)
    const slopeX=rock?0:(floor(x+.15,z)-floor(x-.15,z))/.3
    const slopeZ=rock?0:(floor(x,z+.15)-floor(x,z-.15))/.3
    const ridges=Array.from({length:n},()=>range(.92,1.08))
    for(let i=0;i<=rings;i++){
      const angle=(i/rings-.5)*Math.PI
      for(let j=0;j<=n;j++){
        const a=j/n*6.2831853
        const width=r*ridges[j%n]*Math.cos(angle)*(1+.08*Math.sin(3*a+z+angle))
        const dx=width*aspect*Math.cos(a),dz=width*Math.sin(a)
        const X=dx*Math.cos(spin)-dz*Math.sin(spin),Z=dx*Math.sin(spin)+dz*Math.cos(spin)
        const base=rock&&angle<0?2.1:h
        const point=new Vector3(x+X,y+base*Math.sin(angle)+X*(.12+slopeX)+Z*slopeZ,z+Z)
        const l=tone*(n>7?.71:1)*(.54+.4*Math.sin(angle)+.16*Math.cos(a+1.2)*Math.cos(angle))
        const k=vertex(point,[l*(.88+tint*.26),l,l*(1.09-tint*.42)],-3,(point.x+point.y*.43)*.56,(point.z+point.y*.73)*.56)
        if(i&&j)quad(k-n-2,k-n-1,k,k-1)
      }
    }
  }
  // Only exposed outcrops and occasional clusters of embedded cobbles need geometry.
  for(let row=Math.floor(z0/8)*8;row<=z0+tile+1;row+=8){
    const z=row+.92*Math.sin(row*2.35)
    if(z<z0||z>=z0+tile)continue
    const x=river(z)+112*Math.round((x0+6-river(z))/112)+1.52*Math.cos(row*1.09)
    if(x>=x0&&x<x0+tile){
      const r=.61+.23*Math.sin(row*1.6)
      stone(x,-1.04,z,r,.39+.11*Math.sin(row),13)
      // Broken apron of smaller stones on the downstream side.
      for(let i=0;i<26;i++){
        const X=x+range(-1,1),Z=z-range(.22,1.85),s=range(.12,.47)
        stone(X,floor(X,Z)-.08*s,Z,s,s*range(.46,.78),7)
      }
    }
  }
  if(!near)return
  // Sorted cobble beds alternate with open lanes of sand and shingle.
  for(let i=0;i<1150;i++){
    const x=x0+rand()*tile,z=z0+rand()*tile
    const margin=bank(x,z)-shore(x,z)
    if(margin>1||margin>-.3&&rand()>.16)continue
    const patch=Math.sin(x*2.4+Math.cos(z*1.7))+Math.cos(z*1.27-x*.71)
    if(patch<range(-1.4,1.25))continue
    const r=.074+rand()**2*(.12+.06*patch)
    stone(x,floor(x,z)-r*.09,z,r,r*range(.35,.62),7)
  }
}
