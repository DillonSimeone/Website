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
uniform float u_curvature;
uniform float u_grille;
uniform float u_bloom;
uniform float u_persistence;
uniform float u_channel;
uniform vec2 u_trail[10];

vec2 barrelDistort(vec2 uv, float k) {
  vec2 cc = uv - 0.5;
  float r2 = dot(cc, cc);
  return uv + cc * r2 * k;
}

vec3 sampleSignal(vec2 uv, float ch, float t) {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec3 col = vec3(0.015, 0.025, 0.032);

  // Subtle background graticule
  vec2 grid = abs(fract(uv * vec2(16.0, 10.0)) - 0.5);
  float gLine = smoothstep(0.47, 0.5, max(grid.x, grid.y));
  col += vec3(0.04, 0.11, 0.10) * gLine;

  if (ch < 0.5) {
    // CH-01: Dual-trace vector oscilloscope
    float wave1 = 0.5 + 0.16 * sin(uv.x * 11.0 + t * 2.2) * cos(uv.x * 3.0 - t * 0.7);
    float wave2 = 0.5 + 0.14 * cos(uv.x * 8.0 - t * 1.6) * sin(uv.x * 5.0 + t * 0.9);
    float d1 = abs(uv.y - wave1);
    float d2 = abs(uv.y - wave2);
    col += vec3(0.18, 1.0, 0.68) * exp(-d1 * 55.0) * 1.15;
    col += vec3(0.22, 0.72, 1.0) * exp(-d2 * 48.0) * 0.95;
    col += vec3(0.10, 0.45, 0.35) * exp(-d1 * 12.0) * 0.35;
  } else if (ch < 1.5) {
    // CH-02: Broadcast color bars + sweep pulse
    float idx = floor(uv.x * 7.0);
    vec3 bar = vec3(0.75, 0.75, 0.75);
    if (idx == 1.0) bar = vec3(0.85, 0.78, 0.12);
    else if (idx == 2.0) bar = vec3(0.10, 0.78, 0.85);
    else if (idx == 3.0) bar = vec3(0.14, 0.78, 0.26);
    else if (idx == 4.0) bar = vec3(0.82, 0.16, 0.76);
    else if (idx == 5.0) bar = vec3(0.86, 0.16, 0.18);
    else if (idx >= 6.0) bar = vec3(0.15, 0.24, 0.86);
    float band = smoothstep(0.12, 0.15, uv.y) * (1.0 - smoothstep(0.85, 0.88, uv.y));
    float sweep = 0.7 + 0.3 * sin(uv.y * 12.0 - t * 2.5);
    col += bar * band * 0.52 * sweep;
  } else {
    // CH-03: P31 Radar raster sweep
    vec2 p = (uv - 0.5) * aspect;
    float r = length(p);
    float rings = exp(-abs(fract(r * 7.0) - 0.5) * 42.0) * step(r, 0.52);
    float ang = atan(p.y, p.x);
    float sweepAng = mod(-t * 1.4, 6.2831853) - 3.1415926;
    float diff = mod(ang - sweepAng + 6.2831853, 6.2831853);
    float wedge = exp(-diff * 2.6) * step(r, 0.52);
    col += vec3(0.15, 0.98, 0.55) * (rings * 0.45 + wedge * 0.65);
  }

  return col;
}

vec3 sampleTrail(vec2 uv) {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec3 trailGlow = vec3(0.0);
  for (int i = 0; i < 10; i++) {
    float fi = float(i) / 9.0;
    float decay = pow(1.0 - fi, mix(3.0, 0.8, u_persistence));
    vec2 tp = u_trail[i];
    float d = length((uv - tp) * aspect);
    float core = exp(-d * d * 680.0);
    float halo = exp(-d * 16.0) * 0.36;
    vec3 phosphor = mix(vec3(0.35, 1.0, 0.78), vec3(1.0, 0.48, 0.24), fi * 0.7);
    trailGlow += phosphor * (core + halo) * decay;
  }
  return trailGlow * 0.95;
}

