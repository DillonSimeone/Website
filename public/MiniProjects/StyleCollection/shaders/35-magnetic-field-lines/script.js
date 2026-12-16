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
uniform float u_lines;
uniform float u_flow;
uniform float u_strength;
uniform float u_glow;
uniform vec4 u_poles[4];

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 p = v_uv * aspect;

  // Compute stream function (psi = sum q_i * atan(y-y_i, x-x_i))
  // and scalar potential (phi = sum q_i * log(r_i)) plus vector field B
  float psi = 0.0;
  float phi = 0.0;
  vec2 B = vec2(0.0);
  vec3 poleAura = vec3(0.0);

  for (int i = 0; i < 4; i++) {
    vec2 pos = u_poles[i].xy * aspect;
    float q = u_poles[i].z * u_poles[i].w * u_strength;
    vec2 d = p - pos;
    float r2 = dot(d, d) + 0.0022;
    float r = sqrt(r2);

    psi += q * atan(d.y, d.x);
    phi += q * log(r + 0.02);
    B += q * d / r2;

    vec3 pCol = q > 0.0 ? vec3(1.0, 0.28, 0.46) : vec3(0.16, 0.82, 1.0);
    poleAura += pCol * exp(-r * 6.5) * 0.42;
  }

  float bMag = length(B);
  float fieldIntensity = clamp(bMag * 0.14, 0.0, 1.6);

  // Flux streamlines from psi
  float wave = sin(psi * u_lines);
  float lineWidth = 0.08 + 0.12 * clamp(bMag * 0.08, 0.0, 1.0);
  float fluxLine = 1.0 - smoothstep(0.0, lineWidth, abs(wave));

  // Travelling energy pulses along the flux lines via phi
  float pulse = 0.55 + 0.45 * sin(phi * 10.0 - u_time * u_flow * 3.2);
  float fineDash = 0.72 + 0.28 * cos(phi * 28.0 - u_time * u_flow * 5.0);

  // Subtle dark coordinate substrate
  vec3 bg = vec3(0.024, 0.036, 0.072);
  vec2 grid = abs(fract(p * 10.0) - 0.5);
  float gMask = smoothstep(0.47, 0.5, max(grid.x, grid.y));
  bg += vec3(0.03, 0.06, 0.11) * gMask;

  // Color flux lines by local polarity balance
  vec3 fluxCol = mix(vec3(0.20, 0.84, 1.0), vec3(1.0, 0.36, 0.56), smoothstep(-1.4, 1.4, phi));
  vec3 col = bg + poleAura * u_glow;
  col += fluxCol * fluxLine * (0.35 + 0.85 * fieldIntensity) * pulse * fineDash * u_glow;
  col += vec3(0.88, 0.96, 1.0) * pow(fluxLine, 4.0) * fieldIntensity * 0.45 * u_glow;

  // Soft vignette
  vec2 vc = v_uv - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.35;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  lines: 11.0,
  flow: 1.15,
  strength: 1.0,
  glow: 1.15,
  fallback: false,
  mouseX: 0.5,
  mouseY: 0.72,
  targetX: 0.5,
  targetY: 0.72,
};

const poleCards = Array.from(document.querySelectorAll('.pole-card'));
const poles = [
  { x: 0.25, y: 0.35, q: 1.0, s: 1.0 },
  { x: 0.50, y: 0.35, q: -1.0, s: 1.0 },
  { x: 0.75, y: 0.35, q: 1.0, s: 1.0 },
  { x: 0.50, y: 0.72, q: -1.0, s: 0.85 }, // Cursor pole
];

poleCards.forEach((card, i) => {
  card.addEventListener('click', () => {
    poles[i].q *= -1.0;
    const isNorth = poles[i].q > 0;
    card.classList.toggle('is-north', isNorth);
    card.classList.toggle('is-south', !isNorth);
    const badge = card.querySelector('.pole-badge');
    if (badge) badge.textContent = isNorth ? 'NORTH (+)' : 'SOUTH (-)';
  });
});

function syncPolePositions() {
  const w = Math.max(window.innerWidth, 1);
  const h = Math.max(window.innerHeight, 1);
  poleCards.forEach((card, i) => {
    const r = card.getBoundingClientRect();
    poles[i].x = (r.left + r.width * 0.5) / w;
    poles[i].y = 1.0 - (r.top + r.height * 0.5) / h;
  });
}

window.addEventListener('resize', syncPolePositions);
window.addEventListener('scroll', syncPolePositions, { passive: true });
window.addEventListener('pointermove', (e) => {
  state.targetX = e.clientX / Math.max(window.innerWidth, 1);
  state.targetY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});
syncPolePositions();

let program = null;
let loc = {};

if (gl) {
  program = createProgram(gl, FULLSCREEN_VERT, FRAGMENT_SHADER);
  gl.useProgram(program);
  createFullscreenQuad(gl, program);
  loc = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    lines: gl.getUniformLocation(program, 'u_lines'),
    flow: gl.getUniformLocation(program, 'u_flow'),
    strength: gl.getUniformLocation(program, 'u_strength'),
    glow: gl.getUniformLocation(program, 'u_glow'),
    poles: gl.getUniformLocation(program, 'u_poles'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Magnetic Field Lines',
  badge: 'Dipole GLSL',
  cssLimitNote: 'CSS cannot solve multi-pole stream functions and scalar potentials per pixel to bend glowing magnetic flux contours around live DOM cards.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'lines', label: 'Flux Line Count', min: 4, max: 24, step: 1, value: state.lines },
    { key: 'flow', label: 'Pulse Velocity', min: 0.0, max: 3.0, step: 0.05, value: state.flow },
    { key: 'strength', label: 'Dipole Strength', min: 0.4, max: 2.0, step: 0.05, value: state.strength },
    { key: 'glow', label: 'Flux Glow', min: 0.4, max: 2.0, step: 0.05, value: state.glow },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

const poleFlat = new Float32Array(16);
const start = performance.now();

function render(now) {
  requestAnimationFrame(render);
  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  gl.viewport(0, 0, canvas.width, canvas.height);

  state.mouseX += (state.targetX - state.mouseX) * 0.12;
  state.mouseY += (state.targetY - state.mouseY) * 0.12;
  poles[3].x = state.mouseX;
  poles[3].y = state.mouseY;

  for (let i = 0; i < 4; i++) {
    poleFlat[i * 4] = poles[i].x;
    poleFlat[i * 4 + 1] = poles[i].y;
    poleFlat[i * 4 + 2] = poles[i].q;
    poleFlat[i * 4 + 3] = poles[i].s;
  }

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, (now - start) * 0.001);
  gl.uniform1f(loc.lines, state.lines);
  gl.uniform1f(loc.flow, state.flow);
  gl.uniform1f(loc.strength, state.strength);
  gl.uniform1f(loc.glow, state.glow);
  gl.uniform4fv(loc.poles, poleFlat);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
