import { initShaderHud } from '../../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform vec2 u_tilt;
uniform float u_time;
uniform float u_density;
uniform float u_twist;
uniform float u_parallax;
uniform float u_speed;
uniform float u_neon;
uniform int u_mode;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0, 0, 0));
  float n100 = hash31(i + vec3(1, 0, 0));
  float n010 = hash31(i + vec3(0, 1, 0));
  float n110 = hash31(i + vec3(1, 1, 0));
  float n001 = hash31(i + vec3(0, 0, 1));
  float n101 = hash31(i + vec3(1, 0, 1));
  float n011 = hash31(i + vec3(0, 1, 1));
  float n111 = hash31(i + vec3(1, 1, 1));

  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p = p * 2.07 + vec3(1.7, -2.3, 3.1);
    a *= 0.5;
  }
  return v;
}

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

// Crisp volumetric star field sampled in 3D cells
vec3 starField(vec3 dir) {
  vec3 col = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float scale = i == 0 ? 48.0 : 96.0;
    vec3 p = dir * scale;
    vec3 id = floor(p);
    vec3 f = fract(p) - 0.5;
    float r = hash31(id + float(i) * 19.7);
    if (r > 0.965) {
      vec3 off = vec3(
        hash31(id + 3.1),
        hash31(id + 7.4),
        hash31(id + 11.9)
      ) - 0.5;
      float d = length(f - off * 0.55);
      float twinkle = 0.65 + 0.35 * sin(u_time * (2.5 + r * 5.0) + r * 90.0);
      float b = smoothstep(0.14, 0.01, d) * twinkle;
      vec3 sCol = mix(vec3(0.55, 0.82, 1.0), vec3(1.0, 0.78, 0.95), fract(r * 13.7));
      sCol = mix(sCol, vec3(1.0, 0.96, 0.85), step(0.985, r));
      col += sCol * b * (i == 0 ? 1.5 : 1.0);
    }
  }
  return col;
}

// Ornate Mandala Sigil tattoo SDF (negative = inside)
float sdMandala(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);

  float lotusOuter = r - (0.36 + 0.075 * cos(a * 8.0) - 0.03 * cos(a * 16.0));
  float lotusInner = r - (0.21 + 0.05 * cos(a * 8.0 + 3.14159));
  vec2 rp = rot(0.785398) * p;
  float starA = max(abs(p.x) + abs(p.y) - 0.42, -0.0);
  float starB = abs(rp.x) + abs(rp.y) - 0.42;
  float coreRing = abs(r - 0.39) - 0.018;
  float orbitTop = length(p - vec2(0.0, 0.41)) - 0.065;
  float orbitBot = length(p - vec2(0.0, -0.41)) - 0.065;
  float orbitL = length(p - vec2(-0.41, 0.0)) - 0.065;
  float orbitR = length(p - vec2(0.41, 0.0)) - 0.065;

  float d = min(lotusOuter, min(starA, starB));
  d = min(d, coreRing);
  d = min(d, min(min(orbitTop, orbitBot), min(orbitL, orbitR)));
  // Inner crisp cutout ring creates a layered ink feel
  float thinRing = abs(r - 0.25) - 0.004;
  d = max(d, -smoothstep(0.0, 0.002, -thinRing) * 0.0001);
  return min(d, lotusInner);
}

// Symmetrical Cyber-Sigilism Wings tattoo SDF
float sdCyberWings(vec2 p) {
  vec2 q = vec2(abs(p.x), p.y);
  float d = 1e5;

  // Central diamond spine
  float spine = abs(q.x) * 2.2 + abs(q.y + 0.02) * 0.72 - 0.28;
  d = min(d, spine);

  // Sweeping upper wing blade
  vec2 w1 = q - vec2(0.24, 0.14);
  w1 = rot(-0.45) * w1;
  float blade1 = max(abs(w1.y) - (0.085 - w1.x * 0.16), abs(w1.x) - 0.34);
  d = min(d, blade1);

  // Mid serrated feather
  vec2 w2 = q - vec2(0.32, -0.02);
  w2 = rot(-0.22) * w2;
  float blade2 = max(abs(w2.y) - (0.055 - w2.x * 0.14), abs(w2.x) - 0.26);
  d = min(d, blade2);

  // Lower tail sweep
  vec2 w3 = q - vec2(0.22, -0.18);
  w3 = rot(0.35) * w3;
  float blade3 = max(abs(w3.y) - (0.048 - w3.x * 0.12), abs(w3.x) - 0.24);
  d = min(d, blade3);

  // Halo eye ring above spine
  float halo = abs(length(p - vec2(0.0, 0.30)) - 0.095) - 0.022;
  d = min(d, halo);

  return d;
}

float tattooSdf(vec2 p) {
  if (u_mode == 0) return sdMandala(p);
  if (u_mode == 1) return sdCyberWings(p);
  return -1.0;
}

