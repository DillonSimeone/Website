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
uniform float u_relief;
uniform float u_bristle;
uniform float u_gloss;
uniform float u_flow;
uniform float u_palette;

float hash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.23);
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
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = r * p * 2.03;
    a *= 0.5;
  }
  return v;
}

vec2 strokeWarp(vec2 p) {
  float t = u_time * 0.08;
  float n1 = fbm(p * 1.15 + vec2(t, -t * 0.6));
  float n2 = fbm(p * 1.15 + vec2(n1 * u_flow, 3.7 - t * 0.5));
  return p + vec2(n1 - 0.5, n2 - 0.5) * u_flow;
}

float paintHeight(vec2 p) {
  vec2 q = strokeWarp(p);
  // Broad palette-knife stroke swells
  float dab = fbm(q * 2.2);
  // Directional bristle ridges
  float angle = fbm(q * 1.4) * 6.2831853;
  vec2 dir = vec2(cos(angle), sin(angle));
  vec2 perp = vec2(-dir.y, dir.x);
  float bristle = noise(vec2(dot(q, dir) * 3.5, dot(q, perp) * u_bristle));
  float ridge = sin(dot(q, perp) * u_bristle * 1.8 + dab * 5.0) * 0.5 + 0.5;
  return (dab * 0.55 + bristle * 0.28 + ridge * 0.17);
}

vec3 oilColor(vec2 p, float h, float pal) {
  vec2 q = strokeWarp(p * 0.85);
  float mixA = smoothstep(0.22, 0.78, fbm(q * 1.3 + 1.1));
  float mixB = smoothstep(0.35, 0.82, fbm(q * 2.1 + 4.3));

  vec3 a0 = vec3(0.08, 0.18, 0.42);  // Ultramarine
  vec3 a1 = vec3(0.18, 0.44, 0.58);  // Cerulean
  vec3 a2 = vec3(0.86, 0.60, 0.18);  // Yellow Ochre
  vec3 a3 = vec3(0.95, 0.88, 0.72);  // Titanium Cream

  vec3 b0 = vec3(0.14, 0.24, 0.20);  // Deep Sage
  vec3 b1 = vec3(0.76, 0.22, 0.16);  // Vermilion
  vec3 b2 = vec3(0.88, 0.58, 0.34);  // Raw Sienna
  vec3 b3 = vec3(0.95, 0.90, 0.80);  // Lead White

  vec3 c0 = vec3(0.05, 0.12, 0.22);  // Prussian
  vec3 c1 = vec3(0.14, 0.34, 0.42);  // Teal Oil
  vec3 c2 = vec3(0.84, 0.66, 0.24);  // Antique Gold
  vec3 c3 = vec3(0.96, 0.93, 0.86);  // Ivory

  vec3 p0 = pal < 0.5 ? a0 : (pal < 1.5 ? b0 : c0);
  vec3 p1 = pal < 0.5 ? a1 : (pal < 1.5 ? b1 : c1);
  vec3 p2 = pal < 0.5 ? a2 : (pal < 1.5 ? b2 : c2);
  vec3 p3 = pal < 0.5 ? a3 : (pal < 1.5 ? b3 : c3);

  vec3 col = mix(p0, p1, mixA);
  col = mix(col, p2, mixB * 0.85);
  col = mix(col, p3, smoothstep(0.62, 0.92, h) * 0.55);
  return col;
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 p = v_uv * aspect * 3.0;

  float h = paintHeight(p);
  float eps = 0.012;
  float hx = paintHeight(p + vec2(eps, 0.0)) - h;
  float hy = paintHeight(p + vec2(0.0, eps)) - h;

  // Impasto surface normal
  vec3 normal = normalize(vec3(-hx * u_relief * 22.0, -hy * u_relief * 22.0, 1.0));

  // Gallery spotlight positioned at cursor
  vec3 lightPos = vec3(u_mouse * aspect * 3.0, 1.65);
  vec3 surfPos = vec3(p, h * 0.2);
  vec3 lVec = lightPos - surfPos;
  float lDist = length(lVec);
  vec3 L = lVec / max(lDist, 0.001);
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  float diff = max(dot(normal, L), 0.0);
  float spec = pow(max(dot(normal, H), 0.0), 26.0) * u_gloss;
  float atten = 1.0 / (1.0 + lDist * lDist * 0.18);

  vec3 albedo = oilColor(p, h, u_palette);
  // Subtle canvas weave
  float weave = 0.96 + 0.04 * sin(v_uv.x * u_res.x * 0.7) * sin(v_uv.y * u_res.y * 0.7);

  vec3 col = albedo * (0.34 + 0.92 * diff * atten) * weave;
  col += vec3(1.0, 0.95, 0.86) * spec * atten * (0.45 + h * 0.9);
  // Ambient occlusion inside deep brushstroke valleys
  col *= 0.82 + 0.28 * smoothstep(0.15, 0.75, h);

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  relief: 1.25,
  bristle: 20.0,
  gloss: 0.78,
  flow: 1.45,
  palette: 0,
  fallback: false,
  mouseX: 0.62,
  mouseY: 0.65,
  targetX: 0.62,
  targetY: 0.65,
};

document.querySelectorAll('.pigment-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.pigment-btn').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.palette = Number(btn.dataset.palette) || 0;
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
    relief: gl.getUniformLocation(program, 'u_relief'),
    bristle: gl.getUniformLocation(program, 'u_bristle'),
    gloss: gl.getUniformLocation(program, 'u_gloss'),
    flow: gl.getUniformLocation(program, 'u_flow'),
    palette: gl.getUniformLocation(program, 'u_palette'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Oil Paint Impasto',
  badge: 'Bump GLSL',
  cssLimitNote: 'CSS cannot compute anisotropic flow-field brushstroke heightmaps, finite-difference surface normals, or moving specular varnish lighting.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'relief', label: 'Impasto Thickness', min: 0.2, max: 2.5, step: 0.05, value: state.relief },
    { key: 'bristle', label: 'Bristle Density', min: 8, max: 38, step: 1, value: state.bristle },
    { key: 'gloss', label: 'Varnish Specular', min: 0.0, max: 1.6, step: 0.05, value: state.gloss },
    { key: 'flow', label: 'Stroke Curl', min: 0.4, max: 2.8, step: 0.05, value: state.flow },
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

  state.mouseX += (state.targetX - state.mouseX) * 0.1;
  state.mouseY += (state.targetY - state.mouseY) * 0.1;

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, (now - start) * 0.001);
  gl.uniform2f(loc.mouse, state.mouseX, state.mouseY);
  gl.uniform1f(loc.relief, state.relief);
  gl.uniform1f(loc.bristle, state.bristle);
  gl.uniform1f(loc.gloss, state.gloss);
  gl.uniform1f(loc.flow, state.flow);
  gl.uniform1f(loc.palette, state.palette);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
