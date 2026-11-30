/**
 * towers.js — Lesser Great Book Towers (3-Slot Story Programming), 2x Heavy Darts & Biome Bonuses
 *
 * - Replaces linear level upgrades with 3 Story Page Slots per tower (compiled via stories.js)
 * - Supports Swelling Fireball Darts, Twin-Split Volleys, Heavy Lead Balance Darts,
 *   Water-Splashing Strikes, Glue Strikes, Upward Ring-Out Launches, and Anti-Air Grants
 * - Biome modifiers: Ruins (+25% fire rate), Lava (+30% fire/explosive DMG, +15% build cost)
 */
import * as THREE from 'three';
import { compileTowerStories } from './stories.js';

export const TARGET_MODES = ['First', 'Strongest', 'Closest', 'Clumped'];

export const TOWER_SPECS = {
    catalog: {
        id: 'catalog',
        name: 'Bookmark Tower',
        icon: '🔖',
        role: 'Spin Bookmarks',
        cost: 60,
        range: 10.2,
        damage: 26,
        fireRate: 1.55,
        knockback: 2.6,
        maxAmmo: 10,
        antiAir: true,
        isRelay: false,
        color: 0xc9924d,
        desc: 'Launches spinning weighted bookmarks that embed into monster books and tip them off balance.',
    },
    bookshelf: {
        id: 'bookshelf',
        name: 'Oak Bookshelf',
        icon: '📚',
        role: 'Knockback Ram',
        cost: 80,
        range: 5.8,
        damage: 22,
        fireRate: 0.78,
        knockback: 13.0,
        maxAmmo: 6,
        antiAir: false,
        isRelay: false,
        color: 0x875432,
        desc: 'Spring-loaded oak shelf blasts packs backward — hurl books off cliffs for Ring-Outs!',
    },
    press: {
        id: 'press',
        name: 'Bookbinder Press',
        icon: '🗜️',
        role: 'Elastic Slam',
        cost: 115,
        range: 5.2,
        damage: 62,
        fireRate: 0.46,
        knockback: 8.0,
        maxAmmo: 5,
        antiAir: false,
        isRelay: false,
        color: 0x6b625f,
        desc: 'Slams a temporary crater that springs back after 2.2s, splashing trapped water & launching books!',
    },
    inkwell: {
        id: 'inkwell',
        name: 'Inkwell Siphon',
        icon: '🌊',
        role: 'Water Torrent',
        cost: 90,
        range: 6.8,
        damage: 14,
        fireRate: 1.18,
        knockback: 6.0,
        maxAmmo: 8,
        antiAir: false,
        isRelay: false,
        color: 0x3b84bf,
        desc: 'Pumps real flowing water onto the valley, soaking books and sweeping them downhill.',
    },
    lamp: {
        id: 'lamp',
        name: 'Brass Lamp',
        icon: '🔦',
        role: 'Focus Beam',
        cost: 105,
        range: 7.8,
        damage: 36,
        fireRate: 1.0,
        knockback: 0.4,
        maxAmmo: 10,
        antiAir: true,
        isRelay: false,
        color: 0xe6b65c,
        desc: 'Continuous magnifying beam ignites dry books. Empowered +30% in Lava Caldera.',
    },
    glue: {
        id: 'glue',
        name: 'Glue Vat',
        icon: '🍯',
        role: 'Binding AoE',
        cost: 85,
        range: 7.4,
        damage: 16,
        fireRate: 0.66,
        knockback: 1.5,
        maxAmmo: 6,
        antiAir: false,
        isRelay: false,
        color: 0xd4c358,
        desc: 'Lobs sticky bookbinder paste that glues neighboring books into slow, tangled clumps.',
    },
    relay: {
        id: 'relay',
        name: 'Relay Portal',
        icon: '🌀',
        role: 'Courier Warp',
        cost: 130,
        range: 9.0,
        damage: 0,
        fireRate: 0,
        knockback: 0,
        maxAmmo: 0,
        antiAir: false,
        isRelay: true,
        unlockTier: 2,
        color: 0xb16ef2,
        desc: 'Unlocks at Great Book Story 2. Shelf books warp here instantly to reload distant towers!',
    },
};

export const TOWER_ORDER = ['catalog', 'bookshelf', 'press', 'inkwell', 'lamp', 'glue', 'relay'];

export function computeHeightBoost(tier) {
    const t = Math.max(0, tier);
    return {
        tier: t,
        rangeMult: 1 + t * 0.12,
        dmgMult: 1 + t * 0.15,
        kbMult: 1 + t * 0.10,
    };
}

