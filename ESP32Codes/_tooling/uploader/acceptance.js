const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolveTarget } = require('./benchmark-route');
const { diagnostics } = require('./boot-diagnostics');

const profiles = new Map([
  ['01_Starters_Tests/C3Bench/esp32c3', 'bench'],
  ['02_Audio_Haptics/Haxel/firmware/c3WIFI', 'haxel-wifi'],
  ['02_Audio_Haptics/Haxel/firmware/c3BLU', 'haxel-ble'],
  ['03_Visuals_Art/Ember/firmware/esp32c3', 'ember'],
  ['03_Visuals_Art/Ember/firmware/audio', 'ember-audio'],
  ['02_Audio_Haptics/WirelessHaptic/ESP32_AudioHaptic_Leader/esp32c3', 'wireless-leader']
]);

async function fixture(job, port, mode, signal, io) {
  const ember = mode === 'ember-phone';
  if (ember) {
    try {
      const device = (await io.ports()).find(item => item.port === port && /303A:1001/i.test(item.hwid));
      signal.throwIfAborted();
      if (!device || await io.identify(port, 'bench') !== 'esp32c3') {
        throw Error();
      }
      signal.throwIfAborted();
    } catch {
      return { error: 'Select the native USB C3 running the Ember Audio fixture profile.' };
    }
  }
  const driver = path.join(__dirname, ember ? '../bench/ember.py' : '../bench/run.py');
  const args = ember ? ['-B', driver, port] : ['-B', driver, '--port', port, '--mode', mode, '--json'];
  return new Promise(resolve => {
    require('node:child_process').execFile(io.python(), args, {
      signal, timeout: 35000, maxBuffer: 16384, env: io.env(), windowsHide: true
    }, (error, stdout) => {
      try {
        if (!error) {
          const data = JSON.parse(stdout);
          resolve({ ...data, project: ember ? 'Ember' : 'C3Bench', env: job.env, mode });
          return;
        }
      } catch {
        // Never expose raw worker output or device logs.
      }
      resolve({ error: ember ? 'Ember test interrupted. Check the offline profile, fresh boot, RMT output and USB connection.' : 'Fixture unavailable. Check USB port, C3Bench firmware, pyserial and serial monitor.' });
    });
  });
}

function profile(dir, env) {
  const key = path.relative(path.resolve(__dirname, '../../PlatformIO'), dir).split(path.sep).join('/');
  return profiles.get(key + '/' + env);
}

function capture(port, push, signal, io, expected) {
  return new Promise((resolve, reject) => {
    const child = spawn(io.python(), ['-u', path.join(__dirname, 'capture.py'), port, ...(expected === 'bench' ? ['bench'] : [])], {
      windowsHide: true, env: io.env(), stdio: ['ignore', 'pipe', 'ignore']
    });
    const stop = () => child.kill();
    const timer = setTimeout(stop, 25000);
    signal.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', push);
    child.once('error', reject);
    child.once('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (code === 0 && !signal.aborted) {
        resolve();
      } else {
        reject(Error('Capture interrupted'));
      }
    });
  });
}

async function run({ dir, env, port, mode, cycles }, io, signal) {
  const project = path.basename(dir) === 'firmware' ? path.basename(path.dirname(dir)) : path.basename(dir);
  const expected = profile(dir, env);
  const report = {
    version: 1, project, env, port, mode, expected, requestedCycles: cycles,
    startedAt: new Date().toISOString(), cycles: [], status: 'fail'
  };
  let identity;
  let stage;
  try {
    for (let i = 0; i < cycles; i++) {
      stage = 'Select a connected USB serial port. The port may have changed.';
      const device = (await io.ports()).find(item => item.port === port &&
        /USB|CP210|CH34|CH91|FTDI|Espressif/i.test(item.hwid + ' ' + item.description));
      if (!device || (i && identity !== device.hwid)) {
        throw Error();
      }
      identity = device.hwid;
      signal.throwIfAborted();
      if (mode === 'reset') {
        stage = 'Could not probe the chip. Check esptool and close other monitors.';
        const chip = await io.identify(port, expected);
        if (chip !== 'esp32c3') {
          stage = 'Expected ESP32-C3. Check the selected port.';
          throw Error();
        }
        report.chip = chip;
      }
      signal.throwIfAborted();
      stage = 'Serial capture interrupted. Check USB, pyserial and port ownership.';
      const parser = diagnostics(expected);
      await (io.capture || capture)(port, parser.push, signal, io, expected);
      const result = parser.finish();
      if (result.boot && report.cycles.some(previous => previous.boot === result.boot)) {
        result.faults.push('same-boot');
      }
      if (i && result.elf && result.elf !== report.cycles[0].elf) {
        result.faults.push('firmware-changed');
      }
      if (result.faults.length) {
        result.status = 'fail';
        result.detail = result.faults.join(', ');
      }
      report.cycles.push(result);
      report.status = result.status;
      report.detail = result.detail;
      if (result.status !== 'pass') {
        break;
      }
    }
    if (mode === 'listen' && report.status === 'pass') {
      report.status = 'inconclusive';
      report.detail = 'Progress observed. Use Reset & test to verify the chip and restart.';
    }
  } catch {
    report.status = 'fail';
    report.detail = signal.aborted ? 'Cancelled' : stage;
  }
  const elf = report.cycles[0]?.elf;
  if (elf && report.cycles.every(cycle => cycle.elf === elf)) {
    report.localMatches = require('./app-image').localMatches(dir, env, elf);
  }
  report.finishedAt = new Date().toISOString();
  return report;
}

function install(app, io) {
  app.post('/api/acceptance', async (req, res) => {
    if ((req.get('Origin') && !['http://', 'https://'].some(protocol => req.get('Origin') === protocol + req.get('Host'))) ||
        !req.is('application/json') || !['same-origin', 'none', undefined].includes(req.get('Sec-Fetch-Site'))) {
      return res.sendStatus(403);
    }
    if (io.active.acceptance || io.busy()) {
      return res.status(409).json({ error: 'Stop monitoring and wait for other board operations to finish.' });
    }
    const { mode, cycles, port } = req.body || {};
    const physical = ['phone', 'inspect', 'tones', 'ember-phone'].includes(mode);
    let job;
    try {
      job = resolveTarget(req.body, io.metadata);
      const valid = physical ? profile(job.dir, job.env) === (mode === 'ember-phone' ? 'ember-audio' : 'bench') && cycles === 1 :
        (mode === 'listen' && cycles === 1) || (mode === 'reset' && [1, 3].includes(cycles));
      if (!valid ||
          typeof port !== 'string' || !/^(COM[1-9]\d*|\/dev\/(tty|cu)[\w.-]+)$/i.test(port)) {
        throw Error();
      }
    } catch {
      return res.status(400).json({ error: 'Choose a C3 environment, explicit USB port and valid test.' });
    }
    const controller = new AbortController();
    io.active.acceptance = controller;
    res.once('close', () => controller.abort());
    try {
      const report = physical ? await (io.fixture || fixture)(job, port, mode, controller.signal, io) :
        await run({ ...job, mode, cycles, port }, io, controller.signal);
      if (!res.destroyed) {
        res.status(report.error ? 422 : 200).json(report);
      }
    } finally {
      io.active.acceptance = null;
    }
  });
}

module.exports = { install, run };
