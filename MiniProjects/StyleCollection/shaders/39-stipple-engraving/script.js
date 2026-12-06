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
uniform float u_density;
uniform float u_stipple;
uniform float u_contrast;
uniform float u_lamp;
uniform float u_inkMode;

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

// Procedural sculpted relief heightmap (classical dome + fluted waves + orbiting spheres)
float reliefHeight(vec2 p, float t) {
  float h = 0.0;
  // Undulating classical drapery ridges
  h += 0.22 * sin(p.x * 3.8 + sin(p.y * 2.4 + t * 0.25)) * cos(p.y * 2.6 - t * 0.18);
  // Central sculpted dome
  float d1 = length(p - vec2(0.28, -0.02));
  h += 0.65 * exp(-d1 * d1 * 4.2);
  // Secondary relief medallion
  float d2 = length(p - vec2(-0.32, 0.14));
  h += 0.48 * exp(-d2 * d2 * 5.8);
  // Concentric architectural rings
  h += 0.08 * sin(d1 * 22.0) * exp(-d1 * 2.2);
  return h;
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 p = (v_uv - 0.5) * aspect;
  vec2 px = gl_FragCoord.xy;

  // Surface normal via finite differences
  float eps = 0.008;
  float h0 = reliefHeight(p, u_time);
  float hx = reliefHeight(p + vec2(eps, 0.0), u_time) - h0;
  float hy = reliefHeight(p + vec2(0.0, eps), u_time) - h0;
  vec3 N = normalize(vec3(-hx * 26.0, -hy * 26.0, 1.0));

  // Cursor-tracked studio lamp
  vec2 lp = (u_mouse - 0.5) * aspect;
  vec3 L = normalize(vec3(lp - p, u_lamp));
  float diff = clamp(dot(N, L), 0.0, 1.0);
  float distFalloff = 1.0 / (1.0 + dot(lp - p, lp - p) * 1.35);

  float tone = clamp(pow(diff * distFalloff * 1.25 + 0.08, u_contrast), 0.0, 1.0);

  // Subtle organic burin wobble following contour slope
  float wobble = h0 * 14.0;
  float pitch = u_density;

  // 4 progressive copperplate cross-hatching passes
  float h1 = sin((px.x + px.y) * pitch * 0.18 + wobble);
  float h2 = sin((px.x - px.y) * pitch * 0.18 - wobble * 0.7);
  float h3 = sin(px.y * pitch * 0.24 + wobble * 0.5);
  float h4 = sin(px.x * pitch * 0.28);

  float ink = 0.0;
  // Pass 1: primary diagonal hatch (engages below 0.78 tone)
  if (tone < 0.78) {
    float w1 = smoothstep(0.78, 0.42, tone);
    ink = max(ink, smoothstep(0.85 - w1 * 0.65, 0.95 - w1 * 0.5, h1));
  }
  // Pass 2: opposing cross-hatch (engages below 0.56 tone)
  if (tone < 0.56) {
    float w2 = smoothstep(0.56, 0.24, tone);
    ink = max(ink, smoothstep(0.82 - w2 * 0.62, 0.94 - w2 * 0.48, h2));
  }
  // Pass 3: horizontal deep shadow hatch (engages below 0.36 tone)
  if (tone < 0.36) {
    float w3 = smoothstep(0.36, 0.10, tone);
    ink = max(ink, smoothstep(0.78 - w3 * 0.6, 0.92 - w3 * 0.45, h3));
  }
  // Pass 4: dense shadow cross-line (engages below 0.18 tone)
  if (tone < 0.18) {
    ink = max(ink, smoothstep(0.35, 0.65, h4));
  }

  // Stipple dot engraving for midtones and highlights
  vec2 stCell = floor(px * (0.28 + pitch * 0.025));
  vec2 stF = fract(px * (0.28 + pitch * 0.025)) - 0.5;
  float stRnd = hash21(stCell);
  float dotRad = (1.0 - tone) * 0.48 * u_stipple;
  float stippleMask = smoothstep(dotRad + 0.06, dotRad - 0.06, length(stF)) * step(tone * 0.82, stRnd);
  ink = max(ink, stippleMask * 0.85);

  // Cotton-rag paper texture
  float paperGrain = 0.95 + 0.05 * noise(px * 0.15) + 0.03 * noise(px * 0.6);
  vec3 paper = vec3(0.945, 0.912, 0.842) * paperGrain;

  // Ink pigment selection: 0 = Carbon, 1 = Sepia Umber, 2 = Prussian Folio
  vec3 inkCol = vec3(0.08, 0.075, 0.07);
  if (u_inkMode > 0.5 && u_inkMode < 1.5) inkCol = vec3(0.28, 0.15, 0.08);
  else if (u_inkMode >= 1.5) inkCol = vec3(0.06, 0.16, 0.30);

  vec3 col = mix(paper, inkCol, clamp(ink, 0.0, 1.0));

  // Subtle engraved plate border bevel near edges
  vec2 edge = min(v_uv, 1.0 - v_uv);
  float plateMark = smoothstep(0.018, 0.022, min(edge.x, edge.y));
  col *= 0.92 + 0.08 * plateMark;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  density: 3.4,
  stipple: 0.95,
  contrast: 1.15,
  lamp: 0.72,
  inkMode: 0,
  fallback: false,
  mouseX: 0.42,
  mouseY: 0.62,
  targetX: 0.42,
  targetY: 0.62,
};

document.querySelectorAll('.ink-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.ink-btn').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.inkMode = Number(btn.dataset.ink) || 0;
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
    mouse: gl.getUniformLocation(program, 'u_mouse'),
    density: gl.getUniformLocation(program, 'u_density'),
    stipple: gl.getUniformLocation(program, 'u_stipple'),
    contrast: gl.getUniformLocation(program, 'u_contrast'),
    lamp: gl.getUniformLocation(program, 'u_lamp'),
    inkMode: gl.getUniformLocation(program, 'u_inkMode'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Stipple Engraving',
  badge: 'Intaglio GLSL',
  cssLimitNote: 'CSS cannot re-light a 3D relief heightmap in real time and convert its tonal luminance into four progressive cross-hatch and stipple ink passes.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'density', label: 'Hatch Line Pitch', min: 1.5, max: 6.5, step: 0.1, value: state.density },
    { key: 'stipple', label: 'Stipple Grain', min: 0.0, max: 1.6, step: 0.05, value: state.stipple },
    { key: 'contrast', label: 'Ink Contrast', min: 0.6, max: 2.0, step: 0.05, value: state.contrast },
    { key: 'lamp', label: 'Lamp Elevation', min: 0.25, max: 1.5, step: 0.05, value: state.lamp },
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
  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  gl.viewport(0, 0, canvas.width, canvas.height);

  state.mouseX += (state.targetX - state.mouseX) * 0.12;
  state.mouseY += (state.targetY - state.mouseY) * 0.12;

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, (now - start) * 0.001);
  gl.uniform2f(loc.mouse, state.mouseX, state.mouseY);
  gl.uniform1f(loc.density, state.density);
  gl.uniform1f(loc.stipple, state.stipple);
  gl.uniform1f(loc.contrast, state.contrast);
  gl.uniform1f(loc.lamp, state.lamp);
  gl.uniform1f(loc.inkMode, state.inkMode);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
