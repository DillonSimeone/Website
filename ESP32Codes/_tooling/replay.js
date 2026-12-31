const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const audio = path.resolve(__dirname, '../PlatformIO/02_Audio_Haptics');
const leader = path.join(audio, 'WirelessHaptic/ESP32_AudioHaptic_Leader');
const mic = path.join(audio, 'esp32c3_ble_mic');
const fft = path.join(leader, '.pio/libdeps/esp32c3/arduinoFFT/src');
const digest = data => createHash('sha256').update(data).digest('hex');

function pcmFromWav(wav) {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE' ||
      wav.readUInt32LE(4) + 8 !== wav.length) {
    throw Error('Expected an intact RIFF WAV file.');
  }
  let pcm;
  let format;
  for (let i = 12; i < wav.length;) {
    if (i + 8 > wav.length) {
      throw Error('Truncated chunk header.');
    }
    const name = wav.toString('ascii', i, i + 4);
    const size = wav.readUInt32LE(i + 4);
    i += 8;
    if (i + size + (size & 1) > wav.length) {
      throw Error('Truncated ' + name + ' chunk.');
    }
    if (name === 'fmt ') {
      format = wav.subarray(i, i + size);
    } else if (name === 'data') {
      pcm = wav.subarray(i, i + size);
    }
    i += size + (size & 1);
  }
  if (!format || format.length < 16 || format.readUInt16LE(0) !== 1 ||
      format.readUInt16LE(2) !== 1 || format.readUInt32LE(4) !== 16000 ||
      format.readUInt16LE(12) !== 2 || format.readUInt16LE(14) !== 16 ||
      !pcm?.length || pcm.length % 2) {
    throw Error('Use mono 16 kHz signed PCM16 WAV.');
  }
  return pcm;
}

function summarize(output, samples, split) {
  const streams = {};
  for (const key of ['H', 'B']) {
    streams[key] = { packets: 0, windows: [] };
  }
  let active = 0;
  for (const line of output.trim().split(/\r?\n/)) {
    const [kind, sample, hex] = line.split(' ');
    const stream = streams[kind];
    const bytes = Buffer.from(hex, 'hex');
    if (!stream || bytes.length !== (kind === 'H' ? 18 : 246)) {
      throw Error('Malformed replay packet.');
    }
    const index = Math.floor((Number(sample) - 1) / 1600);
    stream.windows[index] = (stream.windows[index] || '') + line + '\n';
    stream.packets++;
    if (kind === 'H' && bytes[7]) {
      active++;
    }
  }
  if (streams.H.packets !== Math.ceil(samples / 64) ||
      streams.B.packets !== Math.floor(samples / 480) - Number(split && samples >= 4800)) {
    throw Error('Unexpected packet count.');
  }
  for (const stream of Object.values(streams)) {
    stream.windows = stream.windows.map(digest);
  }
  return { active, ...streams };
}

function withDriver(pcm, source, includes, execute, prepare) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c3-replay-'));
  try {
    const binary = path.join(tmp, process.platform === 'win32' ? 'driver.exe' : 'driver');
    if (!fs.existsSync(path.join(fft, 'arduinoFFT.cpp'))) {
      throw Error('Build WirelessHaptic leader esp32c3 first to install arduinoFFT.');
    }
    if (prepare) {
      prepare(tmp);
    }
    execFileSync(process.env.CXX || 'g++', [
      '-std=c++11', '-O2', '-ffp-contract=off', ...includes.map(dir => '-I' + dir),
      '-I' + tmp,
      path.join(__dirname, 'replay', source), path.join(fft, 'arduinoFFT.cpp'), '-o', binary
    ], { stdio: 'inherit', windowsHide: true });
    const samples = pcm.length / 2;
    fs.writeFileSync(path.join(tmp, 'input.pcm'), pcm);
    return execute(binary, tmp, samples);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function replay(pcm) {
  const includes = [path.join(leader, 'src'), path.join(mic, 'src'),
    path.join(audio, 'WirelessHaptic/shared'), path.resolve(audio, '../00_SharedCode/AudioProcessing/src'), fft];
  return withDriver(pcm, 'driver.cpp', includes, (binary, tmp, samples) => {
    const report = { version: 1, pcmSha256: digest(pcm), samples };
    for (const scenario of ['default', 'split']) {
      const output = execFileSync(binary, ['input.pcm', scenario], {
        cwd: tmp, windowsHide: true, encoding: 'utf8', maxBuffer: samples * 4 + 2048
      });
      report[scenario] = summarize(output, samples, scenario === 'split');
    }
    return report;
  });
}

function compare(report, reference) {
  if (report.version !== reference.version || report.pcmSha256 !== reference.pcmSha256 ||
      report.samples !== reference.samples) {
    throw Error('Recording or replay version differs from the reference.');
  }
  for (const scenario of ['default', 'split']) {
    for (const kind of ['H', 'B']) {
      const actual = report[scenario][kind];
      const expected = reference[scenario][kind];
      const length = Math.max(actual.windows.length, expected.windows.length);
      for (let i = 0; i < length; i++) {
        if (actual.windows[i] !== expected.windows[i]) {
          throw Error(scenario + ' ' + (kind === 'H' ? 'haptics' : 'BLE') +
            ' differs at ' + i * 100 + ' to ' + (i + 1) * 100 + ' ms.');
        }
      }
      if (actual.packets !== expected.packets) {
        throw Error('Packet count differs for ' + scenario + ' ' + kind);
      }
    }
  }
}

function run(args) {
  const [input, reference, flag] = args;
  if (args.length && (args.length < 2 || args.length > 3 || (flag && flag !== '--save'))) {
    throw Error('Usage: node replay.js [input.wav reference.json [--save]]');
  }
  const source = input || path.join(mic, 'test_capture.wav');
  const file = reference || path.join(__dirname, 'replay/reference.json');
  const report = replay(pcmFromWav(fs.readFileSync(source)));
  if (flag === '--save') {
    fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log('Created ' + file);
  } else {
    compare(report, JSON.parse(fs.readFileSync(file, 'utf8')));
    console.log('Replay matched ' + report.samples + ' samples in two scenarios.');
  }
  for (const name of ['default', 'split']) {
    const { active, H, B } = report[name];
    console.log(name, H.packets, 'haptic frames,', active, 'active,', B.packets, 'BLE packets');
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
module.exports = { run, pcmFromWav, compare, withDriver, fft, mic, digest };
