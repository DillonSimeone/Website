import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_windDir;
uniform float u_time;
uniform float u_windForce;
uniform float u_sunAngle;
uniform float u_rippleScale;
uniform float u_grain;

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
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.02 + vec2(5.2, 1.3);
    a *= 0.5;
  }
  return v;
}

// Heightfield of macro dunes + wind-sculpted asymmetric sand ripples
float sandHeight(vec2 p, vec2 wDir, vec2 wPerp) {
  float along = dot(p, wDir);
  float across = dot(p, wPerp);

  // Large rolling barchan dune swells
  float macro = fbm(vec2(along * 1.15 - u_time * 0.03 * u_windForce, across * 0.75));
  float ridge = 1.0 - abs(macro * 2.0 - 1.0);
  float h = ridge * 0.55;

  // Domain-warped wind ripples perpendicular to wind vector
  float warp = fbm(vec2(along * 2.4, across * 2.4)) * 2.1;
  float phase = along * (28.0 * u_rippleScale) + warp * 2.8 - u_time * (1.8 * u_windForce);
  // Asymmetric sawtooth-like ripple profile (gentle windward, steeper leeward)
  float ripple = sin(phase) + 0.32 * sin(2.0 * phase - 0.6);
  h += ripple * 0.042;

  // Secondary cross-ripples
  float micro = sin(along * (62.0 * u_rippleScale) + warp * 4.5 - u_time * (2.6 * u_windForce));
  h += micro * 0.01;

  return h;
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);

  vec2 wDir = normalize(u_windDir);
  vec2 wPerp = vec2(-wDir.y, wDir.x);

  // Finite-difference surface normal
  float eps = 0.004;
  float hC = sandHeight(p, wDir, wPerp);
  float hX = sandHeight(p + vec2(eps, 0.0), wDir, wPerp);
  float hY = sandHeight(p + vec2(0.0, eps), wDir, wPerp);
  vec3 normal = normalize(vec3((hC - hX) / eps * 0.55, (hC - hY) / eps * 0.55, 1.0));

  // Warm directional raking sunlight
  float elev = clamp(u_sunAngle, 0.12, 1.1);
  vec3 sunDir = normalize(vec3(cos(0.45), sin(0.45), elev));
  float diff = clamp(dot(normal, sunDir), 0.0, 1.0);
  // Raking contrast boost
  float lit = smoothstep(0.05, 0.92, diff);

  // Desert sand palette: deep warm shadow -> ochre midtone -> sunlit gold crest
  vec3 shadowCol = vec3(0.24, 0.12, 0.06);
  vec3 midCol = vec3(0.74, 0.48, 0.24);
  vec3 crestCol = vec3(0.98, 0.82, 0.54);

  vec3 col = mix(shadowCol, midCol, smoothstep(0.0, 0.55, lit));
  col = mix(col, crestCol, smoothstep(0.5, 1.0, lit));

  // Subtle ambient sky bounce in shadow troughs
  col += vec3(0.07, 0.09, 0.14) * (1.0 - lit) * 0.4;

  // Quartz micro-grain sparkle on sunlit facets
  vec2 grainCell = floor(p * 320.0);
  float gHash = hash21(grainCell);
  float sparkle = step(0.985 - u_grain * 0.02, gHash) * pow(lit, 2.2) * u_grain;
  col += vec3(1.0, 0.96, 0.85) * sparkle * 0.85;

  // Airborne wind-blown sand streaks drifting along wind vector
  float along = dot(p, wDir);
  float across = dot(p, wPerp);
  float dust = fbm(vec2(along * 3.0 - u_time * (2.4 * u_windForce), across * 16.0));
  dust = smoothstep(0.56, 0.92, dust) * clamp(u_windForce * 0.45, 0.0, 0.55);
  col = mix(col, vec3(0.96, 0.82, 0.62), dust * 0.42);

  // Gentle warm vignette
  float vig = 1.0 - dot(v_uv - 0.5, v_uv - 0.5) * 0.48;
  col *= clamp(vig, 0.55, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const bearingEl = document.getElementById('wind-bearing');

const state = {
  windForce: 1.0,
  sunAngle: 0.36,
  rippleScale: 1.1,
  grain: 0.8,
  fallback: false,
};

let targetWindAngle = 0.56;
let smoothWindAngle = 0.56;
let dragBoost = 0;
let isDragging = false;
let lastPtr = { x: 0, y: 0 };

window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.shud-root, .shud-back-pill')) return;
  isDragging = true;
  document.body.classList.add('is-dragging');
  lastPtr.x = e.clientX;
  lastPtr.y = e.clientY;
});

window.addEventListener('pointermove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastPtr.x;
  const dy = -(e.clientY - lastPtr.y);
  const mag = Math.hypot(dx, dy);
  if (mag > 2) {
    targetWindAngle = Math.atan2(dy, dx);
    dragBoost = Math.min(1.4, dragBoost + mag * 0.012);
    lastPtr.x = e.clientX;
    lastPtr.y = e.clientY;
  }
});

window.addEventListener('pointerup', () => {
  isDragging = false;
  document.body.classList.remove('is-dragging');
});

const hud = initShaderHud({
  title: 'Sand Dunes Wind',
  badge: 'Aeolian',
  cssLimitNote: 'CSS cannot evaluate finite-difference dune normals, directional raking sunlight, and pointer-steered aeolian ripples per pixel.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'windForce', label: 'Wind Velocity', min: 0.1, max: 2.4, step: 0.05, value: state.windForce },
    { key: 'sunAngle', label: 'Sun Elevation', min: 0.15, max: 1.0, step: 0.02, value: state.sunAngle },
    { key: 'rippleScale', label: 'Ripple Frequency', min: 0.5, max: 2.2, step: 0.05, value: state.rippleScale },
    { key: 'grain', label: 'Quartz Sparkle', min: 0.0, max: 1.5, step: 0.05, value: state.grain },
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
  const uWindDir = gl.getUniformLocation(program, 'u_windDir');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uWindForce = gl.getUniformLocation(program, 'u_windForce');
  const uSunAngle = gl.getUniformLocation(program, 'u_sunAngle');
  const uRippleScale = gl.getUniformLocation(program, 'u_rippleScale');
  const uGrain = gl.getUniformLocation(program, 'u_grain');

  const start = performance.now();

  function frame() {
    // Shortest-angle interpolation
    let diff = targetWindAngle - smoothWindAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    smoothWindAngle += diff * 0.08;
    dragBoost *= 0.94;

    const deg = ((Math.round((smoothWindAngle * 180) / Math.PI) % 360) + 360) % 360;
    bearingEl.textContent = `BEARING: ${String(deg).padStart(3, '0')} DEG`;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uWindDir, Math.cos(smoothWindAngle), Math.sin(smoothWindAngle));
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform1f(uWindForce, state.windForce + dragBoost);
      gl.uniform1f(uSunAngle, state.sunAngle);
      gl.uniform1f(uRippleScale, state.rippleScale);
      gl.uniform1f(uGrain, state.grain);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
