import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_pings[6];
uniform vec4 u_cards[4];
uniform float u_speed;
uniform float u_decay;
uniform float u_thickness;
uniform float u_contour;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(13.1, 7.7);
    a *= 0.5;
  }
  return v;
}

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

  // Subtle bathymetric elevation map
  float elev = fbm(p * (2.6 * u_contour) + vec2(1.2, -0.7));
  float topoLine = abs(fract(elev * 9.0) - 0.5);
  float topo = smoothstep(0.06, 0.0, topoLine);

  // Fine tactical grid
  vec2 g = abs(fract(p * 14.0 - 0.5) - 0.5);
  float grid = smoothstep(0.035, 0.0, min(g.x, g.y));

  // Hidden architectural card wireframes
  float cardEdge = 0.0;
  float cardFill = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 c = u_cards[i];
    if (c.z > 0.001) {
      vec2 center = vec2((c.x - 0.5) * aspect, c.y - 0.5);
      vec2 halfSz = vec2(c.z * aspect * 0.5, c.w * 0.5);
      float d = sdBox(p - center, halfSz);
      cardEdge = max(cardEdge, smoothstep(0.009, 0.0, abs(d)));
      cardFill = max(cardFill, smoothstep(0.005, -0.01, d));
    }
  }

  // Target blips at card centers
  float blips = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 c = u_cards[i];
    if (c.z > 0.001) {
      vec2 center = vec2((c.x - 0.5) * aspect, c.y - 0.5);
      float d = length(p - center);
      blips += smoothstep(0.022, 0.004, d);
    }
  }

  // Accumulate acoustic ping rings
  float waveFront = 0.0;
  float illumination = 0.0;
  float originFlash = 0.0;

  for (int i = 0; i < 6; i++) {
    vec3 ping = u_pings[i];
    if (ping.z >= 0.0) {
      float age = u_time - ping.z;
      if (age >= 0.0 && age < 6.5) {
        vec2 origin = vec2((ping.x - 0.5) * aspect, ping.y - 0.5);
        float dist = length(p - origin);
        float radius = age * u_speed;
        float fade = exp(-age / max(u_decay, 0.25));

        float delta = dist - radius;
        float ring = exp(-pow(delta / max(u_thickness, 0.008), 2.0)) * fade;
        // Trailing acoustic wake inside the expanding ring
        float trail = smoothstep(radius + 0.01, radius - 0.005, dist)
                    * exp(-max(0.0, radius - dist) * (3.2 / max(u_decay, 0.3)))
                    * fade;

        waveFront += ring;
        illumination += trail + ring * 1.4;
        originFlash += exp(-dist * 28.0) * exp(-age * 3.5);
      }
    }
  }

  illumination = clamp(illumination, 0.0, 1.8);

  // Base deep-sea dark field
  vec3 bg = vec3(0.008, 0.025, 0.042);
  vec3 teal = vec3(0.06, 0.88, 0.78);
  vec3 cyan = vec3(0.18, 0.96, 1.0);
  vec3 amber = vec3(0.95, 0.72, 0.25);

  vec3 col = bg;
  // Ambient faint grid
  col += teal * grid * 0.022;
  // Revealed terrain, grid, and card architecture
  col += teal * topo * (0.015 + illumination * 0.42);
  col += teal * grid * illumination * 0.24;
  col += cyan * cardEdge * (0.04 + illumination * 0.95);
  col += teal * cardFill * illumination * 0.14;
  col += amber * blips * illumination * 0.9;

  // Expanding sonar wavefront glow
  col += cyan * waveFront * 0.85;
  col += vec3(0.8, 1.0, 1.0) * originFlash * 0.7;

  // Subtle vignette
  float vig = 1.0 - dot(uv - 0.5, uv - 0.5) * 0.75;
  col *= clamp(vig, 0.35, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const pingBtn = document.getElementById('ping-btn');
const pingReadout = document.getElementById('ping-readout');
const cards = Array.from(document.querySelectorAll('[data-sonar-card]'));

const state = {
  speed: 0.42,
  decay: 1.8,
  thickness: 0.024,
  contour: 1.2,
  fallback: false,
};

const MAX_PINGS = 6;
const pings = Array.from({ length: MAX_PINGS }, () => ({ x: 0.5, y: 0.5, t: -10 }));
let pingCursor = 0;
let startTime = performance.now();

function nowSec() {
  return (performance.now() - startTime) * 0.001;
}

function emitPing(clientX, clientY) {
  const x = clientX / Math.max(window.innerWidth, 1);
  const y = 1.0 - clientY / Math.max(window.innerHeight, 1);
  pings[pingCursor] = { x, y, t: nowSec() };
  pingCursor = (pingCursor + 1) % MAX_PINGS;
}

window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.shud-root, .shud-back-pill')) return;
  emitPing(e.clientX, e.clientY);
});

pingBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  emitPing(window.innerWidth * 0.5, window.innerHeight * 0.52);
});

const hud = initShaderHud({
  title: 'Sonar Echolocation',
  badge: 'Acoustic',
  cssLimitNote: 'CSS cannot evaluate multi-source expanding acoustic wavefields against procedural bathymetric contours and card SDFs per pixel.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'speed', label: 'Wave Speed', min: 0.15, max: 0.9, step: 0.01, value: state.speed },
    { key: 'decay', label: 'Echo Persistence', min: 0.5, max: 4.0, step: 0.05, value: state.decay },
    { key: 'thickness', label: 'Ring Sharpness', min: 0.008, max: 0.06, step: 0.002, value: state.thickness },
    { key: 'contour', label: 'Topography Scale', min: 0.5, max: 2.5, step: 0.05, value: state.contour },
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
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uPings = gl.getUniformLocation(program, 'u_pings');
  const uCards = gl.getUniformLocation(program, 'u_cards');
  const uSpeed = gl.getUniformLocation(program, 'u_speed');
  const uDecay = gl.getUniformLocation(program, 'u_decay');
  const uThickness = gl.getUniformLocation(program, 'u_thickness');
  const uContour = gl.getUniformLocation(program, 'u_contour');

  const pingArr = new Float32Array(MAX_PINGS * 3);
  const cardArr = new Float32Array(4 * 4);

  // Trigger an initial welcoming ping
  setTimeout(() => emitPing(window.innerWidth * 0.5, window.innerHeight * 0.55), 250);

  function updateCardRects(t) {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    const aspect = w / h;

    cards.forEach((el, i) => {
      if (i >= 4) return;
      const r = el.getBoundingClientRect();
      const cx = (r.left + r.width * 0.5) / w;
      const cy = 1.0 - (r.top + r.height * 0.5) / h;
      const rw = r.width / w;
      const rh = r.height / h;

      cardArr[i * 4 + 0] = cx;
      cardArr[i * 4 + 1] = cy;
      cardArr[i * 4 + 2] = rw;
      cardArr[i * 4 + 3] = rh;

      // Compute echo illumination for DOM card typography
      let echo = 0;
      for (let k = 0; k < MAX_PINGS; k++) {
        const p = pings[k];
        const age = t - p.t;
        if (age >= 0 && age < 6.0) {
          const dx = (cx - p.x) * aspect;
          const dy = cy - p.y;
          const dist = Math.hypot(dx, dy);
          const radius = age * state.speed;
          if (radius >= dist - 0.08) {
            const fade = Math.exp(-age / Math.max(state.decay, 0.25));
            const lag = Math.max(0, radius - dist);
            const wake = Math.exp(-lag * (2.6 / Math.max(state.decay, 0.3)));
            echo += fade * wake;
          }
        }
      }
      el.style.setProperty('--echo', Math.min(1, echo).toFixed(3));
    });
  }

  function frame() {
    const t = nowSec();
    let activeCount = 0;
    for (let i = 0; i < MAX_PINGS; i++) {
      const p = pings[i];
      pingArr[i * 3 + 0] = p.x;
      pingArr[i * 3 + 1] = p.y;
      pingArr[i * 3 + 2] = p.t;
      if (t - p.t >= 0 && t - p.t < 5.5) activeCount++;
    }
    pingReadout.textContent = `ACTIVE ECHOES: ${activeCount}`;

    updateCardRects(t);

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, t);
      gl.uniform3fv(uPings, pingArr);
      gl.uniform4fv(uCards, cardArr);
      gl.uniform1f(uSpeed, state.speed);
      gl.uniform1f(uDecay, state.decay);
      gl.uniform1f(uThickness, state.thickness);
      gl.uniform1f(uContour, state.contour);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
