import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform vec2 u_dragVec;
uniform float u_time;
uniform float u_pulse;
uniform float u_blockSize;
uniform float u_moshAmount;
uniform float u_chromaSplit;
uniform float u_corruptRate;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.12);
  return fract(p.x * p.y);
}

// Synthetic broadcast media feed (SMPTE color bars + live oscilloscope + kinetic geometry)
vec3 broadcastFeed(vec2 uv, float t) {
  vec3 col = vec3(0.04, 0.045, 0.07);

  // Subtle SMPTE color bar bands in background
  float barIdx = floor(fract(uv.x + t * 0.03) * 7.0);
  vec3 bar = barIdx < 1.0 ? vec3(0.82, 0.84, 0.88)
           : barIdx < 2.0 ? vec3(0.92, 0.80, 0.16)
           : barIdx < 3.0 ? vec3(0.14, 0.84, 0.88)
           : barIdx < 4.0 ? vec3(0.16, 0.82, 0.34)
           : barIdx < 5.0 ? vec3(0.86, 0.22, 0.72)
           : barIdx < 6.0 ? vec3(0.92, 0.20, 0.24)
           : vec3(0.16, 0.28, 0.88);
  col = mix(col, bar * 0.36, 0.65);

  // Moving diagonal cyber stripes
  float diag = smoothstep(0.42, 0.52, sin((uv.x * 16.0 - uv.y * 10.0) + t * 1.8));
  col = mix(col, vec3(0.08, 0.11, 0.18), diag * 0.45);

  // Live telemetry oscilloscope wave across middle band
  float waveY = 0.5 + 0.12 * sin(uv.x * 18.0 - t * 4.5) * cos(uv.x * 5.0 + t * 1.4);
  float scope = exp(-abs(uv.y - waveY) * 65.0);
  col += vec3(0.15, 0.96, 0.92) * scope * 1.1;

  // High-contrast kinetic ring
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
  float ring = smoothstep(0.018, 0.0, abs(length(p) - (0.24 + 0.04 * sin(t * 2.0))));
  col += vec3(1.0, 0.28, 0.62) * ring * 0.95;

  return col;
}

void main() {
  vec2 uv = v_uv;

  // Quantize into MPEG macroblocks
  float gridN = mix(46.0, 12.0, clamp(u_blockSize, 0.0, 1.0));
  vec2 blockId = floor(uv * vec2(gridN * (u_res.x / max(u_res.y, 1.0)), gridN));
  float tStep = floor(u_time * (6.0 + 10.0 * u_corruptRate));

  float rndBlock = hash21(blockId + tStep * 0.37);
  float rndRow = hash21(vec2(floor(uv.y * gridN * 1.6), tStep));

  // Local datamosh intensity boosted near pointer drag and global glitch pulse
  float distMouse = length(uv - u_mouse);
  float dragMag = length(u_dragVec);
  float localField = exp(-distMouse * 4.5) * dragMag * 2.6;
  float chaos = (u_pulse * 1.15 + localField + step(0.94 - u_corruptRate * 0.14, rndBlock) * 0.35) * u_moshAmount;

  // Motion-vector macroblock displacement + directional smear
  vec2 mv = (vec2(hash21(blockId + 3.1), hash21(blockId + 9.7)) - 0.5) * 0.14 * chaos;
  mv += u_dragVec * exp(-distMouse * 3.8) * (0.45 * u_moshAmount);

  // Horizontal scanline tear during pulse or heavy bitrot
  float tear = (rndRow - 0.5) * 0.18 * smoothstep(0.75, 1.0, rndRow) * (u_pulse + 0.25 * u_corruptRate) * u_moshAmount;

  vec2 moshUv = uv + mv + vec2(tear, 0.0);

  // Block-freeze / smear quantization on heavily corrupted macroblocks
  float freezeMask = step(0.86 - chaos * 0.28, rndBlock);
  vec2 snappedUv = mix(moshUv, (blockId + 0.5) / vec2(gridN * (u_res.x / max(u_res.y, 1.0)), gridN) + mv, freezeMask * clamp(chaos, 0.0, 0.85));

  // RGB / YUV chroma split
  float split = (0.004 + 0.022 * chaos) * u_chromaSplit;
  float r = broadcastFeed(snappedUv + vec2(split, 0.0), u_time).r;
  float g = broadcastFeed(snappedUv, u_time).g;
  float b = broadcastFeed(snappedUv - vec2(split, split * 0.4), u_time).b;

  vec3 col = vec3(r, g, b);

  // Highlight corrupted macroblock edges subtly
  float blockOutline = step(0.92, fract(uv.x * gridN * (u_res.x / max(u_res.y, 1.0)))) + step(0.92, fract(uv.y * gridN));
  col += vec3(0.2, 0.95, 1.0) * min(blockOutline, 1.0) * freezeMask * clamp(chaos * 0.35, 0.0, 0.35);

  // Subtle CRT scanlines
  float scan = 0.92 + 0.08 * sin(uv.y * u_res.y * 1.2);
  col *= scan;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const pulseBtn = document.getElementById('glitch-pulse-btn');
const statusEl = document.getElementById('mosh-status');

const state = {
  blockSize: 0.45,
  moshAmount: 1.0,
  chromaSplit: 1.0,
  corruptRate: 0.45,
  fallback: false,
};

const mouse = { x: 0.5, y: 0.5 };
const dragVec = { x: 0, y: 0 };
let isDown = false;
let lastPos = { x: 0, y: 0 };
let glitchPulse = 0.35;

window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.shud-root, .shud-back-pill, .mosh-btn')) return;
  isDown = true;
  lastPos.x = e.clientX;
  lastPos.y = e.clientY;
});

