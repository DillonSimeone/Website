import { Journal, refreshSeam } from './seams.js';
import { layout, stratum, roomHeight } from './layout.js';
import { Navigation } from '../navigation.js';
import { roll, openings } from './seed.js';
import { CollisionGrid } from './collisionGrid.js';
import { Chunk } from './chunk.js';
import { Level0MonoYellowBiome } from './biomes/level0_monoyellow.js';
import { Level1IndustrialBiome } from './biomes/level1_industrial.js';
import { Level37PoolroomsBiome } from './biomes/level37_poolrooms.js';
import { CrawlspacesBiome } from './biomes/crawlspaces.js';
import { SubbasementBiome } from './biomes/subbasement.js';

/**
 * WorldManager: Coordinates dynamic 3D chunk streaming across infinite X, Y, Z.
 * Selects biomes procedurally, handles chunk lifecycle, and aggregates spatial queries.
 *
 */
export class WorldManager {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.seed = String(options.seed ?? 'backrooms');
    this.biomePhase = roll(this.seed, 'biome-phase') * Math.PI * 2;
    this.collisions = new CollisionGrid();
    this.navigation = new Navigation(this);
    this.objectOwners = new WeakMap();
    this.buildBudgetMs = options.buildBudgetMs ?? 2;
    this.buildCount = this.maxBuildMs = 0;
    this.voxelSize = options.voxelSize || 1.5;
    this.gridWidth = options.gridWidth || 8;
    this.journal = new Journal();
    this.actors = options.actors ?? (()=>[]);

    this.chunkWidth = this.gridWidth * this.voxelSize; // 12.0m per chunk
    this.chunkDepth = this.gridWidth * this.voxelSize; // 12.0m per chunk

    this.radiusH = options.radiusH !== undefined ? options.radiusH : 2; // 5x5 horizontal bubble (fog hides >36m)
    this.radiusV = options.radiusV !== undefined ? options.radiusV : 1; // 1 keeps adjacent vertical strata ready

    // Registered Biomes
    this.biomes = {
      level0: new Level0MonoYellowBiome(),
      level1: new Level1IndustrialBiome(),
      poolrooms: new Level37PoolroomsBiome(),
      crawlspace: new CrawlspacesBiome(),
      subbasement: new SubbasementBiome()
    };

    this.loadedChunks = new Map(); // key -> Chunk
    this.buildQueue = [];          // Time-sliced chunk build queue
    this.lastChunkCoords = { cx: null, cy: null, cz: null };

    // Player-placed standalone objects (barricades, scaffolding, beacons, jump pads)
    this.extraDestructibles = [];
    this.extraCollidables = [];
    this.extraLights = [];
    this.jumpPads = [];

    // Scratch arrays returned by spatial queries (reused to avoid per-frame GC)
    this._nearbyDestructibles = [];
    this._nearbyCollidables = [];
    this._nearbyLights = [];

