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
uniform float u_lead;
uniform float u_sunbeam;
uniform float u_texture;
uniform float u_tint;

vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453123);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 jewelPalette(float id, float tintMode) {
  float h = fract(id * 1.6180339);
  vec3 c0;
  if (h < 0.2) c0 = vec3(0.11, 0.34, 0.82);       // Cobalt
  else if (h < 0.4) c0 = vec3(0.76, 0.11, 0.24);  // Ruby
  else if (h < 0.6) c0 = vec3(0.92, 0.58, 0.12);  // Amber
  else if (h < 0.8) c0 = vec3(0.08, 0.56, 0.48);  // Emerald
  else c0 = vec3(0.45, 0.16, 0.72);               // Amethyst

  vec3 c1 = mix(vec3(0.78, 0.16, 0.26), vec3(0.98, 0.72, 0.20), h);
  vec3 c2 = mix(vec3(0.08, 0.20, 0.62), vec3(0.16, 0.72, 0.78), h);

  if (tintMode < 0.5) return c0;
  if (tintMode < 1.5) return mix(c0, c1, 0.72);
  return mix(c0, c2, 0.75);
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 uv = v_uv * aspect;
  vec2 p = uv * u_scale;

  vec2 n = floor(p);
  vec2 f = fract(p);

  float f1 = 8.0;
  float f2 = 8.0;
  vec2 cellId = vec2(0.0);
  vec2 cellVec = vec2(0.0);

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 rnd = hash22(n + g);
      vec2 o = 0.15 + 0.70 * rnd;
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        cellId = n + g;
        cellVec = r;
      } else if (d < f2) {
        f2 = d;
      }
    }
  }

  float edgeDist = sqrt(f2) - sqrt(f1);
  float leadMask = 1.0 - smoothstep(u_lead * 0.55, u_lead, edgeDist);
  float bevel = smoothstep(u_lead, u_lead + 0.14, edgeDist) * (1.0 - smoothstep(u_lead + 0.14, u_lead + 0.32, edgeDist));

  // Hammered cathedral glass micro-texture
  float grain1 = vnoise(p * 3.8 + cellId * 1.7);
  float grain2 = vnoise(p * 9.5 - cellId * 2.3);
  float glassGrain = (grain1 * 0.65 + grain2 * 0.35);

  vec2 lightPos = u_mouse * aspect;
  vec2 toLight = uv - lightPos;
  float distToLight = length(toLight);

  // Subtle caustic shimmer in sunbeam
  float sunFalloff = exp(-distToLight * distToLight * 2.6);
  float rays = 0.85 + 0.15 * sin(atan(toLight.y, toLight.x) * 12.0 + u_time * 0.6);
  float backlight = 0.24 + u_sunbeam * sunFalloff * rays;

  // Per-pane refracted normal highlight
  vec2 paneNormal = normalize(cellVec + (vec2(grain1, grain2) - 0.5) * u_texture + 0.001);
  vec2 lightDir = normalize(lightPos - uv + 0.0001);
  float spec = pow(max(dot(paneNormal, lightDir), 0.0), 5.0) * sunFalloff * 0.65;

  float idVal = hash21(cellId);
  vec3 baseGlass = jewelPalette(idVal, u_tint);
  // Seeded glass density variation
  baseGlass *= 0.76 + 0.42 * mix(0.5, glassGrain, u_texture);

  // Warm sun transmission + bevel glints
  vec3 sunColor = vec3(1.0, 0.91, 0.74);
  vec3 glassCol = baseGlass * backlight * (1.0 + 0.55 * sunFalloff);
  glassCol += sunColor * (spec + bevel * 0.32 * (0.3 + sunFalloff));
  glassCol += baseGlass * pow(sunFalloff, 2.2) * 0.55 * u_sunbeam;

  // Dark metallic lead mullions with faint specular edge
  vec3 leadCol = vec3(0.035, 0.035, 0.045) + vec3(0.09, 0.08, 0.07) * sunFalloff * smoothstep(u_lead * 0.2, u_lead * 0.85, edgeDist);
  vec3 col = mix(glassCol, leadCol, leadMask);

  // Soft cathedral vignette
  vec2 vc = v_uv - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.45;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });

const state = {
  scale: 6.5,
  lead: 0.075,
  sunbeam: 1.55,
  texture: 0.75,
  tint: 0,
  fallback: false,
  mouseX: 0.5,
  mouseY: 0.55,
  targetX: 0.5,
  targetY: 0.55,
};

document.querySelectorAll('.pill[data-tint]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.pill[data-tint]').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.tint = Number(btn.dataset.tint) || 0;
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
    scale: gl.getUniformLocation(program, 'u_scale'),
    lead: gl.getUniformLocation(program, 'u_lead'),
    sunbeam: gl.getUniformLocation(program, 'u_sunbeam'),
    texture: gl.getUniformLocation(program, 'u_texture'),
    tint: gl.getUniformLocation(program, 'u_tint'),
  };
} else {
  document.body.classList.add('css-fallback');
}

initShaderHud({
  title: 'Stained Glass Mosaic',
  badge: 'Voronoi GLSL',
  cssLimitNote: 'CSS cannot compute per-pixel Voronoi F2-F1 lead seams, hammered glass normals, and cursor sunbeam caustics at 60fps.',
  fragmentSource: FRAGMENT_SHADER,
  uniforms: [
    { key: 'scale', label: 'Pane Density', min: 3, max: 14, step: 0.25, value: state.scale },
    { key: 'lead', label: 'Lead Mullion Width', min: 0.02, max: 0.18, step: 0.005, value: state.lead },
    { key: 'sunbeam', label: 'Sunbeam Backlight', min: 0.4, max: 2.8, step: 0.05, value: state.sunbeam },
    { key: 'texture', label: 'Cathedral Grain', min: 0.0, max: 1.5, step: 0.05, value: state.texture },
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
  gl.uniform1f(loc.lead, state.lead);
  gl.uniform1f(loc.sunbeam, state.sunbeam);
  gl.uniform1f(loc.texture, state.texture);
  gl.uniform1f(loc.tint, state.tint);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);
