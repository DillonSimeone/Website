const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const setup = require('./setup');
const profiles = require('./public/profiles');
const LedPower = require('./public/led-power');

test('Ember power uses every linear channel, integer packing, idle and mirrors', () => {
  const meter = LedPower.meter(320);
  const state = {brightness:255,powerCap:false};
  const green = Array(320).fill([0,1,0]);
  const white = Array(320).fill([1,1,1]);
  const first = meter.sample(green,state,'demo');
  assert.equal(first.current,320*254*12/255/1000);
  const next = meter.sample(white,state,'demo');
  assert.equal(next.max,next.current);
  assert.equal(next.average,(next.current+first.current)/2);
  const quiet = meter.sample(white,state,'demo',12,0,true);
  assert.equal(quiet.current,0);
  assert.equal(quiet.max,next.max);
  state.powerCap = true;
  assert.equal(meter.sample(green,state,'demo').max,320*27*12/255/1000);
  state.mirrorA = 4;
  state.mirrorB = 6;
  assert.equal(meter.sample(green,state,'live',12,.5,true).max,.48);
  state.brightness = 10;
  meter.sample(green,state,'live');
  assert.deepEqual([...meter.channels.slice(-3)],[0,9,0]);
});

test('Ember meter includes the last LED of a 1200-pixel strip and resets on audio source changes', () => {
  const meter = LedPower.meter(1200);
  const frame = Array(1200).fill([0,0,0]);
  frame[1199] = [1,.5,0];
  const state = {brightness:255,powerCap:true};
  assert.equal(meter.sample(frame,state,'live',20).current,381*20/255/1000);
  frame[1199] = [0,0,0];
  assert.equal(meter.sample(frame,state,'demo',20).max,0);
});

const ember = path.resolve(__dirname,'../../PlatformIO/03_Visuals_Art/Ember/firmware');
const haxel = path.resolve(__dirname,'../../PlatformIO/02_Audio_Haptics/Haxel/firmware');
const c6 = {...profiles.board(ember,'c6').cube,audioReactive:true};
const encode = overrides=>setup.prepare(ember,'c6',{...c6,...overrides})['settings.json'];

test('toolbox board and ordered playlist',()=>{
  const s = encode({});
  assert.deepEqual([s.pin,s.mirrorA,s.mirrorB,s.micWS,s.micBCLK,s.micSel,s.micData],[6,21,7,4,2,5,22]);
  assert.equal(s.micSrc,1);
  assert.equal(s.autoCycle,false);
  const playlist = ['Cymatic Cube','Bass Bloom'];
  assert.equal(encode({playlist}).autoCycle,true);
  assert.deepEqual(encode({playlist}).playlist,playlist);
});

test('radial shortcut matches all six Pixelblaze faces',()=>{
  const points = require('../../pixelblaze/cube_64x6_map.json');
  assert.equal(points.length,384);
  points.forEach(([x,y,z],i)=>{
    const mapped=Math.hypot(x-.5,y-.5,z-.5);
    const radial=Math.hypot(i%8/7-.5,Math.floor(i/8)%8/7-.5,.5);
    assert.ok(Math.abs(mapped-radial)<.00005);
  });
});

test('mic off preserves wiring and playlist',()=>{
  const off = encode({audioReactive:false,playlist:['Cymatic Cube','Ocean Swell']});
  assert.equal(off.micSrc,0);
  assert.equal(off.micSel,5);
  assert.equal(off.micData,22);
  assert.equal(off.autoCycle,true);
  assert.equal(encode({audioReactive:true}).micSrc,1);
  const pins = {...profiles.board(haxel,'c3WIFI').defaults,micADC:3};
  for (const audioReactive of [false,true]) {
    const {audio}=setup.prepare(haxel,'c3WIFI',{...pins,audioReactive})['config.json'];
    assert.equal(audio.enabled,audioReactive);
    assert.equal(audio.adc,3);
  }
});

test('invalid assignments stop before upload',()=>{
  for (const bad of [{pin:12},{micSel:22},{micWS:-1},{micADC:1},{count:1201},
      {playlist:['missing']},{cycleSec:0},{pin:'6'},{mirrorA:7}]) assert.throws(()=>encode(bad));
  assert.throws(()=>setup.prepare(ember,'audio',c6));
  assert.equal(profiles.board(haxel,'c6BLU'),null);
});

