// Reconstruct the unposed GNM surface in a separate worker.
const length=17821*3
let base,identity,expression
function basis(buffer,offset,count){
  const scale=new Float32Array(buffer,offset,count)
  const data=new Int8Array(buffer,offset+count*4,count*length)
  return (positions,values)=>{
    for(let i=0,p=0;i<count;i++){
      const factor=values[i]*scale[i]
      for(let k=0;k<length;k++)positions[k]+=data[p++]*factor
    }
  }
}
onmessage=async ({data})=>{
  try{
    if(data.init){
      const buffer=await (await fetch('surface.bin')).arrayBuffer()
      if(buffer.byteLength!==34430809)throw Error('Missing or incompatible surface.bin')
      const indices=new Uint16Array(buffer,0,35324*3).slice()
      base=new Float32Array(buffer,indices.byteLength,length)
      const start=indices.byteLength+base.byteLength
      identity=basis(buffer,start,253)
      expression=basis(buffer,Math.ceil((start+253*(length+4))/4)*4,383)
      const positions=base.slice()
      postMessage({indices,positions},[indices.buffer,positions.buffer])
    }else{
      const start=performance.now()
      const positions=base.slice()
      identity(positions,data.identity)
      expression(positions,data.expression)
      postMessage({positions,ms:performance.now()-start},[positions.buffer])
    }
  }catch(e){postMessage({error:e.message})}
}
