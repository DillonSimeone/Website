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
uniform float u_sensitivity;
uniform float u_diffusion;
uniform float u_noiseGrain;
uniform float u_palette;
uniform vec4 u_mods[4];
uniform float u_temps[4];

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 ironbow(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.03, 0.02, 0.14);
  vec3 c1 = vec3(0.26, 0.05, 0.48);
  vec3 c2 = vec3(0.75, 0.12, 0.34);
  vec3 c3 = vec3(0.98, 0.52, 0.10);
  vec3 c4 = vec3(1.00, 0.98, 0.82);
  if (t < 0.25) return mix(c0, c1, t / 0.25);
  if (t < 0.52) return mix(c1, c2, (t - 0.25) / 0.27);
  if (t < 0.78) return mix(c2, c3, (t - 0.52) / 0.26);
  return mix(c3, c4, (t - 0.78) / 0.22);
}

vec3 arcticPalette(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.02, 0.06, 0.16);
  vec3 c1 = vec3(0.05, 0.32, 0.62);
  vec3 c2 = vec3(0.18, 0.78, 0.85);
  vec3 c3 = vec3(0.98, 0.66, 0.18);
  vec3 c4 = vec3(1.0, 0.96, 0.92);
  if (t < 0.3) return mix(c0, c1, t / 0.3);
  if (t < 0.6) return mix(c1, c2, (t - 0.3) / 0.3);
  if (t < 0.85) return mix(c2, c3, (t - 0.6) / 0.25);
  return mix(c3, c4, (t - 0.85) / 0.15);
}

void main() {
  vec2 px = v_uv * u_res;
  vec2 uv = v_uv;
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);

  // Ambient thermal floor with slight convection drift
  float heat = 0.08 + 0.04 * sin(uv.x * 6.0 + u_time * 0.4) * cos(uv.y * 5.0 - u_time * 0.3);

  // Live cursor body-heat emitter
  float mDist = length((uv - u_mouse) * aspect);
  heat += exp(-mDist * mDist * (18.0 / max(u_diffusion, 0.3))) * 0.58;

  // UI module heat signatures with soft outward thermal bleed
  for (int i = 0; i < 4; i++) {
    vec4 rect = u_mods[i];
    if (rect.z <= 1.0 || rect.w <= 1.0) continue;
    vec2 center = rect.xy + rect.zw * 0.5;
    vec2 halfSize = rect.zw * 0.5;
    float d = sdRoundRect(px - center, halfSize, 18.0);

    float inside = smoothstep(4.0, -14.0, d);
    float bleed = exp(-max(d, 0.0) / (28.0 * u_diffusion));
    float tVal = u_temps[i];
    heat += (inside * 0.55 + bleed * 0.45) * tVal;
  }

  // Microbolometer sensor grain + subtle scanlines
  float grain = (hash(floor(px * 0.5) + fract(u_time * 17.0)) - 0.5) * 0.07 * u_noiseGrain;
  float scan = sin(px.y * 1.4) * 0.015 * u_noiseGrain;

  float thermal = clamp(heat * u_sensitivity + grain + scan, 0.0, 1.0);

  vec3 color;
  if (u_palette > 1.5) {
    color = vec3(pow(thermal, 0.92));
  } else if (u_palette > 0.5) {
    color = arcticPalette(thermal);
  } else {
    color = ironbow(thermal);
  }

  // Subtle FLIR crosshair reticle near pointer
  vec2 rDiff = abs(px - u_mouse * u_res);
  float crossH = step(rDiff.y, 1.0) * step(rDiff.x, 14.0) * step(4.0, rDiff.x);
  float crossV = step(rDiff.x, 1.0) * step(rDiff.y, 14.0) * step(4.0, rDiff.y);
  color = mix(color, vec3(1.0), clamp(crossH + crossV, 0.0, 1.0) * 0.45);

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const modEls = Array.from(document.querySelectorAll('.thermal-module'));
const palBtns = Array.from(document.querySelectorAll('.pal-btn'));

const state = {
  sensitivity: 1.05,
  diffusion: 1.0,
  noiseGrain: 0.85,
  decayRate: 0.35,
  palette: 0.0,
  mouseX: 0.5,
  mouseY: 0.5,
  fallback: false,
  temps: [0.22, 0.18, 0.15, 0.12],
  hovered: [false, false, false, false],
};

palBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    palBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.palette = Number(btn.dataset.pal) || 0;
  });
});

modEls.forEach((el, idx) => {
  el.addEventListener('pointerenter', () => {
    state.hovered[idx] = true;
  });
  el.addEventListener('pointerleave', () => {
    state.hovered[idx] = false;
  });
  el.addEventListener('click', () => {
    state.temps[idx] = Math.min(1.0, state.temps[idx] + 0.45);
  });
});

window.addEventListener('pointermove', (e) => {
  state.mouseX = e.clientX / Math.max(window.innerWidth, 1);
  state.mouseY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

initShaderHud({
  title: 'Thermal Infrared FLIR',
  badge: 'False-Color LWIR',
  cssLimitNote:
    'CSS filters cannot map a continuous thermal heat-diffusion field across custom Ironbow/Arctic radiometric LUTs with real-time decay and sensor noise.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'sensitivity', label: 'Sensor Gain', min: 0.5, max: 1.8, step: 0.05, value: state.sensitivity },
    { key: 'diffusion', label: 'Heat Bleed Radius', min: 0.4, max: 2.0, step: 0.05, value: state.diffusion },
    { key: 'decayRate', label: 'Cooling Rate', min: 0.1, max: 1.0, step: 0.05, value: state.decayRate },
    { key: 'noiseGrain', label: 'Bolometer Grain', min: 0.0, max: 1.8, step: 0.05, value: state.noiseGrain },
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
    sensitivity: gl.getUniformLocation(program, 'u_sensitivity'),
    diffusion: gl.getUniformLocation(program, 'u_diffusion'),
    noiseGrain: gl.getUniformLocation(program, 'u_noiseGrain'),
    palette: gl.getUniformLocation(program, 'u_palette'),
    mods: gl.getUniformLocation(program, 'u_mods'),
    temps: gl.getUniformLocation(program, 'u_temps'),
  };

  const modData = new Float32Array(16);
  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTs) * 0.001, 0.05);
    lastTs = now;

    for (let i = 0; i < 4; i++) {
      if (state.hovered[i]) {
        state.temps[i] = Math.min(0.95, state.temps[i] + dt * 0.55);
      } else {
        state.temps[i] = Math.max(0.12, state.temps[i] - dt * state.decayRate * 0.45);
      }
      const deg = (22.0 + state.temps[i] * 72.0).toFixed(1);
      const tEl = document.getElementById(`temp-${i}`);
      if (tEl) tEl.textContent = `${deg} C`;
    }

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      const dpr = canvas.width / Math.max(canvas.clientWidth, 1);
      for (let i = 0; i < 4; i++) {
        const r = modEls[i].getBoundingClientRect();
        modData[i * 4 + 0] = r.left * dpr;
        modData[i * 4 + 1] = (window.innerHeight - r.bottom) * dpr;
        modData[i * 4 + 2] = r.width * dpr;
        modData[i * 4 + 3] = r.height * dpr;
      }

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.mouse, state.mouseX, state.mouseY);
      gl.uniform1f(locs.sensitivity, state.sensitivity);
      gl.uniform1f(locs.diffusion, state.diffusion);
      gl.uniform1f(locs.noiseGrain, state.noiseGrain);
      gl.uniform1f(locs.palette, state.palette);
      gl.uniform4fv(locs.mods, modData);
      gl.uniform1fv(locs.temps, state.temps);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
