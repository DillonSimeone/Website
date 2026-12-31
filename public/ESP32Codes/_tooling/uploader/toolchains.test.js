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

test('native Ember final write uses watchdog reset only on the confirmed C3 port', t => {
  const usb = require('./ember-usb');
  const { buildEsptoolFlashArgs } = require('./server');
  const found = { port: 'COM-test', chip: 'esp32c3', hwid: 'USB VID:PID=303A:1001 SER=test' };
  const tool = { baseArgs: [], major: 5 };
  const session = usb.plan(ember, 'esp32c3', found, tool, 10);
  assert.ok(session && usb.plan(ember, 'audio', found, tool, 10));
  assert.equal(usb.plan(ember, 'c6', found, tool, 10), null);
  assert.equal(usb.plan(haxel, 'c3WIFI', found, tool, 10), null);
  assert.equal(usb.plan(ember, 'audio', found, { major: 4 }, 10), null);
  assert.equal(usb.plan(ember, 'audio', { ...found, hwid: 'USB CP2102' }, tool, 10), null);
  assert.equal(usb.plan(ember, 'audio', { ...found, chip: 'esp32c6' }, tool, 10), null);
  usb.verifyPort(session, [found]);
  assert.throws(() => usb.verifyPort(session, [{ ...found, port: 'COM-other' }]), /changed/);
  assert.throws(() => usb.verifyPort(session, [{ ...found, hwid: 'other' }]), /changed/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-fs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const table = Buffer.alloc(32);
  table.writeUInt16LE(0x50aa);
  table[2] = 1;
  table[3] = 0x82;
  table.writeUInt32LE(0x3d0000, 4);
  table.writeUInt32LE(0x20000, 8);
  const partitions = path.join(dir, 'partitions.bin');
  fs.writeFileSync(partitions, table);
  const bin = path.join(dir, 'littlefs.bin');
  fs.writeFileSync(bin, Buffer.alloc(0x20000));
  const image = usb.finalImage(dir, table);
  const args = buildEsptoolFlashArgs(session.tool, found.chip, found.port, [image]);
  assert.deepEqual(tools.usbEntry(tool, found.hwid), ['--before', 'usb-reset', '--connect-attempts', '4']);
  assert.deepEqual(tools.usbEntry({ major: 4 }, found.hwid), []);
  assert.deepEqual(tools.usbEntry(tool, 'USB CP2102'), []);
  assert.ok(args.includes('usb-reset'));
  assert.deepEqual(args.slice(-6), ['--after', 'watchdog-reset', 'write-flash', '--no-progress', '0x3d0000', bin]);
  assert.ok(!buildEsptoolFlashArgs(tool, found.chip, found.port, [image]).includes('--after'));
  fs.writeFileSync(bin, Buffer.alloc(1));
  assert.throws(() => usb.finalImage(dir, table), /128 KiB/);
  table[3] = 0;
  assert.throws(() => usb.finalImage(dir, table), /changed/);
  fs.writeFileSync(partitions, table);
  assert.throws(() => usb.finalImage(dir, table), /layout/);
});

test('Ember native USB writes the five bounded C3 artifacts in a single command', t => {
  const usb = require('./ember-usb');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-slot-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const table = Buffer.alloc(3072, 255);
  const layout = [[1, 2, 9, 5], [1, 0, 14, 2], [0, 16, 16, 480], [0, 17, 496, 480],
    [1, 130, 976, 32], [1, 3, 1008, 16]];
  layout.forEach(([type, subtype, start, size], i) => {
    const pos = 32 * i;
    table.writeUInt16LE(0x50aa, pos);
    table[pos + 2] = type;
    table[pos + 3] = subtype;
    table.writeUInt32LE(start * 4096, pos + 4);
    table.writeUInt32LE(size * 4096, pos + 8);
    table.writeUInt32LE(0, pos + 28);
  });
  const files = ['bootloader', 'partitions', 'ota', 'firmware', 'littlefs'].map(name => path.join(dir, name + '.bin'));
  files.forEach((file, i) => fs.writeFileSync(file, i === 1 ? table : Buffer.alloc(i === 4 ? 131072 : 32)));
  const images = usb.images(dir, table, files[2]);
  assert.deepEqual(images.map(item => item.path), files);
  assert.deepEqual(images.map(item => item.offset), ['0x0000', '0x8000', '0xe000', '0x10000', '0x3d0000']);
  const slot = budgets.applicationImage(dir, 1966080);
  assert.equal(slot.otaSlots, 2);
  assert.equal(slot.remainingBytes, 1966080 - 32);
  fs.writeFileSync(files[3], Buffer.alloc(1966081));
  assert.throws(() => usb.images(dir, table, files[2]), /oversized/);
  table.writeUInt32LE(0x100000, 104);
  fs.writeFileSync(files[1], table);
  assert.equal(budgets.applicationImage(dir, 1966080).limitBytes, 0x100000);
  assert.throws(() => usb.images(dir, table, files[2]), /partition table/);
});

test('serial monitor leaves RTS inactive and bounds same-port reconnects', () => {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  require('node:child_process').execFileSync(python, ['-B', path.join(__dirname, 'serial_monitor_test.py')]);
});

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
test('packages shared by family with project-local incremental objects',()=>{
  const legacy = buildEnv(ember,'audio');
  const c6 = buildEnv(ember,'c6');
  assert.equal(legacy.PLATFORMIO_BUILD_CACHE_DIR, undefined);
  assert.equal(c6.PLATFORMIO_BUILD_DIR, path.join(ember, '.pio', 'uploader'));
  assert.notEqual(c6.PLATFORMIO_BUILD_DIR, buildEnv(haxel, 'c6WIFI').PLATFORMIO_BUILD_DIR);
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
  const old = path.join(tmp, '.pio', 'build', 'c3');
  fs.mkdirSync(old, { recursive: true });
  for (const name of ['firmware', 'bootloader', 'partitions']) {
    fs.writeFileSync(path.join(old, name + '.bin'), 'old');
  }
  const build = path.join(tmp, '.pio', 'uploader', 'c3');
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

test('shared sources invalidate reuse even after backdated edits or deletion', t => {
  const { planFlash } = require('./server');
  const shared = require('./shared-inputs');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'shared-flash-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dir = path.join(tmp, 'PlatformIO', 'Family', 'Leader');
  const build = path.join(dir, '.pio', 'uploader', 'c3');
  fs.mkdirSync(build, { recursive: true });
  fs.writeFileSync(path.join(dir, 'platformio.ini'), '[env:c3]\nlib_extra_dirs = ../../00_SharedCode\nbuild_flags = -I../shared');
  const files = ['../../00_SharedCode', '../shared'].map(relative => {
    const root = path.resolve(dir, relative);
    fs.mkdirSync(root);
    const file = path.join(root, 'api.h');
    fs.writeFileSync(file, 'v1');
    return file;
  });
  for (const bin of ['firmware', 'bootloader', 'partitions']) {
    fs.writeFileSync(path.join(build, bin + '.bin'), 'abc');
  }
  const binary = path.join(build, 'firmware.bin');
  const quick = () => planFlash(dir, 'c3').quick;
  assert.equal(quick(), false);
  shared.record(binary, shared.sharedInputs(dir));
  assert.equal(quick(), true);
  for (const file of files) {
    fs.writeFileSync(file, 'v2');
    fs.utimesSync(file, 1, 1);
    assert.equal(quick(), false);
    fs.unlinkSync(file);
    assert.equal(quick(), false);
    fs.writeFileSync(file, 'v1');
    assert.equal(quick(), true);
  }
  fs.writeFileSync(binary, 'changed');
  assert.equal(quick(), false);
});

test('catalog keeps transport tags independent from the selected build', () => {
  const { describe } = require('./catalog');
  const project = describe('PlatformIO/02_Audio_Haptics/Haxel/firmware', { c3: { chip: 'esp32c3' } });
  assert.equal(project.title, 'Haxel');
  for (const tag of ['MOTOR', 'BLE', 'BLUETOOTH', 'ESP32C3']) {
    assert.ok(project.tags.includes(tag));
  }
});

test('static metadata uses inherited settings and per-environment overrides', () => {
  const { environments } = require('../environments');
  const envs = environments('[env]\nmonitor_speed = 9600\n[env:a]\nboard = esp32dev\n[env:b]\nextends = env:a\nboard = esp32-c3-devkitm-1');
  assert.equal(envs.b.options.chip, 'esp32c3');
  assert.equal(envs.b.options.monitor_speed, '9600');
  assert.equal(envs.a.options.chip, 'esp32');
});

test('benchmark extracts used and available bytes separately', () => {
  const { measure } = require('../benchmark');
  const result = measure('RAM: [ ] (used 12 bytes from 100 bytes)\nFlash: [ ] (used 30 bytes from 120 bytes)');
  assert.equal(result.RAM.usedBytes, 12);
  assert.equal(result.Flash.limitBytes, 120);
});

test('benchmark comparison checks resolved packages, target and memory limits', () => {
  const { compareBuilds } = require('./public/comparison');
  const report = {
    project: 'test', env: 'c3', board: 'c3', platform: 'esp', packages: ['core 1'],
    sizes: { RAM: { usedBytes: 25, limitBytes: 50 }, Flash: { usedBytes: 100, limitBytes: 200 } }
  };
  const prior = structuredClone(report);
  prior.sizes.RAM.usedBytes = 35;
  assert.equal(compareBuilds(report, prior).sizes.RAM.deltaBytes, -10);
  assert.equal(report.sizes.RAM.deltaBytes, undefined);
  const packages = ['core 1', 'FFT 2'];
  compareBuilds({ ...report, packages }, { ...prior, packages: ['FFT 2', 'core 1'] });
  assert.deepEqual(packages, ['core 1', 'FFT 2']);
  assert.throws(() => compareBuilds({ ...report, packages }, prior), /packages/);
  assert.throws(() => compareBuilds(report, { ...prior, env: 'c6' }), /env/);
  assert.throws(() => compareBuilds(report, { ...prior, packages: ['core 2'] }), /packages/);
  prior.sizes.Flash.limitBytes = 500;
  assert.throws(() => compareBuilds(report, prior), /Flash/);
});

test('uploader benchmark isolates output, excludes other targets and serializes builds', async t => {
  const { server } = require('./server');
  const { once } = require('node:events');
  const runner = require('../benchmark');
  let finish;
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  t.mock.method(runner, 'benchmark', job => {
    job.onStart({});
    started(job);
    return new Promise(resolve => { finish = resolve; });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api/benchmark';
  const send = (env, projectDir = ember) => fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectDir, env })
  });
  assert.equal((await send('c6')).status, 400);
  assert.equal((await send('esp32c3', __dirname)).status, 400);
  const pending = send('esp32c3');
  const job = await ready;
  assert.equal(job.options.PLATFORMIO_BUILD_DIR, path.join(job.dir, '.pio', 'measure'));
  assert.equal((await send('esp32c3')).status, 409);
  finish({ env: job.env });
  assert.equal((await pending).status, 200);
});

test('dependency digests follow transitive and circular includes without unrelated modules', t => {
  const { dependencies } = require('./dependencies');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'module-deps-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const project = path.join(root, 'PlatformIO', 'Group', 'Project');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'platformio.ini'), '[env:c3]\nlib_extra_dirs = ../../00_SharedCode');
  fs.writeFileSync(path.join(project, 'src/main.cpp'), '#include <Audio.h>');
  function moduleFile(name, contents) {
    const dir = path.resolve(project, '../../00_SharedCode', name, 'src');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name + '.h'), contents);
  }
  moduleFile('Audio', '#include "Filter.h"');
  moduleFile('Filter', '#include "Audio.h"');
  moduleFile('Radio', 'v1');
  const original = dependencies(project);
  assert.deepEqual(original.modules, ['Audio', 'Filter']);
  moduleFile('Radio', 'v2');
  assert.deepEqual(dependencies(project), original);
  moduleFile('Filter', 'v2');
  assert.notEqual(dependencies(project).digest, original.digest);
  fs.writeFileSync(path.join(project, 'src/main.cpp'), '#include AUDIO_HEADER');
  assert.deepEqual(dependencies(project).modules, ['Audio', 'Filter', 'Radio']);
});

