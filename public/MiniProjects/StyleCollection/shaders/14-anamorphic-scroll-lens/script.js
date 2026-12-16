import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';
import { initShaderHud } from '../shared/shader-hud.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform sampler2D u_pageTex;
uniform vec2 u_res;
uniform float u_scroll;      // 0..1 normalized scroll position
uniform float u_windowSpan;  // fraction of page visible in one viewport
uniform float u_velocity;    // smoothed signed/unsigned scroll energy 0..1.5
uniform float u_streak;
uniform float u_barrel;
uniform float u_chroma;

vec2 barrelWarp(vec2 uv, float k) {
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);
  return 0.5 + c * (1.0 + k * r2);
}

vec2 toPageUv(vec2 screenUv) {
  // Flip Y so top of page is at top of screen, then slice by scroll window
  float yFromTop = 1.0 - screenUv.y;
  float pageY = u_scroll * (1.0 - u_windowSpan) + yFromTop * u_windowSpan;
  return vec2(screenUv.x, clamp(pageY, 0.001, 0.999));
}

vec3 samplePage(vec2 screenUv) {
  if (screenUv.x < 0.0 || screenUv.x > 1.0 || screenUv.y < 0.0 || screenUv.y > 1.0) {
    return vec3(0.02, 0.025, 0.04);
  }
  return texture2D(u_pageTex, toPageUv(screenUv)).rgb;
}

