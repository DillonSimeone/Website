// Always check the uploader and selector. Only native tests and replays are filtered.
const { execFileSync } = require('node:child_process');
const { plan } = require('./affected');
const { names, full, reason, targets } = plan(process.argv.slice(2));
console.log(full ? 'Full regression. ' + reason : 'Affected tests. ' + names.join(', '));
for (const target of targets) {
  console.log('C3 build to verify separately:', target);
}
const suites = [
  ['--test', 'uploader/setup.test.js', 'uploader/toolchains.test.js', 'replay/replay.test.js', 'affected.test.js', 'heap-trace.test.js', 'lifecycle.test.js', 'promotion.test.js', 'guide.test.js', 'uploader/acceptance.test.js']
];
const native = names.filter(name => name !== 'packets' && name !== 'visual');
if (full || names.includes('startup-health')) {
  suites[0].push('startup-policy.test.js');
  suites.unshift(['startup-policy.js']);
}
if (native.length) {
  suites.push(['test-modules.js', ...native]);
}
if (names.includes('packets')) {
  suites.push(['replay.js']);
}
if (names.includes('visual')) {
  suites.push(['replay/visual.js']);
}
for (const args of suites) {
  try {
    execFileSync(process.execPath, args, { cwd: __dirname, stdio: 'inherit', windowsHide: true });
    if (args[0] === '--test') {
      console.log('JavaScript regression passed.');
    }
  } catch (error) {
    process.exitCode = error.status || 1;
    break;
  }
}
