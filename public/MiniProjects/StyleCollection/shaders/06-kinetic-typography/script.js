import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;
uniform sampler2D u_textTex;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_mouseSpeed;
uniform float u_ripple;
uniform float u_chroma;
uniform float u_shimmer;
uniform float u_dissolve;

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
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec2 delta = (v_uv - u_mouse) * aspect;
  float dist = length(delta);
  vec2 dir = normalize(delta + 1e-5);

  // Interactive hover liquid ripple wave
  float wave = sin(dist * 34.0 - u_time * 5.2) * exp(-dist * 4.5);
  vec2 rippleOffset = dir * wave * 0.018 * u_ripple * (0.55 + u_mouseSpeed * 1.4);

  // Rising heat-shimmer turbulence
  float nX = fbm(v_uv * 9.0 + vec2(0.0, -u_time * 1.25)) - 0.5;
  float nY = fbm(v_uv * 9.0 + vec2(4.2, -u_time * 1.15)) - 0.5;
  vec2 shimmerOffset = vec2(nX, nY) * 0.024 * u_shimmer;

  vec2 uv = v_uv + rippleOffset + shimmerOffset;

  // RGB chromatic split proportional to proximity + pointer velocity + slider
  float splitAmt = (0.004 + 0.016 * exp(-dist * 3.8) * (0.5 + u_mouseSpeed * 1.8)) * u_chroma;
  vec2 splitDir = dir * splitAmt + vec2(splitAmt * 0.45, 0.0);

  vec4 rS = texture2D(u_textTex, clamp(uv + splitDir, 0.0, 1.0));
  vec4 gS = texture2D(u_textTex, clamp(uv, 0.0, 1.0));
  vec4 bS = texture2D(u_textTex, clamp(uv - splitDir, 0.0, 1.0));

  vec3 textCol = vec3(rS.r * rS.a, gS.g * gS.a, bS.b * bS.a);
  float alpha = max(max(rS.a, gS.a), bS.a);

  // Organic fBm dissolve with glowing cyan/magenta rim
  float dNoise = fbm(v_uv * 7.5 + vec2(0.0, -u_time * 0.35));
  float dissolveMask = smoothstep(u_dissolve - 0.08, u_dissolve + 0.04, dNoise);
  float burnEdge = smoothstep(u_dissolve - 0.14, u_dissolve - 0.02, dNoise) * (1.0 - dissolveMask);

  // Subtle dark editorial backdrop with cursor aura
  vec3 bg = mix(vec3(0.032, 0.038, 0.068), vec3(0.065, 0.045, 0.11), v_uv.y);
  bg += vec3(0.08, 0.18, 0.28) * exp(-dist * 2.8) * 0.65;

  vec3 finalText = textCol * dissolveMask + vec3(0.25, 0.92, 1.0) * burnEdge * alpha * 1.9;
  vec3 col = mix(bg, finalText, clamp(alpha * (dissolveMask + burnEdge), 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
}
`;

const PRESETS = {
  editorial: {
    kicker: 'HIGH-DPI CANVAS → WEBGL TEXTURE',
    lines: ['LIQUID', 'CHROMATIC', 'TYPOGRAPHY'],
    sub: 'Sweep cursor for liquid ripples, RGB split, and glowing heat-shimmer dissolve.',
    font: 'Georgia, "Times New Roman", serif',
    weight: '700',
    accent: '#a5f3fc',
  },
  brutalist: {
    kicker: 'RAW FRAGMENT DISPLACEMENT // 60FPS',
    lines: ['SHADER', 'DRIVEN', 'HEADLINES'],
    sub: 'Zero DOM reflows. Per-pixel UV displacement across ultra-sharp glyph textures.',
    font: 'Impact, "Arial Black", Inter, sans-serif',
    weight: '900',
    accent: '#f472b6',
  },
  swiss: {
    kicker: '06 · INTERNATIONAL TYPOGRAPHIC SHADER',
    lines: ['OPTICAL', 'GRID', 'SYSTEMS'],
    sub: 'Precision modernist hierarchy fused with real-time chromatic dispersion.',
    font: '"Helvetica Neue", Inter, Arial, sans-serif',
    weight: '800',
    accent: '#fde047',
  },
};

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  preset: 'editorial',
  ripple: 1.0,
  chroma: 1.0,
  shimmer: 0.25,
  dissolve: 0.0,
  fallback: false,
  mouse: { x: 0.5, y: 0.5, speed: 0 },
};

let program = null;
let locs = {};
let textTex = null;

function renderTextToTexture() {
  if (!gl) return;
  const w = Math.max(512, canvas.width);
  const h = Math.max(360, canvas.height);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const p = PRESETS[state.preset];

  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const unit = Math.min(w, h * 1.5);
  ctx.fillStyle = p.accent;
  ctx.font = `700 ${Math.round(unit * 0.02)}px Inter, system-ui, sans-serif`;
  ctx.fillText(p.kicker, w * 0.5, h * 0.16);

  const grad = ctx.createLinearGradient(0, h * 0.22, w, h * 0.78);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.6, '#e2e8ff');
  grad.addColorStop(1, p.accent);
  ctx.fillStyle = grad;

  const lineSize = Math.round(unit * 0.155);
  ctx.font = `${p.weight} ${lineSize}px ${p.font}`;
  p.lines.forEach((line, idx) => {
    ctx.fillText(line, w * 0.5, h * (0.33 + idx * 0.19));
  });

  ctx.fillStyle = 'rgba(220, 232, 255, 0.85)';
  ctx.font = `500 ${Math.round(unit * 0.024)}px Inter, system-ui, sans-serif`;
  ctx.fillText(p.sub, w * 0.5, h * 0.87);

  if (!textTex) textTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, textTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
}

canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  const nx = (e.clientX - r.left) / Math.max(1, r.width);
  const ny = 1.0 - (e.clientY - r.top) / Math.max(1, r.height);
  const dx = nx - state.mouse.x;
  const dy = ny - state.mouse.y;
  state.mouse.speed = Math.min(1.8, state.mouse.speed + Math.hypot(dx, dy) * 14.0);
  state.mouse.x = nx;
  state.mouse.y = ny;
});

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.preset = btn.dataset.preset;
    const p = PRESETS[state.preset];
    const fbH = document.getElementById('fb-headline');
    if (fbH) fbH.innerHTML = p.lines.join('<br />');
    renderTextToTexture();
  });
});

if (gl) {
  try {
    program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
    gl.useProgram(program);
    createFullscreenQuad(gl, program);
    locs = {
      textTex: gl.getUniformLocation(program, 'u_textTex'),
      res: gl.getUniformLocation(program, 'u_res'),
      time: gl.getUniformLocation(program, 'u_time'),
      mouse: gl.getUniformLocation(program, 'u_mouse'),
      mouseSpeed: gl.getUniformLocation(program, 'u_mouseSpeed'),
      ripple: gl.getUniformLocation(program, 'u_ripple'),
      chroma: gl.getUniformLocation(program, 'u_chroma'),
      shimmer: gl.getUniformLocation(program, 'u_shimmer'),
      dissolve: gl.getUniformLocation(program, 'u_dissolve'),
    };
    resizeCanvas(canvas, 2);
    renderTextToTexture();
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
    renderTextToTexture();
  }

  state.mouse.speed *= 0.92;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, textTex);
  gl.uniform1i(locs.textTex, 0);
  gl.uniform2f(locs.res, canvas.width, canvas.height);
  gl.uniform1f(locs.time, now * 0.001);
  gl.uniform2f(locs.mouse, state.mouse.x, state.mouse.y);
  gl.uniform1f(locs.mouseSpeed, state.mouse.speed);
  gl.uniform1f(locs.ripple, state.ripple);
  gl.uniform1f(locs.chroma, state.chroma);
  gl.uniform1f(locs.shimmer, state.shimmer);
  gl.uniform1f(locs.dissolve, state.dissolve);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '06 · Kinetic Type',
  badge: 'UV Displace',
  cssLimitNote: 'CSS text-shadow & transform apply uniformly to whole characters; they cannot ripple individual glyph pixels, split RGB radially, or burn-dissolve.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'ripple', label: 'Liquid Ripple', min: 0.0, max: 2.4, step: 0.05, value: state.ripple },
    { key: 'chroma', label: 'RGB Chromatic Split', min: 0.0, max: 2.5, step: 0.05, value: state.chroma },
    { key: 'shimmer', label: 'Heat Shimmer', min: 0.0, max: 1.5, step: 0.05, value: state.shimmer },
    { key: 'dissolve', label: 'Noise Dissolve', min: 0.0, max: 0.85, step: 0.01, value: state.dissolve },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
