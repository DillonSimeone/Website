import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';
import { initShaderHud } from '../shared/shader-hud.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform float u_intensity;
uniform float u_softness;
uniform float u_bounce;
uniform float u_falloff;

// 4 DOM occluders: xy = center in aspect-corrected space, zw = half-size
uniform vec4 u_occ[4];
// 5 emitters (4 beacons + 1 cursor): xy = pos, z = active strength, w = radius
uniform vec4 u_emit[5];
uniform vec3 u_emitCol[5];

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float sceneSdf(vec2 p) {
  float d = 1e5;
  for (int i = 0; i < 4; i++) {
    vec2 b = u_occ[i].zw;
    if (b.x > 0.001) {
      d = min(d, sdRoundBox(p - u_occ[i].xy, b, 0.022));
    }
  }
  return d;
}

float softShadow(vec2 ro, vec2 rd, float maxDist, float k) {
  float res = 1.0;
  float t = 0.012;
  for (int i = 0; i < 32; i++) {
    if (t >= maxDist) break;
    float h = sceneSdf(ro + rd * t);
    if (h < 0.001) return 0.0;
    res = min(res, k * h / t);
    t += clamp(h, 0.008, 0.08);
  }
  return clamp(res, 0.0, 1.0);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);

  // Subtle dark architectural floor grid
  vec2 grid = abs(fract(p * 14.0 - 0.5) - 0.5) / fwidth(p * 14.0);
  float line = 1.0 - min(min(grid.x, grid.y), 1.0);
  vec3 floorBase = vec3(0.026, 0.032, 0.052) + line * vec3(0.018, 0.024, 0.038);

  float dScene = sceneSdf(p);
  vec3 directLight = vec3(0.0);
  vec3 bounceLight = vec3(0.0);

  for (int i = 0; i < 5; i++) {
    float strength = u_emit[i].z;
    if (strength <= 0.001) continue;

    vec2 lpos = u_emit[i].xy;
    vec2 toLight = lpos - p;
    float dist = length(toLight);
    vec2 dir = toLight / max(dist, 0.0001);

    float atten = strength / (0.04 + pow(dist * u_falloff, 1.75));
    float sh = softShadow(p, dir, max(dist - 0.015, 0.0), u_softness);

    // Core emitter glow halo
    float core = exp(-dist * 18.0) * strength * 1.4;
    directLight += u_emitCol[i] * (atten * sh * 0.42 + core * 0.35);

    // Approximate indirect GI bounce near occluder walls
    float nearWall = exp(-max(dScene, 0.0) * 14.0);
    float indirectAtten = strength / (0.14 + dist * dist * 3.5);
    bounceLight += u_emitCol[i] * indirectAtten * nearWall * (0.28 + 0.42 * sh);
  }

  // Rim illumination right along card borders
  float rim = exp(-abs(dScene) * 95.0);
  vec3 color = floorBase * (0.65 + directLight * 1.5);
  color += directLight * u_intensity * 0.65;
  color += bounceLight * u_bounce * 0.42;
  color += (directLight + bounceLight) * rim * 0.55;

  // Subtle filmic tone mapping
  color = color / (1.0 + color * 0.55);
  color = pow(max(color, 0.0), vec3(0.95));

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('gi-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  intensity: 1.25,
  softness: 9.0,
  bounce: 0.65,
  falloff: 1.8,
  fallback: false,
  pointer: { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 },
  emitterOn: [true, true, true, true],
  cursorPaletteIdx: 0,
};

const CURSOR_PALETTES = [
  { name: 'Warm', hex: '#ffe8a3', rgb: [1.0, 0.88, 0.58] },
  { name: 'Ice', hex: '#67e8f9', rgb: [0.35, 0.92, 1.0] },
  { name: 'Rose', hex: '#fb7185', rgb: [1.0, 0.38, 0.56] },
  { name: 'Lime', hex: '#a3e635', rgb: [0.64, 0.96, 0.25] },
];

const EMITTER_COLORS = [
  [0.0, 0.88, 1.0],
  [1.0, 0.46, 0.22],
  [0.68, 0.34, 1.0],
  [0.14, 0.84, 0.42],
];

// Wire emitter toggle buttons
document.querySelectorAll('.emitter-btn[data-emitter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const idx = Number(btn.dataset.emitter);
    state.emitterOn[idx] = !state.emitterOn[idx];
    btn.classList.toggle('is-on', state.emitterOn[idx]);
    const node = document.querySelector(`.beacon-node[data-node="${idx}"]`);
    if (node) node.classList.toggle('is-off', !state.emitterOn[idx]);
  });
});

const cursorBtn = document.getElementById('cursor-color-btn');
if (cursorBtn) {
  cursorBtn.addEventListener('click', () => {
    state.cursorPaletteIdx = (state.cursorPaletteIdx + 1) % CURSOR_PALETTES.length;
    const pal = CURSOR_PALETTES[state.cursorPaletteIdx];
    cursorBtn.style.setProperty('--em', pal.hex);
    cursorBtn.innerHTML = `<span class="em-dot"></span>Cursor: ${pal.name}`;
  });
}