test('C3 and Haxel profiles use firmware-specific keys',()=>{
  for (const env of ['audio','esp32c3']) {
    const cfg=setup.prepare(ember,env,profiles.board(ember,env).defaults)['settings.json'];
    assert.equal(cfg.schemaVersion,1);
    assert.equal(cfg.micSrc,env==='audio'?2:0);
  }
  for (const env of ['c6WIFI','c3WIFI']) {
    const cfg=setup.prepare(haxel,env,profiles.board(haxel,env).defaults)['config.json'];
    assert.equal(cfg.schemaVersion,1);
    assert.deepEqual(cfg.driver.pins,env==='c6WIFI'?[-1,16,17,-1,19,20]:[6]);
  }
});

test('stage isolated filesystem with portal and settings',()=>{
  const temp = setup.stage(ember,setup.prepare(ember,'c6',c6));
  try {
    assert.ok(fs.existsSync(path.join(temp.dir,'index.html.gz')));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(temp.dir,'settings.json'))),encode({}));
  } finally { temp.dispose(); }
});

test('C3 five-panel setup with mixed playlist and offline boot',()=>{
  const model=profiles.board(ember,'esp32c3');
  const playlist=['Cymatic Cube','Ocean Swell','Equalizer','Tile Bloom','Polar Silk'];
  const settings=setup.prepare(ember,'esp32c3',{...model.cube,wifiEnabled:false,
    playlist,durations:[0,30,60,5,600]})['settings.json'];
  assert.deepEqual([settings.pin,settings.count,settings.micSrc,settings.micADC,settings.micGnd],[5,320,2,3,4]);
  assert.deepEqual(settings.playlist,playlist);
  assert.deepEqual(settings.durations,[0,30,60,5,600]);
  assert.deepEqual([settings.wifiEnabled,settings.portalEnabled,settings.captive],[false,false,false]);
  assert.equal(settings.gateEn,false);
  assert.equal(settings.rippleThreshold,1250);
  assert.equal(profiles.fpsLimit(320,false),103);
  assert.equal(profiles.fpsLimit(64,false),120);
  assert.equal(profiles.fpsLimit(384,true),83);
});

test('duration overrides and radio controls reject malformed settings',()=>{
  const playlist=['Cymatic Cube','Bass Bloom'];
  for(const durations of [[1,0],[0,601],[0],[0,5.1],'15']) {
    assert.throws(()=>encode({playlist,durations}),/duration/);
  }
  assert.throws(()=>encode({captive:'false'}),/network/);
  assert.throws(()=>encode({rippleThreshold:-1}),/rippleThreshold/);
  assert.equal(encode({portalEnabled:false}).captive,false);
  assert.equal(encode({captive:false}).portalEnabled,true);
});

test('volume response defaults on and can be disabled independently of the threshold',()=>{
  assert.equal(encode({}).volumeBrightness,true);
  const settings=encode({rippleThreshold:680,volumeBrightness:false});
  assert.equal(settings.volumeBrightness,false);
  assert.equal(settings.rippleThreshold,680);
  assert.throws(()=>encode({volumeBrightness:'off'}),/volume/);
});

test('every built-in preview produces finite, lit pixels',()=>{
  const preview=require('./public/pattern-preview');
  const sound={bands:[.1,.3,.9,.5,.6,.5,.7,.4],vu:.65,pitch:.32,beat:.55,
    rings:[preview.ring(180,.85,0)]};
  for(const name of setup.patterns()) {
    let lit=false;
    for(const t of [.3,.85,1.4]) {
      for(let i=0;i<64;i++) {
        const rgb=preview.pixel(name,i,64,t,sound);
        assert.ok(rgb.every(Number.isFinite),name);
        if (rgb.some(x=>x>.005)) lit=true;
      }
    }
    assert.ok(lit,name);
  }
  const bass=preview.ring(62.5,1,0),treble=preview.ring(8000,1,0);
  assert.ok(bass.color[0]>bass.color[2]);
  assert.ok(treble.color[2]>treble.color[0]);
});

test('access point names and ring tuning survive setup',()=>{
  const s=encode({apSSID:'Studio Cube',ringSpeed:85,speedBoost:210});
  assert.equal(s.apSSID,'Studio Cube');
  assert.equal(s.ringSpeed,85);
  assert.equal(s.speedBoost,210);
  const h=setup.prepare(haxel,'c3WIFI',{...profiles.board(haxel,'c3WIFI').defaults,apSSID:'Studio Haxel'});
  assert.equal(h['config.json'].apSsid,'Studio Haxel');
  assert.throws(()=>encode({apSSID:'🌊'.repeat(9)}),/32 UTF/);
  assert.throws(()=>encode({ringWidth:0}),/ringWidth/);
  const preview=require('./public/pattern-preview');
  assert.ok(preview.ring(440,1,0,s,1).speed>preview.ring(440,.1,0,s,0).speed);
});

