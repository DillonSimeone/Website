const byId = id => document.getElementById(id);
const number = n => n.toLocaleString('en-US');
const { before, now, tests, projects, modules } = snapshot;
const cuts = Object.values(tests.campaigns).reduce((a, b) => a + b);
const reduction = (100 * (1 - now.repeated / before.repeated)).toFixed(1);

function add(parent, tag, text = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

function button(parent, label, action) {
  const control = add(parent, 'button', label);
  control.onclick = action;
  return control;
}

function choose(parent, value) {
  for (const child of parent.children) {
    child.setAttribute('aria-pressed', child.value === value);
  }
}

function snippet(parent, text) {
  const box = add(parent, 'div');
  box.className = 'snippet';
  const code = add(box, 'pre', text);
  const copy = button(box, 'Copy', async () => {
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      copy.textContent = 'Selected';
    }
    setTimeout(() => {
      copy.textContent = 'Copy';
    }, 1800);
  });
}

const tasks = [
  ['Start a project', 'Choose an example, strip out old hardware assumptions, set up the C3 build and arrange your own tests.',
    'Generate a C3 project, README, processing module and host test together. The new test joins the regression suite automatically.', 'start'],
  ['Change shared code', 'Search the tree for callers, compare board flags and work out which firmware variants need another build.',
    'Pick a header and inspect its consumers, affected checks and C3 environments. The selector falls back to full regression when coverage is uncertain.', 'library'],
  ['Check a signal change', 'Reproduce the sound or vibration by hand and judge the result on a device. Stimulus levels vary from run to run.',
    'Replay the same samples against saved output references. Review changed haptic packets or Ember frames before spending time on physical tuning.', 'tests'],
  ['Prepare a release', 'Collect flash and RAM readings from separate builds, check the build options match and assemble verification results manually.',
    'Save a reference for one environment. Check readiness compares costs and collects automated gate results, leaving physical acceptance visible.', 'uploader']
];
for (const [title, previous, next, target] of tasks) {
  button(byId('tasks'), title, () => {
    choose(byId('tasks'), target);
    byId('oldTask').textContent = previous;
    byId('newTask').textContent = next;
    byId('jump').href = '#' + target;
  }).value = target;
}
byId('tasks').firstElementChild.click();

function starter() {
  const name = byId('name').value;
  const area = byId('commands');
  area.replaceChildren();
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(name) ||
      /^(con|aux|prn|nul|com[1-9]|lpt[1-9]|shared|dist|output|node_modules|src|firmware)$/i.test(name) ||
      projects.some(p => p.id === name.toLowerCase().replace(/[_-]+/g, '-').replace(/-$/, '') ||
        p.title.split(' / ').at(-1).toLowerCase() === name.toLowerCase())) {
    add(area, 'p', 'Choose an unused name. Start with a letter and use letters, digits, hyphens or underscores.');
    return;
  }
  snippet(area, 'node _tooling/new-firmware.js ' + name);
  add(area, 'pre', 'PlatformIO/' + name + '/\n├─ platformio.ini     C3 build\n├─ src/main.cpp       timing and input\n├─ src/Envelope.h     signal processing\n├─ test/envelope.cpp  host assertions\n└─ README.md          bring-up notes');
  snippet(area, 'node _tooling/regression.js --affected PlatformIO/' + name + '/src/Envelope.h');
}

byId('name').oninput = starter;
starter();

