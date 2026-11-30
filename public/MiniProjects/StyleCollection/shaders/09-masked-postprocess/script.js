import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;
uniform sampler2D u_pageTex;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_mode;
uniform float u_fullPage;
uniform float u_radius;
uniform float u_intensity;
uniform float u_cellScale;
uniform float u_aberration;

// Mode 0: CRT Scanlines + Barrel Curvature + RGB Aperture Grille
vec3 applyCRT(vec2 uv, vec2 rel) {
  vec2 warped = uv + rel * dot(rel, rel) * 0.45 * u_intensity;
  float shift = 0.0035 * u_aberration;
  vec3 col;
  col.r = texture2D(u_pageTex, clamp(warped + vec2(shift, 0.0), 0.0, 1.0)).r;
  col.g = texture2D(u_pageTex, clamp(warped, 0.0, 1.0)).g;
  col.b = texture2D(u_pageTex, clamp(warped - vec2(shift, 0.0), 0.0, 1.0)).b;

  float scanFreq = u_res.y * 0.32 / max(0.5, u_cellScale);
  float scan = 0.72 + 0.28 * sin(warped.y * scanFreq * 3.14159 + u_time * 4.0);
  float grille = 0.86 + 0.14 * sin(warped.x * u_res.x * 0.85);
  col *= mix(1.0, scan * grille, clamp(u_intensity, 0.0, 1.4));
  col *= 1.12;
  return col;
}

// Mode 1: CMYK Rotated Halftone Print Screen
float halftoneDot(vec2 px, float angle, float density, float freq) {
  float c = cos(angle), s = sin(angle);
  vec2 rotP = mat2(c, -s, s, c) * px;
  vec2 cell = fract(rotP * freq) - 0.5;
  float r = sqrt(clamp(density, 0.0, 1.0)) * 0.56;
  return smoothstep(r + 0.08, r - 0.08, length(cell));
}

vec3 applyHalftone(vec2 uv) {
  vec3 rgb = texture2D(u_pageTex, uv).rgb;
  float k = 1.0 - max(max(rgb.r, rgb.g), rgb.b);
  float invK = 1.0 / max(1.0 - k, 0.001);
  float cVal = (1.0 - rgb.r - k) * invK;
  float mVal = (1.0 - rgb.g - k) * invK;
  float yVal = (1.0 - rgb.b - k) * invK;

  float freq = 0.14 / max(0.35, u_cellScale);
  vec2 px = gl_FragCoord.xy;
  float dc = halftoneDot(px, 0.2618, cVal, freq);
  float dm = halftoneDot(px, 1.3090, mVal, freq);
  float dy = halftoneDot(px, 0.0, yVal, freq);
  float dk = halftoneDot(px, 0.7854, k * 0.9, freq);

  vec3 paper = vec3(0.95, 0.93, 0.88);
  vec3 cmyk = paper;
  cmyk *= mix(vec3(1.0), vec3(0.05, 0.82, 0.95), dc);
  cmyk *= mix(vec3(1.0), vec3(0.95, 0.12, 0.58), dm);
  cmyk *= mix(vec3(1.0), vec3(0.98, 0.88, 0.08), dy);
  cmyk *= mix(vec3(1.0), vec3(0.10, 0.10, 0.14), dk);

  return mix(rgb, cmyk, clamp(u_intensity, 0.0, 1.0));
}

// Mode 2: Procedural 5x5 Masked ASCII Luminance Shader
float asciiGlyph(float lum, vec2 cellUv) {
  vec2 p = floor(cellUv * 5.0);
  vec2 q = abs(p - 2.0);
  float ring = max(q.x, q.y);
  float cross = min(q.x, q.y);

  if (lum < 0.12) return 0.0;
  if (lum < 0.25) return (p.x == 2.0 && p.y == 1.0) ? 1.0 : 0.0; // .
  if (lum < 0.38) return (p.x == 2.0 && (p.y == 1.0 || p.y == 3.0)) ? 1.0 : 0.0; // :
  if (lum < 0.50) return (p.y == 2.0 && q.x <= 1.0) ? 1.0 : 0.0; // -
  if (lum < 0.64) return (cross == 0.0 && ring <= 1.0) ? 1.0 : 0.0; // +
  if (lum < 0.78) return (q.x == 1.0 || q.y == 1.0) ? 1.0 : 0.0; // #
  return (ring <= 2.0 && !(p.x == 2.0 && p.y == 2.0)) ? 1.0 : 0.0; // @
}

