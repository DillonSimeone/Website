import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const ADVECT_FRAG = `
precision highp float;

varying vec2 v_uv;
uniform sampler2D u_prev;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform vec2 u_mouseVel;
uniform float u_curl;
uniform float u_dissipation;
uniform float u_brush;
uniform float u_burst;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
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

vec2 curlNoise(vec2 p) {
  float e = 0.015;
  float n1 = noise(p + vec2(0.0, e));
  float n2 = noise(p - vec2(0.0, e));
  float n3 = noise(p + vec2(e, 0.0));
  float n4 = noise(p - vec2(e, 0.0));
  return vec2((n1 - n2) / (2.0 * e), -(n3 - n4) / (2.0 * e));
}

vec3 dyeColor(float t) {
  return 0.52 + 0.48 * cos(6.28318 * (t + vec3(0.0, 0.34, 0.68)));
}

void main() {
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec2 flow = curlNoise(v_uv * 3.4 * aspect + vec2(u_time * 0.14, -u_time * 0.11));
  vec2 backUv = v_uv - flow * 0.0028 * u_curl;

  // Pointer swirl push
  vec2 diff = (v_uv - u_mouse) * aspect;
  float dist = length(diff);
  float push = exp(-dist * dist / max(0.0005, u_brush * u_brush * 1.8));
  backUv -= u_mouseVel * push * 0.65;

  vec4 prev = texture2D(u_prev, clamp(backUv, 0.001, 0.999));
  prev.rgb *= u_dissipation;
  prev.a *= u_dissipation;

  // Pointer ink splat
  float speed = clamp(length(u_mouseVel) * 34.0, 0.0, 1.8);
  float splat = exp(-dist * dist / max(0.0003, u_brush * u_brush)) * (0.18 + speed * 0.65);
  vec3 ink = dyeColor(u_time * 0.12 + v_uv.x * 0.5);
  prev.rgb = clamp(prev.rgb + ink * splat, 0.0, 1.0);
  prev.a = clamp(prev.a + splat * 1.15, 0.0, 1.0);

  // Ambient gentle orbital emitters + button burst
  vec2 orb1 = vec2(0.5 + sin(u_time * 0.55) * 0.28, 0.52 + cos(u_time * 0.43) * 0.16);
  float d1 = length((v_uv - orb1) * aspect);
  float emit1 = exp(-d1 * d1 / 0.0045) * (0.12 + u_burst * 0.85);
  prev.rgb = clamp(prev.rgb + dyeColor(u_time * 0.18 + 0.4) * emit1, 0.0, 1.0);
  prev.a = clamp(prev.a + emit1 * 1.2, 0.0, 1.0);

  if (u_burst > 0.01) {
    float dc = length((v_uv - vec2(0.5)) * aspect);
    float b = exp(-dc * dc / 0.035) * u_burst;
    prev.rgb = clamp(prev.rgb + dyeColor(u_time * 0.3 + dc) * b, 0.0, 1.0);
    prev.a = clamp(prev.a + b * 1.4, 0.0, 1.0);
  }

  gl_FragColor = prev;
}
`;

