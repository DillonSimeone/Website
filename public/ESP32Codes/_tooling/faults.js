const { execFileSync } = require('node:child_process');

const cases = ['webfastled-settings', 'haxel-runtime', 'haxel-custom', 'haxel-boot', 'ember-boot', 'ember-audio-boot', 'nvs-schema'];
const expected = [
  'webfastled-settings', 'haxel-runtime', 'haxel-patterns', 'haxel-config', 'ember-settings', 'ember-pattern', 'ember-audio-settings', 'ember-audio-pattern',
  'wireless-legacy', 'wireless-a', 'wireless-b'
];

function campaigns(output) {
  const results = {};
  for (const [, name, count] of output.matchAll(/^Campaign ([a-z-]+) passed (\d+) cuts\r?$/gm)) {
    if (Object.hasOwn(results, name) || Number(count) < 2) {
      throw Error('Invalid fault campaign result for ' + name);
    }
    results[name] = Number(count);
  }
  for (const name of expected) {
    if (!results[name]) {
      throw Error('Missing fault campaign ' + name);
    }
  }
  return results;
}

if (require.main === module) {
  const output = execFileSync(process.execPath, ['test-modules.js', ...cases], {
    cwd: __dirname, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
  });
  process.stdout.write(output);
  console.log('Verified simulated power cuts:', Object.values(campaigns(output)).reduce((a, b) => a + b, 0));
}

module.exports = { campaigns, expected };
