// Export public catalog fields and aggregate measurements only.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const footprint = require('./footprint');
const { select } = require('./affected');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.resolve(root, file), 'utf8').replace(/\r\n/g, '\n');
const from = '0974ff9d';
const audit = JSON.parse(execFileSync(process.execPath, ['_tooling/audit.js', '--check'], { cwd: root }));
const projects = audit.projects.map(({ title, path, tags, lifecycle, c3, modules }) =>
  ({ title, path, tags, ...lifecycle, c3, modules }));
const modules = {};
for (const name of Object.keys(audit.consumers).sort()) {
  if (name.includes('/')) {
    continue;
  }
  const folder = 'PlatformIO/00_SharedCode/' + name;
  const header = folder + '/src/' + name + '.h';
  read(header);
  read(folder + '/MODULE.md');
  const plan = select([header], audit);
  modules[name] = {
    header,
    consumers: projects.filter(project => project.modules.includes(name)).map(project => project.title),
    checks: plan.full ? [] : plan.names,
    targets: plan.full ? [] : plan.targets,
    fallback: plan.full ? plan.reason : null
  };
}
const evidence = '_tooling/regression-summary.json';
if (process.argv[2] === '--record') {
  const log = read(process.argv[3]);
  const count = key => Number(log.match(new RegExp('^.*?\\b' + key + ' (\\d+)$', 'm'))?.[1]);
  const node = count('tests');
  const native = (log.match(/^Passed [\w-]+$/gm) || []).length;
  const samples = [...log.matchAll(/^Replay matched (\d+) samples/gm)].map(m => Number(m[1]));
  const labels = [...log.matchAll(/^✔ (.+?) \([\d.]+ms\)$/gm)].map(m => m[1]);
  const fixtures = [...log.matchAll(/^Passed ([\w-]+)$/gm)].map(m => m[1]);
  const uptimeMatch = log.match(/^DeafDoorbell: (\d+) simulated days, (\d+) wraps, (\d+) heartbeat intervals, (\d+) alerts$/m);
  if (!uptimeMatch || !fixtures.includes('doorbell-uptime')) {
    throw Error('Expected the DeafDoorbell uptime campaign');
  }
  const [days, wraps, beats, alerts] = uptimeMatch.slice(1).map(Number);
  const heap = log.match(/^Heap soak: 400 days, (\d+) cycles, (\d+) allocations, (\d+) peak bytes, (\d+) largest restored, 0 retained$/m);
  const wifi = log.match(/^WiFi soak: 400 days, (\d+) recoveries, (\d+) scheduled retries$/m);
  const ble = log.match(/^BLE soak: 400 days, (\d+) explicit reconnects,/m);
  const required = ['soak-radio', 'soak-wifi', 'soak-ble', 'soak-heap'];
  if (!heap || !wifi || !ble || !required.every(name => fixtures.includes(name)) ||
      !log.includes('Radio soak: 400 days, 8 wraps') || days !== 400 || wraps !== 8) {
    throw Error('Missing maintained firmware soak evidence');
  }
  const [cycles, allocations, peak, restored] = heap.slice(1).map(Number);
  const handoff = log.match(/^Rejuvenation: (\d+) simulated RTC handoffs/m);
  if (!handoff || !fixtures.includes('rejuvenation')) {
    throw Error('Missing RTC campaign');
  }
  const uptime = {
    handoffs: Number(handoff[1]),
    days, wraps, beats, alerts, cycles, allocations, peak, restored,
    recoveries: Number(wifi[1]), retries: Number(wifi[2]), reconnects: Number(ble[1]),
    maintained: projects.filter(project => project.stage === 'maintained').length
  };
  const campaigns = require('./faults').campaigns(log);
  if (!node || labels.length !== node || count('pass') !== node || count('fail') !== 0 || native !== require('./test-modules').cases.length ||
      samples.length !== 2 || !samples[0] || samples[0] !== samples[1]) {
    throw Error('Expected a successful full regression log');
  }
  fs.writeFileSync(path.resolve(root, evidence), JSON.stringify({ node, native, labels, fixtures, uptime, samples: samples[0], campaigns }, null, 2) + '\n');
}
const builds = {};
const history = read('PlatformIO/Modularization.md').split('## SuperMini C3 boot acceptance')[1].split('\n## ')[0];
for (const match of history.matchAll(/^\| (Haxel|Ember) (\w+) \| (\d+) \| \+(\d+) \| (\d+) \| \+(\d+) \|$/gm)) {
  const [, name, env, flash, delta, ram, increase] = match;
  builds[name + '/' + env] = [[flash - delta, ram - increase], [Number(flash), Number(ram)]];
}
if (Object.keys(builds).length !== 4) {
  throw Error('Check the boot acceptance table for the practice builds');
}
const data = {
  builds,
  from,
  before: footprint.measure(footprint.historic(from)),
  now: footprint.measure(footprint.current()),
  tests: JSON.parse(read(evidence)),
  projects,
  modules
};
const snapshot = 'const snapshot = ' + JSON.stringify(data, null, 2) + ';\n';
const output = 'apotheosis/snapshot.js';
if (process.argv.includes('--check')) {
  if (read(output) !== snapshot) {
    throw Error('Run node _tooling/apotheosis.js to refresh the guide.');
  }
} else {
  fs.writeFileSync(path.resolve(root, output), snapshot);
}
