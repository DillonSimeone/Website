const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { once } = require('node:events');
const express = require('express');
const { install, run } = require('./acceptance');
const { diagnostics } = require('./boot-diagnostics');
const { assessReadiness } = require('./public/readiness');

const dir = path.resolve(__dirname, '../../PlatformIO/03_Visuals_Art/Ember/firmware');
const job = { dir, env: 'esp32c3', mode: 'reset', cycles: 3, port: 'COM5' };
const elf = 'b'.repeat(64);
function lines(boot = 1, variant = 'ember', image = elf) {
  return [1, 2, 3, 4, 5].map(i => '@C3BOOT 1 ' + variant + ' ' + image + ' ' +
    String(boot).padStart(8, '0') + ' 1 ' + i * 1000 + ' ' + i * 30 + ' ok\r\n').join('');
}
function fake() {
  let count = 0;
  return {
    active: {}, busy: () => false,
    ports: async () => [{ port: 'COM5', hwid: 'USB VID:PID=303A secret' }],
    metadata: () => ({ chip: 'esp32c3', flashable: true }),
    identify: async () => 'esp32c3',
    capture: async (port, push) => push(Buffer.from(lines(++count)))
  };
}
function simulate(io, args = job) {
  return run(args, io, new AbortController().signal);
}

test('boot monitor accepts split records and distinguishes resets from a single capture', () => {
  const notices = [];
  const parser = diagnostics(undefined, text => notices.push(text), true);
  for (const byte of Buffer.from(lines() + lines(2))) {
    parser.push(Buffer.from([byte]));
  }
  assert.equal(parser.finish().faults.length, 0);
  assert.equal(notices.length, 4);
  const single = diagnostics('ember');
  single.push(lines() + lines(2));
  assert.ok(single.finish().faults.includes('reboot-loop'));
});

test('serial faults, unhealthy resets, stale and stalled progress fail without leaking logs', () => {
  for (const [input, fault] of [
    ['\x1b[31mGuru Meditation Error\x1b[0m', 'panic'], ['Brownout detector was triggered', 'brownout'],
    ['Task watchdog got triggered', 'watchdog'], ['LittleFS mount failed', 'storage-error'],
    [lines().replace(' 1 1000', ' 6 1000'), 'task watchdog'],
    [lines().replaceAll(/ \d+ ok/g, ' 0 ok'), 'stalled'],
    [lines().replace(' ok', ' engine-fault'), 'engine-fault'], ['@C3BOOT 2', 'invalid-boot-record'],
    [lines(1, 'ember-audio'), 'wrong-variant']
  ]) {
    const parser = diagnostics('ember');
    parser.push('wifi secret\n' + input + '\n');
    const result = parser.finish();
    assert.ok(result.faults.includes(fault), fault);
    assert.doesNotMatch(JSON.stringify(result), /secret/);
  }
  let now = 1;
  const parser = diagnostics('ember', undefined, false, () => now);
  parser.push(lines());
  now += 5000;
  assert.equal(parser.finish().detail, 'heartbeat-lost');
  assert.equal(diagnostics('ember').finish().status, 'inconclusive');
});

test('only verified C3 reset runs pass and reports exclude USB identifiers', async () => {
  const report = await simulate(fake());
  assert.equal(report.status, 'pass');
  assert.deepEqual(report.cycles.map(c => c.work.end), [150, 150, 150]);
  assert.doesNotMatch(JSON.stringify(report), /secret/);
  const io = fake();
  io.identify = () => assert.fail('Unexpected probe');
  assert.equal((await simulate(io, { ...job, mode: 'listen', cycles: 1 })).status, 'inconclusive');
  assert.equal((await simulate(io, { ...job, port: 'COM1' })).cycles.length, 0);
  io.identify = () => 'esp32s3';
  assert.match((await simulate(io)).detail, /Expected ESP32-C3/);
});

