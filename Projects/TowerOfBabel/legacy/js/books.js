/**
 * books.js — Physical Monster Books with 2x Long Heavy Darts (Balance/Toppling),
 *            Falling-Star Spawns, Biome Effects, Crater Pops & Abyssal Ring-Out
 */
import * as THREE from 'three';
import { CELL_LAVA, BIOMES } from './world.js';
import { createBookmarkGeometry } from './towers.js';

export const BOOK_TYPES = {
    crimson: {
        id: 'crimson',
        name: 'Crimson Grimoire',
        color: 0xd93f38,
        hp: 42,
        speed: 3.4,
        mass: 0.75,
        radius: 0.42,
        scale: [0.52, 0.74, 0.24],
        reward: 9,
        damage: 1,
        flying: false,
        amphibious: false,
        splits: false,
        crushesTerrain: false,
    },
    cobalt: {
        id: 'cobalt',
        name: 'Cobalt Tome',
        color: 0x386ec2,
        hp: 165,
        speed: 1.75,
        mass: 3.4,
        radius: 0.62,
        scale: [0.76, 1.02, 0.44],
        reward: 18,
        damage: 2,
        flying: false,
        amphibious: false,
        splits: false,
        crushesTerrain: false,
    },
    emerald: {
        id: 'emerald',
        name: 'Emerald Folio',
        color: 0x33ad6c,
        hp: 76,
        speed: 2.75,
        mass: 1.15,
        radius: 0.48,
        scale: [0.62, 0.82, 0.28],
        reward: 13,
        damage: 1,
        flying: false,
        amphibious: true,
        splits: false,
        crushesTerrain: false,
    },
    violet: {
        id: 'violet',
        name: 'Violet Codex',
        color: 0x8c4be0,
        hp: 68,
        speed: 2.85,
        mass: 0.9,
        radius: 0.50,
        scale: [0.66, 0.80, 0.22],
        reward: 15,
        damage: 1,
        flying: true,
        amphibious: false,
        splits: false,
        crushesTerrain: false,
    },
    amber: {
        id: 'amber',
        name: 'Amber Almanac',
        color: 0xe8982c,
        hp: 88,
        speed: 2.35,
        mass: 1.35,
        radius: 0.52,
        scale: [0.66, 0.84, 0.32],
        reward: 14,
        damage: 1,
        flying: false,
        amphibious: false,
        splits: true,
        crushesTerrain: false,
    },
    chapbook: {
        id: 'chapbook',
        name: 'Mini Chapbook',
        color: 0xf7be4a,
        hp: 24,
        speed: 3.7,
        mass: 0.45,
        radius: 0.30,
        scale: [0.36, 0.48, 0.16],
        reward: 4,
        damage: 1,
        flying: false,
        amphibious: false,
        splits: false,
        crushesTerrain: false,
    },
    obsidian: {
        id: 'obsidian',
        name: 'Obsidian Lexicon',
        color: 0x2c2530,
        hp: 780,
        speed: 1.25,
        mass: 9.0,
        radius: 0.98,
        scale: [1.18, 1.56, 0.68],
        reward: 85,
        damage: 5,
        flying: false,
        amphibious: false,
        splits: false,
        crushesTerrain: true,
    },
};

const MAX_BOOKS = 420;
const MAX_PAGES = 260;
const MAX_STUCK_DARTS = 420;
const MAX_STARS = 48;

const COL_HIT_FLASH = new THREE.Color(0xffffff);
const COL_BURN = new THREE.Color(0xff7722);
const COL_GLUE = new THREE.Color(0xd9e07e);
const COL_WET = new THREE.Color(0x4aa3e8);

