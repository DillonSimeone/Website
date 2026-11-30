/**
 * grass.js — Unbounded Per-Chunk Packed InstancedBufferGeometry Meadow
 *
 * - Builds a Fisher-Yates shuffled instanced grass patch for every discovered chunk
 * - Works infinitely in any direction with zero fixed world-size box
 * - setDensityScale(scale) adjusts geometry.instanceCount across all chunks in 0ms for 60 FPS lock
 * - Biome-tinted blades (lush Plains, alpine Mountains, coastal Ocean, golden Ruins; none on Lava)
 */
import * as THREE from 'three';
import { CHUNK_SIZE, CHUNK_CELLS, CELL_GRASS, BIOMES, mulberry32 } from './world.js';

export class GrassMeadow {
    constructor(scene, world, hardwareProfile = null) {
        this.scene = scene;
        this.world = world;
        this.bladesPerChunk = hardwareProfile && hardwareProfile.tier === 'high' ? 4200
            : (hardwareProfile && hardwareProfile.tier === 'mid' ? 2800 : 1600);
        this.densityScale = hardwareProfile ? hardwareProfile.initialDensityScale : 0.85;

        this.chunkMeshes = new Map(); // "cx,cz" -> { mesh, maxBlades }
        this._initBaseBlade();
        this._initMaterial();

        // Register all starting chunks
        for (const ch of world.chunks.values()) this.registerChunk(ch);
    }

    _initBaseBlade() {
        const segs = 3;
        const positions = [];
        const uvs = [];
        const indices = [];

        for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            if (i < segs) {
                const halfW = (1.0 - t * 0.85) * 0.5;
                positions.push(-halfW, t, 0, halfW, t, 0);
                uvs.push(-1, t, 1, t);
            } else {
                positions.push(0, 1.0, 0);
                uvs.push(0, 1.0);
            }
        }
        for (let i = 0; i < segs - 1; i++) {
            const b = i * 2;
            indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
        const topBase = (segs - 1) * 2;
        indices.push(topBase, topBase + 1, topBase + 2);

        this.basePositions = new Float32Array(positions);
        this.baseUvs = new Float32Array(uvs);
        this.baseIndices = indices;
    }

