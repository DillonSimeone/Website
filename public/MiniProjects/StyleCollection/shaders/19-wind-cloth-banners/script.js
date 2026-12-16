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
uniform vec2 u_mouse;
uniform vec2 u_mouseVel;
uniform vec4 u_banner;
uniform float u_windSpeed;
uniform float u_foldAmp;
uniform float u_sheen;
uniform float u_weaveScale;
uniform float u_gust;
uniform float u_palette;

float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float clothHeight(vec2 uv) {
  // Pinned on left edge (uv.x = 0), freer toward right edge
  float pin = smoothstep(0.0, 0.95, uv.x);
  float t = u_time * u_windSpeed;

  float w1 = sin(uv.x * 8.5 - t * 2.4 + uv.y * 2.1);
  float w2 = sin(uv.x * 15.0 - t * 3.7 - uv.y * 4.2) * 0.42;
  float w3 = cos(uv.x * 4.2 - t * 1.4 + uv.y * 5.6) * 0.35;
  float gustWave = sin(uv.x * 12.0 - t * 6.0 + uv.y * 3.0) * u_gust * 0.9;

  // Pointer localized wind vortex displacement
  vec2 mLocal = (u_mouse * u_res - u_banner.xy) / max(u_banner.zw, vec2(1.0));
  vec2 diff = uv - mLocal;
  float dist2 = dot(diff, diff);
  float pointerPush = exp(-dist2 * 14.0) * (0.45 + length(u_mouseVel) * 4.5);
  float pointerRipple = sin(sqrt(dist2) * 24.0 - u_time * 8.0) * exp(-dist2 * 10.0) * 0.25;

  return (w1 + w2 + w3 + gustWave) * 0.28 * pin * u_foldAmp + (pointerPush + pointerRipple) * 0.45;
}

void main() {
  vec2 px = v_uv * u_res;

  // Dark editorial gallery backdrop
  vec3 bg = mix(vec3(0.045, 0.038, 0.058), vec3(0.085, 0.068, 0.105), v_uv.y);
  vec3 color = bg;

  vec2 center = u_banner.xy + u_banner.zw * 0.5;
  vec2 halfSize = u_banner.zw * 0.5;
  float d = sdRoundRect(px - center, halfSize, 26.0);

  // Soft cloth drop shadow
  float sh = exp(-max(d, 0.0) * 0.035) * 0.6;
  color *= (1.0 - sh * 0.55);

  if (d < 2.0 && u_banner.z > 1.0) {
    vec2 uv = (px - u_banner.xy) / max(u_banner.zw, vec2(1.0));
    float eps = 0.006;

    float hC = clothHeight(uv);
    float hR = clothHeight(uv + vec2(eps, 0.0));
    float hU = clothHeight(uv + vec2(0.0, eps));

    vec3 tangent = normalize(vec3(eps * 2.2, 0.0, hR - hC));
    vec3 bitangent = normalize(vec3(0.0, eps * 2.2, hU - hC));
    vec3 normal = normalize(cross(tangent, bitangent));

    // Micro silk weave pattern (warp + weft)
    vec2 threadUv = uv * u_weaveScale * vec2(1.6, 1.0);
    float warp = sin(threadUv.x * 6.2831 + hC * 4.0) * 0.5 + 0.5;
    float weft = sin(threadUv.y * 6.2831 - hC * 3.0) * 0.5 + 0.5;
    float weave = mix(warp, weft, 0.5);

    // Base dye palettes
    vec3 darkDye = vec3(0.26, 0.04, 0.11);
    vec3 midDye = vec3(0.64, 0.11, 0.25);
    vec3 hiDye = vec3(0.96, 0.54, 0.60);

    if (u_palette > 1.5) {
      darkDye = vec3(0.24, 0.18, 0.12);
      midDye = vec3(0.66, 0.54, 0.42);
      hiDye = vec3(0.98, 0.91, 0.80);
    } else if (u_palette > 0.5) {
      darkDye = vec3(0.04, 0.09, 0.26);
      midDye = vec3(0.11, 0.28, 0.68);
      hiDye = vec3(0.55, 0.80, 1.0);
    }

    vec3 viewDir = vec3(0.0, 0.0, 1.0);
    vec3 lightDir = normalize(vec3(0.45, 0.55, 0.82));
    vec3 halfVec = normalize(lightDir + viewDir);

    float ndotl = max(dot(normal, lightDir), 0.0);
    // Kajiya-Kay inspired anisotropic silk sheen along tangent
    float tDotH = dot(tangent, halfVec);
    float sinTH = sqrt(max(0.0, 1.0 - tDotH * tDotH));
    float aniso = pow(sinTH, 10.0) * u_sheen * (0.45 + 0.55 * ndotl);

    // Grazing silk velvet rim
    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.5);

    // Self-shadowing in deep folds
    float foldAO = smoothstep(-0.45, 0.35, hC);
    vec3 silk = mix(darkDye, midDye, clamp(ndotl * 0.85 + foldAO * 0.35, 0.0, 1.0));
    silk *= (0.93 + 0.14 * weave);
    silk += hiDye * (aniso * 0.55 + fresnel * 0.32);

    // Readability gradient on left side for crisp editorial typography
    float textScrim = smoothstep(0.68, 0.05, uv.x) * 0.42;
    silk *= (1.0 - textScrim);

    float mask = smoothstep(2.0, -1.0, d);
    color = mix(color, silk, mask);
  }

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const bannerEl = document.getElementById('banner-frame');
const gustBtn = document.getElementById('gust-btn');
const windReadout = document.getElementById('wind-readout');
const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));

