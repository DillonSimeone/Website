/**
 * world.js — Unbounded 6x6 Biome Engine, 1-Draw-Call Atlas Bookshelves, Citadel Platform,
 *            Molten Lava Pools, Strict Path Flow-Field, Portal Rules & Cell-by-Cell Sky-Drop
 */
import * as THREE from 'three';

export const CHUNK_CELLS = 6;
export const CELL_SIZE = 2.0;
export const CHUNK_SIZE = CHUNK_CELLS * CELL_SIZE; // 12.0 world units
export const SUB_PER_CELL = 2;
export const CHUNK_SEGS = CHUNK_CELLS * SUB_PER_CELL; // 12

export const CELL_EMPTY = 0;
export const CELL_GRASS = 1;
export const CELL_PATH = 2;
export const CELL_WATER = 3;
export const CELL_HEART = 4;
export const CELL_LAVA = 5;

export const DIRS = [
    { name: 'N', dx: 0, dz: -1, opp: 2 },
    { name: 'E', dx: 1, dz: 0, opp: 3 },
    { name: 'S', dx: 0, dz: 1, opp: 0 },
    { name: 'W', dx: -1, dz: 0, opp: 1 },
];

export const BIOMES = {
    plains: {
        id: 'plains',
        name: 'Emerald Plains',
        minDist: 0,
        grassLow: [0.24, 0.48, 0.16],
        grassHigh: [0.46, 0.64, 0.22],
        pathCol: [0.64, 0.56, 0.44],
        lipCol: 0x4b702c,
        dirtCol: 0x6e4a2f,
        rockCol: 0x3d3431,
        tierBonus: 0,
        buildCostMult: 1.0,
        towerRateMult: 1.0,
        fireDmgMult: 1.0,
        bookSpeedMult: 1.0,
        tag: 'Balanced Plains',
    },
    mountains: {
        id: 'mountains',
        name: 'Highland Peaks',
        minDist: 2,
        grassLow: [0.27, 0.42, 0.24],
        grassHigh: [0.68, 0.70, 0.67],
        pathCol: [0.54, 0.52, 0.49],
        lipCol: 0x5c6655,
        dirtCol: 0x5c534c,
        rockCol: 0x38363a,
        tierBonus: 1,
        buildCostMult: 1.0,
        towerRateMult: 1.0,
        fireDmgMult: 1.0,
        bookSpeedMult: 0.92,
        tag: 'Peaks (+1 Height)',
    },
    ocean: {
        id: 'ocean',
        name: 'Archipelago Coast',
        minDist: 2,
        grassLow: [0.22, 0.52, 0.28],
        grassHigh: [0.42, 0.66, 0.34],
        pathCol: [0.76, 0.68, 0.52],
        lipCol: 0x4b7a4a,
        dirtCol: 0x7c674a,
        rockCol: 0x35444d,
        tierBonus: 0,
        buildCostMult: 1.0,
        towerRateMult: 1.0,
        fireDmgMult: 0.85,
        bookSpeedMult: 0.96,
        tag: 'Springs & Waterfalls',
    },
    lava: {
        id: 'lava',
        name: 'Obsidian Caldera',
        minDist: 3,
        grassLow: [0.24, 0.19, 0.20],
        grassHigh: [0.38, 0.24, 0.20],
        pathCol: [0.32, 0.27, 0.29],
        lipCol: 0x402a24,
        dirtCol: 0x33211e,
        rockCol: 0x1d1619,
        tierBonus: 0,
        buildCostMult: 1.15,
        towerRateMult: 1.0,
        fireDmgMult: 1.30,
        bookSpeedMult: 1.0,
        tag: 'Lava (+30% Fire, +15% Cost)',
    },
    ruins: {
        id: 'ruins',
        name: 'Ancient Babel Ruins',
        minDist: 3,
        grassLow: [0.28, 0.46, 0.30],
        grassHigh: [0.58, 0.62, 0.48],
        pathCol: [0.70, 0.66, 0.58],
        lipCol: 0x5c7352,
        dirtCol: 0x696154,
        rockCol: 0x45423e,
        tierBonus: 0,
        buildCostMult: 1.0,
        towerRateMult: 1.25,
        fireDmgMult: 1.0,
        bookSpeedMult: 1.15,
        tag: 'Ruins (+25% Rate, Fast Books)',
    },
};

export function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// 6x6 Chunk Templates: canonical entry at South edge (dir=2: col 2..3, row 5)
export const CHUNK_TEMPLATES = [
    {
        id: 'grand_avenue',
        name: 'Archivist Avenue',
        desc: 'Broad stone boulevard flanked by spacious wooded terraces.',
        exits: [0],
        path: [
            [2, 5], [3, 5], [2, 4], [3, 4], [2, 3], [3, 3],
            [2, 2], [3, 2], [2, 1], [3, 1], [2, 0], [3, 0],
        ],
        tiers: [
            [2, 2, 0, 0, 2, 2],
            [2, 1, 0, 0, 1, 2],
            [1, 1, 0, 0, 1, 1],
            [1, 1, 0, 0, 1, 1],
            [1, 0, 0, 0, 0, 1],
            [1, 0, 0, 0, 0, 1],
        ],
        water: [],
        spring: null,
        tags: ['Wide Terraces', 'Chokepoint'],
    },
    {
        id: 'bend_east',
        name: 'Scriptorium Bend',
        desc: 'Sweeping eastern elbow circling a towering sniper bluff.',
        exits: [1],
        path: [
            [2, 5], [3, 5], [2, 4], [3, 4], [2, 3], [3, 3],
            [3, 2], [4, 2], [4, 3], [5, 2], [5, 3],
        ],
        tiers: [
            [3, 3, 2, 1, 1, 1],
            [3, 2, 2, 1, 1, 1],
            [2, 2, 1, 0, 0, 0],
            [2, 1, 0, 0, 0, 0],
            [1, 1, 0, 0, 1, 2],
            [1, 0, 0, 0, 1, 2],
        ],
        water: [],
        spring: null,
        tags: ['Lookout Bluff (+3)', 'East Turn'],
    },
    {
        id: 'bend_west',
        name: 'Cloister Elbow',
        desc: 'Western hairpin turn with stepped cliff overlooks.',
        exits: [3],
        path: [
            [2, 5], [3, 5], [2, 4], [3, 4], [2, 3], [3, 3],
            [2, 2], [1, 2], [1, 3], [0, 2], [0, 3],
        ],
        tiers: [
            [1, 1, 1, 2, 3, 3],
            [1, 1, 1, 2, 2, 3],
            [0, 0, 0, 1, 2, 2],
            [0, 0, 0, 0, 1, 2],
            [2, 1, 0, 0, 1, 1],
            [2, 1, 0, 0, 0, 1],
        ],
        water: [],
        spring: null,
        tags: ['Stepped Cliff (+3)', 'West Turn'],
    },
    {
        id: 'cascade_spring',
        name: 'Cascade Spring',
        desc: 'Mountain spring feeds a brook crossing the road and spilling into a waterfall.',
        exits: [0],
        path: [
            [2, 5], [3, 5], [2, 4], [3, 4], [2, 3], [3, 3],
            [2, 2], [3, 2], [2, 1], [3, 1], [2, 0], [3, 0],
        ],
        tiers: [
            [2, 2, 0, 0, 2, 2],
            [2, 1, 0, 0, 1, 1],
            [1, 0, 0, 0, 0, 0],
            [1, 0, 0, 0, 0, 0],
            [1, 1, 0, 0, 1, 1],
            [1, 1, 0, 0, 1, 1],
        ],
        water: [[0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [4, 3], [5, 3]],
        spring: [0, 2],
        tags: ['Waterfall Brook', 'High Banks'],
    },
    {
        id: 'fork_bastion',
        name: 'Bifurcated Bastion',
        desc: 'Splits into two frontier roads around an elevated central citadel.',
        exits: [1, 3],
        path: [
            [2, 5], [3, 5], [2, 4], [3, 4], [2, 3], [3, 3],
            [0, 2], [1, 2], [0, 3], [1, 3], [4, 2], [5, 2], [4, 3], [5, 3],
        ],
        tiers: [
            [1, 2, 3, 3, 2, 1],
            [1, 2, 3, 3, 2, 1],
            [0, 0, 2, 2, 0, 0],
            [0, 0, 0, 0, 0, 0],
            [1, 1, 0, 0, 1, 1],
            [1, 1, 0, 0, 1, 1],
        ],
        water: [],
        spring: null,
        tags: ['Dual Front', 'Bastion (+3)'],
    },
    {
        id: 'switchback_gorge',
        name: 'Switchback Gorge',
        desc: 'Long S-curve maximizing kill-zone time under towering ridges.',
        exits: [0],
        path: [
            [2, 5], [3, 5], [3, 4], [4, 4], [4, 3], [4, 2],
            [3, 2], [2, 2], [1, 2], [1, 1], [2, 1], [2, 0], [3, 0],
        ],
        tiers: [
            [2, 1, 0, 0, 2, 3],
            [2, 0, 0, 1, 2, 2],
            [1, 0, 0, 0, 0, 1],
            [2, 2, 1, 1, 0, 1],
            [2, 2, 1, 0, 0, 1],
            [1, 1, 0, 0, 1, 1],
        ],
        water: [[0, 3], [0, 4], [1, 4]],
        spring: [0, 3],
        tags: ['Long S-Curve', 'Spring'],
    },
];

const PLAINS_SCENIC_TEMPLATE = {
    id: 'scenic_plains',
    name: 'Babel Meadow',
    exits: [],
    path: [],
    tiers: [
        [1, 1, 1, 1, 1, 1],
        [1, 1, 2, 1, 1, 1],
        [1, 1, 1, 1, 1, 1],
        [1, 1, 1, 1, 2, 1],
        [1, 1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1, 1],
    ],
    water: [],
    spring: null,
};

export function rotateLocal(x, z, rot) {
    let rx = x, rz = z;
    for (let i = 0; i < (rot & 3); i++) {
        const nx = CHUNK_CELLS - 1 - rz;
        const nz = rx;
        rx = nx;
        rz = nz;
    }
    return [rx, rz];
}

/**
 * Procedural CanvasTexture Book-Spine Atlas for the 1-draw-call Great Book InstancedMesh!
 * Renders gold-foil spine bands, raised leather ribs, and crisp title blocks.
 */
function createBookSpineAtlas() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#e8e2d5';
    ctx.fillRect(0, 0, 256, 128);

    // Subtle vertical leather grain
    for (let x = 0; x < 256; x += 4) {
        ctx.fillStyle = x % 8 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, 0, 2, 128);
    }

    // Gold leaf horizontal spine ribs & decorative title label
    ctx.fillStyle = '#f2cc6e';
    ctx.fillRect(0, 14, 256, 7);
    ctx.fillRect(0, 26, 256, 4);
    ctx.fillRect(0, 96, 256, 4);
    ctx.fillRect(0, 106, 256, 7);

    // Dark recessed title plate with gold lettering dashes
    ctx.fillStyle = 'rgba(20, 14, 10, 0.45)';
    ctx.fillRect(22, 42, 212, 34);
    ctx.fillStyle = '#ffe08c';
    ctx.fillRect(44, 52, 168, 5);
    ctx.fillRect(68, 63, 120, 4);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
}