export class BookSwarm {
    constructor(scene, world, water, audio, callbacks) {
        this.scene = scene;
        this.world = world;
        this.water = water;
        this.audio = audio;
        this.onHeartHit = callbacks.onHeartHit || (() => {});
        this.onBookKilled = callbacks.onBookKilled || (() => {});
        this.onPopup = callbacks.onPopup || (() => {});
        this.onShake = callbacks.onShake || (() => {});

        this.books = [];
        this.stars = [];
        this.nextId = 1;
        this.grid = new Map();
        this.hashSize = 1.4;
        this.particleScale = 1.0;

        this._mat = new THREE.Matrix4();
        this._local = new THREE.Matrix4();
        this._worldM = new THREE.Matrix4();
        this._pos = new THREE.Vector3();
        this._quat = new THREE.Quaternion();
        this._hingeQ = new THREE.Quaternion();
        this._scale = new THREE.Vector3();
        this._euler = new THREE.Euler();
        this._col = new THREE.Color();
        this._hidden = new THREE.Matrix4().makeScale(0, 0, 0);
        this._axisY = new THREE.Vector3(0, 1, 0);

        this._buildInstancedMeshes();
        this._buildPageParticles();
        this._buildStuckDartsMesh();
        this._buildFallingStarsMesh();
    }

    _buildInstancedMeshes() {
        const boxGeo = new THREE.BoxGeometry(1, 1, 1);

        const coverMat = new THREE.MeshStandardMaterial({
            roughness: 0.58,
            metalness: 0.14,
            flatShading: true,
        });
        this.coverMesh = new THREE.InstancedMesh(boxGeo, coverMat, MAX_BOOKS * 2);
        this.coverMesh.castShadow = true;
        this.coverMesh.receiveShadow = true;
        this.coverMesh.frustumCulled = false;

        const pageMat = new THREE.MeshStandardMaterial({
            color: 0xf7ecd2,
            roughness: 0.85,
            metalness: 0.02,
            flatShading: true,
        });
        this.pageBlockMesh = new THREE.InstancedMesh(boxGeo, pageMat, MAX_BOOKS);
        this.pageBlockMesh.frustumCulled = false;

        const c = new THREE.Color(1, 1, 1);
        for (let i = 0; i < MAX_BOOKS * 2; i++) {
            this.coverMesh.setMatrixAt(i, this._hidden);
            this.coverMesh.setColorAt(i, c);
        }
        for (let i = 0; i < MAX_BOOKS; i++) {
            this.pageBlockMesh.setMatrixAt(i, this._hidden);
            this.pageBlockMesh.setColorAt(i, c);
        }
        this.scene.add(this.coverMesh, this.pageBlockMesh);
    }

    _buildPageParticles() {
        const geo = new THREE.PlaneGeometry(0.28, 0.36);
        const mat = new THREE.MeshBasicMaterial({ color: 0xfbf2da, side: THREE.DoubleSide });
        this.pageMesh = new THREE.InstancedMesh(geo, mat, MAX_PAGES);
        this.pageMesh.frustumCulled = false;
        this.pages = [];
        for (let i = 0; i < MAX_PAGES; i++) this.pageMesh.setMatrixAt(i, this._hidden);
        this.scene.add(this.pageMesh);
    }

    _buildStuckDartsMesh() {
        // Sharp, flat swallowtail ribbon brass bookmarks embedded in struck books!
        const geo = createBookmarkGeometry();
        const mat = new THREE.MeshStandardMaterial({
            color: 0xf0be54,
            metalness: 0.68,
            roughness: 0.25,
        });
        this.stuckDartMesh = new THREE.InstancedMesh(geo, mat, MAX_STUCK_DARTS);
        this.stuckDartMesh.frustumCulled = false;
        for (let i = 0; i < MAX_STUCK_DARTS; i++) this.stuckDartMesh.setMatrixAt(i, this._hidden);
        this.scene.add(this.stuckDartMesh);
    }

    _buildFallingStarsMesh() {
        const geo = new THREE.OctahedronGeometry(0.28, 0);
        const mat = new THREE.MeshBasicMaterial({ color: 0xffe89e });
        this.starMesh = new THREE.InstancedMesh(geo, mat, MAX_STARS);
        this.starMesh.frustumCulled = false;
        for (let i = 0; i < MAX_STARS; i++) this.starMesh.setMatrixAt(i, this._hidden);
        this.scene.add(this.starMesh);
    }

