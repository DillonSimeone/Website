import { elevation } from './layout.js';
import { roll } from './seed.js';
import * as THREE from 'three';
import { RoomTemplates } from './roomTemplates.js';
import { PropSpawner } from './propSpawner.js';
const _sharedPropSpawner = new PropSpawner();
const _sharedRoomTemplates = new RoomTemplates();

export class Chunk {
  constructor(cx, cy, cz, biome, options = {}) {
    this.cx = cx;
    this.cy = cy;
    this.cz = cz;
    this.key = `${cx},${cy},${cz}`;
    this.biome = biome;
    this.seed = options.seed ?? 'backrooms';

    this.voxelSize = options.voxelSize || 1.5;
    this.gridWidth = options.gridWidth || 8;
    this.chunkWidth = this.gridWidth * this.voxelSize; // 12.0m
    this.chunkDepth = this.gridWidth * this.voxelSize; // 12.0m
    this.plan = options.plan;

    // Room-specific parameters from WorldManager
    this.roomType = options.roomType || 'standard_office';
    this.roomHeight = options.roomHeight || 3.0;
    this.connectivity = options.connectivity || { north: true, south: true, east: true, west: true };

    this.group = new THREE.Group();
    this.group.name = `Chunk_${this.key}`;

    this.objects = [];             // All WorldObjects (destructible)
    this.destructibleMeshes = [];  // Direct raycast targets (InstancedMeshes + standalone meshes)
    this.collidables = [];         // Solid colliders for player collision
    this.lights = [];              // Active Fixtures (descriptors for pooled PointLights)

    this.propSpawner = _sharedPropSpawner;
    this.roomTemplates = _sharedRoomTemplates;

    this.isDisposed = false;
  }

  pseudoRandom(x, y, z, channel = 'architecture') {
    return roll(this.seed, channel, x, y, z);
  }

  build(scene) {
    const origin = {
      x: this.cx * this.chunkWidth,
      y: elevation(this.cy),
      z: this.cz * this.chunkDepth
    };

    this.roomTemplates.generate(this, origin);
    this.rebuildLocalDestructibles();
    scene.add(this.group);
  }

  rebuildLocalDestructibles() {
    this.destructibleMeshes.length = 0;
    const seen = new Set();
    for (let i = 0; i < this.objects.length; i++) {
      const obj = this.objects[i];
      if (obj.destroyed) continue;
      if (obj.instancedMesh) {
        if (!seen.has(obj.instancedMesh)) {
          seen.add(obj.instancedMesh);
          this.destructibleMeshes.push(obj.instancedMesh);
        }
      } else if (obj.mesh) {
        if (obj.mesh.isGroup) {
          obj.mesh.traverse(child => {
            if (child.isMesh && !seen.has(child)) {
              seen.add(child);
              this.destructibleMeshes.push(child);
            }
          });
        } else if (!seen.has(obj.mesh)) {
          seen.add(obj.mesh);
          this.destructibleMeshes.push(obj.mesh);
        }
      }
    }
  }

  removeObject(target) {
    if (!target) return;

    // target may be a WorldObject (instanced) or a Mesh
    const isWorldObj = target.destroyed !== undefined || target.instancedMesh !== undefined;
    if (isWorldObj) {
      const oIdx = this.objects.indexOf(target);
      if (oIdx > -1) this.objects.splice(oIdx, 1);

      const cIdx = this.collidables.findIndex(c => c === target.mesh || c.worldObject === target);
      if (cIdx > -1) this.collidables.splice(cIdx, 1);

      const lIdx = this.lights.indexOf(target);
      if (lIdx > -1) this.lights.splice(lIdx, 1);
      return;
    }

    const oIdx = this.objects.findIndex(o => o.mesh === target);
    if (oIdx > -1) this.objects.splice(oIdx, 1);

    const dIdx = this.destructibleMeshes.indexOf(target);
    if (dIdx > -1) this.destructibleMeshes.splice(dIdx, 1);

    const cIdx = this.collidables.indexOf(target);
    if (cIdx > -1) this.collidables.splice(cIdx, 1);

    const lIdx = this.lights.findIndex(l => l.mesh === target);
    if (lIdx > -1) this.lights.splice(lIdx, 1);

    if (target.parent) {
      target.parent.remove(target);
    }
  }

  dispose(scene) {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (scene && this.group) {
      scene.remove(this.group);
    }

    for (const obj of this.objects) {
      if (obj.destroy) {
        obj.destroy(scene);
      }
    }

    this.objects = [];
    this.destructibleMeshes = [];
    this.collidables = [];
    this.lights = [];
  }
}
