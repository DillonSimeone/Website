const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const tools = require('./toolchains');
const {parsePlatformioIni,buildEnv} = require('./server');
const profiles = require('./public/profiles');
const ember = path.resolve(__dirname,'../../PlatformIO/03_Visuals_Art/Ember/firmware');
const haxel = path.resolve(__dirname,'../../PlatformIO/02_Audio_Haptics/Haxel/firmware');
const read = dir => parsePlatformioIni(fs.readFileSync(path.join(dir,'platformio.ini'),'utf8'),dir).envMeta;

test('audio inherits C3 while c6 overrides its parent',()=>{
  const {audio,c6} = read(ember);
  assert.equal(audio.chip,'esp32c3');
  assert.equal(c6.chip,'esp32c6');
  assert.match(audio.label,/ESP32-C3/);
  assert.ok(!c6.libs.some(l=>l.includes('esphome')));
  assert.equal(read(haxel).c6WIFI.chip,'esp32c6');
  const profile = profiles.board(ember,'c6');
  assert.equal(profile.defaults.count,30);
  assert.equal(profile.cube.count,384);
  assert.equal(profile.cube.audioReactive,false);
});
test('esptool 4 and 5 reports, with no guess on failure',()=>{
  assert.equal(tools.chipName('Chip is ESP32-C3 (rev 0.3)'), 'esp32c3');
  assert.equal(tools.chipName('Chip type: ESP32-C6FH4 (QFN32)'), 'esp32c6');
  assert.equal(tools.chipName('Detecting chip type... ESP32-S3'), 'esp32s3');
  assert.equal(tools.chipName('Error opening COM3'), '');
});
test('cache shared across projects and separated by package family',()=>{
  const legacy = buildEnv(ember,'audio');
  const c6 = buildEnv(ember,'c6');
  assert.equal(legacy.PLATFORMIO_BUILD_CACHE_DIR,c6.PLATFORMIO_BUILD_CACHE_DIR);
  assert.equal(c6.PLATFORMIO_PACKAGES_DIR,buildEnv(haxel,'c6WIFI').PLATFORMIO_PACKAGES_DIR);
  if (!process.env.PLATFORMIO_PACKAGES_DIR)
    assert.notEqual(legacy.PLATFORMIO_PACKAGES_DIR,c6.PLATFORMIO_PACKAGES_DIR);
});
test('reuse compatible installed packages once, skip incompatible tool versions',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pio-cache-test-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const write = (file,data)=>{
    const full = path.join(tmp,file);
    fs.mkdirSync(path.dirname(full),{recursive:true});
    fs.writeFileSync(full,JSON.stringify(data));
  };
  const name = 'toolchain-riscv32-esp';
  write('platforms/espressif32@6.6.0/platform.json',{version:'6.6.0',packages:{[name]:{owner:'vendor',version:'8.4.0'}}});
  for (const version of ['14.2.0','8.4.0'])
    write('packages/'+name+'@'+version+'/.piopm',{name,version,spec:{owner:'vendor'}});
  const log=[], env={};
  for(let i=0;i<2;i++) await tools.prepare(tmp,read(ember).audio,env,m=>log.push(m));
  assert.equal(log.filter(m=>m.startsWith('Reusing')).length,1);
  assert.ok(log.some(m=>m.startsWith('Cached')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(env.PLATFORMIO_PACKAGES_DIR,name,'.piopm'))).version,'8.4.0');
});

test('a C6 on COM3 stops an audio upload before package preparation', async t=>{
  const {server,hardware} = require('./server');
  const WS = require('ws');
  const {once} = require('events');
  const readChip = t.mock.method(hardware,'checkTarget',async()=>({port:'COM3',chip:'esp32c6'}));
  const prepare = t.mock.method(tools,'prepare',async()=>{throw Error('unexpected package preparation');});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const socket = new WS('ws://127.0.0.1:'+server.address().port);
  t.after(()=>{socket.terminate();server.close();});
  await once(socket,'open');
  const messages = [];
  await new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>reject(Error('preflight timed out')),3000);
    socket.on('message',data=>{
      const msg=JSON.parse(data);
      messages.push(msg);
      if (msg.type==='log' && msg.text.includes('No download or flash')) {
        clearTimeout(timer);
        resolve();
      }
    });
    socket.send(JSON.stringify({type:'run-upload',payload:{projectDir:ember,env:'audio'}}));
  });
  assert.equal(readChip.mock.callCount(),1);
  assert.equal(prepare.mock.callCount(),0);
  assert.deepEqual(messages.find(m=>m.type==='identified').matching,['c6']);
});

test('automatic flash needs complete current firmware, stages data separately',t=>{
  const {planFlash}=require('./server');
  const tmp=fs.mkdtempSync(path.join(require('os').tmpdir(),'flash-plan-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const build=path.join(tmp,'.pio','build','c3');
  fs.mkdirSync(build,{recursive:true});
  const plan=()=>planFlash(tmp,'c3');
  assert.equal(plan().quick,false);
  for(const bin of ['firmware','bootloader','partitions']) fs.writeFileSync(path.join(build,bin+'.bin'),'abc');
  assert.equal(plan().quick,true);
  fs.mkdirSync(path.join(tmp,'data'));
  fs.writeFileSync(path.join(tmp,'data','settings.json'),'{}');
  assert.equal(plan().quick,true);
  const ini=path.join(tmp,'platformio.ini');
  fs.writeFileSync(ini,'[env:c3]');
  const newer=new Date(Date.now()+5000);
  fs.utimesSync(ini,newer,newer);
  assert.equal(plan().quick,false);
});

test('FLASH probes first and switches the Ember target before preparing packages', async t=>{
  const {server,hardware}=require('./server');
  const WS=require('ws'), {once}=require('events');
  const calls=[];
  t.mock.method(hardware,'checkTarget',async()=>{
    calls.push('probe');return {port:'COM4',chip:'esp32c3'};
  });
  t.mock.method(tools,'prepare',async(core,meta)=>{
    calls.push(meta.chip);
    throw Error('test halt before flash');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const socket=new WS('ws://127.0.0.1:'+server.address().port);
  t.after(()=>{socket.terminate();server.close();});
  await once(socket,'open');
  const messages=[];
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error(JSON.stringify(messages))),3000);
    socket.on('message',data=>{
      const msg=JSON.parse(data);
      messages.push(msg);
      if(msg.text?.includes('test halt')) {clearTimeout(timer);resolve();}
    });
    socket.send(JSON.stringify({type:'run-upload',payload:{projectDir:ember,env:'c6',auto:true}}));
  });
  assert.deepEqual(calls,['probe','esp32c3']);
  assert.equal(messages.find(m=>m.type==='identified').env,'esp32c3');
});
