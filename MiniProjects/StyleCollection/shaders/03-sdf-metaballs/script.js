import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_cursor;
uniform vec2 u_activeOrb;
uniform vec4 u_pills[8];
uniform float u_hovers[8];
uniform float u_smoothness;
uniform float u_gloss;
uniform float u_orbRadius;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

// Polynomial smooth minimum for organic liquid fusion
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.001), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float mapField(vec2 px, out float activeWeight) {
  float d = 1e6;
  activeWeight = 0.0;

  for (int i = 0; i < 8; i++) {
    vec4 pill = u_pills[i];
    if (pill.z <= 1.0) continue;
    float r = pill.w;
    float pd = sdRoundBox(px - pill.xy, pill.zw, r) - u_hovers[i] * 5.0;
    d = smin(d, pd, u_smoothness);
  }

  // Spring-animated active indicator orb
  float actD = length(px - u_activeOrb) - (u_orbRadius * 1.15);
  float kAct = u_smoothness * 1.25;
  float hAct = clamp(0.5 + 0.5 * (d - actD) / max(kAct, 0.001), 0.0, 1.0);
  activeWeight = hAct;
  d = smin(d, actD, kAct);

  // Cursor-following liquid droplet
  float curD = length(px - u_cursor) - u_orbRadius;
  float hCur = clamp(0.5 + 0.5 * (d - curD) / max(u_smoothness * 1.35, 0.001), 0.0, 1.0);
  activeWeight = max(activeWeight, hCur * 0.85);
  d = smin(d, curD, u_smoothness * 1.35);

  return d;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / u_res;

  // Deep ambient studio backdrop
  vec3 bg = mix(vec3(0.022, 0.028, 0.058), vec3(0.055, 0.038, 0.105), uv.y);
  bg += vec3(0.05, 0.14, 0.24) * exp(-length(px - u_cursor) * 0.003);

  float aw;
  float d = mapField(px, aw);

  // Soft outer glow around the fused metaball silhouette
  float halo = exp(-max(d, 0.0) * 0.055);
  vec3 glowCol = mix(vec3(0.32, 0.25, 0.92), vec3(0.0, 0.88, 1.0), aw);
  vec3 col = bg + glowCol * halo * 0.34;

  // Crisp metaball surface
  float inside = 1.0 - smoothstep(-1.2, 1.2, d);
  if (inside > 0.001) {
    float dummy;
    vec2 e = vec2(2.0, 0.0);
    vec2 grad = normalize(vec2(
      mapField(px + e.xy, dummy) - mapField(px - e.xy, dummy),
      mapField(px + e.yx, dummy) - mapField(px - e.yx, dummy)
    ) + 1e-5);

    // Pseudo-3D liquid dome normal
    float dome = clamp(-d / 28.0, 0.0, 1.0);
    vec3 N = normalize(vec3(grad * (1.0 - dome * 0.65), 0.55 + dome * 0.85));
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 L1 = normalize(vec3(-0.45, 0.72, 0.78));
    vec3 L2 = normalize(vec3(0.62, -0.42, 0.65));

    float diff = max(dot(N, L1), 0.0);
    float spec1 = pow(max(dot(reflect(-L1, N), V), 0.0), 28.0) * u_gloss;
    float spec2 = pow(max(dot(reflect(-L2, N), V), 0.0), 18.0) * u_gloss * 0.45;
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);

    vec3 baseCol = mix(vec3(0.11, 0.14, 0.26), vec3(0.24, 0.18, 0.58), aw);
    vec3 liquid = baseCol * (0.55 + 0.65 * diff);
    liquid += mix(vec3(0.45, 0.35, 1.0), vec3(0.0, 0.92, 1.0), aw) * fresnel * 0.95;
    liquid += vec3(0.95, 0.98, 1.0) * spec1 * 0.85;
    liquid += vec3(0.3, 0.85, 1.0) * spec2;

    // Subtle specular rim outline
    float rim = 1.0 - smoothstep(0.0, 2.2, abs(d));
    liquid += vec3(0.7, 0.92, 1.0) * rim * 0.55;

    col = mix(col, liquid, inside);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const ROUTE_COPY = {
  Overview: 'Hover or click any pill above — the liquid selector bridges across empty space before snapping into place.',
  Shaders: 'All 8 buttons + 2 dynamic orbs share a single 2D signed distance field blended with polynomial smooth-minimum.',
  Materials: 'Surface normals are derived analytically from the SDF gradient for glossy liquid highlights.',
  Optics: 'Adjust the Smooth Blend slider in the HUD to tune viscosity from rigid pills to liquid mercury.',
  Export: 'Zero SVG gooey-filter blur artifacts — razor-sharp antialiased edges at every DPI.',
};

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  smoothness: 34.0,
  gloss: 1.15,
  orbRadius: 24.0,
  fallback: false,
  mouse: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 },
  cursorSmooth: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 },
  activeIndex: 0,
  activeOrb: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.45 },
};

