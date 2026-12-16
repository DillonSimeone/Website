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
uniform float u_vel;
uniform float u_burst;
uniform float u_threshold;
uniform float u_smear;
uniform float u_chroma;
uniform float u_angle;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

// Bold procedural graphic poster source to be pixel-sorted
vec3 posterSource(vec2 uv, float t) {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 p = (uv - 0.5) * aspect;

  vec3 col = vec3(0.05, 0.055, 0.09);

  // Diagonal Swiss stripes
  float diag = sin((p.x * 1.1 + p.y * 0.85) * 14.0 - t * 0.45);
  col = mix(col, vec3(0.11, 0.22, 0.72), smoothstep(0.25, 0.35, diag));

  // Bold geometric circles & bars
  float c1 = length(p - vec2(-0.34, 0.12));
  col = mix(col, vec3(0.96, 0.22, 0.34), smoothstep(0.29, 0.28, c1));

  float c2 = length(p - vec2(0.32, -0.06));
  col = mix(col, vec3(0.98, 0.82, 0.22), smoothstep(0.24, 0.23, c2));

  // Crisp cyan ring
  float ring = abs(length(p - vec2(0.05, 0.08)) - 0.34);
  col = mix(col, vec3(0.05, 0.92, 0.98), smoothstep(0.032, 0.024, ring));

  // High-contrast white typographic-style horizontal blocks
  float bar1 = step(abs(p.y - 0.26), 0.042) * step(abs(p.x + 0.05), 0.58);
  float bar2 = step(abs(p.y + 0.28), 0.032) * step(abs(p.x - 0.1), 0.46);
  col = mix(col, vec3(0.97, 0.98, 1.0), max(bar1, bar2));

  return col;
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 pixelSortSample(vec2 uv, vec2 dir, float amount, float t) {
  vec3 base = posterSource(uv, t);
  float baseL = luma(base);

  // Column/row quantization for crisp pixel-sort bands
  vec2 perp = vec2(-dir.y, dir.x);
  float bandId = floor(dot(uv, perp) * 180.0);
  float bandRnd = hash11(bandId + floor(t * 2.0) * 0.01);

  float span = amount * (0.35 + 0.95 * bandRnd);
  vec3 best = base;
  float bestL = baseL;

  // Multi-tap directional luminance sort approximation
  for (int i = 1; i <= 10; i++) {
    float fi = float(i) / 10.0;
    vec2 suv = uv - dir * fi * span;
    vec3 sCol = posterSource(suv, t);
    float sL = luma(sCol);
    if (sL > u_threshold && sL > bestL) {
      bestL = sL;
      best = mix(best, sCol, 0.78);
    }
  }

  return best;
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float distMouse = length((v_uv - u_mouse) * aspect);
  float localTrigger = exp(-distMouse * distMouse * 6.5);

  // Combined kinetic energy from cursor velocity + click burst + ambient pulse
  float energy = clamp(0.14 + u_vel * 1.45 * (0.35 + localTrigger) + u_burst * 1.3, 0.0, 2.2);
  float sortSpan = u_smear * energy * 0.26;

  float rad = u_angle * 1.5707963;
  vec2 dir = vec2(cos(rad), sin(rad));

  // RGB channel-split pixel sorting
  float split = u_chroma * 0.012 * energy;
  vec3 cR = pixelSortSample(v_uv + dir * split, dir, sortSpan, u_time);
  vec3 cG = pixelSortSample(v_uv, dir, sortSpan, u_time);
  vec3 cB = pixelSortSample(v_uv - dir * split, dir, sortSpan, u_time);

  vec3 col = vec3(cR.r, cG.g, cB.b);

  // Subtle scan-band sheen during high bursts
  float glitchLine = step(0.96, hash11(floor(v_uv.y * 140.0) + floor(u_time * 18.0))) * energy * 0.14;
  col += vec3(0.9, 0.95, 1.0) * glitchLine;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  threshold: 0.42,
  smear: 0.85,
  chroma: 0.7,
  angle: 1.0,
  fallback: false,
  mouseX: 0.5,
  mouseY: 0.5,
  prevX: 0.5,
  prevY: 0.5,
  vel: 0.0,
  burst: 0.65,
};

function triggerBurst() {
  state.burst = 1.45;
}

document.getElementById('burst-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  triggerBurst();
});

window.addEventListener('pointerdown', triggerBurst);
window.addEventListener('pointermove', (e) => {
  const nx = e.clientX / Math.max(window.innerWidth, 1);
  const ny = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  const dx = nx - state.prevX;
  const dy = ny - state.prevY;
  const speed = Math.min(Math.hypot(dx, dy) * 28.0, 2.2);
  state.vel = Math.max(state.vel, speed);
  state.prevX = nx;
  state.prevY = ny;
  state.mouseX = nx;
  state.mouseY = ny;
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
    mouse: gl.getUniformLocation(program, 'u_mouse'),
    vel: gl.getUniformLocation(program, 'u_vel'),
    burst: gl.getUniformLocation(program, 'u_burst'),
    threshold: gl.getUniformLocation(program, 'u_threshold'),
    smear: gl.getUniformLocation(program, 'u_smear'),
    chroma: gl.getUniformLocation(program, 'u_chroma'),
    angle: gl.getUniformLocation(program, 'u_angle'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Pixel Sort Glitch',
  badge: 'Luma Sort GLSL',
  cssLimitNote: 'CSS cannot perform directional luminance-threshold pixel sorting, velocity-driven smear spans, or per-band RGB channel splits.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'threshold', label: 'Luma Threshold', min: 0.1, max: 0.9, step: 0.02, value: state.threshold },
    { key: 'smear', label: 'Sort Smear Length', min: 0.2, max: 1.8, step: 0.05, value: state.smear },
    { key: 'chroma', label: 'RGB Channel Split', min: 0.0, max: 1.8, step: 0.05, value: state.chroma },
    { key: 'angle', label: 'Sort Axis (H -> V)', min: 0.0, max: 1.0, step: 0.05, value: state.angle },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

const start = performance.now();
function render(now) {
  requestAnimationFrame(render);
  state.vel *= 0.91;
  state.burst *= 0.94;

  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  gl.viewport(0, 0, canvas.width, canvas.height);

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, (now - start) * 0.001);
  gl.uniform2f(loc.mouse, state.mouseX, state.mouseY);
  gl.uniform1f(loc.vel, state.vel);
  gl.uniform1f(loc.burst, state.burst);
  gl.uniform1f(loc.threshold, state.threshold);
  gl.uniform1f(loc.smear, state.smear);
  gl.uniform1f(loc.chroma, state.chroma);
  gl.uniform1f(loc.angle, state.angle);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
