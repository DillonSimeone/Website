import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

// ============================================================
// 1. VOLUMETRIC NEBULA STARFIELD SKYBOX (from 49-nebula-volumetric-cards)
// ============================================================
const SKYBOX_VERT = /* glsl */`
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKYBOX_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vWorldDir;
  uniform float u_time;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.02;
      a *= 0.5;
    }
    return v;
  }

  float starLayer(vec2 uv, float scale, float seed) {
    vec2 gv = fract(uv * scale) - 0.5;
    vec2 id = floor(uv * scale);
    float r = hash21(id + seed);
    if (r < 0.855) return 0.0;
    vec2 jitter = (vec2(hash21(id + 13.1), hash21(id + 29.7)) - 0.5) * 0.65;
    float d = length(gv - jitter);
    float twinkle = 0.65 + 0.35 * sin(u_time * (2.0 + r * 5.0) + r * 40.0);
    return smoothstep(0.085, 0.008, d) * twinkle;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float theta = atan(dir.z, dir.x);
    float phi = asin(clamp(dir.y, -1.0, 1.0));
    vec2 uv = vec2(theta / 3.14159265, phi / 1.5707963);

    vec3 col = vec3(0.012, 0.015, 0.030);

    vec3 cA0 = vec3(0.45, 0.14, 0.85);
    vec3 cB0 = vec3(0.12, 0.78, 0.98);
    vec3 cA1 = vec3(0.92, 0.42, 0.12);
    vec3 cB1 = vec3(0.98, 0.78, 0.28);
    vec3 cA2 = vec3(0.08, 0.72, 0.58);
    vec3 cB2 = vec3(0.42, 0.22, 0.92);

    float horizonFade = smoothstep(-0.25, 0.25, dir.y);
    for (int layer = 0; layer < 3; layer++) {
      float fl = float(layer);
      vec2 uvL = uv * (2.4 + fl * 0.95) + vec2(u_time * 0.008 * (fl + 1.0), fl * 3.1);
      vec2 warp = vec2(fbm(uvL + 1.7), fbm(uvL - 2.3));
      float cloud = fbm(uvL + warp * 1.25);
      float mask = smoothstep(0.38, 0.86, cloud) * (0.44 - fl * 0.09) * (0.35 + 0.65 * horizonFade);
      vec3 cA = layer == 0 ? cA0 : (layer == 1 ? cA1 : cA2);
      vec3 cB = layer == 0 ? cB0 : (layer == 1 ? cB1 : cB2);
      col += mix(cA, cB, clamp(warp.x * 1.15, 0.0, 1.0)) * mask;
    }

    vec2 sUv = uv * vec2(2.2, 1.1);
    float s1 = starLayer(sUv, 34.0, 1.0);
    float s2 = starLayer(sUv, 20.0, 11.0);
    float s3 = starLayer(sUv, 11.0, 27.0);
    col += vec3(0.75, 0.85, 1.0) * s1 * 0.65;
    col += vec3(1.0, 0.95, 0.88) * s2 * 0.95;
    col += vec3(0.70, 0.92, 1.0) * s3 * 1.35;

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ============================================================
// 2. PROCEDURAL SURFACE SHADER (from 04-procedural-materials)
//    Supports mode 0..5 OR radial distance blending on the main ground!
// ============================================================
const SURFACE_VERT = /* glsl */`
  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNorm = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SURFACE_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;
  uniform float u_time;
  uniform vec3 u_camPos;
  uniform float u_mode;      // -1.0 = radial ground blend, 0..5 = specific biome platform material
  uniform vec3 u_accent;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.02;
      a *= 0.5;
    }
    return v;
  }

  vec2 voronoi(vec2 x) {
    vec2 n = floor(x), f = fract(x);
    float md = 8.0, md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash22(n + g);
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md) { md2 = md; md = d; }
        else if (d < md2) { md2 = d; }
      }
    }
    return vec2(sqrt(md), sqrt(md2) - sqrt(md));
  }

  // 0: Woven Carbon Fiber (2x2 twill weave)
  vec3 carbonFiber(vec2 p, vec3 V, vec3 L) {
    vec2 uv = p * 7.5;
    vec2 cell = floor(uv);
    vec2 f = fract(uv);
    bool warp = mod(cell.x + cell.y, 4.0) < 2.0;
    float weave = warp ? sin(f.x * 3.14159) : sin(f.y * 3.14159);
    float groove = smoothstep(0.0, 0.14, f.x) * smoothstep(1.0, 0.86, f.x) *
                   smoothstep(0.0, 0.14, f.y) * smoothstep(1.0, 0.86, f.y);
    vec3 N = normalize(vec3(warp ? (f.x - 0.5) * 0.55 : 0.0, 1.0, !warp ? (f.y - 0.5) * 0.55 : 0.0));
    vec3 H = normalize(V + L);
    float spec = pow(max(dot(N, H), 0.0), warp ? 42.0 : 28.0);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 base = mix(vec3(0.063, 0.075, 0.098), vec3(0.176, 0.200, 0.251), weave * groove);
    return base + vec3(0.72, 0.78, 0.88) * (spec * 0.34 + fres * 0.14);
  }

  // 1: Kintsugi Ceramic Glaze
  vec3 kintsugi(vec2 p, vec3 V, vec3 L) {
    vec2 v = voronoi(p * 1.1 + fbm(p * 1.4) * 0.35);
    float vein = smoothstep(0.055, 0.012, v.y);
    vec3 H = normalize(V + L);
    float spec = pow(max(dot(vec3(0.0, 1.0, 0.0), H), 0.0), 48.0);
    vec3 ceramic = mix(vec3(0.075, 0.095, 0.135), vec3(0.16, 0.19, 0.26), v.x) + spec * 0.24;
    vec3 gold = vec3(0.96, 0.76, 0.29) * (0.95 + spec * 1.5);
    return mix(ceramic, gold, vein);
  }

  // 2: Hammered Copper
  vec3 hammeredCopper(vec2 p, vec3 V, vec3 L) {
    vec2 v = voronoi(p * 2.2);
    vec3 N = normalize(vec3((fract(p.x * 2.2) - 0.5) * 0.45, 1.0, (fract(p.y * 2.2) - 0.5) * 0.45));
    vec3 H = normalize(V + L);
    float spec = pow(max(dot(N, H), 0.0), 36.0);
    vec3 col = mix(vec3(0.32, 0.14, 0.07), vec3(0.68, 0.36, 0.19), 1.0 - clamp(v.x, 0.0, 1.0) * 0.65);
    return col + vec3(1.0, 0.82, 0.69) * spec * 0.45;
  }

  // 3: Damascus Forged Steel
  vec3 damascus(vec2 p, vec3 V, vec3 L) {
    float w = fbm(p * 1.3);
    float bands = 0.5 + 0.5 * sin((p.x * 3.0 + p.y * 1.5 + w * 6.5) * 2.6);
    vec3 N = normalize(vec3(cos(bands * 3.14) * 0.18, 1.0, sin(bands * 3.14) * 0.18));
    vec3 H = normalize(V + L);
    float spec = pow(max(dot(N, H), 0.0), 48.0);
    vec3 col = mix(vec3(0.11, 0.13, 0.17), vec3(0.45, 0.50, 0.58), smoothstep(0.25, 0.75, bands));
    return col + vec3(0.85, 0.90, 1.0) * spec * 0.36;
  }

  // 4: Frosted Dichroic Glass
  vec3 dichroic(vec2 p, vec3 V, vec3 L) {
    float n = fbm(p * 1.8 + vec2(u_time * 0.04, 0.0));
    float fres = pow(1.0 - max(V.y, 0.0), 3.0);
    vec3 irid = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + fres * 1.4 + n * 0.8));
    vec3 base = mix(vec3(0.09, 0.16, 0.28), vec3(0.26, 0.19, 0.44), n);
    return base + irid * (0.28 + fres * 0.45);
  }

  // 5: Holographic Micro-Prism
  vec3 microPrism(vec2 p, vec3 V, vec3 L) {
    vec2 id = floor(p * 9.0);
    float r = hash21(id);
    float sparkle = pow(max(0.0, sin(r * 62.0 + V.x * 12.0 + V.z * 12.0 + u_time * 1.5)), 16.0);
    vec3 irid = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + r + V.y * 1.2));
    vec3 base = mix(vec3(0.14, 0.17, 0.24), vec3(0.28, 0.34, 0.45), r);
    return base + irid * (0.22 + sparkle * 0.85);
  }

  vec3 evalMode(int m, vec2 p, vec3 V, vec3 L) {
    if (m == 0) return carbonFiber(p, V, L);
    if (m == 1) return kintsugi(p, V, L);
    if (m == 2) return hammeredCopper(p, V, L);
    if (m == 3) return damascus(p, V, L);
    if (m == 4) return dichroic(p, V, L);
    return microPrism(p, V, L);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 V = normalize(u_camPos - vWorldPos);
    vec3 L = normalize(vec3(0.35, 0.88, 0.32));
    vec3 col;

    if (u_mode < 0.0) {
      // Main ground: starts as Woven Carbon Fiber at hub and shifts radially outward
      float r = length(p) / 14.0;
      col = carbonFiber(p, V, L);
      col = mix(col, kintsugi(p, V, L), smoothstep(0.9, 1.7, r));
      col = mix(col, damascus(p, V, L), smoothstep(2.0, 2.9, r));
      col = mix(col, dichroic(p, V, L), smoothstep(3.2, 4.2, r));
      float dist = length(vWorldPos.xz - u_camPos.xz);
      col = mix(col, vec3(0.012, 0.016, 0.032), smoothstep(38.0, 95.0, dist));
    } else {
      int m = int(mod(u_mode + 0.1, 6.0));
      col = evalMode(m, p, V, L);
      // Side rim glow on vertical edges of hex platforms
      float sideMask = 1.0 - abs(vWorldNorm.y);
      col = mix(col, u_accent * 0.65, sideMask * 0.55);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ============================================================
// 3. OIL-SLICK IRIDESCENCE PEDESTAL & CANOPY SHADER
// ============================================================
const PEDESTAL_VERT = /* glsl */`
  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNorm = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PEDESTAL_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;
  varying vec2 vUv;
  uniform float u_time;
  uniform float u_zoneShift;
  uniform vec3 u_camPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 N = normalize(vWorldNorm);
    vec3 V = normalize(u_camPos - vWorldPos);
    vec3 L = normalize(vec3(0.4, 0.85, 0.35));
    vec3 H = normalize(V + L);

    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 3.2);
    float spec = pow(max(dot(N, H), 0.0), 72.0);
    float clearcoat = pow(max(dot(N, H), 0.0), 180.0);

    float film = fbm(vWorldPos.xz * 2.2 + vWorldPos.y * 2.0 + vec2(u_time * 0.08, u_zoneShift));
    float phase = ndv * 2.6 + film * 2.2 + u_zoneShift * 0.45;
    vec3 spectrum = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + phase));

    vec3 base = mix(vec3(0.043, 0.055, 0.094), vec3(0.094, 0.141, 0.227), film);
    vec3 col = base + spectrum * (0.28 + fres * 0.85) * 0.88;
    col += vec3(0.65, 0.92, 1.0) * (spec * 0.45 + clearcoat * 0.75);

    float topEdge = smoothstep(0.92, 0.98, vUv.y);
    col += vec3(0.4, 0.91, 0.98) * topEdge * 0.22;

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ============================================================
// BIOME PALETTE & SPRITES (always camera-facing — never mirrored!)
// ============================================================
const BIOME_ORDER = ['wetlands', 'forest', 'desert', 'farm', 'ocean', 'savanna', 'arctic', 'uncategorized'];
const BIOME_ACCENTS = {
  wetlands: 0x38bdf8,
  forest: 0x4ade80,
  desert: 0xf59e0b,
  farm: 0xfb7185,
  ocean: 0x22d3ee,
  savanna: 0xeab308,
  arctic: 0x93c5fd,
  uncategorized: 0xa78bfa,
};

function makeLabelSprite(title, sub, borderHex = '#67e8f9') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(10, 14, 24, 0.86)';
  ctx.fillRect(8, 8, 496, 112);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(title).slice(0, 26), 256, 54);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '21px system-ui, sans-serif';
  ctx.fillText(String(sub).slice(0, 34), 256, 94);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(2.2, 0.55, 1);
  return sp;
}

function makeBiomeTitleSprite(biomeName, animalCount, accentHex) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(8, 12, 22, 0.90)';
  ctx.fillRect(6, 6, 756, 148);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 756, 148);
  ctx.fillStyle = accentHex;
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${biomeName.toUpperCase()} HEX`, 384, 72);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillText(`PELICAN CASE BIOME  •  ${animalCount} 3D-PRINTABLE STL MODELS`, 384, 122);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(5.6, 1.18, 1);
  return sp;
}