test('stop at first repeated boot, changed image, disconnect or wrong firmware', async () => {
  for (const [input, fault] of [[lines(), 'same-boot'], [lines(2, 'ember', 'a'.repeat(64)), 'firmware-changed'],
    [lines(2, 'haxel-ble'), 'wrong-variant'], [null, 'Serial capture interrupted']]) {
    const io = fake();
    let count = 0;
    io.capture = (port, push) => push(Buffer.from(++count === 1 ? lines() : input));
    const report = await simulate(io);
    assert.equal(count, 2);
    assert.equal(report.status, 'fail');
    assert.ok(report.detail.includes(fault));
  }
});

test('readiness binds serial evidence to the exact ELF and preserves operator checks', async () => {
  const report = await simulate(fake());
  const candidate = { project: 'Ember', env: job.env, firmware: { elfSha256: elf }, automated: 'pass',
    measurement: { budget: { passed: true } }, bench: ['Verify lights'], gates: [] };
  const assess = () => assessReadiness(candidate, null, [], report);
  assert.equal(assess().serialAcceptance, report);
  assert.equal(assess().hardware, 'pending');
  report.status = 'fail';
  assert.equal(assess().decision, 'Blocked');
  candidate.firmware.elfSha256 = 'a'.repeat(64);
  assert.equal(assess().serialAcceptance, undefined);
});

test('local endpoint validates requests, excludes concurrent users and releases the port on abort', async t => {
  const app = express();
  app.use(express.json());
  const io = fake();
  install(app, io);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const post = (args, signal) => fetch('http://127.0.0.1:' + server.address().port + '/api/acceptance', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ ...job, projectDir: dir, ...args })
  });
  const projectDir = path.resolve(__dirname, '../../PlatformIO/01_Starters_Tests/C3Bench');
  io.fixture = async (target, port, mode) => ({ port, mode, env: target.env });
  const ember = { projectDir: dir, env: 'audio', mode: 'ember-phone', cycles: 1 };
  assert.equal((await post(ember)).status, 200);
  assert.equal((await post({ ...ember, env: 'esp32c3' })).status, 400);
  assert.equal((await post({ ...ember, projectDir })).status, 400);
  const fixture = { projectDir, cycles: 1, mode: 'phone' };
  assert.deepEqual(await (await post(fixture)).json(), { port: job.port, mode: 'phone', env: job.env });
  assert.equal((await post({ ...fixture, cycles: 3 })).status, 400);
  assert.equal((await post({ mode: 'phone', cycles: 1 })).status, 400);
  for (const invalid of [{ mode: 'flash' }, { port: '' }, { cycles: 12 }, { projectDir: __dirname }]) {
    assert.equal((await post(invalid)).status, 400);
  }
  assert.equal((await (await post()).json()).status, 'pass');
  let ready;
  const started = new Promise(resolve => {
    ready = resolve;
  });
  io.capture = async (port, push, signal) => {
    ready();
    await once(signal, 'abort');
    signal.throwIfAborted();
  };
  const controller = new AbortController();
  const pending = post({}, controller.signal);
  await started;
  assert.equal((await post()).status, 409);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  for (let retry = 0; io.active.acceptance && retry < 50; retry++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(io.active.acceptance, null);
});

test('only valid ESP app descriptors supply an ELF fingerprint', () => {
  const { appElf } = require('./app-image');
  const bytes = Buffer.alloc(208);
  bytes[0] = 0xe9;
  bytes.write(elf, 176, 'hex');
  assert.equal(appElf(bytes), undefined);
  bytes.writeUInt32LE(0xabcd5432, 32);
  assert.equal(appElf(bytes.subarray(0, 207)), undefined);
  assert.equal(appElf(bytes), elf);
});

test('fixture aggregate checks reject clipping, bad timing and incomplete stimuli', () => {
  const { execFileSync } = require('node:child_process');
  execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-B', '-m', 'unittest', 'test_measure', 'test_ember'], {
    cwd: path.resolve(__dirname, '../bench'), timeout: 10000, windowsHide: true
  });
});