    /**
     * Launches a falling star from a randomized sky direction along a curved Bezier path
     * that explicitly dodges around The Great Book tower before plunging into the portal!
     */
    queuePortalSpawn(typeId, portal, hpMult = 1.0) {
        if (!portal) return;
        if (this.stars.length >= MAX_STARS) {
            this.spawn(typeId, portal.spawnX, portal.spawnZ, hpMult);
            return;
        }
        this.audio.playStarFall();

        // Pick a random sky azimuth biased outward from the Great Book (0,0)
        const outAngle = Math.atan2(portal.wz, portal.wx) + (Math.random() - 0.5) * 2.2;
        const startRad = 14 + Math.random() * 14;
        const sx = portal.wx + Math.cos(outAngle) * startRad;
        const sz = portal.wz + Math.sin(outAngle) * startRad;
        const sy = portal.wy + 20 + Math.random() * 7;

        // Curved midpoint dodging cleanly around The Great Book at (0,0)
        let cx = (sx + portal.wx) * 0.5 + (Math.random() - 0.5) * 9;
        let cz = (sz + portal.wz) * 0.5 + (Math.random() - 0.5) * 9;
        const cDist = Math.hypot(cx, cz);
        if (cDist < 9.5) {
            const pushAng = cDist > 0.1 ? Math.atan2(cz, cx) : outAngle;
            cx = Math.cos(pushAng) * 10.5;
            cz = Math.sin(pushAng) * 10.5;
        }
        const cy = portal.wy + 11 + Math.random() * 4;

        this.stars.push({
            typeId,
            portal,
            hpMult,
            sx, sy, sz,
            cx, cy, cz,
            tx: portal.wx,
            ty: portal.wy + 1.3,
            tz: portal.wz,
            t: 0,
            duration: 0.48 + Math.random() * 0.16,
        });
    }

    spawn(typeId, wx, wz, hpMult = 1.0) {
        if (this.books.length >= MAX_BOOKS) return null;
        const spec = BOOK_TYPES[typeId] || BOOK_TYPES.crimson;
        const groundY = this.world.getHeightAt(wx, wz);
        const y = spec.flying ? groundY + 2.45 : groundY + spec.scale[1] * 0.5 + 0.12;

        const book = {
            id: this.nextId++,
            spec,
            x: wx + (Math.random() - 0.5) * 0.45,
            y,
            z: wz + (Math.random() - 0.5) * 0.45,
            vx: 0,
            vy: 0,
            vz: 0,
            yaw: Math.random() * Math.PI * 2,
            pitch: 0,
            roll: 0,
            spinX: 0,
            spinZ: 0,
            // Off-center dart weight & balance tilt!
            dartWeight: 0,
            balancePitch: 0,
            balanceRoll: 0,
            hp: spec.hp * hpMult,
            maxHp: spec.hp * hpMult,
            hpMult,
            phase: Math.random() * Math.PI * 2,
            spawnAnim: 1.0,
            squash: 0,
            airborne: false,
            falling: false,
            wetTimer: 0,
            burnTimer: 0,
            burnDps: 0,
            glueTimer: 0,
            hitFlash: 0,
            stepTimer: 0,
            stuckDarts: [],
            dead: false,
        };
        this.books.push(book);
        return book;
    }

    /**
     * Embeds a 2x-long heavy brass dart into the book and tips its balance off-center!
     */
    attachDart(book, worldYaw, weightMult = 1.0) {
        if (!book || book.dead) return;
        const [sx, sy, sz] = book.spec.scale;
        const localYaw = worldYaw - book.yaw;
        const side = Math.sin(localYaw) >= 0 ? 1 : -1;
        const front = Math.cos(localYaw) >= 0 ? 1 : -1;

        if (book.stuckDarts.length < 8) {
            book.stuckDarts.push({
                ox: side * (0.12 + Math.random() * sx * 0.35),
                oy: (Math.random() - 0.25) * sy * 0.55,
                oz: front * (0.08 + Math.random() * sz * 0.3),
                yaw: localYaw + (Math.random() - 0.5) * 0.25,
                pitch: (Math.random() - 0.5) * 0.4,
            });
        }

        // Heavy dart torque tips the book off-balance & weighs it down!
        const torque = (0.34 * weightMult) / Math.max(0.6, book.spec.mass);
        book.dartWeight += 0.35 * weightMult;
        book.balanceRoll = THREE.MathUtils.clamp(book.balanceRoll + side * torque, -1.25, 1.25);
        book.balancePitch = THREE.MathUtils.clamp(book.balancePitch + front * torque * 0.75, -1.1, 1.1);
    }