// Fixed Billboard: solid frame + backing + clean support legs strictly UNDERNEATH the bottom edge!
function createPipelineBillboard(frameMat) {
  const c = document.createElement('canvas');
  c.width = 1400;
  c.height = 760;
  const ctx = c.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 1400, 760);
  grad.addColorStop(0, '#0b1020');
  grad.addColorStop(1, '#12192e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1400, 760);
  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = 8;
  ctx.strokeRect(14, 14, 1372, 732);

  ctx.fillStyle = '#67e8f9';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('HAPTIC PETTING ZOO  //  LOCAL TEXT-TO-3D PIPELINE', 56, 74);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.fillText('From Text Prompt to Watertight 3D-Printable Animals', 56, 130);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '22px system-ui, sans-serif';
  ctx.fillText('Every sculpture in these biome hexagons was generated locally on a 16GB GPU and engineered for support-free', 56, 170);
  ctx.fillText('FDM printing with embedded haptic actuators inside Pelican cases (breathing, heartbeats & animal calls).', 56, 200);

  const steps = [
    ['01  CONCEPT', 'Z-Image Turbo (BF16)', 'Support-free <45° mound', 'Flat base, zero overhangs'],
    ['02  MASK & FOV', 'BiRefNet + MoGe-2', 'Clean alpha silhouette', 'Per-image camera FOV'],
    ['03  3D BACKBONE', 'Pixal3D / TRELLIS.2', 'INT8 ConvRot sparse 3D', 'High-relief tactile skin'],
    ['04  SOLID STL', 'Solid Dual-Contouring', '25k midpoint decimation', 'Welded watertight .STL'],
  ];

  steps.forEach((st, i) => {
    const x = 56 + i * 328;
    const y = 248;
    ctx.fillStyle = 'rgba(20, 28, 48, 0.92)';
    ctx.fillRect(x, y, 304, 320);
    ctx.strokeStyle = i % 2 === 0 ? '#7c3aed' : '#22d3ee';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, 304, 320);

    ctx.fillStyle = i % 2 === 0 ? '#c4b5fd' : '#67e8f9';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText(st[0], x + 22, y + 48);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(st[1], x + 22, y + 102);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '21px system-ui, sans-serif';
    ctx.fillText('• ' + st[2], x + 22, y + 164);
    ctx.fillText('• ' + st[3], x + 22, y + 210);
  });

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 23px system-ui, sans-serif';
  ctx.fillText('WALK AROUND (W A S D + DRAG)  →  EXPLORE SURROUNDING BIOME HEXAGONS  •  CLICK ANY SCULPTURE FOR .STL', 56, 668);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  const group = new THREE.Group();
  const boardW = 7.4;
  const boardH = 4.0;
  const legH = 1.05;
  const boardCenterY = legH + boardH / 2; // bottom of board rests cleanly at y = 1.05!

  // Sleek outer metallic casing (so billboard has real 3D thickness and never clips legs)
  const casing = new THREE.Mesh(
    new THREE.BoxGeometry(boardW + 0.24, boardH + 0.24, 0.18),
    frameMat
  );
  casing.position.set(0, boardCenterY, 0);
  group.add(casing);

  // Front canvas face (slightly in front of casing)
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(boardW, boardH),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  face.position.set(0, boardCenterY, 0.10);
  group.add(face);

  // Back canvas face (readable from behind too, properly rotated 180deg!)
  const backFace = new THREE.Mesh(
    new THREE.PlaneGeometry(boardW, boardH),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  backFace.position.set(0, boardCenterY, -0.10);
  backFace.rotation.y = Math.PI;
  group.add(backFace);

  // Clean support legs strictly UNDERNEATH the bottom of the casing (y = 0 to y = legH)
  for (const sx of [-2.8, 2.8]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, legH, 16), frameMat);
    leg.position.set(sx, legH / 2, 0);
    group.add(leg);

    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.12, 6), frameMat);
    foot.position.set(sx, 0.06, 0);
    group.add(foot);
  }
  return group;
}

