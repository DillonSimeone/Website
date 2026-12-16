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
uniform float u_gratingFreq;
uniform float u_tiltGain;
uniform float u_foilSheen;
uniform float u_guilloche;
uniform vec4 u_cards[2];

float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

// Spectral rainbow palette approximating first-order diffraction wavelengths
vec3 spectralColor(float t) {
  vec3 c = 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
  return pow(clamp(c, 0.0, 1.0), vec3(0.85));
}

void main() {
  vec2 px = v_uv * u_res;
  vec2 p = (v_uv - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec3 bg = mix(vec3(0.03, 0.035, 0.06), vec3(0.08, 0.09, 0.14), 1.0 - smoothstep(0.1, 1.2, length(p)));
  vec3 color = bg;

  vec2 tilt = (u_mouse - 0.5) * 2.0 * u_tiltGain;

  for (int i = 0; i < 2; i++) {
    vec4 rect = u_cards[i];
    if (rect.z <= 1.0 || rect.w <= 1.0) continue;

    vec2 center = rect.xy + rect.zw * 0.5;
    vec2 halfSize = rect.zw * 0.5;
    float d = sdRoundRect(px - center, halfSize, 24.0);

    // Subtle holographic aura behind card
    float glow = exp(-max(d, 0.0) * 0.04) * 0.25;
    color += spectralColor(v_uv.x * 0.6 + tilt.x * 0.4 + float(i) * 0.35) * glow;

    if (d < 1.5) {
      vec2 uv = (px - rect.xy) / rect.zw;
      vec2 centered = uv - 0.5;
      float r = length(centered);
      float ang = atan(centered.y, centered.x);

      // Embossed guilloche security pattern + micro-grating grooves
      float rings = sin(r * 48.0 * u_guilloche + sin(ang * 12.0) * 1.4);
      float diag = sin((uv.x * 0.7 + uv.y * 0.7) * 85.0 * u_gratingFreq);
      float pattern = mix(diag, rings, float(i) * 0.55 + 0.35);

      // Diffraction grating phase depends on viewing tilt + groove orientation
      vec2 grooveDir = normalize(vec2(cos(ang + float(i) * 0.8), sin(ang + float(i) * 0.8)));
      float pathDiff = dot(tilt, grooveDir) * 1.25 + (uv.x * 0.85 + uv.y * 0.55) * u_gratingFreq;
      vec3 rainbow = spectralColor(pathDiff + pattern * 0.08 + u_time * 0.04);

      // Brushed silver metallic foil base
      float brush = sin(uv.y * 220.0) * 0.04 + sin(uv.x * 40.0 + tilt.x * 4.0) * 0.06;
      vec3 foilBase = vec3(0.16, 0.18, 0.24) + brush;

      // Specular glare sweep across the card with pointer tilt
      vec2 glarePos = vec2(0.5 + tilt.x * 0.35, 0.5 + tilt.y * 0.35);
      float glare = exp(-dot(uv - glarePos, uv - glarePos) * 7.5);

      vec3 holo = mix(foilBase, rainbow, 0.48 * u_foilSheen + glare * 0.38);
      holo += vec3(1.0) * glare * 0.32 * u_foilSheen;
      holo *= (0.86 + 0.14 * pattern);

      // Darken slightly in lower half for crisp card text readability
      holo *= mix(0.68, 1.0, smoothstep(0.05, 0.75, uv.y));

      // Crisp inner metallic border
      float rim = smoothstep(-5.0, -1.0, d);
      holo += rainbow * rim * 0.55;

      float mask = smoothstep(1.5, -1.0, d);
      color = mix(color, clamp(holo, 0.0, 1.0), mask);
    }
  }

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const cardEls = Array.from(document.querySelectorAll('.holo-card'));

const state = {
  gratingFreq: 1.2,
  tiltGain: 1.15,
  foilSheen: 1.1,
  guilloche: 1.0,
  mouseX: 0.5,
  mouseY: 0.5,
  targetX: 0.5,
  targetY: 0.5,
  fallback: false,
};

window.addEventListener('pointermove', (e) => {
  state.targetX = e.clientX / Math.max(window.innerWidth, 1);
  state.targetY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

initShaderHud({
  title: 'Holographic Foil Badge',
  badge: 'Diffraction Grating',
  cssLimitNote:
    'CSS conic gradients cannot simulate viewing-angle diffraction grating equations or embossed radial guilloche phase shifts per pixel.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'gratingFreq', label: 'Grating Density', min: 0.4, max: 2.6, step: 0.05, value: state.gratingFreq },
    { key: 'tiltGain', label: 'Tilt Sensitivity', min: 0.3, max: 2.2, step: 0.05, value: state.tiltGain },
    { key: 'foilSheen', label: 'Spectral Sheen', min: 0.2, max: 1.8, step: 0.05, value: state.foilSheen },
    { key: 'guilloche', label: 'Guilloche Rings', min: 0.4, max: 2.0, step: 0.05, value: state.guilloche },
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
    gratingFreq: gl.getUniformLocation(program, 'u_gratingFreq'),
    tiltGain: gl.getUniformLocation(program, 'u_tiltGain'),
    foilSheen: gl.getUniformLocation(program, 'u_foilSheen'),
    guilloche: gl.getUniformLocation(program, 'u_guilloche'),
    cards: gl.getUniformLocation(program, 'u_cards'),
  };

  const cardData = new Float32Array(8);

  function render(now) {
    state.mouseX += (state.targetX - state.mouseX) * 0.14;
    state.mouseY += (state.targetY - state.mouseY) * 0.14;

    const tiltX = (state.mouseY - 0.5) * 10;
    const tiltY = (state.mouseX - 0.5) * -10;
    cardEls.forEach((el) => {
      el.style.transform = `perspective(900px) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg)`;
    });

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      const dpr = canvas.width / Math.max(canvas.clientWidth, 1);
      for (let i = 0; i < 2; i++) {
        const r = cardEls[i].getBoundingClientRect();
        cardData[i * 4 + 0] = r.left * dpr;
        cardData[i * 4 + 1] = (window.innerHeight - r.bottom) * dpr;
        cardData[i * 4 + 2] = r.width * dpr;
        cardData[i * 4 + 3] = r.height * dpr;
      }

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.mouse, state.mouseX, state.mouseY);
      gl.uniform1f(locs.gratingFreq, state.gratingFreq);
      gl.uniform1f(locs.tiltGain, state.tiltGain);
      gl.uniform1f(locs.foilSheen, state.foilSheen);
      gl.uniform1f(locs.guilloche, state.guilloche);
      gl.uniform4fv(locs.cards, cardData);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
