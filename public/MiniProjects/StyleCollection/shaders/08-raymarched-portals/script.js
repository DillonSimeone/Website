import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, resizeCanvas } from '../shared/webgl-utils.js';

const PORTALS = [
  {
    idx: 'PORTAL 01',
    pill: 'Infinite Repeat',
    title: 'Infinite Geometric Corridor',
    desc: 'Modulo domain repetition carves endless architectural arches with volumetric cyan guide rails.',
    accent: [0.1, 0.88, 1.0],
    fallbackAccent: '#0e7490',
    fallbackBg: '#090d1a',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p;
        q.z = mod(q.z + t * 1.4, 2.2) - 1.1;
        float walls = -sdBox(vec3(q.xy, 0.0), vec3(1.15, 1.35, 10.0));
        float arch = max(sdBox(q, vec3(1.22, 1.42, 0.16)), -sdBox(q, vec3(0.86, 1.05, 0.35)));
        float rails = min(
          length(vec2(abs(q.x) - 0.84, q.y + 1.02)) - 0.045,
          length(vec2(abs(q.x) - 0.84, q.y - 1.02)) - 0.045
        );
        return min(min(walls, arch), rails);
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 surf = vec3(0.09, 0.11, 0.18) * (0.35 + 0.85 * diff);
        float stripes = smoothstep(0.84, 0.98, abs(sin(p.z * 2.85 + t * 4.0)));
        return surf + accent * stripes * 0.58;
      }
    `,
  },
  {
    idx: 'PORTAL 02',
    pill: 'Octahedron SDF',
    title: 'Octahedral Shrine',
    desc: 'A levitating crystal octahedron rotates inside a recessed chamber with a pulsing orbital ring.',
    accent: [0.68, 0.42, 1.0],
    fallbackAccent: '#7c3aed',
    fallbackBg: '#12091d',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        float room = -sdBox(p - vec3(0.0, 0.0, 2.5), vec3(1.65, 1.85, 2.6));
        vec3 q = p - vec3(0.0, sin(t * 1.3) * 0.12, 2.45);
        q.xz *= rot(t * 0.85);
        q.xy *= rot(t * 0.45);
        float crystal = sdOctahedron(q, 0.68);
        vec3 r = p - vec3(0.0, 0.0, 2.45);
        r.xy *= rot(-t * 0.5);
        float ring = sdTorus(r.xzy, vec2(0.95, 0.05));
        return min(room, min(crystal, ring));
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 surf = vec3(0.09, 0.1, 0.18) * (0.35 + 0.85 * diff);
        if (dist < 3.4) surf += accent * (0.28 + 0.55 * fres);
        return surf;
      }
    `,
  },
  {
    idx: 'PORTAL 03',
    pill: 'Twisted Torus',
    title: 'Liquid Crystal Torus',
    desc: 'Space-twisted SDF geometry with Fresnel thin-film iridescence suspended in a deep specular void.',
    accent: [1.0, 0.35, 0.72],
    fallbackAccent: '#db2777',
    fallbackBg: '#0e0a1a',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p - vec3(0.0, 0.0, 2.55);
        q.xz *= rot(t * 0.7);
        q.yz *= rot(t * 0.45);
        float twist = sin(q.y * 5.0 + t * 2.2) * 0.08;
        float d = sdTorus(q, vec2(0.72, 0.25 + twist));
        return d + sin(q.x * 8.0 + t) * sin(q.y * 8.0) * 0.025;
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 base = vec3(0.08, 0.1, 0.16) * (0.35 + 0.85 * diff);
        vec3 irid = 0.55 + 0.45 * cos(6.28318 * (fres * 1.35 + t * 0.15 + vec3(0.0, 0.33, 0.67)));
        return mix(base, irid, 0.78);
      }
    `,
  },
  {
    idx: 'PORTAL 04',
    pill: 'Fractal Fold',
    title: 'Menger Sponge Cathedral',
    desc: 'Iterative Menger sponge fractal folding carves infinite recursive stone galleries in depth.',
    accent: [1.0, 0.74, 0.28],
    fallbackAccent: '#b45309',
    fallbackBg: '#120d08',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p - vec3(0.0, 0.0, 2.2);
        q.z = mod(q.z + t * 0.55, 2.4) - 1.2;
        q.xy *= rot(t * 0.12);
        float d = -sdBox(q, vec3(1.15, 1.15, 2.5));
        float s = 1.0;
        for (int m = 0; m < 3; m++) {
          vec3 a = mod(q * s, 2.0) - 1.0;
          s *= 3.0;
          vec3 r = abs(1.0 - 3.0 * abs(a));
          float da = max(r.x, r.y);
          float db = max(r.y, r.z);
          float dc = max(r.z, r.x);
          float c = (min(da, min(db, dc)) - 1.0) / s;
          d = max(d, c);
        }
        return d;
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 stone = vec3(0.16, 0.13, 0.11) * (0.3 + 0.9 * diff);
        float ribs = smoothstep(0.6, 0.95, abs(sin(p.z * 3.5)));
        return stone + accent * (fres * 0.45 + ribs * 0.22);
      }
    `,
  },
  {
    idx: 'PORTAL 05',
    pill: 'Non-Orientable',
    title: 'Mobius Twist Ribbon',
    desc: 'A half-twisted continuous topological band orbits effortlessly inside a dark resonant void.',
    accent: [0.96, 0.42, 0.98],
    fallbackAccent: '#a21caf',
    fallbackBg: '#14081c',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p - vec3(0.0, 0.0, 2.65);
        q.xz *= rot(t * 0.6);
        q.xy *= rot(0.35 + sin(t * 0.4) * 0.2);
        float a = atan(q.z, q.x);
        vec2 r = vec2(length(q.xz) - 0.82, q.y);
        r *= rot(a * 0.5 + t * 0.7);
        vec2 b = abs(r) - vec2(0.28, 0.055);
        float ribbon = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.015;
        return ribbon * 0.72;
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 base = vec3(0.11, 0.09, 0.18) * (0.35 + 0.85 * diff);
        vec3 cyan = vec3(0.2, 0.92, 1.0);
        return base + mix(accent, cyan, 0.5 + 0.5 * N.y) * (0.35 + 0.65 * fres);
      }
    `,
  },
  {
    idx: 'PORTAL 06',
    pill: 'Minimal Surface',
    title: 'Gyroid Organic Lattice',
    desc: 'Triply-periodic sinusoidal gyroid folds form an endless bioluminescent cellular cavern.',
    accent: [0.18, 0.95, 0.68],
    fallbackAccent: '#047857',
    fallbackBg: '#061512',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p;
        q.z += t * 0.85;
        q.xy *= rot(q.z * 0.12);
        float g = dot(sin(q * 2.5), cos(q.yzx * 2.5));
        float lattice = (abs(g) - 0.24) / 2.6;
        float bore = 0.48 - length(p.xy);
        return max(lattice, bore);
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 bio = vec3(0.05, 0.14, 0.12) * (0.35 + 0.85 * diff);
        float pulse = 0.5 + 0.5 * sin(p.z * 2.4 - t * 3.0);
        return bio + accent * (0.28 * pulse + 0.6 * fres);
      }
    `,
  },
  {
    idx: 'PORTAL 07',
    pill: 'Architectural',
    title: 'Neon Brutalist Stairwell',
    desc: 'Monolithic descending concrete steps and recessed light strips repeat into a vertical abyss.',
    accent: [1.0, 0.48, 0.18],
    fallbackAccent: '#c2410c',
    fallbackBg: '#140b07',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p;
        q.z += t * 1.1;
        q.y += t * 0.42;
        float walls = 1.12 - abs(q.x);
        float ceilY = 1.35 - (q.y - q.z * 0.38);
        vec3 s = q;
        s.y -= floor(s.z * 1.6) * 0.24;
        s.z = mod(s.z, 0.625) - 0.3125;
        float stepD = sdBox(vec3(q.x, s.y + 0.65, s.z), vec3(1.15, 0.14, 0.32));
        float pillar = sdBox(vec3(abs(q.x) - 0.92, 0.0, mod(q.z, 2.0) - 1.0), vec3(0.16, 4.0, 0.16));
        return min(min(walls, min(ceilY, stepD)), pillar);
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 concrete = vec3(0.14, 0.14, 0.16) * (0.28 + 0.85 * diff);
        float strip = smoothstep(0.9, 0.99, abs(sin((p.z + t * 1.1) * 5.02)));
        return concrete + accent * strip * 0.72;
      }
    `,
  },
  {
    idx: 'PORTAL 08',
    pill: 'Orbital SDF',
    title: 'Planetary Ringed Monolith',
    desc: 'A dark hovering obelisk stands at the heart of tilted planetary rings and an orbiting halo.',
    accent: [0.38, 0.68, 1.0],
    fallbackAccent: '#1d4ed8',
    fallbackBg: '#070c1a',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p - vec3(0.0, 0.0, 2.75);
        vec3 m = q;
        m.xz *= rot(t * 0.45);
        float mono = sdBox(m, vec3(0.24, 0.88, 0.14)) - 0.02;
        vec3 r1 = q;
        r1.xy *= rot(0.45);
        r1.yz *= rot(0.95 + sin(t * 0.5) * 0.15);
        float ringA = sdTorus(r1, vec2(0.95, 0.035));
        float ringB = sdTorus(r1, vec2(1.22, 0.022));
        vec3 moonP = q - vec3(cos(t * 1.1) * 0.95, sin(t * 1.1) * 0.38, sin(t * 1.1) * 0.72);
        float moon = length(moonP) - 0.13;
        return min(min(mono, moon), min(ringA, ringB));
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 basalt = vec3(0.07, 0.09, 0.14) * (0.3 + 0.85 * diff);
        return basalt + accent * (0.22 + 0.72 * fres);
      }
    `,
  },
  {
    idx: 'PORTAL 09',
    pill: 'Space Folding',
    title: 'Hyperbolic Crystal Cave',
    desc: 'Iterated mirror-plane folds grow jagged crystalline stalactites along an icy subterranean vault.',
    accent: [0.42, 0.94, 1.0],
    fallbackAccent: '#0284c7',
    fallbackBg: '#07131d',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p;
        q.z = mod(q.z + t * 0.95, 2.6) - 1.3;
        q.xy *= rot(0.25 * sin(t * 0.4));
        float bore = 0.55 - length(p.xy);
        for (int i = 0; i < 3; i++) {
          q = abs(q) - vec3(0.42, 0.46, 0.38);
          q.xy *= rot(0.55);
          q.yz *= rot(0.35);
        }
        float crystal = sdOctahedron(q, 0.44);
        return max(crystal, bore);
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 ice = vec3(0.08, 0.16, 0.24) * (0.35 + 0.85 * diff);
        vec3 glint = vec3(0.75, 0.95, 1.0) * pow(fres, 1.5);
        return ice + accent * 0.25 + glint * 0.75;
      }
    `,
  },
  {
    idx: 'PORTAL 10',
    pill: 'Radial Modulo',
    title: 'Cybernetic Circuit Tunnel',
    desc: 'A cylindrical data conduit etched with notched bus ribs and pulsing neon-green telemetry.',
    accent: [0.22, 1.0, 0.48],
    fallbackAccent: '#15803d',
    fallbackBg: '#06140c',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p;
        float zMove = q.z + t * 1.9;
        float ang = atan(q.y, q.x);
        float rad = length(q.xy);
        float cyl = 1.15 - rad;
        float notch = sin(ang * 8.0) * 0.06 + sin(zMove * 3.8) * 0.05;
        float ribZ = abs(mod(zMove, 1.4) - 0.7) - 0.08;
        float rib = max(0.88 - rad, ribZ);
        return min(cyl + notch, rib);
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 dark = vec3(0.05, 0.08, 0.09) * (0.35 + 0.85 * diff);
        float ang = atan(p.y, p.x);
        float traceA = smoothstep(0.92, 0.99, abs(sin(ang * 8.0)));
        float traceZ = smoothstep(0.92, 0.99, abs(sin((p.z + t * 1.9) * 4.5)));
        return dark + accent * (traceA * 0.45 + traceZ * 0.65);
      }
    `,
  },
  {
    idx: 'PORTAL 11',
    pill: 'Colonnade SDF',
    title: 'Floating Archway Cloister',
    desc: 'Repeating arched stone porticos hover above a mirror-flat obsidian floor extending to infinity.',
    accent: [0.95, 0.82, 0.56],
    fallbackAccent: '#92400e',
    fallbackBg: '#120e0a',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        float floorPlane = p.y + 0.95;
        vec3 q = p;
        q.z = mod(q.z + t * 1.15, 2.0) - 1.0;
        vec3 a = vec3(abs(q.x) - 0.78, q.y + 0.15, q.z);
        float col = sdBox(a, vec3(0.14, 0.82, 0.14));
        vec3 topP = vec3(q.x, q.y - 0.72, q.z);
        float lintel = sdBox(topP, vec3(0.96, 0.16, 0.16));
        float archCut = length(vec2(q.x, q.y - 0.25)) - 0.62;
        float portal = max(min(col, lintel), -archCut);
        return min(floorPlane, portal);
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 marble = vec3(0.16, 0.15, 0.14) * (0.3 + 0.85 * diff);
        float isFloor = smoothstep(0.85, 0.98, N.y);
        vec3 floorCol = vec3(0.05, 0.06, 0.09) + accent * fres * 0.45;
        return mix(marble + accent * fres * 0.35, floorCol, isFloor);
      }
    `,
  },
  {
    idx: 'PORTAL 12',
    pill: 'Polar Kaleidoscope',
    title: 'Kaleidoscopic Prism Vault',
    desc: 'Six-way angular domain folding mirrors rotating prism bars into an infinite stained-glass tunnel.',
    accent: [0.98, 0.42, 0.62],
    fallbackAccent: '#be185d',
    fallbackBg: '#140812',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p;
        q.z = mod(q.z + t * 1.25, 2.2) - 1.1;
        q.xy *= rot(p.z * 0.18 + t * 0.25);
        float a = atan(q.y, q.x);
        float r = length(q.xy);
        float seg = 6.2831853 / 6.0;
        a = abs(mod(a, seg) - seg * 0.5);
        vec3 k = vec3(cos(a) * r, sin(a) * r, q.z);
        float prism = sdBox(k - vec3(0.85, 0.0, 0.0), vec3(0.14, 0.18, 0.95));
        float ring = sdTorus(vec3(k.x - 0.68, k.z, k.y), vec2(0.24, 0.04));
        return min(prism, ring);
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 spec = 0.5 + 0.5 * cos(6.28318 * (fres * 1.2 + p.z * 0.25 + vec3(0.0, 0.33, 0.67)));
        return mix(vec3(0.1, 0.08, 0.16) * (0.35 + 0.8 * diff), spec, 0.68);
      }
    `,
  },
  {
    idx: 'PORTAL 13',
    pill: 'Relativistic',
    title: 'Gravity Well Singularity',
    desc: 'A dark event horizon bends space around a blazing relativistic accretion disk and photon ring.',
    accent: [1.0, 0.56, 0.22],
    fallbackAccent: '#ea580c',
    fallbackBg: '#0c070d',
    mapGlsl: `
      float mapScene(vec3 p, float t) {
        vec3 q = p - vec3(0.0, 0.0, 2.7);
        float horizon = length(q) - 0.42;
        vec3 d = q;
        d.xy *= rot(0.28);
        d.yz *= rot(0.32);
        float rad = length(d.xz);
        float swirl = sin(atan(d.z, d.x) * 4.0 - t * 3.2 + rad * 5.0) * 0.02;
        float disk = max(abs(d.y + swirl) - 0.032, abs(rad - 0.88) - 0.34);
        vec3 h = q;
        h.xy *= rot(t * 0.35);
        float photonRing = sdTorus(h.xzy, vec2(0.58, 0.025));
        return min(horizon, min(disk * 0.75, photonRing));
      }
      vec3 shadeSurface(vec3 p, vec3 N, vec3 rd, float dist, float diff, float fres, float t, vec3 accent) {
        vec3 q = p - vec3(0.0, 0.0, 2.7);
        if (length(q) < 0.45) {
          return vec3(0.01, 0.01, 0.02) + accent * pow(fres, 2.2) * 1.3;
        }
        float band = 0.55 + 0.45 * sin(length(q.xz) * 14.0 - t * 4.5);
        return mix(accent * 0.65, vec3(1.0, 0.92, 0.72), band) * (0.65 + 0.5 * fres);
      }
    `,
  },
];

