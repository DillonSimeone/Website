/**
 * environment.js — 4 High-Craft Floating-Island World Backgrounds & 3 Lighting Moods
 *
 * 0: Volumetric Clouds — Pure gaseous 12-slice domain-warped FBM volumetric cloud sea (zero spheres!)
 * 1: Sunlit Ocean      — Multi-octave directional wave normals, Fresnel reflection & sparkling sun glints
 * 2: Infinite Meadow   — Crisp rolling sunlit pastoral valley with winding river, golden fields & cloud shadows
 * 3: Astral Archive    — Deep starry cosmos filled with distant Babel Library Towers & flying books arcing between them!
 */
import * as THREE from 'three';

export const BG_MODES = [
    { id: 'clouds', name: 'Volumetric Clouds' },
    { id: 'ocean',  name: 'Sunlit Ocean' },
    { id: 'meadow', name: 'Infinite Meadow' },
    { id: 'astral', name: 'Astral Archive' },
];

export const LIGHT_MOODS = [
    {
        id: 'golden',
        name: 'Golden Hour',
        skyTop: 0x3b78b8,
        skyHorizon: 0xf0c999,
        fogColor: 0xa6bad0,
        fogDensity: 0.0036,
        sunColor: 0xfff3d4,
        sunIntensity: 1.95,
        hemiSky: 0xffeccf,
        hemiGround: 0x5c6878,
        hemiIntensity: 1.15,
        rimColor: 0x8cc0ff,
        rimIntensity: 0.65,
        lanternIntensity: 1.2,
        exposure: 1.15,
    },
    {
        id: 'sunset',
        name: 'Sunset Ember',
        skyTop: 0x362454,
        skyHorizon: 0xf28755,
        fogColor: 0x8a5b68,
        fogDensity: 0.0044,
        sunColor: 0xffa766,
        sunIntensity: 2.0,
        hemiSky: 0xffb894,
        hemiGround: 0x453554,
        hemiIntensity: 1.05,
        rimColor: 0x9678e8,
        rimIntensity: 0.72,
        lanternIntensity: 1.85,
        exposure: 1.12,
    },
    {
        id: 'moonlit',
        name: 'Moonlit Archive',
        skyTop: 0x0b1224,
        skyHorizon: 0x24385c,
        fogColor: 0x162138,
        fogDensity: 0.0048,
        sunColor: 0xb5d0ff,
        sunIntensity: 1.38,
        hemiSky: 0x7fa4e0,
        hemiGround: 0x293247,
        hemiIntensity: 0.95,
        rimColor: 0x5d82c7,
        rimIntensity: 0.6,
        lanternIntensity: 2.8,
        exposure: 1.18,
    },
];

export class EnvironmentSystem {
    constructor(scene, renderer) {
        this.scene = scene;
        this.renderer = renderer;
        this.bgIndex = 0;
        this.moodIndex = 0;

        this.root = new THREE.Group();
        scene.add(this.root);

        this._initLights();
        this._initSkyDome();
        this._initVolumetricGasClouds();
        this._initRealisticOcean();
        this._initPastoralMeadow();
        this._initAstralBabelArchive();

        this.applyBackground(0);
        this.applyMood(0);
    }

    _initLights() {
        this.hemi = new THREE.HemisphereLight(0xffeccf, 0x5c6878, 1.15);
        this.scene.add(this.hemi);

        this.sun = new THREE.DirectionalLight(0xfff3d4, 1.95);
        this.sun.position.set(28, 42, 22);
        this.sun.castShadow = true;
        this.sun.shadow.mapSize.set(2048, 2048);
        this.sun.shadow.camera.near = 6;
        this.sun.shadow.camera.far = 140;
        const sc = 46;
        this.sun.shadow.camera.left = -sc;
        this.sun.shadow.camera.right = sc;
        this.sun.shadow.camera.top = sc;
        this.sun.shadow.camera.bottom = -sc;
        this.sun.shadow.bias = -0.0006;
        this.scene.add(this.sun);

        this.rim = new THREE.DirectionalLight(0x8cc0ff, 0.65);
        this.rim.position.set(-26, 20, -24);
        this.scene.add(this.rim);

        this.heartLight = new THREE.PointLight(0xffcb6b, 1.4, 26, 1.4);
        this.heartLight.position.set(-3, 6.2, 3);
        this.scene.add(this.heartLight);
    }

