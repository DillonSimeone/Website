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
uniform float u_spikeFreq;
uniform float u_fieldStrength;
uniform float u_gloss;
uniform float u_polarity;
uniform float u_surge;

// Hexagonal Rosensweig spike lattice
float hexSpikes(vec2 p) {
  vec2 k1 = vec2(1.0, 0.0);
  vec2 k2 = vec2(0.5, 0.8660254);
  vec2 k3 = vec2(-0.5, 0.8660254);
  float w = cos(dot(p, k1)) + cos(dot(p, k2)) + cos(dot(p, k3));
  return pow(max(0.0, (w + 1.5) / 4.5), 2.6);
}

float ferroHeight(vec2 uv) {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 d = (uv - u_mouse) * aspect;
  float r = length(d);
  float angle = atan(d.y, d.x);

  // Magnetic field envelope around cursor
  float field = exp(-r * r * 5.8) * (u_fieldStrength + u_surge * 1.1);

  // Radial ridges + hexagonal Rosensweig spikes pulled toward magnet
  vec2 pulled = d * u_spikeFreq * 18.0 - normalize(d + vec2(1e-5)) * u_time * 1.4 * u_polarity;
  float spikes = hexSpikes(pulled) * field * 1.45;
  float radialRibs = (0.5 + 0.5 * cos(angle * 14.0 + r * 26.0 - u_time * 2.5 * u_polarity)) * exp(-r * 3.8) * field * 0.55;

  // Ambient ferrofluid pool waves across the viewport
  vec2 p = uv * aspect * 4.5;
  float pool = sin(p.x * 2.1 + u_time * 0.6) * cos(p.y * 1.9 - u_time * 0.5) * 0.08;
  float dome = u_polarity * exp(-r * r * 7.5) * 0.42 * (u_fieldStrength + u_surge * 0.7);

  return pool + dome + spikes + radialRibs;
}

void main() {
  vec2 uv = v_uv;
  vec2 eps = vec2(1.5 / max(u_res.x, 1.0), 1.5 / max(u_res.y, 1.0));

  float hC = ferroHeight(uv);
  float hR = ferroHeight(uv + vec2(eps.x, 0.0));
  float hU = ferroHeight(uv + vec2(0.0, eps.y));

  vec3 normal = normalize(vec3((hC - hR) * 16.0, (hC - hU) * 16.0, 1.0));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 refl = reflect(-viewDir, normal);

  // Obsidian-chrome reflection environment
  float skyBand = smoothstep(0.05, 0.62, refl.y);
  float rimBand = smoothstep(0.35, 0.9, abs(refl.x));
  vec3 baseOil = vec3(0.025, 0.03, 0.042);
  vec3 env = mix(baseOil, vec3(0.24, 0.30, 0.38), skyBand * 0.65);
  env += vec3(0.45, 0.78, 1.0) * rimBand * smoothstep(-0.2, 0.6, refl.y) * 0.38;

  // Sharp dual studio highlights on spike crests
  vec3 l1 = normalize(vec3(0.55, 0.72, 0.85));
  vec3 l2 = normalize(vec3(-0.65, -0.35, 0.75));
  float spec1 = pow(max(dot(normal, normalize(l1 + viewDir)), 0.0), 48.0 * u_gloss);
  float spec2 = pow(max(dot(normal, normalize(l2 + viewDir)), 0.0), 28.0 * u_gloss);

  float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 3.2);
  vec3 color = env * (0.65 + 0.55 * clamp(hC + 0.5, 0.0, 1.5));
  color += vec3(0.92, 0.97, 1.0) * spec1 * 1.15;
  color += vec3(0.42, 0.72, 1.0) * spec2 * 0.52;
  color += vec3(0.55, 0.82, 1.0) * fresnel * 0.36;

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const fluxReadout = document.getElementById('flux-readout');
const polarityBtns = Array.from(document.querySelectorAll('[data-polarity]'));
const pulseBtn = document.getElementById('pulse-coil');

const state = {
  spikeFreq: 1.35,
  fieldStrength: 1.25,
  gloss: 1.1,
  polarity: 1.0,
  surge: 0.0,
  mouseX: 0.5,
  mouseY: 0.45,
  targetX: 0.5,
  targetY: 0.45,
  fallback: false,
};

polarityBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    polarityBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.polarity = Number(btn.dataset.polarity) || 1.0;
  });
});

pulseBtn.addEventListener('click', () => {
  state.surge = 1.4;
});

window.addEventListener('pointermove', (e) => {
  state.targetX = e.clientX / Math.max(window.innerWidth, 1);
  state.targetY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

initShaderHud({
  title: 'Magnetic Ferrofluid',
  badge: 'Rosensweig Spikes',
  cssLimitNote:
    'CSS radial gradients cannot form hexagonal Rosensweig magnetic spike heightfields or compute real-time surface normals for obsidian specular reflections.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'spikeFreq', label: 'Spike Lattice Freq', min: 0.6, max: 2.5, step: 0.05, value: state.spikeFreq },
    { key: 'fieldStrength', label: 'Magnetic Flux', min: 0.4, max: 2.2, step: 0.05, value: state.fieldStrength },
    { key: 'gloss', label: 'Specular Tightness', min: 0.4, max: 2.0, step: 0.05, value: state.gloss },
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
    spikeFreq: gl.getUniformLocation(program, 'u_spikeFreq'),
    fieldStrength: gl.getUniformLocation(program, 'u_fieldStrength'),
    gloss: gl.getUniformLocation(program, 'u_gloss'),
    polarity: gl.getUniformLocation(program, 'u_polarity'),
    surge: gl.getUniformLocation(program, 'u_surge'),
  };

  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTs) * 0.001, 0.05);
    lastTs = now;

    state.surge = Math.max(0, state.surge - dt * 1.35);
    state.mouseX += (state.targetX - state.mouseX) * 0.14;
    state.mouseY += (state.targetY - state.mouseY) * 0.14;

    const tesla = (state.fieldStrength * 1.12 + state.surge * 1.3).toFixed(2);
    fluxReadout.textContent = `Field: ${tesla} Tesla`;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.mouse, state.mouseX, state.mouseY);
      gl.uniform1f(locs.spikeFreq, state.spikeFreq);
      gl.uniform1f(locs.fieldStrength, state.fieldStrength);
      gl.uniform1f(locs.gloss, state.gloss);
      gl.uniform1f(locs.polarity, state.polarity);
      gl.uniform1f(locs.surge, state.surge);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