export function computeTowerStats(spec, tier, biome, storySlots) {
    const boost = computeHeightBoost(tier);
    const compiled = compileTowerStories(storySlots);
    const isFireish = spec.id === 'lamp' || compiled.ignite || compiled.swellExplode;
    const biomeDmg = isFireish ? biome.fireDmgMult : 1.0;

    const maxAmmo = spec.isRelay
        ? 0
        : (compiled.forceMag !== null ? Math.max(1, compiled.forceMag) : Math.max(1, spec.maxAmmo + compiled.ammoDelta));

    return {
        boost,
        compiled,
        damage: spec.damage * boost.dmgMult * compiled.dmgMult * biomeDmg,
        range: spec.range * boost.rangeMult * compiled.rangeMult,
        fireRate: Math.max(0.18, spec.fireRate * compiled.rateMult * biome.towerRateMult),
        knockback: spec.knockback * boost.kbMult * compiled.kbMult,
        maxAmmo,
        antiAir: spec.antiAir || compiled.grantAntiAir,
    };
}

/**
 * Sharp, flat swallowtail ribbon Bookmark geometry:
 * Pointed blade tip in front, crisp V-notch swallowtail in back, razor-thin flat profile.
 */
export function createBookmarkGeometry() {
    const s = new THREE.Shape();
    s.moveTo(0, 0.64);       // Sharp front spear tip
    s.lineTo(0.16, 0.36);    // Right shoulder
    s.lineTo(0.14, -0.62);   // Right tail point
    s.lineTo(0, -0.38);      // Crisp swallowtail V-notch
    s.lineTo(-0.14, -0.62);  // Left tail point
    s.lineTo(-0.16, 0.36);   // Left shoulder
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    geo.center();
    return geo;
}

export class TowerManager {
    constructor(scene, world, water, swarm, couriers, audio, callbacks = {}) {
        this.scene = scene;
        this.world = world;
        this.water = water;
        this.swarm = swarm;
        this.couriers = couriers;
        this.audio = audio;
        this.onShake = callbacks.onShake || (() => {});

        this.towers = [];
        this.projectiles = [];
        this.vfx = [];
        this.nextId = 1;

        this.towerGroup = new THREE.Group();
        this.projGroup = new THREE.Group();
        this.vfxGroup = new THREE.Group();
        scene.add(this.towerGroup, this.projGroup, this.vfxGroup);

        this.bookmarkGeo = createBookmarkGeometry();
        this.mats = {
            oak: new THREE.MeshStandardMaterial({ color: 0x855333, roughness: 0.72 }),
            darkOak: new THREE.MeshStandardMaterial({ color: 0x573520, roughness: 0.78 }),
            brass: new THREE.MeshStandardMaterial({ color: 0xf0c265, roughness: 0.28, metalness: 0.68 }),
            iron: new THREE.MeshStandardMaterial({ color: 0x67656e, roughness: 0.42, metalness: 0.62 }),
            glass: new THREE.MeshStandardMaterial({ color: 0x78ceff, roughness: 0.18, metalness: 0.1, transparent: true, opacity: 0.85 }),
            glue: new THREE.MeshStandardMaterial({ color: 0xebde7c, roughness: 0.32 }),
            glow: new THREE.MeshBasicMaterial({ color: 0xffe07d }),
            fire: new THREE.MeshBasicMaterial({ color: 0xff7b29 }),
            portalGlow: new THREE.MeshBasicMaterial({ color: 0xd08cff, transparent: true, opacity: 0.82, side: THREE.DoubleSide }),
            ammoBg: new THREE.MeshBasicMaterial({ color: 0x1c140e }),
            ammoFill: new THREE.MeshBasicMaterial({ color: 0xffd76e }),
        };

        const ringGeo = new THREE.RingGeometry(0.95, 1.08, 48);
        ringGeo.rotateX(-Math.PI / 2);
        this.rangeRing = new THREE.Mesh(
            ringGeo,
            new THREE.MeshBasicMaterial({ color: 0xf2cf83, transparent: true, opacity: 0.48, side: THREE.DoubleSide })
        );
        this.rangeRing.visible = false;
        scene.add(this.rangeRing);
    }

    getEffectiveBuildCost(typeId, gx, gz) {
        const spec = TOWER_SPECS[typeId];
        if (!spec) return 0;
        const biome = this.world.getBiomeAtCell(gx, gz);
        return Math.round(spec.cost * biome.buildCostMult);
    }

