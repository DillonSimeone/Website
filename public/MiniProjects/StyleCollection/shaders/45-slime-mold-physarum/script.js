import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_time;
uniform vec3 u_nodes[4];
uniform float u_flowSpeed;
uniform float u_branching;
uniform float u_thickness;
uniform float u_glow;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.23);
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
    p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.04;
    a *= 0.5;
  }
  return v;
}

// Organic warped tendril field between two active nodes
float tendrilLink(vec2 p, vec2 a, vec2 b, float seed) {
  vec2 ba = b - a;
  float len = max(length(ba), 0.001);
  vec2 dir = ba / len;
  vec2 perp = vec2(-dir.y, dir.x);

  float t = clamp(dot(p - a, dir) / len, 0.0, 1.0);
  // Envelope tapers smoothly at endpoints
  float env = sin(t * 3.14159);

  // Domain-warped organic meander
  float n1 = fbm(p * (4.2 * u_branching) + vec2(seed, u_time * 0.14)) - 0.5;
  float n2 = fbm(p * (9.5 * u_branching) - vec2(u_time * 0.2, seed * 1.7)) - 0.5;
  float offset = (n1 * 0.22 + n2 * 0.08) * env;

  float distToCore = abs(dot(p - a, perp) - offset);
  // Also clamp beyond segment ends
  float endCap = length(p - (a + ba * t));
  float d = max(distToCore, endCap - 0.045);

  // Main cytoplasmic vein + forked capillary
  float mainVein = exp(-pow(d / (0.011 * u_thickness), 2.0));
  float forkDist = abs(dot(p - a, perp) - offset * 1.85 + sin(t * 9.0 + seed) * 0.04 * env);
  float forkVein = exp(-pow(max(forkDist, endCap - 0.05) / (0.006 * u_thickness), 2.0)) * 0.65;

  // Peristaltic nutrient pulse traveling along the vein
  float pulse = 0.55 + 0.45 * sin(t * 16.0 - u_time * (4.2 * u_flowSpeed) + seed * 3.0);
  return (mainVein + forkVein) * (0.65 + 0.75 * pulse);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 m = vec2((u_mouse.x - 0.5) * aspect, u_mouse.y - 0.5);

  // Subtle substrate agar dark field
  vec3 bg = vec3(0.02, 0.032, 0.016);
  float agar = fbm(p * 6.0);
  bg += vec3(0.025, 0.04, 0.015) * agar;

  // Compute organic transport network between all active card pairs
  float network = 0.0;
  float nodeGlow = 0.0;

  vec2 nPos[4];
  float nAct[4];
  for (int i = 0; i < 4; i++) {
    nPos[i] = vec2((u_nodes[i].x - 0.5) * aspect, u_nodes[i].y - 0.5);
    nAct[i] = u_nodes[i].z;
    if (nAct[i] > 0.05) {
      float d = length(p - nPos[i]);
      // Spore halo + radiating micro-filaments around active node
      float ang = atan(p.y - nPos[i].y, p.x - nPos[i].x);
      float rays = 0.5 + 0.5 * sin(ang * 12.0 + fbm(p * 12.0) * 6.0);
      nodeGlow += exp(-d * 6.5) * (0.45 + 0.55 * rays) * nAct[i];
    }
  }

  // Connect all active pairs (6 edges)
  network += tendrilLink(p, nPos[0], nPos[1], 1.1) * nAct[0] * nAct[1];
  network += tendrilLink(p, nPos[2], nPos[3], 2.3) * nAct[2] * nAct[3];
  network += tendrilLink(p, nPos[0], nPos[2], 3.7) * nAct[0] * nAct[2];
  network += tendrilLink(p, nPos[1], nPos[3], 4.9) * nAct[1] * nAct[3];
  network += tendrilLink(p, nPos[0], nPos[3], 6.2) * nAct[0] * nAct[3] * 0.85;
  network += tendrilLink(p, nPos[1], nPos[2], 7.5) * nAct[1] * nAct[2] * 0.85;

  // Foraging tendrils reaching toward pointer
  for (int i = 0; i < 4; i++) {
    if (nAct[i] > 0.05) {
      float dm = length(m - nPos[i]);
      float reach = smoothstep(0.95, 0.15, dm) * nAct[i];
      network += tendrilLink(p, nPos[i], m, 10.0 + float(i) * 1.9) * reach * 0.72;
    }
  }

  // Fine web-like secondary slime mycelium texture modulated by network proximity
  float ridge = 1.0 - abs(fbm(p * (10.0 * u_branching) + vec2(u_time * 0.08, -u_time * 0.06)) * 2.0 - 1.0);
  float web = pow(ridge, 5.0) * clamp(network * 1.4 + nodeGlow * 0.9, 0.0, 1.0);

  float energy = (network * 0.95 + web * 0.7 + nodeGlow * 0.55) * u_glow;

  // Bioluminescent Physarum palette: deep olive -> chartreuse -> golden core
  vec3 col = bg;
  vec3 outerTint = vec3(0.45, 0.72, 0.08);
  vec3 midTint = vec3(0.84, 0.98, 0.22);
  vec3 coreTint = vec3(1.0, 0.94, 0.62);

  col += outerTint * smoothstep(0.05, 0.6, energy) * 0.75;
  col += midTint * smoothstep(0.35, 1.2, energy) * 0.85;
  col += coreTint * smoothstep(0.95, 2.0, energy) * 0.75;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const cards = Array.from(document.querySelectorAll('[data-bio-node]'));

const state = {
  flowSpeed: 1.0,
  branching: 1.1,
  thickness: 1.15,
  glow: 1.05,
  fallback: false,
};

const activeFlags = [1, 1, 1, 1];
const smoothActive = [1, 1, 1, 1];

cards.forEach((card, idx) => {
  card.addEventListener('click', () => {
    activeFlags[idx] = activeFlags[idx] ? 0 : 1;
    card.classList.toggle('is-active', Boolean(activeFlags[idx]));
    const badge = card.querySelector('.node-state');
    if (badge) badge.textContent = activeFlags[idx] ? 'ACTIVE' : 'DORMANT';
  });
});

const targetMouse = { x: 0.5, y: 0.5 };
const smoothMouse = { x: 0.5, y: 0.5 };

window.addEventListener('pointermove', (e) => {
  targetMouse.x = e.clientX / Math.max(window.innerWidth, 1);
  targetMouse.y = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

const hud = initShaderHud({
  title: 'Slime Mold Physarum',
  badge: 'Bio-Net',
  cssLimitNote: 'CSS cannot synthesize domain-warped organic transport veins with live peristaltic nutrient flow between arbitrary DOM hubs.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'flowSpeed', label: 'Nutrient Pulse', min: 0.2, max: 2.5, step: 0.05, value: state.flowSpeed },
    { key: 'branching', label: 'Tendril Complexity', min: 0.5, max: 2.2, step: 0.05, value: state.branching },
    { key: 'thickness', label: 'Vein Width', min: 0.5, max: 2.2, step: 0.05, value: state.thickness },
    { key: 'glow', label: 'Bioluminescence', min: 0.3, max: 1.8, step: 0.05, value: state.glow },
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
  const uNodes = gl.getUniformLocation(program, 'u_nodes');
  const uFlowSpeed = gl.getUniformLocation(program, 'u_flowSpeed');
  const uBranching = gl.getUniformLocation(program, 'u_branching');
  const uThickness = gl.getUniformLocation(program, 'u_thickness');
  const uGlow = gl.getUniformLocation(program, 'u_glow');

  const nodeArr = new Float32Array(4 * 3);
  const start = performance.now();

  function syncNodes() {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    cards.forEach((el, i) => {
      if (i >= 4) return;
      smoothActive[i] += (activeFlags[i] - smoothActive[i]) * 0.09;
      const r = el.getBoundingClientRect();
      nodeArr[i * 3 + 0] = (r.left + r.width * 0.5) / w;
      nodeArr[i * 3 + 1] = 1.0 - (r.top + r.height * 0.5) / h;
      nodeArr[i * 3 + 2] = smoothActive[i];
    });
  }

  function frame() {
    smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.1;
    smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.1;
    syncNodes();

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform3fv(uNodes, nodeArr);
      gl.uniform1f(uFlowSpeed, state.flowSpeed);
      gl.uniform1f(uBranching, state.branching);
      gl.uniform1f(uThickness, state.thickness);
      gl.uniform1f(uGlow, state.glow);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