    _initSkyDome() {
        this.skyUniforms = {
            uTop: { value: new THREE.Color(0x3b78b8) },
            uHorizon: { value: new THREE.Color(0xf0c999) },
            uTime: { value: 0 },
            uStars: { value: 0.0 },
        };
        const skyGeo = new THREE.SphereGeometry(260, 24, 16);
        const skyMat = new THREE.ShaderMaterial({
            uniforms: this.skyUniforms,
            side: THREE.BackSide,
            depthWrite: false,
            vertexShader: /* glsl */ `
                varying vec3 vDir;
                void main() {
                    vDir = normalize(position);
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform vec3 uTop;
                uniform vec3 uHorizon;
                uniform float uTime;
                uniform float uStars;
                varying vec3 vDir;

                float hash(vec2 p) {
                    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
                }

                void main() {
                    float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
                    vec3 col = mix(uHorizon, uTop, smoothstep(0.30, 0.85, h));
                    col = mix(uTop * 0.55, col, smoothstep(0.05, 0.45, h));

                    if (uStars > 0.01) {
                        vec2 uv = vec2(atan(vDir.z, vDir.x), asin(clamp(vDir.y, -1.0, 1.0)));
                        vec2 cell = floor(uv * 55.0);
                        float s = hash(cell);
                        if (s > 0.975) {
                            float tw = 0.5 + 0.5 * sin(uTime * 3.0 + s * 80.0);
                            col += vec3(0.95, 0.90, 1.0) * tw * uStars;
                        }
                    }
                    gl_FragColor = vec4(col, 1.0);
                }
            `,
        });
        this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
        this.root.add(this.skyMesh);
    }