    /**
     * Elastic crater pop launches books inside the crater skyward!
     */
    launchFromCrater(wx, wz, radius) {
        for (const b of this.books) {
            if (b.dead || b.falling || b.spec.flying) continue;
            const dx = b.x - wx;
            const dz = b.z - wz;
            const dist = Math.hypot(dx, dz);
            if (dist > radius + 0.8) continue;
            const invMass = 1 / b.spec.mass;
            const dirX = dist > 0.05 ? dx / dist : (Math.random() - 0.5);
            const dirZ = dist > 0.05 ? dz / dist : (Math.random() - 0.5);
            b.vx += dirX * 5.2 * invMass;
            b.vy += 8.2 * invMass;
            b.vz += dirZ * 5.2 * invMass;
            b.airborne = true;
            b.spinX = (Math.random() - 0.5) * 12;
            b.spinZ = (Math.random() - 0.5) * 12;
        }
    }

    spawnPageBurst(wx, wy, wz, count = 6) {
        const n = Math.max(1, Math.round(count * this.particleScale));
        for (let i = 0; i < n; i++) {
            if (this.pages.length >= MAX_PAGES) this.pages.shift();
            const ang = Math.random() * Math.PI * 2;
            const spd = 1.6 + Math.random() * 4.0;
            this.pages.push({
                x: wx, y: wy + 0.3, z: wz,
                vx: Math.cos(ang) * spd,
                vy: 2.8 + Math.random() * 3.8,
                vz: Math.sin(ang) * spd,
                rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
                life: 0.9 + Math.random() * 0.7,
            });
        }
    }

    applyDamage(book, dmg, impulseX = 0, impulseY = 0, impulseZ = 0) {
        if (book.dead) return;
        book.hp -= dmg;
        book.hitFlash = 0.14;
        book.squash = Math.min(1.0, book.squash + 0.65);

        if (dmg >= 14 && Math.random() < 0.45) {
            this.spawnPageBurst(book.x, book.y, book.z, 1);
        }

        const invMass = 1 / book.spec.mass;
        if (impulseX || impulseY || impulseZ) {
            book.vx += impulseX * invMass;
            book.vy += impulseY * invMass;
            book.vz += impulseZ * invMass;
            if (impulseY * invMass > 1.3 && !book.spec.flying) {
                book.airborne = true;
                book.spinX = (Math.random() - 0.5) * 10;
                book.spinZ = (Math.random() - 0.5) * 10;
            }
        }

        if (book.hp <= 0) this._killBook(book, false);
    }

    _killBook(book, isRingOut = false) {
        if (book.dead) return;
        book.dead = true;
        if (isRingOut) {
            this.audio.playRingOut();
            this.onPopup(book.x, Math.max(-2, book.y + 4), book.z, `RING OUT! +${book.spec.reward}🔖`, '#7ee8ff');
        } else {
            this.audio.playBookDefeat();
            this.spawnPageBurst(book.x, book.y, book.z, book.spec.id === 'obsidian' ? 20 : 6);
            this.onPopup(book.x, book.y + 0.8, book.z, `+${book.spec.reward}🔖`, '#f2cf83');
        }
        this.onBookKilled(book);

        if (!isRingOut && book.spec.splits) {
            for (let k = 0; k < 3; k++) {
                const ang = (k / 3) * Math.PI * 2 + Math.random() * 0.5;
                const child = this.spawn('chapbook', book.x + Math.cos(ang) * 0.35, book.z + Math.sin(ang) * 0.35, book.hpMult);
                if (child) {
                    child.vx = Math.cos(ang) * 3.6;
                    child.vy = 3.4;
                    child.vz = Math.sin(ang) * 3.6;
                    child.airborne = true;
                }
            }
        }
    }

    _hashKey(cx, cz) { return (cx + 5000) * 10000 + (cz + 5000); }

