import { initShaderHud } from '../shared/shader-hud.js';
import { createProgram, resizeCanvas } from '../shared/webgl-utils.js';

const VERT_SRC = `
attribute vec2 a_fromPos;
attribute vec2 a_toPos;
attribute vec3 a_fromCol;
attribute vec3 a_toCol;
attribute float a_seed;

uniform float u_progress;
uniform float u_swirl;
uniform float u_scatter;
uniform float u_pointSize;
uniform float u_dpr;
uniform vec4 u_stageRect; // clip-space offset (x, y) and scale (z, w)

varying vec3 v_col;
varying float v_energy;

void main() {
  // Staggered per-particle transition window
  float delay = a_seed * 0.28;
  float localT = clamp((u_progress - delay) / (1.0 - 0.28), 0.0, 1.0);
  float ease = localT * localT * (3.0 - 2.0 * localT);
  float mid = sin(localT * 3.14159265);

  vec2 pos = mix(a_fromPos, a_toPos, ease);

  // Mid-flight vortex swirl + radial scatter
  float angle = mid * u_swirl * (0.5 + a_seed * 1.4) * (mod(floor(a_seed * 100.0), 2.0) < 0.5 ? 1.0 : -1.0);
  vec2 centered = pos - vec2(0.5);
  float c = cos(angle), s = sin(angle);
  vec2 swirled = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + vec2(0.5);

  float burstAng = a_seed * 6.28318 * 7.0;
  vec2 burst = vec2(cos(burstAng), sin(burstAng)) * mid * u_scatter * (0.04 + 0.14 * a_seed);
  vec2 finalUv = mix(pos, swirled, mid * 0.85) + burst;

  vec2 clip = u_stageRect.xy + finalUv * u_stageRect.zw;
  gl_Position = vec4(clip, 0.0, 1.0);
  gl_PointSize = (u_pointSize + mid * 2.4) * u_dpr;

  v_col = mix(a_fromCol, a_toCol, ease);
  v_energy = mid;
}
`;

const FRAG_SRC = `
precision highp float;

varying vec3 v_col;
varying float v_energy;
uniform float u_alpha;

void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d);
  if (r > 0.5) discard;
  float soft = smoothstep(0.5, 0.12, r);
  vec3 glow = mix(v_col, vec3(0.45, 0.95, 1.0), v_energy * 0.42);
  gl_FragColor = vec4(glow * (1.0 + v_energy * 0.45), soft * u_alpha);
}
`;

const canvas = document.getElementById('gl-canvas');
const stageEl = document.getElementById('stage-shell');
const gl = canvas.getContext('webgl', { antialias: true, alpha: true });

const PARTICLE_COUNT = 9600;

