import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const SIM_FRAG = `
precision highp float;

varying vec2 v_uv;
uniform sampler2D u_state;
uniform vec2 u_texel;
uniform float u_feed;
uniform float u_kill;
uniform vec2 u_mouse;
uniform float u_mouseDown;
uniform float u_seedFrame;
uniform vec4 u_cards[3];

float decode16(vec2 c) {
  return c.x + c.y / 255.0;
}

vec2 encode16(float v) {
  float clamped = clamp(v, 0.0, 0.9999);
  float hi = floor(clamped * 255.0) / 255.0;
  float lo = fract(clamped * 255.0);
  return vec2(hi, lo);
}

vec2 readAB(vec2 uv) {
  vec4 s = texture2D(u_state, uv);
  return vec2(decode16(s.rg), decode16(s.ba));
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

void main() {
  if (u_seedFrame > 0.5) {
    float a = 1.0;
    float b = 0.0;
    for (int i = 0; i < 3; i++) {
      vec4 c = u_cards[i];
      if (c.z <= 0.001) continue;
      float d = sdRoundBox(v_uv - c.xy, c.zw, 0.022);
      if (abs(d) < 0.011) {
        float h = fract(sin(dot(floor(v_uv * 160.0), vec2(12.9898, 78.233))) * 43758.5453);
        if (h > 0.45) {
          b = 0.85;
          a = 0.25;
        }
      }
    }
    gl_FragColor = vec4(encode16(a), encode16(b));
    return;
  }

  vec2 ab = readAB(v_uv);
  float a = ab.x;
  float b = ab.y;

  // 9-point isotropic Laplacian
  vec2 lap = -ab;
  lap += readAB(v_uv + vec2(u_texel.x, 0.0)) * 0.2;
  lap += readAB(v_uv - vec2(u_texel.x, 0.0)) * 0.2;
  lap += readAB(v_uv + vec2(0.0, u_texel.y)) * 0.2;
  lap += readAB(v_uv - vec2(0.0, u_texel.y)) * 0.2;
  lap += readAB(v_uv + vec2(u_texel.x, u_texel.y)) * 0.05;
  lap += readAB(v_uv + vec2(-u_texel.x, u_texel.y)) * 0.05;
  lap += readAB(v_uv + vec2(u_texel.x, -u_texel.y)) * 0.05;
  lap += readAB(v_uv + vec2(-u_texel.x, -u_texel.y)) * 0.05;

  float dA = 1.0;
  float dB = 0.5;
  float abb = a * b * b;

  float nextA = a + (dA * lap.x - abb + u_feed * (1.0 - a));
  float nextB = b + (dB * lap.y + abb - (u_kill + u_feed) * b);

  // Interactive pointer catalyst injection
  float md = length(v_uv - u_mouse);
  float radius = u_mouseDown > 0.5 ? 0.028 : 0.014;
  if (md < radius) {
    nextB = max(nextB, 0.82);
    nextA = min(nextA, 0.35);
  }

  gl_FragColor = vec4(encode16(nextA), encode16(nextB));
}
`;

const DISPLAY_FRAG = `
precision highp float;

varying vec2 v_uv;
uniform sampler2D u_state;
uniform vec2 u_texel;
uniform float u_glow;

float getB(vec2 uv) {
  vec4 s = texture2D(u_state, uv);
  return s.b + s.a / 255.0;
}

void main() {
  float b = getB(v_uv);
  float bx = getB(v_uv + vec2(u_texel.x, 0.0)) - getB(v_uv - vec2(u_texel.x, 0.0));
  float by = getB(v_uv + vec2(0.0, u_texel.y)) - getB(v_uv - vec2(0.0, u_texel.y));

  vec3 N = normalize(vec3(-bx * 18.0, -by * 18.0, 1.0));
  vec3 L = normalize(vec3(-0.4, 0.65, 0.85));
  float diff = max(dot(N, L), 0.0);
  float spec = pow(max(dot(reflect(-L, N), vec3(0.0, 0.0, 1.0)), 0.0), 24.0);

  vec3 bg = mix(vec3(0.018, 0.028, 0.052), vec3(0.028, 0.045, 0.075), v_uv.y);
  float ridge = smoothstep(0.08, 0.38, b);

  vec3 coral = mix(vec3(0.02, 0.25, 0.34), vec3(0.18, 0.92, 0.82), smoothstep(0.14, 0.44, b));
  coral = mix(coral, vec3(0.75, 0.98, 1.0), smoothstep(0.36, 0.56, b));
  coral *= 0.45 + 0.75 * diff;
  coral += vec3(0.65, 1.0, 0.96) * spec * 0.75;

  vec3 col = mix(bg, coral * u_glow, ridge);
  col += vec3(0.08, 0.55, 0.62) * smoothstep(0.03, 0.22, b) * (1.0 - ridge) * 0.65 * u_glow;

  gl_FragColor = vec4(col, 1.0);
}
`;

const PATTERNS = {
  coral: { feed: 0.0545, kill: 0.062 },
  maze: { feed: 0.029, kill: 0.057 },
  mitosis: { feed: 0.0367, kill: 0.0649 },
};

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: false, alpha: false });

const state = {
  feed: PATTERNS.coral.feed,
  kill: PATTERNS.coral.kill,
  steps: 8,
  glow: 1.15,
  fallback: false,
  needsSeed: true,
  mouse: { x: -1, y: -1, down: false },
};

const cards = Array.from({ length: 3 }, (_, i) => document.querySelector(`[data-card="${i}"]`));
const cardUniforms = new Float32Array(3 * 4);

window.addEventListener('pointermove', (e) => {
  state.mouse.x = e.clientX / Math.max(1, window.innerWidth);
  state.mouse.y = 1.0 - e.clientY / Math.max(1, window.innerHeight);
});
window.addEventListener('pointerdown', () => { state.mouse.down = true; });
window.addEventListener('pointerup', () => { state.mouse.down = false; });