const DISPLAY_FRAG = `
precision highp float;

varying vec2 v_uv;
uniform sampler2D u_fluid;
uniform sampler2D u_text;
uniform float u_maskContrast;
uniform float u_time;

void main() {
  vec4 fluid = texture2D(u_fluid, v_uv);
  float density = clamp(fluid.a * u_maskContrast, 0.0, 1.0);

  // Subtle fluid refraction on hero typography
  vec2 refractUv = v_uv + (fluid.rg - 0.5) * 0.018 * density;
  vec4 textSample = texture2D(u_text, clamp(refractUv, 0.0, 1.0));
  float glyph = textSample.a;

  // Deep dark stage with luminous ink veil
  vec3 bg = vec3(0.022, 0.028, 0.052) + fluid.rgb * 0.42;

  // Outline ghost of typography where ink hasn't touched yet
  float ghost = glyph * 0.16;
  vec3 col = bg + vec3(0.55, 0.65, 0.9) * ghost;

  // Revealed vibrant typography inside fluid ink mask
  float reveal = smoothstep(0.12, 0.72, density);
  vec3 litGlyph = mix(vec3(0.95, 0.98, 1.0), fluid.rgb * 1.45 + 0.25, 0.55);
  col = mix(col, litGlyph, glyph * reveal);

  // Iridescent edge glow along ink reveal boundary on glyphs
  float edge = smoothstep(0.05, 0.32, density) * (1.0 - smoothstep(0.32, 0.68, density));
  col += vec3(0.35, 0.95, 1.0) * glyph * edge * 0.95;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  curl: 1.25,
  dissipation: 0.985,
  brush: 0.055,
  maskContrast: 1.35,
  burst: 0.0,
  fallback: false,
  mouse: { x: 0.5, y: 0.5, px: 0.5, py: 0.5, vx: 0, vy: 0 },
};

window.addEventListener('pointermove', (e) => {
  const nx = e.clientX / Math.max(1, window.innerWidth);
  const ny = 1.0 - e.clientY / Math.max(1, window.innerHeight);
  state.mouse.vx = (nx - state.mouse.x) * 1.35;
  state.mouse.vy = (ny - state.mouse.y) * 1.35;
  state.mouse.x = nx;
  state.mouse.y = ny;
});

function createFbo(glCtx, w, h) {
  const tex = glCtx.createTexture();
  glCtx.bindTexture(glCtx.TEXTURE_2D, tex);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.LINEAR);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.LINEAR);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
  glCtx.texImage2D(glCtx.TEXTURE_2D, 0, glCtx.RGBA, w, h, 0, glCtx.RGBA, glCtx.UNSIGNED_BYTE, null);

  const fb = glCtx.createFramebuffer();
  glCtx.bindFramebuffer(glCtx.FRAMEBUFFER, fb);
  glCtx.framebufferTexture2D(glCtx.FRAMEBUFFER, glCtx.COLOR_ATTACHMENT0, glCtx.TEXTURE_2D, tex, 0);
  glCtx.bindFramebuffer(glCtx.FRAMEBUFFER, null);
  return { fb, tex, w, h };
}

function buildTypographyTexture(glCtx, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const base = Math.min(w, h * 1.45);
  ctx.font = `700 ${Math.round(base * 0.017)}px Inter, system-ui, sans-serif`;
  ctx.fillText('CURL-NOISE ADVECTION · GPU MASKING', w * 0.5, h * 0.31);

  const headlineSize = Math.round(base * 0.135);
  ctx.font = `900 ${headlineSize}px Inter, system-ui, sans-serif`;
  ctx.fillText('FLUID', w * 0.5, h * 0.45);
  ctx.fillText('MASKING', w * 0.5, h * 0.60);

  ctx.font = `500 ${Math.round(base * 0.022)}px Inter, system-ui, sans-serif`;
  ctx.fillText('Pointer velocity advects divergence-free ink directly over crisp typography.', w * 0.5, h * 0.72);

  const tex = glCtx.createTexture();
  glCtx.bindTexture(glCtx.TEXTURE_2D, tex);
  glCtx.pixelStorei(glCtx.UNPACK_FLIP_Y_WEBGL, true);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.LINEAR);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.LINEAR);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
  glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
  glCtx.texImage2D(glCtx.TEXTURE_2D, 0, glCtx.RGBA, glCtx.RGBA, glCtx.UNSIGNED_BYTE, c);
  glCtx.pixelStorei(glCtx.UNPACK_FLIP_Y_WEBGL, false);
  return tex;
}

let advectProg = null;
let displayProg = null;
let aLocs = {};
let dLocs = {};
let fboA = null;
let fboB = null;
let textTex = null;
const SIM_W = 512;
const SIM_H = 512;

function clearFluid() {
  if (!gl || !fboA || !fboB) return;
  [fboA, fboB].forEach((f) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

if (gl) {
  try {
    advectProg = createProgram(gl, FULLSCREEN_VERT, ADVECT_FRAG);
    displayProg = createProgram(gl, FULLSCREEN_VERT, DISPLAY_FRAG);
    createFullscreenQuad(gl, advectProg);

    aLocs = {
      prev: gl.getUniformLocation(advectProg, 'u_prev'),
      res: gl.getUniformLocation(advectProg, 'u_res'),
      time: gl.getUniformLocation(advectProg, 'u_time'),
      mouse: gl.getUniformLocation(advectProg, 'u_mouse'),
      mouseVel: gl.getUniformLocation(advectProg, 'u_mouseVel'),
      curl: gl.getUniformLocation(advectProg, 'u_curl'),
      dissipation: gl.getUniformLocation(advectProg, 'u_dissipation'),
      brush: gl.getUniformLocation(advectProg, 'u_brush'),
      burst: gl.getUniformLocation(advectProg, 'u_burst'),
    };
    dLocs = {
      fluid: gl.getUniformLocation(displayProg, 'u_fluid'),
      text: gl.getUniformLocation(displayProg, 'u_text'),
      maskContrast: gl.getUniformLocation(displayProg, 'u_maskContrast'),
      time: gl.getUniformLocation(displayProg, 'u_time'),
    };

    fboA = createFbo(gl, SIM_W, SIM_H);
    fboB = createFbo(gl, SIM_W, SIM_H);
    resizeCanvas(canvas, 2);
    textTex = buildTypographyTexture(gl, canvas.width, canvas.height);
    state.burst = 0.85;
  } catch (err) {
    console.error(err);
    document.body.classList.add('css-fallback');
  }
} else {
  document.body.classList.add('css-fallback');
}

document.getElementById('btn-burst')?.addEventListener('click', () => { state.burst = 1.0; });
document.getElementById('btn-pulse')?.addEventListener('click', (e) => {
  e.preventDefault();
  state.burst = 1.0;
});
document.getElementById('btn-clear')?.addEventListener('click', clearFluid);

function render(now) {
  requestAnimationFrame(render);
  if (!gl || !advectProg || !displayProg || state.fallback) return;

  if (resizeCanvas(canvas, 2)) {
    if (textTex) gl.deleteTexture(textTex);
    textTex = buildTypographyTexture(gl, canvas.width, canvas.height);
  }

  const t = now * 0.001;

  // Pass 1: Advect fluid into fboB
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboB.fb);
  gl.viewport(0, 0, SIM_W, SIM_H);
  gl.useProgram(advectProg);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fboA.tex);
  gl.uniform1i(aLocs.prev, 0);
  gl.uniform2f(aLocs.res, canvas.width, canvas.height);
  gl.uniform1f(aLocs.time, t);
  gl.uniform2f(aLocs.mouse, state.mouse.x, state.mouse.y);
  gl.uniform2f(aLocs.mouseVel, state.mouse.vx, state.mouse.vy);
  gl.uniform1f(aLocs.curl, state.curl);
  gl.uniform1f(aLocs.dissipation, state.dissipation);
  gl.uniform1f(aLocs.brush, state.brush);
  gl.uniform1f(aLocs.burst, state.burst);
  gl.drawArrays(gl.TRIANGLES, 0, 6);

  // Swap ping-pong buffers
  const tmp = fboA;
  fboA = fboB;
  fboB = tmp;

  state.mouse.vx *= 0.82;
  state.mouse.vy *= 0.82;
  state.burst *= 0.88;

  // Pass 2: Display fluid + masked hero typography
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(displayProg);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fboA.tex);
  gl.uniform1i(dLocs.fluid, 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, textTex);
  gl.uniform1i(dLocs.text, 1);
  gl.uniform1f(dLocs.maskContrast, state.maskContrast);
  gl.uniform1f(dLocs.time, t);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '05 · Fluid Hero Mask',
  badge: 'Curl FBO',
  cssLimitNote: 'CSS background-clip: text can only reveal static gradients or video; it cannot run real-time pointer-advected fluid simulation & refraction.',
  fragmentSource: `${ADVECT_FRAG}\n\n// --- DISPLAY COMPOSITE PASS ---\n${DISPLAY_FRAG}`,
  uniforms: [
    { key: 'curl', label: 'Curl Turbulence', min: 0.2, max: 3.0, step: 0.05, value: state.curl },
    { key: 'dissipation', label: 'Ink Persistence', min: 0.94, max: 0.996, step: 0.002, value: state.dissipation },
    { key: 'brush', label: 'Pointer Radius', min: 0.02, max: 0.12, step: 0.005, value: state.brush },
    { key: 'maskContrast', label: 'Reveal Contrast', min: 0.5, max: 2.5, step: 0.05, value: state.maskContrast },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
