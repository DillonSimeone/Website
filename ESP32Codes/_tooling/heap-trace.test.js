const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('./heap-trace');

function samples(loss, holes) {
  return Array.from({ length: 12 }, (_, i) =>
    ['SOAK', 4294967290 + i * 60000, 60000 - i * loss, 32000 - i * (loss + holes), 12000].join(' ')
  ).join('\n');
}

test('heap trace separates retained bytes from shrinking contiguous blocks', () => {
  const stable = samples(0, 0).replace('60000 32000', '25000 18000');
  assert.deepEqual(analyze(stable).warnings, []);
  assert.deepEqual(analyze(samples(256, 0)).warnings, ['Possible retained allocations']);
  assert.deepEqual(analyze(samples(0, 256)).warnings, ['Possible fragmentation']);
  assert.equal(analyze(samples(256, 256)).warnings.length, 2);
  assert.equal(analyze(samples(256, 256), 4096).warnings.length, 0);
});

test('heap trace refuses short, restarted or inconsistent captures', () => {
  const log = samples(0, 0);
  assert.throws(() => analyze('boot'));
  assert.throws(() => analyze(log + '\nSOAK 2 60000 32000 12000'));
  assert.throws(() => analyze(log.replace('32000', '72000')));
  assert.throws(() => analyze(log + '\nSOAK damaged'));
});