window.addEventListener('pointermove', (e) => {
  state.pointer.tx = e.clientX / Math.max(window.innerWidth, 1);
  state.pointer.ty = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

initShaderHud({
  title: '2D Radiance GI',
  badge: 'SDF Raymarch',
  cssLimitNote: 'CSS shadows are pre-baked boxes and cannot raymarch dynamic multi-emitter soft penumbrae or colored bounce light around live DOM obstacles.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'intensity', label: 'Light Intensity', min: 0.3, max: 2.5, step: 0.05, value: state.intensity },
    { key: 'softness', label: 'Shadow Penumbra', min: 2.0, max: 24.0, step: 0.5, value: state.softness },
    { key: 'bounce', label: 'Indirect Bounce', min: 0.0, max: 1.5, step: 0.05, value: state.bounce },
    { key: 'falloff', label: 'Attenuation', min: 0.6, max: 3.6, step: 0.1, value: state.falloff },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

if (!gl) {
  document.body.classList.add('css-fallback');
} else {
  // Enable derivatives extension for fwidth() in WebGL1
  gl.getExtension('OES_standard_derivatives');
  const fragWithExt = `#extension GL_OES_standard_derivatives : enable\n${FRAG_SRC}`;
  const program = createProgram(gl, FULLSCREEN_VERT, fragWithExt);
  createFullscreenQuad(gl, program);
  gl.useProgram(program);

  const locs = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    intensity: gl.getUniformLocation(program, 'u_intensity'),
    softness: gl.getUniformLocation(program, 'u_softness'),
    bounce: gl.getUniformLocation(program, 'u_bounce'),
    falloff: gl.getUniformLocation(program, 'u_falloff'),
    occ: gl.getUniformLocation(program, 'u_occ[0]'),
    emit: gl.getUniformLocation(program, 'u_emit[0]'),
    emitCol: gl.getUniformLocation(program, 'u_emitCol[0]'),
  };

  const occData = new Float32Array(4 * 4);
  const emitData = new Float32Array(5 * 4);
  const emitColData = new Float32Array(5 * 3);
  const cards = Array.from(document.querySelectorAll('[data-occluder]'));
  const nodes = Array.from(document.querySelectorAll('.beacon-node'));

  function syncDomGeometry(nowSec) {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    const aspect = w / h;

    for (let i = 0; i < 4; i++) {
      const el = cards[i];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const cx = ((r.left + r.width * 0.5) / w - 0.5) * aspect;
      const cy = 0.5 - (r.top + r.height * 0.5) / h;
      const hx = (r.width * 0.5 / w) * aspect;
      const hy = r.height * 0.5 / h;
      occData[i * 4 + 0] = cx;
      occData[i * 4 + 1] = cy;
      occData[i * 4 + 2] = hx;
      occData[i * 4 + 3] = hy;
    }

    for (let i = 0; i < 4; i++) {
      const node = nodes[i];
      let ex = 0;
      let ey = 0;
      if (node) {
        const nr = node.getBoundingClientRect();
        // Offset beacon slightly outside card top-right so its rays illuminate surrounding floor
        ex = ((nr.left + nr.width * 0.5 + 18) / w - 0.5) * aspect;
        ey = 0.5 - (nr.top + nr.height * 0.5 - 18) / h;
      }
      const pulse = 0.88 + 0.12 * Math.sin(nowSec * 2.1 + i * 1.4);
      emitData[i * 4 + 0] = ex;
      emitData[i * 4 + 1] = ey;
      emitData[i * 4 + 2] = state.emitterOn[i] ? pulse : 0.0;
      emitData[i * 4 + 3] = 0.02;

      emitColData[i * 3 + 0] = EMITTER_COLORS[i][0];
      emitColData[i * 3 + 1] = EMITTER_COLORS[i][1];
      emitColData[i * 3 + 2] = EMITTER_COLORS[i][2];
    }

    // 5th emitter: smooth pointer lamp
    state.pointer.x += (state.pointer.tx - state.pointer.x) * 0.16;
    state.pointer.y += (state.pointer.ty - state.pointer.y) * 0.16;
    emitData[4 * 4 + 0] = (state.pointer.x - 0.5) * aspect;
    emitData[4 * 4 + 1] = state.pointer.y - 0.5;
    emitData[4 * 4 + 2] = 1.35;
    emitData[4 * 4 + 3] = 0.025;

    const pal = CURSOR_PALETTES[state.cursorPaletteIdx].rgb;
    emitColData[4 * 3 + 0] = pal[0];
    emitColData[4 * 3 + 1] = pal[1];
    emitColData[4 * 3 + 2] = pal[2];
  }

  function render(ms) {
    requestAnimationFrame(render);
    if (state.fallback) return;

    resizeCanvas(canvas, 2);
    gl.viewport(0, 0, canvas.width, canvas.height);

    const t = ms * 0.001;
    syncDomGeometry(t);

    gl.uniform2f(locs.res, canvas.width, canvas.height);
    gl.uniform1f(locs.time, t);
    gl.uniform1f(locs.intensity, state.intensity);
    gl.uniform1f(locs.softness, state.softness);
    gl.uniform1f(locs.bounce, state.bounce);
    gl.uniform1f(locs.falloff, state.falloff);
    gl.uniform4fv(locs.occ, occData);
    gl.uniform4fv(locs.emit, emitData);
    gl.uniform3fv(locs.emitCol, emitColData);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  requestAnimationFrame(render);
}
