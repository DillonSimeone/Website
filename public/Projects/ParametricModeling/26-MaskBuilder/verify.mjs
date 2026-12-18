import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import init from 'manifold-3d'
import assert from 'node:assert/strict'
registerHooks({resolve(id,c,next){
    if(id==='three') return {url:'data:text/javascript,export default {}',shortCircuit:true}
    return next(id,c)
},load(url,c,next){
    if(url.endsWith('.js') && url.includes('ParametricModeling/'))
        return {format:'module',source:readFileSync(new URL(url),'utf8'),shortCircuit:true}
    return next(url,c)
}})
const {analyze,everything}=await import('./src/print.js')
const {build}=await import('./src/geometry.js')
const {modelToSTL}=await import('../00-CommonParts/Exporter/stl.js')
const wasm=await init()
wasm.setup()
// Match browser builds without the optional static compose helper.
const browserKernel=class extends wasm.Manifold { static compose=undefined }
let cases=0
for(const width of [130,144,154,162,186]) for(const sides of [3,4,5,6]) for(const pattern of [0,1,2,3,4,5,6]){

 cases++
 const ink={Leftb00:4,Rightb01:0}
 if(cases<=3||cases===24){
   for(let x=-82;x<=82;x+=8) for(let y=-90;y<=94;y+=8)
     ink['P'+x+','+y]=1+cases%6
 }
 const model=build(browserKernel,{sides,width,pattern,seed:cases%17,brows:cases%3,ink,leftEye:cases%8,rightEye:7-cases%8,vents:cases%3,nose:cases%4,rest:width===130?20:width===186?36:26,relief:width===162?3:14,
    gap:width<=144 ? .2 : width<186 ? .3 : .45,pack:width===162?26:44,height:width===162?14:22,depth:16})

 const {parts,sites,paths,bars}=model
 if(cases<=6){
   const kit=everything(model)
   assert.equal(kit.count,22+bars.length)
   const plate=analyze(kit).solid
   assert.equal(plate.decompose().length,kit.count)
   for(const body of plate.decompose()) assert.ok(Math.abs(body.boundingBox().min[2])<.001)
   assert.ok(!/NaN|Infinity/.test(modelToSTL(plate,'Everything')))
 }
 assert.ok(paths.length>=8&&sites.length>10)
 for(const part of parts){
   const {id,solid}=part
   if(part.print&&cases<=7&&(part.kind!=='clip'||['Bridge 25','Band lock','Right LED bridge'].includes(id))){
      const plan=analyze(part)
      assert.ok(plan.bed>0&&Number.isFinite(plan.score),id)
      assert.ok(Math.abs(plan.solid.boundingBox().min[2])<.001)
   }
   const n=solid.decompose().length
   

   if(part.print&&n!==1) console.log(cases,id,solid.decompose().map(b=>b.volume()))
   if(part.print) assert.equal(n,1,id)
   assert.equal(solid.status(),'NoError',id)
   const {min,max}=solid.boundingBox()
   assert.ok(max.every((m,i)=>m-min[i]<256),id)
   const probe=(w,h,d,x,y,z)=>wasm.Manifold.cube([w,h,d],true).translate([x,y,z])
   const open=tool=>assert.ok(solid.intersect(tool).volume()<.001,'Blocked passage: '+id+' '+cases+' '+JSON.stringify(solid.intersect(tool).boundingBox()))
   if(id==='Crown strap'){
       for(const y of [-7,7]) open(probe(15,1.2,8,13,y,0))
   }
   if(id==='Fitting skeleton'){
       const jig=analyze(part)
       assert.equal(jig.risky.length,0,'Steep fit frame faces, case '+cases)
       assert.ok(jig.bed>500)
       for(const side of [-1,1]){
           open(probe(16,8,200,33*side,25,0))
           open(probe(50,15,1.2,(width/2+6)*side,32,-65))
           if(cases%3) open(probe(50,2,10,(width/2+6)*side,cases%3===2?36:33,-51))
       }
       assert.ok(solid.volume()<parts.filter(p=>p.kind==='shell').reduce((v,p)=>v+p.solid.volume(),0))
   }
   if(id.endsWith('jaw')&&cases%3) open(probe(6,2,100,id.startsWith('Left')?-6:6,-58,0))
   if(id.endsWith('brow')){
       if(cases%3) open(probe(50,2,10,(width/2+6)*(id.startsWith('Left')?-1:1),cases%3===2?36:33,-51))

       assert.ok(solid.project().toPolygons().length>1)
       const sight=wasm.Manifold.cube([16,8,200],true).translate([id.includes('Left')?-33:33,25,0])
       assert.ok(solid.intersect(sight).volume()<.001,'Blocked eye '+id)
   }
   if(cases===1) {
      const stl=modelToSTL(solid,id)
      assert.ok(stl.includes('facet normal') && !/NaN|Infinity/.test(stl),id)
   }
 }
 const assembly=parts.slice(0,parts.findIndex(b=>b.kind==='skeleton'))
 for(const t of assembly.filter(b=>b.kind==='light')){
    const side=t.group[0]
    if(t.id.includes('brow')){
        const shift=[side*35*Math.cos(.15*Math.PI),0,-35*Math.sin(.15*Math.PI)]
        const sweep=wasm.Manifold.hull([t.solid,t.solid.translate(shift)])
        for(const b of assembly) if(b!==t) assert.ok(b.solid.intersect(sweep).volume()<.001,[cases,t.id,b.id].join(' '))
        continue
    }
    for(const d of [1,3,8,16]){
        const moved=t.solid.translate([side*d*Math.sin(.15*Math.PI),0,d*Math.cos(.15*Math.PI)])
        for(const b of assembly) if(b!==t) assert.ok(b.solid.intersect(moved).volume()<.001,[cases,t.id,b.id,d].join(' '))
    }
 }
 for(const [i,b] of assembly.entries()) for(const c of assembly.slice(i+1)){
   const v=b.solid.intersect(c.solid).volume()
   assert.ok(v<.001,[width,pattern,sides,b.id,c.id,v].join(' '))
 }
}
console.log('PASS',cases,'masks, fitting skeletons, strap and vent clearance, panel sections, solid bounds, collisions, diffuser clearance and sample STL exports')
