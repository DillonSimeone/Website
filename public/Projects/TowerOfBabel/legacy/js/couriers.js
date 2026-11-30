/**
 * couriers.js — Shelf-Popping Reload Courier Books & Relay Portal Warps
 *
 * - Borrows a random actual book directly from one of The Great Book's wooden bookshelves!
 * - Launches from that exact shelf slot with that book's real cover color, arcs to the tower,
 *   reloads its magazine, flies back, and re-shelves itself!
 * - Warps instantaneously through an Archival Relay Portal when closer to the tower.
 */
import * as THREE from 'three';

const MAX_COURIERS = 64;
const MAX_SPARKS = 180;

export class CourierSystem {
    constructor(scene, world, audio) {
        this.scene = scene;
        this.world = world;
        this.audio = audio;

        this.couriers = [];
        this.sparks = [];
        this.relayPortals = [];

        this._hidden = new THREE.Matrix4().makeScale(0, 0, 0);
        this._mat = new THREE.Matrix4();
        this._local = new THREE.Matrix4();
        this._worldM = new THREE.Matrix4();
        this._pos = new THREE.Vector3();
        this._quat = new THREE.Quaternion();
        this._hingeQ = new THREE.Quaternion();
        this._scale = new THREE.Vector3();
        this._euler = new THREE.Euler();
        this._col = new THREE.Color();
        this._axisY = new THREE.Vector3(0, 1, 0);

        this._buildMeshes();
    }

