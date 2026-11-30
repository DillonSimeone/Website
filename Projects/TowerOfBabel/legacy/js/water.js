/**
 * water.js — Sparse Unbounded Shallow-Water Engine & Cascading Edge Waterfalls
 *
 * - ZERO giant blue background plane! Only renders water quads on genuinely wet cells.
 * - Works infinitely across any chunk coordinates in any direction.
 * - Spawns animated cascading waterfall ribbons whenever water spills off an exposed island rim.
 * - Supports elastic crater splash-outward bursts!
 */
import * as THREE from 'three';

const MAX_WATER_TILES = 1400;
const MAX_WATERFALLS = 96;

export class WaterSystem {
    constructor(scene, world) {
        this.scene = scene;
        this.world = world;

        // Sparse map: "hx,hz" -> { hx, hz, depth, next, vx, vz }
        this.cells = new Map();
        this.waterfalls = []; // [{ x, y, z, dirX, dirZ, strength }]

        this.accum = 0;
        this.stepInterval = 1 / 18;

        this._mat = new THREE.Matrix4();
        this._pos = new THREE.Vector3();
        this._quat = new THREE.Quaternion();
        this._scale = new THREE.Vector3();
        this._col = new THREE.Color();
        this._hidden = new THREE.Matrix4().makeScale(0, 0, 0);

        this._buildMeshes();

        for (let i = 0; i < 32; i++) this._stepSim(0.055);
        this._syncMeshes(0);
    }

    _buildMeshes() {
        // Glossy pixel-friendly shallow water surface tiles (only rendered where wet!)
        const tileGeo = new THREE.BoxGeometry(1.06, 0.14, 1.06);
        const tileMat = new THREE.MeshStandardMaterial({
            roughness: 0.18,
            metalness: 0.14,
            transparent: true,
            opacity: 0.80,
            flatShading: true,
        });
        this.waterMesh = new THREE.InstancedMesh(tileGeo, tileMat, MAX_WATER_TILES);
        this.waterMesh.frustumCulled = false;
        const c = new THREE.Color(0x3ba6e0);
        for (let i = 0; i < MAX_WATER_TILES; i++) {
            this.waterMesh.setMatrixAt(i, this._hidden);
            this.waterMesh.setColorAt(i, c);
        }

        // Animated cascading waterfall ribbons spilling off floating island edges into the abyss!
        const fallGeo = new THREE.BoxGeometry(0.95, 11.5, 0.28);
        const fallMat = new THREE.MeshBasicMaterial({
            color: 0x7fd6ff,
            transparent: true,
            opacity: 0.68,
        });
        this.fallMesh = new THREE.InstancedMesh(fallGeo, fallMat, MAX_WATERFALLS);
        this.fallMesh.frustumCulled = false;
        for (let i = 0; i < MAX_WATERFALLS; i++) {
            this.fallMesh.setMatrixAt(i, this._hidden);
        }

        this.scene.add(this.waterMesh, this.fallMesh);
    }

    _key(hx, hz) { return `${hx},${hz}`; }

    _getOrCreate(hx, hz) {
        const k = this._key(hx, hz);
        let c = this.cells.get(k);
        if (!c) {
            c = { hx, hz, depth: 0, next: 0, vx: 0, vz: 0 };
            this.cells.set(k, c);
        }
        return c;
    }

