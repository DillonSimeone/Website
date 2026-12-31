// Fixed, non-flashing checks. The CLI is also the uploader's isolated worker.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { campaigns } = require('./faults');
const { cases } = require('./test-modules');
const { sharedInputs } = require('./uploader/shared-inputs');
const { benchmark } = require('./benchmark');
const { evidence: startupEvidence } = require('./startup-policy');

function fingerprint(dir, env) {
  const hash = createHash('sha256');
  const shared = sharedInputs(dir, env);
  if (shared === null) {
    throw Error('Cannot resolve shared dependencies');
  }
  hash.update(JSON.stringify([env, shared]));
  function visit(folder) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (['.git', '.pio', '.vscode', 'node_modules', '__pycache__'].includes(entry.name)) {
        continue;
      }
      const file = path.join(folder, entry.name);
      if (entry.isSymbolicLink()) {
        throw Error('Cannot verify linked build inputs');
      }
      if (entry.isDirectory()) {
        visit(file);
      } else if (entry.isFile()) {
        const bytes = fs.readFileSync(file);
        hash.update(JSON.stringify([path.relative(dir, file), bytes.length]));
        hash.update(bytes);
      }
    }
  }
  visit(dir);
  hash.update(fs.readFileSync(path.join(__dirname, 'budgets.json')));
  return hash.digest('hex');
}