const MAX_SHELF_BOOKS = 4000;
const MAX_LAVA_CELLS = 400;
const COL_CRATER = new THREE.Color(0x453121);
const COL_SCORCH = new THREE.Color(0x211917);

export class World {
    constructor(scene, seed = 1337, callbacks = {}) {
        this.scene = scene;
        this.seed = seed;
        this.rng = mulberry32(seed);
        this.onCraterPop = callbacks.onCraterPop || (() => {});
        this.onChunkAdded = callbacks.onChunkAdded || (() => {});

        this.chunks = new Map();
        this.cells = new Map();
        this.verts = new Map();
        this.flow = new Map();
        this.piers = new Map();

        this.portals = [];
        this.springs = [];
        this.lavaCells = [];
        this.activeCraters = [];
        this.fallingCells = []; // Juicy cell-by-cell sky-drop animations!

        this.terrainGroup = new THREE.Group();
        this.decorGroup = new THREE.Group();
        this.pierGroup = new THREE.Group();
        this.portalGroup = new THREE.Group();
        this.frontierGroup = new THREE.Group();
        this.dropGroup = new THREE.Group();
        scene.add(this.terrainGroup, this.decorGroup, this.pierGroup, this.portalGroup, this.frontierGroup, this.dropGroup);

        this.terrainMaterial = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.88,
            metalness: 0.04,
            flatShading: true,
        });
        this.cliffMaterial = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.94,
            metalness: 0.05,
            flatShading: true,
            side: THREE.DoubleSide,
        });
        this.brickMaterial = new THREE.MeshStandardMaterial({
            color: 0x857f76,
            roughness: 0.86,
            metalness: 0.08,
            flatShading: true,
        });

        this._hidden = new THREE.Matrix4().makeScale(0, 0, 0);
        this._initMoltenLavaMesh();

        // Great Book (Infinite Tower of Babel with 1-Draw-Call Shader-Atlas Bookshelves!)
        this.heartX = -3.0;
        this.heartZ = 3.0;
        this.greatBook = {
            tier: 1,
            maxPages: 20,
            courierSpeedMult: 1.0,
            maxCouriers: 5,
            upgradeCost: 110,
            summitY: 5.8,
            root: null,
            storiesGroup: null,
            summitGroup: null,
            leftWing: null,
            rightWing: null,
            halo: null,
            hitMesh: null,
            shelfInstMesh: null,
            shelfBooks: [], // [{ idx, matrix, worldPos, borrowed, color, storyUid }]
        };

        this.bounds = { minX: -24, maxX: 24, minZ: -24, maxZ: 24 };
        this._initStartingValley();
    }

    _initMoltenLavaMesh() {
        const geo = new THREE.BoxGeometry(CELL_SIZE * 0.98, 0.24, CELL_SIZE * 0.98);
        const mat = new THREE.MeshBasicMaterial({ color: 0xff621a });
        this.lavaMesh = new THREE.InstancedMesh(geo, mat, MAX_LAVA_CELLS);
        this.lavaMesh.frustumCulled = false;
        const c = new THREE.Color(0xff621a);
        for (let i = 0; i < MAX_LAVA_CELLS; i++) {
            this.lavaMesh.setMatrixAt(i, this._hidden);
            this.lavaMesh.setColorAt(i, c);
        }
        this.scene.add(this.lavaMesh);
        this._lavaMat = new THREE.Matrix4();
        this._lavaPos = new THREE.Vector3();
        this._lavaQuat = new THREE.Quaternion();
        this._lavaScale = new THREE.Vector3();
        this._lavaCol = new THREE.Color();
    }

    chunkKey(cx, cz) { return `${cx},${cz}`; }
    cellKey(gx, gz) { return `${gx},${gz}`; }
    vertKey(hx, hz) { return `${hx},${hz}`; }

    worldToCell(wx, wz) {
        return { gx: Math.floor(wx / CELL_SIZE), gz: Math.floor(wz / CELL_SIZE) };
    }

    cellToWorld(gx, gz) {
        return { wx: (gx + 0.5) * CELL_SIZE, wz: (gz + 0.5) * CELL_SIZE };
    }

    getCell(gx, gz) { return this.cells.get(this.cellKey(gx, gz)) || null; }
    getCellAtWorld(wx, wz) {
        const { gx, gz } = this.worldToCell(wx, wz);
        return this.getCell(gx, gz);
    }

    isPointOnIsland(wx, wz) {
        const c = this.getCellAtWorld(wx, wz);
        return !!c && c.type !== CELL_EMPTY;
    }

    getBiomeAtCell(gx, gz) {
        const c = this.getCell(gx, gz);
        return BIOMES[c ? c.biome : 'plains'] || BIOMES.plains;
    }

    getVert(hx, hz) { return this.verts.get(this.vertKey(hx, hz)) || null; }

    getHeightAt(wx, wz) {
        const x0 = Math.floor(wx);
        const z0 = Math.floor(wz);
        const tx = wx - x0;
        const tz = wz - z0;
        const v00 = this.getVert(x0, z0);
        const v10 = this.getVert(x0 + 1, z0);
        const v01 = this.getVert(x0, z0 + 1);
        const v11 = this.getVert(x0 + 1, z0 + 1);
        const h00 = v00 ? (v00.base + v00.deform) : 0;
        const h10 = v10 ? (v10.base + v10.deform) : h00;
        const h01 = v01 ? (v01.base + v01.deform) : h00;
        const h11 = v11 ? (v11.base + v11.deform) : h00;
        const hx0 = h00 + (h10 - h00) * tx;
        const hx1 = h01 + (h11 - h01) * tx;
        return hx0 + (hx1 - hx0) * tz;
    }

    getSlopeAt(wx, wz) {
        const eps = 0.6;
        return {
            dx: (this.getHeightAt(wx + eps, wz) - this.getHeightAt(wx - eps, wz)) / (2 * eps),
            dz: (this.getHeightAt(wx, wz + eps) - this.getHeightAt(wx, wz - eps)) / (2 * eps),
        };
    }

    getElevationTierAtCell(gx, gz) {
        const { wx, wz } = this.cellToWorld(gx, gz);
        return Math.max(0, Math.min(5, Math.round(this.getHeightAt(wx, wz) / 1.1)));
    }

    canBuildAtCell(gx, gz) {
        const c = this.getCell(gx, gz);
        return !!c && c.type === CELL_GRASS && !c.occupied;
    }

    setOccupied(gx, gz, val) {
        const c = this.getCell(gx, gz);
        if (!c) return;
        c.occupied = !!val;
        if (val) this._buildStonePier(gx, gz);
        else this._removeStonePier(gx, gz);
    }

    _buildStonePier(gx, gz) {
        const key = this.cellKey(gx, gz);
        if (this.piers.has(key)) return;
        const { wx, wz } = this.cellToWorld(gx, gz);
        const topY = this.getHeightAt(wx, wz);
        const bottomY = -6.2;
        const totalH = Math.max(1.5, topY - bottomY + 0.12);

        const group = new THREE.Group();
        const core = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE * 0.96, totalH, CELL_SIZE * 0.96), this.brickMaterial);
        core.position.y = bottomY + totalH * 0.5;
        core.castShadow = true;
        core.receiveShadow = true;
        group.add(core);

        const trimMat = new THREE.MeshStandardMaterial({ color: 0x69625b, roughness: 0.9, flatShading: true });
        for (let y = topY - 0.35; y > bottomY + 0.5; y -= 1.15) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE * 1.02, 0.22, CELL_SIZE * 1.02), trimMat);
            band.position.y = y;
            group.add(band);
        }

        group.position.set(wx, 0, wz);
        this.pierGroup.add(group);
        this.piers.set(key, group);
    }

    _removeStonePier(gx, gz) {
        const key = this.cellKey(gx, gz);
        const m = this.piers.get(key);
        if (!m) return;
        this.pierGroup.remove(m);
        this.piers.delete(key);
    }

    _initStartingValley() {
        this._placeHeartChunk(0, 0);

        const scenicCoords = [[-1, 0], [0, 1], [-1, 1], [1, 1], [-1, -1]];
        for (const [cx, cz] of scenicCoords) {
            this.placeTemplateChunk(cx, cz, PLAINS_SCENIC_TEMPLATE, 0, 'plains', true);
        }

        this.placeTemplateChunk(0, -1, CHUNK_TEMPLATES[3], 0, 'plains', true);
        this.placeTemplateChunk(1, 0, CHUNK_TEMPLATES[0], 1, 'plains', true);

        this._rebuildPortals();
        this.recomputeFlowField();
    }

    // ---- MONUMENTAL CITADEL PLAZA (Set Back Deep Into the Southwest Grass Plains!) ----
    _placeHeartChunk(cx, cz) {
        const baseGx = cx * CHUNK_CELLS - CHUNK_CELLS / 2; // -3..+2
        const baseGz = cz * CHUNK_CELLS - CHUNK_CELLS / 2;

        for (let lz = 0; lz < CHUNK_CELLS; lz++) {
            for (let lx = 0; lx < CHUNK_CELLS; lx++) {
                const gx = baseGx + lx;
                const gz = baseGz + lz;
                // Great Book sits deep in the SW plains (lx 0..2, lz 3..5 -> centered at (-3, +3))
                const isCitadel = lx >= 0 && lx <= 2 && lz >= 3 && lz <= 5;
                // Clean stone road curving along North (lx 2..3, lz 0..2) & East (lx 3..5, lz 2..3) to Citadel gate!
                const isNorthRoad = (lx === 2 || lx === 3) && lz <= 2;
                const isEastRoad = (lz === 2 || lz === 3) && lx >= 3;

                let type = CELL_GRASS;
                let tier = 1;
                if (isCitadel) { type = CELL_HEART; tier = 1; }
                else if (isNorthRoad || isEastRoad) { type = CELL_PATH; tier = 0; }

                this.cells.set(this.cellKey(gx, gz), { type, tier, occupied: false, biome: 'plains', cx, cz });
            }
        }

        const chunk = {
            cx, cz, baseGx, baseGz,
            biome: 'plains',
            exits: [0, 1],
            mesh: null,
            cliffMesh: null,
            decor: null,
            animY: 0,
        };
        this.chunks.set(this.chunkKey(cx, cz), chunk);
        this._stampChunkHeightfield(chunk);
        this._buildChunkMesh(chunk);
        this._buildGreatBook();
        this._updateBounds();
    }

    // ---- THE GREAT BOOK: Grand Stone Monolith + 1-Draw-Call Shader-Atlas Bookshelves ----
    _buildGreatBook() {
        const g = new THREE.Group();
        const stone = new THREE.MeshStandardMaterial({ color: 0x7c766d, roughness: 0.84, flatShading: true });
        const darkStone = new THREE.MeshStandardMaterial({ color: 0x56514b, roughness: 0.9, flatShading: true });
        const oak = new THREE.MeshStandardMaterial({ color: 0x704528, roughness: 0.72 });
        const darkOak = new THREE.MeshStandardMaterial({ color: 0x452817, roughness: 0.82 });
        const brass = new THREE.MeshStandardMaterial({ color: 0xedb95e, roughness: 0.28, metalness: 0.72 });
        const crimson = new THREE.MeshStandardMaterial({ color: 0xa82828, roughness: 0.55 });
        const page = new THREE.MeshStandardMaterial({
            color: 0xfbf2dc,
            roughness: 0.8,
            emissive: 0x5c3e12,
            emissiveIntensity: 0.32,
        });
        const glow = new THREE.MeshStandardMaterial({
            color: 0xffe48c,
            emissive: 0xffae33,
            emissiveIntensity: 1.25,
            roughness: 0.2,
        });

        this._gbMats = { oak, darkOak, brass, crimson, page, glow, stone };

        const groundY = this.getHeightAt(this.heartX, this.heartZ);

        // GRAND STONE FOUNDATION PIER going all the way down to y = -7.5!
        const pierH = groundY + 7.5 + 0.55;
        const monolith = new THREE.Mesh(new THREE.BoxGeometry(6.2, pierH, 6.2), darkStone);
        monolith.position.y = -7.5 + pierH * 0.5 - groundY;
        monolith.castShadow = true;
        monolith.receiveShadow = true;
        g.add(monolith);

        // Stepped carved stone sanctuary plaza nested proudly inside the grass plains
        const plaza1 = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.55, 6.5), stone);
        plaza1.position.y = 0.28;
        plaza1.receiveShadow = true;
        g.add(plaza1);

        const plaza2 = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.45, 0.55, 8), stone);
        plaza2.position.y = 0.82;
        plaza2.castShadow = true;
        plaza2.receiveShadow = true;
        g.add(plaza2);

        const trim = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.9, 0.2, 8), brass);
        trim.position.y = 1.18;
        g.add(trim);

        const storiesGroup = new THREE.Group();
        storiesGroup.position.y = 1.28;
        g.add(storiesGroup);

        // Single 1-Draw-Call InstancedMesh with Book-Spine Shader Atlas for ALL shelf books!
        const spineAtlas = createBookSpineAtlas();
        const shelfBookMat = new THREE.MeshStandardMaterial({
            map: spineAtlas,
            roughness: 0.55,
            metalness: 0.12,
        });
        const shelfInstMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), shelfBookMat, MAX_SHELF_BOOKS);
        shelfInstMesh.frustumCulled = false;
        const white = new THREE.Color(1, 1, 1);
        for (let i = 0; i < MAX_SHELF_BOOKS; i++) {
            shelfInstMesh.setMatrixAt(i, this._hidden);
            shelfInstMesh.setColorAt(i, white);
        }
        shelfInstMesh.position.y = 1.28;
        g.add(shelfInstMesh);

        // Floating Great Book Summit
        const summit = new THREE.Group();
        const cradle = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.78, 0.7, 8), brass);
        cradle.position.y = 0.35;
        summit.add(cradle);

        const leftWing = new THREE.Group();
        leftWing.position.set(0, 1.15, 0);
        const lCover = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.14, 1.65), crimson);
        lCover.position.set(-0.62, 0, 0);
        const lPages = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.18, 1.54), page);
        lPages.position.set(-0.56, 0.13, 0);
        const lTrim = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.05, 1.68), brass);
        lTrim.position.set(-0.62, -0.05, 0);
        leftWing.add(lCover, lPages, lTrim);

        const rightWing = new THREE.Group();
        rightWing.position.set(0, 1.15, 0);
        const rCover = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.14, 1.65), crimson);
        rCover.position.set(0.62, 0, 0);
        const rPages = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.18, 1.54), page);
        rPages.position.set(0.56, 0.13, 0);
        const rTrim = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.05, 1.68), brass);
        rTrim.position.set(0.62, -0.05, 0);
        rightWing.add(rCover, rPages, rTrim);

        const spine = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 1.68), brass);
        spine.position.set(0, 1.1, 0);

        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.065, 8, 24), glow);
        halo.position.set(0, 2.25, 0);
        halo.rotation.x = Math.PI / 2;

        summit.add(leftWing, rightWing, spine, halo);
        g.add(summit);

        const hitMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(2.8, 3.0, 5.5, 8),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        hitMesh.position.y = 2.75;
        hitMesh.userData = { isGreatBook: true };
        g.add(hitMesh);

        g.position.set(this.heartX, groundY, this.heartZ);

        this.greatBook.root = g;
        this.greatBook.storiesGroup = storiesGroup;
        this.greatBook.shelfInstMesh = shelfInstMesh;
        this.greatBook.summitGroup = summit;
        this.greatBook.leftWing = leftWing;
        this.greatBook.rightWing = rightWing;
        this.greatBook.halo = halo;
        this.greatBook.hitMesh = hitMesh;

        this._addGreatBookStoryMesh(1);
        this.decorGroup.add(g);
    }

    _addGreatBookStoryMesh(storyIndex) {
        const { oak, darkOak, brass, glow } = this._gbMats;
        const storyH = 2.15;
        const yBase = (storyIndex - 1) * storyH;
        const radius = Math.max(1.55, 2.22 - Math.min(storyIndex - 1, 8) * 0.05);

        const story = new THREE.Group();
        story.position.y = yBase;

        const backing = new THREE.Mesh(new THREE.CylinderGeometry(radius - 0.16, radius - 0.14, storyH, 8), darkOak);
        backing.position.y = storyH * 0.5;
        backing.castShadow = true;
        story.add(backing);

        for (const sy of [0.16, storyH * 0.48, storyH * 0.88]) {
            const ledge = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.14, radius + 0.14, 0.11, 8), oak);
            ledge.position.y = sy;
            story.add(ledge);
        }

        const cornice = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.24, radius + 0.18, 0.12, 8), brass);
        cornice.position.y = storyH;
        story.add(cornice);

        const palette = [0xd64038, 0x3b72c9, 0x39a368, 0xe69f30, 0x9152d6, 0xc7527a, 0x4ca6b8, 0xd4c268];
        const baseWorldY = this.greatBook.root.position.y + 1.28;
        const dummy = new THREE.Object3D();
        const col = new THREE.Color();
        const inst = this.greatBook.shelfInstMesh;

        for (let face = 0; face < 8; face++) {
            const ang = (face / 8) * Math.PI * 2;
            const fnx = Math.cos(ang);
            const fnz = Math.sin(ang);
            const tx = -fnz;
            const tz = fnx;

            const cornerAng = ang + Math.PI / 8;
            const pil = new THREE.Mesh(new THREE.BoxGeometry(0.16, storyH, 0.24), oak);
            pil.position.set(Math.cos(cornerAng) * (radius + 0.04), storyH * 0.5, Math.sin(cornerAng) * (radius + 0.04));
            pil.rotation.y = -cornerAng;
            story.add(pil);

            if (face % 2 === 0) {
                const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.14), glow);
                lamp.position.set(Math.cos(cornerAng) * (radius + 0.18), storyH * 0.82, Math.sin(cornerAng) * (radius + 0.18));
                story.add(lamp);
            }

            // Pack 2 rows of 6 detailed atlas-textured books into the single InstancedMesh!
            const rowYs = [0.22, storyH * 0.54];
            for (let row = 0; row < 2; row++) {
                const booksInRow = 6;
                const rowWidth = radius * 0.68;
                for (let b = 0; b < booksInRow; b++) {
                    const idx = this.greatBook.shelfBooks.length;
                    if (idx >= MAX_SHELF_BOOKS) break;

                    const u = ((b + 0.5) / booksInRow - 0.5) * rowWidth;
                    const bh = 0.44 + ((face * 7 + b * 13 + row * 5 + storyIndex) % 5) * 0.045;
                    const bt = 0.13 + ((b + face) % 3) * 0.022;
                    const bd = 0.28;
                    const colorHex = palette[(face * 3 + b + row * 2 + storyIndex) % palette.length];

                    const lx = fnx * (radius - 0.01) + tx * u;
                    const ly = yBase + rowYs[row] + bh * 0.5;
                    const lz = fnz * (radius - 0.01) + tz * u;

                    dummy.position.set(lx, ly, lz);
                    dummy.rotation.set(0, -ang + Math.PI / 2, 0);
                    dummy.scale.set(bt, bh, bd);
                    dummy.updateMatrix();

                    inst.setMatrixAt(idx, dummy.matrix);
                    inst.setColorAt(idx, col.setHex(colorHex));

                    this.greatBook.shelfBooks.push({
                        idx,
                        matrix: dummy.matrix.clone(),
                        worldPos: new THREE.Vector3(this.heartX + lx, baseWorldY + ly, this.heartZ + lz),
                        color: colorHex,
                        borrowed: false,
                        storyUid: null,
                    });
                }
            }
        }

        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        this.greatBook.storiesGroup.add(story);

        const topLocalY = 1.28 + storyIndex * storyH;
        this.greatBook.summitGroup.position.y = topLocalY;
        this.greatBook.summitY = this.greatBook.root.position.y + topLocalY + 1.5;

        const totalH = topLocalY + 3.0;
        this.greatBook.hitMesh.scale.y = totalH / 5.5;
        this.greatBook.hitMesh.position.y = totalH * 0.5;
    }

    borrowShelfBook() {
        const avail = this.greatBook.shelfBooks.filter(sb => !sb.borrowed && !sb.storyUid);
        if (avail.length === 0) return null;
        const pick = avail[Math.floor(Math.random() * avail.length)];
        pick.borrowed = true;
        this.greatBook.shelfInstMesh.setMatrixAt(pick.idx, this._hidden);
        this.greatBook.shelfInstMesh.instanceMatrix.needsUpdate = true;
        return pick;
    }

    returnShelfBook(slot) {
        if (!slot) return;
        slot.borrowed = false;
        this.greatBook.shelfInstMesh.setMatrixAt(slot.idx, slot.matrix);
        this.greatBook.shelfInstMesh.instanceMatrix.needsUpdate = true;
    }

    /**
     * Reserves a physical book slot on The Great Book's shelves for a harvested Story!
     * Tints that slot brightly to the Story's color once the flying Story book arrives.
     */
    reserveStoryShelfSlot(story) {
        const avail = this.greatBook.shelfBooks.filter(sb => !sb.borrowed && !sb.storyUid);
        if (avail.length === 0) return null;
        const pick = avail[Math.floor(Math.random() * avail.length)];
        pick.storyUid = story.uid;
        return pick;
    }

    commitStoryOnShelf(slot, colorHex) {
        if (!slot) return;
        const c = new THREE.Color(colorHex);
        this.greatBook.shelfInstMesh.setColorAt(slot.idx, c);
        if (this.greatBook.shelfInstMesh.instanceColor) this.greatBook.shelfInstMesh.instanceColor.needsUpdate = true;
    }

    takeStoryFromShelf(storyUid) {
        const slot = this.greatBook.shelfBooks.find(sb => sb.storyUid === storyUid);
        if (!slot) return null;
        slot.storyUid = null;
        // Restore normal spine tint
        this.greatBook.shelfInstMesh.setColorAt(slot.idx, new THREE.Color(slot.color));
        if (this.greatBook.shelfInstMesh.instanceColor) this.greatBook.shelfInstMesh.instanceColor.needsUpdate = true;
        return slot;
    }

    upgradeGreatBook() {
        const gb = this.greatBook;
        gb.tier += 1;
        gb.maxPages += 10;
        gb.courierSpeedMult = 1.0 + (gb.tier - 1) * 0.20;
        gb.maxCouriers = 5 + (gb.tier - 1) * 2;
        gb.upgradeCost = Math.round(110 * Math.pow(1.42, gb.tier - 1));
        this._addGreatBookStoryMesh(gb.tier);
        return { tier: gb.tier, pagesAdded: 10, unlockedPortals: gb.tier === 2 };
    }

    getGreatBookSummitPos(out = new THREE.Vector3()) {
        return out.set(this.heartX, this.greatBook.summitY, this.heartZ);
    }

    // ---- STRICT PORTAL-COLLISION & DEAD-END PREVENTION ----
    validateTilePlacement(slot, template, rot) {
        if (!slot || !template) return { valid: false, reason: 'No slot' };

        // 1. Forbid placing into a cell targeted by MULTIPLE existing portals (would cancel both!)
        const portalsIntoSlot = this.portals.filter(p => {
            const d = DIRS[p.dir];
            return p.cx + d.dx === slot.cx && p.cz + d.dz === slot.cz;
        });
        if (portalsIntoSlot.length > 1) {
            return { valid: false, reason: 'Two portals face this space — cannot smash portals together!' };
        }

        // 2. Entry check: canonical South entry (2) rotated must connect to slot.entryDir
        const rotEntry = (2 + rot) & 3;
        const rotExits = template.exits.map(e => (e + rot) & 3);
        const allOpenings = [rotEntry, ...rotExits];
        if (!allOpenings.includes(slot.entryDir)) {
            return { valid: false, reason: 'Road entrance must connect to the frontier portal' };
        }

        // 3. Every new exit MUST point into an empty chunk that NO other portal already targets!
        let newOpenPortals = 0;
        for (const dir of allOpenings) {
            if (dir === slot.entryDir) continue;
            const d = DIRS[dir];
            const tx = slot.cx + d.dx;
            const tz = slot.cz + d.dz;
            if (this.chunks.has(this.chunkKey(tx, tz))) {
                return { valid: false, reason: 'Exit smashes into an existing tile (rotate with R)' };
            }
            // Check if another portal already points into (tx, tz) — prevents head-on portal collisions!
            const clashesOtherPortal = this.portals.some(p => {
                const pd = DIRS[p.dir];
                return p.cx + pd.dx === tx && p.cz + pd.dz === tz;
            });
            if (clashesOtherPortal) {
                return { valid: false, reason: 'Exit would collide with another portal (rotate with R)' };
            }
            newOpenPortals++;
        }

        // 4. Guarantee at least 1 active portal remains on the map!
        const remainingOtherPortals = this.portals.length - portalsIntoSlot.length;
        if (remainingOtherPortals + newOpenPortals < 1) {
            return { valid: false, reason: 'Cannot seal off the last spawn portal!' };
        }

        return { valid: true, reason: 'Valid placement' };
    }

    getValidRotations(slot, template) {
        const valids = [];
        for (let r = 0; r < 4; r++) {
            if (this.validateTilePlacement(slot, template, r).valid) valids.push(r);
        }
        return valids;
    }

    _pickBiomeForDistance(maxFrontierDist) {
        const eligible = Object.values(BIOMES).filter(b => b.minDist <= maxFrontierDist);
        if (eligible.length <= 1) return 'plains';
        const nonPlains = eligible.filter(b => b.id !== 'plains');
        if (nonPlains.length && this.rng() < 0.72) {
            return nonPlains[Math.floor(this.rng() * nonPlains.length)].id;
        }
        return 'plains';
    }

    generateTileDraft(waveNumber) {
        const slots = this.getFrontierSlots();
        let maxDist = 1;
        for (const s of slots) {
            const d = Math.max(Math.abs(s.cx), Math.abs(s.cz));
            if (d > maxDist) maxDist = d;
        }

        const pool = [...CHUNK_TEMPLATES];
        const choices = [];
        for (let i = 0; i < 3; i++) {
            const pickIdx = Math.floor(this.rng() * pool.length);
            const tpl = pool.splice(pickIdx, 1)[0] || CHUNK_TEMPLATES[0];
            const biomeId = this._pickBiomeForDistance(maxDist);
            const biome = BIOMES[biomeId];
            const tierBoost = biome.tierBonus + (waveNumber >= 5 && this.rng() < 0.35 ? 1 : 0);

            choices.push({
                ...tpl,
                biome: biomeId,
                biomeName: biome.name,
                biomeTag: biome.tag,
                tierBoost,
                draftId: `${tpl.id}_${biomeId}_${waveNumber}_${i}`,
            });
        }
        return choices;
    }

    getFrontierSlots() {
        const slots = [];
        const seen = new Set();
        for (const p of this.portals) {
            const d = DIRS[p.dir];
            const ncx = p.cx + d.dx;
            const ncz = p.cz + d.dz;
            const key = this.chunkKey(ncx, ncz);
            if (this.chunks.has(key) || seen.has(key)) continue;
            seen.add(key);
            slots.push({
                cx: ncx, cz: ncz, entryDir: d.opp,
                wx: ncx * CHUNK_SIZE, wz: ncz * CHUNK_SIZE,
            });
        }
        return slots;
    }

    buildTileGhost(template, rot, isValid = true) {
        const group = new THREE.Group();
        const biome = BIOMES[template.biome || 'plains'] || BIOMES.plains;
        const pathSet = new Set(template.path.map(([x, z]) => `${x},${z}`));
        const waterSet = new Set((template.water || []).map(([x, z]) => `${x},${z}`));

        const matRoad = new THREE.MeshBasicMaterial({ color: isValid ? new THREE.Color(...biome.pathCol) : 0xe04848, transparent: true, opacity: 0.78 });
        const matWater = new THREE.MeshBasicMaterial({ color: isValid ? (template.biome === 'lava' ? 0xff5a24 : 0x5cc4ff) : 0xe04848, transparent: true, opacity: 0.8 });
        const matGrass = new THREE.MeshBasicMaterial({ color: isValid ? new THREE.Color(...biome.grassLow) : 0xb83535, transparent: true, opacity: 0.65 });
        const matHigh = new THREE.MeshBasicMaterial({ color: isValid ? new THREE.Color(...biome.grassHigh) : 0xd94242, transparent: true, opacity: 0.76 });
        const matArrow = new THREE.MeshBasicMaterial({ color: isValid ? 0xd68cff : 0xff5c5c, transparent: true, opacity: 0.94 });

        for (let lz = 0; lz < CHUNK_CELLS; lz++) {
            for (let lx = 0; lx < CHUNK_CELLS; lx++) {
                const [rx, rz] = rotateLocal(lx, lz, rot);
                const key = `${lx},${lz}`;
                const isRoad = pathSet.has(key);
                const isWater = waterSet.has(key);
                const tier = Math.min(4, template.tiers[lz][lx] + (template.tierBoost || 0));
                const h = isRoad ? 0.32 : (isWater ? 0.16 : 0.48 + tier * 0.9);
                const mat = isRoad ? matRoad : (isWater ? matWater : (tier >= 2 ? matHigh : matGrass));

                const box = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.12, h, CELL_SIZE - 0.12), mat);
                box.position.set((rx - (CHUNK_CELLS - 1) * 0.5) * CELL_SIZE, h * 0.5, (rz - (CHUNK_CELLS - 1) * 0.5) * CELL_SIZE);
                group.add(box);
            }
        }

        const coneGeo = new THREE.ConeGeometry(0.65, 1.5, 4);
        coneGeo.rotateX(Math.PI / 2);
        for (const ex of template.exits) {
            const dirIdx = (ex + rot) & 3;
            const d = DIRS[dirIdx];
            const arrow = new THREE.Mesh(coneGeo, matArrow);
            arrow.position.set(d.dx * (CHUNK_SIZE * 0.52), 1.45, d.dz * (CHUNK_SIZE * 0.52));
            arrow.lookAt(arrow.position.x + d.dx, 1.45, arrow.position.z + d.dz);
            group.add(arrow);
        }
        return group;
    }

    placeTemplateChunk(cx, cz, template, rot, biomeOverride = null, instant = false) {
        const biomeId = biomeOverride || template.biome || 'plains';
        const baseGx = cx * CHUNK_CELLS - CHUNK_CELLS / 2;
        const baseGz = cz * CHUNK_CELLS - CHUNK_CELLS / 2;

        for (let lz = 0; lz < CHUNK_CELLS; lz++) {
            for (let lx = 0; lx < CHUNK_CELLS; lx++) {
                const [rx, rz] = rotateLocal(lx, lz, rot);
                const gx = baseGx + rx;
                const gz = baseGz + rz;
                const tier = Math.min(4, template.tiers[lz][lx] + (template.tierBoost || 0));
                this.cells.set(this.cellKey(gx, gz), {
                    type: CELL_GRASS, tier, occupied: false, biome: biomeId, cx, cz,
                });
            }
        }

        for (const [lx, lz] of template.path) {
            const [rx, rz] = rotateLocal(lx, lz, rot);
            const c = this.getCell(baseGx + rx, baseGz + rz);
            if (c) { c.type = CELL_PATH; c.tier = 0; }
        }

        const hasOceanBonus = biomeId === 'ocean';
        const waterList = template.water ? [...template.water] : [];
        if (hasOceanBonus && waterList.length === 0) {
            waterList.push([0, 2], [1, 2], [0, 3], [5, 3]);
        }

        for (const [lx, lz] of waterList) {
            const [rx, rz] = rotateLocal(lx, lz, rot);
            const c = this.getCell(baseGx + rx, baseGz + rz);
            if (c && c.type !== CELL_PATH) {
                c.type = biomeId === 'lava' ? CELL_LAVA : CELL_WATER;
            }
        }

        // Guaranteed vivid molten lava pools in Obsidian Caldera!
        if (biomeId === 'lava') {
            for (let lz = 0; lz < CHUNK_CELLS; lz++) {
                for (let lx = 0; lx < CHUNK_CELLS; lx++) {
                    const gx = baseGx + lx;
                    const gz = baseGz + lz;
                    const c = this.getCell(gx, gz);
                    if (c && c.type === CELL_GRASS && this.rng() < 0.24) {
                        c.type = CELL_LAVA;
                    }
                    if (c && c.type === CELL_LAVA && this.lavaCells.length < MAX_LAVA_CELLS) {
                        const { wx, wz } = this.cellToWorld(gx, gz);
                        this.lavaCells.push({ gx, gz, wx, wz, phase: this.rng() * 6.28 });
                    }
                }
            }
        }

        if (biomeId !== 'lava') {
            let sp = template.spring;
            if (!sp && hasOceanBonus) sp = [0, 2];
            if (sp) {
                const [rx, rz] = rotateLocal(sp[0], sp[1], rot);
                const hx = (baseGx + rx) * SUB_PER_CELL + 1;
                const hz = (baseGz + rz) * SUB_PER_CELL + 1;
                this.springs.push({ hx, hz, rate: hasOceanBonus ? 2.1 : 1.5 });
            }
        }

        const rotatedExits = (template.exits || []).map(e => (e + rot) & 3);
        const chunk = {
            cx, cz, baseGx, baseGz,
            biome: biomeId,
            exits: rotatedExits,
            mesh: null,
            cliffMesh: null,
            decor: null,
            animY: 0,
            dropTimer: instant ? 0 : 0.72,
        };
        this.chunks.set(this.chunkKey(cx, cz), chunk);

        this._stampChunkHeightfield(chunk);
        this._buildChunkMesh(chunk);
        this._buildChunkDecor(chunk);
        this._syncNeighbors(cx, cz);

        if (!instant) {
            this._spawnCellByCellSkyDrop(chunk);
        }

        this._rebuildPortals();
        this.recomputeFlowField();
        this._updateBounds();
        this.onChunkAdded(chunk);
        return chunk;
    }

    // ---- JUICY CELL-BY-CELL SKY-DROP ANIMATION ----
    _spawnCellByCellSkyDrop(chunk) {
        chunk.mesh.visible = false;
        const biome = BIOMES[chunk.biome] || BIOMES.plains;
        const boxGeo = new THREE.BoxGeometry(CELL_SIZE * 0.94, 1.4, CELL_SIZE * 0.94);

        for (let lz = 0; lz < CHUNK_CELLS; lz++) {
            for (let lx = 0; lx < CHUNK_CELLS; lx++) {
                const gx = chunk.baseGx + lx;
                const gz = chunk.baseGz + lz;
                const c = this.getCell(gx, gz);
                const { wx, wz } = this.cellToWorld(gx, gz);
                const targetY = this.getHeightAt(wx, wz) - 0.55;

                const col = c && c.type === CELL_PATH
                    ? new THREE.Color(...biome.pathCol)
                    : (c && c.type === CELL_LAVA ? new THREE.Color(0xff5a1a) : new THREE.Color(...biome.grassHigh));
                const m = new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({ color: col, roughness: 0.85, flatShading: true }));
                const delay = (lx + lz) * 0.032 + Math.random() * 0.04;
                m.position.set(wx, targetY + 18 + Math.random() * 4, wz);
                this.dropGroup.add(m);

                this.fallingCells.push({
                    mesh: m,
                    chunk,
                    targetY,
                    delay,
                    vy: 0,
                    done: false,
                });
            }
        }
    }

    _updateSkyDrops(dt) {
        for (let i = this.fallingCells.length - 1; i >= 0; i--) {
            const fc = this.fallingCells[i];
            if (fc.delay > 0) {
                fc.delay -= dt;
                continue;
            }
            fc.vy -= 72 * dt;
            fc.mesh.position.y += fc.vy * dt;
            if (fc.mesh.position.y <= fc.targetY) {
                this.dropGroup.remove(fc.mesh);
                fc.mesh.material.dispose();
                this.fallingCells.splice(i, 1);
            }
        }

        for (const ch of this.chunks.values()) {
            if (ch.dropTimer > 0) {
                ch.dropTimer -= dt;
                if (ch.dropTimer <= 0) {
                    ch.mesh.visible = true;
                }
            }
        }
    }

    _stampChunkHeightfield(chunk) {
        const hStartX = chunk.baseGx * SUB_PER_CELL;
        const hStartZ = chunk.baseGz * SUB_PER_CELL;

        for (let dz = 0; dz <= CHUNK_SEGS; dz++) {
            for (let dx = 0; dx <= CHUNK_SEGS; dx++) {
                const hx = hStartX + dx;
                const hz = hStartZ + dz;

                let sumH = 0;
                let count = 0;
                for (let oz = -1; oz <= 0; oz++) {
                    for (let ox = -1; ox <= 0; ox++) {
                        const gx = Math.floor((hx + ox * 0.5) / SUB_PER_CELL);
                        const gz = Math.floor((hz + oz * 0.5) / SUB_PER_CELL);
                        const c = this.getCell(gx, gz);
                        if (!c || c.type === CELL_EMPTY) continue;

                        let h = c.tier * 1.1;
                        if (c.type === CELL_PATH) h = 0.08;
                        else if (c.type === CELL_WATER || c.type === CELL_LAVA) h = -0.35;
                        else if (c.type === CELL_HEART) h = 1.15;
                        else {
                            const noise = Math.sin(hx * 0.55 + this.seed) * Math.cos(hz * 0.55 - this.seed * 0.5);
                            h += 0.32 + noise * 0.14;
                        }
                        sumH += h;
                        count++;
                    }
                }

                const isOuterRim = count < 4;
                const base = count > 0 ? (sumH / count) - (isOuterRim ? 0.16 : 0) : 0;

                const key = this.vertKey(hx, hz);
                const existing = this.verts.get(key);
                if (existing) existing.base = base;
                else this.verts.set(key, { base, deform: 0, scorch: 0 });
            }
        }
    }

    _buildChunkMesh(chunk) {
        const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, CHUNK_SEGS, CHUNK_SEGS);
        geo.rotateX(-Math.PI / 2);

        const pos = geo.attributes.position;
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));

        const mesh = new THREE.Mesh(geo, this.terrainMaterial);
        mesh.position.set(chunk.cx * CHUNK_SIZE, 0, chunk.cz * CHUNK_SIZE);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        mesh.userData = { cx: chunk.cx, cz: chunk.cz, isTerrain: true };

        const cliffMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.cliffMaterial);
        cliffMesh.castShadow = true;
        cliffMesh.receiveShadow = true;
        mesh.add(cliffMesh);

        chunk.mesh = mesh;
        chunk.cliffMesh = cliffMesh;
        this._syncChunkGeometry(chunk);
        this.terrainGroup.add(mesh);
    }

    _buildChunkDecor(chunk) {
        const g = new THREE.Group();
        const biome = chunk.biome;
        const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3a22, roughness: 0.9 });
        const leafMat = new THREE.MeshStandardMaterial({
            color: biome === 'mountains' ? 0x2a5738 : (biome === 'ocean' ? 0x3b8a52 : 0x3d7a2c),
            roughness: 0.85,
            flatShading: true,
        });
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x7c7870, roughness: 0.9, flatShading: true });
        const marbleMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.72, flatShading: true });
        const emberMat = new THREE.MeshBasicMaterial({ color: 0xff6b2b });

        for (let lz = 0; lz < CHUNK_CELLS; lz++) {
            for (let lx = 0; lx < CHUNK_CELLS; lx++) {
                const gx = chunk.baseGx + lx;
                const gz = chunk.baseGz + lz;
                const c = this.getCell(gx, gz);
                if (!c || c.type !== CELL_GRASS) continue;

                const r = this.rng();
                if (r > 0.28) continue;

                const { wx, wz } = this.cellToWorld(gx, gz);
                const px = wx + (this.rng() > 0.5 ? 1 : -1) * 0.62;
                const pz = wz + (this.rng() > 0.5 ? 1 : -1) * 0.62;
                const py = this.getHeightAt(px, pz);
                const rx = px - chunk.cx * CHUNK_SIZE;
                const rz = pz - chunk.cz * CHUNK_SIZE;

                if (biome === 'ruins' && r < 0.14) {
                    const h = 1.1 + this.rng() * 1.4;
                    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, h, 7), marbleMat);
                    col.position.set(rx, py + h * 0.5, rz);
                    col.castShadow = true;
                    g.add(col);
                } else if (biome === 'lava' && r < 0.16) {
                    const h = 0.8 + this.rng() * 0.9;
                    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.24, h, 5), emberMat);
                    sp.position.set(rx, py + h * 0.45, rz);
                    g.add(sp);
                } else if (r < 0.16 && biome !== 'lava') {
                    const tree = new THREE.Group();
                    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.75, 5), trunkMat);
                    trunk.position.y = 0.35;
                    const crown = biome === 'mountains'
                        ? new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.25, 6), leafMat)
                        : new THREE.Mesh(new THREE.DodecahedronGeometry(0.48, 0), leafMat);
                    crown.position.y = biome === 'mountains' ? 1.1 : 0.95;
                    crown.castShadow = true;
                    tree.add(trunk, crown);
                    tree.position.set(rx, py, rz);
                    g.add(tree);
                } else {
                    const s = 0.22 + this.rng() * 0.26;
                    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), stoneMat);
                    rock.position.set(rx, py + s * 0.45, rz);
                    rock.scale.set(1.2, 0.75, 1.0);
                    rock.castShadow = true;
                    g.add(rock);
                }
            }
        }
        chunk.decor = g;
        chunk.mesh.add(g);
    }

    _rebuildChunkCliffs(chunk) {
        const biome = BIOMES[chunk.biome] || BIOMES.plains;
        const hStartX = chunk.baseGx * SUB_PER_CELL;
        const hStartZ = chunk.baseGz * SUB_PER_CELL;
        const half = CHUNK_SIZE * 0.5;
        const step = CHUNK_SIZE / CHUNK_SEGS;

        const positions = [];
        const colors = [];

        const topLipCol = new THREE.Color(biome.lipCol);
        const dirtCol = new THREE.Color(biome.dirtCol);
        const rockCol = new THREE.Color(biome.rockCol);
        const underCol = new THREE.Color(0x201b1c);

        const pushTri = (ax, ay, az, ac, bx, by, bz, bc, cx, cy, cz, cc) => {
            positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
            colors.push(ac.r, ac.g, ac.b, bc.r, bc.g, bc.b, cc.r, cc.g, cc.b);
        };

        const sampleTopY = (dx, dz) => {
            const v = this.getVert(hStartX + dx, hStartZ + dz);
            return v ? (v.base + v.deform) : 0;
        };
        const bottomY = (hx, hz) => -4.8 + Math.sin(hx * 0.7 + hz * 0.6) * 0.65 + Math.cos(hx * 0.35 - hz * 0.9) * 0.45;

        const addEdgeWall = (getPoint, hasNeighbor) => {
            if (hasNeighbor) return;
            for (let i = 0; i < CHUNK_SEGS; i++) {
                const a = getPoint(i);
                const b = getPoint(i + 1);
                const ayMid = a.y - 1.25;
                const byMid = b.y - 1.25;
                const ayBot = bottomY(a.hx, a.hz);
                const byBot = bottomY(b.hx, b.hz);

                const axBot = a.lx * 0.86, azBot = a.lz * 0.86;
                const bxBot = b.lx * 0.86, bzBot = b.lz * 0.86;

                pushTri(a.lx, a.y, a.lz, topLipCol, b.lx, b.y, b.lz, topLipCol, a.lx, ayMid, a.lz, dirtCol);
                pushTri(b.lx, b.y, b.lz, topLipCol, b.lx, byMid, b.lz, dirtCol, a.lx, ayMid, a.lz, dirtCol);
                pushTri(a.lx, ayMid, a.lz, dirtCol, b.lx, byMid, b.lz, dirtCol, axBot, ayBot, azBot, rockCol);
                pushTri(b.lx, byMid, b.lz, dirtCol, bxBot, byBot, bzBot, rockCol, axBot, ayBot, azBot, rockCol);
                pushTri(axBot, ayBot, azBot, rockCol, bxBot, byBot, bzBot, rockCol, 0, -6.4, 0, underCol);
            }
        };

        const hasN = this.chunks.has(this.chunkKey(chunk.cx, chunk.cz - 1));
        const hasS = this.chunks.has(this.chunkKey(chunk.cx, chunk.cz + 1));
        const hasW = this.chunks.has(this.chunkKey(chunk.cx - 1, chunk.cz));
        const hasE = this.chunks.has(this.chunkKey(chunk.cx + 1, chunk.cz));

        addEdgeWall((i) => ({ lx: -half + i * step, lz: -half, y: sampleTopY(i, 0), hx: hStartX + i, hz: hStartZ }), hasN);
        addEdgeWall((i) => {
            const d = CHUNK_SEGS - i;
            return { lx: -half + d * step, lz: half, y: sampleTopY(d, CHUNK_SEGS), hx: hStartX + d, hz: hStartZ + CHUNK_SEGS };
        }, hasS);
        addEdgeWall((i) => {
            const d = CHUNK_SEGS - i;
            return { lx: -half, lz: -half + d * step, y: sampleTopY(0, d), hx: hStartX, hz: hStartZ + d };
        }, hasW);
        addEdgeWall((i) => ({ lx: half, lz: -half + i * step, y: sampleTopY(CHUNK_SEGS, i), hx: hStartX + CHUNK_SEGS, hz: hStartZ + i }), hasE);

        const geo = chunk.cliffMesh.geometry;
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geo.computeVertexNormals();
    }

    _syncChunkGeometry(chunk) {
        const biome = BIOMES[chunk.biome] || BIOMES.plains;
        const geo = chunk.mesh.geometry;
        const pos = geo.attributes.position;
        const col = geo.attributes.color;
        const hStartX = chunk.baseGx * SUB_PER_CELL;
        const hStartZ = chunk.baseGz * SUB_PER_CELL;
        const c = new THREE.Color();

        for (let dz = 0; dz <= CHUNK_SEGS; dz++) {
            for (let dx = 0; dx <= CHUNK_SEGS; dx++) {
                const vi = dz * (CHUNK_SEGS + 1) + dx;
                const hx = hStartX + dx;
                const hz = hStartZ + dz;
                const v = this.getVert(hx, hz) || { base: 0, deform: 0, scorch: 0 };
                const h = v.base + v.deform;
                pos.setY(vi, h);

                const gx = Math.min(chunk.baseGx + CHUNK_CELLS - 1, Math.floor(hx / SUB_PER_CELL));
                const gz = Math.min(chunk.baseGz + CHUNK_CELLS - 1, Math.floor(hz / SUB_PER_CELL));
                const cell = this.getCell(gx, gz);
                const t = cell ? cell.type : CELL_GRASS;

                if (t === CELL_PATH) {
                    const cobble = ((hx + hz) & 1) ? 0.04 : -0.03;
                    c.setRGB(biome.pathCol[0] + cobble, biome.pathCol[1] + cobble, biome.pathCol[2] + cobble);
                } else if (t === CELL_HEART) {
                    c.setRGB(0.62, 0.58, 0.52);
                } else if (t === CELL_WATER) {
                    c.setRGB(0.24, 0.36, 0.34);
                } else if (t === CELL_LAVA) {
                    c.setRGB(0.24, 0.14, 0.12);
                } else {
                    const tn = THREE.MathUtils.clamp(h / 4.2, 0, 1);
                    c.setRGB(
                        biome.grassLow[0] + (biome.grassHigh[0] - biome.grassLow[0]) * tn,
                        biome.grassLow[1] + (biome.grassHigh[1] - biome.grassLow[1]) * tn,
                        biome.grassLow[2] + (biome.grassHigh[2] - biome.grassLow[2]) * tn
                    );
                }

                if (v.deform < -0.08) c.lerp(COL_CRATER, Math.min(1, -v.deform * 0.85) * 0.72);
                if (v.scorch > 0.02) c.lerp(COL_SCORCH, Math.min(0.75, v.scorch));

                col.setXYZ(vi, c.r, c.g, c.b);
            }
        }
        pos.needsUpdate = true;
        col.needsUpdate = true;
        geo.computeVertexNormals();
        this._rebuildChunkCliffs(chunk);
    }

    _syncNeighbors(cx, cz) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const n = this.chunks.get(this.chunkKey(cx + dx, cz + dz));
            if (n) {
                this._stampChunkHeightfield(n);
                this._syncChunkGeometry(n);
            }
        }
    }

    deformTerrain(wx, wz, radius, deltaHeight, scorchAmount = 0, elastic = true) {
        const minHx = Math.floor(wx - radius);
        const maxHx = Math.ceil(wx + radius);
        const minHz = Math.floor(wz - radius);
        const maxHz = Math.ceil(wz + radius);
        const r2 = radius * radius;
        const touchedChunks = new Set();
        const craterVerts = [];

        for (let hz = minHz; hz <= maxHz; hz++) {
            for (let hx = minHx; hx <= maxHx; hx++) {
                const v = this.getVert(hx, hz);
                if (!v) continue;
                const d2 = (hx - wx) ** 2 + (hz - wz) ** 2;
                if (d2 > r2 || hx * hx + hz * hz < 18.0) continue;

                const falloff = Math.cos((Math.sqrt(d2) / radius) * Math.PI * 0.5);
                const applied = deltaHeight * falloff;
                v.deform = THREE.MathUtils.clamp(v.deform + applied, -1.75, 1.5);
                if (scorchAmount > 0) v.scorch = Math.min(1, v.scorch + scorchAmount * falloff);
                if (elastic && applied < -0.02) craterVerts.push(v);

                const gx = Math.floor(hx / SUB_PER_CELL);
                const gz = Math.floor(hz / SUB_PER_CELL);
                const c = this.getCell(gx, gz);
                if (c) touchedChunks.add(this.chunkKey(c.cx, c.cz));
                const cL = this.getCell(gx - 1, gz);
                if (cL) touchedChunks.add(this.chunkKey(cL.cx, cL.cz));
                const cU = this.getCell(gx, gz - 1);
                if (cU) touchedChunks.add(this.chunkKey(cU.cx, cU.cz));
            }
        }

        if (elastic && craterVerts.length > 0) {
            this.activeCraters.push({
                wx, wz, radius,
                verts: craterVerts,
                chunks: Array.from(touchedChunks),
                timer: 2.2,
            });
        }

        for (const key of touchedChunks) {
            const ch = this.chunks.get(key);
            if (ch) this._syncChunkGeometry(ch);
        }
    }

    _updateElasticCraters(dt) {
        for (let i = this.activeCraters.length - 1; i >= 0; i--) {
            const cr = this.activeCraters[i];
            cr.timer -= dt;
            if (cr.timer <= 0) {
                for (const v of cr.verts) {
                    v.deform *= 0.12;
                    if (Math.abs(v.deform) < 0.05) v.deform = 0;
                    v.scorch *= 0.7;
                }
                for (const key of cr.chunks) {
                    const ch = this.chunks.get(key);
                    if (ch) this._syncChunkGeometry(ch);
                }
                this.onCraterPop(cr.wx, cr.wz, cr.radius);
                this.activeCraters.splice(i, 1);
            }
        }
    }

    _rebuildPortals() {
        while (this.portalGroup.children.length) this.portalGroup.remove(this.portalGroup.children[0]);
        this.portals = [];

        const frameMat = new THREE.MeshStandardMaterial({ color: 0x452b54, roughness: 0.45, metalness: 0.4 });
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xedb95e, roughness: 0.35, metalness: 0.7 });
        const glowMat = new THREE.MeshBasicMaterial({ color: 0xc27aff, transparent: true, opacity: 0.84, side: THREE.DoubleSide });

        for (const chunk of this.chunks.values()) {
            for (const dir of chunk.exits) {
                const d = DIRS[dir];
                if (this.chunks.has(this.chunkKey(chunk.cx + d.dx, chunk.cz + d.dz))) continue;

                const wx = chunk.cx * CHUNK_SIZE + d.dx * (CHUNK_SIZE * 0.40);
                const wz = chunk.cz * CHUNK_SIZE + d.dz * (CHUNK_SIZE * 0.40);
                const spawnX = chunk.cx * CHUNK_SIZE + d.dx * (CHUNK_SIZE * 0.22);
                const spawnZ = chunk.cz * CHUNK_SIZE + d.dz * (CHUNK_SIZE * 0.22);
                const wy = this.getHeightAt(wx, wz);

                const arch = new THREE.Group();
                const postL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 2.6, 0.36), frameMat);
                postL.position.set(-1.25, 1.3, 0);
                const postR = postL.clone();
                postR.position.x = 1.25;
                const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.4, 0.5), frameMat);
                lintel.position.set(0, 2.65, 0);
                const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), brassMat);
                crest.position.set(0, 3.05, 0);
                const vortex = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.35), glowMat.clone());
                vortex.position.set(0, 1.3, 0);

                arch.add(postL, postR, lintel, crest, vortex);
                arch.position.set(wx, wy, wz);
                if (dir === 1 || dir === 3) arch.rotation.y = Math.PI / 2;

                this.portalGroup.add(arch);
                this.portals.push({
                    cx: chunk.cx, cz: chunk.cz, dir,
                    wx, wz, wy, spawnX, spawnZ,
                    mesh: arch, vortex, flash: 0,
                });
            }
        }
    }

    flashPortal(portal) { if (portal) portal.flash = 1.0; }

    // ---- STRICT PATH-RESPECTING FLOW-FIELD (High Grass Cost = Books Never Cut Hills!) ----
    recomputeFlowField() {
        this.flow.clear();
        const queue = [];

        for (const [key, c] of this.cells) {
            if (c.type === CELL_HEART) {
                this.flow.set(key, { dist: 0, dx: 0, dz: 0 });
                const [gx, gz] = key.split(',').map(Number);
                queue.push([gx, gz]);
            }
        }

        let head = 0;
        const nDirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        while (head < queue.length) {
            const [gx, gz] = queue[head++];
            const cur = this.flow.get(this.cellKey(gx, gz));

            for (const [dx, dz] of nDirs) {
                const nx = gx + dx;
                const nz = gz + dz;
                const nKey = this.cellKey(nx, nz);
                const nc = this.cells.get(nKey);
                if (!nc || nc.type === CELL_EMPTY) continue;

                // Roads cost 1.0; Grass/Hills cost 60.0 + tier*20 so books STRICTLY respect paths!
                const stepCost = (nc.type === CELL_PATH || nc.type === CELL_HEART) ? 1.0
                    : (nc.type === CELL_WATER || nc.type === CELL_LAVA ? 18.0 : 60.0 + nc.tier * 20.0);
                const nd = cur.dist + stepCost;
                const existing = this.flow.get(nKey);
                if (!existing || nd < existing.dist) {
                    this.flow.set(nKey, { dist: nd, dx: 0, dz: 0 });
                    queue.push([nx, nz]);
                }
            }
        }

        for (const [key, f] of this.flow) {
            const [gx, gz] = key.split(',').map(Number);
            let bestDx = 0, bestDz = 0, bestD = f.dist;
            for (const [dx, dz] of nDirs) {
                const nf = this.flow.get(this.cellKey(gx + dx, gz + dz));
                if (nf && nf.dist < bestD) {
                    bestD = nf.dist;
                    bestDx = dx;
                    bestDz = dz;
                }
            }
            const len = Math.hypot(bestDx, bestDz) || 1;
            f.dx = bestDx / len;
            f.dz = bestDz / len;
        }
    }

    sampleFlow(wx, wz) {
        const { gx, gz } = this.worldToCell(wx, wz);
        const f = this.flow.get(this.cellKey(gx, gz));
        if (!f) {
            const len = Math.hypot(-wx, -wz) || 1;
            return { dx: -wx / len, dz: -wz / len, dist: len };
        }
        return f;
    }

    _updateBounds() {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const ch of this.chunks.values()) {
            const x = ch.cx * CHUNK_SIZE;
            const z = ch.cz * CHUNK_SIZE;
            if (x - 10 < minX) minX = x - 10;
            if (x + 10 > maxX) maxX = x + 10;
            if (z - 10 < minZ) minZ = z - 10;
            if (z + 10 > maxZ) maxZ = z + 10;
        }
        this.bounds = { minX, maxX, minZ, maxZ };
    }

    update(dt, time) {
        this._updateElasticCraters(dt);
        this._updateSkyDrops(dt);

        // Animate glowing molten lava pools
        for (let i = 0; i < this.lavaCells.length; i++) {
            const lc = this.lavaCells[i];
            const gy = this.getHeightAt(lc.wx, lc.wz);
            const pulse = Math.sin(time * 3.8 + lc.phase) * 0.5 + 0.5;
            this._lavaPos.set(lc.wx, gy + 0.14 + pulse * 0.05, lc.wz);
            this._lavaMat.compose(this._lavaPos, this._lavaQuat.identity(), this._lavaScale.set(1, 1, 1));
            this.lavaMesh.setMatrixAt(i, this._lavaMat);
            this._lavaCol.setRGB(1.0, 0.34 + pulse * 0.32, 0.06 + pulse * 0.12);
            this.lavaMesh.setColorAt(i, this._lavaCol);
        }
        if (this.lavaCells.length > 0) {
            this.lavaMesh.instanceMatrix.needsUpdate = true;
            if (this.lavaMesh.instanceColor) this.lavaMesh.instanceColor.needsUpdate = true;
        }

        const gb = this.greatBook;
        if (gb.summitGroup) {
            const flap = 0.28 + Math.sin(time * 2.0) * 0.08;
            gb.leftWing.rotation.z = -flap;
            gb.rightWing.rotation.z = flap;
            gb.summitGroup.rotation.y = Math.sin(time * 0.45) * 0.25;
            gb.halo.rotation.z = time * 1.2;
            gb.halo.position.y = 2.25 + Math.sin(time * 2.5) * 0.1;
        }

        for (let i = 0; i < this.portals.length; i++) {
            const p = this.portals[i];
            if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * 3.5);
            p.vortex.material.opacity = Math.min(1, 0.65 + Math.sin(time * 3.5 + i) * 0.16 + p.flash * 0.35);
            p.vortex.material.color.setHex(p.flash > 0.25 ? 0xf5d4ff : 0xc27aff);
        }
    }
}
