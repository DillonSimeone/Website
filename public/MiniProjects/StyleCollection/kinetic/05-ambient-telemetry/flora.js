import {CanvasTexture, RepeatWrapping} from 'three'

import {rand,range} from './random.js'
const {cos,sin}=Math

// Sprays painted once, then bent and layered in the canopy.
export function foliage(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1024
  const c=canvas.getContext('2d')
  function twig(x,y,a,len,w){
    const X=x+cos(a)*len,Y=y+sin(a)*len
    c.beginPath(); c.moveTo(x,y); c.lineTo(X,Y)
    c.strokeStyle='#473a23'; c.lineWidth=w; c.stroke()
    return [X,Y]
  }
  function leaf(x,y,a,l,w,t){
    c.save(); c.translate(x,y); c.rotate(a)
    c.beginPath(); c.moveTo(0,0)
    c.bezierCurveTo(l*.22,-w,l*.67,-w,l,0)
    c.bezierCurveTo(l*.52,w,l*.2,w,0,0)
    c.fillStyle='rgb('+[t*.72,t,t*.35].join(',')+')'; c.fill()
    c.fillStyle='#f1ff9833'; c.fillRect(0,0,l*.84,.65)
    c.restore()
  }
  function spray(x,y,a,l,n){
    let p=twig(x,y,a,l,n*1.2)
    if(n>1){
      for(let i=-1;i<=1;i++){
        const f=i?range(.43,.94):1
        spray(x+(p[0]-x)*f,y+(p[1]-y)*f,a+i*range(.45,1.15)+range(-.28,.28),l*.69,n-1)
      }
    }else for(let j=0;j<9;j++){
      const f=j/9
      leaf(x+(p[0]-x)*f,y+(p[1]-y)*f,a+(j%2?1:-1)*range(.38,1.5),range(13,31),range(4,12),range(92,245))
    }
  }
  c.save(); c.scale(.5,.5)
  for(let i=0;i<9;i++) spray(512,995,-1.57+(i-4)*.25,range(163,262),5)
  c.restore()
  c.save(); c.translate(768,500)
  twig(0,0,-1.57,490,3)
  for(let i=0;i<30;i++)for(const s of [-1,1]){
    const y=-i*16,l=132*Math.pow(sin(.2+i*.096),.75),a=-1.57+s*1.12
    twig(0,y,a,l,1.6)
    for(let j=0;j<18;j++)for(const k of [-1,1]){
      const f=j/18
      leaf(l*f*cos(a),y+l*f*sin(a),a+k*.91,14*(1-.68*f),3.2,range(130,223))
    }
  }
  c.restore()
  const atlas=new CanvasTexture(canvas)
  atlas.anisotropy=4
  return atlas
}

export function surface(){
  const canvas=document.createElement('canvas')
  canvas.width=1024;canvas.height=512
  const c=canvas.getContext('2d')
  // Vertical fissures and lichen, periodic in both directions.
  const img=c.createImageData(1024,512)
  const field=Float32Array.from({length:256*256},rand)
  function noise(x,y,n,m){
    const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j
    const h=(a,b)=>field[(a&(n-1))+256*(b&(m-1))]
    return (h(i,j)*(1-u)+h(i+1,j)*u)*(1-v)+(h(i,j+1)*(1-u)+h(i+1,j+1)*u)*v
  }
  for(let y=0;y<512;y++)for(let x=0;x<1024;x++){
    let u=x/1024,v=y/512
    const bend=noise(8*u,4*v,8,4)*.034+noise(32*u,8*v,32,8)*.009
    let f=0
    for(let k=8;k<=256;k*=2) f+=noise((u+bend)*k,v*k/8,k,k/8)
    // Pack bark height, lichen islands and granular soil in a periodic texture.
    const cut=noise(64*(u+bend),8*v,64,8)
    const micro=noise(256*(u+bend),64*v,256,64)
    const fleck=rand()
    const relief=62+Math.abs(f-2.75)*64+micro*63+fleck*46-88*Math.exp(-Math.abs(cut-.53)*26)
    const moss=134*noise(8*u,8*v,8,8)+66*noise(32*u,32*v,32,32)+55*fleck
    const grit=35+80*noise(32*u,32*v,32,32)+60*noise(128*u,128*v,128,128)+80*fleck
    img.data.set([relief,moss,grit,255],4*(y*1024+x))
  }
  c.putImageData(img,0,0)
  const tex=new CanvasTexture(canvas)
  tex.wrapT=tex.wrapS=RepeatWrapping
  tex.anisotropy=4
  return tex
}