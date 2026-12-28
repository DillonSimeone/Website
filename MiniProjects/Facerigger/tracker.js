// Classic worker so LiteRT can load its WASM glue via importScripts.
let rt, glr, gmr, mapper, fit, device, fitError
async function prepareFit(){
  try{
    const adapter=await navigator.gpu?.requestAdapter()
    if(!adapter)throw Error('WebGPU unavailable')
    device=await adapter.requestDevice()
    const {makeFitter}=await import('./fitter.mjs')
    fit=await makeFitter(device,await (await fetch('fit.bin')).arrayBuffer())
  }catch(e){fitError=e.message}
}
const base = 'https://cdn.jsdelivr.net/npm/@litertjs/core@2.6.0'
const folders = {glr:'glr_head_small', 'gnm-expression-mapper':'gnm_head_pca_to_openxr'}
async function compile(name) {
  postMessage({status:'Loading '+name+'…'})
  let res = await fetch(name+'-model.tflite')
  if (!res.ok || res.headers.get('content-type')?.includes('html')) {
    res = await fetch('https://huggingface.co/google/'+name+'-v4/resolve/main/v4_0/tflite/'+folders[name]+'/model.tflite')
  }
  if (!res.ok) throw Error(name+' download failed ('+res.status+')')
  return rt.loadAndCompile(new Uint8Array(await res.arrayBuffer()), {accelerator:'wasm'})
}
async function run(model, data) {
  const runner = model.signatures.inference || model
  const input = rt.Tensor.fromTypedArray(data, [...runner.getInputDetails()[0].shape])
  let outputs = []
  try {
    outputs = await runner.run([input])
    return await Promise.all(outputs.map(async t => (await t.data()).slice()))
  } finally {
    input.delete()
    outputs.forEach(t=>t.delete())
  }
}
function rgb(frame, size) {
  const ctx = new OffscreenCanvas(size,size).getContext('2d')
  ctx.drawImage(frame,0,0,size,size)
  const source = ctx.getImageData(0,0,size,size).data
  const result = new Uint8Array(size*size*3)
  for(let i=0,j=0;i<source.length;i+=4) {
    result[j++]=source[i]
    result[j++]=source[i+1]
    result[j++]=source[i+2]
  }
  return result
}

// Read all FP32 heads in a single queue submission and map. One run at a
// time per worker, with a separate device and staging buffer for each model.
let packed=false, staging
async function readHeads(outputs){
  if(!packed)return outputs
  const entries=Object.entries(outputs)
  try{
    const gpu=ort.env.webgpu.device
    const size=entries.reduce((sum,[,t])=>sum+t.size*4,0)
    if(!staging||staging.size<size){
      staging?.destroy()
      staging=gpu.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
    }
    const encoder=gpu.createCommandEncoder()
    let offset=0
    for(const [,t] of entries){
      if(t.type!=='float32')throw Error('Expected FP32 outputs')
      encoder.copyBufferToBuffer(t.gpuBuffer,0,staging,offset,t.size*4)
      offset+=t.size*4
    }
    gpu.queue.submit([encoder.finish()])
    await staging.mapAsync(GPUMapMode.READ)
    try{
      const data=new Float32Array(staging.getMappedRange())
      offset=0
      return Object.fromEntries(entries.map(([name,t])=>{
        const values=data.slice(offset,offset+t.size)
        offset+=t.size
        return [name,new ort.Tensor('float32',values,t.dims)]
      }))
    }finally{staging.unmap()}
  }finally{for(const [,t] of entries)t.dispose()}
}

let nativeModel, backend, bytes, gmrSize=252
const ortBase='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/'
async function openSession(gpu) {
  if(!gpu)packed=false
  backend = gpu ? 'WebGPU' : 'WASM'
  postMessage({status:'Preparing GMR · '+backend+'…'})
  return ort.InferenceSession.create(bytes, {
    executionProviders:gpu ? ['webgpu','wasm'] : ['wasm'],
    preferredOutputLocation:packed?'gpu-buffer':'cpu',graphOptimizationLevel:'basic'
  })
}