test('filter-specific includes stay isolated by transport and unknown filters stay conservative', t => {
  const { dependencies } = require('./dependencies');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'transport-inputs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'PlatformIO', 'App');
  fs.mkdirSync(path.join(dir, 'src/mesh'), { recursive: true });
  const ini = [
    '[env]', 'lib_extra_dirs = ../00_SharedCode',
    '[radio]', 'build_src_filter =', '    +<*>', '    -<mesh/>',
    '[env:ble]', 'build_src_filter = ${radio.build_src_filter}',
    '[env:wifi]', 'build_src_filter = +<*> -<Ble.cpp>'
  ];
  fs.writeFileSync(path.join(dir, 'platformio.ini'), ini.join('\n'));
  for (const [name, file] of [['Ble', 'Ble.cpp'], ['Radio', 'mesh/Receiver.cpp']]) {
    const lib = path.join(root, 'PlatformIO/00_SharedCode', name, 'src');
    fs.mkdirSync(lib, { recursive: true });
    fs.writeFileSync(path.join(lib, name + '.h'), 'v1');
    fs.writeFileSync(path.join(dir, 'src', file), '#include <' + name + '.h>');
  }
  assert.deepEqual(dependencies(dir, 'ble').modules, ['Ble']);
  assert.deepEqual(dependencies(dir, 'wifi').modules, ['Radio']);
  assert.deepEqual(dependencies(dir, 'unknown').modules, ['Ble', 'Radio']);
});

