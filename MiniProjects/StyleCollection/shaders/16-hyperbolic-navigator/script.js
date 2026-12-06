import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';
import { initShaderHud } from '../shared/shader-hud.js';

const GRID_N = 6;

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform sampler2D u_atlas;
uniform vec2 u_res;
uniform vec2 u_focus;      // cursor focus in disk space
uniform float u_magnify;
uniform float u_curvature;
uniform float u_falloff;
uniform float u_rimGlow;
uniform vec2 u_hovered;    // col, row (0..5) or -1
uniform vec2 u_selected;   // col, row (0..5)
uniform float u_time;

vec2 mapToAtlas(vec2 p) {
  // 1. Local non-Euclidean magnification lens around cursor focus
  vec2 d = p - u_focus;
  float r = length(d);
  float magFactor = 1.0 / (1.0 + u_magnify * exp(-r * r * u_falloff));
  vec2 zoomed = u_focus + d * magFactor;

  // 2. Global Poincare-disk curvature (hyperbolic radial compression near boundary)
  float rz = length(zoomed);
  float c = max(u_curvature, 0.0001);
  float clampedR = min(rz * c, 0.94);
  float hypR = 0.5 * log((1.0 + clampedR) / (1.0 - clampedR)) / c;
  vec2 warped = rz > 0.0001 ? zoomed * (hypR / rz) : zoomed;

  // Map disk [-0.62, 0.62] into atlas [0, 1]
  return warped * 0.78 + 0.5;
}

