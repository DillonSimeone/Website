const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { check, regressionEvidence } = require('./promotion');
const { assessReadiness } = require('./uploader/public/readiness');
const { expected } = require('./faults');
const { cases } = require('./test-modules');
const { evidence: startupEvidence } = require('./startup-policy');

const fixture = [
  'Full regression. Default suite', 'JavaScript regression passed.',
  startupEvidence,
  ...cases.map(([name]) => 'Passed ' + name),
  ...expected.map(name => 'Campaign ' + name + ' passed 6 cuts'),
  'Replay matched 20 samples in two scenarios.',
  'Replay matched 20 samples through Ember.'
].join('\r\n');

const job = { env: 'c3', project: 'fixture', filesystem: true };
const measurement = {
  ...job, measuredAt: '2026-12-02T06:00:00Z', board: 'c3', platform: 'esp', packages: ['core 1'],
  sizes: { Flash: { usedBytes: 99, limitBytes: 200 }, RAM: { usedBytes: 10, limitBytes: 40 } },
  budget: { passed: true }
};
const reference = JSON.stringify({ ...measurement, measuredAt: '2026-12-01T06:00:00Z' });
const actions = {
  inputs: () => 'stable',
  contracts: () => {},
  regression: () => fixture,
  build: () => ({ measurement, image: { bytes: 99 } }),
  filesystem: () => ({ name: 'littlefs.bin', bytes: 32 })
};

test('promotion needs independent automated, baseline and operator evidence', async () => {
  const result = await check(job, actions);
  assert.equal(result.automated, 'pass');
  assert.equal(assessReadiness(result, null, []).decision, 'Reference required');
  assert.equal(assessReadiness(result, reference, []).decision, 'Hardware checks pending');
  const signed = result.bench.map(() => new Date().toISOString());
  assert.equal(assessReadiness(result, reference, signed).decision, 'Ready for promotion');
  assert.equal(assessReadiness(result, reference.replace('core 1', 'core 2'), signed).decision, 'Blocked');
  assert.equal(assessReadiness(result, JSON.stringify(measurement), signed).decision, 'Blocked');
  assert.equal(result.hardware, 'pending');
});

test('missing, partial and duplicate fault results fail closed', () => {
  assert.throws(() => regressionEvidence(fixture.replace(startupEvidence, '')), /Lean/);
  assert.throws(() => regressionEvidence(fixture + '\n' + startupEvidence), /Lean/);
  assert.throws(() => regressionEvidence(fixture.replace('JavaScript regression passed.', '')), /JavaScript/);
  assert.throws(() => regressionEvidence(fixture.replace('Full regression.', 'Affected tests.')), /Full/);
  assert.throws(() => regressionEvidence(fixture.replace(expected[0] + ' passed 6', 'none passed 6')), /Missing/);
  assert.throws(() => regressionEvidence(fixture + '\nCampaign ' + expected[0] + ' passed 1 cuts'), /Invalid/);
  assert.throws(() => regressionEvidence(fixture.replace('through Ember', 'none')), /replay/);
});

test('report retains independent failures and rejects changed build inputs', async () => {
  let generation = 0;
  const fail = () => { throw Error('failed'); };
  const result = await check(job, { ...actions, inputs: () => String(++generation),
    contracts: fail, filesystem: fail, regression: fail,
    build: () => ({ measurement: { ...measurement, budget: { passed: false } }, image: { bytes: 42 } })
  });
  assert.equal(result.automated, 'blocked');
  assert.deepEqual(result.gates.filter(g => g.status === 'fail').map(g => g.name),
    ['Board contracts', 'Full regression', 'Resource budgets', 'Filesystem', 'Stable inputs']);
  assert.equal(assessReadiness(result, reference, result.bench).decision, 'Blocked');
  const missing = await check({ ...job, filesystem: false }, { ...actions, build: fail });
  assert.equal(missing.automated, 'blocked');
  assert.equal(missing.gates.find(g => g.name === 'Filesystem').status, 'skip');
});

