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
uniform float u_press;
uniform float u_sssStrength;
uniform float u_poreScale;
uniform float u_softness;
uniform float u_warmth;
uniform vec4 u_cards[3];

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float surfaceHeight(vec2 px, vec2 center, vec2 halfSize, float d) {
  // Cushioned dome profile
  float edge = clamp(-d / 52.0, 0.0, 1.0);
  float dome = sqrt(edge) * 1.15;

  // Organic breathing pulse
  float pulse = sin(u_time * 2.2) * 0.025;

  // Micro-pore texture
  float pores = noise(px * 0.055 * u_poreScale) * 0.055 + noise(px * 0.14 * u_poreScale) * 0.03;

  // Soft-body press indentation with raised viscoelastic rim around cursor
  vec2 mPx = u_mouse * u_res;
  float dist = length(px - mPx) / (56.0 * u_softness);
  float dimple = -exp(-dist * dist) * 0.95 * u_press;
  float bulge = exp(-pow(dist - 1.15, 2.0) * 3.5) * 0.22 * u_press;

  return dome + pulse + pores + dimple + bulge;
}

void main() {
  vec2 px = v_uv * u_res;

  // Warm dark ambient chamber
  vec2 p = (v_uv - 0.5) * vec2(u_res.x / u_res.y, 1.0);
  vec3 bg = mix(vec3(0.06, 0.035, 0.04), vec3(0.14, 0.065, 0.065), 1.0 - smoothstep(0.1, 1.15, length(p)));
  vec3 color = bg;

  for (int i = 0; i < 3; i++) {
    vec4 rect = u_cards[i];
    if (rect.z <= 1.0 || rect.w <= 1.0) continue;

    vec2 center = rect.xy + rect.zw * 0.5;
    vec2 halfSize = rect.zw * 0.5;
    float d = sdRoundRect(px - center, halfSize, 30.0);

    // Warm subsurface bounce shadow
    float sh = exp(-max(d, 0.0) * 0.045);
    color += vec3(0.32, 0.07, 0.06) * sh * 0.35;

    if (d < 1.5) {
      float eps = 2.0;
      float hL = surfaceHeight(px - vec2(eps, 0.0), center, halfSize, sdRoundRect(px - vec2(eps, 0.0) - center, halfSize, 30.0));
      float hR = surfaceHeight(px + vec2(eps, 0.0), center, halfSize, sdRoundRect(px + vec2(eps, 0.0) - center, halfSize, 30.0));
      float hD = surfaceHeight(px - vec2(0.0, eps), center, halfSize, sdRoundRect(px - vec2(0.0, eps) - center, halfSize, 30.0));
      float hU = surfaceHeight(px + vec2(0.0, eps), center, halfSize, sdRoundRect(px + vec2(0.0, eps) - center, halfSize, 30.0));

      vec3 normal = normalize(vec3((hL - hR) * 2.4, (hD - hU) * 2.4, 1.0));
      vec3 viewDir = vec3(0.0, 0.0, 1.0);

      // Cursor warm backlight + top key light
      vec3 lightDir = normalize(vec3((u_mouse * u_res - px) / max(u_res.y, 1.0) * 1.8 + vec2(0.25, 0.45), 0.72));
      float ndotl = dot(normal, lightDir);

      // Wrap lighting for soft organic shading
      float wrap = clamp((ndotl + 0.55) / 1.55, 0.0, 1.0);

      // Thickness approximation: thinner near edges and strongly thinned under pressed dimple
      float edgeThin = 1.0 - smoothstep(0.0, 62.0, -d);
      float mDist = length(px - u_mouse * u_res) / (95.0 * u_softness);
      float pressThin = exp(-mDist * mDist * 1.4) * u_press;
      float pressRing = exp(-pow(mDist - 0.85, 2.0) * 3.2) * u_press;
      float translucency = clamp(edgeThin * 0.65 + pressThin * 1.35 + 0.14, 0.0, 1.8);

      // Subsurface scattered blood-red hemoglobin glow (absorbs G/B, transmits deep crimson)
      vec3 deepCrimson = mix(vec3(0.76, 0.04, 0.05), vec3(0.92, 0.09, 0.06), u_warmth);
      vec3 hotBlood = vec3(1.0, 0.16, 0.10);
      vec3 baseSkin = mix(vec3(0.84, 0.60, 0.53), vec3(0.93, 0.72, 0.63), u_warmth);

      // Soft oily skin specular
      vec3 halfVec = normalize(lightDir + viewDir);
      float spec = pow(max(dot(normal, halfVec), 0.0), 22.0) * 0.24;

      vec3 bioCol = baseSkin * (0.36 + 0.64 * wrap) + vec3(1.0, 0.92, 0.86) * spec;

      // Edge subsurface warmth
      bioCol = mix(bioCol, deepCrimson * 1.15, clamp(edgeThin * 0.34 * u_sssStrength, 0.0, 0.65));

      // Strong blood-red subsurface translucency where tissue is compressed under pointer
      float redMix = clamp((pressThin * 0.85 + pressRing * 0.38) * u_sssStrength, 0.0, 0.92);
      bioCol = mix(bioCol, deepCrimson, redMix);
      bioCol += hotBlood * pressThin * (0.42 + 0.35 * sin(u_time * 5.2)) * u_sssStrength;

      // Fine capillary vein network revealed vividly inside pressed translucent zone
      float veins = smoothstep(0.46, 0.51, abs(noise(px * 0.026 + vec2(float(i) * 4.1)) - 0.5));
      bioCol = mix(bioCol, vec3(0.32, 0.01, 0.02), (1.0 - veins) * (pressThin * 0.75 + edgeThin * 0.18));

      float mask = smoothstep(1.5, -1.0, d);
      color = mix(color, clamp(bioCol, 0.0, 1.0), mask);
    }
  }

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const cardEls = Array.from(document.querySelectorAll('.bio-card'));
const hintEl = document.getElementById('press-hint');

const state = {
  sssStrength: 1.05,
  poreScale: 1.0,
  softness: 1.0,
  warmth: 0.55,
  mouseX: 0.5,
  mouseY: 0.5,
  press: 0.0,
  isDown: false,
  fallback: false,
};

window.addEventListener('pointermove', (e) => {
  state.mouseX = e.clientX / Math.max(window.innerWidth, 1);
  state.mouseY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.shud-root') || e.target.closest('.shud-back-pill')) return;
  state.isDown = true;
  hintEl.textContent = 'Compressing viscoelastic surface: subsurface scattering intensifies in thinned tissue.';
});

window.addEventListener('pointerup', () => {
  state.isDown = false;
  hintEl.textContent = 'Hold mouse button over any card to feel soft-body indentation.';
});

initShaderHud({
  title: 'Subsurface Bio-Tactile UI',
  badge: 'SSS + Soft-Body',
  cssLimitNote:
    'CSS shadows are flat 2D blurs and cannot simulate wrap-lighting, thickness-based subsurface scattering, micro-pore normals, or soft-body indentation.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'sssStrength', label: 'Subsurface Glow', min: 0.2, max: 2.0, step: 0.05, value: state.sssStrength },
    { key: 'poreScale', label: 'Micro-Pore Scale', min: 0.4, max: 2.2, step: 0.05, value: state.poreScale },
    { key: 'softness', label: 'Dimple Radius', min: 0.5, max: 1.8, step: 0.05, value: state.softness },
    { key: 'warmth', label: 'Dermis Warmth', min: 0.0, max: 1.0, step: 0.05, value: state.warmth },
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
    press: gl.getUniformLocation(program, 'u_press'),
    sssStrength: gl.getUniformLocation(program, 'u_sssStrength'),
    poreScale: gl.getUniformLocation(program, 'u_poreScale'),
    softness: gl.getUniformLocation(program, 'u_softness'),
    warmth: gl.getUniformLocation(program, 'u_warmth'),
    cards: gl.getUniformLocation(program, 'u_cards'),
  };

  const cardData = new Float32Array(12);

  function render(now) {
    const targetPress = state.isDown ? 1.0 : 0.0;
    state.press += (targetPress - state.press) * (state.isDown ? 0.22 : 0.08);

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
      gl.uniform1f(locs.press, state.press);
      gl.uniform1f(locs.sssStrength, state.sssStrength);
      gl.uniform1f(locs.poreScale, state.poreScale);
      gl.uniform1f(locs.softness, state.softness);
      gl.uniform1f(locs.warmth, state.warmth);
      gl.uniform4fv(locs.cards, cardData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