const examples = {
  PortalSession: ['Start a synchronous portal', 'WebFastLed and PWM share a bounded connection attempt. Cogworks and PWM configure wildcard DNS and validate numeric fields. Keep credentials, AP policy, routes and the choice of synchronous or asynchronous HTTP in the device.', '#include <StationStartup.h>\\nconst bool joined = portalSession::startStation(ssid, pass, 10000, 250);'],
  Spectrum16: ['Drive pixels from a 16-bit mic', 'The two diagnostics share left-channel I2S, a 1024-point FFT and a hue response. Define the pin macros before inclusion. Include the pixel adapter in one translation unit only.', '#include <SpectrumPixels.h>\\n// In setup\\nspectrum16::setupI2SMic();\\nspectrum16::ledSetup();\\n// In loop\\nspectrum16::analyzeFreq(false);\\nspectrum16::ledFreqAmp();'],
  OtaUploadForm: ['Share update progress', 'Ember and DeafDoorbell embed one upload script. Each application supplies its own page markup, authentication policy and firmware writer. The header is a string literal fragment.', 'static const char script[] PROGMEM =\\n#include <OtaUploadForm.h>\\n;'],
  AudioProcessing: ['Smooth a signal', 'Use different attack and release rates for an LED envelope or a motor response. Keep the sample source, thresholds and output mapping local.', 'level = audioProcessing::smooth(level, sample, 0.5f, 0.25f);'],
  I2sAudioInput: ['Bring up an I2S microphone', 'Configure a compatible 32-bit input and check the driver result before reading. Keep pins and channel selection in the board profile. Older 16-bit projects use separate drivers.', 'const esp_err_t result = i2sAudioInput::begin(config);'],
  BleNotifications: ['Fit a BLE notification', 'Check the client subscription and negotiated payload capacity. Keep pairing, command parsing and fragmentation in your device protocol. This helper covers BLE only.', 'if (bleNotifications::subscribed(cccd) &&\n    length <= bleNotifications::capacity(mtu)) {\n    bleNotifications::publish(characteristic, data, length);\n}'],
  WifiPortalLite: ['Recover a Wi-Fi connection', 'Use a persistent StaMonitor for station startup and reconnects. Ember owns the captive portal, routes and fallback policy. This library handles the station connection only.', 'shared_wifi::StaMonitor station;\n// In setup with a populated StaConfig\nstation.connect(cfg);\n// In loop\nstation.service(millis(), cfg.ssid, cfg.hostname, enabled, apMode);'],
  EspNowPeer: ['Register a radio peer', 'After Wi-Fi station and ESP-NOW initialization, supply a six-byte address. Handle registration failures locally before allowing sends.', 'const esp_err_t result = espNowPeer::addStationPeer(address);'],
  EspNowReceive: ['Receive across IDF versions', 'Register a handler after ESP-NOW starts. The adapter normalizes the sender address across IDF 4 and 5. Validate packet length and format before queuing a copy.', 'void onPacket(const uint8_t* mac, const uint8_t* data, int length);\n// During initialization\nconst esp_err_t result = espNowReceive::listen<onPacket>();'],
  SettingsPublish: ['Publish a complete settings file', 'Use one writer per temporary path. The helper checks the byte count, closes the file and renames only complete writes. Keep schema validation, serialization policy and write deduplication in the app.', 'const bool saved = settingsPublish::saveJson(\\n    LittleFS, "/meter.tmp", "/meter.json", doc);'],
  StorageSchema: ['Protect saved settings', 'Check the namespace version before touching fields. Handle legacy values and bounds in your firmware. Preserve unknown layouts on failure.', 'if (storageSchema::open(preferences, "meter", false, 1)) {\n    // Read and validate fields here.\n    preferences.end();\n}'],
  C3BootReport: ['Report boot progress', 'Emit structured serial evidence after work advances. This example uses the bench identity. Register your own variant and meaningful progress counter before enabling acceptance checks.', 'if (c3Boot::due(nowMs)) {\n    c3Boot::report("bench", nowMs, windows, "ok");\n}']
};