    _resolveCollisions() {
        this.grid.clear();
        const hs = this.hashSize;

        for (let i = 0; i < this.books.length; i++) {
            const b = this.books[i];
            if (b.dead || b.falling) continue;
            const key = this._hashKey(Math.floor(b.x / hs), Math.floor(b.z / hs));
            let bucket = this.grid.get(key);
            if (!bucket) { bucket = []; this.grid.set(key, bucket); }
            bucket.push(b);
        }

        for (let i = 0; i < this.books.length; i++) {
            const a = this.books[i];
            if (a.dead || a.falling) continue;
            const cx = Math.floor(a.x / hs);
            const cz = Math.floor(a.z / hs);

            for (let oz = -1; oz <= 1; oz++) {
                for (let ox = -1; ox <= 1; ox++) {
                    const bucket = this.grid.get(this._hashKey(cx + ox, cz + oz));
                    if (!bucket) continue;

                    for (let j = 0; j < bucket.length; j++) {
                        const b = bucket[j];
                        if (b.id <= a.id || b.dead || b.falling) continue;
                        if (a.spec.flying !== b.spec.flying) continue;

                        const dx = b.x - a.x;
                        const dz = b.z - a.z;
                        const minDist = a.spec.radius + b.spec.radius;
                        const d2 = dx * dx + dz * dz;
                        if (d2 >= minDist * minDist || d2 < 1e-6) continue;

                        const dist = Math.sqrt(d2);
                        const overlap = minDist - dist;
                        const nx = dx / dist;
                        const nz = dz / dist;

                        const totalMass = a.spec.mass + b.spec.mass;
                        const ratioA = b.spec.mass / totalMass;
                        const ratioB = a.spec.mass / totalMass;

                        const push = overlap * 0.72;
                        a.x -= nx * push * ratioA;
                        a.z -= nz * push * ratioA;
                        b.x += nx * push * ratioB;
                        b.z += nz * push * ratioB;

                        const rvx = b.vx - a.vx;
                        const rvz = b.vz - a.vz;
                        const velAlong = rvx * nx + rvz * nz;
                        if (velAlong < 0) {
                            const imp = -1.35 * velAlong;
                            a.vx -= nx * imp * ratioA;
                            a.vz -= nz * imp * ratioA;
                            b.vx += nx * imp * ratioB;
                            b.vz += nz * imp * ratioB;
                        }

                        if (a.glueTimer > 0 && b.glueTimer <= 0) b.glueTimer = Math.max(b.glueTimer, 0.45);
                        if (b.glueTimer > 0 && a.glueTimer <= 0) a.glueTimer = Math.max(a.glueTimer, 0.45);
                    }
                }
            }
        }
    }

    _updateStars(dt) {
        for (let i = this.stars.length - 1; i >= 0; i--) {
            const s = this.stars[i];
            s.t += dt / s.duration;
            if (s.t >= 1) {
                this.world.flashPortal(s.portal);
                const spawned = this.spawn(s.typeId, s.portal.spawnX, s.portal.spawnZ, s.hpMult);
                if (spawned) this.spawnPageBurst(s.portal.spawnX, s.portal.wy + 1.0, s.portal.spawnZ, 3);
                this.stars.splice(i, 1);
            }
        }
    }

