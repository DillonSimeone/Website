// Only the last successful, server-owned promotion candidate can produce a field image.
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID, createHash } = require('node:crypto');
const { fingerprint } = require('../promotion');
const { benchmark } = require('../benchmark');
const { compareBuilds } = require('./public/comparison');
const { assessReadiness } = require('./public/readiness');
const { appElf } = require('./app-image');

const supported = new Map([
  ['04_Communications/DeafDoorbell/Follower', ['esp32c3', 'esp32c3-repeater']],
  ['04_Communications/ESP32NOW/Sender', ['esp32c3']],
  ['03_Visuals_Art/WebFastLed', ['esp32c3']],
  ['02_Audio_Haptics/esp32c3_ble_mic', ['esp32c3']],
  ['02_Audio_Haptics/WirelessHaptic/ESP32_AudioHaptic_Leader', ['esp32c3']],
  ['02_Audio_Haptics/WirelessHaptic/ESP32_AudioHaptic_Follower_Simple', ['esp32c3']],
  ['02_Audio_Haptics/WirelessHaptic/ESP32_AudioHaptic_Follower_DRV2605L', ['esp32c3']],
  ['03_Visuals_Art/Ember/firmware', ['esp32c3', 'audio']],
  ['02_Audio_Haptics/Haxel/firmware', ['c3WIFI', 'c3BLU']],
  ['04_Communications/DeafDoorbell/Leader', ['esp32c3', 'leader-legacy']]
]);

function approve(candidate, body, now = Date.now()) {
  if (!candidate || candidate.token !== body?.token || !body.token) {
    throw Error('Run promotion checks again.');
  }
  const { report } = candidate;
  const stamps = body.confirmations;
  if (!Array.isArray(stamps) || stamps.length !== report.bench.length ||
      !stamps.every(value => typeof value === 'string' &&
        Date.parse(value) >= Date.parse(report.finishedAt) && Date.parse(value) <= now)) {
    throw Error('Confirm every hardware check for this candidate.');
  }
  const assessed = assessReadiness(report, body.reference, stamps, body.serial, body.physical);
  if (assessed.decision !== 'Ready for promotion') {
    throw Error('Promotion gates are incomplete.');
  }
  return assessed;
}

function verifyField(bytes, diagnostic) {
  const elf = appElf(bytes);
  if (!elf || elf === diagnostic.elfSha256 || bytes.includes('@C3BOOT') || bytes.includes('@EMBER 1')) {
    throw Error('Field build still contains telemetry or matches the diagnostic image.');
  }
  return createHash('sha256').update(bytes).digest('hex');
}

function install(app, { active, busy, broadcast, executable, buildEnv }) {
  let candidate;
  function remember(target, report) {
    candidate = null;
    const name = path.relative(path.resolve(__dirname, '../../PlatformIO'), target.dir).split(path.sep).join('/');
    if (report.automated !== 'pass' || !supported.get(name)?.includes(target.env)) {
      return;
    }
    const token = randomUUID();
    candidate = { target, report, token };
    report.fieldToken = token;
  }

  app.post('/api/deployment', async (req, res) => {
    if (!req.is('application/json') || req.get('Sec-Fetch-Site') === 'cross-site') {
      return res.sendStatus(403);
    }
    if (busy()) {
      return res.status(409).json({ error: 'Wait for the active job.' });
    }
    let child;
    try {
      const report = approve(candidate, req.body);
      const { dir, env, target } = candidate.target;
      const unchanged = () => {
        if (fingerprint(dir, env) !== report.inputs) {
          throw Error('Inputs changed. Run promotion checks again.');
        }
      };
      unchanged();
      const options = buildEnv(dir, env);
      options.PLATFORMIO_BUILD_DIR = path.join(dir, '.pio', 'deployment');
      options.PLATFORMIO_BUILD_FLAGS = '-DAPOTHEOSIS_FIELD=1 -DCORE_DEBUG_LEVEL=0';
      const result = await benchmark({
        dir, env, target, executable, options,
        onStart(proc) {
          child = proc;
          active.build = proc;
          active.benchmark = proc;
          broadcast({ type: 'benchmark', active: true });
        },
        log: text => broadcast({ type: 'log', stream: 'build', text })
      });
      if (active.build !== child || !result.budget.passed) {
        throw Error('Field build stopped or exceeds target capacity.');
      }
      unchanged();
      compareBuilds(result, report.measurement);
      const bytes = fs.readFileSync(path.join(options.PLATFORMIO_BUILD_DIR, env, 'firmware.bin'));
      const sha = verifyField(bytes, report.firmware);
      res.set('X-Field-SHA256', sha);
      res.attachment(report.project + '-' + env + '-field.bin').send(bytes);
    } catch (error) {
      res.status(400).json({ error: error.message });
    } finally {
      if (child && active.build === child) {
        active.build = null;
      }
      if (child && active.benchmark === child) {
        active.benchmark = null;
        broadcast({ type: 'benchmark', active: false });
      }
    }
  });
  return remember;
}

module.exports = { install, approve, verifyField };
