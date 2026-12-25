// CPU intervals include driver submission and possible backpressure, not GPU execution time.
export function monitor(renderer,world,state,camera){
  const button=document.getElementById('log')
  const download=document.getElementById('logs')
  const history=[]
  let skipFirst=true,enabled=false,start,frames=[],worst,hidden=0
  const round=x=>Math.round(x*100)/100
  function reset(){
    start=performance.now()
    frames=[]
    worst=null
    world.resetStats()
  }
  function summary(key){
    const list=frames.map(f=>f[key]).sort((a,b)=>a-b)
    const at=p=>round(list[Math.ceil(list.length*p)-1])
    return {avg:round(list.reduce((a,b)=>a+b,0)/list.length),p50:at(.5),p95:at(.95),p99:at(.99),max:at(1)}
  }
  function report(){
    if(!frames.length)return
    const stats=summary('frame')
    const record={
      timestamp:new Date().toISOString(),durationMs:round(performance.now()-start),
      backend:renderer.backend.isWebGPUBackend?'WebGPU':'WebGL2',
      resolution:[renderer.domElement.width,renderer.domElement.height],
      frames:frames.length,fps:round(1000/stats.avg),frameMs:stats,
      overBudget:{ms17:frames.filter(f=>f.frame>17).length,ms33:frames.filter(f=>f.frame>33).length,ms50:frames.filter(f=>f.frame>50).length},
      cpuMs:{stream:summary('stream'),submit:summary('submit'),tick:summary('tick')},
      drawCalls:summary('calls'),triangles:summary('tris'),
      geometryCount:renderer.info.memory.geometries,textureCount:renderer.info.memory.textures,
      jsHeapMB:performance.memory?round(performance.memory.usedJSHeapSize/1048576):null,
      camera:{xyz:camera.position.toArray().map(round),direction:camera.rotation.toArray().slice(0,3).map(round)},
      settings:{...state},streaming:world.stats(),slowestFrame:worst,hiddenIntervals: hidden
    }
    console.log(JSON.stringify(record,null,2))
    history.push(record)
    if(history.length>600)history.shift()
    download.disabled=false
    download.textContent='JSON ('+history.length+')'
    reset()
  }
  button.onclick=()=>{
    if(enabled)report()
    skipFirst=true
    enabled=!enabled
    button.textContent=enabled?'Stop FPS log':'Log FPS'
    button.setAttribute('aria-pressed',String(enabled))
    reset()
  }
  download.onclick=()=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(history,null,2)],{type:'application/json'}))
    a.download='forest-fps-'+Date.now()+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  }
  document.addEventListener('visibilitychange',()=>{
    if(enabled){hidden++; skipFirst=true; reset()}
  })
  return (delta,begin,stream,submit,active)=>{
    if(!enabled)return
    if(!active||document.hidden){skipFirst=true;reset();return}
    // The first RAF delta after resume includes the time spent in the background.
    if(skipFirst){skipFirst=false;reset();return}
    const end=performance.now()
    const {drawCalls:calls,triangles}=renderer.info.render
    const f={frame:round(delta*1000),tick:round(end-begin),stream:round(submit-stream),submit:round(end-submit),calls,tris:triangles}
    frames.push(f)
    if(!worst||worst.frame<f.frame)worst=f
    if(end-start>=3000)report()
  }
}