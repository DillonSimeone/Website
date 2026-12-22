// The sequencer and the animated controls share a 100 BPM transport.
const step=.15, roots=[45,41,48,43], arp=[0,7,12,15,19,12,7,10];
const chord=b=>[0,roots[b]===45?3:4,7,14];
function score(i){
 const b=Math.floor(i/16)%4, root=roots[b], beat=i%16;
 const notes=[];
 if(beat%4===0||beat===14)notes.push(['kick',0,.29,.35]);
 if(beat%2===0)notes.push(['hat',0,.09,beat%4?.055:.027]);
 if(beat%4===2||beat===0)notes.push(['bass',root-12+(beat===10?7:0),.255,.15]);
 if(beat===0||beat===7||beat===12)
   chord(b).forEach(n=>notes.push(['piano',root+12+n,1.19,.05]));
 if(beat%4!==1){
   const n=arp[(i+Math.floor(i/16))%8];
   notes.push(['lead',root+12+(n===15&&b?16:n),.29,.046]);
 }
 return notes;
}
export function transport(report){
 let ctx,bus,analysis,input,stream,source,noise,next=0,epoch=performance.now()/1000;
 let mode='off',playing=false,request=0,explicit=false;
 const spectrum=new Uint8Array(512),wave=new Float32Array(1024);
 const sound=document.querySelector('#sound'),select=document.querySelector('#react');
 const time=()=>performance.now()/1000-epoch;
 async function audio(){
   if(!ctx){
     ctx=new AudioContext();
     bus=ctx.createGain();bus.gain.value=0;
     const limiter=ctx.createDynamicsCompressor();
     bus.connect(limiter);limiter.connect(ctx.destination);
     analysis=ctx.createAnalyser();analysis.fftSize=1024;analysis.smoothingTimeConstant=.45;
     limiter.connect(analysis);
     input=ctx.createAnalyser();input.fftSize=1024;input.smoothingTimeConstant=.38;
     noise=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.12),ctx.sampleRate);
     const data=noise.getChannelData(0);
     for(let i=0;i<data.length;i++)data[i]=2*Math.random()-1;
   }
   await ctx.resume();
 }
 function play(t,i,[type,n,d,v]){
   const gain=ctx.createGain(),g=gain.gain;
   gain.connect(bus);g.setValueAtTime(.00001,t);g.linearRampToValueAtTime(v,t+.007);
   g.exponentialRampToValueAtTime(.00001,t+d);
   if(type==='hat'){
     const s=ctx.createBufferSource(),f=ctx.createBiquadFilter();s.buffer=noise;
     f.type='highpass';f.frequency.value=6100;s.connect(f).connect(gain);s.start(t);return;
   }
   const freq=440*2**((n-69)/12);
   const osc=(shape,harmonic,level,path=gain)=>{
     const o=ctx.createOscillator(),amp=ctx.createGain();o.type=shape;
     o.frequency.value=freq*harmonic;amp.gain.value=level;
     o.connect(amp).connect(path);o.start(t);o.stop(t+d+.01);return o;
   };
   if(type==='kick'){
     const o=osc('sine',1,1);o.frequency.setValueAtTime(151,t);o.frequency.exponentialRampToValueAtTime(43,t+.096);
   }else if(type==='piano'){
     osc('sine',1,1);osc('sine',1.003,.39);osc('sine',2.002,.38);osc('sine',3.009,.14);
   }else{
     const f=ctx.createBiquadFilter();f.connect(gain);f.Q.value=1.6;
     const cut=.5+.5*Math.sin(i*.32);
     f.frequency.setValueAtTime(freq*(4+8*cut),t);f.frequency.exponentialRampToValueAtTime(freq*1.45,t+d*.75);
     osc('sawtooth',1,.66,f);osc('triangle',1.006,.61,f);
   }
 }
 function schedule(){
   if(!playing)return;
   const now=time();next=Math.max(next,Math.ceil(now/step));
   while(next*step<now+.13){
     for(const note of score(next))play(ctx.currentTime+next*step-now,next,note);
     next++;
   }
 }
 setInterval(schedule,40);
 function mute(){
   playing=false;sound.setAttribute('aria-pressed','false');sound.textContent='Sound off';
   if(bus)bus.gain.setTargetAtTime(0,ctx.currentTime,.012);
 }
 sound.onclick=async()=>{
   if(playing)return mute();
   try{
     await audio();playing=true;next=Math.ceil(time()/step);schedule();
     bus.gain.setTargetAtTime(.8,ctx.currentTime,.015);
     sound.setAttribute('aria-pressed','true');sound.textContent='Sound on';
     if(!explicit&&mode==='off'){select.value='synth';change()}
   }catch{report('Audio unavailable in this browser')}
 };
 function release(){
   source?.disconnect();source=null;
   stream?.getTracks().forEach(t=>t.stop());stream=null;
 }
 async function change(){
   const id=++request,choice=select.value;
   release();mode='off';report('Click the curtains or door');
   if(choice==='synth'){
     mode=choice;if(!playing)report('Turn sound on to drive the visuals');return;
   }
   if(choice!=='mic')return;
   try{
     await audio();if(id!==request)return;
     const mic=await navigator.mediaDevices.getUserMedia({audio:true});
     if(id!==request){mic.getTracks().forEach(t=>t.stop());return}
     stream=mic;source=ctx.createMediaStreamSource(mic);source.connect(input);
     stream.getTracks()[0].onended=()=>{if(id===request){select.value='off';change()}};
     mode='mic';report('Mic active · local analysis only');
   }catch{
     if(id===request){release();select.value='off';report('Mic unavailable · check permission and HTTPS')}
   }
 }
 select.onchange=()=>{explicit=true;return change()};
 window.addEventListener('pagehide',()=>{mute();++request;release();mode='off';select.value='off'});
 let bass=0,level=0,bright=0,last=-1,notes=[];
 return dt=>{
   const t=time(),i=Math.floor(t/step);
   if(last!==i){notes=score(i);last=i}
   const a=mode==='synth'&&playing?analysis:mode==='mic'?input:null;
   if(a){a.getByteFrequencyData(spectrum);a.getFloatTimeDomainData(wave)}
   else{spectrum.fill(0);wave.fill(0)}
   let lo=0,hi=0,rms=0;
   for(let j=0;j<wave.length;j++)rms+=wave[j]*wave[j];
   for(let j=1;j<=4;j++)lo=Math.max(lo,spectrum[j]);
   for(let j=12;j<129;j++)hi=Math.max(hi,spectrum[j]);
   const smooth=(x,y)=>x+(y-x)*(1-Math.exp(-dt*(x<y?55:10)));
   level=smooth(level,Math.min(1,Math.sqrt(rms/wave.length)*(mode==='mic'?24:10)));
   bass=smooth(bass,Math.pow(lo/255,3)*Math.min(1,level*4));
   bright=smooth(bright,(hi/255)**2);
   return {t,i,notes,pulse:Math.exp(-18*(t-i*step)),bass,level,bright,wave,spectrum,active:!!a};
 };
}