    addWater(wx, wz, amount, radius = 1.6) {
        const cx = Math.floor(wx);
        const cz = Math.floor(wz);
        const r = Math.ceil(radius);
        for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
                const hx = cx + dx;
                const hz = cz + dz;
                if (!this.world.getVert(hx, hz)) continue;
                const dist = Math.hypot(dx, dz);
                if (dist > radius) continue;
                const w = 1 - dist / (radius + 0.05);
                const cell = this._getOrCreate(hx, hz);
                cell.depth = Math.min(1.8, cell.depth + amount * w);
            }
        }
    }

    /**
     * Called when an elastic crater snaps back up: blasts pooled water outward!
     */
    splashOutward(wx, wz, radius) {
        const r2 = (radius + 1.2) ** 2;
        for (const c of this.cells.values()) {
            const dx = c.hx - wx;
            const dz = c.hz - wz;
            const d2 = dx * dx + dz * dz;
            if (d2 > r2 || c.depth < 0.03) continue;
            const d = Math.sqrt(d2) || 1;
            c.vx += (dx / d) * 14.0;
            c.vz += (dz / d) * 14.0;
            // Push some water to the outer ring
            const ox = Math.round(c.hx + (dx / d) * 1.5);
            const oz = Math.round(c.hz + (dz / d) * 1.5);
            if (this.world.getVert(ox, oz)) {
                const dest = this._getOrCreate(ox, oz);
                dest.depth = Math.min(1.5, dest.depth + c.depth * 0.45);
                c.depth *= 0.55;
            }
        }
    }

    sampleWater(wx, wz) {
        const c = this.cells.get(this._key(Math.floor(wx), Math.floor(wz)));
        if (!c || c.depth < 0.025) return { depth: 0, vx: 0, vz: 0 };
        return { depth: c.depth, vx: c.vx, vz: c.vz };
    }

    _stepSim(dt) {
        const w = this.world;

        // Emit from all natural springs across every discovered chunk
        for (const sp of w.springs) {
            if (!w.getVert(sp.hx, sp.hz)) continue;
            const c = this._getOrCreate(sp.hx, sp.hz);
            c.depth = Math.min(0.95, c.depth + sp.rate * dt);
        }

        // Snapshot current depth into next
        for (const c of this.cells.values()) c.next = c.depth;

        const flowRate = 0.22;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const activeList = Array.from(this.cells.values());
        this.waterfalls.length = 0;

        for (let i = 0; i < activeList.length; i++) {
            const c = activeList[i];
            if (c.depth < 0.008) continue;

            const v = w.getVert(c.hx, c.hz);
            if (!v) {
                c.next = 0;
                continue;
            }

            const head = v.base + v.deform + c.depth;
            let sumDiff = 0;
            const diffs = [0, 0, 0, 0];
            const nVerts = [null, null, null, null];

            for (let d = 0; d < 4; d++) {
                const nx = c.hx + dirs[d][0];
                const nz = c.hz + dirs[d][1];
                const nv = w.getVert(nx, nz);
                nVerts[d] = nv;
                if (!nv) {
                    // Open cliff edge! Water spills off into a waterfall!
                    if (c.depth > 0.055 && this.waterfalls.length < MAX_WATERFALLS) {
                        this.waterfalls.push({
                            x: c.hx + dirs[d][0] * 0.55,
                            y: v.base + v.deform,
                            z: c.hz + dirs[d][1] * 0.55,
                            dirX: dirs[d][0],
                            dirZ: dirs[d][1],
                            strength: Math.min(1, c.depth * 2.5),
                        });
                    }
                    diffs[d] = Math.max(0, c.depth * 1.4);
                    sumDiff += diffs[d];
                } else {
                    const nc = this.cells.get(this._key(nx, nz));
                    const nHead = nv.base + nv.deform + (nc ? nc.depth : 0);
                    const diff = Math.max(0, head - nHead);
                    diffs[d] = diff;
                    sumDiff += diff;
                }
            }

            let fx = 0, fz = 0;
            if (sumDiff > 0.001) {
                const scale = Math.min(c.depth * 0.82, sumDiff * flowRate) / sumDiff;
                for (let d = 0; d < 4; d++) {
                    if (diffs[d] <= 0) continue;
                    const out = diffs[d] * scale;
                    c.next -= out;
                    if (nVerts[d]) {
                        const dest = this._getOrCreate(c.hx + dirs[d][0], c.hz + dirs[d][1]);
                        dest.next += out;
                    }
                    fx += dirs[d][0] * out * 26.0;
                    fz += dirs[d][1] * out * 26.0;
                }
            }

            c.vx = c.vx * 0.72 + fx * 0.28;
            c.vz = c.vz * 0.72 + fz * 0.28;
            c.next = Math.max(0, c.next - 0.025 * dt);
        }

        // Commit next & prune completely dry cells to keep sparse map tiny
        for (const [k, c] of this.cells) {
            c.depth = c.next;
            if (c.depth < 0.005) this.cells.delete(k);
        }
    }

    _syncMeshes(time) {
        let count = 0;
        for (const c of this.cells.values()) {
            if (c.depth < 0.03 || count >= MAX_WATER_TILES) continue;
            const v = this.world.getVert(c.hx, c.hz);
            if (!v) continue;

            const ground = v.base + v.deform;
            const ripple = Math.sin(time * 4.5 + c.hx * 0.9 + c.hz * 0.7) * 0.03;
            const h = Math.min(0.85, c.depth * 0.85);
            this._pos.set(c.hx, ground + h * 0.5 + 0.05 + ripple, c.hz);
            this._mat.compose(this._pos, this._quat.identity(), this._scale.set(1, Math.max(0.4, h * 3.5), 1));
            this.waterMesh.setMatrixAt(count, this._mat);

            const spd = Math.min(1, Math.hypot(c.vx, c.vz) * 0.14);
            const foam = Math.max(spd * 0.55, c.depth < 0.09 ? 0.32 : 0);
            this._col.setRGB(0.16 + foam * 0.68, 0.52 + foam * 0.38, 0.78 + foam * 0.2);
            this.waterMesh.setColorAt(count, this._col);
            count++;
        }
        for (let i = count; i < MAX_WATER_TILES; i++) this.waterMesh.setMatrixAt(i, this._hidden);
        this.waterMesh.instanceMatrix.needsUpdate = true;
        if (this.waterMesh.instanceColor) this.waterMesh.instanceColor.needsUpdate = true;

        // Sync cascading waterfalls pouring off floating island cliffs!
        for (let i = 0; i < MAX_WATERFALLS; i++) {
            if (i >= this.waterfalls.length) {
                this.fallMesh.setMatrixAt(i, this._hidden);
                continue;
            }
            const wf = this.waterfalls[i];
            const shimmer = Math.sin(time * 9.0 + i * 1.7) * 0.12;
            this._pos.set(wf.x, wf.y - 5.6 + shimmer, wf.z);
            this._quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), wf.dirX !== 0 ? Math.PI / 2 : 0);
            this._mat.compose(this._pos, this._quat, this._scale.set(0.65 + wf.strength * 0.45, 1, 1));
            this.fallMesh.setMatrixAt(i, this._mat);
        }
        this.fallMesh.instanceMatrix.needsUpdate = true;
    }

    update(dt, time) {
        this.accum += dt;
        let stepped = false;
        let guard = 0;
        while (this.accum >= this.stepInterval && guard < 4) {
            this._stepSim(this.stepInterval);
            this.accum -= this.stepInterval;
            stepped = true;
            guard++;
        }
        if (stepped) this._syncMeshes(time);
    }
}
