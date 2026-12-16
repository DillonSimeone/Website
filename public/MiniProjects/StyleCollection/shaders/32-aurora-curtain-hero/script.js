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
uniform float u_curtains;
uniform float u_speed;
uniform float u_intensity;
uniform float u_shift;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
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
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.05 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 uv = v_uv;
  float t = u_time * u_speed;

  // Deep Arctic night sky gradient
  vec3 sky = mix(vec3(0.015, 0.032, 0.068), vec3(0.008, 0.014, 0.036), smoothstep(0.0, 1.0, uv.y));

  // Crisp pinpoint twinkling starfield (circular radial falloff, no square blocks)
  vec2 starGrid = uv * aspect * 110.0;
  vec2 starCell = floor(starGrid);
  vec2 starLocal = fract(starGrid) - 0.5;
  float sRnd = hash21(starCell);
  if (sRnd > 0.978) {
    vec2 starOff = vec2(hash21(starCell + 13.7) - 0.5, hash21(starCell + 41.2) - 0.5) * 0.55;
    float starDot = smoothstep(0.22, 0.02, length(starLocal - starOff));
    float twinkle = 0.5 + 0.5 * sin(u_time * 3.0 + sRnd * 90.0);
    sky += vec3(0.78, 0.9, 1.0) * starDot * twinkle * smoothstep(0.18, 0.55, uv.y) * 0.9;
  }

  // Wind shear steered by cursor
  float windX = (u_mouse.x - 0.5) * 2.4;
  float windY = (u_mouse.y - 0.5) * 0.45;

  // Volumetric depth-layered aurora curtains
  vec3 aurora = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float fi = float(i) / 15.0;
    float depth = mix(0.65, 2.2, fi);

    // Perspective projection onto upper sky sheet
    float yNorm = max(uv.y - 0.12 + windY * 0.25, 0.02);
    vec2 p = vec2((uv.x - 0.5) * aspect.x * depth, depth * 0.85 / (yNorm + 0.35));
    p.x += windX * (0.35 + fi * 0.65) + sin(p.y * 0.9 + t * 0.45 + fi * 2.1) * 0.55;

    // Curtain fold wave
    float ribbon = sin(p.x * u_curtains + fbm(vec2(p.x * 0.7 + t * 0.22, fi * 3.1)) * 4.2 + t * 0.35);
    float band = exp(-abs(ribbon) * 4.6);

    // Vertical ray striations
    float rays = 0.45 + 0.55 * noise(vec2(p.x * 8.0 + t * 0.3, fi * 5.0));
    float verticalFade = smoothstep(0.14, 0.42, uv.y) * exp(-max(uv.y - 0.32, 0.0) * (2.6 + fi * 1.4));

    float density = band * rays * verticalFade * (1.0 - fi * 0.48);

    // Emission spectrum: emerald oxygen base -> cyan -> magenta/violet crown
    vec3 lowCol = vec3(0.12, 0.96, 0.62);
    vec3 midCol = vec3(0.14, 0.74, 0.96);
    vec3 highCol = vec3(0.66, 0.24, 0.96);
    float alt = clamp((uv.y - 0.22) * 1.65 + u_shift * 0.35 + fi * 0.22, 0.0, 1.0);
    vec3 emCol = mix(mix(lowCol, midCol, smoothstep(0.0, 0.55, alt)), highCol, smoothstep(0.45, 1.0, alt));

    aurora += emCol * density * 0.16;
  }

  vec3 col = sky + aurora * u_intensity;

  // Subtle polar horizon ridge silhouette
  float ridge = 0.09 + 0.045 * sin(uv.x * 6.5 + 0.6) + 0.025 * fbm(vec2(uv.x * 11.0, 1.4));
  float mMask = 1.0 - smoothstep(ridge - 0.004, ridge + 0.004, uv.y);
  vec3 ridgeCol = vec3(0.012, 0.022, 0.038) + aurora * 0.09;
  col = mix(col, ridgeCol, mMask);

  // Tone-map soft shoulder
  col = col / (1.0 + col * 0.35);
  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  curtains: 2.6,
  speed: 0.75,
  intensity: 1.25,
  shift: 0.2,
  fallback: false,
  mouseX: 0.5,
  mouseY: 0.55,
  targetX: 0.5,
  targetY: 0.55,
};

let targetIntensity = state.intensity;
let targetSpeed = state.speed;

document.getElementById('storm-btn').addEventListener('click', () => {
  targetIntensity = 2.05;
  targetSpeed = 1.65;
});

document.getElementById('calm-btn').addEventListener('click', () => {
  targetIntensity = 1.15;
  targetSpeed = 0.55;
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
    curtains: gl.getUniformLocation(program, 'u_curtains'),
    speed: gl.getUniformLocation(program, 'u_speed'),
    intensity: gl.getUniformLocation(program, 'u_intensity'),
    shift: gl.getUniformLocation(program, 'u_shift'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Aurora Curtain Hero',
  badge: 'Volumetric GLSL',
  cssLimitNote: 'CSS gradients cannot integrate 16 volumetric depth slices of swaying aurora curtains with vertical ray striations and pointer wind shear.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'curtains', label: 'Curtain Frequency', min: 1.0, max: 5.5, step: 0.1, value: state.curtains },
    { key: 'speed', label: 'Solar Wind Speed', min: 0.1, max: 2.5, step: 0.05, value: state.speed },
    { key: 'intensity', label: 'Emission Glow', min: 0.4, max: 2.4, step: 0.05, value: state.intensity },
    { key: 'shift', label: 'Spectral Shift', min: -0.5, max: 1.0, step: 0.05, value: state.shift },
  ],
  onUniformChange(key, val) {
    state[key] = val;
    if (key === 'intensity') targetIntensity = val;
    if (key === 'speed') targetSpeed = val;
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

  state.mouseX += (state.targetX - state.mouseX) * 0.07;
  state.mouseY += (state.targetY - state.mouseY) * 0.07;
  state.intensity += (targetIntensity - state.intensity) * 0.04;
  state.speed += (targetSpeed - state.speed) * 0.04;

  gl.useProgram(program);
  gl.uniform2f(loc.res, canvas.width, canvas.height);
  gl.uniform1f(loc.time, (now - start) * 0.001);
  gl.uniform2f(loc.mouse, state.mouseX, state.mouseY);
  gl.uniform1f(loc.curtains, state.curtains);
  gl.uniform1f(loc.speed, state.speed);
  gl.uniform1f(loc.intensity, state.intensity);
  gl.uniform1f(loc.shift, state.shift);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