function showModule(name) {
  choose(byId('modules'), name);
  const area = byId('contract');
  area.replaceChildren();
  const { header, checks, targets, fallback, consumers } = modules[name];
  const [title, description, code] = examples[name];
  add(area, 'h3', title);
  add(area, 'p', description);
  add(area, 'h4', 'platformio.ini / environment');
  snippet(area, name === 'WifiPortalLite' ? 'lib_extra_dirs = ../00_SharedCode' :
    'build_flags =\n    -I../00_SharedCode/' + name + '/src');
  add(area, 'small', 'Merge into existing options to preserve the USB flags.');
  add(area, 'h4', 'C++ / usage excerpt');
  snippet(area, ['OtaUploadForm', 'Spectrum16'].includes(name) ? code : '#include <' + name + '.h>\n\n' + code);
  add(area, 'h4', 'Used by ' + consumers.length + (consumers.length === 1 ? ' project' : ' projects'));
  add(area, 'p', consumers.join(' · '));
  add(area, 'h4', 'When the header changes');
  snippet(area, 'node _tooling/regression.js --affected ' + header);
  if (fallback) {
    add(area, 'p', 'Full regression selected. ' + fallback + '. Check the consumer builds separately.');
  } else {
    const detail = add(area, 'details');
    add(detail, 'summary', checks.length + ' selected checks / ' + targets.length + ' C3 builds to run separately');
    add(detail, 'p', checks.join(' · '));
    add(detail, 'pre', targets.join('\n'));
  }
  add(area, 'a', 'Read ' + name + ' contract ↗').href = '../PlatformIO/00_SharedCode/' + name + '/MODULE.md';
}

for (const name of Object.keys(examples)) {
  button(byId('modules'), name, () => showModule(name)).value = name;
}
showModule('AudioProcessing');

function row(parent, ...cells) {
  const line = add(parent, 'tr');
  for (const text of cells) {
    add(line, parent.tagName === 'THEAD' ? 'th' : 'td', text);
  }
}

function table(parent, ...headers) {
  const grid = add(parent, 'table');
  row(add(grid, 'thead'), ...headers);
  return add(grid, 'tbody');
}

for (const [label, value, context] of [
  ['Shared libraries', before.libraries + ' → ' + now.libraries, 'Cross-project contracts'],
  ['Direct callers', before.consumers + ' → ' + now.consumers, 'PlatformIO project roots'],
  ['Repeated lines', '−' + reduction + '%', before.repeated + ' → ' + now.repeated + ' in matching blocks'],
  ['Simulated power cuts', number(cuts), Object.keys(tests.campaigns).length + ' recovery campaigns']
]) {
  const group = add(byId('metrics'), 'div');
  add(group, 'dt', label);
  add(group, 'dd', value);
  add(group, 'p', context);
}

byId('cuts').textContent = number(cuts) + ' interruptions. ';
add(byId('cuts'), 'em', 'What survives?');
for (const [prefix, title] of Object.entries({ webfastled: 'WebFastLed', haxel: 'Haxel', wireless: 'WirelessHaptic', ember: 'Ember' })) {
  const entries = Object.entries(tests.campaigns).filter(([key]) => key.startsWith(prefix + '-'));
  const count = entries.reduce((sum, [, n]) => sum + n, 0);
  button(byId('families'), title + ' · ' + count, () => {
    choose(byId('families'), prefix);
    byId('campaigns').replaceChildren();
    for (const [key, n] of entries) {
      const line = add(byId('campaigns'), 'div');
      add(line, 'code', key);
      add(line, 'b', n + ' cuts');
      const bar = add(line, 'meter');
      bar.max = Math.max(...Object.values(tests.campaigns));
      bar.value = n;
      bar.setAttribute('aria-label', key + ' interruptions');
    }
  }).value = prefix;
}
byId('families').children[1].click();
for (const [count, label] of [[tests.node, 'Node tests covering tooling and uploader behavior'],
  [tests.native, 'native C++ fixtures, including the power cuts'],
  [tests.samples, 'recorded samples replayed through two haptic scenarios and three Ember visual modes']]) {
  const line = add(byId('suite'), 'p');
  add(line, 'b', number(count));
  add(line, 'span', label);
}