// Volumetric raymarched spiral galaxy
vec3 renderVolumetricGalaxy(vec3 ro, vec3 rd, float t) {
  vec3 acc = vec3(0.0);
  float trans = 1.0;

  // Background deep-sky stars
  vec3 stars = starField(rd);

  float stepLen = 0.115;
  float maxT = 4.6;
  float jitter = hash21(gl_FragCoord.xy + fract(t)) * stepLen;

  for (int i = 0; i < 36; i++) {
    float dist = 0.35 + float(i) * stepLen + jitter;
    if (dist > maxT || trans < 0.02) break;

    vec3 pos = ro + rd * dist;

    // Early out far from galactic slab
    float yAbs = abs(pos.y);
    float slab = exp(-yAbs * yAbs * 9.5);
    if (slab < 0.01) continue;

    float r = length(pos.xz);
    float radialFade = exp(-r * 0.95) * smoothstep(2.6, 0.65, r);
    if (radialFade < 0.01) continue;

    float angle = atan(pos.z, pos.x);
    float swirl = angle + u_twist * log(r + 0.22) - t * u_speed;

    // Primary 2-arm + secondary 4-arm spiral wave
    float arm2 = pow(0.5 + 0.5 * cos(swirl * 2.0), 2.4);
    float arm4 = pow(0.5 + 0.5 * cos(swirl * 4.0 + 1.2), 3.0) * 0.45;
    float arms = clamp(arm2 + arm4, 0.0, 1.0);

    // Rotate sampling coordinates with the swirl for volumetric filament depth
    vec3 np = vec3(rot(u_twist * r * 0.55 - t * u_speed * 0.35) * pos.xz, pos.y * 2.2) * 2.15;
    float neb = fbm3(np);
    float detail = fbm3(np * 2.3 + vec3(4.2, -1.7, 2.5));

    // Glowing gas density
    float gas = smoothstep(0.28, 0.86, neb * 0.72 + detail * 0.35) * (0.22 + 0.95 * arms);
    float density = gas * slab * radialFade * u_density;

    // Dark dust lane absorption between bright arms
    float dust = smoothstep(0.45, 0.82, detail) * (1.0 - arms * 0.7) * slab * radialFade;
    float absorb = exp(-(density * 0.45 + dust * 1.15) * stepLen * 2.0);

    // Physically inspired galaxy palette: warm white-gold core -> magenta H-II -> electric cyan outer arms
    vec3 coreCol = vec3(1.0, 0.91, 0.76);
    vec3 h2Col = vec3(0.95, 0.22, 0.68);
    vec3 violetCol = vec3(0.48, 0.16, 1.0);
    vec3 outerCol = vec3(0.10, 0.86, 1.0);

    vec3 gasCol = mix(coreCol, h2Col, smoothstep(0.12, 0.85, r));
    gasCol = mix(gasCol, violetCol, smoothstep(0.45, 1.35, r) * (0.4 + 0.6 * neb));
    gasCol = mix(gasCol, outerCol, smoothstep(0.7, 1.9, r) * arms);

    // Bright embedded star-forming knots
    float knots = pow(max(0.0, detail - 0.58) * 2.35, 3.0) * arms * slab;
    gasCol += vec3(0.75, 0.92, 1.0) * knots * 2.2;

    // Luminous central bulge
    float bulge = exp(-r * r * 7.0) * exp(-yAbs * yAbs * 22.0);
    acc += (gasCol * density * 0.58 + coreCol * bulge * 0.42) * trans * stepLen * 3.0;
    trans *= absorb;
  }

  return acc + stars * (0.25 + 0.75 * trans);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res.xy) / min(u_res.x, u_res.y);
  float t = u_time;

  // Parallax + drag tilt camera
  vec2 par = (u_mouse - 0.5) * u_parallax;
  float yaw = u_tilt.x * 2.2 + par.x * 0.9;
  float pitch = 0.58 + u_tilt.y * 1.4 - par.y * 0.7;
  pitch = clamp(pitch, -1.25, 1.25);

  vec3 ro = vec3(0.0, 0.0, 2.55);
  vec3 rd = normalize(vec3(uv * 1.25, -1.45));

  // Tilt both ray origin and direction into galactic frame
  ro.yz = rot(pitch) * ro.yz;
  rd.yz = rot(pitch) * rd.yz;
  ro.xz = rot(yaw) * ro.xz;
  rd.xz = rot(yaw) * rd.xz;

  // Tattoo stencil mask in screen space
  vec2 tattooUv = uv;
  float d = tattooSdf(tattooUv);
  float inside = smoothstep(0.005, -0.005, d);

  // Dark matte skin/avatar backdrop outside the tattoo ink
  vec3 skinBg = vec3(0.028, 0.026, 0.042);
  skinBg += vec3(0.012, 0.014, 0.024) * (1.0 - length(uv));

  // Subtle ambient neon spill on skin around the tattoo
  float glowAura = exp(-max(d, 0.0) * 18.0) * (u_mode == 2 ? 0.0 : 1.0);
  vec3 neonTint = mix(vec3(0.75, 0.22, 1.0), vec3(0.12, 0.92, 1.0), 0.5 + 0.5 * sin(atan(uv.y, uv.x) * 2.0 + t * 0.9));
  vec3 col = skinBg + neonTint * glowAura * 0.22 * u_neon;

  if (inside > 0.005) {
    vec3 gal = renderVolumetricGalaxy(ro, rd, t);
    // Film-ish tone mapping so bright core doesn't clip harshly
    gal = 1.0 - exp(-gal * 1.25);
    gal = pow(max(gal, vec3(0.0)), vec3(0.92));
    col = mix(col, gal, inside);
  }

  // Razor-sharp neon rim line tracing the tattoo edge
  if (u_mode != 2) {
    float rim = exp(-abs(d) * 190.0);
    float innerRim = exp(-abs(d + 0.014) * 260.0) * 0.45;
    col += neonTint * (rim * 1.35 + innerRim) * u_neon;
  }

  // Subtle vignette
  col *= 1.0 - dot(uv * 0.72, uv * 0.72) * 0.28;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  density: 1.35,
  twist: 3.1,
  parallax: 0.75,
  speed: 0.28,
  neon: 1.15,
  mode: 0,
  fallback: false,
};