    _initMaterial() {
        this.uniforms = {
            uTime: { value: 0 },
            uBladeWidth: { value: 0.11 },
            uBladeHeight: { value: 0.62 },
            uWidthComp: { value: 1.0 },
            uSunDir: { value: new THREE.Vector3(0.55, 0.78, 0.35).normalize() },
        };

        this.material = new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            side: THREE.DoubleSide,
            vertexShader: /* glsl */ `
                attribute vec2 aUV;
                attribute vec4 aInstPos;   // x: wx, y: wy, z: wz, w: yaw
                attribute vec4 aInstStyle; // x: heightScale, y: lean, z: flowerSeed, w: tint
                attribute vec3 aInstColor; // biome tip tint

                uniform float uTime;
                uniform float uBladeWidth;
                uniform float uBladeHeight;
                uniform float uWidthComp;

                varying float vT;
                varying float vFlower;
                varying vec3 vTipColor;
                varying vec3 vNormal;

                void main() {
                    float t = aUV.y;
                    float yaw = aInstPos.w;
                    float h = uBladeHeight * aInstStyle.x;
                    float w = uBladeWidth * uWidthComp;

                    float windPhase = aInstPos.x * 0.22 + aInstPos.z * 0.18 + uTime * 2.15;
                    float gust = sin(windPhase) * 0.55 + sin(windPhase * 2.3 + aInstPos.z * 0.35) * 0.25;
                    float bend = (aInstStyle.y + gust * 0.34) * t * t;

                    float c = cos(yaw);
                    float s = sin(yaw);

                    vec3 local = vec3(position.x * w, position.y * h, bend * h);
                    vec3 rotated = vec3(
                        local.x * c - local.z * s,
                        local.y,
                        local.x * s + local.z * c
                    );

                    vec3 worldPos = aInstPos.xyz + rotated + vec3(0.0, -0.04, 0.0);
                    vT = t;
                    vFlower = aInstStyle.z;
                    vTipColor = aInstColor;
                    vNormal = normalize(vec3(-s * 0.35, 0.9, c * 0.35));

                    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform vec3 uSunDir;
                varying float vT;
                varying float vFlower;
                varying vec3 vTipColor;
                varying vec3 vNormal;

                void main() {
                    vec3 colRoot = vTipColor * 0.22;
                    vec3 colMid  = vTipColor * 0.72;
                    vec3 base = mix(colRoot, colMid, smoothstep(0.0, 0.55, vT));
                    base = mix(base, vTipColor * 1.12, smoothstep(0.45, 1.0, vT));

                    if (vFlower > 0.962 && vT > 0.72) {
                        vec3 fCol = vFlower > 0.984 ? vec3(0.98, 0.80, 0.26) : vec3(0.97, 0.92, 0.80);
                        base = mix(base, fCol, smoothstep(0.72, 0.92, vT));
                    }

                    float ndl = max(0.45, dot(normalize(vNormal), uSunDir) * 0.62 + 0.48);
                    gl_FragColor = vec4(base * ndl, 1.0);
                }
            `,
        });
    }

    registerChunk(chunk) {
        const key = this.world.chunkKey(chunk.cx, chunk.cz);
        if (this.chunkMeshes.has(key)) return;
        if (chunk.biome === 'lava') return; // Obsidian Caldera has no grass

        const biome = BIOMES[chunk.biome] || BIOMES.plains;
        const rng = mulberry32((chunk.cx * 73856093) ^ (chunk.cz * 19349663) ^ 4242);

        const pts = [];
        const half = CHUNK_SIZE * 0.5;
        const originX = chunk.cx * CHUNK_SIZE;
        const originZ = chunk.cz * CHUNK_SIZE;

        for (let i = 0; i < this.bladesPerChunk; i++) {
            const wx = originX + (rng() - 0.5) * (CHUNK_SIZE - 0.35);
            const wz = originZ + (rng() - 0.5) * (CHUNK_SIZE - 0.35);
            const cell = this.world.getCellAtWorld(wx, wz);
            if (!cell || cell.type !== CELL_GRASS || cell.occupied) continue;
            const wy = this.world.getHeightAt(wx, wz);
            pts.push({ wx, wy, wz });
        }

        const N = pts.length;
        if (N === 0) return;

        // Deterministic Fisher-Yates shuffle for spatially uniform 0ms density scaling
        for (let i = N - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const tmp = pts[i]; pts[i] = pts[j]; pts[j] = tmp;
        }

        const instPos = new Float32Array(N * 4);
        const instStyle = new Float32Array(N * 4);
        const instColor = new Float32Array(N * 3);

        for (let i = 0; i < N; i++) {
            const p = pts[i];
            const o4 = i * 4;
            const o3 = i * 3;
            instPos[o4] = p.wx;
            instPos[o4 + 1] = p.wy;
            instPos[o4 + 2] = p.wz;
            instPos[o4 + 3] = rng() * Math.PI * 2;

            instStyle[o4] = 0.55 + rng() * 0.72;
            instStyle[o4 + 1] = 0.14 + rng() * 0.28;
            instStyle[o4 + 2] = rng();
            instStyle[o4 + 3] = rng();

            const mixT = rng();
            instColor[o3] = biome.grassLow[0] + (biome.grassHigh[0] - biome.grassLow[0]) * mixT;
            instColor[o3 + 1] = biome.grassLow[1] + (biome.grassHigh[1] - biome.grassLow[1]) * mixT;
            instColor[o3 + 2] = biome.grassLow[2] + (biome.grassHigh[2] - biome.grassLow[2]) * mixT;
        }

        const geo = new THREE.InstancedBufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(this.basePositions, 3));
        geo.setAttribute('aUV', new THREE.Float32BufferAttribute(this.baseUvs, 2));
        geo.setIndex(this.baseIndices);
        geo.setAttribute('aInstPos', new THREE.InstancedBufferAttribute(instPos, 4));
        geo.setAttribute('aInstStyle', new THREE.InstancedBufferAttribute(instStyle, 4));
        geo.setAttribute('aInstColor', new THREE.InstancedBufferAttribute(instColor, 3));
        geo.instanceCount = Math.max(100, Math.floor(N * this.densityScale));

        const mesh = new THREE.Mesh(geo, this.material);
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        this.chunkMeshes.set(key, { mesh, maxBlades: N });
    }

    setDensityScale(scale) {
        this.densityScale = THREE.MathUtils.clamp(scale, 0.10, 1.0);
        this.uniforms.uWidthComp.value = 1.0 + (1.0 - this.densityScale) * 0.42;
        for (const entry of this.chunkMeshes.values()) {
            entry.mesh.geometry.instanceCount = Math.max(80, Math.floor(entry.maxBlades * this.densityScale));
        }
    }

    update(time) {
        this.uniforms.uTime.value = time;
    }
}