document.querySelectorAll('[data-pattern]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-pattern]').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    const p = PATTERNS[btn.dataset.pattern];
    if (p) {
      state.feed = p.feed;
      state.kill = p.kill;
      state.needsSeed = true;
    }
  });
});

document.getElementById('btn-reseed')?.addEventListener('click', () => {
  state.needsSeed = true;
});

function createSimFbo(glCtx, w, h) {
  const tex = glCtx.createTexture();
  glCtx.bindTexture(glCtx.TEXTURE_2D, tex);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.NEAREST);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.NEAREST);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
  glCtx.texImage2D(glCtx.TEXTURE_2D, 0, glCtx.RGBA, w, h, 0, glCtx.RGBA, glCtx.UNSIGNED_BYTE, null);

  const fb = glCtx.createFramebuffer();
  glCtx.bindFramebuffer(glCtx.FRAMEBUFFER, fb);
  glCtx.framebufferTexture2D(glCtx.FRAMEBUFFER, glCtx.COLOR_ATTACHMENT0, glCtx.TEXTURE_2D, tex, 0);
  glCtx.bindFramebuffer(glCtx.FRAMEBUFFER, null);
  return { fb, tex };
}

const SIM_W = 512;
const SIM_H = 384;
let simProg = null;
let dispProg = null;
let sLocs = {};
let dLocs = {};
let fboA = null;
let fboB = null;

if (gl) {
  try {
    simProg = createProgram(gl, FULLSCREEN_VERT, SIM_FRAG);
    dispProg = createProgram(gl, FULLSCREEN_VERT, DISPLAY_FRAG);
    createFullscreenQuad(gl, simProg);
    sLocs = {
      state: gl.getUniformLocation(simProg, 'u_state'),
      texel: gl.getUniformLocation(simProg, 'u_texel'),
      feed: gl.getUniformLocation(simProg, 'u_feed'),
      kill: gl.getUniformLocation(simProg, 'u_kill'),
      mouse: gl.getUniformLocation(simProg, 'u_mouse'),
      mouseDown: gl.getUniformLocation(simProg, 'u_mouseDown'),
      seedFrame: gl.getUniformLocation(simProg, 'u_seedFrame'),
      cards: gl.getUniformLocation(simProg, 'u_cards'),
    };
    dLocs = {
      state: gl.getUniformLocation(dispProg, 'u_state'),
      texel: gl.getUniformLocation(dispProg, 'u_texel'),
      glow: gl.getUniformLocation(dispProg, 'u_glow'),
    };
    fboA = createSimFbo(gl, SIM_W, SIM_H);
    fboB = createSimFbo(gl, SIM_W, SIM_H);
  } catch (err) {
    console.error(err);
    document.body.classList.add('css-fallback');
  }
} else {
  document.body.classList.add('css-fallback');
}

function updateCardUniforms() {
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  for (let i = 0; i < 3; i++) {
    const el = cards[i];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    cardUniforms[i * 4 + 0] = (r.left + r.width * 0.5) / vw;
    cardUniforms[i * 4 + 1] = 1.0 - (r.top + r.height * 0.5) / vh;
    cardUniforms[i * 4 + 2] = (r.width * 0.5) / vw;
    cardUniforms[i * 4 + 3] = (r.height * 0.5) / vh;
  }
}

function render() {
  requestAnimationFrame(render);
  if (!gl || !simProg || !dispProg || state.fallback) return;

  resizeCanvas(canvas, 2);
  updateCardUniforms();

  gl.useProgram(simProg);
  gl.viewport(0, 0, SIM_W, SIM_H);
  gl.uniform2f(sLocs.texel, 1 / SIM_W, 1 / SIM_H);
  gl.uniform1f(sLocs.feed, state.feed);
  gl.uniform1f(sLocs.kill, state.kill);
  gl.uniform2f(sLocs.mouse, state.mouse.x, state.mouse.y);
  gl.uniform1f(sLocs.mouseDown, state.mouse.down ? 1 : 0);
  gl.uniform4fv(sLocs.cards, cardUniforms);

  const iterations = state.needsSeed ? 1 : Math.round(state.steps);
  for (let step = 0; step < iterations; step++) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB.fb);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fboA.tex);
    gl.uniform1i(sLocs.state, 0);
    gl.uniform1f(sLocs.seedFrame, state.needsSeed ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    const tmp = fboA;
    fboA = fboB;
    fboB = tmp;
    state.needsSeed = false;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(dispProg);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fboA.tex);
  gl.uniform1i(dLocs.state, 0);
  gl.uniform2f(dLocs.texel, 1 / SIM_W, 1 / SIM_H);
  gl.uniform1f(dLocs.glow, state.glow);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '07 · Reaction-Diffusion',
  badge: 'Gray-Scott',
  cssLimitNote: 'CSS borders are static strokes; they cannot solve coupled reaction-diffusion PDEs across ping-pong framebuffers to grow living organic borders.',
  fragmentSource: `${SIM_FRAG}\n\n// --- BUMP-LIT DISPLAY PASS ---\n${DISPLAY_FRAG}`,
  uniforms: [
    { key: 'feed', label: 'Feed Rate (f)', min: 0.018, max: 0.075, step: 0.001, value: state.feed },
    { key: 'kill', label: 'Kill Rate (k)', min: 0.045, max: 0.072, step: 0.001, value: state.kill },
    { key: 'steps', label: 'Sub-steps / Frame', min: 1, max: 14, step: 1, value: state.steps },
    { key: 'glow', label: 'Bioluminescence', min: 0.4, max: 2.0, step: 0.05, value: state.glow },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
