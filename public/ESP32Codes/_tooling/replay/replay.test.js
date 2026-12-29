const test = require('node:test');
const assert = require('node:assert/strict');
const { pcmFromWav, compare } = require('../replay.js');
const reference = require('./reference.json');

function wav() {
  const file = Buffer.alloc(58);
  file.write('RIFF');
  file.writeUInt32LE(50, 4);
  file.write('WAVEJUNK', 8);
  file.writeUInt32LE(1, 16);
  file.write('fmt ', 22);
  file.writeUInt32LE(16, 26);
  file.writeUInt16LE(1, 30);
  file.writeUInt16LE(1, 32);
  file.writeUInt32LE(16000, 34);
  file.writeUInt32LE(32000, 38);
  file.writeUInt16LE(2, 42);
  file.writeUInt16LE(16, 44);
  file.write('data', 46);
  file.writeUInt32LE(4, 50);
  file.writeInt16LE(-123, 54);
  return file;
}

test('WAV input skips padded metadata and preserves signed samples', () => {
  assert.equal(pcmFromWav(wav()).readInt16LE(), -123);
  assert.throws(() => pcmFromWav(wav().subarray(0, 57)), /intact/);
  for (const [offset, value] of [[30, 3], [32, 2], [34, 8000], [44, 8]]) {
    const invalid = wav();
    invalid.writeUInt16LE(value, offset);
    assert.throws(() => pcmFromWav(invalid), /mono/);
  }
});

test('different PCM is distinguished from changed firmware behavior', () => {
  const changed = structuredClone(reference);
  changed.pcmSha256 = 'different';
  assert.throws(() => compare(changed, reference), /Recording/);
});

test('every scenario and packet stream reports the first changed interval', () => {
  compare(reference, reference);
  for (const scenario of ['default', 'split']) {
    for (const key of ['H', 'B']) {
      const changed = structuredClone(reference);
      changed[scenario][key].windows[2] = 'changed';
      const stream = key === 'H' ? 'haptics' : 'BLE';
      assert.throws(() => compare(changed, reference),
        new RegExp(scenario + ' ' + stream + ' differs at 200 to 300 ms'));
    }
  }
});

test('visual replay identifies the affected Ember mode and time window', () => {
  const visual = require('./visual');
  const expected = require('./visual-reference.json');
  for (const mode of ['rgb', 'sun', 'cube']) {
    const actual = structuredClone(expected);
    assert.ok(actual[mode].lit > 0);
    actual[mode].windows[2] = 'changed';
    assert.throws(() => visual.compare(actual, expected), new RegExp(mode + '.*320 ms'));
  }
  assert.throws(() => visual.compare({ ...expected, samples: 1 }, expected), /samples/);
});