void main() {
  float minDim = min(u_res.x, u_res.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / max(minDim, 1.0) * 1.15;

  float diskR = length(p);
  float diskMask = smoothstep(0.565, 0.552, diskR);

  // Deep cosmic backdrop outside the Poincare disk
  vec3 bg = mix(vec3(0.015, 0.02, 0.042), vec3(0.035, 0.052, 0.095), exp(-diskR * 2.2));
  // Faint geodesic rings outside disk
  float ring = exp(-abs(diskR - 0.56) * 95.0);
  bg += vec3(0.24, 0.76, 1.0) * ring * 0.75 * u_rimGlow;

  if (diskMask <= 0.001) {
    gl_FragColor = vec4(bg, 1.0);
    return;
  }

  vec2 atlasUv = mapToAtlas(p);
  float inBounds = step(0.0, atlasUv.x) * step(atlasUv.x, 1.0) * step(0.0, atlasUv.y) * step(atlasUv.y, 1.0);

  // Flip Y when sampling 2D canvas atlas so row 0 is at the top
  vec2 texUv = vec2(atlasUv.x, 1.0 - atlasUv.y);
  vec3 tileCol = texture2D(u_atlas, clamp(texUv, 0.001, 0.999)).rgb * inBounds;

  // Determine cell indices & local UV inside the 6x6 grid
  vec2 gridPos = vec2(atlasUv.x, 1.0 - atlasUv.y) * 6.0;
  vec2 cellIdx = floor(gridPos);
  vec2 cellUv = fract(gridPos);

  float borderDist = min(min(cellUv.x, 1.0 - cellUv.x), min(cellUv.y, 1.0 - cellUv.y));
  float borderLine = 1.0 - smoothstep(0.018, 0.042, borderDist);

  // Highlight hovered tile
  float isHov = step(abs(cellIdx.x - u_hovered.x), 0.1) * step(abs(cellIdx.y - u_hovered.y), 0.1) * inBounds;
  float isSel = step(abs(cellIdx.x - u_selected.x), 0.1) * step(abs(cellIdx.y - u_selected.y), 0.1) * inBounds;

  tileCol += vec3(0.32, 0.85, 1.0) * borderLine * isHov * 0.95;
  tileCol += vec3(0.12, 0.28, 0.42) * isHov * 0.25;

  float pulse = 0.7 + 0.3 * sin(u_time * 4.0);
  tileCol += vec3(1.0, 0.76, 0.28) * borderLine * isSel * 1.15 * pulse;

  // Subtle curved glass shading over the Poincare disk
  float rimShade = smoothstep(0.36, 0.56, diskR);
  tileCol = mix(tileCol, tileCol * 0.62 + vec3(0.05, 0.14, 0.26), rimShade * 0.55);

  vec3 color = mix(bg, tileCol, diskMask);
  color += vec3(0.28, 0.82, 1.0) * ring * 0.9 * u_rimGlow;

  gl_FragColor = vec4(color, 1.0);
}
`;

// Build 36 curated archive tile records
const CATEGORIES = ['OPTICS', 'GEOMETRY', 'ACOUSTICS', 'TOPOLOGY', 'PHOTONICS', 'KINETICS'];
const TITLES = [
  'Mobius Shift', 'Poincare Arc', 'Geodesic Net', 'Hyper-Lattice', 'Disk Horizon', 'Conformal Map',
  'Chromatic Fold', 'Radial Focus', 'Metric Tensor', 'Curved Atlas', 'Iso-Contour', 'Lens Matrix',
  'Phase Prism', 'Harmonic Node', 'Poincare Geodesic', 'Tiling Group', 'Saddle Field', 'Ray Bundle',
  'Aperture Ring', 'Null Surface', 'Tessellation', 'Klein Model', 'Focal Plane', 'Wave Caustic',
  'Dual Graph', 'Orbit Trap', 'Tangent Cone', 'Riemann Sheet', 'Spectral Band', 'Vector Flow',
  'Zeta Horizon', 'Mirror Group', 'Spherical Cap', 'Shear Tensor', 'Boundary Arc', 'Zero Reflow',
];

const TILES = Array.from({ length: GRID_N * GRID_N }, (_, i) => {
  const col = i % GRID_N;
  const row = Math.floor(i / GRID_N);
  const rowLetter = String.fromCharCode(65 + row);
  const code = `${rowLetter}-0${col + 1}`;
  const hue = (col * 44 + row * 38 + 190) % 360;
  return {
    index: i,
    col,
    row,
    code,
    cat: CATEGORIES[(col + row * 2) % CATEGORIES.length],
    title: TITLES[i],
    hue,
    desc: `Archive node ${code} positioned at non-Euclidean coordinate (${col + 1}, ${row + 1}). Hyperbolic magnification expands local resolution seamlessly without altering DOM layout.`,
  };
});

// Populate CSS fallback grid
const fallbackGrid = document.getElementById('fallback-grid');
const codeEl = document.getElementById('hi-code');
const catEl = document.getElementById('hi-cat');
const titleEl = document.getElementById('hi-title');
const descEl = document.getElementById('hi-desc');
const cellEl = document.getElementById('hi-cell');
const metricEl = document.getElementById('hi-metric');

const state = {
  magnify: 1.45,
  curvature: 0.72,
  falloff: 4.2,
  rimGlow: 0.85,
  fallback: false,
  focus: { x: 0, y: 0, tx: 0, ty: 0 },
  hovered: { col: -1, row: -1 },
  selected: { col: 2, row: 2 },
};

function updateInspector(tile) {
  if (!tile) return;
  if (codeEl) codeEl.textContent = tile.code;
  if (catEl) catEl.textContent = tile.cat;
  if (titleEl) titleEl.textContent = tile.title;
  if (descEl) descEl.textContent = tile.desc;
  if (cellEl) cellEl.textContent = `Col ${tile.col + 1} / Row ${tile.row + 1}`;
  if (metricEl) metricEl.textContent = `k=${state.curvature.toFixed(2)} z=${state.magnify.toFixed(2)}`;
}

TILES.forEach((tile) => {
  if (!fallbackGrid) return;
  const div = document.createElement('button');
  div.type = 'button';
  div.className = 'fb-tile';
  div.style.background = `linear-gradient(145deg, hsla(${tile.hue}, 58%, 22%, 0.92), rgba(10, 14, 24, 0.94))`;
  div.innerHTML = `<span>${tile.code}</span><strong>${tile.title}</strong>`;
  div.addEventListener('click', () => {
    state.selected = { col: tile.col, row: tile.row };
    updateInspector(tile);
  });
  fallbackGrid.appendChild(div);
});

updateInspector(TILES[state.selected.row * GRID_N + state.selected.col]);

// Exact CPU twin of GLSL mapToAtlas(p) so hover & click match the curved tiles pixel-for-pixel
function clientToDisk(clientX, clientY) {
  const w = Math.max(window.innerWidth, 1);
  const h = Math.max(window.innerHeight, 1);
  const minDim = Math.min(w, h);
  const gx = clientX;
  const gy = h - clientY; // gl_FragCoord.y is bottom-up
  return {
    x: ((gx - 0.5 * w) / minDim) * 1.15,
    y: ((gy - 0.5 * h) / minDim) * 1.15,
  };
}

function mapToAtlasCpu(px, py) {
  const dx = px - state.focus.x;
  const dy = py - state.focus.y;
  const r = Math.hypot(dx, dy);
  const magFactor = 1.0 / (1.0 + state.magnify * Math.exp(-r * r * state.falloff));
  const zx = state.focus.x + dx * magFactor;
  const zy = state.focus.y + dy * magFactor;

  const rz = Math.hypot(zx, zy);
  const c = Math.max(state.curvature, 0.0001);
  const clampedR = Math.min(rz * c, 0.94);
  const hypR = (0.5 * Math.log((1 + clampedR) / (1 - clampedR))) / c;
  const scale = rz > 0.0001 ? hypR / rz : 1.0;
  const wx = zx * scale;
  const wy = zy * scale;

  return {
    u: wx * 0.78 + 0.5,
    v: wy * 0.78 + 0.5,
  };
}

function hitTestTile(clientX, clientY) {
  const p = clientToDisk(clientX, clientY);
  if (Math.hypot(p.x, p.y) > 0.56) return null;
  const { u, v } = mapToAtlasCpu(p.x, p.y);
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const col = Math.min(GRID_N - 1, Math.max(0, Math.floor(u * GRID_N)));
  const row = Math.min(GRID_N - 1, Math.max(0, Math.floor((1 - v) * GRID_N)));
  return TILES[row * GRID_N + col];
}

const canvas = document.getElementById('hyp-canvas');

canvas.addEventListener('pointermove', (e) => {
  const p = clientToDisk(e.clientX, e.clientY);
  const rad = Math.hypot(p.x, p.y);
  const clampR = Math.min(rad, 0.44);
  const s = rad > 0.0001 ? clampR / rad : 0;
  state.focus.tx = p.x * s;
  state.focus.ty = p.y * s;

  const tile = hitTestTile(e.clientX, e.clientY);
  if (tile) {
    state.hovered = { col: tile.col, row: tile.row };
  } else {
    state.hovered = { col: -1, row: -1 };
  }
});

canvas.addEventListener('click', (e) => {
  const tile = hitTestTile(e.clientX, e.clientY);
  if (tile) {
    state.selected = { col: tile.col, row: tile.row };
    updateInspector(tile);
  }
});

document.getElementById('btn-reset-focus')?.addEventListener('click', () => {
  state.focus.tx = 0;
  state.focus.ty = 0;
});

document.getElementById('btn-random-tile')?.addEventListener('click', () => {
  const tile = TILES[Math.floor(Math.random() * TILES.length)];
  state.selected = { col: tile.col, row: tile.row };
  // Gently shift focus toward that tile's neighborhood
  const u = (tile.col + 0.5) / GRID_N;
  const v = 1 - (tile.row + 0.5) / GRID_N;
  state.focus.tx = (u - 0.5) * 0.72;
  state.focus.ty = (v - 0.5) * 0.72;
  updateInspector(tile);
});

initShaderHud({
  title: 'Hyperbolic Navigator',
  badge: 'Poincare Disk',
  cssLimitNote: 'CSS layout and 2D transforms are strictly affine/Euclidean and cannot warp a 36-tile viewport through a continuous Poincare-disk hyperbolic metric without DOM reflow.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'magnify', label: 'Hyperbolic Zoom', min: 0.0, max: 2.8, step: 0.05, value: state.magnify },
    { key: 'curvature', label: 'Poincare Curvature', min: 0.0, max: 1.35, step: 0.03, value: state.curvature },
    { key: 'falloff', label: 'Lens Falloff', min: 1.5, max: 9.0, step: 0.15, value: state.falloff },
    { key: 'rimGlow', label: 'Disk Rim Glow', min: 0.0, max: 1.8, step: 0.05, value: state.rimGlow },
  ],
  onUniformChange(key, val) {
    state[key] = val;
    const selTile = TILES[state.selected.row * GRID_N + state.selected.col];
    updateInspector(selTile);
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

function buildAtlasCanvas() {
  const SIZE = 1536;
  const cell = SIZE / GRID_N;
  const off = document.createElement('canvas');
  off.width = SIZE;
  off.height = SIZE;
  const ctx = off.getContext('2d');

  ctx.fillStyle = '#060912';
  ctx.fillRect(0, 0, SIZE, SIZE);

  TILES.forEach((tile) => {
    const x = tile.col * cell;
    const y = tile.row * cell;
    const pad = 10;
    const w = cell - pad * 2;
    const h = cell - pad * 2;

    const grad = ctx.createLinearGradient(x + pad, y + pad, x + pad + w, y + pad + h);
    grad.addColorStop(0, `hsl(${tile.hue}, 56%, 22%)`);
    grad.addColorStop(1, `hsl(${(tile.hue + 40) % 360}, 44%, 10%)`);

    ctx.fillStyle = grad;
    ctx.strokeStyle = `hsla(${tile.hue}, 82%, 68%, 0.42)`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x + pad, y + pad, w, h, 18);
    ctx.fill();
    ctx.stroke();

    // Generative geometric motif unique to each tile
    const cx = x + cell * 0.5;
    const cy = y + cell * 0.47;
    ctx.save();
    ctx.strokeStyle = `hsla(${tile.hue}, 95%, 76%, 0.72)`;
    ctx.lineWidth = 2.5;
    const motif = tile.index % 4;
    if (motif === 0) {
      for (let r = 18; r <= 54; r += 18) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (motif === 1) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 40, 0, Math.PI * 2);
      ctx.stroke();
    } else if (motif === 2) {
      for (let s = 26; s <= 76; s += 25) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((s * 0.02) + tile.index * 0.2);
        ctx.strokeRect(-s * 0.5, -s * 0.5, s, s);
        ctx.restore();
      }
    } else {
      ctx.beginPath();
      for (let t = 0; t <= 48; t++) {
        const a = (t / 48) * Math.PI * 2;
        const rad = 34 + 16 * Math.cos(3 * a + tile.col);
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();

    // Tile code top-left
    ctx.fillStyle = `hsl(${tile.hue}, 92%, 78%)`;
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillText(tile.code, x + pad + 16, y + pad + 32);

    // Category top-right
    ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(tile.cat, x + pad + w - 16, y + pad + 30);
    ctx.textAlign = 'left';

    // Title bottom-left
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 20px Inter, -apple-system, sans-serif';
    ctx.fillText(tile.title, x + pad + 16, y + pad + h - 20);
  });

  return off;
}

const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

if (!gl) {
  document.body.classList.add('css-fallback');
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
  createFullscreenQuad(gl, program);
  gl.useProgram(program);

  const atlasCanvas = buildAtlasCanvas();
  const atlasTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);

  const locs = {
    atlas: gl.getUniformLocation(program, 'u_atlas'),
    res: gl.getUniformLocation(program, 'u_res'),
    focus: gl.getUniformLocation(program, 'u_focus'),
    magnify: gl.getUniformLocation(program, 'u_magnify'),
    curvature: gl.getUniformLocation(program, 'u_curvature'),
    falloff: gl.getUniformLocation(program, 'u_falloff'),
    rimGlow: gl.getUniformLocation(program, 'u_rimGlow'),
    hovered: gl.getUniformLocation(program, 'u_hovered'),
    selected: gl.getUniformLocation(program, 'u_selected'),
    time: gl.getUniformLocation(program, 'u_time'),
  };

  function render(ms) {
    requestAnimationFrame(render);
    if (state.fallback) return;

    resizeCanvas(canvas, 2);
    gl.viewport(0, 0, canvas.width, canvas.height);

    state.focus.x += (state.focus.tx - state.focus.x) * 0.14;
    state.focus.y += (state.focus.ty - state.focus.y) * 0.14;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.uniform1i(locs.atlas, 0);
    gl.uniform2f(locs.res, canvas.width, canvas.height);
    gl.uniform2f(locs.focus, state.focus.x, state.focus.y);
    gl.uniform1f(locs.magnify, state.magnify);
    gl.uniform1f(locs.curvature, state.curvature);
    gl.uniform1f(locs.falloff, state.falloff);
    gl.uniform1f(locs.rimGlow, state.rimGlow);
    gl.uniform2f(locs.hovered, state.hovered.col, state.hovered.row);
    gl.uniform2f(locs.selected, state.selected.col, state.selected.row);
    gl.uniform1f(locs.time, ms * 0.001);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  requestAnimationFrame(render);
}
