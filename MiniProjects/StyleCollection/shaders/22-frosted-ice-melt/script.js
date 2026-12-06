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
uniform float u_frostDensity;
uniform float u_crystalScale;
uniform float u_meniscusGlow;
uniform float u_meltRadius;
uniform vec3 u_trail[12]; // xy = uv, z = heat [0..1]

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

// Dendritic frost crystal FBM
float frostFbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * abs(noise(p) * 2.0 - 1.0);
    p = rot * p * 2.15 + vec2(4.2, 1.7);
    a *= 0.52;
  }
  return v;
}

void main() {
  vec2 uv = v_uv;
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);

  // Accumulate warm cursor melt trail
  float heat = 0.0;
  for (int i = 0; i < 12; i++) {
    vec3 pt = u_trail[i];
    if (pt.z > 0.001) {
      float d = length((uv - pt.xy) * aspect) / max(u_meltRadius, 0.04);
      heat = max(heat, exp(-d * d * 2.2) * pt.z);
    }
  }

  // Edge frost naturally thicker near window perimeter
  vec2 edgeDist = min(uv, 1.0 - uv);
  float borderFrost = 1.0 - smoothstep(0.0, 0.34, min(edgeDist.x, edgeDist.y));

  // Procedural ice crystal lattice
  vec2 cUv = uv * aspect * u_crystalScale;
  float c1 = frostFbm(cUv);
  float c2 = frostFbm(cUv * 2.3 + vec2(c1 * 1.4));
  float crystal = clamp(c1 * 0.65 + c2 * 0.55, 0.0, 1.0);

  // Frost coverage field reduced by heat
  float rawFrost = (0.48 + borderFrost * 0.48) * u_frostDensity + crystal * 0.35 - heat * 1.35;
  float frostMask = smoothstep(0.18, 0.56, rawFrost);

  // Glistening wet meniscus rim right at the melt boundary
  float meniscus = smoothstep(0.06, 0.24, rawFrost) * (1.0 - smoothstep(0.24, 0.42, rawFrost));
  meniscus *= smoothstep(0.08, 0.35, heat);

  // Specular ice facets
  float sparkle = pow(noise(cUv * 7.5 + vec2(sin(u_time * 0.3) * 0.2)), 9.0) * frostMask;

  vec3 iceCol = mix(vec3(0.76, 0.90, 0.99), vec3(0.96, 0.99, 1.0), crystal);
  iceCol += vec3(1.0) * sparkle * 0.85;

  // Wet meniscus catches bright specular light
  vec3 rimCol = vec3(0.84, 0.96, 1.0) * (1.1 + 0.5 * u_meniscusGlow);

  vec3 outCol = mix(rimCol, iceCol, frostMask);
  float alpha = clamp(frostMask * 0.72 + meniscus * 0.42 * u_meniscusGlow, 0.0, 0.86);

  gl_FragColor = vec4(outCol, alpha);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
const refreezeBtn = document.getElementById('refreeze-btn');
const defrostBtn = document.getElementById('defrost-btn');

const TRAIL_LEN = 12;
const trail = Array.from({ length: TRAIL_LEN }, () => ({ x: -1, y: -1, heat: 0 }));
let trailIdx = 0;

const state = {
  frostDensity: 1.05,
  crystalScale: 6.5,
  meniscusGlow: 1.15,
  meltRadius: 0.16,
  refreezeRate: 0.28,
  fallback: false,
};

function addHeat(nx, ny, amount = 1.0) {
  trail[trailIdx] = { x: nx, y: ny, heat: amount };
  trailIdx = (trailIdx + 1) % TRAIL_LEN;
}

let lastDrop = 0;
window.addEventListener('pointermove', (e) => {
  const now = performance.now();
  const nx = e.clientX / Math.max(window.innerWidth, 1);
  const ny = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  if (now - lastDrop > 32) {
    addHeat(nx, ny, 1.0);
    lastDrop = now;
  } else {
    const prev = (trailIdx + TRAIL_LEN - 1) % TRAIL_LEN;
    trail[prev].x = nx;
    trail[prev].y = ny;
    trail[prev].heat = Math.min(1.15, trail[prev].heat + 0.12);
  }
});

refreezeBtn.addEventListener('click', () => {
  for (let i = 0; i < TRAIL_LEN; i++) {
    trail[i].heat = 0;
  }
});

defrostBtn.addEventListener('click', () => {
  for (let i = 0; i < TRAIL_LEN; i++) {
    const t = i / (TRAIL_LEN - 1);
    trail[i] = {
      x: 0.18 + t * 0.64,
      y: 0.5 + Math.sin(t * Math.PI * 2.0) * 0.14,
      heat: 1.15,
    };
  }
});

initShaderHud({
  title: 'Frosted Ice Melt',
  badge: 'Frost + Meniscus',
  cssLimitNote:
    'CSS backdrop-filter applies a static uniform blur and cannot grow dendritic ice crystals or render a glistening wet meniscus rim as cursor heat melts the frost.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'frostDensity', label: 'Frost Thickness', min: 0.4, max: 1.6, step: 0.05, value: state.frostDensity },
    { key: 'crystalScale', label: 'Crystal Scale', min: 3.0, max: 12.0, step: 0.5, value: state.crystalScale },
    { key: 'meltRadius', label: 'Melt Radius', min: 0.08, max: 0.3, step: 0.01, value: state.meltRadius },
    { key: 'refreezeRate', label: 'Refreeze Speed', min: 0.05, max: 0.8, step: 0.05, value: state.refreezeRate },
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
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const locs = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    frostDensity: gl.getUniformLocation(program, 'u_frostDensity'),
    crystalScale: gl.getUniformLocation(program, 'u_crystalScale'),
    meniscusGlow: gl.getUniformLocation(program, 'u_meniscusGlow'),
    meltRadius: gl.getUniformLocation(program, 'u_meltRadius'),
    trail: gl.getUniformLocation(program, 'u_trail'),
  };

  const trailData = new Float32Array(TRAIL_LEN * 3);
  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTs) * 0.001, 0.05);
    lastTs = now;

    for (let i = 0; i < TRAIL_LEN; i++) {
      trail[i].heat = Math.max(0, trail[i].heat - dt * state.refreezeRate);
      trailData[i * 3 + 0] = trail[i].x;
      trailData[i * 3 + 1] = trail[i].y;
      trailData[i * 3 + 2] = trail[i].heat;
    }

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform1f(locs.frostDensity, state.frostDensity);
      gl.uniform1f(locs.crystalScale, state.crystalScale);
      gl.uniform1f(locs.meniscusGlow, state.meniscusGlow);
      gl.uniform1f(locs.meltRadius, state.meltRadius);
      gl.uniform3fv(locs.trail, trailData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
