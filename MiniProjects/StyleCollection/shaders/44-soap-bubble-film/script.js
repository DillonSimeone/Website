import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_time;
uniform vec4 u_cards[3];
uniform float u_thickness;
uniform float u_swirl;
uniform float u_fresnel;
uniform float u_iridescence;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.02;
    a *= 0.5;
  }
  return v;
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Thin-film spectral interference approximation across R, G, B wavelengths
vec3 thinFilmColor(float opd) {
  vec3 wavelengths = vec3(0.65, 0.53, 0.45);
  vec3 phase = (6.28318 * opd) / wavelengths + vec3(0.0, 0.9, 1.9) * u_iridescence;
  return 0.5 + 0.5 * cos(phase);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 m = vec2((u_mouse.x - 0.5) * aspect, u_mouse.y - 0.5);

  // Dark studio backdrop with soft ambient bokeh gradients
  vec3 bg = vec3(0.032, 0.04, 0.072);
  bg += vec3(0.06, 0.08, 0.14) * exp(-length(p - vec2(-0.45, 0.25)) * 1.6);
  bg += vec3(0.09, 0.04, 0.11) * exp(-length(p - vec2(0.48, -0.22)) * 1.6);

  // Subtle floating background soap bubbles
  for (int b = 0; b < 3; b++) {
    float fb = float(b);
    vec2 bc = vec2(
      sin(u_time * 0.28 + fb * 2.2) * 0.58 * aspect * 0.65,
      cos(u_time * 0.22 + fb * 1.9) * 0.34
    );
    float br = 0.09 + fb * 0.035;
    float bd = length(p - bc);
    if (bd < br) {
      float nd = bd / br;
      float fr = pow(nd, 3.0);
      float swirlVal = fbm((p - bc) * 14.0 + u_time * 0.4);
      vec3 irid = thinFilmColor(swirlVal * 0.8 + nd * 0.6 + u_thickness * 0.4);
      bg = mix(bg, irid, fr * 0.55 + 0.08);
      bg += vec3(1.0) * smoothstep(0.95, 1.0, nd) * 0.35;
    }
  }

  vec3 col = bg;

  // Render thin-film iridescent soap-bubble membranes over each modal card rect
  for (int i = 0; i < 3; i++) {
    vec4 c = u_cards[i];
    if (c.z > 0.001) {
      vec2 center = vec2((c.x - 0.5) * aspect, c.y - 0.5);
      vec2 halfSz = vec2(c.z * aspect * 0.5, c.w * 0.5);
      float radius = 0.038;
      float d = sdRoundBox(p - center, halfSz, radius);

      if (d < 0.025) {
        float inside = smoothstep(0.004, -0.004, d);

        // Edge-proximity dome for Fresnel grazing angle
        float edgeDist = clamp(-d / max(min(halfSz.x, halfSz.y), 0.05), 0.0, 1.0);
        float grazing = pow(1.0 - edgeDist, 2.4);

        // Pointer stir displaces the fluid thickness map
        vec2 toMouse = p - m;
        float mouseInfluence = exp(-dot(toMouse, toMouse) * 14.0);
        vec2 local = (p - center) * 3.8;
        vec2 q = vec2(
          fbm(local + vec2(u_time * 0.22 * u_swirl, float(i) * 1.7)),
          fbm(local + vec2(-u_time * 0.18 * u_swirl, float(i) * 3.1 + 2.4))
        );
        float thick = fbm(local + q * (1.8 * u_swirl) + toMouse * mouseInfluence * 3.5);
        float opd = thick * u_thickness + grazing * 0.65 + mouseInfluence * 0.35;

        vec3 film = thinFilmColor(opd);

        // Glossy transparent Fresnel rim + studio softbox specular
        float rimGlow = smoothstep(0.012, 0.0, abs(d)) * (0.65 + 0.55 * u_fresnel);
        vec2 topLight = (p - center) - vec2(-halfSz.x * 0.45, halfSz.y * 0.55);
        float spec = exp(-dot(topLight, topLight) * 42.0) * 0.42 * u_fresnel;

        // Combine transparent glass body with vivid interference rim
        float opacity = (0.16 + grazing * 0.58 * u_fresnel);
        vec3 bubbleCol = mix(bg * 1.15, film * 1.15, clamp(opacity, 0.0, 0.88));
        bubbleCol += vec3(0.95, 0.98, 1.0) * spec;

        col = mix(col, bubbleCol, inside);
        col += mix(vec3(0.95), film, 0.65) * rimGlow;
      }
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const cards = Array.from(document.querySelectorAll('[data-bubble-card]'));

const state = {
  thickness: 1.45,
  swirl: 1.05,
  fresnel: 1.15,
  iridescence: 1.0,
  fallback: false,
};

const targetMouse = { x: 0.5, y: 0.5 };
const smoothMouse = { x: 0.5, y: 0.5 };

window.addEventListener('pointermove', (e) => {
  targetMouse.x = e.clientX / Math.max(window.innerWidth, 1);
  targetMouse.y = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

const hud = initShaderHud({
  title: 'Soap Bubble Film',
  badge: 'Thin-Film',
  cssLimitNote: 'CSS gradients cannot compute fluid-advected film thickness maps or wavelength-dependent thin-film interference with Fresnel grazing rims.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'thickness', label: 'Film Thickness', min: 0.4, max: 3.0, step: 0.05, value: state.thickness },
    { key: 'swirl', label: 'Marangoni Swirl', min: 0.1, max: 2.2, step: 0.05, value: state.swirl },
    { key: 'fresnel', label: 'Rim Gloss', min: 0.2, max: 1.8, step: 0.05, value: state.fresnel },
    { key: 'iridescence', label: 'Spectral Shift', min: 0.0, max: 2.5, step: 0.05, value: state.iridescence },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

if (!gl) {
  hud.setFallback(true);
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
  gl.useProgram(program);
  createFullscreenQuad(gl, program);

  const uRes = gl.getUniformLocation(program, 'u_res');
  const uMouse = gl.getUniformLocation(program, 'u_mouse');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uCards = gl.getUniformLocation(program, 'u_cards');
  const uThickness = gl.getUniformLocation(program, 'u_thickness');
  const uSwirl = gl.getUniformLocation(program, 'u_swirl');
  const uFresnel = gl.getUniformLocation(program, 'u_fresnel');
  const uIridescence = gl.getUniformLocation(program, 'u_iridescence');

  const cardArr = new Float32Array(3 * 4);
  const start = performance.now();

  function syncCards() {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    cards.forEach((el, i) => {
      if (i >= 3) return;
      const r = el.getBoundingClientRect();
      cardArr[i * 4 + 0] = (r.left + r.width * 0.5) / w;
      cardArr[i * 4 + 1] = 1.0 - (r.top + r.height * 0.5) / h;
      cardArr[i * 4 + 2] = r.width / w;
      cardArr[i * 4 + 3] = r.height / h;
    });
  }

  function frame() {
    smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.12;
    smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.12;
    syncCards();

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform4fv(uCards, cardArr);
      gl.uniform1f(uThickness, state.thickness);
      gl.uniform1f(uSwirl, state.swirl);
      gl.uniform1f(uFresnel, state.fresnel);
      gl.uniform1f(uIridescence, state.iridescence);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
