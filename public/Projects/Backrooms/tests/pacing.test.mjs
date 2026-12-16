import test from 'node:test';
import assert from 'node:assert/strict';
import { Director } from '../src/director.js';
import { PERK_POOL, LevelupSystem } from '../src/levelups.js';
import { ProgressionSystem } from '../src/progression.js';

const healthy = { hp: 50, maxHp: 100 };
const create = () => new Director('office', () => {});

test('rest varies by wave, protects injured players and ends effects before warning', () => {
  const d = create(), hurt = create();
  let echoes = 0;
  for (let wave = 2; wave <= 101; wave++) {
    d.recover(wave, healthy);
    hurt.recover(wave, { ...healthy, hp: 49 });
    assert.ok(d.remaining >= 36 && d.remaining <= 50);
    assert.equal(hurt.remaining, d.remaining + 15);
    d.tick(d.remaining - 22, 0);
    assert.ok(d.silent && !d.dark && !d.echo);
    d.tick(3, 0);
    assert.equal(d.dark, wave % 3 === 0);
    echoes += Number(d.echo);
    d.tick(8, 0);
    assert.ok(!d.silent && !d.dark && !d.echo);
  }
  assert.ok(echoes > 0 && echoes < 30);
});

test('fixture trip queues one outage and cannot extend it', () => {
  const d = create();
  d.trip();
  d.tick(29, 0);
  assert.ok(d.dark);
  d.trip();
  d.tick(8, 0);
  assert.equal(d.dark, false);
  assert.equal(d.remaining, 11);
});

test('floor-aware survey rewards, relay expiry and finite notes', () => {
  const d = create(), player = {}, xp = [];
  const visit = (x, floor) => d.visit({ x, z: 1 }, floor, player, { addXp: n => xp.push(n) });
  for (const x of [-1, 0, 12, 24, -1]) visit(x, 0);
  assert.equal(xp.length, 0);
  visit(-1, 1);
  assert.deepEqual(xp, [12]);
  assert.equal(d.drillMultiplier(player), 1);
  for (const id of ['cartographer', 'linked_drills']) PERK_POOL.find(p => p.id === id).apply(player);
  for (let i = 0; i < 35; i++) visit(i * 12, 1);
  assert.equal(xp.length, 8);
  assert.equal(xp[1], 24);
  assert.equal(d.logs.length, 6);
  assert.equal(d.drillMultiplier(player), 1.5);
  d.tick(20, 1);
  assert.equal(d.drillMultiplier(player), 1);
});

test('slower first threshold retains overflow and drafts offer distinct field choices', () => {
  const el = { style: {}, classList: { add() {} }, appendChild() {} };
  globalThis.document = { getElementById: () => el, createElement: () => ({}) };
  const prog = new ProgressionSystem();
  prog.addXp(149);
  assert.equal(prog.level, 1);
  prog.addXp(3);
  assert.equal(prog.level, 2);
  assert.equal(prog.xp, 2);
  const deck = new LevelupSystem();
  for (let i = 0; i < 100; i++) {
    deck.presentDraft();
    assert.equal(new Set(deck.currentChoices.map(p => p.id)).size, 3);
    assert.ok(deck.currentChoices.some(p => ['Exploration', 'Structural Demolition'].includes(p.category)));
  }
});
