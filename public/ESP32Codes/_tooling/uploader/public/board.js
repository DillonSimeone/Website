const boardSetup = (() => {
  const wiring = document.getElementById('wiring');
  const tab = document.querySelector('[data-tab="setup"]');
  const panel = document.getElementById('console-setup');
  const matrixStatic=["Tile Bloom", "Polar Silk", "Solar Weave", "Prism Steps", "Moon Pool", "Lanterns", "Mint Rain", "Sunset", "Diamond Drift", "Silk Road"];
  const matrixSound=["Cymatic Cube", "Spectrum Towers", "Bass Sun", "Vocal Veil", "Crystal Rain", "Beat Diamonds", "Pitch Beacon", "Stereo Petals", "Level Tide", "Octave Orbit"];
  let advancedOpen=false,soundTab=true,selected;
  let category=0,pinsOpen=false;
  let model, state, key, patterns = [];
  let power;
  const help = {
    enabled:'Write this setup with the firmware. Leaving it off uses the project defaults.',
    audioReactive:'Use the board microphone for sound patterns. Mic In in this preview uses your computer microphone separately.',
    wifiEnabled:'Start Ember’s wireless access point. Turn it off for offline playback. Restoring wireless control then requires a USB flash.',
    portalEnabled:'Serve the controls, pattern editor and updates from the board. Requires Wi-Fi.',
    captive:'Ask phones to open the control page when joining Ember’s network. If nothing opens, browse to 192.168.4.1.',
    localControl:'Also join your local Wi-Fi so devices on that network can reach Ember. Enable Web UI for browser controls.',
    powerCap:'Dim the whole frame when its RGB total exceeds 9,000 per output. This limits brightness, not measured USB current. Idle pixels and the C3 still draw power.',
    volumeBrightness:'Make louder sounds launch brighter rings. Global brightness and the power cap still apply.',
    usbCdc:'Send development logs through native USB at boot. Leave this on for the uploader serial monitor.'
  };
  const demo=document.body?.dataset?.demo==='cube';
  fetch(demo?'../../../PlatformIO/03_Visuals_Art/Ember/DEMO_PATTERNS.json':'/api/ember/patterns').then(r=>r.json()).then(list=>{
    patterns = demo?list.map(x=>x.name):list;
    if (demo) {
      model=BoardProfiles.board('/03_Visuals_Art/Ember/firmware','esp32c3');
      key='ember.public.preview';
      state={...model.cube,brightness:255};
      category=2;
    }
    if (model?.ember) render();
  }).catch(()=>{ if (demo) panel.textContent='Unable to load the pattern studio.'; else if (model?.ember) render(); });

  function select(project, env) {
    const next = 'uploader.v1.' + project + '.' + env;
    if (key === next) return;
    EmberPreview.clear();
    selected=null;
    key = next;
    model = BoardProfiles.board(project,env);
    wiring.hidden = tab.hidden = !model;
    if (!model) {
      if (tab.classList.contains('active')) document.querySelector('[data-tab="build"]').click();
      return;
    }
    try { state = JSON.parse(localStorage.getItem(key)); } catch { state = null; }
    if (!state && model.ember && !model.c6) {
      try { state=JSON.parse(localStorage.getItem(key.replace(/esp32c3$/,'audio'))); } catch {}
    }
    if (!state) state = {...model.defaults,enabled:false};
    category=group(state.startup);
      soundTab=!matrixStatic.includes(state.startup);
    pinsOpen=false;
    render();
  }

  function check() {
    try {
      if (model.ember && !patterns.length) throw Error('Ember patterns unavailable. Refresh to retry.');
      BoardProfiles.encode(model,state,patterns);
      return '';
    } catch (e) { return e.message; }
  }

  function save() {
    if (demo) {render();return;}
    state.enabled = true;
    localStorage.setItem(key,JSON.stringify(state));
    render();
  }

  function menu(options, selected, update, label) {
    const el = document.createElement('select');
    el.setAttribute('aria-label',label);
    for (const [id,title] of options) el.add(new Option(title,id,false,id===selected));
    el.onchange = ()=>{ if (update(el.value)!==false) save(); };
    return el;
  }

  function node(tag,cls,text) {
    const el=document.createElement(tag);
    if (cls) el.className=cls;
    if (text!==undefined) el.textContent=text;
    return el;
  }

  function button(text,action,hint=text) {
    const el=node('button','',text);
    el.type='button';
    el.onclick=action;
    el.title=hint;
    el.setAttribute('aria-label',hint);
    return el;
  }

  function toggle(title,k,disabled=false) {
    const label=node('label','switch');
    const input=node('input');
    Object.assign(input,{type:'checkbox',checked:!disabled && !!state[k],disabled});
    input.onchange=()=>{
      state[k]=input.checked;
      if (k === 'wifiEnabled' && !input.checked) {
        state.localControl = false;
      }
      if (k==='enabled') {
        localStorage.setItem(key,JSON.stringify(state));
        render();
      } else {
        if (input.checked && ['ledEnabled','oledEnabled','knobEnabled'].includes(k)) pinsOpen=true;
        if (k==='localControl' && input.checked) {
          if (!state.wifiSSID) state.wifiSSID='Dolphin';
          if (state.wifiPass==null) state.wifiPass='alexander85';
        }
        if (k==='audioReactive' && input.checked && !(state.micADC>=0 || state.micData>=0)) pinsOpen=true;
        save();
      }
    };
    label.append(input,title);
    if (model.ember && help[k]) {
      const wrap = node('div','switch-help');
      const tip = node('div','switch-tip');
      tip.id = 'help-' + k;
      const info = node('button','help-dot','?');
      info.type = 'button';
      info.setAttribute('aria-label','Help for ' + title);
      input.setAttribute('aria-describedby',tip.id);
      info.setAttribute('aria-describedby',tip.id);
      const link = node('a','','Try Ember’s phone simulator ↗');
      link.href = 'https://dillonsimeone.com/Projects/Ember/index.html#simulator';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      tip.append(node('strong','',title),node('span','',help[k]),link);
      wrap.append(label,info,tip);
      const align = () => {
        const left = wrap.getBoundingClientRect().left;
        const edge = Math.min(window.innerWidth,panel.getBoundingClientRect().right);
        tip.style.left = Math.min(0,edge-left-tip.offsetWidth-10)+'px';
      };
      wrap.onpointerenter = align;
      wrap.onfocusin = () => {
        wrap.classList.remove('dismissed');
        align();
      };
      info.onclick = () => info.focus();
      wrap.onkeydown = event => {
        if (event.key === 'Escape') {
          document.activeElement.blur();
          wrap.classList.add('dismissed');
        }
      };
      wrap.onpointerleave = () => wrap.classList.remove('dismissed');
      return wrap;
    }
    return label;
  }

  function stepper(title,value,min,max,set,step=1) {
    const box=node('span','stepper');
    const input=node('input');
    Object.assign(input,{type:'number',value,min,max,inputMode:'numeric'});
    input.setAttribute('aria-label',title);
    const apply=n=>set(Math.max(min,Math.min(max,Math.round(n))));
    input.onchange=()=>{ if (input.value) apply(+input.value); else input.value=value; };
    input.onkeydown=e=>{ if(e.key==='Enter') input.blur(); };
    box.append(button('−',()=>apply(value-step),'Decrease '+title),input,button('+',()=>apply(value+step),'Increase '+title));
    return box;
  }

  function field(title,control) {
    const box=node('div','field');
    box.append(node('small','',title),control);
    return box;
  }

  function setupBar() {
    const bar=node('div','setup-top');
    const presets=[['','Load setup…'],['default','Firmware defaults']];
    if (model.cube) presets.push(['cube',model.c6?'6 panels · 384 · I²S off':'5 panels · 320 · MAX4466']);
    const saved=JSON.parse(localStorage.getItem(key+'.saved')||'[]');
    saved.forEach(({name},i)=>presets.push([String(i),name]));
    const picker=menu(presets,'',v=>{
      if (!v) return false;
      state=v==='default'?{...model.defaults,enabled:false}:{...(v==='cube'?model.cube:saved[+v].data)};
      selected=state.startup;
      category=group(state.startup);
      soundTab=!matrixStatic.includes(state.startup);
      if (v==='default') {
        localStorage.setItem(key,JSON.stringify(state));
        render();
        return false;
      }
    },'Load setup');
    const form=node('form','save-form');
    form.hidden=true;
    const input=node('input');
    Object.assign(input,{placeholder:'Setup name',required:true,maxLength:48});
    input.setAttribute('aria-label','Setup name');
    const submit=node('button','','Save');
    input.oninput=()=>submit.textContent=saved.some(s=>s.name===input.value.trim())?'Replace':'Save';
    form.onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if (!name || check()) return;
      const index=saved.findIndex(item=>item.name===name);
      saved[index<0?saved.length:index]={name,data:state};
      localStorage.setItem(key+'.saved',JSON.stringify(saved));
      render();
      panel.querySelector('.setup-info').textContent='Saved “'+name+'” in this browser.';
    };
    form.append(input,submit,button('Cancel',()=>form.hidden=true));
    bar.append(toggle('Include in flash','enabled'),picker,button('Save as…',()=>{
      form.hidden=false;
      input.focus();
    }),form);
    return bar;
  }

  const calibration = {channel:12, idle:0};
  function powerPanel(count) {
    const box = node('div','led-meter');
    const cells = {};
    const meter = LedPower.meter(count);
    for (const key of ['current','average','max']) {
      const row = node('div','led-reading');
      const amps = node('b','','… A');
      const watts = node('b','','… W');
      row.append(node('span','',key[0].toUpperCase()+key.slice(1)),amps,watts);
      box.append(row);
      cells[key] = {amps,watts};
    }
    const settings = node('details','led-model');
    const summary = node('summary');
    const explain = () => {
      summary.textContent = '5 V · '+calibration.channel+' mA/channel · '+calibration.idle+' mA idle/px';
    };
    explain();
    settings.append(summary);
    for (const [key,title] of [['channel','Full channel (mA)'],['idle','Idle per pixel (mA)']]) {
      const input = node('input');
      Object.assign(input,{type:'number',step:'any',min:key==='idle'?0:0.1,max:100,value:calibration[key]});
      const label = node('label','',title);
      input.onchange = () => {
        if (input.value && input.validity.valid) {
          calibration[key] = input.valueAsNumber;
          explain();
          savePreview();
        } else {
          input.value = calibration[key];
        }
      };
      label.append(input);
      settings.append(label);
    }
    settings.append(node('p','','Preview only. Includes mirrored lines. Excludes the controller. Average and Max cover frames since this preview or source started. Match your LED data sheet or meter.'));
    box.append(settings);
    let last = -Infinity;
    function update(pixels, config, source, t, gated) {
      const values = meter.sample(pixels,config,source,calibration.channel,calibration.idle,gated);
      if (t-last < .1 && t > last) {
        return;
      }
      last = t;
      for (const [key,cell] of Object.entries(cells)) {
        cell.amps.textContent = values[key].toFixed(3)+' A';
        cell.watts.textContent = (values[key]*5).toFixed(2)+' W';
      }
    }
    function savePreview() {
      last = -Infinity;
      EmberPreview.refresh();
    }
    return {box,update,channels:meter.channels};
  }

  function hardware() {
    const row=node('div','setup-fields');
    const { count, brightness } = model.contract.fields;
    if (model.ember) {
      const layouts=Array.from({length:9},(_,i)=>[String(64*(i+1)),(i+1)+' × 8×8 · '+64*(i+1)+' px']);
      row.append(field('Layout',menu([['','Custom strip'],...layouts],String(state.count),v=>{
        if (v) state.count=+v;
        else state.count=count.defaultValue;
      },'Panel layout')));
    }
    row.append(field(count.label,stepper('pixel count',state.count,count.min,count.max,n=>state.count=n)));
    if (model.ember) {
      const range=node('input');
      Object.assign(range,{type:'range',min:brightness.min,max:brightness.max,value:state.brightness});
      const label=field('Brightness · '+state.brightness,range);
      range.setAttribute('aria-label','Brightness');
      range.oninput=()=>{
        label.firstChild.textContent='Brightness · '+range.value;
        state.brightness=+range.value;
        EmberPreview.refresh();
      };
      range.onchange=save;
      const ceiling=BoardProfiles.fpsLimit(state.count,model.c6);
      const fps=field('LED line ceiling',node('strong','fps','≤ '+ceiling+' FPS'));
      fps.title='120 FPS target. Estimated from WS2812B data time and reset. Rendering, power limits and audio affect actual performance.';
      power = powerPanel(state.count);
      row.append(label,fps,field(state.powerCap===false?'LED estimate · uncapped':'LED estimate · capped',power.box));
    }
    if(demo) {panel.append(row);return;}
    const switches=node('div','switches');
    switches.append(toggle('Audio reactive','audioReactive'));
    if (model.ember) {
      state.powerCap??=true;
      switches.append(toggle('Wi-Fi','wifiEnabled'),toggle('Web UI','portalEnabled',!state.wifiEnabled),
        toggle('Captive portal','captive',!state.wifiEnabled||!state.portalEnabled),
        toggle('Local control','localControl',!state.wifiEnabled),
        toggle('Power cap','powerCap'));
    }
    if (!model.ember) {
      state.ledEnabled??=state.pin>=0;
      switches.append(toggle('LEDs','ledEnabled'),toggle('Speed knob','knobEnabled'),
        toggle('OLED','oledEnabled'),toggle('Mesh','meshEnabled'));
      if (state.meshEnabled) switches.append(toggle('Follower (off = master)','meshFollower'));
    }
    {
      const ssid=node('input');
      Object.assign(ssid,{type:'text',maxLength:32,placeholder:'Automatic',value:state.apSSID||''});
      ssid.setAttribute('aria-label','Wi-Fi access point name');
      ssid.disabled = model.ember && !state.wifiEnabled;
      ssid.className = 'access-point';
      ssid.oninput=()=>{state.apSSID=ssid.value.trim();};
      ssid.onchange=save;
      row.append(field('Wi-Fi access point name',ssid));
    }
    if (model.ember && state.wifiEnabled && state.localControl) {
      const staSsid=node('input');
      Object.assign(staSsid,{type:'text',maxLength:32,placeholder:'Dolphin',value:state.wifiSSID??'Dolphin'});
      staSsid.setAttribute('aria-label','Local control Wi-Fi SSID');
      staSsid.oninput=()=>{state.wifiSSID=staSsid.value;};
      staSsid.onchange=save;
      const staPass=node('input');
      Object.assign(staPass,{type:'password',maxLength:63,placeholder:'Password',value:state.wifiPass??'alexander85'});
      staPass.setAttribute('aria-label','Local control Wi-Fi password');
      staPass.oninput=()=>{state.wifiPass=staPass.value;};
      staPass.onchange=save;
      row.append(field('Local Wi-Fi SSID',staSsid),field('Local Wi-Fi password',staPass));
    }
    panel.append(row,switches);
  }

  function group(name) {
    if (matrixStatic.includes(name)||matrixSound.includes(name)) return 2;
    return ['Frequency Rainbow','Spectrum Bars','VU Meter','Beat Pulse','Bass Bloom','Pitch Painter','Treble Sparkle','Equalizer'].includes(name)?1:0;
  }

  function library() {
    const studio=node('div','studio'), catalog=node('section'), rail=node('section','queue');
    const tabs=node('div','categories');
    ['Static patterns','Sound reactive','8×8 matrix'].forEach((name,i)=>{
      const b=button(name,()=>{category=i;render();});
      b.setAttribute('aria-pressed',category===i);
      tabs.append(b);
    });
    const list=node('div','tiles');
    const queue=state.playlist.length?[...state.playlist]:[state.startup];
    if (!queue.includes(selected)) selected=state.startup;
    const times=new Map(queue.map((name,i)=>[name,state.durations?.[i]||0]));
    function commit(names) {
      state.startup=names[0];
      state.playlist=names.length>1?names:[];
      state.durations=state.playlist.map(n=>times.get(n)||0);
      save();
    }
    function place(name,before) {
      if (!patterns.includes(name)||name===before) return;
      if (group(name)===2 && state.count%64) state.count=64;
      selected=name;
      const names=queue.filter(n=>n!==name);
      names.splice(before?names.indexOf(before):names.length,0,name);
      commit(names);
    }
    function drag(el,name) {
      el.draggable=true;
      el.ondragstart=e=>e.dataTransfer.setData('text/plain',name);
    }
    function drop(el,before) {
      el.ondragover=e=>{e.preventDefault();e.stopPropagation();el.classList.add('over');};
      el.ondragleave=()=>el.classList.remove('over');
      el.ondrop=e=>{
        e.preventDefault();e.stopPropagation();
        studio.querySelectorAll('.over').forEach(x=>x.classList.remove('over'));
        place(e.dataTransfer.getData('text/plain'),before);
      };
    }
    patterns.forEach((name,i)=>{
      if (group(name)!==category || (category===2 && soundTab!==matrixSound.includes(name))) return;
      const tile=node('div','tile');
      const art=node('canvas','art');
      art.width=art.height=48;
      art.dataset.pattern=name;
      if (name===selected) tile.classList.add('featured');
      const solo=button(name,()=>{
        if (group(name)===2 && state.count%64) state.count=64;
        commit([name]);
      },'Play only '+name);
      solo.prepend(art);
      const queued=queue.includes(name);
      const add=button(queued?'✓':'+',()=>place(name),queued?'Already in playlist':'Add '+name);
      add.disabled=queued;
      tile.append(solo,add);
      drag(tile,name);
      list.append(tile);
    });
    catalog.append(tabs);
    if (category===2) {
      const sub=node('div','categories matrix-tabs');
      for (const sound of [false,true]) {
        const b=button(sound?'Sound reactive · 10':'Static · 10',()=>{soundTab=sound;render();});
        b.setAttribute('aria-pressed',sound===soundTab);
        sub.append(b);
      }
      catalog.append(sub);
    }
    catalog.append(node('p','hint','Click a title to play it alone. Drag or use + to queue.'),list);
    if (category===2 && state.count%64) catalog.append(node('p','hint','Choosing a matrix pattern sets one 64-pixel panel.'));
    const total=queue.reduce((sum,n)=>sum+(times.get(n)||state.cycleSec),0);
    rail.append(node('h3','',queue.length===1?'Playlist · solo':'Playlist · '+total+' s'),
      field('Set all · seconds',stepper('all durations',state.cycleSec,model.contract.fields.cycleSec.min,model.contract.fields.cycleSec.max,n=>{
        state.cycleSec=n;state.durations=state.playlist.map(()=>0);save();
      },5)));
    drop(rail);
    queue.forEach((name,i)=>{
      const slot=node('div','slot');
      const line=node('div','slot-title');
      const track=button(String(i+1).padStart(2,'0')+'   '+name,()=>{
        selected=name;render();
      },'Preview '+name);
      track.className='track';
      track.setAttribute('aria-pressed',selected===name);
      line.append(track);
      if (i) line.append(button('↑',()=>place(name,queue[i-1]),'Move '+name+' up'));
      if (queue.length>1) line.append(button('×',()=>commit(queue.filter(n=>n!==name)),'Remove '+name));
      slot.append(line);
      if (queue.length>1) slot.append(stepper(name+' seconds',times.get(name)||state.cycleSec,model.contract.fields.cycleSec.min,model.contract.fields.cycleSec.max,n=>{
        times.set(name,n);commit(queue);
      }),' s');
      drag(slot,name);
      drop(slot,name);
      rail.append(slot);
    });
    rail.append(node('p','hint','First plays on boot · drop here to append'));
    if (!state.audioReactive && queue.some(n=>group(n)===1 || matrixSound.includes(n)))
      rail.append(node('p','notice','Mic off · Cube uses ambient mode. Sound patterns need audio.'));
    if (queue.some(n=>group(n)===2) && state.count%64)
      rail.append(node('p','notice','Partial panel · choose a multiple of 64 for full tiles.'));
    studio.append(catalog,rail);
    const screen=node('div','preview');
    screen.innerHTML='<div class="preview-head"><h3></h3><button class="motion"></button></div>'+
      '<canvas width="960" height="206" aria-label="Simulated LEDs"></canvas>'+
      '<div class="soundcheck"><button class="mic"></button><output></output>'+
      '<div class="meter"><i></i><b></b></div></div><p class="source"></p>';
    const reactive=group(selected)===1||matrixSound.includes(selected);
    const options=BoardProfiles.patternOptions;
    const values=state.tunes?.[selected]?.slice()||options.map(x=>x[3]);
    if (values.length===7) values.push(selected==='Bass Sun'?1000:0,7000,1);
    const remember=()=>{state.tunes={...state.tunes,[selected]:values};};
    let redraw;
    if (reactive) {
      const controls=node('div','ring-controls');
      const meter=screen.querySelector('.meter');
      const slider=node('input');
      const cube=selected==='Cymatic Cube';
      Object.assign(slider,{type:'range',min:cube?100:0,max:15000,step:1,value:cube?state.rippleThreshold:values[7]});
      slider.setAttribute('aria-label','Trigger threshold');
      slider.title='Drag the marker to set the trigger threshold';
      slider.oninput=()=>{
        if (cube) state.rippleThreshold=+slider.value;
        else {
          values[7]=+slider.value;
          values[8]=Math.max(values[7]+1,values[8]);
          remember();
          redraw?.();
        }
      };
      slider.onchange=save;
      meter.append(slider);
      controls.append('Drag the meter marker to set the trigger');
      if(cube) controls.append(toggle('Volume → brightness','volumeBrightness'));
      screen.append(controls);
      if (!state.audioReactive) screen.append(node('p','notice','Preview uses sound. Enable Audio reactive to use these settings on the board.'));
    } else screen.classList.add('no-trigger');
    if(selected==='Bass Sun') {
      const plot=node('div','sun-graph');
      screen.append(plot);
      redraw=SunResponse.mount(plot,()=>values.slice(7),(peak,ramp,final)=>{
        values[8]=peak;values[9]=ramp;remember();
        if(final&&!demo) {
          state.enabled=true;
          localStorage.setItem(key,JSON.stringify(state));
          panel.querySelector('.setup-top input').checked=true;
          tab.textContent='Board setup • On';
          status();
        }
      });
    }
    if (selected==='Cymatic Cube') {
      screen.append(node('small','launch','Waiting for a ring…'));
      const tuning=node('div','tuning');
      for (const [key,title,min,max,initial] of BoardProfiles.ringOptions) {
        const control=node('input');
        Object.assign(control,{type:'range',min,max,value:state[key]??initial});
        control.setAttribute('aria-label',title);
        const display=field(title+' · '+control.value,control);
        control.oninput=()=>{
          state[key]=+control.value;
          display.firstChild.textContent=title+' · '+control.value;
        };
        control.onchange=save;
        tuning.append(display);
      }
      screen.append(tuning);
    } else {
      const grid=node('div','tuning');
      options.forEach(([title,min,max],i)=>{
        if(i===6 && selected!=='Bass Sun') return;
        const slider=node('input');
        Object.assign(slider,{type:'range',min,max,value:values[i]});
        slider.setAttribute('aria-label',title);
        const box=field(title+' · '+values[i],slider);
        slider.oninput=()=>{
          values[i]=+slider.value;
          state.tunes={...state.tunes,[selected]:values};
          box.firstChild.textContent=title+' · '+values[i];
        };
        slider.onchange=save;
        grid.append(box);
      });
      screen.append(grid,button('Reset '+selected,()=>{
        if(state.tunes) delete state.tunes[selected];
        save();
      }));

      if (selected==='Strobe') screen.append(node('p','notice','Preview softened. The LED pattern flashes at 5 Hz.'));
    }
    panel.append(screen,studio);
    EmberPreview.mount(panel,state,selected,group,power);
  }

  function render() {
    const {pins,roles,c6,ember}=model;
    state={usbCdc:true,cpuMHz:160,statsMs:1000,...Object.fromEntries(BoardProfiles.ringOptions.map(([k,,, ,v])=>[k,v])),volumeBrightness:true,wifiEnabled:true,portalEnabled:true,captive:true,rippleThreshold:1250,...state};
    if (demo) {
      panel.replaceChildren();
      hardware();
      library();
      return;
    }
    tab.textContent=state.enabled?'Board setup • On':'Board setup';
    panel.replaceChildren(setupBar());
    hardware();
    const details=node('details','pins');
    details.open=pinsOpen;
    details.ontoggle=()=>{if(details.isConnected) pinsOpen=details.open;};
    details.append(node('summary','','GPIO assignments · '+(c6?'FireBeetle 2 C6':'ESP32 C3')));
    details.insertAdjacentHTML('beforeend','<div class="pcb"><div class="chip"><strong></strong><small>GPIO · logical view</small></div></div>');
    const disclosures=node('div','board-options');
    disclosures.append(details);
    panel.append(disclosures);
    if (ember) {
      const advanced=node('details','advanced');
      advanced.open=advancedOpen;
      advanced.ontoggle=()=>{if(advanced.isConnected) advancedOpen=advanced.open;};
      const controls=node('div','setup-fields');
      controls.append(field('CPU frequency',menu([['160','160 MHz'],['80','80 MHz']],String(state.cpuMHz),v=>state.cpuMHz=+v,'CPU frequency')),
        field('Serial stats',menu([500,1000,2000,5000].map(n=>[String(n),n/1000+' s']),String(state.statsMs),v=>state.statsMs=+v,'Serial stats interval')),
        toggle('USB CDC on boot','usbCdc'));
      advanced.append(node('summary','','Advanced'),controls,node('p','hint',state.usbCdc?
        'Lower clock speeds can reduce FPS. Settings apply at boot.':'UART0 output at 115200 baud. USB serial logs will be unavailable.'));
      disclosures.append(advanced);
    }
    panel.append(node('div','setup-info'));
    const pcb = panel.querySelector('.pcb');
    pcb.querySelector('strong').textContent = c6 ? 'FireBeetle 2 · C6' : 'ESP32 · C3';
    if (c6) pcb.querySelector('small').textContent='Front · GPIO only';
    pins.forEach(pin=>{
      const label = document.createElement('label');
      const role = Object.keys(roles).find(k=>state[k]===pin);
      label.className = role ? 'assigned' : '';
      label.style.gridColumn = model.left.includes(pin)?1:3;
      label.title = model.contract.straps[pin] || 'GPIO '+pin;
      label.append(String(pin).padStart(2,'0'),menu([['','Unused'],...Object.entries(roles).filter(
        ([k])=>model.allowed(k,pin))],role||'',value=>{
          if (role) delete state[role];
          if (value) state[value]=pin;
          if (!ember && (role==='pin'||value==='pin')) state.ledEnabled=state.pin>=0;
        },'GPIO '+pin));
      pcb.append(label);
    });
    if (ember) library();
    status();
  }

  function drawWiring() {
    wiring.replaceChildren();
    const data = state.enabled ? state : model.defaults;
    const head = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = state.enabled ? 'GPIO · custom setup' : 'GPIO · firmware defaults';
    const edit = document.createElement('button');
    edit.className = 'neo-btn neo-btn-cyan btn-small';
    edit.textContent = 'Edit pins & startup';
    edit.onclick = ()=>{ tab.click(); panel.querySelector("details.pins").open=true; panel.scrollIntoView({block:'nearest'}); };
    head.append(title,edit);
    wiring.append(head);
    const pins = document.createElement('div');
    pins.className = 'signal-list';
    for (const [role,label] of Object.entries(model.roles)) {
      if (!(data[role]>=0)) continue;
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('aria-label','Edit '+label+' on GPIO '+data[role]);
      item.onclick = ()=>{
        tab.click();
        panel.querySelector('details.pins').open=true;
        const control = panel.querySelector('[aria-label="GPIO '+data[role]+'"]');
        control?.scrollIntoView({block:'center'});
        control?.focus({preventScroll:true});
      };
      const pin = document.createElement('b');
      pin.textContent = 'GPIO '+data[role];
      item.append(pin,label);
      if (role.startsWith('mic') && !data.audioReactive) {
        item.className='inactive';
        item.title='Saved pin · microphone off';
      }
      pins.append(item);
    }
    const mode = document.createElement('small');
    const startup = state.enabled ? [data.startup,...(data.playlist||[]).slice(1)].join(' → ')
      : 'Shifting Rainbow · auto-cycle';
    mode.textContent = [data.pin>=0 ? data.count+' pixels' : 'LED off',
      data.audioReactive?'Mic on':'Mic off',model.ember ? startup : ''].filter(Boolean).join('   /   ');
    wiring.append(pins,mode);
  }

  function status() {
    const info = panel.querySelector('.setup-info');
    drawWiring();
    const error = check();
    info.classList.toggle('invalid',!!error);
    const hazards = ModuleContracts.bootHazards(model.contract, state);
    const caution = hazards.map(hazard => hazard.message + ' ').join('');
    const mode = model.ember && !state.portalEnabled || model.ember && !state.wifiEnabled
      ? 'Web UI off. Reflash over USB to restore it. '
      : state.audioReactive === false && state.startup==='Cymatic Cube'
      ? 'Mic off · ambient cube ripples. ' : '';
    const setupHint = state.enabled ? mode : 'Setup off. Edits enable it automatically. ';
    const motor = model.c6 ? 'L298N, ENA and ENB jumpered' : 'single MOSFET';
    const wiringHint = model.ember ? '' : 'Haxel WiFi · '+motor+'. Wire I²S SEL externally.';
    info.textContent = error || (caution + setupHint + wiringHint).trim();
  }
  function payload() { return model && state.enabled ? state : undefined; }
  function validate() {
    if (!payload() || !check()) return true;
    tab.click();
    status();
    return false;
  }
  function adopt(submitted) {
    if (!model) return;
    state=submitted?{...submitted}:{...model.defaults,enabled:false};
    category=group(state.startup);
    render();
  }
  return {select,payload,validate,adopt};
})();