void main() {
  float vel = clamp(u_velocity, 0.0, 1.8);
  float k = u_barrel * vel;
  vec2 warped = barrelWarp(v_uv, k);

  // Radial chromatic aberration proportional to velocity and edge radius
  vec2 fromCenter = warped - 0.5;
  float fringe = u_chroma * vel;
  vec3 baseCol;
  baseCol.r = samplePage(warped + fromCenter * fringe * 1.35).r;
  baseCol.g = samplePage(warped).g;
  baseCol.b = samplePage(warped - fromCenter * fringe * 1.35).b;

  // 9-tap horizontal anamorphic streak bloom from bright highlights
  vec3 bloom = vec3(0.0);
  if (vel > 0.008 && u_streak > 0.001) {
    float spread = (0.012 + 0.075 * vel) * u_streak;
    for (int i = -4; i <= 4; i++) {
      float fi = float(i);
      float w = exp(-abs(fi) * 0.42);
      vec2 tapUv = warped + vec2(fi * spread * 0.25, 0.0);
      vec3 s = samplePage(tapUv);
      float lum = dot(s, vec3(0.299, 0.587, 0.114));
      float bright = smoothstep(0.46, 0.95, lum);
      bloom += s * bright * w;
    }
    bloom /= 4.2;
  }

  // Tint anamorphic flares slightly cyan-blue like classic cinema glass
  vec3 flareTint = vec3(0.42, 0.82, 1.15);
  vec3 color = baseCol + bloom * flareTint * u_streak * vel * 0.95;

  // Subtle optical vignette that deepens slightly during high-speed motion
  float vig = 1.0 - dot(v_uv - 0.5, v_uv - 0.5) * (0.28 + 0.35 * vel);
  color *= clamp(vig, 0.55, 1.0);

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('lens-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const meterEl = document.getElementById('vel-meter');

const state = {
  streak: 1.35,
  barrel: 0.22,
  chroma: 0.018,
  sensitivity: 1.2,
  fallback: false,
  lastScrollY: window.scrollY,
  velocity: 0,
};

initShaderHud({
  title: 'Anamorphic Scroll Lens',
  badge: 'Optical FX',
  cssLimitNote: 'CSS cannot apply real-time radial barrel lens distortion, per-channel chromatic dispersion, or multi-tap horizontal anamorphic streak bloom driven by scroll velocity.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'streak', label: 'Anamorphic Bloom', min: 0.0, max: 2.5, step: 0.05, value: state.streak },
    { key: 'barrel', label: 'Barrel Distortion', min: 0.0, max: 0.45, step: 0.01, value: state.barrel },
    { key: 'chroma', label: 'Chromatic Fringe', min: 0.0, max: 0.04, step: 0.002, value: state.chroma },
    { key: 'sensitivity', label: 'Velocity Gain', min: 0.4, max: 2.5, step: 0.05, value: state.sensitivity },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

// Chapter jump buttons
document.querySelectorAll('[data-jump]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const frac = parseFloat(btn.dataset.jump);
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo({ top: frac * maxScroll, behavior: 'smooth' });
  });
});

// Programmatic whip scroll demonstration
document.getElementById('btn-whip')?.addEventListener('click', () => {
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const target = window.scrollY < maxScroll * 0.5 ? maxScroll * 0.92 : maxScroll * 0.04;
  window.scrollTo({ top: target, behavior: 'smooth' });
});

// Paint a crisp high-resolution editorial filmstrip onto an offscreen 2D canvas
function buildEditorialTextureCanvas() {
  const W = 1280;
  const H = 3600;
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const ctx = off.getContext('2d');

  // Deep cinema charcoal backdrop
  ctx.fillStyle = '#070910';
  ctx.fillRect(0, 0, W, H);

  // Fine architectural column guides
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (let x = 120; x < W; x += 260) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }

  const chapters = [
    {
      kicker: 'CHAPTER 01 / CYLINDRICAL OPTICS',
      title: 'Anamorphic Scroll Lens',
      body: 'Scroll briskly to drive the GPU optical pass. Velocity triggers barrel curvature, radial chromatic fringing, and horizontal cinema flares that settle back to razor-sharp clarity at rest.',
      tag: 'F/1.4 CINEMA ELEMENT',
      c1: '#0a1936',
      c2: '#0284c7',
      c3: '#fbbf24',
      metric: '2.39:1',
    },
    {
      kicker: 'CHAPTER 02 / BARREL CURVATURE',
      title: 'Radial Lens Warping',
      body: 'Screen-space UVs bend along a radial polynomial coupled to smoothed scroll momentum, compressing peripheral typography like a wide-angle prime lens.',
      tag: 'BARREL K1 POLYNOMIAL',
      c1: '#180c32',
      c2: '#7c3aed',
      c3: '#38bdf8',
      metric: 'K1 +0.22',
    },
    {
      kicker: 'CHAPTER 03 / CHROMATIC FRINGE',
      title: 'Spectral Channel Split',
      body: 'Red, green, and blue channels sample slightly offset radial radii during velocity spikes, producing prism edges that lock cleanly back together when motion stops.',
      tag: 'R / G / B REFRACTION',
      c1: '#230d24',
      c2: '#ec4899',
      c3: '#fde047',
      metric: '18 ms',
    },
    {
      kicker: 'CHAPTER 04 / HORIZONTAL BLOOM',
      title: 'Anamorphic Flare Streaks',
      body: 'A 9-tap horizontal luminance threshold kernel stretches bright typography and highlight bars into wide cyan-amber streaks across the viewport.',
      tag: '9-TAP HORIZONTAL KERNEL',
      c1: '#08201e',
      c2: '#10b981',
      c3: '#67e8f9',
      metric: '60 FPS',
    },
  ];

  chapters.forEach((ch, idx) => {
    const y0 = 170 + idx * 840;
    const x0 = 120;
    const cardW = W - 240;
    const cardH = 690;

    // Card frame
    ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x0, y0, cardW, cardH, 28);
    ctx.fill();
    ctx.stroke();

    // Bright specular accent strip (triggers strong anamorphic streak)
    const barGrad = ctx.createLinearGradient(x0 + 52, y0 + 52, x0 + 340, y0 + 52);
    barGrad.addColorStop(0, ch.c3);
    barGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = barGrad;
    ctx.fillRect(x0 + 52, y0 + 56, 180, 6);

    // Kicker
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText(ch.kicker, x0 + 52, y0 + 102);

    // Large metric right
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 44px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(ch.metric, x0 + cardW - 52, y0 + 108);
    ctx.textAlign = 'left';

    // Title
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 62px Inter, -apple-system, sans-serif';
    ctx.fillText(ch.title, x0 + 52, y0 + 188);

    // Body wrapped
    ctx.fillStyle = '#a3b1c6';
    ctx.font = '400 24px Inter, -apple-system, sans-serif';
    const words = ch.body.split(' ');
    let line = '';
    let ly = y0 + 244;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > cardW - 140) {
        ctx.fillText(line, x0 + 52, ly);
        line = word;
        ly += 36;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x0 + 52, ly);

    // Optical visual plate with luminous specular orbs & horizon line
    const py = y0 + 390;
    const ph = 240;
    const plateGrad = ctx.createLinearGradient(x0 + 52, py, x0 + cardW - 52, py + ph);
    plateGrad.addColorStop(0, ch.c1);
    plateGrad.addColorStop(0.55, ch.c2);
    plateGrad.addColorStop(1, ch.c3);
    ctx.fillStyle = plateGrad;
    ctx.beginPath();
    ctx.roundRect(x0 + 52, py, cardW - 104, ph, 20);
    ctx.fill();

    // Bright optical flare emitters inside the plate
    const orbX = x0 + 260 + idx * 170;
    const orbY = py + ph * 0.48;
    const rad = ctx.createRadialGradient(orbX, orbY, 4, orbX, orbY, 96);
    rad.addColorStop(0, '#ffffff');
    rad.addColorStop(0.3, 'rgba(255,255,255,0.85)');
    rad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rad;
    ctx.beginPath();
    ctx.arc(orbX, orbY, 96, 0, Math.PI * 2);
    ctx.fill();

    // Crisp white specular hairline across plate
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(x0 + 82, py + ph * 0.48 - 2, cardW - 164, 4);

    // Plate caption
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 17px "JetBrains Mono", monospace';
    ctx.fillText(ch.tag, x0 + 80, py + ph - 26);
  });

  return off;
}

