// Opt-in, local only. Avoid synchronous GPU readbacks and discard disjoint timings.
export function profiler(renderer,context){
 const gl=renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
 const pending=[];
 let active=null,previous=0,lastRender=0,started,frames,skips,cost,views,longTasks;
 function reset(){
   started=performance.now();frames=skips=longTasks=0;views=new Set();
   cost={raf:[],frame:[],audio:[],motion:[],displays:[],updates:[],submit:[],gpu:[]};
 }
 reset();
 if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
   new PerformanceObserver(list=>{longTasks+=list.getEntries().length}).observe({type:'longtask'});
 }
 const round=n=>Math.round(n*100)/100;
 function report(){
   const seconds=(performance.now()-started)/1000;
   const ms={};
   for(const [name,values] of Object.entries(cost)){
     if(!values.length)continue;
     const a=values.sort((a,b)=>a-b);
     ms[name]=[.5,.95,.99].map(p=>round(a[Math.floor(a.length*p)]));
   }
   const {render,memory}=renderer.info;
   const eyes=renderer.xr.isPresenting?renderer.xr.getCamera().cameras.map(c=>[c.viewport.z,c.viewport.w]):undefined;
   const data={seconds:round(seconds),fps:round(frames/seconds),frames,idleSkips:skips,longTasks,
     views:[...views],...context(),eyePixels:eyes,resolution:[gl.drawingBufferWidth,gl.drawingBufferHeight],
     calls:render.calls,triangles:render.triangles,...memory,gpuSamples:cost.gpu.length,
     ms_p50_p95_p99:ms};
   window.studioLastReport=JSON.stringify(data);
   console.log('[UMD perf] '+window.studioLastReport);
   reset();
   return data;
 }
 window.studioPerf=report;
 console.info('UMD reports every 8s. studioPerf() ends a sample early. Copy the last with copy(studioLastReport).');
 document.addEventListener('visibilitychange',()=>{reset();previous=lastRender=0});
 return {
   tick(now,draw){
     if(previous)cost.raf.push(now-previous);
     previous=now;
     if(!draw){skips++;return}
     if(lastRender)cost.frame.push(now-lastRender);
     lastRender=now;
     views.add(document.querySelector('h1').textContent);
   },
   mark(key,start){cost[key].push(performance.now()-start)},
   begin(){
     if(!ext)return;
     if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
       for(const q of pending)gl.deleteQuery(q);
       pending.length=0;
     }
     while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
       const q=pending.shift();
       cost.gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);
       gl.deleteQuery(q);
     }
     if(pending.length<4&&frames%4===0){
       active=gl.createQuery();
       if(active)gl.beginQuery(ext.TIME_ELAPSED_EXT,active);
     }
   },
   end(){
     if(active){gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push(active);active=null}
     frames++;
     if(performance.now()-started>=8000)report();
   }
 };
}