window.addEventListener('pointermove', (e) => {
  const nx = e.clientX / Math.max(window.innerWidth, 1);
  const ny = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  mouse.x = nx;
  mouse.y = ny;

  if (isDown) {
    const dx = (e.clientX - lastPos.x) / Math.max(window.innerWidth, 1);
    const dy = -(e.clientY - lastPos.y) / Math.max(window.innerHeight, 1);
    dragVec.x = Math.max(-0.5, Math.min(0.5, dragVec.x + dx * 3.8));
    dragVec.y = Math.max(-0.5, Math.min(0.5, dragVec.y + dy * 3.8));
    lastPos.x = e.clientX;
    lastPos.y = e.clientY;
  }
});

window.addEventListener('pointerup', () => {
  isDown = false;
});

pulseBtn.addEventListener('click', () => {
  glitchPulse = 1.6;
});

const hud = initShaderHud({
  title: 'Glitch Datamosh Feed',
  badge: 'Datamosh',
  cssLimitNote: 'CSS filters cannot execute quantized macroblock motion-vector displacement, block-freeze smearing, and directional UV shears.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'blockSize', label: 'Macroblock Scale', min: 0.05, max: 1.0, step: 0.05, value: state.blockSize },
    { key: 'moshAmount', label: 'Datamosh Smear', min: 0.1, max: 2.0, step: 0.05, value: state.moshAmount },
    { key: 'chromaSplit', label: 'Chroma Bleed', min: 0.0, max: 2.2, step: 0.05, value: state.chromaSplit },
    { key: 'corruptRate', label: 'Bitrot Chaos', min: 0.0, max: 1.0, step: 0.05, value: state.corruptRate },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

if (!gl) {
  hud.setFallback(true);
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
  gl.useProgram(program);
  createFullscreenQuad(gl, program);

  const uRes = gl.getUniformLocation(program, 'u_res');
  const uMouse = gl.getUniformLocation(program, 'u_mouse');
  const uDragVec = gl.getUniformLocation(program, 'u_dragVec');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uPulse = gl.getUniformLocation(program, 'u_pulse');
  const uBlockSize = gl.getUniformLocation(program, 'u_blockSize');
  const uMoshAmount = gl.getUniformLocation(program, 'u_moshAmount');
  const uChromaSplit = gl.getUniformLocation(program, 'u_chromaSplit');
  const uCorruptRate = gl.getUniformLocation(program, 'u_corruptRate');

  const start = performance.now();

  function frame() {
    glitchPulse *= 0.94;
    dragVec.x *= 0.91;
    dragVec.y *= 0.91;

    const activity = glitchPulse + Math.hypot(dragVec.x, dragVec.y) * 2.0;
    statusEl.textContent = activity > 0.25 ? 'STREAM: I-FRAME DROPPED // MOSHING' : 'STREAM: SYNCED // 4:2:0';

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.uniform2f(uDragVec, dragVec.x, dragVec.y);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform1f(uPulse, glitchPulse);
      gl.uniform1f(uBlockSize, state.blockSize);
      gl.uniform1f(uMoshAmount, state.moshAmount);
      gl.uniform1f(uChromaSplit, state.chromaSplit);
      gl.uniform1f(uCorruptRate, state.corruptRate);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