    // ---- 1. PURE VOLUMETRIC GASEOUS CLOUDS (12 Parallax Domain-Warped FBM Gas Slices, ZERO Spheres!) ----
    _initVolumetricGasClouds() {
        this.cloudGroup = new THREE.Group();
        this.cloudUniforms = {
            uTime: { value: 0 },
            uSunCol: { value: new THREE.Color(0xfff4de) },
            uShadowCol: { value: new THREE.Color(0x6e84a8) },
            uHorizonCol: { value: new THREE.Color(0xf0c999) },
        };

        const SLICES = 12;
        const planeGeo = new THREE.PlaneGeometry(420, 420, 1, 1);
        planeGeo.rotateX(-Math.PI / 2);

        for (let i = 0; i < SLICES; i++) {
            const frac = i / (SLICES - 1); // 0 = top wisps, 1 = deep cloud floor
            const y = -8.5 - frac * 14.5;
            const mat = new THREE.ShaderMaterial({
                uniforms: {
                    ...this.cloudUniforms,
                    uFrac: { value: frac },
                },
                transparent: true,
                depthWrite: false,
                vertexShader: /* glsl */ `
                    varying vec2 vXZ;
                    void main() {
                        vec4 wp = modelMatrix * vec4(position, 1.0);
                        vXZ = wp.xz;
                        gl_Position = projectionMatrix * viewMatrix * wp;
                    }
                `,
                fragmentShader: /* glsl */ `
                    uniform float uTime;
                    uniform vec3 uSunCol;
                    uniform vec3 uShadowCol;
                    uniform vec3 uHorizonCol;
                    uniform float uFrac;
                    varying vec2 vXZ;

                    float hash(vec2 p) {
                        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
                    }
                    float noise(vec2 p) {
                        vec2 i = floor(p);
                        vec2 f = fract(p);
                        f = f * f * (3.0 - 2.0 * f);
                        return mix(
                            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
                            f.y
                        );
                    }
                    float fbm(vec2 p) {
                        float v = 0.0;
                        float a = 0.5;
                        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
                        for (int k = 0; k < 5; k++) {
                            v += a * noise(p);
                            p = rot * p * 2.03 + vec2(13.4, 7.8);
                            a *= 0.5;
                        }
                        return v;
                    }

                    void main() {
                        vec2 drift = vec2(uTime * (0.9 + uFrac * 0.35), uTime * 0.28);
                        vec2 p = (vXZ + drift) * 0.022;

                        // Domain-warped gaseous turbulence!
                        vec2 warp = vec2(
                            fbm(p + vec2(1.7, 9.2) + uTime * 0.03),
                            fbm(p + vec2(8.3, 2.8) - uTime * 0.02)
                        );
                        float d = fbm(p + warp * 1.45 + vec2(uFrac * 0.35, -uFrac * 0.25));

                        // Bell-curve vertical density profile: fluffy domes near top, solid mist deck at bottom
                        float thresh = mix(0.56, 0.16, uFrac);
                        float density = smoothstep(thresh, thresh + 0.32, d);
                        float alpha = density * mix(0.24, 0.72, uFrac);
                        if (alpha < 0.008) discard;

                        // Directional sunlight scattering + bright silver-lining wisps
                        float dSun = fbm(p + warp * 1.45 + vec2(0.22, 0.14));
                        float rimLit = clamp((d - dSun) * 3.0 + 0.55 - uFrac * 0.35, 0.0, 1.0);
                        vec3 col = mix(uShadowCol, uSunCol, rimLit);

                        // Warm horizon mist blend
                        float distFade = smoothstep(75.0, 200.0, length(vXZ));
                        col = mix(col, uHorizonCol, distFade * 0.65);
                        gl_FragColor = vec4(col, alpha * (1.0 - distFade * 0.85));
                    }
                `,
            });
            const m = new THREE.Mesh(planeGeo, mat);
            m.position.y = y;
            m.renderOrder = -20 + i;
            this.cloudGroup.add(m);
        }
        this.root.add(this.cloudGroup);
    }

