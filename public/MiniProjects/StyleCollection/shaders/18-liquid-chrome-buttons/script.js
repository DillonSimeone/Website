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
uniform float u_rippleAmp;
uniform float u_tension;
uniform float u_envContrast;
uniform float u_iridescence;
uniform vec4 u_btns[4];
uniform vec4 u_impacts[4]; // xy = impact px, z = age (s), w = strength

float sdPill(vec2 p, vec2 halfSize) {
  float r = min(halfSize.x, halfSize.y);
  vec2 q = abs(p) - (halfSize - vec2(r));
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 sampleStudioEnv(vec3 refl) {
  // Procedural high-contrast studio softboxes for liquid chrome reflection
  float y = refl.y;
  float x = refl.x;
  float band1 = smoothstep(0.15, 0.65, y) * smoothstep(0.95, 0.35, abs(x - 0.18));
  float band2 = smoothstep(-0.35, -0.02, y) * (1.0 - smoothstep(0.02, 0.25, y));
  float rimLight = smoothstep(0.42, 0.85, abs(x)) * smoothstep(-0.2, 0.6, y);

  vec3 darkBase = vec3(0.09, 0.11, 0.16);
  vec3 horizon = vec3(0.32, 0.38, 0.48);
  vec3 softbox = vec3(0.98, 0.99, 1.0);
  vec3 coolRim = vec3(0.55, 0.82, 1.0);
  vec3 warmBounce = vec3(0.95, 0.78, 0.68);

  vec3 env = mix(darkBase, horizon, smoothstep(-0.6, 0.5, y));
  env = mix(env, softbox, clamp(band1 * 1.15, 0.0, 1.0));
  env = mix(env, darkBase * 0.4, band2 * 0.78);
  env += coolRim * rimLight * 0.42;
  env += warmBounce * smoothstep(-0.85, -0.25, y) * 0.18;

  // Contrast curve
  env = pow(clamp(env, 0.0, 1.0), vec3(u_envContrast));
  return env;
}

float rippleHeight(vec2 px, vec2 center, vec2 halfSize, vec4 impact) {
  float h = 0.0;
  // Subtle ambient mercury breathing
  vec2 rel = (px - center) / max(halfSize.y, 1.0);
  h += sin(rel.x * 3.2 + u_time * 1.6) * cos(rel.y * 2.8 - u_time * 1.2) * 0.015;

  // Cursor proximity bulge
  float mDist = length(px - u_mouse * u_res);
  h += exp(-mDist * 0.012) * 0.09 * u_rippleAmp;

  // Click / hover capillary wave ring
  if (impact.w > 0.001) {
    float dist = length(px - impact.xy);
    float waveFront = impact.z * 280.0;
    float env = exp(-abs(dist - waveFront) * 0.032) * exp(-impact.z * 1.8) * impact.w;
    h += sin((dist - waveFront) * 0.16 * u_tension) * env * 0.35 * u_rippleAmp;
  }
  return h;
}

void main() {
  vec2 px = v_uv * u_res;
  vec2 uv = v_uv;

  // Brushed dark studio backdrop
  vec2 p = (uv - 0.5) * vec2(u_res.x / u_res.y, 1.0);
  float vignette = 1.0 - smoothstep(0.25, 1.25, length(p));
  vec3 bg = mix(vec3(0.035, 0.045, 0.07), vec3(0.09, 0.11, 0.16), vignette);
  float brush = sin(px.y * 0.8 + sin(px.x * 0.02)) * 0.01;
  bg += brush;

  vec3 color = bg;

  for (int i = 0; i < 4; i++) {
    vec4 b = u_btns[i];
    if (b.z <= 1.0 || b.w <= 1.0) continue;

    vec2 center = b.xy + b.zw * 0.5;
    vec2 halfSize = b.zw * 0.5;
    float d = sdPill(px - center, halfSize);

    // Contact shadow beneath floating mercury pill
    float shadow = exp(-max(d, 0.0) * 0.06) * 0.55;
    color *= (1.0 - shadow * 0.65);

    if (d < 1.5) {
      float eps = 2.0;
      float dX = sdPill(px + vec2(eps, 0.0) - center, halfSize) - sdPill(px - vec2(eps, 0.0) - center, halfSize);
      float dY = sdPill(px + vec2(0.0, eps) - center, halfSize) - sdPill(px - vec2(0.0, eps) - center, halfSize);

      // Meniscus surface tension dome near pill boundary
      float meniscus = smoothstep(-halfSize.y * 0.72, 0.0, d);
      vec2 domeGrad = normalize(vec2(dX, dY) + vec2(1e-5)) * pow(meniscus, 1.65) * 1.15;

      // Finite difference of capillary wave heightfield
      float hL = rippleHeight(px - vec2(eps, 0.0), center, halfSize, u_impacts[i]);
      float hR = rippleHeight(px + vec2(eps, 0.0), center, halfSize, u_impacts[i]);
      float hD = rippleHeight(px - vec2(0.0, eps), center, halfSize, u_impacts[i]);
      float hU = rippleHeight(px + vec2(0.0, eps), center, halfSize, u_impacts[i]);
      vec2 waveGrad = vec2(hR - hL, hU - hD) * 5.2;

      vec3 normal = normalize(vec3(-(domeGrad + waveGrad), 1.0));
      vec3 viewDir = vec3(0.0, 0.0, 1.0);
      vec3 refl = reflect(-viewDir, normal);

      vec3 chrome = sampleStudioEnv(refl);

      // Subtle thin-film iridescence on grazing angles
      float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 3.0);
      vec3 irid = 0.5 + 0.5 * cos(6.2831 * (fresnel * 1.4 + refl.x * 0.35 + vec3(0.0, 0.33, 0.67)));
      chrome = mix(chrome, chrome * (0.75 + 0.55 * irid), fresnel * u_iridescence);

      // Specular glint tracking pointer
      vec3 lightDir = normalize(vec3((u_mouse * u_res - px) / max(u_res.y, 1.0) * 2.2, 0.75));
      float spec = pow(max(dot(reflect(-lightDir, normal), viewDir), 0.0), 42.0);
      chrome += vec3(1.0) * spec * 0.55;

      float mask = smoothstep(1.5, -1.0, d);
      color = mix(color, chrome, mask);
    }
  }

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const statusEl = document.getElementById('status-line');
const btnEls = Array.from(document.querySelectorAll('.chrome-btn'));

const state = {
  rippleAmp: 1.15,
  tension: 1.2,
  envContrast: 1.15,
  iridescence: 0.45,
  mouseX: 0.5,
  mouseY: 0.5,
  fallback: false,
  impacts: [
    { x: 0, y: 0, age: 10, strength: 0 },
    { x: 0, y: 0, age: 10, strength: 0 },
    { x: 0, y: 0, age: 10, strength: 0 },
    { x: 0, y: 0, age: 10, strength: 0 },
  ],
};

function triggerImpact(idx, clientX, clientY, strength, label) {
  const dpr = canvas.width / Math.max(canvas.clientWidth, 1);
  state.impacts[idx] = {
    x: clientX * dpr,
    y: (window.innerHeight - clientY) * dpr,
    age: 0,
    strength,
  };
  if (label && statusEl) {
    statusEl.textContent = label;
  }
}

btnEls.forEach((btn, idx) => {
  const name = btn.querySelector('.btn-label')?.textContent || `Control ${idx + 1}`;
  btn.addEventListener('pointerenter', (e) => {
    triggerImpact(idx, e.clientX, e.clientY, 0.65, `Hovering "${name}": capillary meniscus excited.`);
  });
  btn.addEventListener('click', (e) => {
    triggerImpact(idx, e.clientX, e.clientY, 1.35, `Triggered "${name}": high-amplitude mercury shockwave.`);
  });
});

window.addEventListener('pointermove', (e) => {
  state.mouseX = e.clientX / Math.max(window.innerWidth, 1);
  state.mouseY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

initShaderHud({
  title: 'Liquid Chrome Buttons',
  badge: 'Capillary + EnvMap',
  cssLimitNote:
    'CSS linear gradients approximate static chrome, but cannot evaluate dynamic capillary wave heightfields or per-pixel reflected studio environment maps.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'rippleAmp', label: 'Ripple Amplitude', min: 0.2, max: 2.2, step: 0.05, value: state.rippleAmp },
    { key: 'tension', label: 'Surface Tension Freq', min: 0.5, max: 2.5, step: 0.05, value: state.tension },
    { key: 'envContrast', label: 'Chrome Contrast', min: 0.65, max: 1.8, step: 0.05, value: state.envContrast },
    { key: 'iridescence', label: 'Thin-Film Sheen', min: 0.0, max: 1.0, step: 0.05, value: state.iridescence },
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
    rippleAmp: gl.getUniformLocation(program, 'u_rippleAmp'),
    tension: gl.getUniformLocation(program, 'u_tension'),
    envContrast: gl.getUniformLocation(program, 'u_envContrast'),
    iridescence: gl.getUniformLocation(program, 'u_iridescence'),
    btns: gl.getUniformLocation(program, 'u_btns'),
    impacts: gl.getUniformLocation(program, 'u_impacts'),
  };

  const btnData = new Float32Array(16);
  const impactData = new Float32Array(16);
  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTs) * 0.001, 0.05);
    lastTs = now;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      const dpr = canvas.width / Math.max(canvas.clientWidth, 1);
      for (let i = 0; i < 4; i++) {
        const r = btnEls[i].getBoundingClientRect();
        btnData[i * 4 + 0] = r.left * dpr;
        btnData[i * 4 + 1] = (window.innerHeight - r.bottom) * dpr;
        btnData[i * 4 + 2] = r.width * dpr;
        btnData[i * 4 + 3] = r.height * dpr;

        const imp = state.impacts[i];
        imp.age += dt;
        if (imp.age > 4.0) imp.strength = 0;
        impactData[i * 4 + 0] = imp.x;
        impactData[i * 4 + 1] = imp.y;
        impactData[i * 4 + 2] = imp.age;
        impactData[i * 4 + 3] = imp.strength;
      }

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.mouse, state.mouseX, state.mouseY);
      gl.uniform1f(locs.rippleAmp, state.rippleAmp);
      gl.uniform1f(locs.tension, state.tension);
      gl.uniform1f(locs.envContrast, state.envContrast);
      gl.uniform1f(locs.iridescence, state.iridescence);
      gl.uniform4fv(locs.btns, btnData);
      gl.uniform4fv(locs.impacts, impactData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