test('promotion endpoint fixes worker and target, serializes jobs and releases after cancellation', async () => {
  const active = {};
  let post;
  let worker;
  const dir = path.resolve(__dirname, '../PlatformIO/03_Visuals_Art/Ember/firmware');
  const api = { post(url, handler) {
    assert.equal(url, '/api/promotion');
    post = handler;
  } };
  require('./uploader/promotion-route').install(api, {
    active, busy: () => active.build, broadcast() {},
    metadata: (_, env) => ({ chip: env, flashable: true })
  }, (exe, args, options) => {
    assert.equal(exe, process.execPath);
    assert.deepEqual(args, [path.join(__dirname, 'promotion.js'), 'esp32c3']);
    assert.equal(options.cwd, dir);
    worker = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    return worker;
  });
  const req = { is: () => true, get: () => 'same-origin',
    body: { projectDir: dir, env: 'esp32c3', command: 'ignored', reference: 'ignored' } };
  const res = {
    code: 200, status(code) { this.code = code; return this; },
    sendStatus(code) { this.code = code; }, json(value) { this.value = value; }
  };
  await post({ ...req, get: () => 'cross-site' }, res);
  assert.equal(res.code, 403);
  await post({ ...req, body: { projectDir: dir, env: 'esp32c6' } }, res);
  assert.equal(res.code, 400);
  const run = post(req, res);
  await post(req, res);
  assert.equal(res.code, 409);
  worker.stdout.write(JSON.stringify({ env: 'esp32c3', version: 1, automated: 'blocked' }));
  worker.emit('close', 2);
  await run;
  assert.equal(res.value.automated, 'blocked');
  assert.equal(active.build, null);
  const retry = post(req, res);
  active.build = null;
  worker.emit('close', null);
  await retry;
  assert.equal(res.code, 500);
  assert.equal(active.benchmark, null);
  assert.equal(active.promotion, null);
});

test('only the current verified candidate can request a distinct field application', async () => {
  const { approve, verifyField } = require('./uploader/deployment');
  const report = await check(job, actions);
  const candidate = { report, token: 'current' };
  const body = { token: 'current', reference, confirmations: report.bench.map(() => report.finishedAt) };
  assert.equal(approve(candidate, body).decision, 'Ready for promotion');
  assert.throws(() => approve(candidate, { ...body, token: 'old' }), /again/);
  assert.throws(() => approve(candidate, { ...body, confirmations: [] }), /Confirm/);
  assert.throws(() => approve(candidate, { ...body, reference: null }), /incomplete/);
  assert.throws(() => approve({ ...candidate, report: { ...report, automated: 'blocked' } }, body), /incomplete/);
  const image = Buffer.alloc(300);
  image[0] = 0xe9;
  image.writeUInt32LE(0xabcd5432, 32);
  assert.throws(() => verifyField(image, { elfSha256: '00'.repeat(32) }), /diagnostic/);
  image[176] = 1;
  assert.equal(verifyField(image, { elfSha256: '00'.repeat(32) }).length, 64);
  image.write('@C3BOOT', 220);
  assert.throws(() => verifyField(image, {}), /telemetry/);
});

test('OTA and crash recovery need explicit hardware checks before a field build', async () => {
  const report = await check({ ...job, startupHealth: true }, actions);
  const req = { token: 'current', reference, confirmations: report.bench.slice(0, 3).map(() => report.finishedAt) };
  assert.ok(report.bench.some(text => text.includes('rollback')));
  assert.ok(report.bench.some(text => text.includes('repair mode')));
  assert.throws(() => require('./uploader/deployment').approve({ token: 'current', report }, req), /Confirm/);
});

test('deployment endpoint rejects missing, stale and cross-site requests without invoking builds', async () => {
  let post;
  const api = { post(url, handler) {
    assert.equal(url, '/api/deployment');
    post = handler;
  } };
  let busy = false;
  const remember = require('./uploader/deployment').install(api, {
    active: {}, busy: () => busy, buildEnv() { assert.fail('unapproved build'); }
  });
  const response = {
    status(code) { this.code = code; return this; },
    sendStatus(code) { this.code = code; },
    json(data) { this.data = data; }
  };
  const request = { is: () => true, get: () => 'same-origin', body: {} };
  await post(request, response);
  assert.equal(response.code, 400);
  await post({ ...request, get: () => 'cross-site' }, response);
  assert.equal(response.code, 403);
  busy = true;
  await post(request, response);
  assert.equal(response.code, 409);
  busy = false;
  const target = { dir: path.resolve(__dirname, '../PlatformIO/03_Visuals_Art/Ember/firmware'), env: 'esp32c3' };
  const report = await check(job, actions);
  remember(target, report);
  assert.ok(report.fieldToken);
  request.body = { token: report.fieldToken, reference, confirmations: report.bench.map(() => report.finishedAt) };
  await post(request, response);
  assert.match(response.data.error, /Inputs changed/);
  remember(target, { automated: 'blocked' });
  await post(request, response);
  assert.match(response.data.error, /again/);
});
