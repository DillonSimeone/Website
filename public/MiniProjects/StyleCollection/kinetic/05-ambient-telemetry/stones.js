import {Vector3} from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.core.js'
import {bank,floor,shore,river,tile} from './world.js'
import {range,rand} from './random.js'

export function riverStones(x0,z0,near,vertex,quad){
  function stone(x,y,z,r,h,n){
    const tone=range(.31,.71),tint=rand()
    const rings=n>7?6:3
    const ridges=Array.from({length:n},()=>range(.86,1.14))
    for(let i=0;i<=rings;i++){
      const angle=i/rings*2.4607963-.89
      for(let j=0;j<=n;j++){
        const a=j/n*6.2831853
        const rock=n>7
        const width=r*ridges[j%n]*(rock?Math.max(0,Math.cos(angle)-.093*Math.sin(3*angle+z)*Math.cos(angle)-Math.min(0,angle)*1.15)*(1+.09*Math.cos(a*3+angle)):Math.cos(angle))
        const point=new Vector3(x+width*Math.cos(a),y+(rock&&angle<0?angle*2.45:h*Math.sin(angle))+width*.22*Math.cos(a+z),z+width*Math.sin(a)*.87)
        const l=tone*(n>7?.71:1)*(.53+.38*Math.sin(angle)+.17*Math.cos(a+1.2))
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
    }
  }
  if(!near)return
  for(let i=0;i<120;i++){
    const x=x0+rand()*tile,z=z0+rand()*tile
    if(Math.abs(bank(x,z)-shore(x,z))>1.25||Math.sin(x*1.7+z)<.22)continue
    const r=range(.07,.22)
    stone(x,floor(x,z)-r*.18,z,r,r*range(.37,.58),6)
  }
}