test('Haxel C3 tracks the active radio only and Ember uses its own shared inputs', () => {
  const { dependencies } = require('./dependencies');
  assert.deepEqual(dependencies(haxel, 'c3WIFI').modules, ['AudioProcessing', 'C3BootReport', 'EspNowReceive', 'Rejuvenation', 'SettingsPublish', 'StartupHealth', 'StorageSchema']);
  assert.deepEqual(dependencies(haxel, 'c3BLU').modules, ['AudioProcessing', 'BleNotifications', 'C3BootReport', 'Rejuvenation', 'SettingsPublish', 'StartupHealth', 'StorageSchema']);
  assert.deepEqual(dependencies(ember, 'esp32c3').modules, ['C3BootReport', 'OtaUploadForm', 'Rejuvenation', 'SettingsPublish', 'StartupHealth', 'StorageSchema', 'WifiPortalLite']);
});

const budgets = require('../budgets');

test('budget overrides use the firmware directory and environment, independent of saved reports', () => {
  const sizes = {
    Flash: { usedBytes: 1028096, limitBytes: 1966080 },
    RAM: { usedBytes: 61440, limitBytes: 327680 }
  };
  const exact = budgets.evaluate(ember, 'audio', sizes);
  assert.equal(exact.passed, true);
  assert.equal(exact.Flash.remainingBytes, 0);
  assert.equal(exact.RAM.remainingBytes, 0);
  assert.equal(budgets.evaluate(haxel, 'c3BLU', sizes).passed, true);
  assert.equal(budgets.evaluate(haxel, 'c3WIFI', sizes).passed, true);
  assert.equal(budgets.evaluate(ember, 'other', sizes).RAM.budgetBytes, 311296);
  sizes.Flash.usedBytes++;
  assert.match(budgets.summary(budgets.evaluate(ember, 'audio', sizes)), /PASS.*Flash.*1 above advisory/);
  sizes.image = { usedBytes: 1966081, limitBytes: 1966080, remainingBytes: -1 };
  assert.equal(budgets.evaluate(ember, 'audio', sizes).passed, false);
  delete sizes.image;
  sizes.Flash.usedBytes = 1966081;
  assert.equal(budgets.evaluate(ember, 'audio', sizes).passed, false);
  sizes.Flash.usedBytes = 1028096;
  sizes.RAM.limitBytes = 60000;
  assert.equal(budgets.evaluate(ember, 'audio', sizes).passed, false);
  assert.equal(budgets.evaluate(ember, 'audio', sizes).RAM.remainingBytes, -1440);
  assert.throws(() => budgets.evaluate(ember, 'audio', sizes, { defaultPercent: 101 }), /defaultPercent/);
  const rules = { defaultPercent: 95, environments: { '03_Visuals_Art/Ember/firmware': { audio: {} } } };
  assert.throws(() => budgets.evaluate(ember, 'audio', sizes, rules), /Invalid Flash/);
});

test('upload emits one budget result even across partial lines', () => {
  const messages = [];
  const monitor = budgets.monitor(ember, 'esp32c3', line => messages.push(line));
  monitor('RAM: (used 61441 bytes from 327680 bytes)\r\nFla');
  monitor('sh: (used 1000000 bytes from 1966080');
  assert.equal(messages.length, 0);
  monitor(' bytes)\n');
  monitor('Upload complete');
  assert.equal(messages.length, 1);
  assert.match(messages[0], /PASS.*RAM.*1 above advisory/);
});

test('merged image offsets are not resolved packages', () => {
  const { resolvedPackages } = require('./public/comparison');
  const packages = ['- framework @ 4.0.0', '|-- Wire @ 4.0.0'];
  assert.deepEqual(resolvedPackages([...packages, '-  0xe000   | boot_app0.bin']), packages);
});