const els = Array.from({ length: 8 }, (_, i) => document.querySelector(`[data-meta="${i}"]`));
const hoverTargets = new Float32Array(8);
const hoverSmooth = new Float32Array(8);
const pillsData = new Float32Array(8 * 4);

const activeRouteEl = document.getElementById('active-route');
const routeDescEl = document.getElementById('route-desc');

els.forEach((el, idx) => {
  if (!el) return;
  el.addEventListener('pointerenter', () => { hoverTargets[idx] = 1; });
  el.addEventListener('pointerleave', () => { hoverTargets[idx] = 0; });
  el.addEventListener('click', () => {
    if (idx < 5) {
      els.slice(0, 5).forEach((p) => p && p.classList.remove('is-active'));
      el.classList.add('is-active');
      state.activeIndex = idx;
      const label = el.textContent.trim();
      activeRouteEl.textContent = label;
      routeDescEl.textContent = ROUTE_COPY[label] || '';
    } else {
      hoverSmooth[idx] = 1.8;
    }
  });
});

window.addEventListener('pointermove', (e) => {
  state.mouse.x = e.clientX;
  state.mouse.y = e.clientY;
});

let program = null;
let locs = {};

if (gl) {
  try {
    program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
    gl.useProgram(program);
    createFullscreenQuad(gl, program);
    locs = {
      res: gl.getUniformLocation(program, 'u_res'),
      time: gl.getUniformLocation(program, 'u_time'),
      cursor: gl.getUniformLocation(program, 'u_cursor'),
      activeOrb: gl.getUniformLocation(program, 'u_activeOrb'),
      pills: gl.getUniformLocation(program, 'u_pills'),
      hovers: gl.getUniformLocation(program, 'u_hovers'),
      smoothness: gl.getUniformLocation(program, 'u_smoothness'),
      gloss: gl.getUniformLocation(program, 'u_gloss'),
      orbRadius: gl.getUniformLocation(program, 'u_orbRadius'),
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

  state.cursorSmooth.x += (state.mouse.x - state.cursorSmooth.x) * 0.18;
  state.cursorSmooth.y += (state.mouse.y - state.cursorSmooth.y) * 0.18;

  for (let i = 0; i < 8; i++) {
    hoverSmooth[i] += (hoverTargets[i] - hoverSmooth[i]) * 0.14;
    const el = els[i];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    pillsData[i * 4 + 0] = (r.left + r.width * 0.5) * dpr;
    pillsData[i * 4 + 1] = h - (r.top + r.height * 0.5) * dpr;
    pillsData[i * 4 + 2] = r.width * 0.5 * dpr;
    pillsData[i * 4 + 3] = r.height * 0.5 * dpr;
  }

  const activeEl = els[state.activeIndex];
  if (activeEl) {
    const ar = activeEl.getBoundingClientRect();
    const tx = ar.left + ar.width * 0.5;
    const ty = ar.top + ar.height * 0.5;
    state.activeOrb.x += (tx - state.activeOrb.x) * 0.12;
    state.activeOrb.y += (ty - state.activeOrb.y) * 0.12;
  }

  gl.uniform2f(locs.res, w, h);
  gl.uniform1f(locs.time, now * 0.001);
  gl.uniform2f(locs.cursor, state.cursorSmooth.x * dpr, h - state.cursorSmooth.y * dpr);
  gl.uniform2f(locs.activeOrb, state.activeOrb.x * dpr, h - state.activeOrb.y * dpr);
  gl.uniform4fv(locs.pills, pillsData);
  gl.uniform1fv(locs.hovers, hoverSmooth);
  gl.uniform1f(locs.smoothness, state.smoothness * dpr);
  gl.uniform1f(locs.gloss, state.gloss);
  gl.uniform1f(locs.orbRadius, state.orbRadius * dpr);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '03 · SDF Metaballs',
  badge: 'Smooth-Min',
  cssLimitNote: 'CSS boxes are strictly rectangular and isolated; SVG gooey blur hacks ruin text sharpness and cannot compute true 3D liquid specular lighting.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'smoothness', label: 'Liquid Blend (k)', min: 6, max: 64, step: 1, value: state.smoothness },
    { key: 'gloss', label: 'Specular Gloss', min: 0.2, max: 2.2, step: 0.05, value: state.gloss },
    { key: 'orbRadius', label: 'Cursor Orb Radius', min: 10, max: 44, step: 1, value: state.orbRadius },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