    // ---- 2. REALISTIC MULTI-OCTAVE SUNLIT OCEAN (Analytical Wave Normals + Fresnel + Sun Sparkle) ----
    _initRealisticOcean() {
        this.oceanUniforms = {
            uTime: { value: 0 },
            uSunDir: { value: new THREE.Vector3(0.55, 0.62, 0.45).normalize() },
            uSunCol: { value: new THREE.Color(0xfff4d6) },
            uSkyCol: { value: new THREE.Color(0x6da6d9) },
            uDeepCol: { value: new THREE.Color(0x0b304f) },
            uShallowCol: { value: new THREE.Color(0x1b6d8a) },
            uHorizonCol: { value: new THREE.Color(0xf0c999) },
        };
        const geo = new THREE.PlaneGeometry(440, 440, 1, 1);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.ShaderMaterial({
            uniforms: this.oceanUniforms,
            vertexShader: /* glsl */ `
                varying vec3 vWorldPos;
                void main() {
                    vec4 wp = modelMatrix * vec4(position, 1.0);
                    vWorldPos = wp.xyz;
                    gl_Position = projectionMatrix * viewMatrix * wp;
                }
            `,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform vec3 uSunDir;
                uniform vec3 uSunCol;
                uniform vec3 uSkyCol;
                uniform vec3 uDeepCol;
                uniform vec3 uShallowCol;
                uniform vec3 uHorizonCol;
                varying vec3 vWorldPos;

                float hash(vec2 p) {
                    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
                }
                float noise(vec2 p) {
                    vec2 i = floor(p);
                    vec2 f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    return mix(
                        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
                        f.y
                    );
                }

                // Multi-directional sea height function for realistic ocean ripples
                float waveH(vec2 p) {
                    float h = 0.0;
                    h += sin(dot(p, vec2(0.28, 0.14)) + uTime * 1.4) * 0.45;
                    h += sin(dot(p, vec2(-0.19, 0.31)) + uTime * 1.8) * 0.32;
                    h += sin(dot(p, vec2(0.45, -0.36)) - uTime * 2.2) * 0.18;
                    h += (noise(p * 0.35 + vec2(uTime * 0.65, -uTime * 0.35)) - 0.5) * 0.65;
                    h += (noise(p * 0.85 - vec2(uTime * 0.9, uTime * 0.55)) - 0.5) * 0.28;
                    return h;
                }

                void main() {
                    vec2 p = vWorldPos.xz;
                    float eps = 0.35;
                    float hC = waveH(p);
                    float hX = waveH(p + vec2(eps, 0.0));
                    float hZ = waveH(p + vec2(0.0, eps));
                    vec3 N = normalize(vec3(hC - hX, eps * 2.2, hC - hZ));

                    vec3 V = normalize(cameraPosition - vWorldPos);
                    vec3 L = normalize(uSunDir);
                    vec3 H = normalize(L + V);

                    // Schlick Fresnel sky reflection
                    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
                    vec3 waterCol = mix(uDeepCol, uShallowCol, smoothstep(-0.7, 0.9, hC));
                    waterCol = mix(waterCol, uSkyCol, clamp(fresnel * 0.85, 0.0, 0.82));

                    // Crisp sparkling specular sun glints across wave crests
                    float spec = pow(max(dot(N, H), 0.0), 96.0);
                    float shimmer = pow(max(dot(N, H), 0.0), 18.0) * 0.22;
                    waterCol += uSunCol * (spec * 1.65 + shimmer);

                    // Subtle lacy sea-foam streaks on sharp crests
                    float foamNoise = noise(p * 0.7 + vec2(uTime * 0.4, 0.0));
                    float foam = smoothstep(0.68, 1.05, hC + foamNoise * 0.38);
                    waterCol = mix(waterCol, mix(uSunCol, vec3(1.0), 0.5), foam * 0.42);

                    // Atmospheric horizon blend
                    float distFade = smoothstep(85.0, 215.0, length(p));
                    waterCol = mix(waterCol, uHorizonCol, distFade * 0.85);
                    gl_FragColor = vec4(waterCol, 1.0);
                }
            `,
        });
        this.oceanMesh = new THREE.Mesh(geo, mat);
        this.oceanMesh.position.y = -11.5;
        this.root.add(this.oceanMesh);
    }

    // ---- 3. PASTORAL INFINITE MEADOW (Rolling Sunlit Hills, Winding River, Golden Fields & Cloud Shadows) ----
    _initPastoralMeadow() {
        this.meadowUniforms = {
            uTime: { value: 0 },
            uSunCol: { value: new THREE.Color(0xffeec8) },
            uHorizonCol: { value: new THREE.Color(0xf0c999) },
        };
        const geo = new THREE.PlaneGeometry(440, 440, 96, 96);
        geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const z = pos.getZ(i);
            const riverDist = Math.abs(x - Math.sin(z * 0.032) * 28.0);
            const riverCut = Math.max(0, 1.0 - riverDist / 9.0) * 3.2;
            const h = Math.sin(x * 0.035) * Math.cos(z * 0.035) * 5.2
                + Math.sin(x * 0.085 + z * 0.065) * 1.8
                - riverCut;
            pos.setY(i, h);
        }
        geo.computeVertexNormals();

        const mat = new THREE.ShaderMaterial({
            uniforms: this.meadowUniforms,
            vertexShader: /* glsl */ `
                varying vec3 vWorldPos;
                varying vec3 vNormal;
                void main() {
                    vNormal = normalize(normalMatrix * normal);
                    vec4 wp = modelMatrix * vec4(position, 1.0);
                    vWorldPos = wp.xyz;
                    gl_Position = projectionMatrix * viewMatrix * wp;
                }
            `,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform vec3 uSunCol;
                uniform vec3 uHorizonCol;
                varying vec3 vWorldPos;
                varying vec3 vNormal;

                float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
                float noise(vec2 p) {
                    vec2 i = floor(p); vec2 f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
                }

                void main() {
                    vec2 p = vWorldPos.xz;
                    float riverDist = abs(p.x - sin(p.y * 0.032) * 28.0);

                    // Lush pastoral patchwork: clover green, sunlit meadow, golden wheat fields
                    float field = noise(p * 0.045);
                    float grain = noise(p * 0.55);
                    vec3 cLush = vec3(0.22, 0.48, 0.16);
                    vec3 cBright = vec3(0.38, 0.58, 0.20);
                    vec3 cWheat = vec3(0.68, 0.62, 0.28);
                    vec3 col = mix(cLush, cBright, smoothstep(0.25, 0.72, field));
                    col = mix(col, cWheat, smoothstep(0.68, 0.88, field) * 0.7);
                    col *= (0.86 + grain * 0.26);

                    // Winding sunlit valley river
                    if (riverDist < 6.2) {
                        float bank = smoothstep(4.2, 6.2, riverDist);
                        vec3 riverCol = vec3(0.22, 0.55, 0.76) + sin(p.y * 0.6 - uTime * 2.5) * 0.05;
                        col = mix(riverCol, col, bank);
                    }

                    // Drifting cloud shadows across the valley
                    float cShad = noise(p * 0.025 + vec2(uTime * 0.18, uTime * 0.07));
                    col *= mix(0.68, 1.08, smoothstep(0.32, 0.62, cShad));

                    float ndl = max(0.45, dot(normalize(vNormal), normalize(vec3(0.55, 0.8, 0.35))));
                    col *= ndl;

                    float fade = smoothstep(85.0, 210.0, length(p));
                    col = mix(col, uHorizonCol, fade * 0.82);
                    gl_FragColor = vec4(col, 1.0);
                }
            `,
        });
        this.meadowMesh = new THREE.Mesh(geo, mat);
        this.meadowMesh.position.y = -15.5;
        this.root.add(this.meadowMesh);
    }

