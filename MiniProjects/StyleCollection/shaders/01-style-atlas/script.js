import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform vec4 u_rects[8];
uniform float u_radii[8];
uniform float u_hovers[8];
uniform float u_glow;
uniform float u_bevel;
uniform float u_iridescence;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 palette(float t) {
  vec3 a = vec3(0.45, 0.55, 0.85);
  vec3 b = vec3(0.42, 0.36, 0.45);
  vec3 c = vec3(1.0, 1.0, 1.0);
  vec3 d = vec3(0.05, 0.35, 0.68);
  return a + b * cos(6.28318 * (c * t + d));
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / u_res;

  // Ambient backdrop with subtle architectural grid + pointer aura
  vec3 bg = mix(vec3(0.025, 0.032, 0.065), vec3(0.055, 0.045, 0.115), uv.y);
  float mouseDist = length(px - u_mouse);
  bg += vec3(0.08, 0.18, 0.28) * exp(-mouseDist * 0.0022) * u_glow;

  vec2 grid = abs(fract(px / 48.0 - 0.5) - 0.5);
  float line = 1.0 - smoothstep(0.012, 0.032, min(grid.x, grid.y));
  bg += vec3(0.07, 0.10, 0.18) * line * 0.28;

  vec3 col = bg;

  for (int i = 0; i < 8; i++) {
    vec4 rect = u_rects[i];
    if (rect.z <= 0.5 || rect.w <= 0.5) continue;

    vec2 p = px - rect.xy;
    float r = min(u_radii[i], min(rect.z, rect.w));
    float d = sdRoundBox(p, rect.zw, r);
    float hov = u_hovers[i];

    // Soft multi-layer GPU drop shadow
    float shadowD = sdRoundBox(p + vec2(0.0, 12.0), rect.zw, r);
    float shadow = exp(-max(shadowD, 0.0) * 0.035) * (0.48 + 0.22 * hov);
    col = mix(col, vec3(0.005, 0.008, 0.02), shadow * smoothstep(-2.0, 12.0, d));

    // Outer neon bloom on hover / pointer proximity
    float cursorNear = exp(-length(px - u_mouse) * 0.0045);
    float angle = atan(p.y, p.x) / 6.28318 + 0.5;
    vec3 irid = palette(angle * u_iridescence + u_time * 0.18 + float(i) * 0.13);
    float halo = exp(-max(d, 0.0) * 0.09) * (0.14 + 0.55 * hov + 0.35 * cursorNear) * u_glow;
    col += irid * halo * 0.55;

    // Card interior mask
    float inside = 1.0 - smoothstep(-1.0, 1.0, d);
    if (inside > 0.001) {
      vec2 localUv = p / max(rect.zw, vec2(1.0));
      vec3 fill = mix(vec3(0.055, 0.072, 0.125), vec3(0.088, 0.102, 0.185), localUv.y * 0.5 + 0.5);
      fill += irid * (0.045 + 0.09 * hov) * exp(-length(px - u_mouse) * 0.0035);

      // Top-left specular inner bevel
      float innerEdge = exp(d * 0.22);
      float topLeft = clamp((-localUv.x * 0.5 + localUv.y * 0.85) * 0.65 + 0.35, 0.0, 1.0);
      fill += vec3(0.65, 0.82, 1.0) * innerEdge * topLeft * 0.22 * u_bevel;

      // Crisp animated iridescent border
      float border = 1.0 - smoothstep(0.0, 2.2, abs(d));
      float borderEnergy = 0.35 + 0.65 * hov + 0.55 * cursorNear;
      vec3 borderCol = mix(vec3(0.32, 0.42, 0.62), irid * 1.35, clamp(0.45 + 0.55 * hov + 0.4 * cursorNear, 0.0, 1.0));
      fill = mix(fill, borderCol * borderEnergy, border * 0.92);

      col = mix(col, fill, inside);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  glow: 1.0,
  bevel: 1.0,
  iridescence: 1.4,
  fallback: false,
  mouse: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 },
};

const trackedEls = Array.from({ length: 8 }, (_, idx) =>
  document.querySelector(`[data-atlas="${idx}"]`)
);
const hoverTargets = new Float32Array(8);
const hoverSmooth = new Float32Array(8);
const rectsData = new Float32Array(8 * 4);
const radiiData = new Float32Array(8);

trackedEls.forEach((el, idx) => {
  if (!el) return;
  el.addEventListener('pointerenter', () => { hoverTargets[idx] = 1; });
  el.addEventListener('pointerleave', () => { hoverTargets[idx] = 0; });
});

window.addEventListener('pointermove', (e) => {
  state.mouse.x = e.clientX;
  state.mouse.y = e.clientY;
});

let program = null;
let locs = {};

if (gl) {
  gl.getExtension('OES_standard_derivatives');
  try {
    program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
    gl.useProgram(program);
    createFullscreenQuad(gl, program);
    locs = {
      res: gl.getUniformLocation(program, 'u_res'),
      time: gl.getUniformLocation(program, 'u_time'),
      mouse: gl.getUniformLocation(program, 'u_mouse'),
      rects: gl.getUniformLocation(program, 'u_rects'),
      radii: gl.getUniformLocation(program, 'u_radii'),
      hovers: gl.getUniformLocation(program, 'u_hovers'),
      glow: gl.getUniformLocation(program, 'u_glow'),
      bevel: gl.getUniformLocation(program, 'u_bevel'),
      iridescence: gl.getUniformLocation(program, 'u_iridescence'),
    };
  } catch (err) {
    console.error(err);
    document.body.classList.add('css-fallback');
  }
} else {
  document.body.classList.add('css-fallback');
}

function render(now) {
  requestAnimationFrame(render);
  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  const w = canvas.width;
  const h = canvas.height;
  const dpr = w / Math.max(1, canvas.clientWidth);

  gl.viewport(0, 0, w, h);

  for (let i = 0; i < 8; i++) {
    hoverSmooth[i] += (hoverTargets[i] - hoverSmooth[i]) * 0.12;
    const el = trackedEls[i];
    if (!el) {
      rectsData[i * 4 + 2] = 0;
      rectsData[i * 4 + 3] = 0;
      continue;
    }
    const r = el.getBoundingClientRect();
    const cx = (r.left + r.width * 0.5) * dpr;
    const cy = h - (r.top + r.height * 0.5) * dpr;
    rectsData[i * 4 + 0] = cx;
    rectsData[i * 4 + 1] = cy;
    rectsData[i * 4 + 2] = r.width * 0.5 * dpr;
    rectsData[i * 4 + 3] = r.height * 0.5 * dpr;
    radiiData[i] = Number(el.dataset.radius || 20) * dpr;
  }

  gl.uniform2f(locs.res, w, h);
  gl.uniform1f(locs.time, now * 0.001);
  gl.uniform2f(locs.mouse, state.mouse.x * dpr, h - state.mouse.y * dpr);
  gl.uniform4fv(locs.rects, rectsData);
  gl.uniform1fv(locs.radii, radiiData);
  gl.uniform1fv(locs.hovers, hoverSmooth);
  gl.uniform1f(locs.glow, state.glow);
  gl.uniform1f(locs.bevel, state.bevel);
  gl.uniform1f(locs.iridescence, state.iridescence);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '01 · Style Atlas',
  badge: '1-Pass SDF',
  cssLimitNote: 'CSS paints every box-shadow & border independently; it cannot share one continuous GPU lighting/iridescence field across all DOM rects in 1 pass.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'glow', label: 'Neon Bloom', min: 0.2, max: 2.0, step: 0.05, value: state.glow },
    { key: 'bevel', label: 'Specular Bevel', min: 0.0, max: 2.0, step: 0.05, value: state.bevel },
    { key: 'iridescence', label: 'Chroma Cycles', min: 0.5, max: 3.5, step: 0.1, value: state.iridescence },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
