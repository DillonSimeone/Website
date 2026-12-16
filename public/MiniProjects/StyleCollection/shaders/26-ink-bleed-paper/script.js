import { initShaderHud } from '../shared/shader-hud.js';
import {
  FULLSCREEN_VERT,
  createProgram,
  createFullscreenQuad,
  resizeCanvas,
} from '../shared/webgl-utils.js';

const FRAGMENT_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform float u_paperGrain;
uniform float u_bleedFeathers;
uniform float u_pigmentEdge;
uniform float u_inkPalette;
uniform vec4 u_drops[8]; // xy = uv, z = radius, w = opacity

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.07 + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = v_uv;
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 p = uv * aspect;

  // Cold-press cotton rag paper fibers
  float fibers = fbm(p * 32.0) * 0.65 + noise(p * 110.0) * 0.35;
  vec3 paper = mix(vec3(0.92, 0.88, 0.81), vec3(0.97, 0.94, 0.89), fibers);
  paper -= (1.0 - fibers) * 0.055 * u_paperGrain;

  // Pigment color presets
  vec3 inkLight = vec3(0.24, 0.35, 0.58);
  vec3 inkDark = vec3(0.08, 0.13, 0.28);
  if (u_inkPalette > 1.5) {
    inkLight = vec3(0.18, 0.46, 0.38);
    inkDark = vec3(0.06, 0.24, 0.19);
  } else if (u_inkPalette > 0.5) {
    inkLight = vec3(0.78, 0.26, 0.20);
    inkDark = vec3(0.45, 0.09, 0.08);
  }

  // Capillary wicking warp field
  float wick = (fbm(p * 9.5) - 0.5) * 0.14 * u_bleedFeathers;
  float microWick = (fbm(p * 26.0 + vec2(wick * 4.0)) - 0.5) * 0.05 * u_bleedFeathers;

  vec3 col = paper;

  for (int i = 0; i < 8; i++) {
    vec4 drop = u_drops[i];
    if (drop.w <= 0.001) continue;

    float d = length((uv - drop.xy) * aspect);
    float distorted = d + wick + microWick;

    // Soft interior watercolor wash
    float wash = 1.0 - smoothstep(drop.z * 0.72, drop.z * 1.05, distorted);

    // Coffee-ring pigment pooling right at drying boundary
    float ring = smoothstep(drop.z * 0.78, drop.z * 0.94, distorted)
               * (1.0 - smoothstep(drop.z * 0.94, drop.z * 1.06, distorted));

    float density = clamp(wash * 0.52 + ring * 0.65 * u_pigmentEdge, 0.0, 1.0) * drop.w;
    vec3 pig = mix(inkLight, inkDark, clamp(ring * 1.2 + (1.0 - fibers) * 0.45, 0.0, 1.0));

    // Multiplicative watercolor pigment blend on rag paper
    col = mix(col, col * mix(vec3(1.0), pig, 0.85), density * 0.72);
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const cardEls = Array.from(document.querySelectorAll('.folio-card'));
const inkBtns = Array.from(document.querySelectorAll('[data-ink]'));
const clearBtn = document.getElementById('clear-ink');

const MAX_DROPS = 8;
const drops = Array.from({ length: MAX_DROPS }, () => ({ x: 0.5, y: 0.5, r: 0, maxR: 0.22, alpha: 0 }));
let dropCursor = 0;

const state = {
  paperGrain: 1.05,
  bleedFeathers: 1.15,
  pigmentEdge: 1.2,
  inkPalette: 0.0,
  fallback: false,
};

function spawnDrop(nx, ny, maxR = 0.2) {
  drops[dropCursor] = { x: nx, y: ny, r: 0.015, maxR, alpha: 1.0 };
  dropCursor = (dropCursor + 1) % MAX_DROPS;
}

// Seed two gentle ambient ink blooms so the page opens with rich texture
spawnDrop(0.24, 0.36, 0.17);
spawnDrop(0.76, 0.44, 0.19);

inkBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    inkBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.inkPalette = Number(btn.dataset.ink) || 0;
  });
});

clearBtn.addEventListener('click', () => {
  for (let i = 0; i < MAX_DROPS; i++) {
    drops[i].alpha = 0;
  }
});

cardEls.forEach((card) => {
  card.addEventListener('pointerenter', (e) => {
    spawnDrop(
      e.clientX / Math.max(window.innerWidth, 1),
      1.0 - e.clientY / Math.max(window.innerHeight, 1),
      0.16
    );
  });
  card.addEventListener('click', (e) => {
    spawnDrop(
      e.clientX / Math.max(window.innerWidth, 1),
      1.0 - e.clientY / Math.max(window.innerHeight, 1),
      0.26
    );
  });
});

initShaderHud({
  title: 'Ink-Bleed Editorial Paper',
  badge: 'Capillary FBM',
  cssLimitNote:
    'CSS radial gradients produce smooth circles and cannot wick pigment into multi-octave paper fibers or form concentrated coffee-ring watercolor edges.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'paperGrain', label: 'Cotton Fiber Grain', min: 0.2, max: 2.0, step: 0.05, value: state.paperGrain },
    { key: 'bleedFeathers', label: 'Capillary Feathering', min: 0.2, max: 2.2, step: 0.05, value: state.bleedFeathers },
    { key: 'pigmentEdge', label: 'Coffee-Ring Edge', min: 0.0, max: 2.2, step: 0.05, value: state.pigmentEdge },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(flag) {
    state.fallback = flag;
  },
});

if (!gl) {
  document.body.classList.add('css-fallback');
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAGMENT_SRC);
  createFullscreenQuad(gl, program);
  gl.useProgram(program);

  const locs = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    paperGrain: gl.getUniformLocation(program, 'u_paperGrain'),
    bleedFeathers: gl.getUniformLocation(program, 'u_bleedFeathers'),
    pigmentEdge: gl.getUniformLocation(program, 'u_pigmentEdge'),
    inkPalette: gl.getUniformLocation(program, 'u_inkPalette'),
    drops: gl.getUniformLocation(program, 'u_drops'),
  };

  const dropData = new Float32Array(MAX_DROPS * 4);
  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTs) * 0.001, 0.05);
    lastTs = now;

    for (let i = 0; i < MAX_DROPS; i++) {
      const d = drops[i];
      if (d.alpha > 0.001) {
        d.r += (d.maxR - d.r) * Math.min(1, dt * 2.4);
      }
      dropData[i * 4 + 0] = d.x;
      dropData[i * 4 + 1] = d.y;
      dropData[i * 4 + 2] = d.r;
      dropData[i * 4 + 3] = d.alpha;
    }

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform1f(locs.paperGrain, state.paperGrain);
      gl.uniform1f(locs.bleedFeathers, state.bleedFeathers);
      gl.uniform1f(locs.pigmentEdge, state.pigmentEdge);
      gl.uniform1f(locs.inkPalette, state.inkPalette);
      gl.uniform4fv(locs.drops, dropData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