    // ---- 4. ASTRAL ARCHIVE (Distant Towering Great Book Babel Towers + Streams of Flying Books Between Them!) ----
    _initAstralBabelArchive() {
        this.astralGroup = new THREE.Group();
        this.astralTowers = [];
        this.astralBooks = [];

        const towerOak = new THREE.MeshStandardMaterial({
            color: 0x3b263b,
            emissive: 0x1d1229,
            emissiveIntensity: 0.45,
            roughness: 0.78,
        });
        const brass = new THREE.MeshStandardMaterial({
            color: 0xdba852,
            emissive: 0x6b4512,
            emissiveIntensity: 0.55,
            roughness: 0.35,
            metalness: 0.65,
        });
        const windowGlow = new THREE.MeshBasicMaterial({ color: 0xffd273 });

        // 18 colossal distant Babel Towers arranged in rings across the cosmic abyss!
        const towerCount = 18;
        for (let i = 0; i < towerCount; i++) {
            const ang = (i / towerCount) * Math.PI * 2 + (i % 2) * 0.14;
            const radius = 56 + (i % 3) * 26;
            const stories = 5 + (i * 3) % 9;
            const h = stories * 3.4;
            const r = 2.6 + (i % 3) * 0.7;
            const x = Math.cos(ang) * radius;
            const z = Math.sin(ang) * radius;
            const baseY = -28 - (i % 4) * 5;

            const tGroup = new THREE.Group();
            const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r, h, 8), towerOak);
            shaft.position.y = h * 0.5;
            tGroup.add(shaft);