// Hexagonal grid center coordinates (ring 1 = 6 hexes around central hub, ring 2 = 12 outer hexes)
function getHexBiomeCenters(count, hexRadius) {
  const centers = [];
  const step = hexRadius * 1.92; // spacing between hex centers so hexes leave clean walkways
  // Ring 1 (6 hexes around origin hub)
  for (let i = 0; i < 6 && centers.length < count; i++) {
    const angle = (i * Math.PI) / 3 - Math.PI / 2; // first hex straight ahead (-Z)
    centers.push({
      x: Math.cos(angle) * step,
      z: Math.sin(angle) * step,
      ring: 1,
      angle,
    });
  }
  // Ring 2 (if more than 6 biomes)
  for (let i = 0; i < 12 && centers.length < count; i++) {
    const angle = (i * Math.PI) / 6 - Math.PI / 2;
    centers.push({
      x: Math.cos(angle) * step * 1.9,
      z: Math.sin(angle) * step * 1.9,
      ring: 2,
      angle,
    });
  }
  return centers;
}

// ============================================================
// 4. MAIN ZOO ENGINE CONTROLLER
// ============================================================
export function createHapticZoo({ canvas, onSelectAsset, showBillboard = true }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 260);
  camera.position.set(0, 2.0, 7.2);

  scene.add(new THREE.HemisphereLight(0xf0f6ff, 0x1c2538, 1.25));
  const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.65);
  keyLight.position.set(12, 24, 16);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.65);
  fillLight.position.set(-16, 12, -16);
  scene.add(fillLight);

  // 1. Volumetric Nebula Starfield Skybox
  const skyUniforms = { u_time: { value: 0 } };
  const skybox = new THREE.Mesh(
    new THREE.SphereGeometry(180, 48, 32),
    new THREE.ShaderMaterial({
      vertexShader: SKYBOX_VERT,
      fragmentShader: SKYBOX_FRAG,
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
    })
  );
  scene.add(skybox);

  const surfaceUniformsList = [];
  function makeSurfaceMaterial(mode, accentHex = 0x67e8f9) {
    const u = {
      u_time: { value: 0 },
      u_camPos: { value: new THREE.Vector3() },
      u_mode: { value: mode },
      u_accent: { value: new THREE.Color(accentHex) },
    };
    surfaceUniformsList.push(u);
    return new THREE.ShaderMaterial({
      vertexShader: SURFACE_VERT,
      fragmentShader: SURFACE_FRAG,
      uniforms: u,
    });
  }

  // 2. Main Ground Plane (Woven Carbon Fiber at hub, shifting radially outward)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), makeSurfaceMaterial(-1.0));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const galleryGroup = new THREE.Group();
  scene.add(galleryGroup);

  const stlLoader = new STLLoader();
  let pickables = [];
  let pedestalUniformsList = [];

  function makePedestalMaterial(zoneShift) {
    const uniforms = {
      u_time: { value: 0 },
      u_zoneShift: { value: zoneShift },
      u_camPos: { value: new THREE.Vector3() },
    };
    pedestalUniformsList.push(uniforms);
    return new THREE.ShaderMaterial({
      vertexShader: PEDESTAL_VERT,
      fragmentShader: PEDESTAL_FRAG,
      uniforms,
    });
  }

  // Central Hub Hex Platform + Fixed Entrance Billboard
  const hubPlatform = new THREE.Mesh(
    new THREE.CylinderGeometry(7.6, 8.0, 0.14, 6),
    makeSurfaceMaterial(0.0, 0x67e8f9) // Woven Carbon Fiber Hub
  );
  hubPlatform.position.set(0, 0.07, 0);
  scene.add(hubPlatform);

  if (showBillboard) {
    const bbMat = makePedestalMaterial(0.0);
    const bb = createPipelineBillboard(bbMat);
    bb.position.set(0, 0.14, -1.6);
    scene.add(bb);
  }

  // Controls: WASD / Arrows + Mouse drag look + click pick
  const keys = {};
  let yaw = 0;
  let pitch = -0.05;
  let dragging = false;
  let moved = false;
  let lastX = 0;
  let lastY = 0;

  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    keys[e.code] = true;
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  canvas.addEventListener('mousedown', (e) => {
    dragging = true;
    moved = false;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('mouseup', () => { dragging = false; });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    lastX = e.clientX;
    lastY = e.clientY;
    yaw -= dx * 0.004;
    pitch = Math.max(-1.1, Math.min(1.1, pitch - dy * 0.004));
  });

  const raycaster = new THREE.Raycaster();
  canvas.addEventListener('click', (e) => {
    if (moved) return;
    const rect = canvas.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(pickables, true);
    if (hits.length) {
      let obj = hits[0].object;
      while (obj && !obj.userData.asset) obj = obj.parent;
      if (obj && obj.userData.asset && onSelectAsset) {
        onSelectAsset(obj.userData.asset);
      }
    }
  });

  function buildHexCanopy(cx, cz, radius, accentHex, zoneShift) {
    const group = new THREE.Group();
    const mat = makePedestalMaterial(zoneShift + 1.2);
    const canopyY = 6.4;

    // 6 corner pillars + overhead hexagonal ring + inner glowing hex trim
    for (let i = 0; i < 6; i++) {
      const a1 = (i * Math.PI) / 3 + Math.PI / 6;
      const a2 = ((i + 1) * Math.PI) / 3 + Math.PI / 6;
      const x1 = cx + Math.cos(a1) * radius;
      const z1 = cz + Math.sin(a1) * radius;
      const x2 = cx + Math.cos(a2) * radius;
      const z2 = cz + Math.sin(a2) * radius;

      // Corner pillar
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, canopyY, 6), mat);
      col.position.set(x1, canopyY / 2, z1);
      group.add(col);

      // Top beam connecting pillar i to pillar i+1
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, 0.24), mat);
      beam.position.set((x1 + x2) / 2, canopyY, (z1 + z2) / 2);
      beam.rotation.y = -Math.atan2(dz, dx);
      group.add(beam);

      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(len - 0.1, 0.06, 0.08),
        new THREE.MeshBasicMaterial({ color: accentHex })
      );
      glow.position.set((x1 + x2) / 2, canopyY - 0.16, (z1 + z2) / 2);
      glow.rotation.y = -Math.atan2(dz, dx);
      group.add(glow);
    }
    return group;
  }

  function loadAssets(assets) {
    while (galleryGroup.children.length) galleryGroup.remove(galleryGroup.children[0]);
    pickables = [];
    // Keep only hub + billboard pedestal uniforms (first entry if billboard shown)
    pedestalUniformsList = pedestalUniformsList.slice(0, showBillboard ? 1 : 0);

    // Group by Biome -> Animal Folder (sorted so same animals sit side-by-side in the circle!)
    const biomeMap = new Map();
    for (const a of assets) {
      if (!a.stlUrl) continue;
      const b = a.biome || 'uncategorized';
      if (!biomeMap.has(b)) biomeMap.set(b, []);
      biomeMap.get(b).push(a);
    }

    const sortedBiomes = [...biomeMap.keys()].sort((a, b) => {
      const ia = BIOME_ORDER.indexOf(a);
      const ib = BIOME_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    });

    const HEX_RADIUS = 10.2;
    const hexCenters = getHexBiomeCenters(sortedBiomes.length, HEX_RADIUS);

    sortedBiomes.forEach((biome, bIdx) => {
      const models = biomeMap.get(biome).sort((a, b) =>
        (a.animal || '').localeCompare(b.animal || '') || (a.name || '').localeCompare(b.name || '')
      );
      const { x: cx, z: cz, angle: hubAngle } = hexCenters[bIdx];
      const accentHexNum = BIOME_ACCENTS[biome] || 0x67e8f9;
      const accentCss = '#' + accentHexNum.toString(16).padStart(6, '0');

      // 1. Hexagonal Biome Floor Platform with unique procedural material (cycles Carbon -> Kintsugi -> Copper -> Damascus -> Dichroic -> Micro-Prism)
      const hexFloor = new THREE.Mesh(
        new THREE.CylinderGeometry(HEX_RADIUS, HEX_RADIUS + 0.35, 0.18, 6),
        makeSurfaceMaterial(bIdx % 6, accentHexNum)
      );
      hexFloor.position.set(cx, 0.09, cz);
      galleryGroup.add(hexFloor);

      // 2. Glowing walkway bridge connecting Central Hub to this Biome Hex
      const bridgeLen = Math.hypot(cx, cz) - 7.6 - HEX_RADIUS + 1.4;
      if (bridgeLen > 0.2) {
        const bx = Math.cos(hubAngle) * (7.6 + bridgeLen / 2 - 0.5);
        const bz = Math.sin(hubAngle) * (7.6 + bridgeLen / 2 - 0.5);
        const bridge = new THREE.Mesh(
          new THREE.BoxGeometry(bridgeLen, 0.12, 2.8),
          makeSurfaceMaterial(0.0, accentHexNum)
        );
        bridge.position.set(bx, 0.06, bz);
        bridge.rotation.y = -hubAngle;
        galleryGroup.add(bridge);

        for (const side of [-1.32, 1.32]) {
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(bridgeLen, 0.05, 0.08),
            new THREE.MeshBasicMaterial({ color: accentHexNum })
          );
          strip.position.set(
            bx - Math.sin(hubAngle) * side,
            0.14,
            bz + Math.cos(hubAngle) * side
          );
          strip.rotation.y = -hubAngle;
          galleryGroup.add(strip);
        }
      }

      // 3. Open-Sky Hexagonal Canopy & Always-Facing Biome Title Sprite
      galleryGroup.add(buildHexCanopy(cx, cz, HEX_RADIUS - 0.4, accentHexNum, bIdx * 1.1));
      const titleSprite = makeBiomeTitleSprite(biome, models.length, accentCss);
      titleSprite.position.set(cx, 5.4, cz);
      galleryGroup.add(titleSprite);

      // Biome accent light
      const biomeLight = new THREE.PointLight(accentHexNum, 10, 26, 1.5);
      biomeLight.position.set(cx, 5.0, cz);
      galleryGroup.add(biomeLight);

      const pedMat = makePedestalMaterial(bIdx * 1.25);
      const resinMat = new THREE.MeshStandardMaterial({
        color: 0xe9e3d9,
        roughness: 0.68,
        metalness: 0.05,
        emissive: new THREE.Color(accentHexNum),
        emissiveIntensity: 0.04,
      });

      // 4. Arrange animals in a CIRCLE inside the Hexagon, each at a DIFFERENT pedestal height!
      const n = models.length;
      const ringRadius = n <= 1 ? 0.0 : Math.min(HEX_RADIUS - 3.0, Math.max(3.6, n * 0.92));

      models.forEach((asset, mIdx) => {
        const theta = (mIdx / Math.max(1, n)) * Math.PI * 2 + hubAngle + Math.PI;
        const px = cx + Math.cos(theta) * ringRadius;
        const pz = cz + Math.sin(theta) * ringRadius;

        // Distinct organic heights (0.55m to 1.75m) so pedestals create a sculptural skyline
        const pedHeight = 0.65 + ((mIdx * 0.37 + bIdx * 0.23) % 1.0) * 1.15;
        const pedTopY = 0.18 + pedHeight;

        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.04, pedHeight, 6), pedMat);
        ped.position.set(px, 0.18 + pedHeight / 2, pz);
        ped.userData.asset = asset;
        galleryGroup.add(ped);
        pickables.push(ped);

        const label = makeLabelSprite(`${biome} / ${asset.animal}`, asset.stem || asset.name, accentCss);
        label.position.set(px, pedTopY + 1.85, pz);
        galleryGroup.add(label);

        stlLoader.load(asset.stlUrl, (geometry) => {
          const n = (asset.name || '').toLowerCase();
          const b = (asset.biome || '').toLowerCase();
          if (asset.stage === 'ready' ||
              ['forma_hex', 'hex_tiles', 'pelican_hardware', 'pelican_cases', 'haptic_inserts'].includes(b) ||
              n.includes('_haptic') || n.includes('_1hex') || n.includes('_2hex') || n.includes('_3hex') ||
              n.includes('_tray') || n.includes('pelican_') || n.includes('sleeve_') || n.includes('tpu_')) {
            geometry.rotateX(-Math.PI / 2);
          }
          geometry.computeVertexNormals();
          geometry.computeBoundingBox();
          const box = geometry.boundingBox;
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxDim = Math.max(size.x, size.y, size.z) || 1;
          const scale = 1.42 / maxDim;

          const mesh = new THREE.Mesh(geometry, resinMat);
          mesh.scale.setScalar(scale);
          mesh.position.set(
            px - center.x * scale,
            pedTopY + 0.02 - box.min.y * scale,
            pz - center.z * scale
          );
          mesh.userData.asset = asset;
          galleryGroup.add(mesh);
          pickables.push(mesh);
        });
      });
    });
  }

  function resetCamera() {
    camera.position.set(0, 2.0, 7.2);
    yaw = 0;
    pitch = -0.05;
  }

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    const wrap = canvas.parentElement;
    if (wrap && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
      if (canvas.width !== wrap.clientWidth || canvas.height !== wrap.clientHeight) {
        renderer.setSize(wrap.clientWidth, wrap.clientHeight, false);
        camera.aspect = wrap.clientWidth / wrap.clientHeight;
        camera.updateProjectionMatrix();
      }
    }

    const speed = keys['ShiftLeft'] || keys['ShiftRight'] ? 0.22 : 0.11;
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    if (keys['KeyW'] || keys['ArrowUp']) camera.position.addScaledVector(fwd, speed);
    if (keys['KeyS'] || keys['ArrowDown']) camera.position.addScaledVector(fwd, -speed);
    if (keys['KeyA'] || keys['ArrowLeft']) camera.position.addScaledVector(right, -speed);
    if (keys['KeyD'] || keys['ArrowRight']) camera.position.addScaledVector(right, speed);

    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;

    skybox.position.copy(camera.position);
    skyUniforms.u_time.value = t;

    for (const u of surfaceUniformsList) {
      u.u_time.value = t;
      u.u_camPos.value.copy(camera.position);
    }
    for (const u of pedestalUniformsList) {
      u.u_time.value = t;
      u.u_camPos.value.copy(camera.position);
    }

    renderer.render(scene, camera);
  }
  animate();

  return { loadAssets, resetCamera };
}