const state = {
  currentView: 0,
  targetView: 0,
  progress: 1.0,
  morphing: false,
  speed: 1.0,
  swirl: 2.2,
  scatter: 1.0,
  pointSize: 3.4,
  fallback: false,
};

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Rasterize each of the 3 views into particle cloud targets (positions + colors)
function sampleViewParticles(viewIndex) {
  const w = 320;
  const h = 190;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  if (viewIndex === 0) {
    // View 0: Hero layout silhouette
    ctx.fillStyle = '#67e8f9';
    ctx.fillRect(24, 24, 96, 7);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 32px Inter, system-ui, sans-serif';
    ctx.fillText('DISINTEGRATE', 24, 68);
    ctx.fillStyle = '#c4b5fd';
    ctx.fillText('& REASSEMBLE', 24, 104);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(24, 120, 210, 6);
    ctx.fillRect(24, 132, 165, 6);
    drawRoundRect(ctx, 24, 150, 96, 24, 12);
    ctx.fillStyle = '#00e5ff';
    ctx.fill();
    drawRoundRect(ctx, 132, 150, 88, 24, 12);
    ctx.fillStyle = '#7c5cff';
    ctx.fill();
  } else if (viewIndex === 1) {
    // View 1: 2x2 Bento Grid silhouette
    const colors = ['#38bdf8', '#a78bfa', '#f472b6', '#34d399'];
    for (let r = 0; r < 2; r++) {
      for (let col = 0; col < 2; col++) {
        const idx = r * 2 + col;
        const x = 22 + col * 144;
        const y = 22 + r * 78;
        drawRoundRect(ctx, x, y, 132, 66, 12);
        ctx.fillStyle = '#182442';
        ctx.fill();
        ctx.strokeStyle = colors[idx];
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = colors[idx];
        ctx.fillRect(x + 14, y + 16, 62, 8);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(x + 14, y + 32, 98, 5);
        ctx.fillRect(x + 14, y + 43, 80, 5);
      }
    }
  } else {
    // View 2: Horizontal Specs Rows
    const accents = ['#00e5ff', '#818cf8', '#f472b6', '#34d399'];
    for (let i = 0; i < 4; i++) {
      const y = 20 + i * 40;
      drawRoundRect(ctx, 22, y, 276, 30, 10);
      ctx.fillStyle = '#18223d';
      ctx.fill();
      ctx.strokeStyle = accents[i];
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(36, y + 11, 86, 7);
      ctx.fillStyle = accents[i];
      ctx.fillRect(190, y + 11, 92, 7);
    }
  }

  const img = ctx.getImageData(0, 0, w, h).data;
  const activePixels = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (img[idx + 3] > 40) {
        activePixels.push([
          x / w,
          1.0 - y / h,
          img[idx] / 255,
          img[idx + 1] / 255,
          img[idx + 2] / 255,
        ]);
      }
    }
  }

  const positions = new Float32Array(PARTICLE_COUNT * 2);
  const colors = new Float32Array(PARTICLE_COUNT * 3);
  const n = Math.max(1, activePixels.length);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const p = activePixels[Math.floor((i / PARTICLE_COUNT) * n) % n] || [0.5, 0.5, 0.4, 0.8, 1.0];
    positions[i * 2 + 0] = p[0] + (Math.random() - 0.5) * 0.004;
    positions[i * 2 + 1] = p[1] + (Math.random() - 0.5) * 0.004;
    colors[i * 3 + 0] = p[2];
    colors[i * 3 + 1] = p[3];
    colors[i * 3 + 2] = p[4];
  }
  return { positions, colors };
}

const viewClouds = [sampleViewParticles(0), sampleViewParticles(1), sampleViewParticles(2)];
const seeds = new Float32Array(PARTICLE_COUNT);
for (let i = 0; i < PARTICLE_COUNT; i++) seeds[i] = Math.random();

let program = null;
let locs = {};
let buffers = {};

if (gl) {
  try {
    program = createProgram(gl, VERT_SRC, FRAG_SRC);
    gl.useProgram(program);

    const makeBuf = (data, attribName, size) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      const loc = gl.getAttribLocation(program, attribName);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    };

    buffers.fromPos = makeBuf(viewClouds[0].positions, 'a_fromPos', 2);
    buffers.toPos = makeBuf(viewClouds[0].positions, 'a_toPos', 2);
    buffers.fromCol = makeBuf(viewClouds[0].colors, 'a_fromCol', 3);
    buffers.toCol = makeBuf(viewClouds[0].colors, 'a_toCol', 3);
    buffers.seed = makeBuf(seeds, 'a_seed', 1);

    locs = {
      progress: gl.getUniformLocation(program, 'u_progress'),
      swirl: gl.getUniformLocation(program, 'u_swirl'),
      scatter: gl.getUniformLocation(program, 'u_scatter'),
      pointSize: gl.getUniformLocation(program, 'u_pointSize'),
      dpr: gl.getUniformLocation(program, 'u_dpr'),
      stageRect: gl.getUniformLocation(program, 'u_stageRect'),
      alpha: gl.getUniformLocation(program, 'u_alpha'),
    };
  } catch (err) {
    console.error(err);
    document.body.classList.add('css-fallback');
  }
} else {
  document.body.classList.add('css-fallback');
}

