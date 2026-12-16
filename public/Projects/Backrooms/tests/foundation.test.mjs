import test from 'node:test';
import assert from 'node:assert/strict';
import { openings, roll } from '../src/world/seed.js';
import { CollisionGrid } from '../src/world/collisionGrid.js';

test('10,000 shared boundaries agree and all east/south combinations occur', () => {
  const pairs = new Set();
  for (let x = -50; x < 50; x++) {
    for (let z = -50; z < 50; z++) {
      const a = openings('backrooms', x, 0, z);
      assert.equal(a.east, openings('backrooms', x + 1, 0, z).west);
      assert.equal(a.south, openings('backrooms', x, 0, z + 1).north);
      pairs.add([a.east, a.south].join());
    }
  }
  assert.equal(pairs.size, 4);
});

test('layout rolls repeat independently of props and respond to seed changes', () => {
  const a = roll('alpha', 'room', -1, 2, 3);
  assert.notEqual(a, roll('alpha', 'chair', -1, 2, 3));
  assert.notEqual(a, roll('beta', 'room', -1, 2, 3));
  assert.equal(a, roll('alpha', 'room', -1, 2, 3));
});

function box(x, y, z, size) {
  return { min: { x, y, z }, max: { x: x + size, y: y + size, z: z + size } };
}
const collider = bbox => ({ userData: { bbox } });

test('long walls, touching cells, stacked floors and unload', () => {
  const grid = new CollisionGrid();
  const wall = collider(box(-6, 0, -6, 8));
  const above = collider(box(-1, 20, -1, 2));
  grid.add(wall);
  grid.add(above);
  assert.deepEqual(grid.query(box(-4, 1, -4, 6)), [wall]);
  assert.deepEqual(grid.query(box(2, 0, 2, 1)), [wall]);
  grid.remove(wall);
  assert.deepEqual(grid.query(box(-1, 0, -1, 2)), []);
  grid.remove(above);
  assert.equal(grid.columns.size, 0);
});

test('broad phase preserves every exact overlap without duplicates', () => {
  const grid = new CollisionGrid();
  const randomBox = i => box(...['x','y','z'].map(k => roll('test', k, i) * 30 - 15), roll('test', 'size', i) * 7);
  const cols = Array.from({ length: 500 }, (_, i) => collider(randomBox(i)));
  cols.forEach(c => grid.add(c));
  for (let i = 500; i < 1000; i++) {
    const b = randomBox(i);
    const results = grid.query(b);
    const unique = new Set(results);
    assert.equal(unique.size, results.length);
    for (const c of cols) {
      const a = c.userData.bbox;
      if (['x','y','z'].every(k => a.min[k] <= b.max[k] && a.max[k] >= b.min[k])) {
        assert.ok(unique.has(c));
      }
    }
  }
});
