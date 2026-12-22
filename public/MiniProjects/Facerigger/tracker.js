// Classic worker so LiteRT can load its WASM glue via importScripts.
let rt, glr, gmr, mapper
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

let backend, bytes
const ortBase='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/'
async function openSession(gpu) {
  backend = gpu ? 'WebGPU' : 'WASM'
  postMessage({status:'Preparing GMR · '+backend+'…'})
  return ort.InferenceSession.create(bytes, {
    executionProviders:gpu ? ['webgpu','wasm'] : ['wasm'],
    graphOptimizationLevel:'basic'
  })
}

async function loadGmr() {
  importScripts(ortBase+'ort.all.min.js')
  ort.env.wasm.wasmPaths=ortBase
  ort.env.wasm.numThreads=1
  const res=await fetch('gmr-q4.onnx')
  if(!res.ok || res.headers.get('content-type')?.includes('html')) {
    throw Error('Missing gmr-q4.onnx. Run convert.py in Facerigger.')
  }
  bytes=new Uint8Array(await res.arrayBuffer())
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

async function predict(frame) {
  const feeds={t0:new ort.Tensor('uint8',rgb(frame,252),[1,252,252,3])}
  let out
  try {
    out=await gmr.run(feeds)
    validate(out)
  } catch(e) {
    if(out)Object.values(out).forEach(t=>t.dispose())
    if(backend!=='WebGPU' || !bytes)throw e
    console.warn('Retrying on CPU',e)
    await gmr.release().catch(()=>{})
    gmr=await openSession(false)
    out=await gmr.run(feeds)
    validate(out)
  }
  bytes=null
  const params=Object.fromEntries(Object.entries(out).map(([k,v])=>[k,v.data.slice()]))
  Object.values(out).forEach(t=>t.dispose())
  return params
}

onmessage = async ({data:{engine,frame,box,expression}})=>{
  try {
    if(engine) {
      rt = await import(base+'/+esm')
      await rt.loadLiteRt(base+'/wasm/')
      if(engine!=='fit') glr = await compile('glr')
      if(engine==='gmr'||engine==='fit') mapper = await compile('gnm-expression-mapper')
      if(engine==='gmr'){
        postMessage({status:'Loading GMR · 300 MB…'})
        gmr=await loadGmr()
      }
      if(engine==='fit'){
        const [weights]=await run(mapper,expression)
        postMessage({weights})
      }else postMessage({ready:true})
      return
    }
    const [params,results]=await Promise.all([
      gmr ? predict(frame) : null,
      run(glr,rgb(frame,448))
    ])
    const points=results.find(a=>a.length===1458)
    const variances=results.find(a=>a.length===729)
    if(!gmr)return postMessage({box,points})

    const [weights]=await run(mapper,params.expression)
    postMessage({box,points,weights,backend,fit:{points,variances,...params}})
  } catch(e) {
    postMessage({error:String(e.message || e).slice(0,140)})
  } finally {
    frame?.close()
  }
}


