import { FULLSCREEN_VERT, createProgram, resizeCanvas } from '../shared/webgl-utils.js';
import { initShaderHud } from '../shared/shader-hud.js';

const SIM_FRAG = `
precision highp float;

varying vec2 v_uv;

uniform sampler2D u_state;
uniform vec2 u_texel;
uniform float u_rule;     // 0.0 = Conway, 1.0 = Brian's Brain
uniform float u_time;
uniform vec4 u_seed;      // xy = uv, z = radius, w = active
uniform float u_action;   // 0 = step, 1 = clear, 2 = random soup

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  if (u_action > 0.5 && u_action < 1.5) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  if (u_action > 1.5) {
    float r = hash12(floor(v_uv / u_texel) + u_time * 13.7);
    float alive = step(0.74, r);
    gl_FragColor = vec4(alive, alive * 0.8, 0.0, 1.0);
    return;
  }

  vec4 cur = texture2D(u_state, v_uv);
  float cState = cur.r;
  float trail = cur.g;

  float neighbors = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) continue;
      vec2 nuv = fract(v_uv + vec2(float(dx), float(dy)) * u_texel);
      float nr = texture2D(u_state, nuv).r;
      neighbors += step(0.75, nr);
    }
  }

  float nextState = 0.0;
  if (u_rule < 0.5) {
    // Conway's Game of Life (B3/S23)
    if (cState > 0.75) {
      nextState = (neighbors > 1.5 && neighbors < 3.5) ? 1.0 : 0.0;
    } else {
      nextState = (neighbors > 2.5 && neighbors < 3.5) ? 1.0 : 0.0;
    }
  } else {
    // Brian's Brain (3-state: 1.0 firing, 0.5 dying, 0.0 dead)
    if (cState > 0.75) {
      nextState = 0.5;
    } else if (cState > 0.25) {
      nextState = 0.0;
    } else {
      nextState = (neighbors > 1.5 && neighbors < 2.5) ? 1.0 : 0.0;
    }
  }

  // Cursor / button seed injection
  if (u_seed.w > 0.5) {
    float d = length(v_uv - u_seed.xy);
    if (d < u_seed.z) {
      float rnd = hash12(floor(v_uv / u_texel) + u_time * 31.1);
      if (rnd > 0.42) {
        nextState = 1.0;
      }
    }
  }

  float nextTrail = max(trail * 0.88, nextState > 0.75 ? 1.0 : (nextState > 0.25 ? 0.55 : 0.0));
  gl_FragColor = vec4(nextState, nextTrail, 0.0, 1.0);
}
`;

const DISPLAY_FRAG = `
precision highp float;

varying vec2 v_uv;

uniform sampler2D u_state;
uniform vec2 u_res;
uniform vec2 u_gridSize;
uniform float u_rule;
uniform float u_glow;
uniform float u_cellGrid;
// Up to 6 DOM surfaces: xy = center (0..1), zw = half-size (0..1)
uniform vec4 u_surfaces[6];

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  float mask = 0.0;
  for (int i = 0; i < 6; i++) {
    vec2 hs = u_surfaces[i].zw;
    if (hs.x > 0.0005) {
      float d = sdBox(v_uv - u_surfaces[i].xy, hs);
      mask = max(mask, smoothstep(0.002, -0.002, d));
    }
  }

  if (mask <= 0.001) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec4 cell = texture2D(u_state, v_uv);
  float alive = step(0.75, cell.r);
  float dying = step(0.25, cell.r) * (1.0 - alive);
  float trail = cell.g;

  // Sub-cell LED pixel grid lines
  vec2 sub = fract(v_uv * u_gridSize);
  float pxMask = smoothstep(0.06, 0.18, sub.x) * smoothstep(0.06, 0.18, sub.y)
               * smoothstep(0.06, 0.18, 1.0 - sub.x) * smoothstep(0.06, 0.18, 1.0 - sub.y);
  float matrixFactor = mix(1.0, pxMask, u_cellGrid);

  vec3 aliveCol = u_rule < 0.5 ? vec3(0.24, 0.96, 0.68) : vec3(0.35, 0.88, 1.0);
  vec3 dyingCol = vec3(0.55, 0.32, 1.0);
  vec3 trailCol = u_rule < 0.5 ? vec3(0.06, 0.38, 0.42) : vec3(0.16, 0.24, 0.62);

  vec3 col = vec3(0.02, 0.04, 0.07);
  col += trailCol * trail * 0.9 * u_glow;
  col += dyingCol * dying * 1.15 * u_glow;
  col += aliveCol * alive * 1.35 * u_glow;
  col *= (0.45 + 0.55 * matrixFactor);

  float alpha = clamp((0.35 + trail * 0.65 + alive * 0.45) * mask, 0.0, 0.96);
  gl_FragColor = vec4(col * mask, alpha);
}
`;