vec3 applyASCII(vec2 uv) {
  float cellPx = max(6.0, 11.0 * u_cellScale);
  vec2 gridCount = u_res / cellPx;
  vec2 cellIdx = floor(uv * gridCount);
  vec2 cellCenter = (cellIdx + 0.5) / gridCount;
  vec2 cellUv = fract(uv * gridCount);

  vec3 sampleCol = texture2D(u_pageTex, clamp(cellCenter, 0.0, 1.0)).rgb;
  float lum = dot(sampleCol, vec3(0.299, 0.587, 0.114));
  float g = asciiGlyph(lum * 1.15, cellUv);

  vec3 termBg = vec3(0.02, 0.04, 0.05);
  vec3 tint = mix(vec3(0.15, 0.95, 0.72), sampleCol * 1.45, 0.55);
  vec3 asciiCol = mix(termBg, tint, g);
  return mix(sampleCol, asciiCol, clamp(u_intensity, 0.0, 1.0));
}

void main() {
  vec3 base = texture2D(u_pageTex, v_uv).rgb;
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec2 rel = (v_uv - u_mouse) * aspect;
  float dist = length(rel);

  float lensMask = u_fullPage > 0.5
    ? 1.0
    : 1.0 - smoothstep(u_radius - 0.012, u_radius + 0.008, dist);

  vec3 fx;
  if (u_mode < 0.5) fx = applyCRT(v_uv, rel);
  else if (u_mode < 1.5) fx = applyHalftone(v_uv);
  else fx = applyASCII(v_uv);

  vec3 col = mix(base, fx, lensMask);

  // Sleek optical lens ring border when in cursor-lens mode
  if (u_fullPage < 0.5) {
    float ring = exp(-abs(dist - u_radius) * 180.0);
    col += vec3(0.45, 0.92, 1.0) * ring * 0.9;
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  mode: 0,
  fullPage: false,
  radius: 0.23,
  intensity: 1.0,
  cellScale: 1.0,
  aberration: 1.0,
  fallback: false,
  mouse: { x: 0.5, y: 0.5 },
};

let program = null;
let locs = {};
let pageTex = null;

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function buildDashboardTexture() {
  if (!gl) return;
  const w = Math.max(800, canvas.width);
  const h = Math.max(540, canvas.height);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Rich modern dark studio page background
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0a0e1d');
  bg.addColorStop(0.5, '#12152b');
  bg.addColorStop(1, '#091522');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative glow orbs
  const orb1 = ctx.createRadialGradient(w * 0.25, h * 0.35, 10, w * 0.25, h * 0.35, w * 0.32);
  orb1.addColorStop(0, 'rgba(124, 92, 255, 0.35)');
  orb1.addColorStop(1, 'rgba(124, 92, 255, 0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, w, h);

  const orb2 = ctx.createRadialGradient(w * 0.78, h * 0.65, 10, w * 0.78, h * 0.65, w * 0.32);
  orb2.addColorStop(0, 'rgba(0, 229, 255, 0.28)');
  orb2.addColorStop(1, 'rgba(0, 229, 255, 0)');
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, w, h);

  const padX = w * 0.07;
  const topY = h * 0.14;
  const contentW = w - padX * 2;
  const s = Math.min(w / 1280, h / 760);

  // Hero card
  const heroH = h * 0.38;
  drawRoundRect(ctx, padX, topY, contentW, heroH, 26 * s);
  const heroFill = ctx.createLinearGradient(padX, topY, padX + contentW, topY + heroH);
  heroFill.addColorStop(0, '#18213e');
  heroFill.addColorStop(1, '#1e163d');
  ctx.fillStyle = heroFill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2 * s;
  ctx.stroke();

  // Vibrant artwork block on right side of hero
  const artW = contentW * 0.34;
  const artX = padX + contentW - artW - 24 * s;
  const artY = topY + 24 * s;
  const artH = heroH - 48 * s;
  drawRoundRect(ctx, artX, artY, artW, artH, 18 * s);
  const artGrad = ctx.createLinearGradient(artX, artY, artX + artW, artY + artH);
  artGrad.addColorStop(0, '#ff3d8b');
  artGrad.addColorStop(0.5, '#7c5cff');
  artGrad.addColorStop(1, '#00e5ff');
  ctx.fillStyle = artGrad;
  ctx.fill();

  // Geometric circles inside artwork
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.arc(artX + artW * 0.35, artY + artH * 0.42, artH * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 224, 102, 0.85)';
  ctx.beginPath();
  ctx.arc(artX + artW * 0.68, artY + artH * 0.58, artH * 0.18, 0, Math.PI * 2);
  ctx.fill();

  // Hero typography
  ctx.fillStyle = '#67e8f9';
  ctx.font = `700 ${Math.round(14 * s)}px Inter, system-ui, sans-serif`;
  ctx.fillText('LIVE GPU POST-PROCESS TARGET', padX + 36 * s, topY + 52 * s);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(46 * s)}px Inter, system-ui, sans-serif`;
  ctx.fillText('Selective Optical Lens', padX + 36 * s, topY + 112 * s);

  ctx.fillStyle = '#b4c2de';
  ctx.font = `400 ${Math.round(18 * s)}px Inter, system-ui, sans-serif`;
  ctx.fillText('Sweep your cursor across this UI to inspect CRT scanlines,', padX + 36 * s, topY + 152 * s);
  ctx.fillText('rotated CMYK halftone dots, and procedural ASCII glyphs.', padX + 36 * s, topY + 178 * s);

  // Pill CTA inside hero
  drawRoundRect(ctx, padX + 36 * s, topY + 206 * s, 172 * s, 44 * s, 22 * s);
  ctx.fillStyle = '#00e5ff';
  ctx.fill();
  ctx.fillStyle = '#070b16';
  ctx.font = `700 ${Math.round(15 * s)}px Inter, system-ui, sans-serif`;
  ctx.fillText('Explore Shader →', padX + 58 * s, topY + 234 * s);

  // Lower 3 dashboard cards
  const rowY = topY + heroH + 26 * s;
  const rowH = h * 0.34;
  const gap = 22 * s;
  const cardW = (contentW - gap * 2) / 3;
  const cardSpecs = [
    { label: 'CRT APERTURE', title: '480i Scanlines', stat: '60.0 Hz', accent: '#38bdf8' },
    { label: 'CMYK OFFSET', title: '4-Angle Screen', stat: '15° / 75°', accent: '#f472b6' },
    { label: 'ASCII MATRIX', title: '5×5 Bitmap Ramp', stat: '7 Levels', accent: '#34d399' },
  ];

  cardSpecs.forEach((spec, idx) => {
    const cx = padX + idx * (cardW + gap);
    drawRoundRect(ctx, cx, rowY, cardW, rowH, 22 * s);
    ctx.fillStyle = 'rgba(20, 27, 48, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5 * s;
    ctx.stroke();

    ctx.fillStyle = spec.accent;
    ctx.font = `700 ${Math.round(13 * s)}px Inter, system-ui, sans-serif`;
    ctx.fillText(spec.label, cx + 26 * s, rowY + 42 * s);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(26 * s)}px Inter, system-ui, sans-serif`;
    ctx.fillText(spec.title, cx + 26 * s, rowY + 80 * s);

    ctx.fillStyle = spec.accent;
    ctx.font = `800 ${Math.round(42 * s)}px Inter, system-ui, sans-serif`;
    ctx.fillText(spec.stat, cx + 26 * s, rowY + 146 * s);

    // Mini bar chart inside card
    for (let b = 0; b < 8; b++) {
      const bh = (24 + ((b * 19 + idx * 29) % 52)) * s;
      const bx = cx + 26 * s + b * 24 * s;
      const by = rowY + rowH - 28 * s - bh;
      ctx.fillStyle = b % 2 === 0 ? spec.accent : 'rgba(255,255,255,0.22)';
      drawRoundRect(ctx, bx, by, 14 * s, bh, 5 * s);
      ctx.fill();
    }
  });

  if (!pageTex) pageTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, pageTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
}

