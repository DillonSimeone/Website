import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Exercise the real manager without a GPU, DOM, or network imports.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.endsWith('/worldManager.js')) return next(specifier, context);
    const source = specifier === './chunk.js' ? `
      export class Chunk {
        constructor(x, y, z, biome, options) {
          this.key = [x,y,z].join();
          const position = { x: (x+1)*12, y: y*20, z: z*12 };
          const wall = { instancedMesh: {}, position };
          this.objects = [wall];
          this.collidables = [{ worldObject: wall, userData: { bbox: { min: position, max: position } } }];
        }
        build() {}
        dispose() { this.disposed = true; }
        removeObject(obj) { if (this.objects.includes(obj)) this.collidables.length = 0; }
      }` : specifier.includes('/biomes/') ? `
      export class Level0MonoYellowBiome {}
      export class Level1IndustrialBiome {}
      export class Level37PoolroomsBiome {}
      export class CrawlspacesBiome {}
      export class SubbasementBiome {}` : null;
    if (!source) return next(specifier, context);
    return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
  }
});
const { WorldManager } = await import('../src/world/worldManager.js');
hooks.deregister();

test('occupied chunk is immediate, queued chunks respect budget, unload removes proxies', () => {
  const world = new WorldManager({}, { radiusH: 1, radiusV: 0, buildBudgetMs: 0 });
  const p = { x: 0, y: 1, z: 0 };
  world.update(p);
  assert.equal(world.loadedChunks.size, 1);
  assert.equal(world.buildQueue.length, 8);
  const origin = world.loadedChunks.get('0,0,0');
  const bounds = origin.collidables[0].userData.bbox;
  assert.equal(world.collisions.query(bounds).length, 1);
  world.buildBudgetMs = 1000;
  world.update(p);
  assert.equal(world.loadedChunks.size, 9);
  // East wall's position belongs to the next chunk, its owner is the origin.
  world.removeObject(origin.objects[0]);
  assert.equal(world.collisions.query(bounds).length, 0);
  const neighbor = world.loadedChunks.get('1,0,0');
  const other = neighbor.collidables[0].userData.bbox;
  world.update({ ...p, x: -120 });
  assert.ok(neighbor.disposed);
  assert.equal(world.collisions.query(other).length, 0);
});

test('standalone removal clears collision and radar records', () => {
  const world = new WorldManager({ remove() {} });
  const p = { x: 0, y: 0, z: 0 };
  const bbox = { min: p, max: p };
  const col = { userData: { bbox } };
  world.extraCollidables.push(col);
  world.collisions.add(col);
  world.removeObject(col);
  assert.equal(world.collisions.query(bbox).length, 0);
  assert.equal(world.getNearbyCollidables(p).length, 0);
});
