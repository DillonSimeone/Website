// Exercise the clock and recorded timeline without a browser or live firmware.
const assert = require('node:assert/strict');
const { chamberClock, chamberTimeline } = require('../apotheosis/chamber');
const tests = require('./regression-summary.json');
const rows = chamberTimeline(tests);
assert.equal(rows.filter(row => row.prefix === 'PASS').length, tests.node + 2);
assert.equal(rows.filter(row => row.prefix === 'C++').length, tests.native);
assert.equal(rows.filter(row => row.prefix === 'CUT').length,
  Object.values(tests.campaigns).reduce((a, b) => a + b));
assert.equal(rows.filter(row => row.prefix === 'INJECT').length, 5);
assert.equal(rows.at(-1).prefix + ' ' + rows.at(-1).message, 'TEST 1 / INFINITY completed');
let frame = null;
let time;
const sync = chamberClock(callback => {
  frame = callback;
  return 1;
}, () => {
  frame = null;
}, elapsed => {
  time = elapsed;
});
sync(false, false, false);
assert.equal(frame, null);
sync(true, false, false);
frame(1000);
frame(1040);
assert.equal(time, 0.04);
for (const flags of [[false, false, false], [true, true, false], [true, false, true]]) {
  sync(...flags);
  assert.equal(frame, null);
  sync(true, false, false);
  frame(50000);
  assert.equal(time, 0.04);
}
for (let tick = 1; tick <= 600; tick++) {
  frame(50000 + tick * 50);
}
assert.ok(Math.abs(time - 0.04) < 0.00001);
console.log('Chamber timeline, viewport pause, hidden tab, manual pause, resume and loop passed.');

const ChamberPhysics = require('../apotheosis/chamber-physics');
const sim = new ChamberPhysics(rows);
const signatures = new Set();
const jolts = rows.filter(row => row.prefix === 'PASS' || row.prefix === 'C++').length;
for (let round = 1; round <= 12; round++) {
  sim.advance(0);
  assert.equal(sim.round, round);
  assert.equal(sim.parts.length, 0);
  assert.equal(chamberTimeline(tests, round).at(-1).prefix, 'TEST ' + round + ' / INFINITY');
  let parts = 0;
  for (let frame = 1; frame < 1800; frame++) {
    const t = frame / 60;
    sim.advance(t);
    const b = sim.body;
    assert.ok(b.x >= 86 && b.x <= 574 && b.y >= 96 && b.y <= 307);
    assert.ok(sim.parts.length >= parts && sim.parts.length <= 56);
    parts = sim.parts.length;
    if (t === 6) {
      signatures.add(Math.round(b.x));
    }
    if (t === 15) {
      assert.equal(sim.scores.hits, 5);
      assert.ok(parts > 0);
    }
    if (t === 16.5 || t === 19) {
      assert.equal(sim.power, false);
      assert.ok(b.y > 299);
    }
    if (t === 16.75 || t === 19.25) {
      assert.ok(sim.power && sim.flash > 0.9 && b.vy < 0);
    }
    if (t === 24) {
      assert.ok(b.x < 150 && b.vx > 750);
    }
    if (t === 26) {
      assert.ok(b.x > 480 && sim.skid > 180 && b.vx === 0);
    }
  }
  assert.equal(sim.scores.jolts, jolts);
  assert.equal(sim.scores.wakes, 2);
  assert.ok(sim.parts.every(part => part.x > 630));
}
assert.ok(signatures.size > 4);
const coarse = new ChamberPhysics(rows);
const fine = new ChamberPhysics(rows);
for (let i = 1; i <= 450; i++) {
  coarse.advance(i / 30);
}
for (let i = 1; i <= 1800; i++) {
  fine.advance(i / 120);
}
assert.deepEqual(coarse.body, fine.body);
assert.deepEqual(coarse.parts, fine.parts);
console.log('Chamber impacts, shots, debris, wakes, cable launch, skid and round progression passed.');

const play = new ChamberPhysics(rows);
const board = play.body;
assert.equal(play.grab(board.x, board.y, 0), true);
play.drag(385, 181, 35);
play.advance(0.8);
assert.deepEqual([board.x, board.y], [385, 181]);
play.drag(240, 130, 60);
play.release();
assert.ok(board.vx < 0 && board.vy < 0);
assert.ok(Math.hypot(board.vx, board.vy) <= 1160.01);
play.advance(1);
assert.ok(board.x < 240);
play.advance(15);
const moving = play.armEnergy;
play.advance(15.7);
assert.ok(play.armEnergy > 0 && play.armEnergy < moving);
play.advance(16.55);
const restingPhase = play.armPhase;
play.advance(16.7);
assert.equal(play.armPhase, restingPhase);
play.advance(16.8);
assert.ok(play.armPhase > restingPhase);
play.advance(28.8);
const part = play.parts.find(p => p.x < 410);
assert.ok(part);
assert.ok(play.grab(part.x, part.y, 1000));
assert.equal(play.hand.target, part);
play.drag(291, 128, 1050);
play.advance(29.99);
const pose = { ...board };
play.advance(0);
assert.deepEqual(board, pose);
assert.equal(play.parts.length, 1);
assert.equal(play.parts[0], part);
play.drag(390, 155, 1090);
play.release();
assert.ok(part.vx > 0);
play.advance(0.04);
assert.ok(part.x > 390);
assert.ok(play.grab(board.x, board.y, 1300));
play.drag(200, 170, 1340);
play.drag(200, 170, 1570);
play.release();
assert.equal(board.vx, 0);
assert.equal(board.vy, 0);
assert.ok(play.grab(board.x, board.y, 1580));
play.drag(400, 270, 1610);
play.release(true);
assert.equal(board.vx, 0);
play.pulse(300, 280);
assert.ok(board.vx > 0 && play.ripple);
console.log('Grabs, throws, cancellation, shockwave, sleepy arms and sweep continuity passed.');

const { soakFrame } = require('../apotheosis/chamber');
assert.equal(rows.filter(row => row.prefix === 'WRAP').length, 8);
assert.equal(soakFrame(6).offline, true);
assert.equal(soakFrame(7.875).offline, false);
assert.equal(soakFrame(7.875).day - soakFrame(6).day, 30);
assert.ok(soakFrame(11).fragmented && soakFrame(13).leak && soakFrame(15).clean);
assert.equal(soakFrame(25).day, 400);
assert.equal(soakFrame(25).wraps, 8);
let rate = 4;
const warp = chamberClock(callback => {
  frame = callback;
  return 1;
}, () => {
  frame = null;
}, t => {
  time = t;
}, () => rate);
warp(true, false, false);
frame(0);
frame(25);
frame(50);
assert.equal(time, 0.2);
rate = 0.5;
frame(100);
assert.equal(time, 0.225);
warp(false, false, false);
assert.equal(frame, null);
console.log('Time warp, outage, heap drill and eight virtual wraps passed.');

const { resuscitation } = require('../apotheosis/chamber');
assert.equal(rows.filter(row => row.prefix === 'AED').length, 2);
assert.ok(resuscitation(25.7).dead && resuscitation(25.7).shock === 1);
assert.ok(resuscitation(26.9).soul > 0.8);
assert.ok(resuscitation(27.55).shock === 1 && resuscitation(27.55).dead);
assert.ok(resuscitation(27.98).soul < 0.3);
assert.equal(resuscitation(28.2).dead, false);
assert.equal(resuscitation(28.6).pads, 0);
console.log('AED descent, crossed eyes, angel ascent, second shock and return passed.');
