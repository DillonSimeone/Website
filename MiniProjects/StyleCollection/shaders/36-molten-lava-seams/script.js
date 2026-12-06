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
uniform float u_scale;
uniform float u_seam;
uniform float u_heat;
uniform float u_convection;

vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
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

vec3 blackbody(float temp) {
  vec3 c1 = vec3(0.45, 0.04, 0.01);
  vec3 c2 = vec3(1.00, 0.28, 0.02);
  vec3 c3 = vec3(1.00, 0.74, 0.14);
  vec3 c4 = vec3(1.00, 0.98, 0.82);
  vec3 col = mix(c1, c2, smoothstep(0.0, 0.42, temp));
  col = mix(col, c3, smoothstep(0.38, 0.78, temp));
  col = mix(col, c4, smoothstep(0.75, 1.15, temp));
  return col;
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 uv = v_uv * aspect;

  // Cursor heat field
  float dMouse = length(uv - u_mouse * aspect);
  float cursorHeat = exp(-dMouse * dMouse / max(u_heat * u_heat * 0.12, 0.005));

  // Domain-warped coordinates for jagged volcanic cracks
  vec2 warp = vec2(fbm(uv * 3.8 + 1.3), fbm(uv * 3.8 + 7.1)) - 0.5;
  vec2 p = uv * u_scale + warp * 0.55;

  vec2 n = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  vec2 cellId = vec2(0.0);

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = 0.15 + 0.7 * hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        cellId = n + g;
      } else if (d < f2) {
        f2 = d;
      }
    }
  }

  float edgeDist = sqrt(f2) - sqrt(f1);

  // Seam widens dynamically under cursor heat
  float localSeam = u_seam * (1.0 + cursorHeat * 2.15);
  float magmaMask = 1.0 - smoothstep(localSeam * 0.35, localSeam * 1.45, edgeDist);
  float rimGlow = exp(-edgeDist / max(localSeam * 2.4, 0.02));

  // Convective lava turbulence inside seams
  float t = u_time * u_convection;
  float boil = fbm(uv * 7.5 + vec2(t * 0.35, -t * 0.25) + warp * 1.6);
  float temp = (0.35 + boil * 0.65) * (0.72 + cursorHeat * 0.75) * (0.65 + magmaMask * 0.65);

  // Dark obsidian basalt surface with micro-crackle relief
  float rockGrain = fbm(uv * 16.0 + cellId * 2.3);
  float rockFacet = 0.65 + 0.35 * hash21(cellId);
  vec3 basalt = vec3(0.055, 0.048, 0.052) * rockFacet * (0.7 + 0.6 * rockGrain);

  // Warm rim bounce light from seams onto basalt bevels
  vec3 lavaCol = blackbody(temp);
  vec3 col = basalt + lavaCol * rimGlow * (0.32 + cursorHeat * 0.55);
  col = mix(col, lavaCol * (1.25 + cursorHeat * 0.6), magmaMask);

  // Subtle ambient vignette
  vec2 vc = v_uv - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.36;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  scale: 4.8,
  seam: 0.075,
  heat: 0.85,
  convection: 0.75,
  fallback: false,
  mouseX: 0.5,
  mouseY: 0.5,
  targetX: 0.5,
  targetY: 0.5,
};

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
    scale: gl.getUniformLocation(program, 'u_scale'),
    seam: gl.getUniformLocation(program, 'u_seam'),
    heat: gl.getUniformLocation(program, 'u_heat'),
    convection: gl.getUniformLocation(program, 'u_convection'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Molten Lava Seams',
  badge: 'Voronoi GLSL',
  cssLimitNote: 'CSS cannot fracture domain-warped Voronoi obsidian slabs, advect blackbody magma inside seams, or widen cracks under cursor heat.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'scale', label: 'Basalt Plate Scale', min: 2.5, max: 10.0, step: 0.25, value: state.scale },
    { key: 'seam', label: 'Fracture Width', min: 0.02, max: 0.18, step: 0.005, value: state.seam },
    { key: 'heat', label: 'Cursor Heat Radius', min: 0.3, max: 1.6, step: 0.05, value: state.heat },
    { key: 'convection', label: 'Magma Convection', min: 0.1, max: 2.0, step: 0.05, value: state.convection },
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
  gl.uniform1f(loc.scale, state.scale);
  gl.uniform1f(loc.seam, state.seam);
  gl.uniform1f(loc.heat, state.heat);
  gl.uniform1f(loc.convection, state.convection);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
