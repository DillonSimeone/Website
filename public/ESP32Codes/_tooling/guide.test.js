const assert = require('node:assert/strict');
const test = require('node:test');
const { sketch } = require('../apotheosis/learn');
const { compileGuard, lookup } = require('../apotheosis/lean');
const fs = require('node:fs');
const path = require('node:path');

test('production inspector resolves every checked vector including stall priority', () => {
  const script = fs.readFileSync(path.join(__dirname, '../apotheosis/startup-vectors.js'), 'utf8');
  const { poll, boot } = JSON.parse(script.split('const startupVectors = ')[1].trim().slice(0, -1));
  let count = 0;
  function visit(group, indices = []) {
    if (indices.length < group.inputs.length) {
      group.inputs[indices.length].forEach((_, i) => visit(group, [...indices, i]));
      return;
    }
    const [pending, fallback, flag, value, elapsed, gap] = indices.map((j, i) => group.inputs[i][j]);
    const failed = group === boot ? flag || value >= 3 : !flag || gap >= 5000;
    const ready = group === poll && value && elapsed >= (pending ? 30000 : 10000);
    const expected = failed ? (pending && fallback ? 'rollback' : 'repair')
      : ready ? (pending ? 'accept' : 'stable') : 'watch';
    assert.equal(lookup(group, indices), expected);
    ++count;
  }
  visit(poll);
  visit(boot);
  assert.equal(count, 928);
});

test('guide scripts and internal local links resolve', () => {
  const base = path.resolve(__dirname, '../apotheosis');
  for (const name of ['index', 'field-guide', 'lean', 'learn']) {
    const html = fs.readFileSync(path.join(base, name + '.html'), 'utf8');
    for (const [, link] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (link.startsWith('https://')) {
        continue;
      }
      const [file, anchor] = link.split('#');
      const resolved = path.resolve(base, file || name + '.html');
      assert.ok(fs.existsSync(resolved), link);
      if (anchor) {
        assert.ok(fs.readFileSync(resolved, 'utf8').includes('id="' + anchor + '"'), link);
      }
    }
  }
});

test('the three starter sketches progress from blink through envelope processing', () => {
  assert.match(sketch(0, 725), /lastMs >= 725u/);
  assert.doesNotMatch(sketch(0, 500), /analogRead/);
  assert.match(sketch(1), /analogRead/);
  assert.match(sketch(2), /meter.update/);
});

test('guard lab finds the first bad state for all 204 configurations', () => {
  for (let seconds = 0; seconds <= 50; seconds++) {
    for (const healthy of [true, false]) {
      for (const moving of [true, false]) {
        const { first, header, proof, tiles } = compileGuard(seconds, healthy, moving);
        assert.equal(tiles.length, 60);
        assert.equal(first === null, seconds >= 30 && healthy && moving);
        if (first) {
          assert.equal(first.elapsedMs, seconds * 1000);
        }
        assert.match(proof, /ms ≥ 30000 ∧ healthy = true ∧ moving = true/);
        assert.equal(header.includes('&& moving'), moving);
        assert.equal(header.includes('&& healthy'), healthy);
      }
    }
  }
  assert.throws(() => compileGuard('1', true, true));
});