if (!gl) {
  document.body.classList.add('css-fallback');
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
  createFullscreenQuad(gl, program);
  gl.useProgram(program);

  const pageCanvas = buildEditorialTextureCanvas();
  const pageTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, pageTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pageCanvas);

  const locs = {
    pageTex: gl.getUniformLocation(program, 'u_pageTex'),
    res: gl.getUniformLocation(program, 'u_res'),
    scroll: gl.getUniformLocation(program, 'u_scroll'),
    windowSpan: gl.getUniformLocation(program, 'u_windowSpan'),
    velocity: gl.getUniformLocation(program, 'u_velocity'),
    streak: gl.getUniformLocation(program, 'u_streak'),
    barrel: gl.getUniformLocation(program, 'u_barrel'),
    chroma: gl.getUniformLocation(program, 'u_chroma'),
  };

  let lastTs = performance.now();

  function render(now) {
    requestAnimationFrame(render);
    const dt = Math.max(0.004, Math.min(0.05, (now - lastTs) * 0.001));
    lastTs = now;

    const currentY = window.scrollY;
    const rawPxPerSec = Math.abs(currentY - state.lastScrollY) / dt;
    state.lastScrollY = currentY;

    const targetVel = Math.min(1.6, (rawPxPerSec / 1800) * state.sensitivity);
    // Fast attack, smooth optical settle decay
    const blend = targetVel > state.velocity ? 0.32 : 0.085;
    state.velocity += (targetVel - state.velocity) * blend;
    if (state.velocity < 0.001) state.velocity = 0;

    if (meterEl) {
      meterEl.textContent = `VEL ${Math.round(rawPxPerSec)} px/s`;
    }

    if (state.fallback) return;

    resizeCanvas(canvas, 2);
    gl.viewport(0, 0, canvas.width, canvas.height);

    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const scrollNorm = Math.min(1, Math.max(0, currentY / maxScroll));
    const aspect = canvas.width / Math.max(canvas.height, 1);
    const texAspect = pageCanvas.width / pageCanvas.height;
    const windowSpan = Math.min(0.65, Math.max(0.18, texAspect / aspect));

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pageTex);
    gl.uniform1i(locs.pageTex, 0);
    gl.uniform2f(locs.res, canvas.width, canvas.height);
    gl.uniform1f(locs.scroll, scrollNorm);
    gl.uniform1f(locs.windowSpan, windowSpan);
    gl.uniform1f(locs.velocity, state.velocity);
    gl.uniform1f(locs.streak, state.streak);
    gl.uniform1f(locs.barrel, state.barrel);
    gl.uniform1f(locs.chroma, state.chroma);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  requestAnimationFrame(render);
}