    update(dt, time) {
        this._updateStars(dt);

        const gravity = 20.0;

        for (let i = 0; i < this.books.length; i++) {
            const b = this.books[i];
            if (b.dead) continue;

            b.phase += dt * (b.spec.flying ? 9.2 : 7.6);
            if (b.spawnAnim > 0) b.spawnAnim = Math.max(0, b.spawnAnim - dt * 4.5);
            if (b.squash > 0) b.squash = Math.max(0, b.squash - dt * 5.8);
            if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
            if (b.wetTimer > 0) b.wetTimer = Math.max(0, b.wetTimer - dt);
            if (b.glueTimer > 0) b.glueTimer = Math.max(0, b.glueTimer - dt);

            if (b.falling) {
                b.vy -= gravity * 1.15 * dt;
                b.x += b.vx * dt;
                b.y += b.vy * dt;
                b.z += b.vz * dt;
                b.pitch += b.spinX * dt;
                b.roll += b.spinZ * dt;
                if (b.y < -12.5) this._killBook(b, true);
                continue;
            }

            if (b.burnTimer > 0) {
                if (b.wetTimer > 0) b.burnTimer = 0;
                else {
                    b.burnTimer -= dt;
                    this.applyDamage(b, b.burnDps * dt);
                    if (b.dead) continue;
                }
            }

            // Biome effects under book (Lava ignites! Ruins speed-curse!)
            const cell = this.world.getCellAtWorld(b.x, b.z);
            const biome = cell ? (BIOMES[cell.biome] || BIOMES.plains) : BIOMES.plains;
            if (!b.spec.flying && cell && cell.type === CELL_LAVA) {
                b.burnTimer = Math.max(b.burnTimer, 2.2);
                b.burnDps = Math.max(b.burnDps, 12);
            }

            const flow = this.world.sampleFlow(b.x, b.z);
            let steerX = flow.dx;
            let steerZ = flow.dz;

            if (b.spec.flying) {
                const dx = this.world.heartX - b.x;
                const dz = this.world.heartZ - b.z;
                const d = Math.hypot(dx, dz) || 1;
                steerX = dx / d;
                steerZ = dz / d;
            }

            // Heavy embedded darts weigh books down & wobble them off-balance!
            const dartDrag = Math.max(0.32, 1.0 - b.dartWeight * 0.22);
            let speedMult = biome.bookSpeedMult * dartDrag;
            if (b.glueTimer > 0) speedMult *= 0.36;
            if (b.burnTimer > 0) speedMult *= 1.16;

            const wSample = this.water.sampleWater(b.x, b.z);
            if (!b.spec.flying && wSample.depth > 0.04) {
                b.wetTimer = Math.max(b.wetTimer, 1.5);
                if (b.spec.amphibious) speedMult *= 1.28;
                else {
                    speedMult *= 0.62;
                    const waterForce = (1.6 / b.spec.mass) * Math.min(1.2, wSample.depth * 2.5);
                    b.vx += wSample.vx * waterForce * dt;
                    b.vz += wSample.vz * waterForce * dt;
                }
            }

            // Off-balance drift when heavily loaded with darts!
            if (Math.abs(b.balanceRoll) > 0.35 && !b.spec.flying) {
                const driftX = Math.cos(b.yaw) * b.balanceRoll * 0.9;
                const driftZ = -Math.sin(b.yaw) * b.balanceRoll * 0.9;
                b.vx += driftX * dt;
                b.vz += driftZ * dt;
            }

            const targetSpeed = b.spec.speed * speedMult;
            const accel = b.airborne ? 1.6 : 7.5;
            b.vx += (steerX * targetSpeed - b.vx) * Math.min(1, accel * dt);
            b.vz += (steerZ * targetSpeed - b.vz) * Math.min(1, accel * dt);

            if (!b.spec.flying && !b.airborne) {
                const slope = this.world.getSlopeAt(b.x, b.z);
                b.vx -= slope.dx * 3.8 * dt;
                b.vz -= slope.dz * 3.8 * dt;
            }

            b.x += b.vx * dt;
            b.z += b.vz * dt;

            if (!b.spec.flying && !this.world.isPointOnIsland(b.x, b.z)) {
                b.falling = true;
                b.spinX = (Math.random() - 0.5) * 14;
                b.spinZ = (Math.random() - 0.5) * 14;
                this.spawnPageBurst(b.x, b.y, b.z, 4);
                continue;
            }

            const groundY = this.world.getHeightAt(b.x, b.z);
            const halfH = b.spec.scale[1] * 0.5;

            if (b.spec.flying) {
                const desiredY = groundY + 2.45 + Math.sin(b.phase * 0.6) * 0.25;
                b.y += (desiredY - b.y) * Math.min(1, 5 * dt);
                b.vy *= 0.85;
            } else {
                b.vy -= gravity * dt;
                b.y += b.vy * dt;
                if (b.y <= groundY + halfH) {
                    if (b.vy < -5.5) {
                        b.vy = -b.vy * 0.28;
                        b.y = groundY + halfH;
                        b.squash = 0.7;
                        this.spawnPageBurst(b.x, b.y, b.z, 2);
                    } else {
                        b.y = groundY + halfH;
                        b.vy = 0;
                        b.airborne = false;
                    }
                    b.pitch *= 0.72;
                    b.roll *= 0.72;
                    b.spinX *= 0.7;
                    b.spinZ *= 0.7;
                } else {
                    b.pitch += b.spinX * dt;
                    b.roll += b.spinZ * dt;
                }
            }

            if (b.spec.crushesTerrain && !b.airborne) {
                b.stepTimer += dt;
                if (b.stepTimer > 0.85) {
                    b.stepTimer = 0;
                    this.world.deformTerrain(b.x, b.z, 1.8, -0.14, 0.25, true);
                    this.onShake(0.14);
                }
            }

            const horizSpd = Math.hypot(b.vx, b.vz);
            if (horizSpd > 0.25) {
                const targetYaw = Math.atan2(b.vx, b.vz);
                let diff = targetYaw - b.yaw;
                while (diff > Math.PI) diff -= Math.PI * 2;
                while (diff < -Math.PI) diff += Math.PI * 2;
                b.yaw += diff * Math.min(1, 8 * dt);
            }

            if (Math.hypot(b.x - this.world.heartX, b.z - this.world.heartZ) < 3.4) {
                b.dead = true;
                this.audio.playHeartHit();
                this.onShake(0.45);
                this.spawnPageBurst(this.world.heartX, this.world.greatBook.summitY, this.world.heartZ, 14);
                this.onPopup(this.world.heartX, this.world.greatBook.summitY + 1.2, this.world.heartZ, `-${b.spec.damage} PAGE${b.spec.damage > 1 ? 'S' : ''}`, '#ff6b6b');
                this.onHeartHit(b.spec.damage);
            }
        }

        this._resolveCollisions();

        if (this.books.length > 0) {
            let write = 0;
            for (let i = 0; i < this.books.length; i++) {
                if (!this.books[i].dead) this.books[write++] = this.books[i];
            }
            this.books.length = write;
        }

        this._updatePageParticles(dt);
        this._syncInstances(time);
    }