function buildPortalFragmentSource(portal) {
  return `
precision highp float;

uniform vec2 u_origin;
uniform vec2 u_size;
uniform float u_time;
uniform vec2 u_par;
uniform float u_hover;
uniform float u_radius;
uniform float u_parallax;
uniform float u_fov;
uniform float u_glow;
uniform float u_speed;
uniform vec3 u_accent;

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float sdRoundBox2D(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float sdOctahedron(vec3 p, float s) {
  p = abs(p);
  return (p.x + p.y + p.z - s) * 0.57735027;
}

float sdTorus(vec3 p, vec2 t) {
  vec2 q = vec2(length(p.xz) - t.x, p.y);
  return length(q) - t.y;
}

${portal.mapGlsl}

vec3 calcNormal(vec3 p, float t) {
  vec2 e = vec2(0.003, 0.0);
  return normalize(vec3(
    mapScene(p + e.xyy, t) - mapScene(p - e.xyy, t),
    mapScene(p + e.yxy, t) - mapScene(p - e.yxy, t),
    mapScene(p + e.yyx, t) - mapScene(p - e.yyx, t)
  ));
}

void main() {
  vec2 localPx = gl_FragCoord.xy - u_origin;
  vec2 halfSize = u_size * 0.5;
  vec2 p2d = localPx - halfSize;
  float r = min(u_radius, min(halfSize.x, halfSize.y));
  float d2d = sdRoundBox2D(p2d, halfSize, r);
  float alpha = 1.0 - smoothstep(-1.0, 1.0, d2d);
  if (alpha <= 0.001) discard;

  vec2 localUv = p2d / max(min(halfSize.x, halfSize.y), 1.0);
  float t = u_time * u_speed;

  vec3 ro = vec3(u_par.x * u_parallax, u_par.y * u_parallax, 0.0);
  vec3 rd = normalize(vec3(localUv - u_par * u_parallax * 0.35, u_fov));

  float dist = 0.0;
  float glowAcc = 0.0;
  bool hit = false;
  for (int i = 0; i < 44; i++) {
    vec3 p = ro + rd * dist;
    float d = mapScene(p, t);
    glowAcc += exp(-abs(d) * 7.5) * 0.032;
    if (d < 0.0035) {
      hit = true;
      break;
    }
    dist += d * 0.86;
    if (dist > 13.5) break;
  }

  vec3 col = mix(vec3(0.015, 0.02, 0.045), u_accent * 0.16, glowAcc * u_glow);

  if (hit) {
    vec3 p = ro + rd * dist;
    vec3 N = calcNormal(p, t);
    vec3 L = normalize(vec3(u_par.x * 1.4, 0.8 + u_par.y, -0.6));
    float diff = max(dot(N, L), 0.0);
    float fres = pow(1.0 - max(dot(N, -rd), 0.0), 3.0);
    float fog = exp(-dist * 0.16);
    vec3 surf = shadeSurface(p, N, rd, dist, diff, fres, t, u_accent);
    col = mix(vec3(0.015, 0.02, 0.045), surf + u_accent * fres * (0.78 + 0.35 * u_hover), fog);
  }

  col += u_accent * glowAcc * 0.52 * u_glow;

  float rim = 1.0 - smoothstep(0.0, 2.4, abs(d2d));
  col += mix(vec3(0.65, 0.82, 1.0), u_accent, 0.45) * rim * (0.34 + 0.55 * u_hover);

  gl_FragColor = vec4(col, alpha);
}
`;
}

