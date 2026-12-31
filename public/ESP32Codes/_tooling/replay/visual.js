const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { withDriver, pcmFromWav, fft, mic, digest } = require('../replay');

const modes = ['rgb', 'cube', 'sun'];
const ember = path.resolve(__dirname, '../../PlatformIO/03_Visuals_Art/Ember/firmware/src');
const fastLed = path.resolve(ember, '../.pio/libdeps/esp32c3/FastLED/src');

// The FastLED 3.6 platform headers require an MCU. Compile the installed
// scalar rainbow implementation with its portable scaling routines on host.
function prepareRainbow(tmp) {
  const source = fs.readFileSync(path.join(fastLed, 'hsv2rgb.cpp'), 'utf8');
  const start = source.indexOf('#define FORCE_REFERENCE');
  const end = source.indexOf('void hsv2rgb_raw(const struct CHSV *', start);
  if (start < 0 || end <= start) {
    throw Error('Expected Ember esp32c3 FastLED 3.6.0 rainbow implementation');
  }
  fs.writeFileSync(path.join(tmp, 'Rainbow.inc'), source.slice(start, end));
}

function capture(pcm) {
  return withDriver(pcm, 'visual.cpp', [ember, fft, fastLed], (binary, cwd, samples) => {
    const output = execFileSync(binary, [], {
      cwd, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
      maxBuffer: samples * 6 + 2048
    });
    const lines = output.trim().split(/\r?\n/);
    const frames = Math.ceil(samples / 256);
    if (!frames || lines.length !== frames * modes.length) {
      throw Error('Unexpected Ember frame count.');
    }
    const report = { version: 1, pcmSha256: digest(pcm), samples, frames };
    for (const [offset, mode] of modes.entries()) {
      const stream = { lit: 0, windows: [] };
      for (let i = 0; i < frames; i++) {
        const line = lines[i * modes.length + offset];
        const [name, hex] = line.split(' ');
        if (mode !== name || !/^[0-9a-f]{384}$/.test(hex)) {
          throw Error('Malformed Ember ' + mode + ' frame ' + i);
        }
        if (Buffer.from(hex, 'hex').some((v, j) => v && (mode !== 'sun' || j % 3 === 2))) {
          stream.lit++;
        }
        const index = Math.floor(i / 10);
        stream.windows[index] = (stream.windows[index] || '') + hex;
      }
      stream.windows = stream.windows.map(digest);
      report[mode] = stream;
    }
    return report;
  }, prepareRainbow);
}

function compare(actual, expected) {
  for (const key of ['version', 'pcmSha256', 'samples', 'frames']) {
    if (actual[key] !== expected[key]) {
      throw Error('Ember replay differs in ' + key);
    }
  }
  for (const mode of modes) {
    const { windows, lit } = actual[mode];
    const reference = expected[mode];
    for (let i = 0; i < windows.length; i++) {
      if (windows[i] !== reference?.windows?.[i]) {
        throw Error('Ember ' + mode + ' differs in window starting at ' + i * 160 + ' ms');
      }
    }
    if (windows.length !== reference.windows.length || lit !== reference.lit) {
      throw Error('Ember frame totals differ for ' + mode);
    }
  }
}

function run(args) {
  const [input, reference, flag] = args;
  if (args.length && (args.length < 2 || args.length > 3 || (flag && flag !== '--save'))) {
    throw Error('Usage: node replay/visual.js [input.wav reference.json [--save]]');
  }
  const source = input || path.join(mic, 'test_capture.wav');
  const file = reference || path.join(__dirname, 'visual-reference.json');
  const report = capture(pcmFromWav(fs.readFileSync(source)));
  if (flag === '--save') {
    fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log('Created ' + file);
  } else {
    compare(report, JSON.parse(fs.readFileSync(file, 'utf8')));
    console.log('Replay matched ' + report.samples + ' samples through Ember.');
  }
  for (const mode of modes) {
    console.log(mode, report[mode].lit, 'lit of', report.frames, 'frames');
  }
}

if (require.main === module) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { compare };
