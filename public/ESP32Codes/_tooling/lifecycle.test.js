const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { load, validate } = require('./lifecycle');
const { create } = require('./new-firmware');
const { describe } = require('./uploader/catalog');
const { dependencies } = require('./uploader/dependencies');
const { select } = require('./affected');

test('all scanned projects are registered, documented and have resolved inputs', () => {
  const audit = JSON.parse(execFileSync(process.execPath, ['audit.js', '--check'], {
    cwd: __dirname, encoding: 'utf8', windowsHide: true
  }));
  assert.deepEqual(audit.duplicates, []);
  const result = select(['PlatformIO/04_Communications/ESP32NOW/shared/PiezoChange.h'], audit);
  assert.deepEqual(result.names, ['soak-radio', 'piezo']);
  assert.equal(result.targets.length, 2);
  assert.ok(result.targets.every(item => item.includes('ESP32NOW/Sender')));
  const archive = audit.projects.find(item => item.lifecycle.id === 'esp32now-sender-doitesp32');
  assert.equal(archive.lifecycle.stage, 'archived');
  assert.ok(archive.c3.includes('esp32c3'));
  assert.equal(archive.lifecycle.related, 'esp32now-sender');
});

test('registry rejects orphan archives, untracked projects and collisions', () => {
  const record = { id: 'trial', path: 'Trial', stage: 'experiment' };
  assert.throws(() => validate([record, record]));
  assert.throws(() => validate([{ ...record, stage: 'archived', related: 'missing', reason: 'test' }]));
  assert.throws(() => validate([{ ...record, path: '../other' }]));
  assert.throws(() => validate([record], []));
});

test('generator creates a discoverable project and refuses overwrites or traversal', t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'c3-starter-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'PlatformIO');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'lifecycle.json'), '[]');
  fs.cpSync(path.resolve(__dirname, '../PlatformIO/00_SharedCode/AudioProcessing'),
    path.join(root, '00_SharedCode/AudioProcessing'), { recursive: true });
  for (const name of ['..', 'CON', 'Foo/Bar', 'firmware', 'outside\\bad', '']) {
    assert.throws(() => create(name, root));
  }
  const dir = create('PulseMeter', root);
  assert.throws(() => create('pulsemeter', root));
  assert.throws(() => create('PulseMeter', root));
  const registry = load(root);
  assert.equal(registry.length, 1);
  assert.equal(describe('PlatformIO/PulseMeter', {}, registry).lifecycle.stage, 'experiment');
  assert.deepEqual(dependencies(dir, 'esp32c3').modules, ['AudioProcessing']);
  assert.match(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), /^# PulseMeter/);
  assert.ok(fs.existsSync(path.join(dir, 'test/envelope.cpp')));
});
