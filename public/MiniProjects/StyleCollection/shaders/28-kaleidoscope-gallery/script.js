import { initShaderHud } from '../shared/shader-hud.js';
import {
  FULLSCREEN_VERT,
  createProgram,
  createFullscreenQuad,
  resizeCanvas,
} from '../shared/webgl-utils.js';

const FRAGMENT_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_pan;
uniform float u_folds;
uniform float u_zoom;
uniform float u_rotSpeed;
uniform float u_theme;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

vec3 cosinePalette(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  return a + b * cos(TAU * (c * t + d));
}

void main() {
  vec2 p = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);

  // Convert to polar coordinates and fold into N-fold dihedral symmetry wedge
  float r = length(p);
  float angle = atan(p.y, p.x) + u_time * u_rotSpeed * 0.22;

  float sector = TAU / max(u_folds, 2.0);
  angle = mod(angle, sector);
  // Mirror second half of each wedge for true dihedral reflection
  angle = abs(angle - sector * 0.5);

  vec2 k = vec2(cos(angle), sin(angle)) * r * u_zoom + u_pan;

  // Layered stained-glass geometric interference pattern
  float v1 = sin(k.x * 5.2 + cos(k.y * 4.4 + u_time * 0.4));
  float v2 = cos(k.y * 6.8 - sin(k.x * 5.5 - u_time * 0.35));
  float v3 = sin((k.x + k.y) * 4.5 + length(k) * 3.8 - u_time * 0.5);
  float pattern = (v1 + v2 + v3) / 3.0;

  // Crisp stained-glass lead contours
  float contour = smoothstep(0.03, 0.14, abs(fract(pattern * 2.2) - 0.5));

  vec3 col;
  if (u_theme > 1.5) {
    col = cosinePalette(
      pattern * 0.55 + r * 0.45,
      vec3(0.18, 0.12, 0.28),
      vec3(0.45, 0.48, 0.52),
      vec3(1.0, 0.9, 1.0),
      vec3(0.05, 0.35, 0.65)
    );
  } else if (u_theme > 0.5) {
    col = cosinePalette(
      pattern * 0.48 + r * 0.32,
      vec3(0.28, 0.22, 0.14),
      vec3(0.42, 0.34, 0.20),
      vec3(1.0, 0.92, 0.78),
      vec3(0.02, 0.10, 0.22)
    );
  } else {
    col = cosinePalette(
      pattern * 0.52 + r * 0.38,
      vec3(0.22, 0.18, 0.32),
      vec3(0.48, 0.42, 0.46),
      vec3(1.0, 1.0, 0.9),
      vec3(0.0, 0.22, 0.52)
    );
  }

  // Apply contour darkening + luminous gemstone core
  col *= (0.35 + 0.65 * contour);
  col += vec3(0.95, 0.92, 1.0) * pow(max(0.0, 1.0 - abs(pattern)), 6.0) * 0.25;

  // Soft edge vignette
  col *= smoothstep(1.35, 0.22, r);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const headerEl = document.getElementById('kaleido-header');
const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const foldBtns = Array.from(document.querySelectorAll('.fold-btn'));
const plateBtns = Array.from(document.querySelectorAll('.plate-btn'));

const state = {
  folds: 8.0,
  zoom: 2.2,
  rotSpeed: 0.65,
  theme: 0.0,
  panX: 0.0,
  panY: 0.0,
  dragging: false,
  lastX: 0,
  lastY: 0,
  fallback: false,
};

foldBtns.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    foldBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.folds = Number(btn.dataset.folds) || 8;
  });
});

plateBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.theme = Number(btn.dataset.theme) || 0;
  });
});

headerEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  state.dragging = true;
  state.lastX = e.clientX;
  state.lastY = e.clientY;
});

window.addEventListener('pointermove', (e) => {
  if (!state.dragging) return;
  const dx = (e.clientX - state.lastX) / Math.max(window.innerWidth, 1);
  const dy = (e.clientY - state.lastY) / Math.max(window.innerHeight, 1);
  state.lastX = e.clientX;
  state.lastY = e.clientY;
  state.panX -= dx * 2.4;
  state.panY += dy * 2.4;
});

window.addEventListener('pointerup', () => {
  state.dragging = false;
});

initShaderHud({
  title: 'Dihedral Kaleidoscope',
  badge: 'N-Fold Polar Mirror',
  cssLimitNote:
    'CSS conic gradients cannot perform continuous polar dihedral wedge reflection or drag-to-pan geometric pattern framing in real time.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'folds', label: 'Symmetry Folds', min: 3, max: 20, step: 1, value: state.folds },
    { key: 'zoom', label: 'Pattern Zoom', min: 0.8, max: 4.5, step: 0.1, value: state.zoom },
    { key: 'rotSpeed', label: 'Rotation Speed', min: -2.0, max: 2.0, step: 0.05, value: state.rotSpeed },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(flag) {
    state.fallback = flag;
  },
});

if (!gl) {
  document.body.classList.add('css-fallback');
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAGMENT_SRC);
  createFullscreenQuad(gl, program);
  gl.useProgram(program);

  const locs = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    pan: gl.getUniformLocation(program, 'u_pan'),
    folds: gl.getUniformLocation(program, 'u_folds'),
    zoom: gl.getUniformLocation(program, 'u_zoom'),
    rotSpeed: gl.getUniformLocation(program, 'u_rotSpeed'),
    theme: gl.getUniformLocation(program, 'u_theme'),
  };

  function render(now) {
    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.pan, state.panX, state.panY);
      gl.uniform1f(locs.folds, state.folds);
      gl.uniform1f(locs.zoom, state.zoom);
      gl.uniform1f(locs.rotSpeed, state.rotSpeed);
      gl.uniform1f(locs.theme, state.theme);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
