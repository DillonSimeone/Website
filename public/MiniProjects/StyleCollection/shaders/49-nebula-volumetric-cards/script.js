import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_time;
uniform vec4 u_cards[3];
uniform float u_density;
uniform float u_parallax;
uniform float u_starDensity;
uniform float u_turbulence;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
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
  float a = 0.52;
  for (int i = 0; i < 5; i++) {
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

// Single parallax starfield layer with twinkling points
float starLayer(vec2 uv, float scale, float seed) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  float r = hash21(id + seed);
  if (r < 0.92 - u_starDensity * 0.09) return 0.0;
  vec2 jitter = (vec2(hash21(id + 13.1), hash21(id + 29.7)) - 0.5) * 0.65;
  float d = length(gv - jitter);
  float twinkle = 0.65 + 0.35 * sin(u_time * (2.0 + r * 5.0) + r * 40.0);
  float core = smoothstep(0.085, 0.008, d) * twinkle;
  return core;
}

vec3 renderCardNebula(vec2 localUv, vec2 par, int idx) {
  vec3 cA = idx == 0 ? vec3(0.45, 0.14, 0.85)
          : idx == 1 ? vec3(0.92, 0.42, 0.12)
          : vec3(0.08, 0.72, 0.58);
  vec3 cB = idx == 0 ? vec3(0.12, 0.78, 0.98)
          : idx == 1 ? vec3(0.98, 0.78, 0.28)
          : vec3(0.42, 0.22, 0.92);

  vec3 col = vec3(0.015, 0.018, 0.034);
  float fIdx = float(idx) * 3.7;

  // 3 stacked volumetric FBM cloud layers with distinct parallax depths
  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
    float depth = 0.4 + fl * 0.45;
    vec2 uvL = localUv * (2.6 + fl * 0.9) + par * (depth * u_parallax) + vec2(u_time * 0.04 * u_turbulence * (fl + 1.0), fIdx);
    vec2 warp = vec2(fbm(uvL + 1.7), fbm(uvL - 2.3));
    float cloud = fbm(uvL + warp * (1.25 * u_turbulence));
    float mask = smoothstep(0.36, 0.84, cloud) * u_density * (0.42 - fl * 0.08);
    vec3 tint = mix(cA, cB, clamp(warp.x * 1.15, 0.0, 1.0));
    col += tint * mask;
  }

  // 3-stratum deep parallax starfield
  float s1 = starLayer(localUv + par * (0.18 * u_parallax), 26.0, 1.0 + fIdx);
  float s2 = starLayer(localUv + par * (0.42 * u_parallax), 16.0, 11.0 + fIdx);
  float s3 = starLayer(localUv + par * (0.78 * u_parallax), 9.0, 27.0 + fIdx);

  col += vec3(0.75, 0.85, 1.0) * s1 * 0.55;
  col += vec3(1.0, 0.95, 0.88) * s2 * 0.85;
  col += mix(cB, vec3(1.0), 0.65) * s3 * 1.25;

  return col;
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 par = (u_mouse - 0.5) * 0.35;

  // Deep matte obsidian page backdrop with faint distant stars
  vec3 col = vec3(0.016, 0.02, 0.036);
  float bgStars = starLayer(p + par * 0.08, 22.0, 77.0) * 0.25;
  col += vec3(0.7, 0.8, 1.0) * bgStars;

  // Render volumetric nebula viewports inside each feature card
  for (int i = 0; i < 3; i++) {
    vec4 c = u_cards[i];
    if (c.z > 0.001) {
      vec2 center = vec2((c.x - 0.5) * aspect, c.y - 0.5);
      vec2 halfSz = vec2(c.z * aspect * 0.5, c.w * 0.5);
      vec2 lp = p - center;
      float d = sdRoundBox(lp, halfSz, 0.032);

      if (d < 0.02) {
        float inside = smoothstep(0.004, -0.004, d);
        vec3 neb = renderCardNebula(lp * 2.2, par, i);

        // Subtle inner glass edge sheen
        float rim = smoothstep(0.01, 0.0, abs(d));
        col = mix(col, neb, inside);
        col += vec3(0.68, 0.78, 1.0) * rim * 0.35;
      }
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const cards = Array.from(document.querySelectorAll('[data-nebula-card]'));

const state = {
  density: 1.1,
  parallax: 0.9,
  starDensity: 0.75,
  turbulence: 1.0,
  fallback: false,
};

const targetMouse = { x: 0.5, y: 0.5 };
const smoothMouse = { x: 0.5, y: 0.5 };

window.addEventListener('pointermove', (e) => {
  targetMouse.x = e.clientX / Math.max(window.innerWidth, 1);
  targetMouse.y = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

const hud = initShaderHud({
  title: 'Nebula Volumetric Cards',
  badge: 'Volumetric',
  cssLimitNote: 'CSS cannot render multi-layered domain-warped FBM emission clouds with true per-stratum 3D starfield parallax inside rounded cards.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'density', label: 'Nebula Density', min: 0.3, max: 2.0, step: 0.05, value: state.density },
    { key: 'parallax', label: 'Parallax Depth', min: 0.0, max: 2.0, step: 0.05, value: state.parallax },
    { key: 'starDensity', label: 'Starfield Density', min: 0.1, max: 1.4, step: 0.05, value: state.starDensity },
    { key: 'turbulence', label: 'Cloud Drift', min: 0.1, max: 2.0, step: 0.05, value: state.turbulence },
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
  const uDensity = gl.getUniformLocation(program, 'u_density');
  const uParallax = gl.getUniformLocation(program, 'u_parallax');
  const uStarDensity = gl.getUniformLocation(program, 'u_starDensity');
  const uTurbulence = gl.getUniformLocation(program, 'u_turbulence');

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
    smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.09;
    smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.09;
    syncCards();

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform4fv(uCards, cardArr);
      gl.uniform1f(uDensity, state.density);
      gl.uniform1f(uParallax, state.parallax);
      gl.uniform1f(uStarDensity, state.starDensity);
      gl.uniform1f(uTurbulence, state.turbulence);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
