// Run from a firmware directory. Only the named C3 environment is built.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { compareBuilds, resolvedPackages } = require('./uploader/public/comparison');
const { sharedInputs } = require('./uploader/shared-inputs');

const { measure, evaluate, summary, applicationImage } = require('./budgets');

async function benchmark({ dir, env, target, executable, options, onStart, log }) {
  if (target?.chip !== 'esp32c3' || !/^[A-Za-z0-9_.-]+$/.test(env)) {
    throw Error('Select an explicit ESP32-C3 environment from this project.');
  }
  const inputs = sharedInputs(dir, env);
  if (inputs === null) {
    throw Error('Cannot resolve shared inputs.');
  }
  const start = Date.now();
  const child = spawn(executable, ['run', '-e', env], {
    windowsHide: true,
    cwd: dir,
    env: options,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  onStart(child);
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', log);
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    log(chunk);
    output += chunk;
  });
  const [code] = await require('node:events').once(child, 'close');
  if (code !== 0) {
    throw Error('PlatformIO build failed');
  }
  const sizes = measure(output);
  sizes.image = applicationImage(path.join(options.PLATFORMIO_BUILD_DIR, env), sizes.Flash.limitBytes);
  const budget = evaluate(dir, env, sizes);
  log(summary(budget));
  const report = {
    budget,
    env,
    board: target.board,
    platform: target.platform,
    measuredAt: new Date().toISOString(),
    project: path.basename(dir) === 'firmware' ? path.basename(path.dirname(dir)) : path.basename(dir),
    packages: resolvedPackages(output.split(/\r?\n/).filter(line => /^(PLATFORM:| - |.*\|.* @ )/.test(line)).map(line => line.trim())),
    elapsedMs: Date.now() - start,
    sharedInputs: inputs,
    sizes
  };
  if (inputs !== sharedInputs(dir, env)) {
    throw Error('Shared inputs changed during the build. Run again.');
  }
  return report;
}

async function run() {
  const { parsePlatformioIni, PIO_PATH, buildEnv } = require('./uploader/server');
  const args = process.argv.slice(2);
  const [env, reference] = args.filter(arg => arg !== '--check-budget');
  const dir = process.cwd();
  const target = parsePlatformioIni(fs.readFileSync('platformio.ini', 'utf8'), dir).envMeta[env];
  const prior = reference && JSON.parse(fs.readFileSync(reference, 'utf8').replace(/^\uFEFF/, ''));
  const report = await benchmark({
    dir, env, target, executable: PIO_PATH,
    options: {
      ...buildEnv(dir, env),
      PLATFORMIO_BUILD_DIR: path.join(dir, '.pio', 'measure-cli')
    },
    onStart() {},
    log: chunk => process.stderr.write(chunk)
  });
  if (args.includes('--check-budget') && !report.budget.passed) {
    process.exitCode = 2;
  }
  console.log(JSON.stringify(prior ? compareBuilds(report, prior) : report, null, 2));
}

if (require.main === module) {
  run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { measure, benchmark };