// Build 13 portal cards dynamically
const gridEl = document.getElementById('portal-grid');
const cardEls = [];
const hoverTargets = new Float32Array(PORTALS.length);
const hoverSmooth = new Float32Array(PORTALS.length);

PORTALS.forEach((portal, idx) => {
  const card = document.createElement('article');
  card.className = 'portal-card';
  card.dataset.portal = String(idx);
  card.style.setProperty('--fallback-accent', portal.fallbackAccent);
  card.style.setProperty('--fallback-bg', portal.fallbackBg);
  card.innerHTML = `
    <div class="portal-top">
      <span class="portal-idx">${portal.idx}</span>
      <span class="portal-pill">${portal.pill}</span>
    </div>
    <div class="portal-bottom">
      <h2>${portal.title}</h2>
      <p>${portal.desc}</p>
    </div>
  `;
  card.addEventListener('pointerenter', () => { hoverTargets[idx] = 1; });
  card.addEventListener('pointerleave', () => { hoverTargets[idx] = 0; });
  gridEl.appendChild(card);
  cardEls.push(card);
});

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: true });

const state = {
  parallax: 0.65,
  fov: 1.35,
  glow: 1.15,
  speed: 1.0,
  fallback: false,
  mouse: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 },
  smoothMouse: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 },
};