window.addEventListener('pointermove', (e) => {
  state.mouse.x = e.clientX / Math.max(1, window.innerWidth);
  state.mouse.y = 1.0 - e.clientY / Math.max(1, window.innerHeight);
});

document.querySelectorAll('[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.mode = Number(btn.dataset.mode);
  });
});

const fullBtn = document.getElementById('btn-fullpage');
fullBtn?.addEventListener('click', () => {
  state.fullPage = !state.fullPage;
  fullBtn.textContent = state.fullPage ? 'Lens: Full Page' : 'Lens: Cursor';
  canvas.style.cursor = state.fullPage ? 'default' : 'none';
});

if (gl) {
  try {
    program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
    gl.useProgram(program);
    createFullscreenQuad(gl, program);
    locs = {
      pageTex: gl.getUniformLocation(program, 'u_pageTex'),
      res: gl.getUniformLocation(program, 'u_res'),
      time: gl.getUniformLocation(program, 'u_time'),
      mouse: gl.getUniformLocation(program, 'u_mouse'),
      mode: gl.getUniformLocation(program, 'u_mode'),
      fullPage: gl.getUniformLocation(program, 'u_fullPage'),
      radius: gl.getUniformLocation(program, 'u_radius'),
      intensity: gl.getUniformLocation(program, 'u_intensity'),
      cellScale: gl.getUniformLocation(program, 'u_cellScale'),
      aberration: gl.getUniformLocation(program, 'u_aberration'),
    };
    resizeCanvas(canvas, 2);
    buildDashboardTexture();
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

  if (resizeCanvas(canvas, 2)) {
    buildDashboardTexture();
  }

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, pageTex);
  gl.uniform1i(locs.pageTex, 0);
  gl.uniform2f(locs.res, canvas.width, canvas.height);
  gl.uniform1f(locs.time, now * 0.001);
  gl.uniform2f(locs.mouse, state.mouse.x, state.mouse.y);
  gl.uniform1f(locs.mode, state.mode);
  gl.uniform1f(locs.fullPage, state.fullPage ? 1 : 0);
  gl.uniform1f(locs.radius, state.radius);
  gl.uniform1f(locs.intensity, state.intensity);
  gl.uniform1f(locs.cellScale, state.cellScale);
  gl.uniform1f(locs.aberration, state.aberration);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '09 · Post-Process Lens',
  badge: 'CRT / CMYK / ASCII',
  cssLimitNote: 'CSS filter() only offers preset color matrices & Gaussian blur; it cannot run barrel distortion, 4-angle CMYK halftoning, or luminance-to-ASCII glyph quantization.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'radius', label: 'Lens Radius', min: 0.08, max: 0.55, step: 0.01, value: state.radius },
    { key: 'intensity', label: 'Filter Strength', min: 0.2, max: 1.4, step: 0.05, value: state.intensity },
    { key: 'cellScale', label: 'Dot / Cell Scale', min: 0.5, max: 2.2, step: 0.05, value: state.cellScale },
    { key: 'aberration', label: 'CRT Aberration', min: 0.0, max: 2.5, step: 0.05, value: state.aberration },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