async function loadGmr(tiled,variant='q4',native=false) {
  if(!/^(q4|q4-fused|(?:140|154|168|182|196|210|224|238|252)(?:-(?:[1-9]|1[0-9]|2[0-4]))*)$/.test(variant))throw Error('Unknown GMR variant')
  const gmrFile='gmr-'+variant+'.onnx'
  gmrSize=variant.startsWith('q4')?252:parseInt(variant,10)
  const res=await fetch(gmrFile)
  if(!res.ok || res.headers.get('content-type')?.includes('html')) {
    throw Error('Missing '+gmrFile+'. Run '+(variant==='q4'?'convert.py':variant==='q4-fused'?'fuse.py':'shrink.py '+variant)+' in Facerigger.')
  }
  bytes=new Uint8Array(await res.arrayBuffer())
  if(native&&variant==='q4'&&navigator.gpu){
    try{
      const {createNative}=await import('./native-gmr.mjs')
      nativeModel=await createNative(bytes)
      backend='Native WebGPU'
      bytes=null
      return nativeModel
    }catch(e){console.warn('Native GMR unavailable',e)}
  }
  importScripts(tiled?'ort-gmr.js':ortBase+'ort.all.min.js')
  ort.env.wasm.wasmPaths=ortBase
  ort.env.wasm.numThreads=1
  if(navigator.gpu && await navigator.gpu.requestAdapter().catch(()=>null)){
    try {return await openSession(true)}
    catch(e){console.warn('WebGPU initialization failed',e)}
  }
  return openSession(false)
}

function validate(out) {
  for(const [key,count] of Object.entries({expression:383,identity:253,rotations:36,translation:3})){
    const a=out[key]?.data
    if(a?.length!==count || !a.every(Number.isFinite))throw Error('Invalid GMR '+key)
  }
}

async function predict(input,profile) {
  if(nativeModel){
    try{return await nativeModel.predict(input,profile)}
    catch(e){
      console.warn('Native prediction failed',e)
      nativeModel.release()
      nativeModel=null
      gmr=await loadGmr(true)
    }
  }
  const feeds={t0:new ort.Tensor('uint8',input,[1,gmrSize,gmrSize,3])}
  let out
  try {
    const started=performance.now()
    const heads=await gmr.run(feeds)
    const returned=performance.now()
    out=await readHeads(heads)
    profile['  ORT']=returned-started
    profile['  Heads']=performance.now()-returned
    validate(out)
  } catch(e) {
    if(out)Object.values(out).forEach(t=>t.dispose())
    if(backend!=='WebGPU' || !bytes)throw e
    console.warn('Retrying on CPU',e)
    await gmr.release().catch(()=>{})
    gmr=await openSession(false)
    out=await readHeads(await gmr.run(feeds))
    validate(out)
  }
  bytes=null
  const params=Object.fromEntries(Object.entries(out).map(([k,v])=>[k,v.data.slice()]))
  Object.values(out).forEach(t=>t.dispose())
  return params
}

