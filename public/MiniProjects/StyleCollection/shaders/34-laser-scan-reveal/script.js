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
uniform float u_scanX;
uniform float u_beam;
uniform float u_decay;
uniform float u_density;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 31.4);
  return fract(p.x * p.y);
}

float wireGrid(vec2 p, float scale) {
  vec2 g = abs(fract(p * scale - 0.5) - 0.5);
  float line = 1.0 - smoothstep(0.015, 0.045, min(g.x, g.y));
  return line;
}

float isoWire(vec2 p, float scale) {
  vec2 s = p * scale;
  float d1 = abs(fract(s.x) - 0.5);
  float d2 = abs(fract(s.y * 0.866025 + s.x * 0.5) - 0.5);
  float d3 = abs(fract(s.y * 0.866025 - s.x * 0.5) - 0.5);
  float m = min(d1, min(d2, d3));
  return 1.0 - smoothstep(0.012, 0.036, m);
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 uv = v_uv;
  vec2 p = (uv - 0.5) * aspect;

  // Base dark matte substrate
  vec3 base = vec3(0.022, 0.028, 0.042);

  // Subtle dormant blueprint grid
  float faintGrid = wireGrid(p, u_density * 0.5) * 0.06;
  base += vec3(0.12, 0.24, 0.34) * faintGrid;

  // Distance to sweeping laser line (slight 6-degree lidar tilt)
  float tiltedX = uv.x + (uv.y - 0.5) * 0.1;
  float delta = tiltedX - u_scanX;

  // Wrap-aware trailing wake behind the beam
  float trail = mod(u_scanX - tiltedX + 1.4, 1.4);
  float wake = exp(-trail / max(u_decay, 0.04)) * step(trail, 0.95);

  // Laser core and bloom
  float core = exp(-abs(delta) / max(u_beam * 0.14, 0.002));
  float halo = exp(-abs(delta) / max(u_beam * 1.4, 0.015));

  // Hidden wireframe geometry revealed inside wake
  float mesh = isoWire(p + vec2(0.0, sin(p.x * 4.0) * 0.03), u_density);
  float fine = wireGrid(p, u_density * 2.0);

  // Concentric radar/lidar elevation rings
  float r = length(p);
  float rings = 1.0 - smoothstep(0.006, 0.018, abs(fract(r * 6.0 - u_time * 0.15) - 0.5));

  // Random telemetry node dots at grid intersections
  vec2 cell = floor(p * u_density + 0.5);
  vec2 cellUv = p * u_density - cell;
  float nodeRnd = hash21(cell);
  float nodeDot = smoothstep(0.16, 0.05, length(cellUv)) * step(0.76, nodeRnd);

  vec3 wireCol = vec3(0.08, 0.88, 1.0) * (mesh * 0.85 + fine * 0.25 + rings * 0.4);
  vec3 nodeCol = vec3(1.0, 0.28, 0.45) * nodeDot * 1.4;
  vec3 laserCol = vec3(1.0, 0.18, 0.38) * (core * 2.2 + halo * 0.55) + vec3(1.0, 0.85, 0.9) * core * 0.85;

  // Scanline micro-flicker inside wake
  float scanMod = 0.86 + 0.14 * sin(uv.y * u_res.y * 0.85);
  vec3 col = base + (wireCol + nodeCol) * wake * scanMod + laserCol;

  // Vignette
  vec2 vc = uv - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.4;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  speed: 0.36,
  beam: 0.035,
  decay: 0.26,
  density: 11.0,
  manual: false,
  fallback: false,
  mouseX: 0.5,
  scanX: 0.0,
};

const scanCards = Array.from(document.querySelectorAll('[data-scan-card]'));

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.manual = btn.dataset.mode === '1';
  });
});

window.addEventListener('pointermove', (e) => {
  state.mouseX = e.clientX / Math.max(window.innerWidth, 1);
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
    scanX: gl.getUniformLocation(program, 'u_scanX'),
    beam: gl.getUniformLocation(program, 'u_beam'),
    decay: gl.getUniformLocation(program, 'u_decay'),
    density: gl.getUniformLocation(program, 'u_density'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Laser Scan Reveal',
  badge: 'Lidar GLSL',
  cssLimitNote: 'CSS cannot render an angled lidar scanline that selectively excites procedural isometric wireframes, nodes, and phosphor decay trails.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'speed', label: 'Sweep Rate', min: 0.05, max: 1.2, step: 0.05, value: state.speed },
    { key: 'beam', label: 'Laser Aperture', min: 0.01, max: 0.09, step: 0.005, value: state.beam },
    { key: 'decay', label: 'Wake Persistence', min: 0.08, max: 0.65, step: 0.02, value: state.decay },
    { key: 'density', label: 'Wireframe Density', min: 5, max: 22, step: 1, value: state.density },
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
  const t = (now - start) * 0.001;

  if (state.manual) {
    state.scanX += (state.mouseX - state.scanX) * 0.16;
  } else {
    state.scanX = ((t * state.speed) % 1.4) - 0.2;
  }

  // Highlight technical cards as the laser crosses their horizontal span
  const vw = Math.max(window.innerWidth, 1);
  scanCards.forEach((card) => {
    const r = card.getBoundingClientRect();
    const cx = (r.left + r.width * 0.5) / vw;
    const hit = Math.abs(cx - state.scanX) < 0.16;
    card.classList.toggle('is-scanned', hit);
  });

  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  gl.viewport(0, 0, canvas.width, canvas.height);

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, t);
  gl.uniform1f(loc.scanX, state.scanX);
  gl.uniform1f(loc.beam, state.beam);
  gl.uniform1f(loc.decay, state.decay);
  gl.uniform1f(loc.density, state.density);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
