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
  // Staggered per-particle transition window that guarantees full convergence by u_progress = 0.90
  float delay = a_seed * 0.14;
  float duration = 0.76;
  float localT = clamp((u_progress - delay) / duration, 0.0, 1.0);
  float ease = localT * localT * (3.0 - 2.0 * localT);
  float mid = sin(localT * 3.14159265);

  vec2 pos = mix(a_fromPos, a_toPos, ease);

  // Mid-flight vortex swirl + radial scatter (strictly 0 at localT = 0 and localT = 1)
  float angle = mid * u_swirl * (0.45 + a_seed * 1.35) * (mod(floor(a_seed * 100.0), 2.0) < 0.5 ? 1.0 : -1.0);
  vec2 centered = pos - vec2(0.5);
  float c = cos(angle), s = sin(angle);
  vec2 swirled = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + vec2(0.5);

  float burstAng = a_seed * 6.2831853 * 7.0;
  vec2 burst = vec2(cos(burstAng), sin(burstAng)) * mid * u_scatter * (0.035 + 0.12 * a_seed);
  vec2 finalUv = mix(pos, swirled, mid * 0.82) + burst;

  vec2 clip = u_stageRect.xy + finalUv * u_stageRect.zw;
  gl_Position = vec4(clip, 0.0, 1.0);
  gl_PointSize = (u_pointSize + mid * 2.1) * u_dpr;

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
  float soft = smoothstep(0.5, 0.14, r);
  vec3 glow = mix(v_col, vec3(0.45, 0.95, 1.0), v_energy * 0.36);
  gl_FragColor = vec4(glow * (1.0 + v_energy * 0.38), soft * u_alpha);
}
`;

const canvas = document.getElementById('gl-canvas');
const stageEl = document.getElementById('stage-shell');
const viewPanels = Array.from(document.querySelectorAll('[data-view-panel]'))
  .sort((a, b) => Number(a.dataset.viewPanel) - Number(b.dataset.viewPanel));
const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));

const gl = canvas.getContext('webgl', { antialias: true, alpha: true });

const PARTICLE_COUNT = 12000;

const state = {
  currentView: 0,
  targetView: 0,
  progress: 1.0,
  morphing: false,
  speed: 1.0,
  swirl: 2.1,
  scatter: 0.95,
  pointSize: 3.1,
  fallback: false,
};

function drawRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function parseRgbaAlpha(colorStr) {
  if (!colorStr || colorStr === 'transparent') return 0;
  const match = colorStr.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/);
  if (!match) return 1;
  return match[1] === undefined ? 1 : parseFloat(match[1]);
}

// Deterministic PRNG for stable, balanced spatial sampling across resizes
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Measure the live DOM elements inside a view panel relative to #stage-shell
 * and rasterize their exact bounding boxes, borders, fills, and wrapped text lines
 * into normalized stage UV coordinates (0..1) + RGB colors.
 */
function sampleLiveDomView(viewIndex) {
  const panel = viewPanels[viewIndex];
  const stageRect = stageEl.getBoundingClientRect();
  const stageW = Math.max(1, stageRect.width);
  const stageH = Math.max(1, stageRect.height);

  const scale = Math.min(1.0, 680 / stageW);
  const cw = Math.max(64, Math.round(stageW * scale));
  const ch = Math.max(64, Math.round(stageH * scale));

  const offscreen = document.createElement('canvas');
  offscreen.width = cw;
  offscreen.height = ch;
  const ctx = offscreen.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);
  ctx.save();
  ctx.scale(scale, scale);

  if (panel) {
    // 1. Rasterize real element boxes, fills, gradients, and borders
    const elements = panel.querySelectorAll('*');
    elements.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      const cs = window.getComputedStyle(el);
      const x = r.left - stageRect.left;
      const y = r.top - stageRect.top;
      const w = r.width;
      const h = r.height;
      const rad = parseFloat(cs.borderTopLeftRadius) || 0;

      const hasGradient = cs.backgroundImage && cs.backgroundImage.includes('gradient');
      const bgAlpha = parseRgbaAlpha(cs.backgroundColor);
      const borderW = parseFloat(cs.borderTopWidth) || 0;
      const borderAlpha = parseRgbaAlpha(cs.borderTopColor);

      if (hasGradient) {
        drawRoundRect(ctx, x, y, w, h, rad);
        const grad = ctx.createLinearGradient(x, y, x + w, y + h);
        grad.addColorStop(0, '#00e5ff');
        grad.addColorStop(1, '#7c5cff');
        ctx.fillStyle = grad;
        ctx.fill();
      } else if (bgAlpha > 0.02) {
        drawRoundRect(ctx, x, y, w, h, rad);
        ctx.fillStyle = cs.backgroundColor;
        ctx.fill();
      }

      if (borderW > 0 && borderAlpha > 0.02) {
        drawRoundRect(ctx, x + borderW * 0.5, y + borderW * 0.5, Math.max(0, w - borderW), Math.max(0, h - borderW), rad);
        ctx.strokeStyle = cs.borderTopColor;
        ctx.lineWidth = Math.max(1.8, borderW * 1.5);
        ctx.stroke();
      }
    });

    // 2. Rasterize every live text word at its exact wrapped DOM coordinates via Range
    const range = document.createRange();
    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const raw = node.nodeValue;
      if (!raw || !raw.trim()) continue;
      const parentEl = node.parentElement;
      if (!parentEl) continue;

      const cs = window.getComputedStyle(parentEl);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ctx.fillStyle = cs.color || '#f4f7ff';
      ctx.textBaseline = 'alphabetic';

      const wordRegex = /\S+/g;
      let match;
      while ((match = wordRegex.exec(raw)) !== null) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const wr = range.getBoundingClientRect();
        if (wr.width < 0.5 || wr.height < 0.5) continue;

        let word = match[0];
        if (cs.textTransform === 'uppercase') word = word.toUpperCase();
        else if (cs.textTransform === 'lowercase') word = word.toLowerCase();

        const tx = wr.left - stageRect.left;
        const ty = wr.top - stageRect.top + wr.height * 0.8;
        ctx.fillText(word, tx, ty);
      }
    }
  }

  ctx.restore();

  const img = ctx.getImageData(0, 0, cw, ch).data;
  const activePixels = [];
  for (let py = 0; py < ch; py++) {
    for (let px = 0; px < cw; px++) {
      const idx = (py * cw + px) * 4;
      const a = img[idx + 3];
      if (a > 24) {
        // Slightly lift very dark card interior pixels so they remain visible as glowing particles
        const r = Math.min(255, img[idx] + 18);
        const g = Math.min(255, img[idx + 1] + 22);
        const b = Math.min(255, img[idx + 2] + 32);
        activePixels.push([
          (px + 0.5) / cw,
          1.0 - (py + 0.5) / ch,
          r / 255,
          g / 255,
          b / 255,
        ]);
      }
    }
  }

  // Deterministic Fisher-Yates shuffle so all particles cover all DOM regions uniformly
  const rand = mulberry32(1337 + viewIndex * 997);
  for (let i = activePixels.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = activePixels[i];
    activePixels[i] = activePixels[j];
    activePixels[j] = tmp;
  }

  const positions = new Float32Array(PARTICLE_COUNT * 2);
  const colors = new Float32Array(PARTICLE_COUNT * 3);
  const n = Math.max(1, activePixels.length);
  const jitterX = 0.5 / cw;
  const jitterY = 0.5 / ch;

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const p = activePixels[i % n] || [0.5, 0.5, 0.4, 0.85, 1.0];
    positions[i * 2 + 0] = p[0] + (rand() - 0.5) * jitterX;
    positions[i * 2 + 1] = p[1] + (rand() - 0.5) * jitterY;
    colors[i * 3 + 0] = p[2];
    colors[i * 3 + 1] = p[3];
    colors[i * 3 + 2] = p[4];
  }

  return { positions, colors };
}

let viewClouds = [
  sampleLiveDomView(0),
  sampleLiveDomView(1),
  sampleLiveDomView(2),
];

const seeds = new Float32Array(PARTICLE_COUNT);
const seedRand = mulberry32(4242);
for (let i = 0; i < PARTICLE_COUNT; i++) seeds[i] = seedRand();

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

function uploadMorphBuffers(fromIdx, toIdx) {
  if (!gl || !program) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.fromPos);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, viewClouds[fromIdx].positions);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.toPos);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, viewClouds[toIdx].positions);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.fromCol);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, viewClouds[fromIdx].colors);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.toCol);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, viewClouds[toIdx].colors);
}

function resampleAllViews() {
  viewClouds = [
    sampleLiveDomView(0),
    sampleLiveDomView(1),
    sampleLiveDomView(2),
  ];
  if (state.morphing) {
    uploadMorphBuffers(state.currentView, state.targetView);
  }
}

let resizeTimer = null;
window.addEventListener('resize', () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resampleAllViews, 120);
});

if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => {
    resampleAllViews();
  });
}

function setActiveTab(index) {
  tabBtns.forEach((b) => {
    const active = Number(b.dataset.view) === index;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-selected', String(active));
  });
}

function settleDomPanels(activeIndex) {
  viewPanels.forEach((panel, idx) => {
    const isTarget = idx === activeIndex;
    panel.classList.toggle('is-active', isTarget);
    panel.style.opacity = '';
    panel.style.pointerEvents = isTarget ? 'auto' : 'none';
  });
}

function applyMorphDomOpacities(fromIdx, toIdx, t) {
  // Smooth dissolve at start (0.00 -> 0.14): outgoing DOM fades 1 -> 0
  const outOpacity = t < 0.14 ? 1.0 - t / 0.14 : 0.0;
  // Smooth reveal at end (0.85 -> 1.00): incoming DOM crossfades 0 -> 1 directly behind settling particles
  const inOpacity = t > 0.85 ? (t - 0.85) / 0.15 : 0.0;

  viewPanels.forEach((panel, idx) => {
    panel.style.pointerEvents = 'none';
    if (fromIdx === toIdx) {
      panel.style.opacity = idx === toIdx ? String(Math.max(outOpacity, inOpacity)) : '0';
    } else if (idx === fromIdx) {
      panel.style.opacity = String(outOpacity);
    } else if (idx === toIdx) {
      panel.style.opacity = String(inOpacity);
    } else {
      panel.style.opacity = '0';
    }
  });
}

function triggerMorph(nextIndex, forceReplay = false) {
  if (!forceReplay && nextIndex === state.targetView && !state.morphing) return;

  const fromIdx = forceReplay ? (nextIndex + 2) % 3 : state.targetView;
  state.currentView = fromIdx;
  state.targetView = nextIndex;
  setActiveTab(nextIndex);

  if (!gl || !program || state.fallback) {
    settleDomPanels(nextIndex);
    return;
  }

  // Re-sample live DOM rects right before starting to guarantee pixel-exact alignment
  viewClouds[fromIdx] = sampleLiveDomView(fromIdx);
  viewClouds[nextIndex] = sampleLiveDomView(nextIndex);
  uploadMorphBuffers(fromIdx, nextIndex);

  state.progress = 0.0;
  state.morphing = true;
  applyMorphDomOpacities(fromIdx, nextIndex, 0.0);
}

tabBtns.forEach((btn) => {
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

  state.progress = Math.min(1.0, state.progress + dt * 0.68 * state.speed);
  const t = state.progress;

  applyMorphDomOpacities(state.currentView, state.targetView, t);

  const r = stageEl.getBoundingClientRect();
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);

  // Convert stage rect into clip space (-1..1)
  const clipLeft = (r.left / vw) * 2 - 1;
  const clipBottom = 1 - (r.bottom / vh) * 2;
  const clipW = (r.width / vw) * 2;
  const clipH = (r.height / vh) * 2;

  // Smooth particle fade-in (0.00 -> 0.12) and fade-out (0.85 -> 1.00) synchronized with DOM crossfade
  let particleAlpha = 1.0;
  if (t < 0.12) {
    particleAlpha = Math.min(1.0, t / 0.12);
  } else if (t > 0.85) {
    particleAlpha = Math.max(0.0, 1.0 - (t - 0.85) / 0.15);
  }

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(program);

  gl.uniform1f(locs.progress, t);
  gl.uniform1f(locs.swirl, state.swirl);
  gl.uniform1f(locs.scatter, state.scatter);
  gl.uniform1f(locs.pointSize, state.pointSize);
  gl.uniform1f(locs.dpr, dpr);
  gl.uniform4f(locs.stageRect, clipLeft, clipBottom, clipW, clipH);
  gl.uniform1f(locs.alpha, particleAlpha);

  gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT);

  if (t >= 1.0) {
    state.morphing = false;
    settleDomPanels(state.targetView);
  }
}
requestAnimationFrame(render);

// Trigger an initial showcase morph shortly after load (once layout & fonts settle)
setTimeout(() => {
  if (!state.fallback) {
    resampleAllViews();
    triggerMorph(0, true);
  }
}, 260);

initShaderHud({
  title: '10 - Particle Transitions',
  badge: '12K Live DOM',
  cssLimitNote: 'CSS view transitions only crossfade or scale whole DOM layers; measuring live DOM pixels and morphing 12,000 swirling GPU particles requires WebGL vertex buffers.',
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
      settleDomPanels(state.targetView);
    }
  },
});
