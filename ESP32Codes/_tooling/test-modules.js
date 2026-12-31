const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const haxel = '../PlatformIO/02_Audio_Haptics/Haxel/firmware/src';
const ember = '../PlatformIO/03_Visuals_Art/Ember/firmware/src';
function settingsFlags(src, env) {
  return ['-std=c++17', '-Itests/storage', '-I../PlatformIO/00_SharedCode/SettingsPublish/src', '-Itests/virtual-esp32', '-I../PlatformIO/00_SharedCode/StorageSchema/src', '-I' + src, '-I' + src + '/../.pio/libdeps/' + env + '/ArduinoJson/src'];
}
const starters = require('./lifecycle').load().filter(entry => entry.native);
const wireless = '../PlatformIO/02_Audio_Haptics/WirelessHaptic';
const leader = wireless + '/ESP32_AudioHaptic_Leader';
const fft = leader + '/.pio/libdeps/esp32c3/arduinoFFT/src';
const soak = ['-std=c++17', '-O2', '-Itests/soak'];
const json = '-I' + haxel + '/../.pio/libdeps/c3BLU/ArduinoJson/src';
const cases = [
  ['startup-health', 'tests/startup-health.cpp'],
  ['field-trace', 'tests/field-trace.cpp', '-DAPOTHEOSIS_FIELD=1'],
  ['rejuvenation', 'tests/rejuvenation.cpp', '-I../PlatformIO/00_SharedCode/Rejuvenation/src'],
  ['soak-radio', 'tests/soak/radio.cpp', ...soak, '-I' + wireless + '/shared',
    '-I' + leader + '/src', '-I' + fft, fft + '/arduinoFFT.cpp',
    '-I../PlatformIO/00_SharedCode/AudioProcessing/src', '-I../PlatformIO/04_Communications/ESP32NOW/shared'],
  ['soak-wifi', 'tests/soak/wifi.cpp', ...soak, '-I../PlatformIO/00_SharedCode/WifiPortalLite/src',
    '-I../PlatformIO/00_SharedCode/PortalSession/src'],
  ['soak-ble', 'tests/soak/ble.cpp', ...soak, json, '-Wno-unused-parameter',
    '-I../PlatformIO/00_SharedCode/BleNotifications/src', '-I../PlatformIO/02_Audio_Haptics/esp32c3_ble_mic/src',
    '-I../PlatformIO/HaxelMisc/HaxelCYDController/src'],
  ['soak-heap', 'tests/soak/heap.cpp', ...soak, json, '-I' + haxel],
  ['doorbell-uptime', 'tests/doorbell-uptime.cpp', '-std=c++17'],
  ['glove', 'tests/glove.cpp', '-I../PlatformIO/05_Robotics_Vehicles/DataGlove/shared'],
  ['portal-session', 'tests/portal-session.cpp', '-I../PlatformIO/00_SharedCode/PortalSession/src'],
  ['piezo', 'tests/piezo.cpp', '-I../PlatformIO/04_Communications/ESP32NOW/shared'],
  ['starter', 'templates/c3/test/envelope.cpp', '-Itemplates/c3/src', '-I../PlatformIO/00_SharedCode/AudioProcessing/src'],
  ...starters.map(entry => ['project-' + entry.id, '../PlatformIO/' + entry.path + '/test/envelope.cpp',
    '-I../PlatformIO/' + entry.path + '/src', '-I../PlatformIO/00_SharedCode/AudioProcessing/src']),
  ['bench-adc', 'bench/adc.cpp', '-I../PlatformIO/01_Starters_Tests/C3Bench/src'],
  ['boot-report', 'tests/boot-report/report.cpp', '-Itests/boot-report', '-I../PlatformIO/00_SharedCode/C3BootReport/src'],
  ['webfastled-settings', 'tests/webfastled/settings.cpp',
    ...settingsFlags('../PlatformIO/03_Visuals_Art/WebFastLed/src', 'esp32c3')],
  ['haxel-fields', 'tests/haxel/state-fields.cpp', ...settingsFlags(haxel, 'c3BLU')],
  ['haxel-custom', 'tests/haxel/custom.cpp', '-DM_PI=3.14159265358979323846', '-DHAXEL_HOST_TEST', ...settingsFlags(haxel, 'c3BLU'),
    haxel + '/core/PatternRegistry.cpp', haxel + '/patterns/CustomPatternEvaluator.cpp'],
  ['nvs-schema', 'tests/virtual-esp32/nvs.cpp', '-std=c++17', '-Itests/virtual-esp32',
    '-I../PlatformIO/00_SharedCode/StorageSchema/src',
    '-I../PlatformIO/02_Audio_Haptics/WirelessHaptic/ESP32_AudioHaptic_Leader/src'],
  ['haxel-runtime', 'tests/haxel/runtime.cpp', '-DHAXEL_HOST_TEST', ...settingsFlags(haxel, 'c3BLU'),
    haxel + '/core/PatternRegistry.cpp'],
  ['ember-audio-boot', 'tests/ember/boot.cpp', '-DEMBER_AUDIO', ...settingsFlags(ember, 'audio')],
  ['ember-boot', 'tests/ember/boot.cpp', ...settingsFlags(ember, 'esp32c3')],
  ['haxel-boot', 'tests/haxel/boot.cpp', '-DHAXEL_HOST_TEST', '-DHAXEL_FEATURE_LED=1', ...settingsFlags(haxel, 'c3BLU')],
  ['i2s-failures', 'tests/i2s/failures.cpp', '-Itests/i2s'],
  ['ember-settings', 'tests/ember/settings.cpp', ...settingsFlags(ember, 'esp32c3')],
  ['ember-audio-settings', 'tests/ember/settings.cpp', '-DEMBER_AUDIO', ...settingsFlags(ember, 'audio')],
  ['haxel-settings', 'tests/haxel/settings.cpp', '-DHAXEL_HOST_TEST', '-DHAXEL_FEATURE_LED=1', ...settingsFlags(haxel, 'c3BLU')],
  ['haxel-cadence', 'tests/haxel/cadence.cpp', '-std=c++17', '-I' + haxel],
  ['haxel-catalog', 'tests/haxel/patterns.cpp', '-std=c++17', '-DHAXEL_HOST_TEST',
    '-Itests/haxel', '-I' + haxel, haxel + '/core/PatternRegistry.cpp', haxel + '/patterns/Patterns.cpp'],
  ['haxel-ble-upload', 'tests/haxel/upload.cpp', '-std=c++17', '-I' + haxel],
  ['ember-expressions', 'tests/ember/expressions.cpp'],
  ['ember-portal', 'tests/ember/portal.cpp'],
  ['webfastled', 'tests/webfastled/patterns.cpp', '-Itests/webfastled'],
  ['reactive-leds', 'tests/reactive.cpp'],
  ['leader-settings', 'tests/settings.cpp'],
  ['signals', 'module-test.cpp'],
  ['wire-format', '../PlatformIO/02_Audio_Haptics/WirelessHaptic/shared/protocol_test.cpp'],
  ['receiver-idf4', 'tests/esp-now/receive.cpp', '-Itests/esp-now', '-DTEST_IDF=4', '-pthread'],
  ['receiver-idf5', 'tests/esp-now/receive.cpp', '-Itests/esp-now', '-DTEST_IDF=5', '-pthread']
];
function run(names) {
  for (const name of names) {
    if (!cases.some(entry => entry[0] === name)) {
      throw Error('Unknown native test ' + name);
    }
  }
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'esp32-module-tests-'));
  const options = { cwd: __dirname, stdio: 'inherit', windowsHide: true };
  try {
    for (const [name, source, ...flags] of cases) {
      if (names.length && !names.includes(name)) {
        continue;
      }
      const json = flags.find(flag => flag.endsWith('/ArduinoJson/src'));
      if (json && !fs.existsSync(path.resolve(__dirname, json.slice(2), 'ArduinoJson.h'))) {
        throw Error('Install PlatformIO dependencies for ' + name + ' first. Expected ' + json.slice(2));
      }
      const binary = path.join(output, name + (process.platform === 'win32' ? '.exe' : ''));
      execFileSync(process.env.CXX || 'g++', [
        '-std=c++11', '-I../PlatformIO/00_SharedCode/StartupHealth/src', '-Wall', '-Wextra', '-Werror', ...flags, source, '-o', binary
      ], options);
      if (name === 'boot-report') {
        const parser = require('./uploader/boot-diagnostics').diagnostics('ember');
        parser.push(execFileSync(binary, [], { ...options, stdio: 'pipe', timeout: 15000 }));
        const result = parser.finish();
        if (result.status !== 'pass' || result.samples !== 3 || result.boot !== '00123abc' ||
            result.elf !== 'beef'.padEnd(64, '0') || result.work.end !== 400) {
          throw Error('Firmware boot record incompatible with uploader');
        }
      } else {
        execFileSync(binary, [], { ...options, timeout: 15000 });
      }
      console.log('Passed ' + name);
    }
  } finally {
    fs.rmSync(output, { recursive: true, force: true });
  }
}

if (require.main === module) {
  run(process.argv.slice(2));
}
module.exports = { cases };