    _buildTowerMesh(typeId) {
        const root = new THREE.Group();
        const head = new THREE.Group();
        root.add(head);

        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.34, 1.58), this.mats.darkOak);
        plinth.position.y = 0.17;
        plinth.castShadow = true;
        plinth.receiveShadow = true;
        root.add(plinth);

        const rim = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.06, 1.62), this.mats.brass);
        rim.position.y = 0.34;
        root.add(rim);

        let animPart = head;

        if (typeId === 'catalog') {
            const body = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.35, 1.12), this.mats.oak);
            body.position.y = 0.98;
            body.castShadow = true;
            root.add(body);
            for (let r = 0; r < 3; r++) {
                const pull = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.09, 1.18), this.mats.brass);
                pull.position.y = 0.64 + r * 0.36;
                root.add(pull);
            }
            head.position.y = 1.74;
            const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.34, 6), this.mats.brass);
            const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.15), this.mats.iron);
            barrel.position.set(0, 0.05, 0.52);
            head.add(turret, barrel);
        } else if (typeId === 'bookshelf') {
            const frame = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.55, 0.85), this.mats.oak);
            frame.position.y = 1.08;
            frame.castShadow = true;
            head.add(frame);
            const bookColors = [0xd6453c, 0x457cd1, 0x44ad6e, 0xe09f34];
            for (let s = 0; s < 2; s++) {
                for (let b = 0; b < 4; b++) {
                    const bm = new THREE.Mesh(
                        new THREE.BoxGeometry(0.22, 0.38, 0.48),
                        new THREE.MeshStandardMaterial({ color: bookColors[(b + s) % 4], roughness: 0.65 })
                    );
                    bm.position.set(-0.38 + b * 0.25, 0.80 + s * 0.56, 0.24);
                    head.add(bm);
                }
            }
            const ram = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.24, 0.24), this.mats.brass);
            ram.position.set(0, 0.86, 0.56);
            head.add(ram);
            animPart = ram;
        } else if (typeId === 'press') {
            const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.85, 0.24), this.mats.iron);
            pillarL.position.set(-0.55, 1.18, 0);
            const pillarR = pillarL.clone();
            pillarR.position.x = 0.55;
            const arch = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.28, 0.44), this.mats.iron);
            arch.position.y = 2.08;
            const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.25, 8), this.mats.brass);
            screw.position.y = 1.88;
            const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.08, 6, 12), this.mats.brass);
            wheel.rotation.x = Math.PI / 2;
            wheel.position.y = 2.48;
            root.add(pillarL, pillarR, arch, screw, wheel);

            const plate = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.34, 1.14), this.mats.iron);
            plate.position.y = 1.38;
            plate.castShadow = true;
            root.add(plate);
            animPart = plate;
        } else if (typeId === 'inkwell') {
            const reservoir = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, 1.05, 8), this.mats.glass);
            reservoir.position.y = 0.84;
            const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.58, 0.22, 8), this.mats.brass);
            cap.position.y = 1.46;
            root.add(reservoir, cap);

            head.position.y = 1.64;
            const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.94, 8), this.mats.brass);
            pipe.rotation.x = Math.PI / 2;
            pipe.position.z = 0.45;
            head.add(pipe);
        } else if (typeId === 'lamp') {
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.23, 1.8, 8), this.mats.brass);
            stem.position.y = 1.18;
            root.add(stem);

            head.position.y = 2.08;
            const shade = new THREE.Mesh(new THREE.ConeGeometry(0.56, 0.60, 8), this.mats.brass);
            shade.rotation.x = Math.PI / 2;
            const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), this.mats.glow);
            bulb.position.z = 0.22;
            head.add(shade, bulb);
        } else if (typeId === 'glue') {
            const vat = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.52, 0.95, 10), this.mats.oak);
            vat.position.y = 0.80;
            const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.14, 10), this.mats.glue);
            liquid.position.y = 1.26;
            root.add(vat, liquid);

            head.position.y = 1.34;
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.95), this.mats.brass);
            arm.position.set(0, 0.22, 0.35);
            arm.rotation.x = -0.4;
            head.add(arm);
        } else if (typeId === 'relay') {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.13, 8, 16), this.mats.brass);
            ring.position.y = 1.45;
            const disc = new THREE.Mesh(new THREE.CircleGeometry(0.66, 16), this.mats.portalGlow.clone());
            disc.position.y = 1.45;
            const spire = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), this.mats.glow);
            spire.position.y = 2.48;
            head.add(ring, disc, spire);
            animPart = disc;
        }

        const pipGroup = new THREE.Group();
        pipGroup.position.y = 0.38;
        root.add(pipGroup);

        let ammoBar = null;
        let ammoFill = null;
        if (typeId !== 'relay') {
            ammoBar = new THREE.Group();
            ammoBar.position.y = 2.75;
            const bg = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.13, 0.08), this.mats.ammoBg);
            ammoFill = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.09, 0.10), this.mats.ammoFill.clone());
            ammoBar.add(bg, ammoFill);
            ammoBar.visible = false;
            root.add(ammoBar);
        }

        return { root, head, animPart, pipGroup, ammoBar, ammoFill };
    }

    placeTower(typeId, gx, gz, actualCost = null) {
        const spec = TOWER_SPECS[typeId];
        if (!spec || !this.world.canBuildAtCell(gx, gz)) return null;

        const { wx, wz } = this.world.cellToWorld(gx, gz);
        const wy = this.world.getHeightAt(wx, wz);
        const tier = this.world.getElevationTierAtCell(gx, gz);
        const biome = this.world.getBiomeAtCell(gx, gz);

        const parts = this._buildTowerMesh(typeId);
        parts.root.position.set(wx, wy, wz);
        this.towerGroup.add(parts.root);

        let beamMesh = null;
        if (typeId === 'lamp') {
            const bGeo = new THREE.CylinderGeometry(0.07, 0.13, 1, 6);
            bGeo.rotateX(Math.PI / 2);
            bGeo.translate(0, 0, 0.5);
            beamMesh = new THREE.Mesh(
                bGeo,
                new THREE.MeshBasicMaterial({ color: 0xffd269, transparent: true, opacity: 0.85 })
            );
            beamMesh.visible = false;
            this.vfxGroup.add(beamMesh);
        }

        const tower = {
            id: this.nextId++,
            typeId,
            spec,
            biome,
            gx, gz, wx, wy, wz,
            tier,
            spent: actualCost !== null ? actualCost : spec.cost,
            storySlots: [null, null, null], // 3 Lesser Great Book Story Pages!
            compiled: compileTowerStories([]),
            targetMode: 0,
            cooldown: 0,
            maxAmmo: spec.maxAmmo,
            ammo: spec.maxAmmo,
            reloadInFlight: false,
            reloadFlash: 0,
            animPhase: 0,
            sold: false,
            beamMesh,
            ...parts,
        };

        // Builds the stone-brick masonry pier down to the island bottom!
        this.world.setOccupied(gx, gz, true);
        this.towers.push(tower);
        if (spec.isRelay) this.couriers.registerRelayPortal(tower);
        this.audio.playBuild();
        this._refreshStats(tower);
        return tower;
    }

    inscribeStory(tower, slotIdx, story) {
        if (!tower || tower.spec.isRelay || slotIdx < 0 || slotIdx > 2 || !story) return { ok: false, replaced: null };
        const replaced = tower.storySlots[slotIdx];
        if (replaced) {
            tower.spent = Math.max(tower.spec.cost, tower.spent - replaced.cost);
        }
        tower.storySlots[slotIdx] = story;
        tower.spent += story.cost;
        this._refreshStats(tower);
        this.audio.playBuild();
        return { ok: true, replaced };
    }

    eraseStory(tower, slotIdx) {
        if (!tower || slotIdx < 0 || slotIdx > 2 || !tower.storySlots[slotIdx]) return null;
        const removed = tower.storySlots[slotIdx];
        tower.storySlots[slotIdx] = null;
        tower.spent = Math.max(tower.spec.cost, tower.spent - removed.cost);
        this._refreshStats(tower);
        return removed;
    }

    previewTowerStats(tower, slotIdx, candidateStory) {
        const simulatedSlots = [...tower.storySlots];
        simulatedSlots[slotIdx] = candidateStory;
        return computeTowerStats(tower.spec, tower.tier, tower.biome, simulatedSlots);
    }

    _refreshStats(t) {
        t.tier = this.world.getElevationTierAtCell(t.gx, t.gz);
        t.biome = this.world.getBiomeAtCell(t.gx, t.gz);
        const stats = computeTowerStats(t.spec, t.tier, t.biome, t.storySlots);
        t.compiled = stats.compiled;
        t.boost = stats.boost;
        t.range = stats.range;
        t.damage = stats.damage;
        t.fireRate = stats.fireRate;
        t.knockback = stats.knockback;
        t.antiAir = stats.antiAir;
        t.maxAmmo = stats.maxAmmo;
        t.ammo = Math.min(t.maxAmmo, t.ammo > 0 ? t.ammo : t.maxAmmo);
        t.sellValue = Math.round(t.spent * 0.72);

        // Render colored glowing story gems on plinth for each inscribed Story Page!
        while (t.pipGroup.children.length) {
            const child = t.pipGroup.children[0];
            t.pipGroup.remove(child);
            if (child.geometry) child.geometry.dispose();
            if (child.material) child.material.dispose();
        }
        t.storySlots.forEach((story, idx) => {
            if (!story) return;
            const gem = new THREE.Mesh(
                new THREE.OctahedronGeometry(0.13, 0),
                new THREE.MeshBasicMaterial({ color: story.color })
            );
            gem.position.set((idx - 1) * 0.42, 0.08, 0.76);
            t.pipGroup.add(gem);
        });
    }

    sellTower(tower) {
        const idx = this.towers.indexOf(tower);
        if (idx === -1) return 0;
        tower.sold = true;
        const refund = tower.sellValue;
        const sharedMats = new Set(Object.values(this.mats));
        tower.root.traverse((obj) => {
            if (obj.geometry && obj.geometry !== this.bookmarkGeo) obj.geometry.dispose();
            if (obj.material && !sharedMats.has(obj.material)) obj.material.dispose();
        });
        this.towerGroup.remove(tower.root);
        if (tower.beamMesh) {
            this.vfxGroup.remove(tower.beamMesh);
            tower.beamMesh.geometry.dispose();
            tower.beamMesh.material.dispose();
        }
        if (tower.spec.isRelay) this.couriers.unregisterRelayPortal(tower);
        this.world.setOccupied(tower.gx, tower.gz, false);
        this.towers.splice(idx, 1);
        return refund;
    }

    getTowerAtCell(gx, gz) {
        return this.towers.find(t => t.gx === gx && t.gz === gz) || null;
    }

    showRangeRing(wx, wy, wz, radius, valid = true) {
        this.rangeRing.visible = true;
        this.rangeRing.position.set(wx, wy + 0.16, wz);
        this.rangeRing.scale.set(radius, 1, radius);
        this.rangeRing.material.color.setHex(valid ? 0xf2cf83 : 0xe0524c);
    }

    hideRangeRing() { this.rangeRing.visible = false; }

    _pickTargets(t, count = 1) {
        const books = this.swarm.books;
        const r2 = t.range * t.range;
        const candidates = [];
        const mode = TARGET_MODES[t.targetMode];

        for (let i = 0; i < books.length; i++) {
            const b = books[i];
            if (b.dead || b.falling) continue;
            if (b.spec.flying && !t.antiAir) continue;
            const d2 = (b.x - t.wx) ** 2 + (b.z - t.wz) ** 2;
            if (d2 > r2) continue;

            let score = 0;
            if (mode === 'First') score = -Math.hypot(b.x, b.z);
            else if (mode === 'Strongest') score = b.hp * 10 - Math.hypot(b.x, b.z);
            else if (mode === 'Closest') score = -d2;
            else {
                let n = 0;
                for (let j = 0; j < books.length; j++) {
                    const o = books[j];
                    if (!o.dead && !o.falling && (o.x - b.x) ** 2 + (o.z - b.z) ** 2 < 5.0) n++;
                }
                score = n * 10 - Math.hypot(b.x, b.z);
            }
            candidates.push({ b, score });
        }
        candidates.sort((a, b) => b.score - a.score);
        return candidates.slice(0, count).map(c => c.b);
    }

    _spawnRingVfx(wx, wy, wz, radius, color, duration = 0.38) {
        const geo = new THREE.RingGeometry(0.2, radius, 24);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(wx, wy + 0.18, wz);
        this.vfxGroup.add(mesh);
        this.vfx.push({ mesh, life: duration, maxLife: duration });
    }

    _applyStoryOnHit(t, b, hitX, hitZ) {
        const st = t.compiled;
        if (st.ignite && b.wetTimer <= 0) {
            b.burnTimer = Math.max(b.burnTimer, 3.0);
            b.burnDps = Math.max(b.burnDps, 12);
        }
        if (st.applyGlue) {
            b.glueTimer = Math.max(b.glueTimer, 3.6);
        }
        if (st.splashWater) {
            this.water.addWater(hitX, hitZ, 0.35, 1.8);
            b.wetTimer = Math.max(b.wetTimer, 3.2);
        }
    }

    _triggerFlameExplosion(t, wx, wz) {
        const r = t.compiled.aoeRadius || 2.8;
        const gy = this.world.getHeightAt(wx, wz);
        this._spawnRingVfx(wx, gy, wz, r, 0xff6d24, 0.45);
        this.onShake(0.28);
        this.audio.playPressSlam();

        for (const b of this.swarm.books) {
            if (b.dead || b.falling) continue;
            const dx = b.x - wx;
            const dz = b.z - wz;
            const dist = Math.hypot(dx, dz);
            if (dist > r) continue;
            const falloff = 1 - (dist / r) * 0.45;
            const nx = dist > 0.05 ? dx / dist : (Math.random() - 0.5);
            const nz = dist > 0.05 ? dz / dist : (Math.random() - 0.5);
            this.swarm.applyDamage(
                b,
                t.damage * 0.85 * falloff,
                nx * t.knockback * 1.4 * falloff,
                (4.2 + t.compiled.upwardBoost) * falloff,
                nz * t.knockback * 1.4 * falloff
            );
            if (b.wetTimer <= 0) {
                b.burnTimer = Math.max(b.burnTimer, 3.4);
                b.burnDps = Math.max(b.burnDps, 15);
            }
        }
    }

    _fireTower(t, targets) {
        const type = t.typeId;
        const st = t.compiled;
        t.ammo = Math.max(0, t.ammo - 1);
        const primary = targets[0];

        if (type === 'catalog') {
            this.audio.playBookmarkDart();
            const shots = 1 + st.extraShots;
            for (let s = 0; s < shots; s++) {
                const trg = targets[s % targets.length];
                // Sharp, flat swallowtail brass bookmark spinning mid-air like a razor ribbon!
                const bm = new THREE.Mesh(
                    this.bookmarkGeo,
                    st.swellExplode ? this.mats.fire : this.mats.brass
                );
                bm.position.set(t.wx, t.wy + 1.84, t.wz);
                this.projGroup.add(bm);
                this.projectiles.push({
                    kind: 'dart',
                    tower: t,
                    mesh: bm,
                    x: t.wx, y: t.wy + 1.84, z: t.wz,
                    target: trg,
                    speed: st.swellExplode ? 17 : 26,
                    damage: t.damage,
                    knockback: t.knockback,
                    upward: 1.2 + st.upwardBoost,
                    weightMult: st.dartWeightMult,
                    swellExplode: st.swellExplode,
                    swell: 1.0,
                    spin: Math.random() * 6,
                    srcX: t.wx, srcZ: t.wz,
                    life: 1.8,
                });
            }
        } else if (type === 'bookshelf') {
            this.audio.playShelfShove();
            t.animPhase = 1.0;
            const aimX = primary.x - t.wx;
            const aimZ = primary.z - t.wz;
            const aimLen = Math.hypot(aimX, aimZ) || 1;
            const nx = aimX / aimLen;
            const nz = aimZ / aimLen;

            for (const b of this.swarm.books) {
                if (b.dead || b.falling || (b.spec.flying && !t.antiAir)) continue;
                const dx = b.x - t.wx;
                const dz = b.z - t.wz;
                const dist = Math.hypot(dx, dz);
                if (dist > t.range * 1.1) continue;
                if ((dx * nx + dz * nz) / (dist || 1) < 0.28) continue;

                const awayLen = Math.hypot(b.x, b.z) || 1;
                const impX = (nx * 0.68 + (b.x / awayLen) * 0.32) * t.knockback;
                const impZ = (nz * 0.68 + (b.z / awayLen) * 0.32) * t.knockback;
                this.swarm.applyDamage(b, t.damage, impX, t.knockback * 0.44 + st.upwardBoost, impZ);
                this._applyStoryOnHit(t, b, b.x, b.z);
            }
            if (st.swellExplode) this._triggerFlameExplosion(t, primary.x, primary.z);
            this._spawnRingVfx(t.wx + nx * 1.6, t.wy, t.wz + nz * 1.6, 2.3, 0xf2cf83, 0.28);
        } else if (type === 'press') {
            this.audio.playPressSlam();
            this.onShake(0.32);
            t.animPhase = 1.0;
            const hitX = primary.x;
            const hitZ = primary.z;
            const slamR = 2.7 + (st.aoeRadius > 0 ? 0.8 : 0);

            // Elastic crater that springs back after 2.2s!
            this.world.deformTerrain(hitX, hitZ, slamR, -0.38, 0.42, true);
            this._spawnRingVfx(hitX, this.world.getHeightAt(hitX, hitZ), hitZ, slamR, 0xff944d, 0.42);

            for (const b of this.swarm.books) {
                if (b.dead || b.falling || (b.spec.flying && !t.antiAir)) continue;
                const dx = b.x - hitX;
                const dz = b.z - hitZ;
                const dist = Math.hypot(dx, dz);
                if (dist > slamR) continue;
                const falloff = 1 - (dist / slamR) * 0.45;
                const dirX = dist > 0.05 ? dx / dist : (Math.random() - 0.5);
                const dirZ = dist > 0.05 ? dz / dist : (Math.random() - 0.5);
                this.swarm.applyDamage(
                    b,
                    t.damage * falloff,
                    dirX * t.knockback * falloff,
                    (5.6 + st.upwardBoost) * falloff,
                    dirZ * t.knockback * falloff
                );
                this._applyStoryOnHit(t, b, hitX, hitZ);
            }
        } else if (type === 'inkwell') {
            this.audio.playSplash();
            const shots = 1 + st.extraShots;
            for (let s = 0; s < shots; s++) {
                const trg = targets[s % targets.length];
                const dist = Math.hypot(trg.x - t.wx, trg.z - t.wz);
                const flightT = THREE.MathUtils.clamp(dist / 12.0, 0.28, 0.72);
                const predX = trg.x + trg.vx * flightT * 0.65;
                const predZ = trg.z + trg.vz * flightT * 0.65;
                const startY = t.wy + 1.68;
                const endY = this.world.getHeightAt(predX, predZ) + 0.15;
                const g = 14.0;

                const orb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), this.mats.glass);
                orb.position.set(t.wx, startY, t.wz);
                this.projGroup.add(orb);
                this.projectiles.push({
                    kind: 'water',
                    tower: t,
                    mesh: orb,
                    x: t.wx, y: startY, z: t.wz,
                    vx: (predX - t.wx) / flightT,
                    vy: (endY - startY + 0.5 * g * flightT * flightT) / flightT,
                    vz: (predZ - t.wz) / flightT,
                    damage: t.damage,
                    knockback: t.knockback,
                    upward: 1.6 + st.upwardBoost,
                    swellExplode: st.swellExplode,
                    swell: 1.0,
                    life: flightT + 0.35,
                });
            }
        } else if (type === 'glue') {
            this.audio.playGluePop();
            const shots = 1 + st.extraShots;
            for (let s = 0; s < shots; s++) {
                const trg = targets[s % targets.length];
                // Exact ballistic target-leading arc so Glue Vat hits moving packs accurately!
                const dist = Math.hypot(trg.x - t.wx, trg.z - t.wz);
                const flightT = THREE.MathUtils.clamp(dist / 11.5, 0.32, 0.78);
                const predX = trg.x + trg.vx * flightT * 0.78;
                const predZ = trg.z + trg.vz * flightT * 0.78;
                const startY = t.wy + 1.52;
                const endY = this.world.getHeightAt(predX, predZ) + 0.15;
                const g = 14.0;

                const glob = new THREE.Mesh(new THREE.SphereGeometry(0.30, 8, 8), this.mats.glue);
                glob.position.set(t.wx, startY, t.wz);
                this.projGroup.add(glob);
                this.projectiles.push({
                    kind: 'glue',
                    tower: t,
                    mesh: glob,
                    x: t.wx, y: startY, z: t.wz,
                    vx: (predX - t.wx) / flightT,
                    vy: (endY - startY + 0.5 * g * flightT * flightT) / flightT,
                    vz: (predZ - t.wz) / flightT,
                    damage: t.damage,
                    swellExplode: st.swellExplode,
                    swell: 1.0,
                    life: flightT + 0.35,
                });
            }
        }
    }

    update(dt, camera) {
        for (const t of this.towers) {
            const curY = this.world.getHeightAt(t.wx, t.wz);
            t.wy = curY;
            t.root.position.y = curY;

            if (t.spec.isRelay) {
                t.head.rotation.y += dt * (1.2 + t.animPhase * 4.0);
                if (t.animPhase > 0) {
                    t.animPhase = Math.max(0, t.animPhase - dt * 2.4);
                    t.animPart.material.opacity = 0.72 + t.animPhase * 0.28;
                }
                continue;
            }

            // Request a random book from The Great Book's shelves when ammo is low!
            if (t.ammo <= Math.max(0, t.maxAmmo * 0.35) && !t.reloadInFlight) {
                this.couriers.requestReload(t);
            }

            if (t.ammoBar) {
                const ratio = t.maxAmmo > 0 ? Math.max(0, t.ammo / t.maxAmmo) : 1;
                t.ammoBar.visible = ratio < 0.99 || t.reloadInFlight;
                if (t.ammoBar.visible && camera) {
                    t.ammoBar.quaternion.copy(camera.quaternion);
                    t.ammoFill.scale.x = Math.max(0.02, ratio);
                    t.ammoFill.position.x = -(1 - Math.max(0.02, ratio)) * 0.5;
                    t.ammoFill.material.color.setHex(ratio <= 0.25 ? 0xff6b5c : 0xffd76e);
                }
            }

            const targets = this._pickTargets(t, 1 + t.compiled.extraShots);
            const target = targets[0] || null;
            if (target && t.typeId !== 'press') {
                t.head.rotation.y = Math.atan2(target.x - t.wx, target.z - t.wz);
            }

            if (t.animPhase > 0) {
                t.animPhase = Math.max(0, t.animPhase - dt * 3.8);
                if (t.typeId === 'bookshelf') t.animPart.position.z = 0.56 + Math.sin(t.animPhase * Math.PI) * 0.58;
                else if (t.typeId === 'press') t.animPart.position.y = 1.38 - Math.sin(t.animPhase * Math.PI) * 0.80;
            }

            if (t.typeId === 'lamp') {
                if (target && t.ammo > 0.05) {
                    t.ammo = Math.max(0, t.ammo - dt * 1.1);
                    const start = new THREE.Vector3(t.wx, t.wy + 2.08, t.wz);
                    const end = new THREE.Vector3(target.x, target.y, target.z);
                    t.beamMesh.visible = true;
                    t.beamMesh.position.copy(start);
                    t.beamMesh.lookAt(end);
                    t.beamMesh.scale.set(1, 1, start.distanceTo(end));

                    const wetMod = target.wetTimer > 0 ? 0.45 : 1.15;
                    this.swarm.applyDamage(target, t.damage * wetMod * dt);
                    if (target.wetTimer <= 0) {
                        target.burnTimer = 2.4;
                        target.burnDps = 12;
                    }
                    this._applyStoryOnHit(t, target, target.x, target.z);
                } else {
                    t.beamMesh.visible = false;
                }
                continue;
            }

            t.cooldown -= dt;
            if (target && t.cooldown <= 0 && t.ammo >= 1) {
                t.cooldown = 1 / t.fireRate;
                this._fireTower(t, targets);
            }
        }

        // Update projectiles
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            p.life -= dt;
            let hit = false;

            if (p.swellExplode) {
                p.swell = Math.min(3.2, p.swell + dt * 4.5);
                p.mesh.scale.setScalar(p.swell);
            }

            if (p.kind === 'dart') {
                if (!p.target || p.target.dead || p.life <= 0) {
                    hit = true;
                } else {
                    const dx = p.target.x - p.x;
                    const dy = p.target.y - p.y;
                    const dz = p.target.z - p.z;
                    const dist = Math.hypot(dx, dy, dz);
                    if (dist < 0.72) {
                        const d2 = Math.hypot(p.target.x - p.srcX, p.target.z - p.srcZ) || 1;
                        const ix = (p.target.x - p.srcX) / d2;
                        const iz = (p.target.z - p.srcZ) / d2;
                        this.swarm.attachDart(p.target, Math.atan2(ix, iz), p.weightMult);
                        this.swarm.applyDamage(p.target, p.damage, ix * p.knockback, p.upward, iz * p.knockback);
                        this._applyStoryOnHit(p.tower, p.target, p.target.x, p.target.z);
                        if (p.swellExplode) this._triggerFlameExplosion(p.tower, p.target.x, p.target.z);
                        hit = true;
                    } else {
                        const step = p.speed * dt;
                        p.x += (dx / dist) * step;
                        p.y += (dy / dist) * step;
                        p.z += (dz / dist) * step;
                        p.mesh.position.set(p.x, p.y, p.z);
                        p.spin += dt * 22.0;
                        p.mesh.rotation.set(0.08, p.spin, 0.06);
                    }
                }
            } else {
                p.vy -= 14.0 * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.z += p.vz * dt;
                p.mesh.position.set(p.x, p.y, p.z);

                const gy = this.world.getHeightAt(p.x, p.z);
                if (p.y <= gy + 0.15 || p.life <= 0) {
                    hit = true;
                    if (p.kind === 'water') {
                        this.water.addWater(p.x, p.z, 0.58, 2.2);
                        this._spawnRingVfx(p.x, gy, p.z, 2.2, 0x5cc4ff, 0.34);
                        for (const b of this.swarm.books) {
                            if (b.dead || b.falling || b.spec.flying) continue;
                            const dx = b.x - p.x;
                            const dz = b.z - p.z;
                            const dist = Math.hypot(dx, dz);
                            if (dist < 2.35) {
                                b.wetTimer = 4.0;
                                const nx = dist > 0.05 ? dx / dist : 0;
                                const nz = dist > 0.05 ? dz / dist : 0;
                                this.swarm.applyDamage(b, p.damage, nx * p.knockback, p.upward, nz * p.knockback);
                                this._applyStoryOnHit(p.tower, b, p.x, p.z);
                            }
                        }
                    } else if (p.kind === 'glue') {
                        this._spawnRingVfx(p.x, gy, p.z, 2.5, 0xded36a, 0.45);
                        for (const b of this.swarm.books) {
                            if (b.dead || b.falling || b.spec.flying) continue;
                            if (Math.hypot(b.x - p.x, b.z - p.z) < 2.6) {
                                b.glueTimer = 4.5;
                                this.swarm.applyDamage(b, p.damage);
                                this._applyStoryOnHit(p.tower, b, p.x, p.z);
                            }
                        }
                    }
                    if (p.swellExplode) this._triggerFlameExplosion(p.tower, p.x, p.z);
                }
            }

            if (hit) {
                this.projGroup.remove(p.mesh);
                this.projectiles.splice(i, 1);
            }
        }

        for (let i = this.vfx.length - 1; i >= 0; i--) {
            const v = this.vfx[i];
            v.life -= dt;
            if (v.life <= 0) {
                this.vfxGroup.remove(v.mesh);
                v.mesh.geometry.dispose();
                v.mesh.material.dispose();
                this.vfx.splice(i, 1);
            } else {
                const t = 1 - v.life / v.maxLife;
                v.mesh.scale.setScalar(0.5 + t * 0.78);
                v.mesh.material.opacity = (1 - t) * 0.68;
            }
        }
    }
}