window.addEventListener('pointermove', (e) => {
  state.mouse.x = e.clientX;
  state.mouse.y = e.clientY;
});

let quadBuffer = null;
const portalPrograms = [];

if (gl) {
  try {
    quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    for (let i = 0; i < PORTALS.length; i++) {
      const fragSrc = buildPortalFragmentSource(PORTALS[i]);
      const prog = createProgram(gl, FULLSCREEN_VERT, fragSrc);
      const posLoc = gl.getAttribLocation(prog, 'a_pos');
      portalPrograms.push({
        prog,
        posLoc,
        locs: {
          origin: gl.getUniformLocation(prog, 'u_origin'),
          size: gl.getUniformLocation(prog, 'u_size'),
          time: gl.getUniformLocation(prog, 'u_time'),
          par: gl.getUniformLocation(prog, 'u_par'),
          hover: gl.getUniformLocation(prog, 'u_hover'),
          radius: gl.getUniformLocation(prog, 'u_radius'),
          parallax: gl.getUniformLocation(prog, 'u_parallax'),
          fov: gl.getUniformLocation(prog, 'u_fov'),
          glow: gl.getUniformLocation(prog, 'u_glow'),
          speed: gl.getUniformLocation(prog, 'u_speed'),
          accent: gl.getUniformLocation(prog, 'u_accent'),
        },
      });
    }
  } catch (err) {
    console.error(err);
    document.body.classList.add('css-fallback');
  }
} else {
  document.body.classList.add('css-fallback');
}

