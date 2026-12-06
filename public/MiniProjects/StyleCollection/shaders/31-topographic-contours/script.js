import { initShaderHud } from '../shared/shader-hud.js';
import {
  FULLSCREEN_VERT,
  createProgram,
  createFullscreenQuad,
  resizeCanvas,
} from '../shared/webgl-utils.js';

const FRAGMENT_SHADER = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_contours;
uniform float u_elevation;
uniform float u_glow;
uniform float u_drift;
uniform vec4 u_peaks[3];

float hash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}

float elevationAt(vec2 uv, vec2 aspect) {
  vec2 p = uv * aspect * 2.4 + vec2(u_time * 0.06 * u_drift, u_time * 0.03 * u_drift);
  float h = fbm(p) * 0.65 + fbm(p * 2.1 - 3.2) * 0.25;

  // Interactive peaks under UI cards
  for (int i = 0; i < 3; i++) {
    vec2 center = u_peaks[i].xy;
    float boost = u_peaks[i].z;
    float rad = max(u_peaks[i].w, 0.08);
    float d = length((uv - center) * aspect) / rad;
    h += exp(-d * d * 1.45) * boost * u_elevation;
  }

  // Subtle pointer survey hill
  float dm = length((uv - u_mouse) * aspect) / 0.22;
  h += exp(-dm * dm * 1.6) * 0.22 * u_elevation;

  return h;
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float h = elevationAt(v_uv, aspect);

  // Finite-difference gradient for crisp uniform-width contour lines
  vec2 eps = vec2(1.5 / max(u_res.x, 1.0), 1.5 / max(u_res.y, 1.0));
  float hx = elevationAt(v_uv + vec2(eps.x, 0.0), aspect) - h;
  float hy = elevationAt(v_uv + vec2(0.0, eps.y), aspect) - h;
  float grad = max(length(vec2(hx, hy)) * u_contours, 0.0015);

  float scaled = h * u_contours;
  float distLine = abs(fract(scaled + 0.5) - 0.5) / grad;
  float minorLine = 1.0 - smoothstep(0.6, 1.65, distLine);

  float scaledMajor = h * (u_contours * 0.2);
  float distMajor = abs(fract(scaledMajor + 0.5) - 0.5) / (grad * 0.2);
  float majorLine = 1.0 - smoothstep(0.75, 1.9, distMajor);

  // Hypsometric valley-to-peak palette
  vec3 valley = vec3(0.025, 0.065, 0.085);
  vec3 mid = vec3(0.055, 0.165, 0.185);
  vec3 ridge = vec3(0.16, 0.42, 0.36);
  vec3 peakGlow = vec3(1.0, 0.74, 0.32);

  vec3 base = mix(valley, mid, smoothstep(0.25, 0.75, h));
  base = mix(base, ridge, smoothstep(0.75, 1.25, h));

  float peakMask = smoothstep(0.95, 1.65, h);
  vec3 lineColor = mix(vec3(0.22, 0.85, 0.70), peakGlow, peakMask);

  vec3 col = base;
  col += lineColor * minorLine * (0.28 + 0.42 * peakMask);
  col += mix(vec3(0.45, 0.96, 0.82), vec3(1.0, 0.86, 0.48), peakMask) * majorLine * (0.65 + 0.55 * u_glow);
  col += peakGlow * peakMask * peakMask * 0.32 * u_glow;

  // Soft edge framing
  vec2 vc = v_uv - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.35;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  contours: 22.0,
  elevation: 0.78,
  glow: 0.95,
  drift: 0.6,
  fallback: false,
  mouseX: 0.5,
  mouseY: 0.5,
  targetX: 0.5,
  targetY: 0.5,
};

const cards = Array.from(document.querySelectorAll('.summit-card'));
const peaks = cards.map(() => ({ x: 0.5, y: 0.4, h: 0.25, targetH: 0.25, r: 0.24 }));

cards.forEach((card, i) => {
  card.addEventListener('pointerenter', () => {
    peaks[i].targetH = 1.05;
  });
  card.addEventListener('pointerleave', () => {
    peaks[i].targetH = 0.25;
  });
});

function syncCardCenters() {
  const w = Math.max(window.innerWidth, 1);
  const h = Math.max(window.innerHeight, 1);
  cards.forEach((card, i) => {
    const rect = card.getBoundingClientRect();
    peaks[i].x = (rect.left + rect.width * 0.5) / w;
    peaks[i].y = 1.0 - (rect.top + rect.height * 0.5) / h;
    peaks[i].r = Math.max(0.16, Math.min(0.32, rect.width / w));
  });
}

window.addEventListener('resize', syncCardCenters);
window.addEventListener('scroll', syncCardCenters, { passive: true });
window.addEventListener('pointermove', (e) => {
  state.targetX = e.clientX / Math.max(window.innerWidth, 1);
  state.targetY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});
syncCardCenters();

let program = null;
let loc = {};

if (gl) {
  program = createProgram(gl, FULLSCREEN_VERT, FRAGMENT_SHADER);
  gl.useProgram(program);
  createFullscreenQuad(gl, program);
  loc = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    mouse: gl.getUniformLocation(program, 'u_mouse'),
    contours: gl.getUniformLocation(program, 'u_contours'),
    elevation: gl.getUniformLocation(program, 'u_elevation'),
    glow: gl.getUniformLocation(program, 'u_glow'),
    drift: gl.getUniformLocation(program, 'u_drift'),
    peaks: gl.getUniformLocation(program, 'u_peaks'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Topographic Contours',
  badge: 'Isoline GLSL',
  cssLimitNote: 'CSS cannot evaluate continuous fBm elevation fields, dynamic Gaussian peaks under DOM cards, or gradient-normalized iso-contour lines.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'contours', label: 'Contour Density', min: 8, max: 42, step: 1, value: state.contours },
    { key: 'elevation', label: 'Peak Uplift', min: 0.2, max: 1.5, step: 0.05, value: state.elevation },
    { key: 'glow', label: 'Summit Glow', min: 0.1, max: 1.8, step: 0.05, value: state.glow },
    { key: 'drift', label: 'Tectonic Drift', min: 0.0, max: 2.0, step: 0.05, value: state.drift },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

const peakData = new Float32Array(12);
const start = performance.now();

function render(now) {
  requestAnimationFrame(render);
  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  gl.viewport(0, 0, canvas.width, canvas.height);

  state.mouseX += (state.targetX - state.mouseX) * 0.1;
  state.mouseY += (state.targetY - state.mouseY) * 0.1;

  for (let i = 0; i < 3; i++) {
    peaks[i].h += (peaks[i].targetH - peaks[i].h) * 0.09;
    peakData[i * 4] = peaks[i].x;
    peakData[i * 4 + 1] = peaks[i].y;
    peakData[i * 4 + 2] = peaks[i].h;
    peakData[i * 4 + 3] = peaks[i].r;
  }

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, (now - start) * 0.001);
  gl.uniform2f(loc.mouse, state.mouseX, state.mouseY);
  gl.uniform1f(loc.contours, state.contours);
  gl.uniform1f(loc.elevation, state.elevation);
  gl.uniform1f(loc.glow, state.glow);
  gl.uniform1f(loc.drift, state.drift);
  gl.uniform4fv(loc.peaks, peakData);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