function artifact(file) {
  const bytes = fs.readFileSync(file);
  if (!bytes.length) {
    throw Error('Empty build artifact');
  }
  const elfSha256 = path.basename(file) === 'firmware.bin' ? require('./uploader/app-image').appElf(bytes) : undefined;
  return { name: path.basename(file), bytes: bytes.length, elfSha256, sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function command(executable, args, cwd, env) {
  const proc = spawn(executable, args, { cwd, windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', chunk => {
    output += chunk;
    process.stderr.write(chunk);
  });
  proc.stderr.pipe(process.stderr, { end: false });
  const [code] = await once(proc, 'close');
  if (code !== 0) {
    throw Error('Check failed. Inspect the build log.');
  }
  return output;
}

function regressionEvidence(output) {
  const passed = new Set([...output.matchAll(/^Passed ([a-z0-9-]+)\r?$/gm)].map(match => match[1]));
  if (!output.includes('JavaScript regression passed.')) {
    throw Error('JavaScript regression evidence is missing');
  }
  if (!output.startsWith('Full regression.') || cases.some(([name]) => !passed.has(name))) {
    throw Error('Full native regression evidence is missing');
  }
  const replay = output.match(/^Replay matched .*$/gm) || [];
  if (!replay.some(line => line.includes('two scenarios')) || !replay.some(line => line.includes('through Ember'))) {
    throw Error('Missing packet or visual replay');
  }
  if (output.split(/\r?\n/).filter(line => line === startupEvidence).length !== 1) {
    throw Error('Missing or duplicate Lean startup policy evidence');
  }
  return { javascript: true, startupEvidence, native: passed.size, replay, campaigns: campaigns(output) };
}

async function check(job, actions) {
  const report = {
    version: 1, env: job.env, project: job.project, startedAt: new Date().toISOString(),
    gates: [], bench: ['Verify cold boot and saved settings', 'Verify outputs, controls and communication',
      'Verify safe restart after interrupted saves'], hardware: 'pending'
  };
  if (job.startupHealth) {
    report.bench.push(
      'Verify healthy OTA acceptance after 30 seconds and rollback to the previous image after a failed trial',
      'Verify repair mode skips product hardware after three early crashes and physical retry exits repair'
    );
  }
  async function gate(name, fn) {
    if (require.main === module) {
      process.stderr.write('[Promotion] ' + name + '\n');
    }
    try {
      const detail = await fn();
      report.gates.push({ name, status: 'pass', detail });
      return true;
    } catch (error) {
      report.gates.push({ name, status: 'fail', detail: error.message });
      return false;
    }
  }
  let before;
  await gate('Build inputs', () => {
    before = actions.inputs();
    report.inputs = before;
    return 'Project files, shared dependencies and budgets recorded';
  });
  await gate('Board contracts', async () => {
    await actions.contracts();
    return 'Generated headers match';
  });
  const tested = await gate('Full regression', async () => {
    report.tests = regressionEvidence(await actions.regression());
    return report.tests.startupEvidence + ' JS checks, ' + report.tests.native + ' native cases and both recorded replays';
  });
  if (tested) {
    const counts = Object.values(report.tests.campaigns);
    report.gates.push({ name: 'Power-loss recovery', status: 'pass',
      detail: counts.length + ' campaigns, ' + counts.reduce((sum, n) => sum + n, 0) + ' simulated cuts' });
  } else {
    report.gates.push({ name: 'Power-loss recovery', status: 'blocked', detail: 'Full suite incomplete' });
  }
  const built = await gate('C3 build', async () => {
    const result = await actions.build();
    report.measurement = result.measurement;
    report.firmware = result.image;
    return report.measurement.board + ', ' + result.image.bytes + ' image bytes';
  });
  if (built) {
    await gate('Resource budgets', () => {
      const budget = report.measurement.budget;
      if (!budget.passed) {
        throw Error('Capacity exceeded. Review the linked sizes and application image.');
      }
      return budget.image ? 'Application slot has ' + budget.image.remainingBytes +
        ' bytes free. Static RAM fits. Growth targets are advisory.' : 'Flash and static RAM within limits';
    });
  } else {
    report.gates.push({ name: 'Resource budgets', status: 'blocked', detail: 'Build incomplete' });
  }
  if (job.filesystem) {
    await gate('Filesystem', async () => {
      report.filesystem = await actions.filesystem();
      return report.filesystem.name + ', ' + report.filesystem.bytes + ' bytes';
    });
  } else {
    report.gates.push({ name: 'Filesystem', status: 'skip', detail: 'No filesystem data or configuration' });
  }
  await gate('Stable inputs', () => {
    if (!before || before !== actions.inputs()) {
      throw Error('Build inputs changed during checks. Run again.');
    }
    return 'Build inputs unchanged during checks';
  });
  report.automated = report.gates.every(g => ['pass', 'skip'].includes(g.status)) ? 'pass' : 'blocked';
  report.finishedAt = new Date().toISOString();
  return report;
}

async function main() {
  const { parsePlatformioIni, PIO_PATH, buildEnv } = require('./uploader/server');
  const dir = process.cwd();
  const env = process.argv[2];
  const ini = fs.readFileSync('platformio.ini', 'utf8');
  const target = parsePlatformioIni(ini, dir).envMeta[env];
  if (process.argv.length !== 3 || !/^[a-zA-Z0-9_.-]+$/.test(env) || target?.chip !== 'esp32c3' || !target.flashable) {
    throw Error('Choose one explicit C3 environment.');
  }
  const options = { ...buildEnv(dir, env), PLATFORMIO_BUILD_DIR: path.join(dir, '.pio', 'promotion') };
  const output = path.join(options.PLATFORMIO_BUILD_DIR, env);
  const project = path.basename(dir) === 'firmware' ? path.basename(path.dirname(dir)) : path.basename(dir);
  const filesystem = fs.existsSync('data') || /^\s*(board_build\.filesystem|data_dir)\s*=/m.test(ini);
  const entry = path.join(dir, 'src', 'main.cpp');
  const startupHealth = fs.existsSync(entry) && /#include\s+<C3Startup\.h>/.test(fs.readFileSync(entry, 'utf8'));
  const report = await check({ env, project, filesystem, startupHealth }, {
    inputs: () => fingerprint(dir, env),
    contracts: () => command(process.execPath, ['uploader/generate-contracts.js', '--check'], __dirname),
    regression: () => command(process.execPath, ['regression.js'], __dirname),
    async build() {
      const measurement = await benchmark({
        dir, env, target, executable: PIO_PATH, options, onStart() {}, log: chunk => process.stderr.write(chunk)
      });
      return { measurement, image: artifact(path.join(output, 'firmware.bin')) };
    },
    async filesystem() {
      await command(PIO_PATH, ['run', '-e', env, '-t', 'buildfs'], dir, options);
      const files = fs.readdirSync(output).filter(file => /^(littlefs|spiffs|fatfs)\.bin$/i.test(file));
      if (files.length !== 1) {
        throw Error('Expected one filesystem image');
      }
      return artifact(path.join(output, files[0]));
    }
  });
  console.log(JSON.stringify(report, null, 2));
  if (report.automated !== 'pass') {
    process.exitCode = 2;
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { check, regressionEvidence, fingerprint };
