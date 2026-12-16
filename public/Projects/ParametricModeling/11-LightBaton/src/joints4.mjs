import Module from 'manifold-3d'
import {readFileSync} from 'node:fs'
const kernel=await Module()
kernel.setup()
const {Manifold:M,Mesh}=kernel
const parts={core0:M.cylinder(511,13,13,32,false).translate([0,0,-249.5])}
for(const line of readFileSync('meshes.jsonl','utf8').trim().split('\n')){
 const [name,v,t]=JSON.parse(line)
 const a=new M(new Mesh({numProp:3,vertProperties:new Float32Array(v),triVerts:new Uint32Array(t)}))
 parts[name.replace(' ','')]=(name==='tube 2'?a.rotate([180,0,0]):a).translate([0,0,-263+(name.includes('Cover')?113:name.startsWith('handle')?13:0)])
}
const seen=new Set(),bad={}
for(const [f,i,moves] of JSON.parse(readFileSync('offsets.json'))){
 const current=[]
 for(const [name,[x,y,z,turn,r]] of Object.entries(moves)){
  const a=parts[name].scale([r,r,1]).rotate([0,0,turn]).translate([x,y,z])
  const bounds=a.boundingBox()
  for(const [n,b,bb] of current){
   if(bounds.min.some((v,k)=>v>=bb.max[k]||bounds.max[k]<=bb.min[k]))continue
   const key=[name,n,...moves[n].map((q,k)=>k<3?q-moves[name][k]:q),turn,r].map(q=>typeof q==='number'?q.toFixed(6):q).join('/')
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