const canvas = document.getElementById('ca-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });

const state = {
  stepRate: 18,
  brush: 0.018,
  glow: 1.25,
  cellGrid: 0.65,
  rule: 0, // 0 = Conway, 1 = Brian's Brain
  fallback: false,
  pendingAction: 2, // start with random soup
  seedQueue: [],
};

const btnConway = document.getElementById('btn-conway');
const btnBrian = document.getElementById('btn-brian');

btnConway?.addEventListener('click', () => {
  state.rule = 0;
  btnConway.classList.add('is-active');
  btnBrian?.classList.remove('is-active');
});

btnBrian?.addEventListener('click', () => {
  state.rule = 1;
  btnBrian.classList.add('is-active');
  btnConway?.classList.remove('is-active');
});

document.getElementById('btn-soup')?.addEventListener('click', () => {
  state.pendingAction = 2;
});

document.getElementById('btn-clear')?.addEventListener('click', () => {
  state.pendingAction = 1;
});

function queueSeedAtClient(clientX, clientY, radiusScale = 1.0) {
  const x = clientX / Math.max(window.innerWidth, 1);
  const y = 1.0 - clientY / Math.max(window.innerHeight, 1);
  state.seedQueue.push({ x, y, r: state.brush * radiusScale });
}

window.addEventListener('pointermove', (e) => {
  if (e.target.closest('.shud-root, .shud-back-pill')) return;
  queueSeedAtClient(e.clientX, e.clientY, 1.0);
});

window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.shud-root, .shud-back-pill')) return;
  queueSeedAtClient(e.clientX, e.clientY, 2.2);
});

document.querySelectorAll('[data-seed-burst]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const card = btn.closest('.ca-card');
    const banner = card?.querySelector('[data-ca-surface]');
    if (!banner) return;
    const r = banner.getBoundingClientRect();
    queueSeedAtClient(r.left + r.width * 0.5, r.top + r.height * 0.5, 2.8);
  });
});

