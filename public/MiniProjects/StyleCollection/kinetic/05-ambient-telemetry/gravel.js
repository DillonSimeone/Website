import {DataTexture,RepeatWrapping,LinearFilter,LinearMipmapLinearFilter} from 'three'
import {reset,rand,range} from './random.js'

// Bake tightly packed grains with shaded rims. Wrap the footprint of each
// pebble across the texture boundary so the material repeats without seams.
export function gravelMap(){
  reset(776532)
  const n=1024, pixels=new Uint8ClampedArray(n*n*4)
  const palette=[[150,128,105],[127,122,110],[164,151,127],[88,85,78],[103,114,111],[189,175,147]]
  function paint(i,tone,color){
    for(let k=0;k<3;k++)pixels[i+k]=color[k]*tone
    pixels[i+3]=255
  }
  for(let i=0;i<pixels.length;i+=4)paint(i,range(.46,1.08),palette[1])
  for(let j=0;j<21000;j++){
    const x=rand()*n,y=rand()*n,a=range(0,Math.PI)
    const u=Math.cos(a),v=Math.sin(a)
    const r=2.4+rand()**3*(j<16000?6:18),h=r*range(.43,.93)
    const color=palette[Math.floor(rand()*palette.length)]
    const light=range(.69,1.14)
    for(let b=-Math.ceil(r*1.18);b<=r*1.18;b++)for(let c=-Math.ceil(r*1.18);c<=r*1.18;c++){
      const s=(u*c+v*b)/r,t=(u*b-v*c)/h
      const d=s*s+t*t+.16*s*t*t+.1*t*s*s
      if(d>1.15)continue
      const i=4*(((x+c)&1023)+n*((y+b)&1023))
      if(d>1){
        for(let k=0;k<3;k++)pixels[i+k]*=.67
      }else paint(i,light*(.54+.54*Math.sqrt(1-d)-.23*(c+b)/r+range(-.08,.08)),color)
    }
  }
  const tex=new DataTexture(new Uint8Array(pixels.buffer),n,n)
  tex.wrapS=tex.wrapT=RepeatWrapping
  tex.generateMipmaps=true
  tex.minFilter=LinearMipmapLinearFilter
  tex.magFilter=LinearFilter
  tex.anisotropy=4
  tex.needsUpdate=true
  return tex
}