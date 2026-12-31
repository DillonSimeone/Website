const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { generate, verify, source } = require('./startup-policy');

function mutate(from, to) {
  const original = fs.readFileSync(source, 'utf8');
  const changed = original.replace(from, to);
  assert.notEqual(changed, original);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'startup-policy-'));
  try {
    const file = path.join(folder, 'Mutant.lean');
    fs.writeFileSync(file, changed);
    generate(file);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

test('Lean rejects a pending image accepted one millisecond early', () => {
  assert.throws(() => mutate('(.elapsed 30000)', '(.elapsed 29999)'), /grind.*failed|unsolved goals/);
});

test('Lean rejects a reversed C++ comparator before invoking g++', () => {
  assert.throws(() => mutate('gapMs >= {ms}', 'gapMs < {ms}'), /decide.*proved that the proposition/);
});

test('translation validation detects a change outside all 928 boundary cases', () => {
  assert.throws(() => mutate('gapMs >= {ms}', 'gapMs != 7001u && gapMs >= {ms}'),
    /decide.*proved that the proposition/);
});

test('Lean rejects an off-by-one in the emitted unsigned clock expression', () => {
  assert.throws(() => mutate('return nowMs - startMs;', 'return nowMs - startMs + 1u;'),
    /decide.*proved that the proposition/);
});

test('regression rejects a stale header and tolerates checkout line endings', () => {
  verify('one\ntwo\n', 'one\r\ntwo\r\n');
  assert.throws(() => verify('one\n', 'two\n'), /Stale startup policy/);
});