test('Haxel feature controls validate pins and emit runtime config',()=>{
  const input={...profiles.board(haxel,'c3WIFI').defaults,oledEnabled:true,knobEnabled:true,
    ledEnabled:false,meshEnabled:true,meshFollower:true};
  const encode=()=>setup.prepare(haxel,'c3WIFI',input)['config.json'];
  assert.throws(encode,/OLED/);
  Object.assign(input,{oledSda:7,oledScl:10,knobPin:0});
  const config=encode();
  assert.equal(config.meshRole,2);
  assert.equal(config.knobs[0].pin,0);
  assert.equal(config.oled.scl,10);
  assert.equal(config.led.enabled,false);
});

test('per-pattern settings follow the pattern across playlists and reject out-of-range values',()=>{
  const tunes={'Bass Sun':[130,97,100,0,110,150,2400],'Ocean Swell':[100,60,100,15,100,0,1600]};
  const settings=encode({tunes,playlist:['Cymatic Cube','Bass Sun','Ocean Swell']});
  assert.deepEqual(settings.tunes,tunes);
  assert.equal(profiles.board(ember,'esp32c3').defaults.brightness,255);
  tunes['Bass Sun'][6]=7000;
  assert.throws(()=>encode({tunes}),/pattern settings/);
});

test('Bass Sun ramps from silence to full and bell mode releases after the peak',()=>{
  const {fill}=require('../../PlatformIO/03_Visuals_Art/Ember/web_ui/response');
  assert.equal(fill(1000,1000,7000,1),0);
  assert.equal(fill(4000,1000,7000,1),.5);
  assert.equal(fill(14000,1000,7000,1),1);
  assert.equal(fill(7000,1000,7000,0),1);
  assert.equal(fill(30000,1000,7000,0),0);
  const values=[100,100,100,0,100,0,1600,1000,7000,1];
  const tunes={'Bass Sun':values};
  assert.deepEqual(encode({tunes}).tunes,tunes);
  values[8]=999;
  assert.throws(()=>encode({tunes}),/pattern settings/);
});

test('advanced settings keep USB defaults and limit clock options',()=>{
  const s=encode({});
  assert.deepEqual([s.cpuMHz,s.statsMs,s.usbCdc],[160,1000,true]);
  assert.throws(()=>encode({cpuMHz:240}),/advanced/);
  assert.throws(()=>encode({statsMs:1}),/advanced/);
  assert.throws(()=>encode({usbCdc:false,mirrorA:16}),/UART0/);
});

test('Bass Sun follows rising and falling targets at a frame-independent rate', () => {
  const { fill, follow } = require('../../PlatformIO/03_Visuals_Art/Ember/web_ui/response');
  for (const ramp of [0, 1]) {
    const loud = fill(7000, 1000, 7000, ramp);
    const silent = fill(0, 1000, 7000, ramp);
    for (const speed of [10, 100, 300]) {
      const rise = follow(silent, loud, speed, 1 / 60);
      const fall = follow(loud, silent, speed, 1 / 60);
      assert.ok(rise > 0 && rise < 1 && fall > 0 && fall < 1);
      assert.ok(Math.abs(rise + fall - 1) < 1e-8);
      assert.ok(Math.abs(follow(fall, silent, speed, 1 / 60) -
        follow(loud, silent, speed, 1 / 30)) < 1e-8);
    }
    assert.ok(follow(loud, silent, 10, .03) > .95);
    assert.ok(follow(loud, silent, 300, .03) < .03);
  }
});

test('localControl validates and emits Wi-Fi STA credentials', () => {
  const s = encode({localControl: true, wifiSSID: 'Dolphin', wifiPass: 'alexander85'});
  assert.equal(s.localControl, true);
  assert.equal(s.ssid, 'Dolphin');
  assert.equal(s.pass, 'alexander85');
  assert.equal(encode({localControl: false}).localControl, false);
  assert.equal(encode({localControl: false}).ssid, undefined);
  assert.throws(() => encode({localControl: true, wifiSSID: ''}), /Wi-Fi network/);
  assert.throws(() => encode({localControl: true, wifiEnabled: false, wifiSSID: 'Dolphin'}), /Enable Wi-Fi/);
  assert.ok(setup.patterns().includes('White Light'));
  assert.equal(encode({}).powerCap, true);
  assert.equal(encode({powerCap: false, count: 1000}).powerCap, false);
  assert.throws(() => encode({powerCap: 'off'}), /network switches/);
});

