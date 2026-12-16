import Module from 'manifold-3d'
import {readFileSync} from 'node:fs'
const kernel=await Module()
kernel.setup()
const {Manifold:M,Mesh}=kernel
import {execFileSync} from 'node:child_process'
function load(length){
const parts={core0:M.cylinder(length+210.5,13,13,32,false).translate([0,0,-249.5])}
// Conservative envelope around all four strips, including the packages.
parts.core0=parts.core0.add(M.cylinder(length-12,15.6,15.6,32,false).translate([0,0,-32]))

for(const line of execFileSync(process.execPath,['src/check.mjs','--meshes','--length='+length],{encoding:'utf8',maxBuffer:4000000}).trim().split('\n')){
 const [name,v,t]=JSON.parse(line)
 const a=new M(new Mesh({numProp:3,vertProperties:new Float32Array(v),triVerts:new Uint32Array(t)}))
 parts[name.replace(' ','')]=(name==='tube 2'?a.rotate([180,0,0]):a).translate([0,0,-263+(name.includes('Cover')?113:name.startsWith('handle')?13:0)])
}
return parts
}
let parts
const seen=new Set(),bad={}
for(const [f,i,length,moves] of JSON.parse(readFileSync('offsets5.json'))){
 if(f===178)parts=load(length)
 const current=[]
 for(const [name,[x,y,z,turn,r]] of Object.entries(moves)){
  const a=parts[name].scale([r,r,1]).rotate([0,0,turn]).translate([x,y,z])
  const bounds=a.boundingBox()
  for(const [n,b,bb] of current){
   if(bounds.min.some((v,k)=>v>=bb.max[k]||bounds.max[k]<=bb.min[k]))continue
   const key=[i,name,n,...moves[n].map((q,k)=>k<3?q-moves[name][k]:q),turn,r].map(q=>typeof q==='number'?q.toFixed(6):q).join('/')
   if(seen.has(key))continue
   seen.add(key)
   const shared=a.intersect(b),vol=shared.volume()
   shared.delete()
   if(vol>.0001)(bad[name+' '+n]??=[]).push([f,i,vol])
  }
  current.push([name,a,bounds])
 }
 for(const [,a] of current)a.delete()
}
console.log('tested',seen.size)
for(const [key,v] of Object.entries(bad))console.log(key,v.length,v[0],v.at(-1))
if(Object.keys(bad).length)process.exitCode=1