    _updatePageParticles(dt) {
        for (let i = this.pages.length - 1; i >= 0; i--) {
            const p = this.pages[i];
            p.life -= dt;
            if (p.life <= 0) { this.pages.splice(i, 1); continue; }
            p.vy -= 5.5 * dt;
            p.vx *= 0.96;
            p.vz *= 0.96;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            p.rx += 5.0 * dt;
            p.ry += 4.2 * dt;
            p.rz += 3.1 * dt;
        }
    }

    _syncInstances(time) {
        const count = this.books.length;
        let dartCursor = 0;

        for (let i = 0; i < MAX_BOOKS; i++) {
            if (i >= count) {
                this.coverMesh.setMatrixAt(i * 2, this._hidden);
                this.coverMesh.setMatrixAt(i * 2 + 1, this._hidden);
                this.pageBlockMesh.setMatrixAt(i, this._hidden);
                continue;
            }

            const b = this.books[i];
            const [sx, sy, sz] = b.spec.scale;
            const hop = (!b.airborne && !b.falling && !b.spec.flying) ? Math.abs(Math.sin(b.phase)) * 0.15 : 0;

            const spawnScale = 1 - b.spawnAnim * 0.85;
            const sqY = Math.max(0.55, 1 - b.squash * 0.32) * spawnScale;
            const sqXZ = (1 + b.squash * 0.28) * spawnScale;
            const wobble = b.dartWeight > 0 ? Math.sin(b.phase * 1.4) * Math.min(0.32, b.dartWeight * 0.12) : 0;

            this._pos.set(b.x, b.y + hop, b.z);
            this._euler.set(
                (b.spec.flying ? Math.PI * 0.45 : b.pitch + Math.sin(b.phase) * 0.10 - b.squash * 0.28) + b.balancePitch,
                b.yaw,
                b.roll + Math.cos(b.phase * 0.5) * 0.08 + b.balanceRoll + wobble,
                'YXZ'
            );
            this._quat.setFromEuler(this._euler);
            this._mat.compose(this._pos, this._quat, this._scale.set(sqXZ, sqY, sqXZ));

            const openAngle = b.spec.flying
                ? 0.45 + Math.sin(b.phase * 1.15) * 0.65
                : 0.22 + Math.abs(Math.sin(b.phase * 0.5)) * 0.28;

            for (let side = 0; side < 2; side++) {
                const sign = side === 0 ? -1 : 1;
                this._hingeQ.setFromAxisAngle(this._axisY, sign * openAngle);
                this._local.compose(
                    this._pos.set(sign * sz * 0.34, 0, sx * 0.28),
                    this._hingeQ,
                    this._scale.set(sz * 0.36, sy, sx)
                );
                this._worldM.multiplyMatrices(this._mat, this._local);
                this.coverMesh.setMatrixAt(i * 2 + side, this._worldM);

                this._col.setHex(b.spec.color);
                if (b.hitFlash > 0) this._col.lerp(COL_HIT_FLASH, 0.78);
                else if (b.burnTimer > 0) this._col.lerp(COL_BURN, 0.55 + Math.sin(time * 24) * 0.2);
                else if (b.glueTimer > 0) this._col.lerp(COL_GLUE, 0.45);
                else if (b.wetTimer > 0) this._col.lerp(COL_WET, 0.35);

                this.coverMesh.setColorAt(i * 2 + side, this._col);
            }

            this._local.compose(
                this._pos.set(0, 0, sx * 0.14),
                this._hingeQ.identity(),
                this._scale.set(sz * 0.52, sy * 0.90, sx * 0.88)
            );
            this._worldM.multiplyMatrices(this._mat, this._local);
            this.pageBlockMesh.setMatrixAt(i, this._worldM);

            // Render 2x long heavy stuck darts!
            for (let d = 0; d < b.stuckDarts.length && dartCursor < MAX_STUCK_DARTS; d++) {
                const sd = b.stuckDarts[d];
                this._euler.set(sd.pitch, sd.yaw, 0, 'YXZ');
                this._hingeQ.setFromEuler(this._euler);
                this._local.compose(
                    this._pos.set(sd.ox, sd.oy, sd.oz),
                    this._hingeQ,
                    this._scale.set(1, 1, 1)
                );
                this._worldM.multiplyMatrices(this._mat, this._local);
                this.stuckDartMesh.setMatrixAt(dartCursor++, this._worldM);
            }
        }

        for (let i = dartCursor; i < MAX_STUCK_DARTS; i++) this.stuckDartMesh.setMatrixAt(i, this._hidden);

        this.coverMesh.instanceMatrix.needsUpdate = true;
        if (this.coverMesh.instanceColor) this.coverMesh.instanceColor.needsUpdate = true;
        this.pageBlockMesh.instanceMatrix.needsUpdate = true;
        this.stuckDartMesh.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < MAX_STARS; i++) {
            if (i >= this.stars.length) {
                this.starMesh.setMatrixAt(i, this._hidden);
                continue;
            }
            const s = this.stars[i];
            // Quadratic Bezier curved dive dodging around The Great Book!
            const u = s.t * s.t;
            const inv = 1 - u;
            const x = inv * inv * s.sx + 2 * inv * u * s.cx + u * u * s.tx;
            const y = inv * inv * s.sy + 2 * inv * u * s.cy + u * u * s.ty;
            const z = inv * inv * s.sz + 2 * inv * u * s.cz + u * u * s.tz;
            this._pos.set(x, y, z);
            this._euler.set(time * 9, time * 7, 0);
            this._quat.setFromEuler(this._euler);
            this._mat.compose(this._pos, this._quat, this._scale.set(0.62, 2.2, 0.62));
            this.starMesh.setMatrixAt(i, this._mat);
        }
        this.starMesh.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < MAX_PAGES; i++) {
            if (i >= this.pages.length) {
                this.pageMesh.setMatrixAt(i, this._hidden);
                continue;
            }
            const p = this.pages[i];
            const sc = Math.min(1, p.life * 1.4);
            this._euler.set(p.rx, p.ry, p.rz);
            this._quat.setFromEuler(this._euler);
            this._mat.compose(this._pos.set(p.x, p.y, p.z), this._quat, this._scale.set(sc, sc, sc));
            this.pageMesh.setMatrixAt(i, this._mat);
        }
        this.pageMesh.instanceMatrix.needsUpdate = true;
    }
}