test('C3 strapping hazards are role-specific and enforced on the server', () => {
  const { bootHazards, validatePins } = require('./public/contracts');
  const model = profiles.board(ember, 'esp32c3');
  const inputs = { ...model.defaults, micBCLK: 4, micWS: 6, micData: 3 };
  for (const key of ['micSel', 'micData', 'micGnd']) {
    const setupData = key === 'micGnd' ? { ...model.defaults, micADC: 3 } : inputs;
    assert.throws(() => setup.prepare(ember, 'esp32c3', { ...setupData, [key]: 9 }), /GPIO 9.*Move/);
  }
  const hazards = validatePins(model.contract, { pin: 8, micADC: 2 }).hazards;
  assert.deepEqual(hazards.map(h => h.pin), [8, 2]);
  assert.ok(hazards.every(h => !h.blocked));
  assert.deepEqual(bootHazards(model.contract, model.defaults), []);
  assert.equal(bootHazards(profiles.board(haxel, 'c3WIFI').contract, { micData: 9 })[0].blocked, true);
  assert.equal(bootHazards(profiles.board(ember, 'c6').contract, { micData: 9 })[0].blocked, false);
});

test('board contracts expose only supported roles and enforce group dependencies', () => {
  const { validatePins } = require('./public/contracts');
  const model = profiles.board(ember, 'esp32c3');
  const { fields } = model.contract;
  assert.equal(fields.micData.direction, 'input');
  assert.equal(fields.micBCLK.direction, 'output');
  assert.equal(fields.mirrorA, undefined);
  assert.deepEqual(fields.micADC.choices, [0, 1, 2, 3, 4]);
  assert.throws(() => validatePins(model.contract, { pin: 5, micWS: 2 }), /together/);
  assert.throws(() => validatePins(model.contract, { pin: 5, micSel: 2 }), /matching/);
  fields.pin.editable = false;
  assert.equal(validatePins(model.contract, { pin: 4 }).pins.pin, fields.pin.defaultValue);
  assert.equal(profiles.board(haxel, 'c3BLU'), null);
  const haptic = profiles.board(haxel, 'c3WIFI');
  assert.equal(haptic.contract.fields.count.max, 100);
  assert.equal(haptic.contract.fields.brightness, undefined);
  assert.throws(() => setup.prepare(haxel, 'c3WIFI', { ...haptic.defaults, count: 101 }), /count/);
});

test('generated firmware contracts match current profiles and device defaults', () => {
  const generator = require('./generate-contracts');
  for (const product of ['Ember', 'Haxel']) {
    assert.ok(generator.current(product), 'Run node generate-contracts.js for ' + product);
  }
  const source = generator.generate('Ember').text;
  assert.match(source, /cycleSecDefault = 5;/);
  assert.match(source, /brightnessMin = 0;/);
  assert.match(source, /countMax = 1200;/);
  assert.match(generator.generate('Haxel').text, /countMax = 100;/);
});

test('regression route restricts execution, reports failures and allows retries', () => {
  let post;
  let finish;
  let runs = 0;
  require('./regression-route').install({
    post(url, handler) {
      assert.equal(url, '/api/regression');
      post = handler;
    }
  }, (exe, args, options, callback) => {
    assert.equal(exe, process.execPath);
    assert.deepEqual(args, runs === 2 ? ['regression.js', '--changed'] : ['regression.js']);
    assert.equal(options.cwd, path.resolve(__dirname, '..'));
    finish = callback;
    runs++;
  });
  const req = { is: () => true, get: () => 'same-origin', body: { command: 'ignored' } };
  const res = {
    sendStatus(code) {
      this.code = code;
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
    }
  };
  post({ ...req, get: () => 'cross-site' }, res);
  assert.equal(res.code, 403);
  post({ ...req, is: () => false }, res);
  assert.equal(res.code, 403);
  post(req, res);
  post(req, res);
  assert.equal(res.code, 409);
  assert.equal(runs, 1);
  finish(Error('failed'), 'suite', 'mismatch');
  assert.equal(res.code, 500);
  assert.match(res.body.output, /suite\nmismatch/);
  post(req, res);
  finish(null, 'passed', '');
  assert.equal(runs, 2);
  assert.equal(res.code, 200);
  assert.equal(res.body.output, 'passed');
  post({ ...req, body: { mode: 'changed', paths: ['untrusted'], command: 'ignored' } }, res);
  finish(null, 'selected', '');
  assert.equal(res.body.output, 'selected');
});
