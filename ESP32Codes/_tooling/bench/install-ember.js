// Explicit commissioning command for an already running C3Bench. Replaces app and filesystem.
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { buildEnv, PIO_PATH, resolveEsptool } = require('../uploader/server');
const { identify } = require('../uploader/toolchains');

async function install() {
  const port = process.argv[2];
  if (process.argv.length !== 4 || !/^COM[1-9]\d*$/.test(port) || process.argv[3] !== '--replace-fixture') {
    throw Error('Specify the C3Bench COM port and --replace-fixture to overwrite its firmware and filesystem.');
  }
  const dir = path.resolve(__dirname, '../../PlatformIO/03_Visuals_Art/Ember/firmware');
  const env = buildEnv(dir, 'audio');
  env.PLATFORMIO_BUILD_DIR = path.join(dir, '.pio', 'bench');
  env.PLATFORMIO_DATA_DIR = path.join(__dirname, 'ember-data');
  const options = { env, cwd: dir, windowsHide: true, stdio: 'inherit' };
  const pio = (...args) => execFileSync(PIO_PATH, ['run', '-e', 'audio', ...args], options);
  pio();
  pio('-t', 'buildfs');
  const python = path.join(path.dirname(PIO_PATH), 'python.exe');
  execFileSync(fs.existsSync(python) ? python : 'python', ['-B', '-c', [
    'from run import choose_port, Reader, serial',
    'import sys',
    'stream = serial.Serial(None, 115200, timeout=0.3)',
    'stream.rts = False',
    'stream.dtr = False',
    'stream.port = choose_port(sys.argv[1])',
    'with stream:',
    '    Reader(stream).sync()'
  ].join('\n'), port], { ...options, cwd: __dirname, timeout: 10000 });
  if (await identify(resolveEsptool(), port, env, true) !== 'esp32c3') {
    throw Error('C3 required.');
  }
  pio('-t', 'uploadfs', '--upload-port', port);
  pio('-t', 'upload', '--upload-port', port);
}

install().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
