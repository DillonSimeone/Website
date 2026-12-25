// Shared by the browser and upload server. Only emit known firmware fields.
const BoardProfiles = (() => {
  const patternOptions=[['Speed (%)', 10, 300, 100], ['Intensity (%)', 0, 250, 100], ['Saturation (%)', 0, 150, 100], ['Hue shift (°)', 0, 360, 0], ['Contrast (%)', 10, 250, 100], ['Afterglow (ms)', 0, 900, 0], ['Color transition (ms)', 0, 6000, 1600]];
  const ringOptions=[['ringSpeed', 'Base speed', 15, 150, 47], ['speedBoost', 'Volume → speed', 0, 300, 180], ['ringWidth', 'Ring width', 40, 200, 100], ['ringGap', 'Spacing (ms)', 180, 1800, 720], ['ringFade', 'Edge fade', 0, 100, 35], ['ringRange', 'Full brightness level above trigger', 500, 12000, 6000]];
  function board(project, env) {
    const dir = project.replaceAll('\\', '/');
    const ember = dir.endsWith('/03_Visuals_Art/Ember/firmware') && ['c6','audio','esp32c3'].includes(env);
    const haxel = dir.endsWith('/02_Audio_Haptics/Haxel/firmware') && ['c3WIFI','c6WIFI'].includes(env);
    if (!ember && !haxel) return null;
    const c6 = env.startsWith('c6');
    // DFR1075 front header order, omitting power, NC and duplicate SDA/SCL.
    const left = c6 ? [23,22,21,20,19,9,18,1,14,8,16,17] : [0,1,2,3,4,5];
    const right = c6 ? [5,4,3,2,15,6,7] : [6,7,8,9,10];
    const pins = [...left,...right].filter(n=>!haxel || n!==8);
    const roles = { pin:'LED data', micBCLK:'I2S clock', micWS:'I2S WS', micData:'Mic DO', micADC:'Analog mic' };
    if (haxel) Object.assign(roles,{knobPin:'Speed knob',oledSda:'OLED SDA',oledScl:'OLED SCL'});
    if (ember) Object.assign(roles, {micSel:'SEL low',micGnd:'Mic GND'});
    if (ember && c6) Object.assign(roles, {mirrorA:'LED mirror A',mirrorB:'LED mirror B'});
    if (haxel && c6) Object.assign(roles,{in1:'Motor A IN1',in2:'Motor A IN2',in3:'Motor B IN3',in4:'Motor B IN4'});
    else if (haxel) roles.gate = 'MOSFET gate';
    const defaults = {pin:5,count:30,brightness:255,startup:'Shifting Rainbow',playlist:[],cycleSec:15};
    if (haxel && c6) Object.assign(defaults,{pin:-1,in1:16,in2:17,in3:19,in4:20,count:20});
    else if (haxel) Object.assign(defaults,{gate:6,count:20});
    else if (env==='audio') Object.assign(defaults,{micADC:3,micGnd:4,count:100});
    defaults.audioReactive = !!(defaults.micData != null || defaults.micADC != null);
    function allowed(k,p) {
      if (k==='micADC'||k==='knobPin') return p<=4;
      if (haxel && k==='pin') return p>=(c6?4:2);
      if (haxel && (k==='gate'||k.startsWith('in'))) return !(c6?[9,15]:[2,9]).includes(p);
      return true;
    }
    const cube = ember && c6 ? {...defaults,pin:6,mirrorA:21,mirrorB:7,micBCLK:2,micWS:4,
      micData:22,micSel:5,count:384,brightness:255,startup:'Cymatic Cube',audioReactive:false}
      : ember ? {...defaults,count:320,micADC:3,micGnd:4,audioReactive:true,startup:'Cymatic Cube'} : null;
    return {ember,c6,pins,roles,defaults,allowed,left,cube};
  }

  function encode(model, input, patterns) {
    if (!model || !input) throw Error('Unsupported setup');
    const {roles, pins, ember} = model;
    const used = new Set(), config = {};
    for (const role of Object.keys(roles)) {
      const p = input[role] ?? -1;
      if (p !== -1) {
        if (!pins.includes(p) || used.has(p) || !model.allowed(role,p)) throw Error('Invalid or duplicate GPIO ' + p);
        used.add(p);
      }
      config[role] = p;
    }
    if (ember && config.pin < 0) throw Error('Assign LED data');
    const bridge = [config.in1,config.in2,config.in3,config.in4];
    if (config.gate === -1 || bridge.includes(-1)) throw Error('Assign all motor inputs');
    const i2s = [config.micBCLK,config.micWS,config.micData].filter(p=>p>=0).length;
    const adc = config.micADC >= 0;
    if (i2s && i2s !== 3) throw Error('Assign clock, WS and DO together');
    if (adc && (i2s || config.micADC>4)) throw Error('Use one mic only. Analog requires GPIO 0–4');
    if (config.micSel>=0 && !i2s || config.micGnd>=0 && !adc) throw Error('Assign a matching mic first');
    const enabled = input.audioReactive ?? !!(adc || i2s);
    if (typeof enabled !== 'boolean' || (enabled && !adc && !i2s))
      throw Error('Assign an I²S or analog mic, or switch Audio reactive off');
    function integer(key,min,max) {
      const v = input[key];
      if (!Number.isInteger(v) || v<min || v>max) throw Error(key+' must be '+min+'–'+max);
      return v;
    }
    const count = integer('count',1,ember?1200:100);
    const apSSID=input.apSSID??'';
    if (typeof apSSID!=='string' || /[\x00-\x1f]/.test(apSSID) || new TextEncoder().encode(apSSID).length>32)
      throw Error('Access point name must fit in 32 UTF-8 bytes');
    if (!ember) {
      for (const k of ['ledEnabled','oledEnabled','knobEnabled','meshEnabled','meshFollower'])
        if(input[k]!=null && typeof input[k]!=='boolean') throw Error('Invalid feature switch');
      if (input.ledEnabled && config.pin<0) throw Error('Assign LED data');
      if (input.oledEnabled && (config.oledSda<0||config.oledScl<0)) throw Error('Assign OLED SDA and SCL');
      if (input.knobEnabled && config.knobPin<0) throw Error('Assign speed knob to GPIO 0–4');
      return { 'config.json': {
      meshRole:input.meshEnabled?(input.meshFollower?2:1):0,
      knobs:input.knobEnabled?[{enabled:true,pin:config.knobPin,param:'speed'}]:[],
      oled:input.oledEnabled?{enabled:true,sda:config.oledSda,scl:config.oledScl}:{enabled:false},
      ...(apSSID?{apSsid:apSSID}:{}),driver:model.c6 ? {kind:1,pins:[-1,config.in1,config.in2,-1,config.in3,config.in4]} :
        {kind:4,pins:[config.gate]}, led:{enabled:input.ledEnabled??(config.pin>=0),pin:config.pin,count},
      audio:{enabled,source:i2s?2:adc?1:0,bclk:config.micBCLK,ws:config.micWS,
        sd:config.micData,adc:config.micADC}
    }};
    }
    const {startup,playlist} = input;
    if (!Array.isArray(playlist) || ![startup,...playlist].every(p=>patterns.includes(p)) ||
        new Set(playlist).size!==playlist.length || playlist.length===1 ||
        (playlist.length && playlist[0]!==startup)) throw Error('Choose a pattern or a playlist starting with it');
    const {volumeBrightness=true}=input;
    if (typeof volumeBrightness!=='boolean') throw Error('Invalid volume mapping');
    const {durations=playlist.map(()=>0),wifiEnabled=true,portalEnabled=true,captive=true,localControl=false,powerCap=true}=input;
    if (!Array.isArray(durations) || durations.length!==playlist.length ||
        durations.some(v=>v!==0 && (!Number.isInteger(v)||v<5||v>600)))
      throw Error('Set each duration to 5–600 seconds');
    if (![wifiEnabled,portalEnabled,captive,localControl,powerCap].every(v=>typeof v==='boolean')) throw Error('Invalid network switches');
    const wifiSSID = typeof input.wifiSSID === 'string' ? input.wifiSSID : '';
    const wifiPass = typeof input.wifiPass === 'string' ? input.wifiPass : '';
    if (localControl) {
      if (!wifiEnabled) throw Error('Enable Wi-Fi to use Local control');
      const ssidLen = new TextEncoder().encode(wifiSSID).length;
      const passLen = new TextEncoder().encode(wifiPass).length;
      if (!wifiSSID || /[\x00-\x1f]/.test(wifiSSID) || ssidLen > 32)
        throw Error('Wi-Fi network name must be 1-32 UTF-8 bytes');
      if (/[\x00-\x1f]/.test(wifiPass) || passLen > 63)
        throw Error('Wi-Fi password must fit in 63 UTF-8 bytes');
    }
    const {cpuMHz=160,statsMs=1000,usbCdc=true}=input;
    if (![80,160].includes(cpuMHz)||![500,1000,2000,5000].includes(statsMs)||typeof usbCdc!=='boolean')
      throw Error('Invalid advanced settings');
    if (!usbCdc && (model.c6?[16,17]:[20,21]).some(pin=>used.has(pin))) throw Error('Free UART0 pins before disabling USB CDC');
    const tunes=input.tunes??{};
    for(const [name,values] of Object.entries(tunes)) {
      if (!patterns.includes(name)||!Array.isArray(values)||![7,10].includes(values.length)||
          (values.length===10 && (!values.slice(7).every(Number.isInteger)||values[7]<0||values[7]>15000||
            values[8]<=values[7]||values[8]>=30000||![0,1].includes(values[9])))||
          patternOptions.some(([,min,max],i)=>!Number.isInteger(values[i])||values[i]<min||values[i]>max))
        throw Error('Invalid pattern settings for '+name);
    }
    const network = localControl ? {localControl:true,ssid:wifiSSID,pass:wifiPass} : {localControl:false};
    return {'settings.json':{...config,cpuMHz,statsMs,usbCdc,tunes,count,durations,wifiEnabled,portalEnabled:wifiEnabled&&portalEnabled,
      captive:wifiEnabled&&portalEnabled&&captive,powerCap,...network,micSrc:enabled?(i2s?1:2):0,brightness:integer('brightness',1,255),
      ...Object.fromEntries(ringOptions.map(([k,,lo,hi,d])=>[k,input[k]==null?d:integer(k,lo,hi)])),
      apSSID,volumeBrightness,rippleThreshold:input.rippleThreshold==null?1250:integer('rippleThreshold',100,15000),
      startup,playlist,autoCycle:playlist.length>1,cycleSec:integer('cycleSec',5,600),gateEn:false}};
  }
  function fpsLimit(count,c6) {
    return Math.min(120,Math.floor(1e6/(count*(c6?31.2:30)+60)));
  }
  return {board,encode,fpsLimit,ringOptions,patternOptions};
})();
if (typeof module !== 'undefined') module.exports = BoardProfiles;