const targetMouse = { x: 0.5, y: 0.5 };
const smoothMouse = { x: 0.5, y: 0.5 };
const tilt = { x: 0.15, y: 0.08 };
let dragging = false;
let lastPtr = { x: 0, y: 0 };

canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastPtr.x = e.clientX;
  lastPtr.y = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

window.addEventListener('pointermove', (e) => {
  targetMouse.x = e.clientX / Math.max(window.innerWidth, 1);
  targetMouse.y = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  if (dragging) {
    const dx = (e.clientX - lastPtr.x) / Math.max(window.innerWidth, 1);
    const dy = (e.clientY - lastPtr.y) / Math.max(window.innerHeight, 1);
    tilt.x += dx * 1.8;
    tilt.y = Math.max(-0.9, Math.min(0.9, tilt.y + dy * 1.8));
    lastPtr.x = e.clientX;
    lastPtr.y = e.clientY;
  }
});

window.addEventListener('pointerup', () => {
  dragging = false;
});

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.mode = Number(btn.dataset.mode);
    document.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
  });
});

const hud = initShaderHud({
  title: 'Volumetric Tattoo Galaxy',
  badge: 'Raymarch',
  cssLimitNote: 'CSS cannot raymarch a 3D volumetric spiral galaxy with dust absorption, H-II nebulae, and deep parallax inside SDF tattoo masks.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'density', label: 'Nebula Density', min: 0.4, max: 2.6, step: 0.05, value: state.density },
    { key: 'twist', label: 'Spiral Twist', min: 0.5, max: 6.0, step: 0.1, value: state.twist },
    { key: 'parallax', label: 'Parallax Depth', min: 0.0, max: 1.8, step: 0.05, value: state.parallax },
    { key: 'speed', label: 'Spin Speed', min: 0.0, max: 1.0, step: 0.02, value: state.speed },
    { key: 'neon', label: 'Neon Ink Glow', min: 0.0, max: 2.0, step: 0.05, value: state.neon },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

// Point back pill to the S66.6 Science collection page
const backPill = document.querySelector('.shud-back-pill');
if (backPill) {
  backPill.href = '../index.html';
  const span = backPill.querySelector('span');
  if (span) span.textContent = 'S66.6 Science';
}

if (!gl) {
  hud.setFallback(true);
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
  gl.useProgram(program);
  createFullscreenQuad(gl, program);

  const uRes = gl.getUniformLocation(program, 'u_res');
  const uMouse = gl.getUniformLocation(program, 'u_mouse');
  const uTilt = gl.getUniformLocation(program, 'u_tilt');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uDensity = gl.getUniformLocation(program, 'u_density');
  const uTwist = gl.getUniformLocation(program, 'u_twist');
  const uParallax = gl.getUniformLocation(program, 'u_parallax');
  const uSpeed = gl.getUniformLocation(program, 'u_speed');
  const uNeon = gl.getUniformLocation(program, 'u_neon');
  const uMode = gl.getUniformLocation(program, 'u_mode');

  const start = performance.now();

  function frame() {
    smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.08;
    smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.08;

    if (!state.fallback) {
      resizeCanvas(canvas, 1.5);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
      gl.uniform2f(uTilt, tilt.x, tilt.y);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform1f(uDensity, state.density);
      gl.uniform1f(uTwist, state.twist);
      gl.uniform1f(uParallax, state.parallax);
      gl.uniform1f(uSpeed, state.speed);
      gl.uniform1f(uNeon, state.neon);
      gl.uniform1i(uMode, state.mode);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