    _buildMeshes() {
        const box = new THREE.BoxGeometry(1, 1, 1);
        const wingMat = new THREE.MeshStandardMaterial({
            roughness: 0.42,
            metalness: 0.25,
            emissive: 0x3b2408,
            emissiveIntensity: 0.35,
        });
        this.wingMesh = new THREE.InstancedMesh(box, wingMat, MAX_COURIERS * 2);
        this.wingMesh.frustumCulled = false;

        const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
        const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffe999 });
        this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
        this.sparkMesh.frustumCulled = false;

        const c = new THREE.Color(0xffd778);
        for (let i = 0; i < MAX_COURIERS * 2; i++) {
            this.wingMesh.setMatrixAt(i, this._hidden);
            this.wingMesh.setColorAt(i, c);
        }
        for (let i = 0; i < MAX_SPARKS; i++) this.sparkMesh.setMatrixAt(i, this._hidden);

        this.scene.add(this.wingMesh, this.sparkMesh);
    }

    registerRelayPortal(tower) {
        if (!this.relayPortals.includes(tower)) this.relayPortals.push(tower);
    }

    unregisterRelayPortal(tower) {
        const i = this.relayPortals.indexOf(tower);
        if (i !== -1) this.relayPortals.splice(i, 1);
    }

    /**
     * Launches a glowing Story Book from a defeated monster straight to a shelf slot on The Great Book!
     */
    sendStoryDropToShelf(fromX, fromY, fromZ, story) {
        if (this.couriers.length >= MAX_COURIERS) return;
        const slot = this.world.reserveStoryShelfSlot(story);
        const dest = slot ? slot.worldPos : this.world.getGreatBookSummitPos();
        const dist = Math.hypot(dest.x - fromX, dest.z - fromZ);
        const duration = Math.max(0.45, Math.min(1.6, dist / 14.0));
        const colorHex = new THREE.Color(story.color).getHex();

        this.couriers.push({
            kind: 'story_drop',
            shelfSlot: slot,
            colorHex,
            sx: fromX, sy: fromY + 0.6, sz: fromZ,
            tx: dest.x, ty: dest.y, tz: dest.z,
            t: 0,
            duration,
            phase: Math.random() * 6,
            sparkTimer: 0,
            returning: false,
        });
        this._emitSparks(fromX, fromY + 0.6, fromZ, 6);
    }

    /**
     * Pops a shelved Story Book right off The Great Book's shelf, flies it across the valley,
     * and fuses it into the target tower with a burst of sparkles!
     */
    sendStoryFusionToTower(story, tower, onFused) {
        const slot = this.world.takeStoryFromShelf(story.uid);
        const origin = slot ? slot.worldPos : this.world.getGreatBookSummitPos();
        const dist = Math.hypot(tower.wx - origin.x, tower.wz - origin.z);
        const duration = Math.max(0.38, Math.min(1.25, dist / 18.0));
        const colorHex = new THREE.Color(story.color).getHex();

        if (this.couriers.length >= MAX_COURIERS) {
            if (onFused) onFused();
            return;
        }

        this.couriers.push({
            kind: 'story_fuse',
            tower,
            onFused,
            colorHex,
            sx: origin.x, sy: origin.y, sz: origin.z,
            tx: tower.wx, ty: tower.wy + 2.0, tz: tower.wz,
            t: 0,
            duration,
            phase: Math.random() * 6,
            sparkTimer: 0,
            returning: false,
        });
        this._emitSparks(origin.x, origin.y, origin.z, 6);
    }

    requestReload(tower) {
        if (!tower || tower.reloadInFlight) return false;
        if (this.couriers.length >= Math.min(MAX_COURIERS, this.world.greatBook.maxCouriers)) return false;

        // Pop a random actual book right off one of The Great Book's shelves!
        const shelfSlot = this.world.borrowShelfBook();
        const origin = shelfSlot ? shelfSlot.worldPos : this.world.getGreatBookSummitPos();
        const colorHex = shelfSlot ? shelfSlot.color : 0xffd778;

        const directDist = Math.hypot(tower.wx - origin.x, tower.wz - origin.z);

        let startX = origin.x;
        let startY = origin.y;
        let startZ = origin.z;
        let bestDist = directDist;
        let usedRelay = null;

        for (const r of this.relayPortals) {
            const d = Math.hypot(tower.wx - r.wx, tower.wz - r.wz);
            if (d + 2.5 < bestDist) {
                bestDist = d;
                startX = r.wx;
                startY = r.wy + 2.1;
                startZ = r.wz;
                usedRelay = r;
            }
        }

        const baseSpeed = 10.2 * this.world.greatBook.courierSpeedMult;
        const duration = Math.max(0.30, bestDist / baseSpeed);

        tower.reloadInFlight = true;
        this.couriers.push({
            tower,
            shelfSlot,
            colorHex,
            sx: startX,
            sy: startY,
            sz: startZ,
            tx: tower.wx,
            ty: tower.wy + 2.0,
            tz: tower.wz,
            t: 0,
            duration,
            phase: Math.random() * 6,
            sparkTimer: 0,
            returning: false,
            usedRelay,
        });

        this._emitSparks(origin.x, origin.y, origin.z, 4);
        if (usedRelay) {
            usedRelay.animPhase = 1.0;
            this._emitSparks(startX, startY, startZ, 8);
        }
        return true;
    }

    _emitSparks(x, y, z, count = 1) {
        for (let i = 0; i < count; i++) {
            if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
            this.sparks.push({
                x: x + (Math.random() - 0.5) * 0.3,
                y: y + (Math.random() - 0.5) * 0.3,
                z: z + (Math.random() - 0.5) * 0.3,
                vy: 0.4 + Math.random() * 0.9,
                life: 0.42 + Math.random() * 0.25,
            });
        }
    }

    update(dt) {
        for (let i = this.couriers.length - 1; i >= 0; i--) {
            const c = this.couriers[i];
            c.phase += dt * 15;
            c.t += dt / c.duration;

            const u = Math.min(1, c.t);
            const smoothU = u * u * (3 - 2 * u);
            const arc = Math.sin(u * Math.PI) * (1.8 + Math.min(3.2, c.duration * 1.1));

            c.x = c.sx + (c.tx - c.sx) * smoothU;
            c.y = c.sy + (c.ty - c.sy) * smoothU + arc;
            c.z = c.sz + (c.tz - c.sz) * smoothU;
            c.yaw = Math.atan2(c.tx - c.sx, c.tz - c.sz);

            c.sparkTimer += dt;
            if (c.sparkTimer > 0.055) {
                c.sparkTimer = 0;
                this._emitSparks(c.x, c.y, c.z, 1);
            }

            if (c.t >= 1) {
                if (c.kind === 'story_drop') {
                    this.world.commitStoryOnShelf(c.shelfSlot, c.colorHex);
                    this._emitSparks(c.tx, c.ty, c.tz, 7);
                    this.audio.playReloadChime();
                    this.couriers.splice(i, 1);
                } else if (c.kind === 'story_fuse') {
                    this._emitSparks(c.tx, c.ty, c.tz, 12);
                    this.audio.playBuild();
                    if (c.onFused) c.onFused();
                    this.couriers.splice(i, 1);
                } else if (!c.returning) {
                    if (c.tower && !c.tower.sold) {
                        c.tower.ammo = c.tower.maxAmmo;
                        c.tower.reloadInFlight = false;
                        c.tower.reloadFlash = 1.0;
                    }
                    this._emitSparks(c.tx, c.ty, c.tz, 6);
                    this.audio.playReloadChime();

                    c.returning = true;
                    c.t = 0;
                    const tmpX = c.sx, tmpY = c.sy, tmpZ = c.sz;
                    c.sx = c.tx; c.sy = c.ty; c.sz = c.tz;
                    c.tx = tmpX; c.ty = tmpY; c.tz = tmpZ;
                    c.duration = Math.max(0.28, c.duration * 0.8);
                } else {
                    // Re-shelve the borrowed book back onto its shelf slot!
                    this.world.returnShelfBook(c.shelfSlot);
                    this.couriers.splice(i, 1);
                }
            }
        }

        for (let i = this.sparks.length - 1; i >= 0; i--) {
            const s = this.sparks[i];
            s.life -= dt;
            if (s.life <= 0) { this.sparks.splice(i, 1); continue; }
            s.y += s.vy * dt;
        }

        this._syncInstances();
    }

    _syncInstances() {
        for (let i = 0; i < MAX_COURIERS; i++) {
            if (i >= this.couriers.length) {
                this.wingMesh.setMatrixAt(i * 2, this._hidden);
                this.wingMesh.setMatrixAt(i * 2 + 1, this._hidden);
                continue;
            }
            const c = this.couriers[i];
            this._pos.set(c.x, c.y, c.z);
            this._euler.set(Math.PI * 0.45, c.yaw, 0, 'YXZ');
            this._quat.setFromEuler(this._euler);
            this._mat.compose(this._pos, this._quat, this._scale.set(1, 1, 1));
            this._col.setHex(c.colorHex);

            const flap = 0.4 + Math.sin(c.phase) * 0.65;
            for (let side = 0; side < 2; side++) {
                const sign = side === 0 ? -1 : 1;
                this._hingeQ.setFromAxisAngle(this._axisY, sign * flap);
                this._local.compose(
                    this._pos.set(sign * 0.14, 0, 0.16),
                    this._hingeQ,
                    this._scale.set(0.08, 0.44, 0.34)
                );
                this._worldM.multiplyMatrices(this._mat, this._local);
                this.wingMesh.setMatrixAt(i * 2 + side, this._worldM);
                this.wingMesh.setColorAt(i * 2 + side, this._col);
            }
        }
        this.wingMesh.instanceMatrix.needsUpdate = true;
        if (this.wingMesh.instanceColor) this.wingMesh.instanceColor.needsUpdate = true;

        for (let i = 0; i < MAX_SPARKS; i++) {
            if (i >= this.sparks.length) {
                this.sparkMesh.setMatrixAt(i, this._hidden);
                continue;
            }
            const s = this.sparks[i];
            const sc = Math.min(1, s.life * 2.4);
            this._mat.compose(this._pos.set(s.x, s.y, s.z), this._quat.identity(), this._scale.set(sc, sc, sc));
            this.sparkMesh.setMatrixAt(i, this._mat);
        }
        this.sparkMesh.instanceMatrix.needsUpdate = true;
    }
}