void main() {
  vec2 cuv = barrelDistort(v_uv, u_curvature);

  // Outside curved CRT glass mask
  if (cuv.x < 0.0 || cuv.x > 1.0 || cuv.y < 0.0 || cuv.y > 1.0) {
    gl_FragColor = vec4(0.012, 0.014, 0.018, 1.0);
    return;
  }

  // Chromatic convergence offset near corners (lean single-pass trail avoids D3D11 unroll failure)
  vec2 offset = (cuv - 0.5) * 0.005 * (0.4 + u_curvature);
  vec3 baseCenter = sampleSignal(cuv, u_channel, u_time);
  vec3 sig;
  sig.r = sampleSignal(cuv + offset, u_channel, u_time).r;
  sig.g = baseCenter.g;
  sig.b = sampleSignal(cuv - offset, u_channel, u_time).b;

  vec3 trailCol = sampleTrail(cuv);
  sig += trailCol;

  // Lightweight 2-tap bloom halation
  vec3 bloomCol = (
    sampleSignal(cuv + vec2(0.007, 0.005), u_channel, u_time) +
    sampleSignal(cuv - vec2(0.007, 0.005), u_channel, u_time)
  ) * 0.5 + trailCol * 0.75;

  // Sub-pixel RGB aperture grille triad + scanlines
  vec2 px = cuv * u_res;
  float triad = mod(px.x, 3.0);
  vec3 mask = vec3(
    smoothstep(1.25, 0.1, abs(triad - 0.5)),
    smoothstep(1.25, 0.1, abs(triad - 1.5)),
    smoothstep(1.25, 0.1, abs(triad - 2.5))
  );
  mask = mix(vec3(1.0), 0.48 + mask * 1.25, u_grille);

  float scanline = 0.78 + 0.22 * sin(px.y * 1.5707963);
  vec3 col = sig * mask * mix(1.0, scanline, u_grille);
  col += bloomCol * u_bloom * 0.75;

  // Subtle curved tube glass reflection + bezel vignette
  vec2 e = cuv * (1.0 - cuv);
  float vig = pow(max(e.x * e.y * 16.0, 0.0), 0.22);
  float glare = exp(-length((cuv - vec2(0.28, 0.78)) * vec2(1.4, 2.2)) * 4.5) * 0.08;
  col = col * vig + vec3(0.65, 0.85, 0.95) * glare;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const TRAIL_LEN = 10;
const trail = Array.from({ length: TRAIL_LEN }, () => ({ x: 0.5, y: 0.5 }));

const state = {
  curvature: 0.24,
  grille: 0.82,
  bloom: 0.65,
  persistence: 0.72,
  channel: 0,
  fallback: false,
  targetX: 0.5,
  targetY: 0.5,
};

document.querySelectorAll('.channel-card').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.channel-card').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.channel = Number(btn.dataset.channel) || 0;
  });
});

window.addEventListener('pointermove', (e) => {
  state.targetX = e.clientX / Math.max(window.innerWidth, 1);
  state.targetY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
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
    curvature: gl.getUniformLocation(program, 'u_curvature'),
    grille: gl.getUniformLocation(program, 'u_grille'),
    bloom: gl.getUniformLocation(program, 'u_bloom'),
    persistence: gl.getUniformLocation(program, 'u_persistence'),
    channel: gl.getUniformLocation(program, 'u_channel'),
    trail: gl.getUniformLocation(program, 'u_trail[0]'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'CRT Phosphor Grille',
  badge: 'Sub-pixel GLSL',
  cssLimitNote: 'CSS cannot warp a live signal with barrel lens distortion, RGB sub-pixel phosphor masks, halation bloom, and decaying beam persistence.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'curvature', label: 'Tube Curvature', min: 0.0, max: 0.55, step: 0.01, value: state.curvature },
    { key: 'grille', label: 'Aperture Grille', min: 0.0, max: 1.0, step: 0.02, value: state.grille },
    { key: 'bloom', label: 'Phosphor Halation', min: 0.0, max: 1.6, step: 0.05, value: state.bloom },
    { key: 'persistence', label: 'Trail Persistence', min: 0.1, max: 1.0, step: 0.02, value: state.persistence },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

const trailFlat = new Float32Array(TRAIL_LEN * 2);
const start = performance.now();

function render(now) {
  requestAnimationFrame(render);
  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  gl.viewport(0, 0, canvas.width, canvas.height);

  // Smoothly advance phosphor trail
  const follow = 0.28;
  trail[0].x += (state.targetX - trail[0].x) * follow;
  trail[0].y += (state.targetY - trail[0].y) * follow;
  const lag = 0.18 + (1.0 - state.persistence) * 0.25;
  for (let i = 1; i < TRAIL_LEN; i++) {
    trail[i].x += (trail[i - 1].x - trail[i].x) * lag;
    trail[i].y += (trail[i - 1].y - trail[i].y) * lag;
  }
  for (let i = 0; i < TRAIL_LEN; i++) {
    trailFlat[i * 2] = trail[i].x;
    trailFlat[i * 2 + 1] = trail[i].y;
  }

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, (now - start) * 0.001);
  gl.uniform1f(loc.curvature, state.curvature);
  gl.uniform1f(loc.grille, state.grille);
  gl.uniform1f(loc.bloom, state.bloom);
  gl.uniform1f(loc.persistence, state.persistence);
  gl.uniform1f(loc.channel, state.channel);
  gl.uniform2fv(loc.trail, trailFlat);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
