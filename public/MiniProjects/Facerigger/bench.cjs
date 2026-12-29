// Local Chrome replay. Keep crops, predictions and timestamps in browser memory.
const {chromium}=require('./.work/node_modules/playwright-core')
const fs=require('node:fs'), http=require('node:http')
const compare=process.argv[2]==='compare'
const quality=compare||process.argv[2]==='quality'
if(!['quality','live','compare','profile'].includes(process.argv[2])||process.argv.length<4)
 throw Error('Use node bench.cjs quality 224 or node bench.cjs live q4 224:2:67')
// Profile only the benchmark workers. Keep the shipped runtime unchanged.
let glBatch=16,batch=16,cache=false,packed=false
const profile=process.argv[2]==='profile'
const counters=`
let writes=0, submits=0, dispatches=0, submitMs=0
const queue=GPUQueue.prototype, pass=GPUComputePassEncoder.prototype
const write=queue.writeBuffer
queue.writeBuffer=function(...args){writes++;write.apply(this,args)}
const submit=queue.submit, dispatch=pass.dispatchWorkgroups
queue.submit=function(buffers){
 const start=performance.now()
 submit.call(this,buffers)
 submitMs+=performance.now()-start
 submits++
}
pass.dispatchWorkgroups=function(x,y,z){
 dispatches++
 dispatch.call(this,x,y,z)
}
`
const server=http.createServer((req,res)=>{
  if(req.url==='/favicon.ico')return res.writeHead(204).end()
  const file=req.url.slice(1)||'index.html'
  if(!/^[\w.-]+\.(js|mjs|html|css|glb|json|bin|onnx|tflite|in|wasm)$/.test(file)||!fs.existsSync(file))return res.writeHead(404).end()
  res.setHeader('Content-Type',({js:'text/javascript',mjs:'text/javascript',html:'text/html',css:'text/css',json:'application/json'})[file.split('.').pop()]||'application/octet-stream')
  if(profile&&file==='tracker.js')return res.end(counters+fs.readFileSync(file,'utf8')
    .replace("packed=mode==='fast'", "packed="+packed)
    .replace("if(packed){", "if(true){")
    .replace("engine==='glr'?128:32","engine==='glr'?"+glBatch+":"+batch)
    .replace('self.gnmUniformCache=true','self.gnmUniformCache='+cache)
    .replace("mode==='fast'?'ort-gmr.js':ortBase+'ort.all.min.js'", "'ort-gmr.js'")
    .replace('async function landmarks(input){','async function landmarks(input){writes=submits=dispatches=submitMs=0;')
    .replace('return {points,variances,glrBackend,glrMs:', 'return {points,variances,glrBackend,writes,submits,dispatches,submitMs,glrMs:')
    .replace('const gmrStart=', 'writes=submits=dispatches=submitMs=0;const gmrStart=')
    .replace('timings.GMR=prediction.ms','Object.assign(timings,{GMR:prediction.ms,writes,Lwrites:landmark.writes,submits,dispatches,submitMs,Lsubmits:landmark.submits,Ldispatches:landmark.dispatches,LsubmitMs:landmark.submitMs})'))
  if(file==='app.js')return res.end(fs.readFileSync(file,'utf8')
    .replace('function measure(name,ms){','window.log={}; window.crops=[]; function measure(name,ms){(window.log[name]??=[]).push(ms);')
    .replace('const frame=await createImageBitmap(video',quality?'if(window.collect)window.crops.push({time:video.currentTime,bitmap:createImageBitmap(video,...box,size)});const frame=await createImageBitmap(video':'const frame=await createImageBitmap(video'))
  if(quality&&file==='tracker.js')return res.end(fs.readFileSync(file,'utf8')
    .replace('const pending=landmarkWorker?', 'const pending=stamp.cached|| (landmarkWorker?')
    .replace(':landmarks(large)',':landmarks(large))')
    .replace('postMessage({...meta,...result,pipelined:false})','postMessage({...meta,...result,raw:params.expression,heads:params,pipelined:false})'))
  fs.createReadStream(file).pipe(res)
})
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']})
 try{
 const page=await browser.newPage()
 page.on('pageerror',e=>console.error(e.message))
 page.on('requestfailed',r=>console.error(r.url(),r.failure()))
 page.on('console',m=>{if((m.type()==='error'||m.text().includes('Native'))&&!/^(INFO|WARNING|2026)/.test(m.text())) console.error(m.text().slice(0,180))})
 const specs=process.argv.slice(3)
 for(const row of quality?['q4']:specs){
 const [v,lanes='1',spacing='67',mode='gpu',size='16',uniforms,kernel='tile',avatar='mpfb']=row.split(':')
 cache=uniforms?.includes('cache')||false
 packed=uniforms?.includes('pack')||false
 const sizes=size.split('-').map(Number)
 batch=sizes[0]
 glBatch=sizes[1]||batch
 if(![batch,glBatch].every(n=>[4,8,16,32,64,128].includes(n)))throw Error('Invalid dispatch batch')
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.waitForFunction(()=>!document.querySelector('#camera').disabled)
 await page.selectOption('#engine','gmr')
 if(await page.inputValue('#avatar')!==avatar)await page.selectOption('#avatar',avatar)
 await page.locator('#variant').evaluate((select,value)=>{
   if(!Array.from(select.options).some(o=>o.value===value))select.add(new Option(value,value))
   select.value=value
 select.dispatchEvent(new Event('change'))
 },v)
 await page.locator('#glrMode').evaluate((select,value)=>{
   if(!Array.from(select.options).some(o=>o.value===value))select.add(new Option(value,value))
   select.value=value
 },mode)
 await page.selectOption('#gmrMode',kernel)
 await page.selectOption('#lanes',lanes)
 if(lanes!=='1')await page.selectOption('#spacing',spacing)
 await page.setInputFiles('#clip','dillonfacetest.mkv')
 try{
 await page.waitForFunction(()=>window.log.GNM?.length>=10,{},{timeout:60000})
 await page.evaluate(()=>{window.log={};window.collect=true;window.startTime=performance.now()})
 await page.waitForTimeout(16800)
 console.log(row,await page.evaluate(kernel=>{
 const d=performance.now()-window.startTime
 if(!document.querySelector('#status').textContent.includes('GLR WebGPU FP32 · GMR Q4 '+(kernel==='native'?'Native ':'')+'WebGPU · WebGPU fit'))throw Error('WebGPU fit required')
 window.collect=false
 const metrics={accepted:window.log.GNM.length}
 for(const k of ['GNM','Display','Camera','Round trip','GMR','  Encode','  GPU wait','  ORT','  Heads','GLR','Fit','  Gram','  Solve','  Other','Mapper','Sculpt','Mesh','To mesh','Inference','Worker','RGB','MediaPipe','submits','dispatches','submitMs','Lsubmits','Ldispatches','LsubmitMs','writes','Lwrites']){
 if(!window.log[k])continue
 const a=window.log[k].sort((a,b)=>a-b)
 metrics[k]=['GNM','Display','Camera','Mesh'].includes(k)?+(1000*a.length/d).toFixed(2):[.5,.95].map(q=>+(a[Math.ceil(a.length*q)-1]).toFixed(2))
 }
 return [document.querySelector('#status').textContent,metrics]
 },kernel))
 await page.click('#camera')
 }finally{console.log(await page.locator('#status').innerText())}
 }
 const ref=compare&&specs.every(s=>s.endsWith(':fast:native'))?'q4:fast:tile':'q4'
 if(quality)for(const spec of [...(compare?[ref]:['q4','q4']),...specs]){
 const result=await page.evaluate(async ([spec,compare])=>{
 const [variant,mode='gpu',kernel='tile']=spec.split(':')
 if(window.crops.length<10)throw Error('Too few crops')
 const cached=!compare&&!!window.crops[0].cached
 const w=new Worker('tracker.js')
 function run(m,t=[]){return new Promise((resolve,reject)=>{
 const timeout=setTimeout(()=>reject(Error('Worker timeout')),60000)
 w.onerror=e=>reject(Error(e.message))
 w.onmessage=({data})=>{if(data.status)return;clearTimeout(timeout);if(data.error)reject(Error(data.error));else resolve(data)}
 w.postMessage(m,t)
 })}
 await run({engine:'gmr',variant,tiled:true,native:kernel==='native',mode,steps:1})
 const mean=a=>a.reduce((x,y)=>x+y,0)/a.length
 const err=(a,b)=>Array.from(a,(x,i)=>Math.abs(x-b[i]))
 const rows=[]
 for(const frame of window.crops){
 const bitmap=await createImageBitmap(await frame.bitmap)
 const d=await run({frame:bitmap,stamp:{cached:compare?null:frame.cached}},[bitmap])
 if(!d.fit.rms||d.backend!==(kernel==='native'?'Native WebGPU':'WebGPU')||d.glrBackend!=='WebGPU FP32'||!d.weights.every(Number.isFinite))throw Error('Invalid backend or fit')
 frame.cached??={points:d.points,variances:d.fit.variances,glrBackend:d.glrBackend}
 const b=frame.base??=d
 const diff=err(b.weights,d.weights)
 const delta=i=>diff[i]
 const peak=(group)=>Math.max(...group.map(delta))
 const eye=[12,13], brow=[0,1,22,23,57,58], smile=[32,33]
 const headErrors=Object.fromEntries(['rotations','identity','translation'].map(k=>[k,Math.max(...err(b.heads[k],d.heads[k]))]))
 rows.push({...headErrors,tongue:d.weights[63],innerBrow:Math.max(d.weights[22],d.weights[23]),outerBrow:Math.max(d.weights[57],d.weights[58]),maxWeight:Math.max(...diff),px:mean(err(b.points,d.points)),worstPx:Math.max(...err(b.points,d.points)),glr:d.timings.GLR||0,raw:mean(err(b.raw,d.raw)),fit:mean(err(b.fit.expression,d.fit.expression)),mae:mean(diff),jaw:diff[24],blink:peak(eye),brow:peak(brow),smile:peak(smile),rms:d.fit.rms[1],gmr:d.timings.GMR})
 }
 w.terminate()
 return [cached?'cached GLR':'with GLR',rows.length-3,Object.fromEntries(Object.keys(rows[0]).map(k=>{
 const a=rows.slice(3).map(r=>r[k]).sort((a,b)=>a-b)
 return [k,[mean(a),a[Math.ceil(.95*a.length)-1],a.at(-1)].map(x=>+x.toFixed(8))]
 }))]
 },[spec,compare])
 console.log(spec,JSON.stringify(result))
 }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close())