function setActiveDomView(index) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    const active = Number(b.dataset.view) === index;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('[data-view-panel]').forEach((panel) => {
    panel.classList.toggle('is-active', Number(panel.dataset.viewPanel) === index);
  });
}

function triggerMorph(nextIndex, forceReplay = false) {
  if (!forceReplay && nextIndex === state.targetView && !state.morphing) return;

  const fromIdx = forceReplay ? (nextIndex + 2) % 3 : state.targetView;
  state.currentView = fromIdx;
  state.targetView = nextIndex;
  setActiveDomView(nextIndex);

  if (!gl || !program || state.fallback) return;

  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.fromPos);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, viewClouds[fromIdx].positions);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.toPos);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, viewClouds[nextIndex].positions);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.fromCol);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, viewClouds[fromIdx].colors);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.toCol);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, viewClouds[nextIndex].colors);

  state.progress = 0.0;
  state.morphing = true;
  stageEl.classList.add('is-morphing');
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => triggerMorph(Number(btn.dataset.view)));
});
document.querySelectorAll('[data-jump]').forEach((btn) => {
  btn.addEventListener('click', () => triggerMorph(Number(btn.dataset.jump)));
});
document.getElementById('btn-replay')?.addEventListener('click', () => {
  triggerMorph(state.targetView, true);
});

let lastTime = performance.now();

function render(now) {
  requestAnimationFrame(render);
  const dt = Math.min(0.05, (now - lastTime) * 0.001);
  lastTime = now;

  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  const w = canvas.width;
  const h = canvas.height;
  const dpr = w / Math.max(1, canvas.clientWidth);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  if (!state.morphing) return;

  state.progress = Math.min(1.0, state.progress + dt * 0.72 * state.speed);

  const r = stageEl.getBoundingClientRect();
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);

  // Convert stage rect into clip space (-1..1)
  const clipLeft = (r.left / vw) * 2 - 1;
  const clipBottom = 1 - (r.bottom / vh) * 2;
  const clipW = (r.width / vw) * 2;
  const clipH = (r.height / vh) * 2;

  // Fade particles out smoothly right at the end as real DOM hands back in
  const fadeOut = state.progress > 0.88 ? 1.0 - (state.progress - 0.88) / 0.12 : 1.0;

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(program);

  gl.uniform1f(locs.progress, state.progress);
  gl.uniform1f(locs.swirl, state.swirl);
  gl.uniform1f(locs.scatter, state.scatter);
  gl.uniform1f(locs.pointSize, state.pointSize);
  gl.uniform1f(locs.dpr, dpr);
  gl.uniform4f(locs.stageRect, clipLeft, clipBottom, clipW, clipH);
  gl.uniform1f(locs.alpha, fadeOut);

  gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT);

  if (state.progress >= 1.0) {
    state.morphing = false;
    stageEl.classList.remove('is-morphing');
  }
}
requestAnimationFrame(render);

// Trigger an initial showcase morph shortly after load
setTimeout(() => {
  if (!state.fallback) triggerMorph(0, true);
}, 250);

initShaderHud({
  title: '10 · Particle Transitions',
  badge: '9.6K Points',
  cssLimitNote: 'CSS view transitions only crossfade or scale whole DOM layers; animating 9,600 independent swirling particles requires GPU vertex buffers.',
  fragmentSource: `// --- VERTEX SHADER ---\n${VERT_SRC}\n\n// --- FRAGMENT SHADER ---\n${FRAG_SRC}`,
  uniforms: [
    { key: 'speed', label: 'Morph Speed', min: 0.35, max: 2.2, step: 0.05, value: state.speed },
    { key: 'swirl', label: 'Vortex Swirl', min: 0.0, max: 5.0, step: 0.1, value: state.swirl },
    { key: 'scatter', label: 'Burst Scatter', min: 0.0, max: 2.5, step: 0.05, value: state.scatter },
    { key: 'pointSize', label: 'Particle Size', min: 1.5, max: 7.0, step: 0.2, value: state.pointSize },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
    if (isFallback) {
      state.morphing = false;
      stageEl.classList.remove('is-morphing');
    }
  },
});
