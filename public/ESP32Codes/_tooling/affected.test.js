const test = require('node:test');
const assert = require('node:assert/strict');
const { select, audit, all, plan } = require('./affected');
const index = audit();
const shared = 'PlatformIO/00_SharedCode/';
const ember = 'PlatformIO/03_Visuals_Art/Ember/firmware/src/SettingsStore.h';

test('Ember selects both settings variants and visuals without packet replay', () => {
  const result = select([ember], index);
  assert.equal(result.full, false);
  assert.ok(result.names.includes('visual') && result.names.includes('ember-audio-settings'));
  assert.ok(!result.names.includes('packets'));
  assert.equal(result.targets.length, 2);
});

test('shared receive changes follow environment filters and protocol users', () => {
  const result = select([shared + 'EspNowReceive/src/EspNowReceive.h'], index);
  assert.equal(result.full, false);
  assert.ok(result.targets.some(name => name.endsWith('/ c3WIFI')));
  assert.ok(!result.targets.some(name => name.endsWith('/ c3BLU')));
  assert.ok(result.names.includes('receiver-idf4') && result.names.includes('receiver-idf5'));
  assert.ok(result.names.includes('wire-format'));
});

test('family and cross-family selections combine without duplicate suites', () => {
  const result = select([ember, 'PlatformIO/02_Audio_Haptics/WirelessHaptic/shared/HapticProtocol.h',
    shared + 'I2sAudioInput/src/I2sAudioInput.h'], index);
  assert.equal(result.full, false);
  assert.ok(result.names.includes('packets') && result.names.includes('visual'));
  assert.ok(result.names.includes('i2s-failures'));
  assert.equal(result.names.length, new Set(result.names).size);
});

test('missing coverage, unavailable inputs and empty lists select everything', () => {
  for (const files of [[], ['_tooling/regression.js'], [ember, 'other'], [shared + 'unknown/src/test.h']]) {
    assert.deepEqual(select(files, index).names, all);
  }
  assert.ok(select([ember], { projects: [{ sharedInputs: null }] }).full);
  assert.ok(plan(['--affected', ember + '.removed']).full);
  assert.throws(() => plan(['--affected']), /Usage/);
});

test('storage schema changes include both boot sequences and all C3 storage consumers', () => {
  const result = select([shared + 'StorageSchema/src/StorageSchema.h'], index);
  assert.equal(result.full, false);
  for (const name of ['haxel-boot', 'haxel-runtime', 'haxel-custom', 'ember-boot', 'webfastled-settings', 'nvs-schema']) {
    assert.ok(result.names.includes(name), name);
  }
  assert.ok(result.targets.some(entry => entry.endsWith('DeafDoorbell/Follower / esp32c3-repeater')));
  assert.ok(result.targets.some(entry => entry.endsWith('SignalForwarder / esp32-c3')));
});