byId('latest').textContent = 'The last consolidation started at 761 repeated lines. The current scan finds ' +
  number(now.repeated) + '. Some matches are board-specific pin tables and driver initialization. Sharing them would require separate hardware checks.';
byId('revision').textContent = snapshot.from;
function change(key) {
  const delta = (now[key] / before[key] - 1) * 100;
  return (delta < 0 ? 'shrank by ' : 'grew by ') + Math.abs(delta).toFixed(2) + '%';
}
byId('finding').textContent = 'The ESP32Codes tree ' + change('tree') + ' and firmware source ' + change('firmware') +
  '. Repeated lines fell by ' + reduction + '%. The clearest gain is fewer places to make the same edit.';
const ledger = table(byId('ledger'), 'Measure', snapshot.from, 'Now');
for (const [key, label] of Object.entries({ repeated: 'Repeated lines', copies: 'Exact copies', libraries: 'Libraries', consumers: 'Direct callers',
  tests: 'Node test files', local: 'Local source (B)', shared: 'Shared source (B)', firmware: 'All firmware (B)', tooling: 'Tooling (B)', tree: 'Whole tree (B)' })) {
  row(ledger, label, number(before[key]), number(now[key]));
}

const uptime = tests.uptime;
byId('restartEvidence').textContent = 'Ember arms a restart after 24 hours. The shared default is seven days. A largest free heap block below 24 KiB can arm it earlier. After three quiet minutes, the controller hands selected state to the next boot in RTC memory. The host suite checked ' +
  number(uptime.handoffs) + ' simulated handoffs and rejected damaged records. The AED sequence illustrates that handoff.';
byId('coverage').textContent = 'What can go wrong in ' + uptime.days + ' days across ' + uptime.maintained + ' firmwares?';
byId('radioEvidence').textContent = 'Ember scheduled ' + number(uptime.retries) + ' Wi-Fi retries across ' +
  uptime.recoveries + ' simulated month-long outages. The CYD client reconnected ' + uptime.reconnects +
  ' times by request. The BLE mic waited for resubscription. Both WirelessHaptic followers expire stale commands after 500 ms.';
byId('heapEvidence').textContent = 'Haxel’s HTTP and BLE state writers exercised ' + number(uptime.allocations) +
  ' ArduinoJson allocations in ' + number(uptime.cycles) + ' cycles. Peak use was ' + number(uptime.peak) +
  ' bytes. All ' + number(uptime.restored) + ' bytes returned as one free block after each cycle. A separate test split free space into holes too small for an 8 KiB request.';
const days = byId('days');
days.max = uptime.days;
byId('duration').textContent = number(uptime.days) + ' simulated days, ' + uptime.wraps + ' clock wraps';
byId('soak').textContent = 'The native test advanced through ' + number(uptime.beats) +
  ' heartbeat intervals and ' + number(uptime.alerts) + ' alerts. It also checked duplicate packets, motor pulses and alert extensions near timer boundaries.';
function showPairing() {
  const day = Number(days.value);
  const elapsedMs = day * 86400000;
  const oldDue = ((elapsedMs - 3000) | 0) >= 0;
  const state = due => due ? 'Send heartbeat' : 'Wait';
  byId('pairDay').textContent = day + (day === 1 ? ' day' : ' days');
  const panel = byId('timingResult');
  panel.replaceChildren();
  add(panel, 'div', '32-bit clock   ' + number(elapsedMs >>> 0) + ' ms');
  add(panel, 'div', 'Old check      ' + state(oldDue));
  add(panel, 'div', 'Current check  ' + state(elapsedMs >= 3000));
  panel.classList.toggle('mismatch', oldDue !== (elapsedMs >= 3000));
}
for (const day of [1, 25, 30, 50, uptime.days]) {
  button(byId('jumpDays'), 'Day ' + day, () => {
    days.value = day;
    showPairing();
  });
}
days.oninput = showPairing;
showPairing();
