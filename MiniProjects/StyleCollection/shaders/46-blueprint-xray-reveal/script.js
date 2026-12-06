import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_time;
uniform float u_hold;
uniform vec4 u_cards[3];
uniform float u_radius;
uniform float u_gridScale;
uniform float u_scanGlow;
uniform float u_edgeSharp;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 m = vec2((u_mouse.x - 0.5) * aspect, u_mouse.y - 0.5);

  // Layer 1: Finished dark anodized industrial UI surface
  vec3 finished = vec3(0.055, 0.065, 0.088);
  // Subtle brushed-metal horizontal grain
  float brush = sin(p.y * 420.0) * 0.008;
  finished += brush;

  // Layer 2: Cyan CAD blueprint schematic underneath
  vec3 bpBg = vec3(0.02, 0.095, 0.185);
  vec2 gMinor = abs(fract(p * (24.0 * u_gridScale) - 0.5) - 0.5);
  vec2 gMajor = abs(fract(p * (6.0 * u_gridScale) - 0.5) - 0.5);
  float minorLine = smoothstep(0.05, 0.0, min(gMinor.x, gMinor.y));
  float majorLine = smoothstep(0.022, 0.0, min(gMajor.x, gMajor.y));

  vec3 blueprint = bpBg;
  blueprint += vec3(0.08, 0.45, 0.68) * minorLine * 0.35;
  blueprint += vec3(0.18, 0.78, 0.98) * majorLine * 0.55;

  // Render finished card bodies + internal CAD schematics for each card rect
  for (int i = 0; i < 3; i++) {
    vec4 c = u_cards[i];
    if (c.z > 0.001) {
      vec2 center = vec2((c.x - 0.5) * aspect, c.y - 0.5);
      vec2 halfSz = vec2(c.z * aspect * 0.5, c.w * 0.5);
      vec2 lp = p - center;
      float d = sdRoundBox(lp, halfSz, 0.024);

      // Finished brushed titanium card exterior
      if (d < 0.005) {
        float inside = smoothstep(0.004, -0.004, d);
        float sheen = 0.5 + 0.5 * sin(lp.x * 8.0 + lp.y * 4.0);
        vec3 cardSurf = mix(vec3(0.09, 0.105, 0.138), vec3(0.145, 0.165, 0.21), sheen * 0.6);
        float rim = smoothstep(0.006, 0.0, abs(d));
        finished = mix(finished, cardSurf, inside);
        finished += vec3(0.28, 0.34, 0.44) * rim * 0.4;
      }

      // CAD wireframe schematic inside the blueprint layer
      float wireBorder = smoothstep(0.006, 0.0, abs(d));
      float innerFrame = smoothstep(0.005, 0.0, abs(sdRoundBox(lp, halfSz - 0.022, 0.012)));

      // Internal mechanical geometry (concentric bearing rings + cross-brace)
      float insideMask = smoothstep(0.004, -0.006, d);
      float rCirc = length(lp);
      float bearing = smoothstep(0.005, 0.0, abs(rCirc - 0.055))
                    + smoothstep(0.004, 0.0, abs(rCirc - 0.088))
                    + smoothstep(0.004, 0.0, abs(rCirc - 0.024));
      float crossH = smoothstep(0.003, 0.0, abs(lp.y)) * insideMask;
      float crossV = smoothstep(0.003, 0.0, abs(lp.x)) * insideMask;
      float diag = smoothstep(0.003, 0.0, abs(abs(lp.x) - abs(lp.y))) * insideMask * 0.45;

      // Dashed dimension tick marks along card perimeter
      float ticks = smoothstep(0.006, 0.0, abs(d - 0.014)) * step(0.5, fract((lp.x + lp.y) * 28.0));

      float cadLines = clamp(wireBorder + innerFrame * 0.8 + (bearing + crossH * 0.5 + crossV * 0.5 + diag) * insideMask + ticks * 0.7, 0.0, 1.8);
      blueprint += vec3(0.22, 0.92, 1.0) * cadLines * 0.85 * u_scanGlow;
    }
  }

  // Sweeping horizontal X-ray scanline inside blueprint
  float scanWave = 0.5 + 0.5 * sin(p.y * 120.0 - u_time * 5.0);
  blueprint += vec3(0.08, 0.32, 0.45) * scanWave * 0.14;

  // Cursor-held X-ray scanner window (expands smoothly while pointer is held down)
  float activeR = u_radius * (1.0 + u_hold * 0.48);
  float dist = length(p - m);
  float feather = mix(0.06, 0.005, clamp(u_edgeSharp, 0.0, 1.0));
  float reveal = smoothstep(activeR + feather, activeR - feather, dist);

  // Glowing cyan scanner ring + targeting reticle
  float ring = exp(-pow((dist - activeR) / 0.008, 2.0)) * u_scanGlow;
  float reticle = (smoothstep(0.0025, 0.0, abs(p.x - m.x)) + smoothstep(0.0025, 0.0, abs(p.y - m.y)))
                * smoothstep(activeR, activeR * 0.72, dist) * 0.25;

  vec3 col = mix(finished, blueprint, reveal);
  col += vec3(0.28, 0.95, 1.0) * (ring * 1.15 + reticle * u_scanGlow);

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const cards = Array.from(document.querySelectorAll('[data-cad-card]'));

const state = {
  radius: 0.22,
  gridScale: 1.0,
  scanGlow: 1.05,
  edgeSharp: 0.78,
  fallback: false,
};

const targetMouse = { x: 0.5, y: 0.48 };
const smoothMouse = { x: 0.5, y: 0.48 };
let targetHold = 0;
let smoothHold = 0;

window.addEventListener('pointermove', (e) => {
  targetMouse.x = e.clientX / Math.max(window.innerWidth, 1);
  targetMouse.y = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.shud-root, .shud-back-pill')) return;
  targetHold = 1;
});

window.addEventListener('pointerup', () => {
  targetHold = 0;
});

const hud = initShaderHud({
  title: 'Blueprint X-Ray Reveal',
  badge: 'CAD Scan',
  cssLimitNote: 'CSS masks cannot synthesize dual-layer brushed metallic exteriors and live SDF CAD schematics with glowing X-ray scan apertures.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'radius', label: 'Scanner Radius', min: 0.1, max: 0.4, step: 0.01, value: state.radius },
    { key: 'gridScale', label: 'CAD Grid Scale', min: 0.5, max: 2.2, step: 0.05, value: state.gridScale },
    { key: 'scanGlow', label: 'X-Ray Intensity', min: 0.4, max: 1.8, step: 0.05, value: state.scanGlow },
    { key: 'edgeSharp', label: 'Aperture Crispness', min: 0.0, max: 1.0, step: 0.05, value: state.edgeSharp },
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
  const uHold = gl.getUniformLocation(program, 'u_hold');
  const uCards = gl.getUniformLocation(program, 'u_cards');
  const uRadius = gl.getUniformLocation(program, 'u_radius');
  const uGridScale = gl.getUniformLocation(program, 'u_gridScale');
  const uScanGlow = gl.getUniformLocation(program, 'u_scanGlow');
  const uEdgeSharp = gl.getUniformLocation(program, 'u_edgeSharp');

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
    smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.16;
    smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.16;
    smoothHold += (targetHold - smoothHold) * 0.14;
    syncCards();

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform1f(uHold, smoothHold);
      gl.uniform4fv(uCards, cardArr);
      gl.uniform1f(uRadius, state.radius);
      gl.uniform1f(uGridScale, state.gridScale);
      gl.uniform1f(uScanGlow, state.scanGlow);
      gl.uniform1f(uEdgeSharp, state.edgeSharp);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
