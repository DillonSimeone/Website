import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_time;
uniform vec4 u_cards[3];
uniform vec4 u_cracks[6];
uniform float u_goldWidth;
uniform float u_goldShine;
uniform float u_crackSpread;
uniform float u_ceramicGrain;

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
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.05;
    a *= 0.5;
  }
  return v;
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Compute jagged seeded radial + branching kintsugi fracture mask around a click impact
vec2 evalCrack(vec2 p, vec2 origin, float seed, float age) {
  vec2 d = p - origin;
  float r = length(d);
  float maxR = min(age * 0.55, 0.36 * u_crackSpread);
  if (r > maxR + 0.04) return vec2(0.0);

  // Domain-warped angle creates natural ceramic fracture zig-zags
  float warp = (fbm(p * 18.0 + seed * 7.3) - 0.5) * 0.52
             + (fbm(p * 42.0 - seed * 3.1) - 0.5) * 0.16;
  float ang = atan(d.y, d.x) + warp;

  // 5 primary radiating fault lines per impact with unique angular offsets
  float minSeam = 1.0;
  for (int k = 0; k < 5; k++) {
    float fk = float(k);
    float branchAng = -3.14159 + (fk + 0.35 + 0.4 * hash21(vec2(seed, fk))) * (6.28318 / 5.0);
    float da = abs(atan(sin(ang - branchAng), cos(ang - branchAng)));
    float arcDist = da * max(r, 0.015);
    minSeam = min(minSeam, arcDist);
  }

  // Secondary cross-fracture ring for authentic shard intersections
  float ringR = 0.11 * u_crackSpread + 0.03 * sin(ang * 3.0 + seed * 5.0);
  float crossSeam = abs(r - ringR + warp * 0.06);
  minSeam = min(minSeam, crossSeam * 1.15);

  // Taper width as crack nears its growing tip
  float tipMask = smoothstep(maxR, maxR - 0.04, r);
  float seamW = (0.0042 * u_goldWidth) * (0.45 + 0.65 * tipMask);

  float crackLine = smoothstep(seamW, seamW * 0.22, minSeam) * tipMask;
  // Gold fill sweeps slightly behind the initial fracture propagation
  float goldFill = smoothstep(0.08, 0.48, age - r * 0.9) * crackLine;
  // Subtle dark fissure edge right along the ceramic chip boundary
  float chipEdge = smoothstep(seamW * 2.1, seamW * 0.85, minSeam) * tipMask * (1.0 - crackLine);

  return vec2(goldFill, chipEdge);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 lightPos = vec2((u_mouse.x - 0.5) * aspect, u_mouse.y - 0.5);

  // Warm dark studio tatami/slate table backdrop
  vec3 bg = vec3(0.055, 0.048, 0.042);
  float bgGrain = fbm(p * 14.0);
  bg += vec3(0.025, 0.02, 0.015) * bgGrain;

  vec3 col = bg;

  // Render ceramic vessels aligned to DOM card rects
  for (int i = 0; i < 3; i++) {
    vec4 c = u_cards[i];
    if (c.z > 0.001) {
      vec2 center = vec2((c.x - 0.5) * aspect, c.y - 0.5);
      vec2 halfSz = vec2(c.z * aspect * 0.5, c.w * 0.5);
      vec2 lp = p - center;
      float d = sdRoundBox(lp, halfSz, 0.026);

      if (d < 0.015) {
        float inside = smoothstep(0.004, -0.004, d);

        // Tactile stoneware glaze palette per vessel
        vec3 baseClay = i == 0 ? vec3(0.11, 0.105, 0.10)
                      : i == 1 ? vec3(0.155, 0.145, 0.138)
                      : vec3(0.125, 0.132, 0.138);

        float speckle = hash21(floor(p * 260.0));
        float glaze = fbm(lp * 16.0 + float(i) * 4.2);
        vec3 ceramic = baseClay * (0.86 + 0.28 * glaze);
        ceramic += (speckle - 0.5) * 0.045 * u_ceramicGrain;

        // Soft pointer-driven ceramic sheen
        vec3 L = normalize(vec3(lightPos - p, 0.42));
        vec3 N = normalize(vec3((glaze - 0.5) * 0.18, (fbm(lp * 16.0 + 3.1) - 0.5) * 0.18, 1.0));
        float diff = clamp(dot(N, L), 0.0, 1.0);
        ceramic *= (0.72 + 0.45 * diff);

        // Evaluate all active kintsugi cracks inside this ceramic vessel
        float goldMask = 0.0;
        float chipMask = 0.0;
        for (int k = 0; k < 6; k++) {
          vec4 cr = u_cracks[k];
          if (cr.w >= 0.0) {
            float age = u_time - cr.w;
            if (age >= 0.0) {
              vec2 orig = vec2((cr.x - 0.5) * aspect, cr.y - 0.5);
              vec2 res = evalCrack(p, orig, cr.z, age);
              goldMask = max(goldMask, res.x);
              chipMask = max(chipMask, res.y);
            }
          }
        }

        // Dark chipped glaze bevel bordering the gold seam
        ceramic *= (1.0 - chipMask * 0.65);

        // Metallic 24k gold-lacquer shading with anisotropic specular glint
        vec3 goldBase = vec3(0.76, 0.56, 0.18);
        vec3 goldBright = vec3(1.0, 0.92, 0.58);
        float microMetal = fbm(p * 85.0);
        vec3 goldN = normalize(vec3((microMetal - 0.5) * 0.7, (fbm(p * 85.0 + 5.2) - 0.5) * 0.7, 1.0));
        vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
        float spec = pow(max(dot(goldN, H), 0.0), 18.0) * (1.35 * u_goldShine);
        float fresnel = 0.55 + 0.45 * diff;

        vec3 goldCol = goldBase * fresnel + goldBright * spec + vec3(0.22, 0.14, 0.03);

        vec3 finalCard = mix(ceramic, goldCol, clamp(goldMask, 0.0, 1.0));

        // Subtle rim bevel around ceramic card
        float rim = smoothstep(0.007, 0.0, abs(d));
        col = mix(col, finalCard, inside);
        col += vec3(0.42, 0.36, 0.26) * rim * 0.32;
      }
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const cards = Array.from(document.querySelectorAll('[data-vessel-card]'));
const resetBtn = document.getElementById('reset-btn');
const crackCountEl = document.getElementById('crack-count');

const state = {
  goldWidth: 1.1,
  goldShine: 1.25,
  crackSpread: 1.1,
  ceramicGrain: 0.9,
  fallback: false,
};

const MAX_CRACKS = 6;
const cracks = Array.from({ length: MAX_CRACKS }, () => ({ x: 0.5, y: 0.5, seed: 1, t: -10 }));
let crackCursor = 0;
let totalCracks = 0;

const startTime = performance.now();
function nowSec() {
  return (performance.now() - startTime) * 0.001;
}

function updateCrackCount() {
  crackCountEl.textContent = `FRACTURES: ${Math.min(totalCracks, MAX_CRACKS)} / ${MAX_CRACKS}`;
}

function addCrack(clientX, clientY) {
  const x = clientX / Math.max(window.innerWidth, 1);
  const y = 1.0 - clientY / Math.max(window.innerHeight, 1);
  cracks[crackCursor] = {
    x,
    y,
    seed: Math.random() * 100 + 1,
    t: nowSec(),
  };
  crackCursor = (crackCursor + 1) % MAX_CRACKS;
  totalCracks++;
  updateCrackCount();
}

cards.forEach((card) => {
  card.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    addCrack(e.clientX, e.clientY);
  });
});

resetBtn.addEventListener('click', () => {
  for (let i = 0; i < MAX_CRACKS; i++) {
    cracks[i].t = -10;
  }
  crackCursor = 0;
  totalCracks = 0;
  updateCrackCount();
});

const targetMouse = { x: 0.5, y: 0.6 };
const smoothMouse = { x: 0.5, y: 0.6 };

window.addEventListener('pointermove', (e) => {
  targetMouse.x = e.clientX / Math.max(window.innerWidth, 1);
  targetMouse.y = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

const hud = initShaderHud({
  title: 'Kintsugi Gold Repair',
  badge: 'Kintsugi',
  cssLimitNote: 'CSS cannot fracture surfaces along unique seeded fault paths on click and shade metallic gold-lacquer seams with dynamic pointer speculars.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'goldWidth', label: 'Gold Seam Width', min: 0.4, max: 2.2, step: 0.05, value: state.goldWidth },
    { key: 'goldShine', label: 'Metallic Luster', min: 0.3, max: 2.2, step: 0.05, value: state.goldShine },
    { key: 'crackSpread', label: 'Fracture Reach', min: 0.5, max: 2.0, step: 0.05, value: state.crackSpread },
    { key: 'ceramicGrain', label: 'Glaze Texture', min: 0.0, max: 1.8, step: 0.05, value: state.ceramicGrain },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

if (!gl) {
  hud.setFallback(true);
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
  gl.useProgram(program);
  createFullscreenQuad(gl, program);

  const uRes = gl.getUniformLocation(program, 'u_res');
  const uMouse = gl.getUniformLocation(program, 'u_mouse');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uCards = gl.getUniformLocation(program, 'u_cards');
  const uCracks = gl.getUniformLocation(program, 'u_cracks');
  const uGoldWidth = gl.getUniformLocation(program, 'u_goldWidth');
  const uGoldShine = gl.getUniformLocation(program, 'u_goldShine');
  const uCrackSpread = gl.getUniformLocation(program, 'u_crackSpread');
  const uCeramicGrain = gl.getUniformLocation(program, 'u_ceramicGrain');

  const cardArr = new Float32Array(3 * 4);
  const crackArr = new Float32Array(MAX_CRACKS * 4);

  // Seed one initial graceful kintsugi repair on the center vessel
  setTimeout(() => {
    const midCard = cards[1];
    if (midCard) {
      const r = midCard.getBoundingClientRect();
      addCrack(r.left + r.width * 0.52, r.top + r.height * 0.48);
    }
  }, 220);

  function syncCards() {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    cards.forEach((el, i) => {
      if (i >= 3) return;
      const r = el.getBoundingClientRect();
      cardArr[i * 4 + 0] = (r.left + r.width * 0.5) / w;
      cardArr[i * 4 + 1] = 1.0 - (r.top + r.height * 0.5) / h;
      cardArr[i * 4 + 2] = r.width / w;
      cardArr[i * 4 + 3] = r.height / h;
    });
  }

  function frame() {
    smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.12;
    smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.12;
    syncCards();

    for (let i = 0; i < MAX_CRACKS; i++) {
      crackArr[i * 4 + 0] = cracks[i].x;
      crackArr[i * 4 + 1] = cracks[i].y;
      crackArr[i * 4 + 2] = cracks[i].seed;
      crackArr[i * 4 + 3] = cracks[i].t;
    }

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
      gl.uniform1f(uTime, nowSec());
      gl.uniform4fv(uCards, cardArr);
      gl.uniform4fv(uCracks, crackArr);
      gl.uniform1f(uGoldWidth, state.goldWidth);
      gl.uniform1f(uGoldShine, state.goldShine);
      gl.uniform1f(uCrackSpread, state.crackSpread);
      gl.uniform1f(uCeramicGrain, state.ceramicGrain);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
