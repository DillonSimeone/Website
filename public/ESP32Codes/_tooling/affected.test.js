const test = require('node:test');
const assert = require('node:assert/strict');
const { select, audit, all, plan } = require('./affected');
const index = audit();
const shared = 'PlatformIO/00_SharedCode/';
const ember = 'PlatformIO/03_Visuals_Art/Ember/firmware/src/SettingsStore.h';

test('startup health changes exercise both transports and field diagnostics', () => {
  const result = select([shared + 'StartupHealth/StartupPolicy.lean'], index);
  assert.deepEqual(result, select([shared + 'StartupHealth/src/StartupPolicy.generated.h'], index));
  assert.equal(result.full, false);
  for (const suite of ['startup-health', 'field-trace', 'boot-report']) {
    assert.ok(result.names.includes(suite));
  }
  for (const env of ['c3WIFI', 'c3BLU', 'audio', 'leader-legacy']) {
    assert.ok(result.targets.some(name => name.endsWith('/ ' + env)));
  }
});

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

test('portal, glove and persistence edits include all mapped callers', () => {
  const portal = select([shared + 'PortalSession/src/StationStartup.h'], index);
  assert.equal(portal.full, false);
  assert.equal(portal.targets.length, 3);
  assert.ok(portal.names.includes('portal-session'));
  const glove = select(['PlatformIO/05_Robotics_Vehicles/DataGlove/shared/GloveState.h'], index);
  assert.equal(glove.full, false);
  assert.deepEqual(glove.names, ['glove']);
  assert.equal(glove.targets.length, 3);
  const settings = select([shared + 'SettingsPublish/src/SettingsPublish.h'], index);
  assert.equal(settings.full, false);
  assert.equal(settings.targets.length, 5);
  for (const name of ['haxel-fields', 'ember-boot', 'ember-audio-boot', 'webfastled-settings']) {
    assert.ok(settings.names.includes(name), name);
  }
});

test('DeafDoorbell selects the uptime campaign for both roles and all shared targets', () => {
  const root = 'PlatformIO/04_Communications/DeafDoorbell/';
  for (const [file, count] of [['Follower/src/Uptime.h', 2], ['Leader/src/AlertTiming.h', 3], ['shared/Recovery.h', 5]]) {
    const selection = select([root + file], index);
    assert.equal(selection.full, false);
    assert.ok(selection.names.includes('doorbell-uptime'));
    assert.equal(selection.targets.length, count);
  }
});

test('each maintained project selects an accelerated production fixture', () => {
  for (const entry of require('./lifecycle').load().filter(item => item.stage === 'maintained')) {
    const result = select(['PlatformIO/' + entry.path + '/src/main.cpp'], index);
    assert.equal(result.full, false, entry.id);
    assert.ok(result.names.some(name => name.startsWith('soak-') || name === 'doorbell-uptime'), entry.id);
  }
});

test('rejuvenation selects all nine C3 product profiles and boot evidence', () => {
  const result = select([shared + 'Rejuvenation/src/Rejuvenation.h'], index);
  assert.equal(result.full, false);
  assert.equal(result.targets.length, 9);
  assert.ok(result.names.includes('rejuvenation') && result.names.includes('boot-report'));
});
