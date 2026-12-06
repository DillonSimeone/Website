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
uniform float u_rayExposure;
uniform float u_rayDecay;
uniform float u_fogDensity;
uniform float u_mood;
uniform vec4 u_cards[3];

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
    p = p * 2.05 + vec2(1.7, 3.2);
    a *= 0.5;
  }
  return v;
}

float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float sampleOccluder(vec2 px) {
  float occ = 0.0;
  for (int i = 0; i < 3; i++) {
    vec4 rect = u_cards[i];
    if (rect.z <= 1.0 || rect.w <= 1.0) continue;
    vec2 center = rect.xy + rect.zw * 0.5;
    vec2 halfSize = rect.zw * 0.5;
    float d = sdRoundRect(px - center, halfSize, 20.0);
    occ = max(occ, smoothstep(4.0, -4.0, d));
  }
  return occ;
}

void main() {
  vec2 uv = v_uv;
  vec2 px = uv * u_res;
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 lightPx = u_mouse * u_res;

  // Drifting volumetric haze
  vec2 fogUv = uv * aspect * 2.6 + vec2(u_time * 0.04, -u_time * 0.025);
  float haze = fbm(fogUv) * 0.65 + fbm(fogUv * 2.1 - vec2(u_time * 0.06)) * 0.35;

  // Radial crepuscular ray march toward cursor light source
  const int STEPS = 28;
  vec2 stepVec = (lightPx - px) / float(STEPS);
  vec2 samplePx = px;
  float illumDecay = 1.0;
  float rays = 0.0;

  for (int i = 0; i < STEPS; i++) {
    samplePx += stepVec;
    float occ = sampleOccluder(samplePx);
    float transmit = 1.0 - occ;
    float distLight = length((samplePx - lightPx) / max(u_res.y, 1.0));
    float sourceGlow = exp(-distLight * 3.1);
    rays += transmit * sourceGlow * illumDecay;
    illumDecay *= u_rayDecay;
  }
  rays = (rays / float(STEPS)) * u_rayExposure * (0.55 + 0.85 * haze * u_fogDensity);

  // Direct Mie halo around cursor light
  float dDirect = length((uv - u_mouse) * aspect);
  float mie = exp(-dDirect * 3.8) * 0.55 + exp(-dDirect * 14.0) * 0.65;

  // Atmosphere color moods
  vec3 bgDark = vec3(0.03, 0.035, 0.055);
  vec3 fogTint = vec3(0.14, 0.11, 0.09);
  vec3 rayCol = vec3(1.0, 0.78, 0.45);

  if (u_mood > 1.5) {
    bgDark = vec3(0.035, 0.025, 0.065);
    fogTint = vec3(0.14, 0.08, 0.22);
    rayCol = vec3(0.76, 0.52, 1.0);
  } else if (u_mood > 0.5) {
    bgDark = vec3(0.02, 0.045, 0.075);
    fogTint = vec3(0.07, 0.16, 0.22);
    rayCol = vec3(0.45, 0.90, 1.0);
  }

  vec3 color = mix(bgDark, fogTint, haze * 0.55 * u_fogDensity);
  color += rayCol * (rays * 2.1 + mie * 0.75);

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const cardEls = Array.from(document.querySelectorAll('.atmo-card'));
const moodBtns = Array.from(document.querySelectorAll('.mood-btn'));

const state = {
  rayExposure: 1.35,
  rayDecay: 0.94,
  fogDensity: 1.05,
  mood: 0.0,
  mouseX: 0.5,
  mouseY: 0.72,
  targetX: 0.5,
  targetY: 0.72,
  fallback: false,
};

moodBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    moodBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.mood = Number(btn.dataset.mood) || 0;
  });
});

window.addEventListener('pointermove', (e) => {
  state.targetX = e.clientX / Math.max(window.innerWidth, 1);
  state.targetY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

initShaderHud({
  title: 'Volumetric Fog & God-Rays',
  badge: 'Raymarched Shafts',
  cssLimitNote:
    'CSS drop-shadows cannot march radial occlusion rays from a dynamic light source behind DOM cards through multi-octave atmospheric fog.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'rayExposure', label: 'Ray Exposure', min: 0.4, max: 2.5, step: 0.05, value: state.rayExposure },
    { key: 'rayDecay', label: 'Shaft Length', min: 0.86, max: 0.98, step: 0.005, value: state.rayDecay },
    { key: 'fogDensity', label: 'Fog Density', min: 0.3, max: 1.8, step: 0.05, value: state.fogDensity },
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
    rayExposure: gl.getUniformLocation(program, 'u_rayExposure'),
    rayDecay: gl.getUniformLocation(program, 'u_rayDecay'),
    fogDensity: gl.getUniformLocation(program, 'u_fogDensity'),
    mood: gl.getUniformLocation(program, 'u_mood'),
    cards: gl.getUniformLocation(program, 'u_cards'),
  };

  const cardData = new Float32Array(12);

  function render(now) {
    state.mouseX += (state.targetX - state.mouseX) * 0.1;
    state.mouseY += (state.targetY - state.mouseY) * 0.1;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      const dpr = canvas.width / Math.max(canvas.clientWidth, 1);
      for (let i = 0; i < 3; i++) {
        const r = cardEls[i].getBoundingClientRect();
        cardData[i * 4 + 0] = r.left * dpr;
        cardData[i * 4 + 1] = (window.innerHeight - r.bottom) * dpr;
        cardData[i * 4 + 2] = r.width * dpr;
        cardData[i * 4 + 3] = r.height * dpr;
      }

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.mouse, state.mouseX, state.mouseY);
      gl.uniform1f(locs.rayExposure, state.rayExposure);
      gl.uniform1f(locs.rayDecay, state.rayDecay);
      gl.uniform1f(locs.fogDensity, state.fogDensity);
      gl.uniform1f(locs.mood, state.mood);
      gl.uniform4fv(locs.cards, cardData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