const state = {
  windSpeed: 1.15,
  foldAmp: 1.05,
  sheen: 1.1,
  weaveScale: 85.0,
  gust: 0.0,
  palette: 0.0,
  mouseX: 0.5,
  mouseY: 0.5,
  velX: 0.0,
  velY: 0.0,
  fallback: false,
};

const PALETTES = { crimson: 0.0, cobalt: 1.0, champagne: 2.0 };
tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    tabBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.palette = PALETTES[btn.dataset.fabric] ?? 0.0;
  });
});

gustBtn.addEventListener('click', () => {
  state.gust = 1.4;
});

let prevX = 0.5;
let prevY = 0.5;
window.addEventListener('pointermove', (e) => {
  const nx = e.clientX / Math.max(window.innerWidth, 1);
  const ny = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  state.velX = (nx - prevX) * 6.0;
  state.velY = (ny - prevY) * 6.0;
  prevX = nx;
  prevY = ny;
  state.mouseX = nx;
  state.mouseY = ny;
});

initShaderHud({
  title: 'Wind-Swept Silk Banner',
  badge: 'Cloth + Aniso Sheen',
  cssLimitNote:
    'CSS transforms can skew flat elements, but cannot compute continuous cloth heightfields, tangent-space normals, or anisotropic silk sheen per pixel.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'windSpeed', label: 'Wind Speed', min: 0.2, max: 2.6, step: 0.05, value: state.windSpeed },
    { key: 'foldAmp', label: 'Fold Depth', min: 0.3, max: 2.0, step: 0.05, value: state.foldAmp },
    { key: 'sheen', label: 'Anisotropic Sheen', min: 0.1, max: 2.0, step: 0.05, value: state.sheen },
    { key: 'weaveScale', label: 'Thread Density', min: 30.0, max: 160.0, step: 5.0, value: state.weaveScale },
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
    mouse: gl.getUniformLocation(program, 'u_mouse'),
    mouseVel: gl.getUniformLocation(program, 'u_mouseVel'),
    banner: gl.getUniformLocation(program, 'u_banner'),
    windSpeed: gl.getUniformLocation(program, 'u_windSpeed'),
    foldAmp: gl.getUniformLocation(program, 'u_foldAmp'),
    sheen: gl.getUniformLocation(program, 'u_sheen'),
    weaveScale: gl.getUniformLocation(program, 'u_weaveScale'),
    gust: gl.getUniformLocation(program, 'u_gust'),
    palette: gl.getUniformLocation(program, 'u_palette'),
  };

  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTs) * 0.001, 0.05);
    lastTs = now;

    state.gust = Math.max(0, state.gust - dt * 0.9);
    state.velX *= 0.9;
    state.velY *= 0.9;

    const kt = (11.5 * state.windSpeed + state.gust * 16.0 + Math.hypot(state.velX, state.velY) * 18.0).toFixed(1);
    windReadout.textContent = `Gust Velocity: ${kt} kt`;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      const dpr = canvas.width / Math.max(canvas.clientWidth, 1);
      const r = bannerEl.getBoundingClientRect();

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.mouse, state.mouseX, state.mouseY);
      gl.uniform2f(locs.mouseVel, state.velX, state.velY);
      gl.uniform4f(
        locs.banner,
        r.left * dpr,
        (window.innerHeight - r.bottom) * dpr,
        r.width * dpr,
        r.height * dpr
      );
      gl.uniform1f(locs.windSpeed, state.windSpeed);
      gl.uniform1f(locs.foldAmp, state.foldAmp);
      gl.uniform1f(locs.sheen, state.sheen);
      gl.uniform1f(locs.weaveScale, state.weaveScale);
      gl.uniform1f(locs.gust, state.gust);
      gl.uniform1f(locs.palette, state.palette);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
