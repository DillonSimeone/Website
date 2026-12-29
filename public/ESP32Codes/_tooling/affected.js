const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { cases } = require('./test-modules');

const root = path.resolve(__dirname, '..');
const audio = 'PlatformIO/02_Audio_Haptics/';
const visuals = 'PlatformIO/03_Visuals_Art/';
const receivers = ['receiver-idf4', 'receiver-idf5'];
const family = ['wire-format', ...receivers, 'packets'];
const projects = new Map([
  ...[audio + 'ESP32HapticControl_INMP441', audio + 'INMP411sanitytest/autoDetect',
    visuals + 'MAX7219_Bullshit', visuals + 'LightBaton/reactiveHandleLightMotion',
    ...['DeafDoorbell/Leader', 'DeafDoorbell/Follower', 'ESP32NOW/RobotController', 'SignalForwarder']
      .map(name => 'PlatformIO/04_Communications/' + name)]
    .map(dir => [dir, ['nvs-schema']]),
  [audio + 'Haxel/firmware', ['haxel-boot', 'haxel-runtime', 'haxel-custom', 'haxel-settings', 'haxel-cadence', 'haxel-catalog', 'haxel-ble-upload']],
  [audio + 'WirelessHaptic/ESP32_AudioHaptic_Leader', ['nvs-schema', 'leader-settings', ...family]],
  [audio + 'WirelessHaptic/ESP32_AudioHaptic_Follower_Simple', family],
  [audio + 'WirelessHaptic/ESP32_AudioHaptic_Follower_DRV2605L', family],
  [audio + 'INMP411sanitytest/hardcoded', ['signals', 'i2s-failures']],
  [audio + 'esp32c3_ble_mic', ['packets', 'visual']],
  [visuals + 'Ember/firmware', ['ember-boot', 'ember-audio-boot', 'ember-settings', 'ember-audio-settings', 'ember-expressions', 'ember-portal', 'visual']],
  [visuals + 'WebFastLed', ['webfastled', 'webfastled-settings']],
  [visuals + 'MidiLedBrace', ['reactive-leds']],
  [visuals + 'ledbrace', ['reactive-leds']],
  ...['cymaSpaceStarFFT', 'cymaSpaceStarFFTAudioLux', 'cymaSpaceStarFFTPrototype2', 'cymaSpaceStarFFTPrototype3']
    .map(name => [visuals + 'CymaSpace/' + name, ['reactive-leds']])
]);
const modules = new Map([
  ['StorageSchema', ['nvs-schema']],
  ['AudioProcessing', ['signals', 'packets']],
  ['BleNotifications', ['signals']],
  ['EspNowReceive', receivers],
  ['I2sAudioInput', ['i2s-failures']],
  ['WirelessHaptic/shared', family],
  ['CymaSpace/shared', ['reactive-leds']],
  ['03_Visuals_Art/shared', ['reactive-leds']]
]);
const all = [...cases.map(([name]) => name), 'packets', 'visual'];
const full = reason => ({ full: true, reason, names: all, targets: [] });

function changedFiles() {
  const git = args => execFileSync('git', [...args, '--', '.'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', windowsHide: true, maxBuffer: 4194304
  }).split('\0').filter(Boolean);
  return [...new Set([
    ...git(['diff', '--relative', '--no-ext-diff', '--no-renames', '--name-only', '-z', 'HEAD']),
    ...git(['ls-files', '--others', '--exclude-standard', '-z'])
  ])];
}

function audit() {
  return JSON.parse(execFileSync(process.execPath, ['audit.js'], {
    cwd: __dirname, encoding: 'utf8', windowsHide: true, maxBuffer: 4194304
  }));
}

function select(files, index) {
  if (!files.length || index.projects.some(project => project.sharedInputs == null)) {
    return full('No changes or incomplete dependency index');
  }
  const selected = new Set();
  const targets = new Set();
  const add = names => names.forEach(name => selected.add(name));
  function includeProject(dir, env) {
    const project = index.projects.find(item => item.path === dir);
    if (!project || !projects.has(dir)) {
      return false;
    }
    add(projects.get(dir));
    for (const name of project.c3) {
      if (!env || env === name) {
        targets.add(dir + ' / ' + name);
      }
    }
    return true;
  }
  for (const raw of files) {
    const file = path.relative(root, path.resolve(root, raw)).split(path.sep).join('/');
    const shared = file.match(/^PlatformIO\/00_SharedCode\/([^/]+)\//) ||
      file.match(/^PlatformIO\/(?:[^/]+\/)*?([^/]+\/shared)\//);
    if (shared) {
      const name = shared[1];
      const consumers = index.consumers[name];
      if (!modules.has(name) || !consumers?.length) {
        return full('Unmapped shared dependency ' + name);
      }
      add(modules.get(name));
      for (const consumer of consumers) {
        if (!includeProject(consumer.project, consumer.env)) {
          return full('Unmapped consumer ' + consumer.project);
        }
      }
      continue;
    }
    const project = index.projects.find(item => file === item.path || file.startsWith(item.path + '/'));
    if (!project || !includeProject(project.path)) {
      return full('Unmapped input ' + file);
    }
    for (const name of project.modules) {
      add(modules.get(name) || []);
    }
  }
  if (!selected.size || [...selected].some(name => !all.includes(name))) {
    return full('Incomplete test mapping');
  }
  return { full: false, names: all.filter(name => selected.has(name)), targets: [...targets].sort() };
}

function plan(args) {
  if (!args.length) {
    return full('Default suite');
  }
  if (!(args.length === 1 && args[0] === '--changed') && !(args.length > 1 && args[0] === '--affected')) {
    throw Error('Usage: node _tooling/regression.js [--changed | --affected path ...]');
  }
  try {
    const files = args[0] === '--changed' ? changedFiles() : args.slice(1);
    if (files.some(file => !require('node:fs').existsSync(path.resolve(root, file)))) {
      return full('Removed or missing input');
    }
    return select(files, audit());
  } catch (error) {
    return full('Dependency discovery failed. Check Git access and node _tooling/audit.js');
  }
}
module.exports = { plan, select, audit, all };