            // Glowing golden bookshelf gallery rings along each distant Babel Tower!
            for (let s = 1; s <= stories; s++) {
                const ring = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.18, r + 0.18, 0.25, 8), brass);
                ring.position.y = s * 3.4;
                tGroup.add(ring);

                const glowBand = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.55, 8), windowGlow);
                glowBand.position.y = s * 3.4 - 1.5;
                tGroup.add(glowBand);
            }

            // Floating golden summit halo atop each distant Babel Tower
            const halo = new THREE.Mesh(new THREE.TorusGeometry(r * 0.95, 0.15, 6, 16), windowGlow);
            halo.rotation.x = Math.PI / 2;
            halo.position.y = h + 2.2;
            tGroup.add(halo);

            tGroup.position.set(x, baseY, z);
            this.astralGroup.add(tGroup);
            this.astralTowers.push({ x, y: baseY + h + 1.0, z, halo });
        }

        // 72 luminous flying books travelling in graceful arcs between distant Babel Towers!
        const BOOK_COUNT = 72;
        const wingGeo = new THREE.BoxGeometry(0.18, 0.85, 0.65);
        const wingMat = new THREE.MeshBasicMaterial({ color: 0xffdf8c });
        this.astralBookMesh = new THREE.InstancedMesh(wingGeo, wingMat, BOOK_COUNT * 2);
        this.astralBookMesh.frustumCulled = false;

        for (let i = 0; i < BOOK_COUNT; i++) {
            const fromIdx = i % towerCount;
            const toIdx = (fromIdx + 2 + (i % 5)) % towerCount;
            this.astralBooks.push({
                from: this.astralTowers[fromIdx],
                to: this.astralTowers[toIdx],
                t: Math.random(),
                speed: 0.05 + Math.random() * 0.06,
                arcH: 6 + Math.random() * 14,
                phase: Math.random() * 6.28,
            });
        }
        this.astralGroup.add(this.astralBookMesh);

        this._abMat = new THREE.Matrix4();
        this._abLocal = new THREE.Matrix4();
        this._abWorld = new THREE.Matrix4();
        this._abPos = new THREE.Vector3();
        this._abQuat = new THREE.Quaternion();
        this._abHinge = new THREE.Quaternion();
        this._abScale = new THREE.Vector3(1, 1, 1);
        this._abEuler = new THREE.Euler();
        this._abAxisY = new THREE.Vector3(0, 1, 0);

        this.root.add(this.astralGroup);
    }

    getBackground() { return BG_MODES[this.bgIndex]; }
    getMood() { return LIGHT_MOODS[this.moodIndex]; }

    cycleBackground() {
        this.applyBackground((this.bgIndex + 1) % BG_MODES.length);
        return this.getBackground();
    }

    cycleMood() {
        this.applyMood((this.moodIndex + 1) % LIGHT_MOODS.length);
        return this.getMood();
    }

    applyBackground(idx) {
        this.bgIndex = idx % BG_MODES.length;
        this.cloudGroup.visible = this.bgIndex === 0;
        this.oceanMesh.visible = this.bgIndex === 1;
        this.meadowMesh.visible = this.bgIndex === 2;
        this.astralGroup.visible = this.bgIndex === 3;
        this._syncAtmosphereColors();
    }

    applyMood(idx) {
        this.moodIndex = idx % LIGHT_MOODS.length;
        this._syncAtmosphereColors();
    }

    _syncAtmosphereColors() {
        const m = this.getMood();
        const isAstral = this.bgIndex === 3;

        // Astral Archive always uses deep starry indigo sky so distant glowing towers pop!
        const topHex = isAstral ? 0x070a18 : m.skyTop;
        const horHex = isAstral ? 0x1b1536 : m.skyHorizon;
        const fogHex = isAstral ? 0x120f26 : m.fogColor;

        this.skyUniforms.uTop.value.setHex(topHex);
        this.skyUniforms.uHorizon.value.setHex(horHex);
        this.skyUniforms.uStars.value = (isAstral || this.moodIndex === 2) ? 1.0 : 0.0;

        this.scene.background = new THREE.Color(fogHex);
        this.scene.fog = new THREE.FogExp2(fogHex, isAstral ? 0.0042 : m.fogDensity);

        this.sun.color.setHex(m.sunColor);
        this.sun.intensity = m.sunIntensity;
        this.hemi.color.setHex(m.hemiSky);
        this.hemi.groundColor.setHex(m.hemiGround);
        this.hemi.intensity = m.hemiIntensity;
        this.rim.color.setHex(m.rimColor);
        this.rim.intensity = m.rimIntensity;
        this.heartLight.intensity = m.lanternIntensity;
        this.renderer.toneMappingExposure = m.exposure;

        this.cloudUniforms.uSunCol.value.setHex(m.sunColor);
        this.cloudUniforms.uShadowCol.value.setHex(m.hemiGround).lerp(new THREE.Color(m.skyTop), 0.35);
        this.cloudUniforms.uHorizonCol.value.setHex(m.skyHorizon);

        this.oceanUniforms.uSunCol.value.setHex(m.sunColor);
        this.oceanUniforms.uSkyCol.value.setHex(m.skyTop).lerp(new THREE.Color(m.skyHorizon), 0.45);
        this.oceanUniforms.uHorizonCol.value.setHex(m.skyHorizon);

        this.meadowUniforms.uSunCol.value.setHex(m.sunColor);
        this.meadowUniforms.uHorizonCol.value.setHex(m.skyHorizon);
    }

    update(dt, time, heartPos) {
        this.skyUniforms.uTime.value = time;
        this.cloudUniforms.uTime.value = time;
        this.oceanUniforms.uTime.value = time;
        this.meadowUniforms.uTime.value = time;
        if (heartPos) {
            this.heartLight.position.set(heartPos.x, heartPos.y + 1.5, heartPos.z);
        }

        // Animate distant Babel Tower halos & luminous books flying between towers in Astral Archive!
        if (this.astralGroup.visible) {
            for (let i = 0; i < this.astralTowers.length; i++) {
                this.astralTowers[i].halo.rotation.z = time * 0.8 + i;
            }
            for (let i = 0; i < this.astralBooks.length; i++) {
                const ab = this.astralBooks[i];
                ab.t = (ab.t + dt * ab.speed) % 1.0;
                ab.phase += dt * 11.0;

                const u = ab.t;
                const x = ab.from.x + (ab.to.x - ab.from.x) * u;
                const y = ab.from.y + (ab.to.y - ab.from.y) * u + Math.sin(u * Math.PI) * ab.arcH;
                const z = ab.from.z + (ab.to.z - ab.from.z) * u;
                const yaw = Math.atan2(ab.to.x - ab.from.x, ab.to.z - ab.from.z);

                this._abPos.set(x, y, z);
                this._abEuler.set(Math.PI * 0.45, yaw, 0, 'YXZ');
                this._abQuat.setFromEuler(this._abEuler);
                this._abMat.compose(this._abPos, this._abQuat, this._abScale);

                const flap = 0.4 + Math.sin(ab.phase) * 0.6;
                for (let side = 0; side < 2; side++) {
                    const sign = side === 0 ? -1 : 1;
                    this._abHinge.setFromAxisAngle(this._abAxisY, sign * flap);
                    this._abLocal.compose(this._abPos.set(sign * 0.25, 0, 0.25), this._abHinge, this._abScale);
                    this._abWorld.multiplyMatrices(this._abMat, this._abLocal);
                    this.astralBookMesh.setMatrixAt(i * 2 + side, this._abWorld);
                }
            }
            this.astralBookMesh.instanceMatrix.needsUpdate = true;
        }
    }
}
