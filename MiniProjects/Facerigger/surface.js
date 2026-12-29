// Reconstruct the unposed GNM surface in a separate worker.
const length=17821*3
let base,identity,expression,blend,work
async function prepare(buffer){
  try{
    const bytes=await (await fetch('surface.wasm')).arrayBuffer()
    const {instance}=await WebAssembly.instantiate(bytes)
    const {memory}=instance.exports
    new Uint8Array(memory.buffer).set(new Uint8Array(buffer))
    // Leave space after the last packed row for an 8-byte SIMD load.
    const offset=Math.ceil((buffer.byteLength+8)/16)*16
    work=new Float32Array(memory.buffer,offset,length)
    blend=instance.exports.blend
    return memory.buffer
  }catch(e){
    console.warn('Using JS surface blend',e)
    return buffer
  }
}
function basis(buffer,offset,count){
  const scale=new Float32Array(buffer,offset,count)
  const data=new Int8Array(buffer,offset+count*4,count*length)
  return (positions,values)=>{
    for(let i=0,p=0;i<count;i++){
      const factor=values[i]*scale[i]
      if(blend)blend(data.byteOffset+i*length,positions.byteOffset,factor)
      else for(let k=0;k<length;k++)positions[k]+=data[p++]*factor
    }
  }
}
onmessage=async ({data})=>{
  try{
    if(data.init){
      let buffer=await (await fetch('surface.bin')).arrayBuffer()
      if(buffer.byteLength!==34430809)throw Error('Missing or incompatible surface.bin')
      buffer=await prepare(buffer)
      const indices=new Uint16Array(buffer,0,35324*3).slice()
      base=new Float32Array(buffer,indices.byteLength,length)
      const start=indices.byteLength+base.byteLength
      identity=basis(buffer,start,253)
      expression=basis(buffer,Math.ceil((start+253*(length+4))/4)*4,383)
      const positions=base.slice()
      postMessage({indices,positions},[indices.buffer,positions.buffer])
    }else{
      const start=performance.now()
      const target=work||base.slice()
      if(work)work.set(base)
      identity(target,data.identity)
      expression(target,data.expression)
      const positions=work?work.slice():target
      postMessage({positions,ms:performance.now()-start},[positions.buffer])
    }
  }catch(e){postMessage({error:e.message})}
}