test('physical gates separate fixture evidence, tested ELF and operator observation', () => {
  const { fixtureSummary } = require('./public/physical');
  const raw = {
    version: 1, port: 'COM6', started: '2026-12-29T16:00:00Z', finished: '2026-12-29T16:00:20Z',
    mic: { status: 'pass', quiet: { min: 1800, max: 2100, samples: 11200, clipped: 0, medianRms: 20 },
      mode: 'phone', bursts: [{ hits: 8 }, { hits: 7 }] },
    led: { sequence: 'pass', visual: 'pass', steps: ['red', 'green', 'blue', 'white', 'off'].map(color => ({ color })) }
  };
  const fixture = fixtureSummary(raw);
  raw.mic.quiet.min = 4095;
  assert.throws(() => fixtureSummary(raw));
  const pulse = { firstWrite: 5, lastWrite: 20, firstMs: 500, lastMs: 1000, hits: 8, samples: 9 };
  const quiet = { ...pulse, hits: 0 };
  const ember = { port: 'COM6', project: 'Ember', env: 'audio', mode: 'ember-phone', elf,
    status: 'pass', visual: 'pending', started: '2026-12-29T16:04:00Z', finished: '2026-12-29T16:04:20Z',
    blue: 5, rmtErrors: 0, windows: { first: pulse, second: pulse, quiet, gap: quiet, recovery: quiet } };
  const candidate = { project: 'Ember', env: 'audio', gates: [], bench: ['cold boot'], automated: 'pass',
    measurement: { budget: { passed: true } }, firmware: { elfSha256: elf } };
  const assess = () => assessReadiness(candidate, null, [], undefined, { fixture, ember });
  assert.equal(assess().physical.fixture, fixture);
  assert.equal(assess().physical.awaiting, true);
  ember.visual = 'pass';
  assert.equal(assess().physical.awaiting, false);
  ember.rmtErrors = 1;
  assert.equal(assess().decision, 'Blocked');
  ember.rmtErrors = 0;
  ember.visual = 'fail';
  assert.equal(assess().decision, 'Blocked');
  ember.elf = 'c'.repeat(64);
  assert.equal(assess().physical.ember, undefined);
  assert.equal(assess().physical.awaiting, true);
  ember.port = 'COM7';
  assert.equal(assess().physical.fixture, undefined);
  candidate.project = 'Haxel';
  assert.deepEqual(assess().physical, {});
});

test('intentional RTC restart requires software reset and never hides a real crash', () => {
  const trace = lines().replaceAll('00000001 1 ', '00000001 3 ').replaceAll(' ok', ' ok HYGIENE_REBOOT');
  const read = data => {
    const parser = diagnostics('ember');
    parser.push(data);
    return parser.finish();
  };
  assert.equal(read(trace).reset, 'HYGIENE_REBOOT');
  assert.equal(read(trace).status, 'pass');
  assert.equal(read(trace.replaceAll('00000001 3 ', '00000001 4 ')).status, 'fail');
  assert.equal(read(trace + lines(2)).status, 'fail');
  assert.equal(read(trace.replaceAll(' ok', ' boot-failed')).status, 'fail');
});

test('bounded RTC campaign rejects missing cycles, crashes, missing intent and broken checkpoints', () => {
  const { verify } = require('../bench/restart/verify');
  const boots = Array.from({ length: 21 }, (_, i) => {
    const cycle = String(i + 1).padStart(8, '0');
    const record = lines(i + 1, 'restart-bench')
      .replaceAll(cycle + ' 1 ', cycle + (i ? ' 3 ' : ' 1 '))
      .replaceAll(' ok', ' ok' + (i ? ' HYGIENE_REBOOT' : ''));
    return record.replaceAll('\r\n', '\n@RESTART ' + i + ' 20 ' + (i === 20 ? 'DONE' : 'RUN') + '\n');
  });
  const capture = boots.join('');
  assert.equal(verify(capture).cycles, 20);
  assert.throws(() => verify(boots.slice(1).join('')));
  assert.throws(() => verify(capture.replaceAll(' HYGIENE_REBOOT', '')));
  assert.throws(() => verify(capture.replace('RUN', 'FAIL')));
  assert.throws(() => verify(capture.replace('RUN', 'RUN\nGuru Meditation')));
});
