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
uniform float u_turb;
uniform float u_sparkles;
uniform float u_glow;
uniform vec4 u_wake[14];

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = r * p * 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 uv = v_uv * aspect;
  float t = u_time;

  // Deep abyssal ocean backdrop
  vec3 water = mix(vec3(0.006, 0.022, 0.052), vec3(0.012, 0.048, 0.095), v_uv.y);

  // Fluid turbulence warp field
  vec2 flow = vec2(
    fbm(uv * 3.2 + vec2(t * 0.22, -t * 0.14)) - 0.5,
    fbm(uv * 3.2 + vec2(-t * 0.18, t * 0.20) + 4.3) - 0.5
  );
  vec2 warpedUv = uv + flow * 0.16 * u_turb;

  // Accumulate stirred bioluminescent wake cloud
  float wakeField = 0.0;
  for (int i = 0; i < 14; i++) {
    vec2 wp = u_wake[i].xy * aspect;
    float energy = u_wake[i].z;
    float radius = max(u_wake[i].w, 0.04);
    float d = length(warpedUv - wp) / radius;
    wakeField += exp(-d * d * 2.1) * energy;
  }

  // Ambient gentle ocean current wisps
  float wisp = pow(fbm(warpedUv * 4.5 + vec2(0.0, t * 0.12)), 2.5) * 0.18;
  float bio = clamp(wakeField + wisp, 0.0, 2.4);

  // Glittering individual dinoflagellate plankton cells excited by wakeField
  vec2 cellUv = warpedUv * (52.0 + u_sparkles * 38.0);
  vec2 cellId = floor(cellUv);
  vec2 cellF = fract(cellUv) - 0.5;
  float rnd = hash21(cellId);
  vec2 jitter = (vec2(rnd, hash21(cellId + 19.3)) - 0.5) * 0.65;
  float dotDist = length(cellF - jitter);
  float twinkle = 0.5 + 0.5 * sin(t * 6.0 + rnd * 40.0);
  float speck = smoothstep(0.22, 0.03, dotDist) * step(0.45, rnd) * twinkle;

  // Faint drifting marine snow everywhere
  float snow = speck * 0.08 * u_sparkles;
  // Intense bioluminescent specks inside stirred trail
  float excitedSpecks = speck * smoothstep(0.06, 0.7, wakeField) * (1.2 + u_sparkles * 1.4);

  vec3 deepCyan = vec3(0.04, 0.42, 0.96);
  vec3 brightCyan = vec3(0.08, 0.96, 1.0);
  vec3 coreWhite = vec3(0.82, 1.0, 1.0);

  vec3 bioCol = mix(deepCyan, brightCyan, smoothstep(0.1, 0.9, bio));
  bioCol = mix(bioCol, coreWhite, smoothstep(1.0, 2.0, bio));

  vec3 col = water;
  col += bioCol * bio * 0.62 * u_glow;
  col += vec3(0.35, 0.98, 1.0) * (excitedSpecks + snow) * u_glow;

  // Subtle underwater depth vignette
  vec2 vc = v_uv - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.42;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const WAKE_COUNT = 14;
const wake = Array.from({ length: WAKE_COUNT }, (_, i) => ({
  x: 0.35 + (i / WAKE_COUNT) * 0.3,
  y: 0.48 + Math.sin(i * 0.6) * 0.08,
  energy: 0.45 * (1.0 - i / WAKE_COUNT),
  radius: 0.12,
}));

const state = {
  turb: 1.05,
  decay: 0.968,
  sparkles: 1.0,
  glow: 1.25,
  fallback: false,
  lastX: 0.5,
  lastY: 0.5,
  head: 0,
};

function injectWake(nx, ny, energy, radius) {
  state.head = (state.head + 1) % WAKE_COUNT;
  wake[state.head].x = nx;
  wake[state.head].y = ny;
  wake[state.head].energy = energy;
  wake[state.head].radius = radius;
}

document.getElementById('agitate-btn').addEventListener('click', () => {
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    injectWake(0.5 + Math.cos(a) * 0.16, 0.5 + Math.sin(a) * 0.14, 1.25, 0.16);
  }
});

window.addEventListener('pointermove', (e) => {
  const nx = e.clientX / Math.max(window.innerWidth, 1);
  const ny = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  const dist = Math.hypot(nx - state.lastX, ny - state.lastY);
  if (dist > 0.012) {
    const energy = Math.min(0.45 + dist * 9.5, 1.35);
    injectWake(nx, ny, energy, 0.1 + Math.min(dist * 0.6, 0.08));
    state.lastX = nx;
    state.lastY = ny;
  }
});

let program = null;
let loc = {};

if (gl) {
  program = createProgram(gl, FULLSCREEN_VERT, FRAGMENT_SHADER);
  gl.useProgram(program);
  createFullscreenQuad(gl, program);
  loc = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    turb: gl.getUniformLocation(program, 'u_turb'),
    sparkles: gl.getUniformLocation(program, 'u_sparkles'),
    glow: gl.getUniformLocation(program, 'u_glow'),
    wake: gl.getUniformLocation(program, 'u_wake'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Bioluminescent Plankton',
  badge: 'Fluid GLSL',
  cssLimitNote: 'CSS cannot advect decaying bioluminescent wake ribbons through fBm eddy turbulence with twinkling micro-plankton particles.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'turb', label: 'Fluid Turbulence', min: 0.2, max: 2.2, step: 0.05, value: state.turb },
    { key: 'decay', label: 'Luciferin Persistence', min: 0.91, max: 0.992, step: 0.002, value: state.decay },
    { key: 'sparkles', label: 'Plankton Density', min: 0.2, max: 2.0, step: 0.05, value: state.sparkles },
    { key: 'glow', label: 'Bioluminescence', min: 0.4, max: 2.2, step: 0.05, value: state.glow },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

const wakeFlat = new Float32Array(WAKE_COUNT * 4);
const start = performance.now();

function render(now) {
  requestAnimationFrame(render);
  for (let i = 0; i < WAKE_COUNT; i++) {
    wake[i].energy *= state.decay;
    wake[i].radius = Math.min(wake[i].radius + 0.0007, 0.24);
    wakeFlat[i * 4] = wake[i].x;
    wakeFlat[i * 4 + 1] = wake[i].y;
    wakeFlat[i * 4 + 2] = wake[i].energy;
    wakeFlat[i * 4 + 3] = wake[i].radius;
  }

  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  gl.viewport(0, 0, canvas.width, canvas.height);

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, (now - start) * 0.001);
  gl.uniform1f(loc.turb, state.turb);
  gl.uniform1f(loc.sparkles, state.sparkles);
  gl.uniform1f(loc.glow, state.glow);
  gl.uniform4fv(loc.wake, wakeFlat);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
