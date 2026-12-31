// Optional local test. No network access, board or Arduino core required.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { compileGuard } = require('../apotheosis/lean');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'apotheosis-proof-'));
try {
  let safe = 'import Std\n';
  let cpp = '#include <stdint.h>\n';
  let comparisons = 0;
  for (let seconds = 0; seconds <= 50; ++seconds) {
    if (seconds >= 30) {
      const { proof } = compileGuard(seconds, true, true);
      safe += 'namespace G' + seconds + '\n' + proof.replace('import Std', '') + '\nend G' + seconds + '\n';
    }
    for (const health of [false, true]) {
      for (const progress of [false, true]) {
        const { header } = compileGuard(seconds, health, progress);
        const name = 'G' + seconds + Number(health) + Number(progress);
        cpp += 'namespace ' + name + ' {\n' + header.slice(header.indexOf('constexpr')) + '}\n';
        for (const ok of [false, true]) {
          for (const moving of [false, true]) {
            for (const ms of [0, seconds * 1000 - 1, seconds * 1000, 30000, 4294967295]) {
              if (ms < 0) {
                continue;
              }
              const expected = ms >= seconds * 1000 && (!health || ok) && (!progress || moving);
              cpp += `static_assert(${name}::mayAccept(${ms}u, ${ok}, ${moving}) == ${expected}, "guard");\n`;
              ++comparisons;
            }
          }
        }
      }
    }
  }
  function run(exe, args, content, reject = false) {
    fs.writeFileSync(path.join(directory, args[args.length - 1]), content);
    const result = spawnSync(exe, args, { cwd: directory, windowsHide: true, encoding: 'utf8', timeout: 240000 });
    if (result.error) {
      throw result.error;
    }
    const log = result.stdout + result.stderr;
    if (reject ? result.status === 0 || !/omega could not prove|unsolved goals/.test(log) : result.status !== 0) {
      throw Error(log || 'Unexpected compiler result');
    }
  }
  run(process.env.CXX || 'g++', ['-std=c++11', '-fsyntax-only', 'guards.cpp'], cpp);
  console.log(comparisons + ' C++ assertions passed');
  const lean = require('./startup-policy').executable();
  run(lean, ['Safe.lean'], safe);
  run(lean, ['Early.lean'], compileGuard(29, true, true).proof, true);
  run(lean, ['Frozen.lean'], compileGuard(30, true, false).proof, true);
  console.log('21 Lean proofs checked. Early and stalled acceptance rejected.');
} finally {
  fs.rmSync(directory, { recursive: true, force: true });
}