// LiteRT's synchronous WASM inference blocks ORT's GPU submissions in one worker.
// Keep exactly one outstanding GLR request, transferring the RGB buffer.
let landmarkWorker
function askLandmarks(message,transfer=[]){
  return new Promise((resolve,reject)=>{
    landmarkWorker.onerror=e=>reject(Error(e.message||'GLR worker unavailable'))
    landmarkWorker.onmessage=({data})=>{
      if(data.status)postMessage(data)
      else if(data.error)reject(Error(data.error))
      else resolve(data)
    }
    landmarkWorker.postMessage(message,transfer)
  })
}
let glrOnnx, glrBackend='LiteRT WASM', iterations=3
async function loadGlr(mode){
  if(mode==='gpu'||mode==='fast'||mode==='fused'){
    try{
      if(!await navigator.gpu?.requestAdapter())throw Error('No WebGPU adapter')
      postMessage({status:'Loading GLR · WebGPU FP32…'})
      importScripts(mode==='fast'?'ort-gmr.js':ortBase+'ort.all.min.js')
      ort.env.wasm.wasmPaths=ortBase
      ort.env.wasm.numThreads=1
      let response=await fetch(mode==='gpu'?'glr-fp32.onnx':'glr-fp32-fused.onnx')
      if(mode==='fast'&&(!response.ok||response.headers.get('content-type')?.includes('html'))){
        response=await fetch('glr-fp32.onnx')
      }
      if(!response.ok || response.headers.get('content-type')?.includes('html'))throw Error('Missing glr-fp32.onnx')
      glrOnnx=await ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()),{
        executionProviders:['webgpu','wasm'],preferredOutputLocation:packed?'gpu-buffer':'cpu',graphOptimizationLevel:'basic'
      })
      glrBackend='WebGPU FP32'
      return
    }catch(e){
      console.warn('GLR WebGPU unavailable',e)
      glrBackend='WASM fallback'
    }
  }
  glr=await compile('glr')
}
async function prepareLandmarks(mode){
  try{
    landmarkWorker=new Worker('tracker.js')
    await askLandmarks({engine:'glr',mode})
  }catch(e){
    landmarkWorker?.terminate()
    landmarkWorker=null
    glr=await compile('glr')
  }
}
async function landmarks(input){
  const start=performance.now()
  if(glrOnnx){
    let out
    try{
      out=await readHeads(await glrOnnx.run({t0:new ort.Tensor('uint8',input,[1,448,448,3])}))
      const points=out.points.data.slice(),variances=out.variances.data.slice()
      if(points.length!==1458||variances.length!==729||!points.every(Number.isFinite)||
        !variances.every(v=>Number.isFinite(v)&&v>=0))throw Error('Invalid GLR prediction')
      return {points,variances,glrBackend,glrMs:performance.now()-start}
    }catch(e){
      console.warn('Retrying GLR with LiteRT',e)
      await glrOnnx.release().catch(()=>{})
      glrOnnx=null
      glrBackend='WASM fallback'
      glr=await compile('glr')
    }finally{if(out)Object.values(out).forEach(t=>t.dispose())}
  }
  const results=await run(glr,input)
  return {glrBackend,points:results.find(a=>a.length===1458),variances:results.find(a=>a.length===729),
    glrMs:performance.now()-start}
}
// A single reservation per stage bounds latency when fitting is slower
// than inference. Only grant another crop once the previous fit slot is free.
let fitStage, outstanding, resultsPort
function runStage(job,transfer=[]){
  return new Promise((resolve,reject)=>{
    fitStage.onerror=e=>reject(Error(e.message||'Fit worker unavailable'))
    fitStage.onmessage=({data})=>{
      if(data.status)return postMessage(data)
      if(data.error)return reject(Error(data.error))
      resolve(data)
    }
    fitStage.postMessage(job,transfer)
  })
}
async function prepareStage(steps,overlap,port){
  if(overlap){
    try{
      fitStage=new Worker('tracker.js')
      await runStage({engine:'refine',steps,port},[port])
      return
    }catch(e){
      console.warn('Using inline fitting',e)
      fitStage?.terminate()
      fitStage=null
    }
  }
  mapper=await compile('gnm-expression-mapper')
  await prepareFit()
}
async function refine({params,points,variances,timings}){
  const started=performance.now()
  let result=params
  if(fit){
    try{result=await fit(params,points,variances,iterations,timings)}
    catch(e){fitError=e.message;fit=null}
  }
  const fitted=performance.now()
  const [weights]=await run(mapper,result.expression)
  timings.Fit=fitted-started
  timings.Mapper=performance.now()-fitted
  return {weights,timings,fitError,fit:{points,variances,...result}}
}
async function submitFit(job,meta){
  const wait=performance.now()
  if(outstanding)await outstanding
  job.timings.Wait=performance.now()-wait
  const task=runStage({job,meta})
  outstanding=task
  inferring=false
  if(!keepLatest)postMessage({advance:true})
  if(latest){
    const data=latest
    latest=null
    processFrame(data)
  }
  await task
  outstanding=null
}
let inferring=false,latest,keepLatest=false
onmessage=({data})=>{
  // Acknowledge receipt before accepting another transfer from the page.
  // Keep at most one pending bitmap and release superseded crops immediately.
  if(data.frame && keepLatest){
    postMessage({accepted:true})
    if(inferring){
      latest?.frame.close()
      latest=data
      return
    }
  }
  processFrame(data)
}
async function processFrame({engine,frame,box,expression,input,mode,steps,tiled,native,variant,overlap,prefetch,job,stamp,meta:header,port}){
  try {
    if(job){
      // Send the result straight to the page even if GMR is busy submitting GPU commands.
      const result=await refine(job)
      result.timings.Worker=performance.timeOrigin+performance.now()-header.start
      resultsPort.postMessage({...header,...result,pipelined:true})
      return postMessage({done:true})
    }
    if(engine) {
      packed=mode==='fast' && (engine==='gmr'||engine==='glr')
      if(packed){
        self.gnmDispatchLimit=engine==='glr'?128:32
        self.gnmUniformCache=true
      }
      rt = await import(base+'/+esm')
      // Emscripten otherwise resolves the binary relative to tracker.js.
      self.Module={locateFile:file=>base+'/wasm/'+file}
      await rt.loadLiteRt(base+'/wasm/')
      if(engine==='gmr'){
        iterations=steps===1?1:3
        await prepareLandmarks(mode)
      }
      if(engine==='glr')await loadGlr(mode)
      if(engine==='refine'){
        resultsPort=port
        iterations=steps===1?1:3
        await prepareStage(steps,false)
      }
      if(engine==='fit') mapper = await compile('gnm-expression-mapper')
      if(engine==='gmr'){
        postMessage({status:'Loading GMR · '+(variant||'q4')+'…'})
        gmr=await loadGmr(tiled,variant,native)
        postMessage({status:'Preparing live landmark fit…'})
        await prepareStage(steps,overlap,port)
        keepLatest=!!fitStage && prefetch
      }
      if(engine==='fit'){
        const [weights]=await run(mapper,expression)
        postMessage({weights})
      }else postMessage({ready:true})
      return
    }
    if(input)return postMessage(await landmarks(input))
    inferring=!!fitStage
    const start=performance.now()
    const large=rgb(frame,448), small=gmr?rgb(frame,gmrSize):null
    const prepared=performance.now()
    frame.close()
    frame=null
    const pending=landmarkWorker?askLandmarks({input:large},[large.buffer]):landmarks(large)
    const profile={}
    const gmrStart=performance.now()
    const [prediction,landmark]=await Promise.all([
      gmr?predict(small,profile).then(params=>({params,ms:performance.now()-gmrStart})):null,pending])
    const {points,variances,glrMs}=landmark
    const inferred=performance.now()
    const timings={RGB:prepared-start,GLR:glrMs,Inference:inferred-prepared}
    if(keepLatest)timings.Pending=start+performance.timeOrigin-stamp.created
    if(!gmr)return postMessage({stamp,box,points,timings,glrBackend:landmark.glrBackend})
    const params=prediction.params
    timings.GMR=prediction.ms
    Object.assign(timings,profile)
    const meta={stamp,box,points,start:performance.timeOrigin+start,glrBackend:landmark.glrBackend,parallel:!!landmarkWorker,backend}
    const payload={params,points,variances,timings}
    if(fitStage)return await submitFit(payload,meta)
    const result=await refine(payload)
    timings.Worker=performance.now()-start
    postMessage({...meta,...result,pipelined:false})
  } catch(e) {
    postMessage({error:String(e.message || e).slice(0,140)})
  } finally {
    frame?.close()
  }
}