initShaderHud({
  title: 'Cellular Automata UI',
  badge: 'FBO Life',
  cssLimitNote: 'CSS cannot evaluate parallel 2D Moore-neighborhood cellular automata state transitions in ping-pong GPU textures masked live to UI surfaces.',
  fragmentSource: `${SIM_FRAG}\n\n// --- Surface Display Pass ---\n${DISPLAY_FRAG}`,
  uniforms: [
    { key: 'stepRate', label: 'Sim Steps / Sec', min: 4, max: 45, step: 1, value: state.stepRate },
    { key: 'brush', label: 'Seed Brush', min: 0.008, max: 0.045, step: 0.002, value: state.brush },
    { key: 'glow', label: 'Phosphor Glow', min: 0.4, max: 2.2, step: 0.05, value: state.glow },
    { key: 'cellGrid', label: 'LED Matrix', min: 0.0, max: 1.0, step: 0.05, value: state.cellGrid },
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
  const SIM_W = 240;
  const SIM_H = 140;

  const simProgram = createProgram(gl, FULLSCREEN_VERT, SIM_FRAG);
  const dispProgram = createProgram(gl, FULLSCREEN_VERT, DISPLAY_FRAG);

  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  function bindQuad(prog) {
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  function makeFbo() {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SIM_W, SIM_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo };
  }

  let readFbo = makeFbo();
  let writeFbo = makeFbo();

  const simLocs = {
    state: gl.getUniformLocation(simProgram, 'u_state'),
    texel: gl.getUniformLocation(simProgram, 'u_texel'),
    rule: gl.getUniformLocation(simProgram, 'u_rule'),
    time: gl.getUniformLocation(simProgram, 'u_time'),
    seed: gl.getUniformLocation(simProgram, 'u_seed'),
    action: gl.getUniformLocation(simProgram, 'u_action'),
  };

  const dispLocs = {
    state: gl.getUniformLocation(dispProgram, 'u_state'),
    res: gl.getUniformLocation(dispProgram, 'u_res'),
    gridSize: gl.getUniformLocation(dispProgram, 'u_gridSize'),
    rule: gl.getUniformLocation(dispProgram, 'u_rule'),
    glow: gl.getUniformLocation(dispProgram, 'u_glow'),
    cellGrid: gl.getUniformLocation(dispProgram, 'u_cellGrid'),
    surfaces: gl.getUniformLocation(dispProgram, 'u_surfaces[0]'),
  };

  const surfaceEls = Array.from(document.querySelectorAll('[data-ca-surface]')).slice(0, 6);
  const surfaceData = new Float32Array(6 * 4);

  function syncSurfaces() {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    for (let i = 0; i < 6; i++) {
      const el = surfaceEls[i];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      surfaceData[i * 4 + 0] = (r.left + r.width * 0.5) / w;
      surfaceData[i * 4 + 1] = 1.0 - (r.top + r.height * 0.5) / h;
      surfaceData[i * 4 + 2] = (r.width * 0.5) / w;
      surfaceData[i * 4 + 3] = (r.height * 0.5) / h;
    }
  }

  function stepSim(nowSec, actionCode, seedObj) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeFbo.fbo);
    gl.viewport(0, 0, SIM_W, SIM_H);
    gl.disable(gl.BLEND);
    gl.useProgram(simProgram);
    bindQuad(simProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readFbo.tex);
    gl.uniform1i(simLocs.state, 0);
    gl.uniform2f(simLocs.texel, 1 / SIM_W, 1 / SIM_H);
    gl.uniform1f(simLocs.rule, state.rule);
    gl.uniform1f(simLocs.time, nowSec);
    gl.uniform1f(simLocs.action, actionCode);
    if (seedObj) {
      gl.uniform4f(simLocs.seed, seedObj.x, seedObj.y, seedObj.r, 1.0);
    } else {
      gl.uniform4f(simLocs.seed, 0, 0, 0.01, 0.0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    const tmp = readFbo;
    readFbo = writeFbo;
    writeFbo = tmp;
  }

  let lastStepMs = 0;

  function render(now) {
    requestAnimationFrame(render);
    if (state.fallback) return;

    const nowSec = now * 0.001;
    const stepInterval = 1000 / Math.max(1, state.stepRate);

    if (state.pendingAction > 0) {
      stepSim(nowSec, state.pendingAction, null);
      state.pendingAction = 0;
      lastStepMs = now;
    } else if (now - lastStepMs >= stepInterval || state.seedQueue.length > 0) {
      const seedObj = state.seedQueue.length > 0 ? state.seedQueue[state.seedQueue.length - 1] : null;
      state.seedQueue.length = 0;
      stepSim(nowSec, 0, seedObj);
      if (now - lastStepMs >= stepInterval) lastStepMs = now;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    resizeCanvas(canvas, 2);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    syncSurfaces();

    gl.useProgram(dispProgram);
    bindQuad(dispProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readFbo.tex);
    gl.uniform1i(dispLocs.state, 0);
    gl.uniform2f(dispLocs.res, canvas.width, canvas.height);
    gl.uniform2f(dispLocs.gridSize, SIM_W, SIM_H);
    gl.uniform1f(dispLocs.rule, state.rule);
    gl.uniform1f(dispLocs.glow, state.glow);
    gl.uniform1f(dispLocs.cellGrid, state.cellGrid);
    gl.uniform4fv(dispLocs.surfaces, surfaceData);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  requestAnimationFrame(render);
}