    // Legacy cached aggregation arrays (kept for compatibility if needed)
    this.cachedDestructibles = [];
    this.cachedCollidables = [];
    this.cachedLights = [];
    this.dirtyCaches = true;
  }

  /**
   * Determine biome for chunk based on vertical layer and 2D horizontal noise threshold
   */
  selectBiome(cx, cy, cz) {
    if (cy === 0) {
      // Spawn chunk and immediate neighborhood start in classic Level 0
      if (Math.abs(cx) <= 1 && Math.abs(cz) <= 1) {
        return this.biomes.level0;
      }
      const sample = Math.sin(this.biomePhase + cx * 0.35 + cz * 0.22) + Math.cos(cx * 0.18 - cz * 0.41);
      if (sample > 0.82) return this.biomes.poolrooms;
      return this.biomes.level0;
    }

    // Other strata share a biome within each two-by-two block.
    const regionX = Math.floor(cx / 2);
    const regionZ = Math.floor(cz / 2);
    const sample = roll(this.seed, 'region', regionX, cy, regionZ);

    if (sample < 0.22) return this.biomes.level0;
    if (sample < 0.44) return this.biomes.level1;
    if (sample < 0.64) return this.biomes.poolrooms;
    if (sample < 0.84) return this.biomes.subbasement;
    return this.biomes.crawlspace;
  }

  getConnectivity(cx, cy, cz) {
    return openings(this.seed,cx,cy,cz);
  }

  getChunkCoords(position) {
    return {
      cx: Math.floor(position.x / this.chunkWidth),
      cy: stratum(position.y),
      cz: Math.floor(position.z / this.chunkDepth)
    };
  }

  update(playerPos) {
    this.playerPos = playerPos;
    const deadline = performance.now() + this.buildBudgetMs;
    const { cx, cy, cz } = this.getChunkCoords(playerPos);

    if (cx !== this.lastChunkCoords.cx || cy !== this.lastChunkCoords.cy || cz !== this.lastChunkCoords.cz) {
      this.lastChunkCoords = { cx, cy, cz };
      this.streamChunks(cx, cy, cz);
    }

    // A synchronous build may overrun. Always prioritize the occupied chunk.
    while (this.buildQueue.length && performance.now() < deadline) {
      const item = this.buildQueue.shift();
      if (!this.loadedChunks.has(item.key)) {
        this._buildAndRegisterChunk(item.cx, item.cy, item.cz, item.key);
      }
    }
  }

  _buildAndRegisterChunk(cx, cy, cz, key) {
    const start = performance.now();
    const biome = this.selectBiome(cx, cy, cz);
    const plan = layout(this.seed,cx,cy,cz,biome.id);

    const chunk = new Chunk(cx, cy, cz, biome, {
      voxelSize: this.voxelSize,
      gridWidth: this.gridWidth,
      plan,
      seed: this.seed,
      roomType: plan.purpose,
      roomHeight: roomHeight(cy),
      connectivity: plan.openings
    });
    chunk.build(this.scene);
    this.journal.prepare(chunk,performance.now(),()=>[this.playerPos,...this.actors()].some(p=>
      p && Math.abs(p.x-(cx+0.5)*this.chunkWidth)<=this.chunkWidth/2+1 &&
      Math.abs(p.z-(cz+0.5)*this.chunkDepth)<=this.chunkDepth/2+1 && Math.abs(stratum(p.y)-cy)<=1));
    for (const col of chunk.collidables) this.collisions.add(col);
    for (const obj of chunk.objects) {
      this.objectOwners.set(obj, chunk);
    }
    this.buildCount++;
    this.loadedChunks.set(key, chunk);
    refreshSeam(this,cx,cy,cz);
    refreshSeam(this,cx,cy+1,cz);
    this.navigation.invalidate();
    this.dirtyCaches = true;
    this.maxBuildMs = Math.max(this.maxBuildMs, performance.now() - start);
    return chunk;
  }

  streamChunks(centerCx, centerCy, centerCz) {
    const activeKeys = new Set();
    const pending = [];

    for (let dx = -this.radiusH; dx <= this.radiusH; dx++) {
      for (let dz = -this.radiusH; dz <= this.radiusH; dz++) {
        for (let dy = -this.radiusV; dy <= this.radiusV; dy++) {
          const cx = centerCx + dx;
          const cy = centerCy + dy;
          const cz = centerCz + dz;
          const key = `${cx},${cy},${cz}`;
          activeKeys.add(key);

          if (!this.loadedChunks.has(key)) {
            const distSq = dx * dx + dz * dz + dy * dy * 4;
            // Build the occupied chunk synchronously.
            if (distSq === 0) {
              this._buildAndRegisterChunk(cx, cy, cz, key);
            } else {
              pending.push({ cx, cy, cz, key, distSq });
            }
          }
        }
      }
    }

    // Sort pending chunks nearest-first so close rooms pop in immediately
    pending.sort((a, b) => a.distSq - b.distSq);
    this.buildQueue = pending;

    // Unload chunks outside radius
    for (const [key, chunk] of this.loadedChunks.entries()) {
      if (!activeKeys.has(key)) {
        for (const col of chunk.collidables) this.collisions.remove(col);
        for (const link of chunk.passages??[]) this.navigation.links.delete(link);
        chunk.dispose(this.scene);
        this.loadedChunks.delete(key);
        refreshSeam(this,chunk.cx,chunk.cy+1,chunk.cz);
        this.navigation.invalidate(chunk);
        this.dirtyCaches = true;
      }
    }
  }

  /**
   * Spatial Query: Return only destructible meshes within [radiusH, radiusV] chunks of position.
   * Cuts raycast candidate count from ~30,000 down to ~20-80!
   */
  getNearbyDestructibles(position, radiusH = 1, radiusV = 0) {
    const out = this._nearbyDestructibles;
    out.length = 0;

    const ccx = Math.floor(position.x / this.chunkWidth);
    const ccy = stratum(position.y);
    const ccz = Math.floor(position.z / this.chunkDepth);

    for (let dx = -radiusH; dx <= radiusH; dx++) {
      for (let dz = -radiusH; dz <= radiusH; dz++) {
        for (let dy = -radiusV; dy <= radiusV; dy++) {
          const chunk = this.loadedChunks.get(`${ccx + dx},${ccy + dy},${ccz + dz}`);
          if (!chunk) continue;
          const arr = chunk.destructibleMeshes;
          for (let i = 0; i < arr.length; i++) {
            out.push(arr[i]);
          }
        }
      }
    }

    for (let i = 0; i < this.extraDestructibles.length; i++) {
      out.push(this.extraDestructibles[i]);
    }
    return out;
  }

  /**
   * Spatial Query: Return only collidable AABBs within [radiusH, radiusV] chunks of position.
   */
  getNearbyCollidables(position, radiusH = 1, radiusV = 0) {
    const out = this._nearbyCollidables;
    out.length = 0;

    const ccx = Math.floor(position.x / this.chunkWidth);
    const ccy = stratum(position.y);
    const ccz = Math.floor(position.z / this.chunkDepth);

    for (let dx = -radiusH; dx <= radiusH; dx++) {
      for (let dz = -radiusH; dz <= radiusH; dz++) {
        for (let dy = -radiusV; dy <= radiusV; dy++) {
          const chunk = this.loadedChunks.get(`${ccx + dx},${ccy + dy},${ccz + dz}`);
          if (!chunk) continue;
          const arr = chunk.collidables;
          for (let i = 0; i < arr.length; i++) {
            out.push(arr[i]);
          }
        }
      }
    }

    for (let i = 0; i < this.extraCollidables.length; i++) {
      out.push(this.extraCollidables[i]);
    }
    return out;
  }

  /**
   * Spatial Query: Return light fixtures within nearby chunks + player beacons.
   */
  getNearbyLightFixtures(position, radiusH = 2, radiusV = 0) {
    const out = this._nearbyLights;
    out.length = 0;

    const ccx = Math.floor(position.x / this.chunkWidth);
    const ccy = stratum(position.y);
    const ccz = Math.floor(position.z / this.chunkDepth);

    for (let dx = -radiusH; dx <= radiusH; dx++) {
      for (let dz = -radiusH; dz <= radiusH; dz++) {
        for (let dy = -radiusV; dy <= radiusV; dy++) {
          const chunk = this.loadedChunks.get(`${ccx + dx},${ccy + dy},${ccz + dz}`);
          if (!chunk) continue;
          const arr = chunk.lights;
          for (let i = 0; i < arr.length; i++) {
            if (arr[i].alive) out.push(arr[i]);
          }
        }
      }
    }

    for (let i = 0; i < this.extraLights.length; i++) {
      if (this.extraLights[i].alive) out.push(this.extraLights[i]);
    }
    return out;
  }

  rebuildCaches() {
    this.cachedDestructibles = [];
    this.cachedCollidables = [];
    this.cachedLights = [];

    for (const chunk of this.loadedChunks.values()) {
      for (let i = 0; i < chunk.destructibleMeshes.length; i++) {
        this.cachedDestructibles.push(chunk.destructibleMeshes[i]);
      }
      for (let i = 0; i < chunk.collidables.length; i++) {
        this.cachedCollidables.push(chunk.collidables[i]);
      }
      for (let i = 0; i < chunk.lights.length; i++) {
        this.cachedLights.push(chunk.lights[i]);
      }
    }
    for (let i = 0; i < this.extraDestructibles.length; i++) {
      this.cachedDestructibles.push(this.extraDestructibles[i]);
    }
    for (let i = 0; i < this.extraCollidables.length; i++) {
      this.cachedCollidables.push(this.extraCollidables[i]);
    }
    for (let i = 0; i < this.extraLights.length; i++) {
      this.cachedLights.push(this.extraLights[i]);
    }

    this.dirtyCaches = false;
  }

  getDestructibleMeshes() {
    if (this.dirtyCaches) this.rebuildCaches();
    return this.cachedDestructibles;
  }

  getCollidableMeshes() {
    if (this.dirtyCaches) this.rebuildCaches();
    return this.cachedCollidables;
  }

  getLightFixtures() {
    if (this.dirtyCaches) this.rebuildCaches();
    return this.cachedLights;
  }

  getCurrentBiome(position) {
    const { cx, cy, cz } = this.getChunkCoords(position);
    return this.selectBiome(cx, cy, cz);
  }

  removeObject(target) {
    if (!target) return;

    const object = target.instancedMesh ? target : (target.mesh || target).userData?.worldObject;
    const owner = this.objectOwners.get(object);
    if (owner) {
      this.journal.record(owner,object,performance.now());
      if (!object.instancedMesh) this.objectOwners.delete(object);
    }

    // Handle instanced WorldObject directly
    if (target.instancedMesh) {
      const chunk = this.objectOwners.get(target);
      if (chunk) {
        const col = chunk.collidables.find(c => c.worldObject === target);
        if (col) this.collisions.remove(col);
        chunk.removeObject(target);
        const above = ['ceiling','fixture'].includes(target.type);
        if (above || ['floor','subfloor'].includes(target.type))
          refreshSeam(this,chunk.cx,chunk.cy+Number(above),chunk.cz);
        this.navigation.invalidate(chunk);
        this.objectOwners.delete(target);
        this.dirtyCaches = true;
      }
      return;
    }

    this.dirtyCaches = true;
    const mesh = target.mesh || target;
    const root = mesh.userData?.rootMesh || mesh;
    const meshesToRemove = new Set([mesh, root]);
    if (root.traverse) {
      root.traverse(c => meshesToRemove.add(c));
    }

    for (const m of meshesToRemove) this.collisions.remove(m);
    // 1. Remove from parent chunk records
    for (const chunk of this.loadedChunks.values()) {
      for (const m of meshesToRemove) {
        chunk.removeObject(m);
      }
    }

    if (owner && object.type==='stair') {
      refreshSeam(this,owner.cx,owner.cy+1,owner.cz);
      this.navigation.invalidate(owner);
    }

    // 2. Remove from player-placed extra lists & legacy caches
    this.extraDestructibles = this.extraDestructibles.filter(m => !meshesToRemove.has(m));
    this.extraCollidables = this.extraCollidables.filter(m => !meshesToRemove.has(m));
    this.extraLights = this.extraLights.filter(f => !meshesToRemove.has(f.mesh));
    this.jumpPads = this.jumpPads.filter(m => !meshesToRemove.has(m));

    this.cachedDestructibles = this.cachedDestructibles.filter(m => !meshesToRemove.has(m));
    this.cachedCollidables = this.cachedCollidables.filter(m => !meshesToRemove.has(m));

    const fIdx = this.cachedLights.findIndex(f => meshesToRemove.has(f.mesh));
    if (fIdx > -1) this.cachedLights.splice(fIdx, 1);

    // 3. Explicitly detach from any parent Group or Scene
    if (root.parent) {
      root.parent.remove(root);
    }
    if (mesh.parent && mesh !== root) {
      mesh.parent.remove(mesh);
    }
    if (this.scene) {
      this.scene.remove(root);
      this.scene.remove(mesh);
    }
  }
}