function render(now) {
  requestAnimationFrame(render);
  if (!gl || portalPrograms.length === 0 || state.fallback) return;

  resizeCanvas(canvas, 1.5);
  const w = canvas.width;
  const h = canvas.height;
  const dpr = w / Math.max(1, canvas.clientWidth);
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);

  state.smoothMouse.x += (state.mouse.x - state.smoothMouse.x) * 0.1;
  state.smoothMouse.y += (state.mouse.y - state.smoothMouse.y) * 0.1;

  const parX = (state.smoothMouse.x / vw - 0.5) * 1.25;
  const parY = ((vh - state.smoothMouse.y) / vh - 0.5) * 1.25;
  const tSec = now * 0.001;

  gl.disable(gl.SCISSOR_TEST);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.SCISSOR_TEST);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);

  for (let i = 0; i < cardEls.length; i++) {
    hoverSmooth[i] += (hoverTargets[i] - hoverSmooth[i]) * 0.12;
    const r = cardEls[i].getBoundingClientRect();
    // Frustum cull offscreen portals for steady 60fps
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) {
      continue;
    }

    const x = Math.floor(r.left * dpr);
    const cw = Math.ceil(r.width * dpr);
    const ch = Math.ceil(r.height * dpr);
    const y = Math.floor(h - r.bottom * dpr);

    gl.scissor(x, y, cw, ch);
    gl.viewport(x, y, cw, ch);

    const entry = portalPrograms[i];
    const { prog, posLoc, locs } = entry;
    gl.useProgram(prog);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const acc = PORTALS[i].accent;
    gl.uniform2f(locs.origin, x, y);
    gl.uniform2f(locs.size, cw, ch);
    gl.uniform1f(locs.time, tSec);
    gl.uniform2f(locs.par, parX, parY);
    gl.uniform1f(locs.hover, hoverSmooth[i]);
    gl.uniform1f(locs.radius, 24.0 * dpr);
    gl.uniform1f(locs.parallax, state.parallax);
    gl.uniform1f(locs.fov, state.fov);
    gl.uniform1f(locs.glow, state.glow);
    gl.uniform1f(locs.speed, state.speed);
    gl.uniform3f(locs.accent, acc[0], acc[1], acc[2]);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
requestAnimationFrame(render);

initShaderHud({
  title: '08 - Raymarched Portals',
  badge: '13 3D SDFs',
  cssLimitNote: 'CSS 3D transforms only rotate flat 2D planes; they cannot raymarch 13 distinct infinite 3D volumes, fractals, and curved non-Euclidean chambers inside cards.',
  fragmentSource: buildPortalFragmentSource(PORTALS[0]),
  uniforms: [
    { key: 'parallax', label: 'Parallax Depth', min: 0.0, max: 1.4, step: 0.05, value: state.parallax },
    { key: 'fov', label: 'Portal Lens FOV', min: 0.8, max: 2.2, step: 0.05, value: state.fov },
    { key: 'glow', label: 'Volumetric Glow', min: 0.3, max: 2.2, step: 0.05, value: state.glow },
    { key: 'speed', label: 'Motion Speed', min: 0.0, max: 2.5, step: 0.05, value: state.speed },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
