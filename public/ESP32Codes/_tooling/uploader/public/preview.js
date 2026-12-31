// One shared analyser and animation clock. Audio stays in this tab.
const EmberPreview=(()=>{
  let view, mic, request=0, pending=false, error='', frame, previous=0, lastTile=0;
  let paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp=x=>Math.min(1,Math.max(0,x));
  const edges=[62.5,187.5,375,687.5,1250,2375,4500,7500,8000];
  const demoNotes=[125,330,625,2200,440,6800,180,1200];
  const empty=()=>({bands:Array(8).fill(0),vu:0,beat:0,pitch:0,hz:0,level:0,rings:[]});
  const avg=[0,0,0],next=[0,0,0];
  let signal=empty(), floor=0, lastTrigger=-10, lastHz=0, quiet=0;
  function reset() {
    avg.fill(0);next.fill(0);signal=empty();floor=0;lastTrigger=-10;lastHz=0;quiet=0;
  }
  function stopMic() {
    ++request;
    pending=false;
    if (mic) {
      mic.stream.getTracks().forEach(track=>track.stop());
      mic.context.close();
      mic=null;
    }
    reset();
    updateButton();
  }
  function updateButton() {
    if (!view) return;
    view.button.textContent=mic?'Stop Mic In':pending?'Cancel':'Use Mic In';
    view.button.setAttribute('aria-pressed',!!mic);
    view.note.textContent=error || (mic?''
      :'Demo sound · enable Mic In for a local sound check.');
  }
  async function connect() {
    if (pending || mic) return stopMic();
    const id=++request;
    pending=true;error='';updateButton();
    let stream,context;
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:{
        echoCancellation:false,autoGainControl:false,noiseSuppression:false
      }});
      if (request!==id) return;
      context=new AudioContext();
      await context.resume();
      if (request!==id) return;
      const source=context.createMediaStreamSource(stream), analyser=context.createAnalyser();
      analyser.fftSize=1024;analyser.smoothingTimeConstant=.25;
      source.connect(analyser);
      mic={context,stream,source,analyser,wave:new Float32Array(1024),bins:new Float32Array(512)};
      stream.getAudioTracks()[0].onended=()=>{if (id===request) stopMic();};
      reset();
    } catch {
      if (id===request) error='Mic unavailable · check browser permission on localhost. Demo sound is active.';
    } finally {
      if (stream && mic?.stream!==stream) stream.getTracks().forEach(track=>track.stop());
      if (context && mic?.context!==context) context.close();
      if (id===request) {pending=false;updateButton();}
    }
  }
  function sample(t,dt) {
    const s=signal;
    if (!mic) {
      const k=Math.floor(t/1.4), phase=t/1.4-k;
      s.hz=demoNotes[k%8];
      s.beat=Math.exp(-5*phase);
      s.level=s.beat*[4200,8000,2500,12500][k%4];
      s.bands=s.bands.map((_,i)=>.1+.8*Math.pow(.5+.5*Math.sin(i*1.3+t*(2+i*.35)),2));
      s.vu=.15+.75*s.beat;
    } else {
      const {analyser,wave,bins,context}=mic;
      analyser.getFloatTimeDomainData(wave);
      analyser.getFloatFrequencyData(bins);
      let total=0,prev=wave[0],hp=0;
      const decay=Math.pow(.97,16000/context.sampleRate);
      for (const value of wave) {
        hp=value-prev+hp*decay;prev=value;total+=Math.abs(hp);
      }
      // Same approximate scale as C3 ADC centre * MAD scale * default gain.
      s.level=.45*s.level+.55*total/wave.length*2048*8*1.5;
      const vu=clamp(s.level/6500);
      s.beat=vu-s.vu>.08?1:s.beat*Math.exp(-8*dt);
      s.vu=vu;
      s.bands.fill(0);
      let best=-Infinity,b=0;
      s.hz=0;
      for(let i=1;i<bins.length;i++) {
        const hz=i*context.sampleRate/analyser.fftSize;
        if (hz<edges[0]) continue;
        if (hz>=8000) break;
        while (hz>=edges[b+1]) ++b;
        s.bands[b]=Math.max(s.bands[b],clamp((bins[i]+76)/56));
        const score=bins[i]-(hz<90?11:0);
        if (score>best) {best=score;s.hz=hz;}
      }
    }
    s.pitch=s.bands.indexOf(Math.max(...s.bands))/7;
    const cfg=view.state;
    const sun=cfg.tunes?.['Bass Sun'];
    const transition=sun?.[6]??1600;
    s.sunHue??=0;s.sunPower??=0;
    if(s.hz && s.level>10) s.sunHue+=(.79*clamp(Math.log2(s.hz/62.5)/7)-s.sunHue)*
      (transition?1-Math.exp(-dt*1000/transition):1);
    const bass=SunResponse.fill(s.level,sun?.[7]??1000,sun?.[8]??7000,sun?.[9]??1);
    s.sunPower=SunResponse.follow(s.sunPower,bass,sun?.[0]??100,dt);
    const minimum=view.name==='Cymatic Cube'?cfg.rippleThreshold:
      cfg.tunes?.[view.name]?.[7]??(view.name==='Bass Sun'?1000:0);
    const excess=s.level-cfg.rippleThreshold, volume=clamp(excess/cfg.ringRange);
    const light=cfg.volumeBrightness ? .08+.92*volume : 1;
    for (const r of s.rings) {
      const boost=cfg.ringSpeed*.01*(1+volume*cfg.speedBoost*.01);
      r.radius+=dt*Math.max(r.speed,volume>.05?boost:0);
      if (r.radius<.03) r.level=Math.max(r.level,light);
    }
    const bandEdges=[0,1,4,8];
    for (let b=0;b<3;b++) {
      let energy=0,peak=0,hz=0;
      for(let i=bandEdges[b];i<bandEdges[b+1];i++) {
        const mag=s.bands[i];
        energy+=mag;
        if (mag>peak) {peak=mag;hz=s.hz>=edges[i]&&s.hz<edges[i+1]?s.hz:Math.sqrt(edges[i]*edges[i+1]);}
      }
      avg[b]+=(energy-avg[b])*(1-Math.pow(.94+b*.01,dt/.016));
      if (excess<=0 || !peak || t<next[b]) continue;
      if (energy<=avg[b]*(1.3+.05*b)+.001 && t-lastTrigger<cfg.ringGap*.001/(1+3*volume)) continue;
      const ring=PreviewPatterns.ring(hz,light,t,cfg,volume);
      ring.radius=-.1;
      ring.speed*=[.8,1.35,2][b];
      s.rings.unshift(ring);
      s.rings.length=Math.min(8,s.rings.length);
      lastTrigger=t;
      next[b]=t+[.13,.09,.055][b]*cfg.ringGap/720;
    }
    view.level.style.width=100*clamp(s.level/15000)+'%';
    view.marker.style.left=100*minimum/15000+'%';
    const pad=n=>String(Math.round(n)).padStart(5,'0');
    view.readout.textContent=(mic?'Live':'Demo')+' · '+pad(s.level)+'/'+pad(minimum)+' · '+pad(s.hz)+' Hz';
    view.screen.classList.toggle('hit',t-lastTrigger<.22 && view.name==='Cymatic Cube');
    if (view.launch && s.rings.length) view.launch.textContent='Last ring · '+Math.round(s.rings[0].level*100)+'% brightness · '+s.rings[0].speed.toFixed(2)+' radii/s';
  }

  function paint(canvas,name,t,mini) {
    const matrix=view.group(name)===2;
    const n=mini?64:Math.max(1,Math.min(1200,view.state.count));
    const faces=Math.ceil(n/64);
    const columns=matrix?Math.min(5,faces):Math.min(mini?8:60,n);
    const rows=matrix?Math.ceil(faces/columns):Math.ceil(n/columns);
    const cols=matrix?columns*9-1:columns, lines=matrix?rows*9-1:rows;
    const w=canvas.width,h=canvas.height;
    const dx=Math.min(w/cols,matrix?h/lines:mini?6:24);
    const dy=matrix?dx:Math.min(h/lines,mini?6:22);
    const x0=(w-cols*dx+dx)/2,y0=(h-lines*dy+dy)/2;
    const tune=view.state.tunes?.[name];
    const dt=Math.min(.1,t-(canvas.last??t));
    canvas.last=t;
    canvas.phase=(canvas.phase??t)+dt*(tune?.[0]??100)/100;
    const fade=tune?.[5]?1-Math.exp(-dt*1000/tune[5]):1;
    canvas.history??=[];
    const ctx=canvas.getContext('2d');
    ctx.shadowBlur=0;
    ctx.clearRect(0,0,w,h);
    const gated=tune?.[7]>0 && signal.level<=tune[7] && name!=='Cymatic Cube' && name!=='Bass Sun';
    for(let i=0;i<n;i++) {
      let rgb=PreviewPatterns.pixel(name,i,n,name==='Cymatic Cube'?t:canvas.phase,signal,tune);
      if (fade<1 && canvas.history[i]) rgb=rgb.map((v,j)=>canvas.history[i][j]*(1-fade)+v*fade);
      canvas.history[i]=rgb;
    }
    if (!mini) {
      view.power.update(canvas.history,view.state,mic?'live':'demo',t,gated);
    }
    for(let i=0;i<n;i++) {
      const face=Math.floor(i/64);
      const x=matrix?(face%columns)*9+i%8:i%columns;
      const y=matrix?Math.floor(face/columns)*9+Math.floor(i%64/8):Math.floor(i/columns);
      const values=canvas.history[i].map((c,j)=>{
        const linear=mini ? (gated?0:clamp(c)) : view.power.channels[i*3+j]/255;
        return Math.round(245*Math.pow(linear,name==='Cymatic Cube'?.62:.5));
      });
      if (!mini && name==='Cymatic Cube') {
        ctx.shadowBlur=Math.max(...values)*.065;
        ctx.shadowColor='rgb('+values.join(',')+')';
      }
      ctx.fillStyle='rgb('+values.map((c,j)=>c+[10,16,24][j]).join(',')+')';
      ctx.beginPath();
      ctx.arc(x0+x*dx,y0+y*dy,Math.min(dx,dy)*.405,0,Math.PI*2);
      ctx.fill();
    }
  }
  function animate(ms) {
    frame=requestAnimationFrame(animate);
    if (!view || !view.screen.getClientRects().length || ms-previous<32 || paused) return;
    const t=ms/1000;
    sample(t,Math.min(.1,(ms-previous)/1000));
    previous=ms;
    paint(view.canvas,view.name,t,false);
    if (ms-lastTile>80) {
      for (const tile of view.tiles) paint(tile,tile.dataset.pattern,t,true);
      lastTile=ms;
    }
  }
  function mount(panel,state,name,group,power) {
    const screen=panel.querySelector('.preview');
    const find=q=>screen.querySelector(q);
    view={launch:find('.launch'),screen,state,name,group,power,canvas:find('canvas'),tiles:panel.querySelectorAll('.art'),
      button:find('.mic'),level:find('.meter i'),marker:find('.meter b'),note:find('.source'),readout:find('output')};
    find('h3').textContent=name;
    const pause=find('.motion');
    const label=()=>pause.textContent=paused?'Play preview':'Pause';
    pause.onclick=()=>{paused=!paused;label();};
    label();
    view.button.onclick=()=>{paused=false;label();connect();};
    updateButton();
    if (!frame) frame=requestAnimationFrame(animate);
    if (paused) {
      sample(1.5,.03);
      paint(view.canvas,name,1.5,false);
      for (const tile of view.tiles) paint(tile,tile.dataset.pattern,1.5,true);
    }
  }
  function clear() {
    stopMic();error='';view=null;cancelAnimationFrame(frame);frame=0;
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden) stopMic();});
  window.addEventListener('message',event=>{
    if(event.source===window.parent && event.data==='stop-mic') stopMic();
  });
  window.addEventListener('pagehide',stopMic);
  function refresh() {
    if (paused && view) {
      paint(view.canvas,view.name,view.canvas.last ?? 1.5,false);
    }
  }
  return {mount,clear,stopMic,refresh};
})();
