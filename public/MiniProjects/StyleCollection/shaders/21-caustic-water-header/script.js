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
uniform vec2 u_splashPos;
uniform float u_splashAge;
uniform float u_scale;
uniform float u_speed;
uniform float u_chromatic;
uniform float u_clarity;
uniform float u_depthMode;

float causticLayer(vec2 uv, float t) {
  vec2 p = mod(uv * 6.2831853, 6.2831853) - 250.0;
  vec2 i = p;
  float c = 1.0;
  float inten = 0.0055;

  for (int n = 0; n < 4; n++) {
    float timeOffset = t * (1.0 - (3.2 / float(n + 1)));
    i = p + vec2(
      cos(timeOffset - i.x) + sin(timeOffset + i.y),
      sin(timeOffset - i.y) + cos(timeOffset + i.x)
    );
    c += 1.0 / length(vec2(
      p.x / (sin(i.x + timeOffset) / inten),
      p.y / (cos(i.y + timeOffset) / inten)
    ));
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.38);
  return pow(abs(c), 7.5);
}

void main() {
  vec2 uv = v_uv;
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  float t = u_time * u_speed * 0.55;

  // Cursor wake + click ripple distortion
  vec2 dMouse = (uv - u_mouse) * aspect;
  float mDist = length(dMouse);
  vec2 refractWarp = normalize(dMouse + vec2(1e-5)) * sin(mDist * 26.0 - u_time * 4.5) * exp(-mDist * 4.2) * 0.018;

  if (u_splashAge < 4.0) {
    vec2 dSplash = (uv - u_splashPos) * aspect;
    float sDist = length(dSplash);
    float ring = exp(-abs(sDist - u_splashAge * 0.52) * 14.0) * exp(-u_splashAge * 1.1);
    refractWarp += normalize(dSplash + vec2(1e-5)) * sin((sDist - u_splashAge * 0.52) * 42.0) * ring * 0.04;
  }

  vec2 baseUv = (uv + refractWarp) * aspect * u_scale * 0.35;

  // Dual-layer RGB-dispersed caustics
  float disp = u_chromatic * 0.012;
  float cR = causticLayer(baseUv + vec2(disp, 0.0), t) + 0.55 * causticLayer(baseUv * 1.45 - vec2(0.18, 0.11), -t * 0.72);
  float cG = causticLayer(baseUv, t) + 0.55 * causticLayer(baseUv * 1.45 - vec2(0.18, 0.11), -t * 0.72);
  float cB = causticLayer(baseUv - vec2(disp, disp * 0.5), t) + 0.55 * causticLayer(baseUv * 1.45 - vec2(0.18, 0.11), -t * 0.72);

  vec3 caustics = vec3(cR, cG, cB) * u_clarity;

  // Ocean depth palettes
  vec3 deepCol = vec3(0.015, 0.09, 0.15);
  vec3 shallowCol = vec3(0.03, 0.30, 0.44);
  vec3 sunTint = vec3(0.45, 0.94, 1.0);

  if (u_depthMode > 1.5) {
    deepCol = vec3(0.02, 0.11, 0.10);
    shallowCol = vec3(0.05, 0.34, 0.28);
    sunTint = vec3(0.55, 1.0, 0.84);
  } else if (u_depthMode > 0.5) {
    deepCol = vec3(0.02, 0.04, 0.14);
    shallowCol = vec3(0.07, 0.15, 0.38);
    sunTint = vec3(0.52, 0.78, 1.0);
  }

  // Vertical water attenuation + soft god-ray sheen from top
  vec3 water = mix(deepCol, shallowCol, smoothstep(0.0, 1.0, uv.y));
  float sunFalloff = smoothstep(0.05, 0.95, uv.y);
  vec3 col = water + caustics * sunTint * (0.35 + 0.65 * sunFalloff);

  // Subtle bottom-left scrim so hero headline remains high-contrast
  float scrim = smoothstep(0.75, 0.0, uv.x) * smoothstep(0.85, 0.05, uv.y) * 0.34;
  col *= (1.0 - scrim);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const heroEl = document.getElementById('caustic-hero');
const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const splashBtn = document.getElementById('splash-btn');
const navItems = Array.from(document.querySelectorAll('.nav-item'));

const state = {
  scale: 2.2,
  speed: 1.0,
  chromatic: 1.1,
  clarity: 0.72,
  depthMode: 0.0,
  mouseX: 0.5,
  mouseY: 0.5,
  splashX: 0.5,
  splashY: 0.5,
  splashAge: 10.0,
  fallback: false,
};

navItems.forEach((item) => {
  item.addEventListener('click', (e) => {
    e.preventDefault();
    navItems.forEach((n) => n.classList.remove('is-active'));
    item.classList.add('is-active');
    state.depthMode = Number(item.dataset.depth) || 0;
  });
});

function dropRipple(nx, ny) {
  state.splashX = nx;
  state.splashY = ny;
  state.splashAge = 0.0;
}

splashBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  dropRipple(0.5 + (Math.random() - 0.5) * 0.3, 0.55);
});

heroEl.addEventListener('pointermove', (e) => {
  const r = heroEl.getBoundingClientRect();
  state.mouseX = (e.clientX - r.left) / Math.max(r.width, 1);
  state.mouseY = 1.0 - (e.clientY - r.top) / Math.max(r.height, 1);
});

heroEl.addEventListener('pointerdown', (e) => {
  const r = heroEl.getBoundingClientRect();
  dropRipple((e.clientX - r.left) / Math.max(r.width, 1), 1.0 - (e.clientY - r.top) / Math.max(r.height, 1));
});

initShaderHud({
  title: 'Caustic Water Header',
  badge: 'Dual Caustics',
  cssLimitNote:
    'CSS gradients and SVG filters cannot evaluate iterative dual-layer refractive caustic interference with RGB wavelength splitting at 60 fps.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'scale', label: 'Caustic Scale', min: 1.0, max: 4.5, step: 0.1, value: state.scale },
    { key: 'speed', label: 'Current Speed', min: 0.2, max: 2.4, step: 0.05, value: state.speed },
    { key: 'chromatic', label: 'RGB Dispersion', min: 0.0, max: 2.5, step: 0.05, value: state.chromatic },
    { key: 'clarity', label: 'Light Intensity', min: 0.2, max: 1.4, step: 0.05, value: state.clarity },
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
    splashPos: gl.getUniformLocation(program, 'u_splashPos'),
    splashAge: gl.getUniformLocation(program, 'u_splashAge'),
    scale: gl.getUniformLocation(program, 'u_scale'),
    speed: gl.getUniformLocation(program, 'u_speed'),
    chromatic: gl.getUniformLocation(program, 'u_chromatic'),
    clarity: gl.getUniformLocation(program, 'u_clarity'),
    depthMode: gl.getUniformLocation(program, 'u_depthMode'),
  };

  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTs) * 0.001, 0.05);
    lastTs = now;
    state.splashAge += dt;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.mouse, state.mouseX, state.mouseY);
      gl.uniform2f(locs.splashPos, state.splashX, state.splashY);
      gl.uniform1f(locs.splashAge, state.splashAge);
      gl.uniform1f(locs.scale, state.scale);
      gl.uniform1f(locs.speed, state.speed);
      gl.uniform1f(locs.chromatic, state.chromatic);
      gl.uniform1f(locs.clarity, state.clarity);
      gl.uniform1f(locs.depthMode, state.depthMode);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
