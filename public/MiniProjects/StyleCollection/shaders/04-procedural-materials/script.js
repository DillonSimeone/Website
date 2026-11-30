import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform vec4 u_cards[4];
uniform float u_hovers[4];
uniform float u_lightZ;
uniform float u_roughness;
uniform float u_scale;
uniform float u_spec;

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
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 thinFilm(float phase) {
  return 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
}

// 0: Anisotropic Brushed Aluminum
vec3 shadeAluminum(vec2 uv, vec3 L, vec3 V) {
  float streak = noise(vec2(uv.x * 16.0 * u_scale, uv.y * 260.0 * u_scale));
  float fine = noise(vec2(uv.x * 48.0 * u_scale, uv.y * 520.0 * u_scale));
  float grain = mix(streak, fine, 0.45);
  vec3 N = normalize(vec3((grain - 0.5) * 0.12, (fine - 0.5) * 0.32, 1.0));
  vec3 H = normalize(L + V);
  // Anisotropic stretch along Y (perpendicular to horizontal brush lines)
  float ax = max(0.08, u_roughness * 0.22);
  float ay = max(0.35, u_roughness * 1.45);
  float aniso = exp(-((H.x * H.x) / (ax * ax) + (H.y * H.y) / (ay * ay)) * 1.8);
  float diff = max(dot(N, L), 0.0);
  vec3 base = vec3(0.34, 0.38, 0.44) * (0.78 + 0.25 * grain);
  return base * (0.35 + 0.65 * diff) + vec3(0.88, 0.93, 1.0) * aniso * 0.95 * u_spec;
}

// 1: Oil-Slick Thin-Film Iridescence
vec3 shadeOilSlick(vec2 uv, vec3 L, vec3 V) {
  vec2 p = uv * 3.8 * u_scale;
  float n1 = fbm(p + vec2(u_time * 0.06, -u_time * 0.04));
  float n2 = fbm(p * 1.8 + n1 * 2.2);
  vec3 N = normalize(vec3((n1 - 0.5) * 0.65, (n2 - 0.5) * 0.65, 1.0));
  vec3 H = normalize(L + V);
  float ndotv = max(dot(N, V), 0.0);
  float ndoth = max(dot(N, H), 0.0);
  vec3 irid = thinFilm(n2 * 1.85 + (1.0 - ndotv) * 1.4 + dot(L.xy, uv - 0.5) * 0.9);
  float spec = pow(ndoth, mix(96.0, 16.0, u_roughness)) * u_spec;
  vec3 base = vec3(0.04, 0.05, 0.08) + irid * (0.38 + 0.48 * max(dot(N, L), 0.0));
  return base + mix(irid, vec3(1.0), 0.45) * spec * 1.1;
}

// 2: Royal Velvet Sheen (Charlie grazing lobe)
vec3 shadeVelvet(vec2 uv, vec3 L, vec3 V) {
  float fiber = noise(uv * 240.0 * u_scale);
  float nap = fbm(uv * 8.0 * u_scale);
  vec3 N = normalize(vec3((fiber - 0.5) * 0.25 + (nap - 0.5) * 0.3, (nap - 0.5) * 0.3, 1.0));
  float ndotl = max(dot(N, L), 0.0);
  float ndotv = max(dot(N, V), 0.0);
  // Grazing velvet sheen rises where light skims across micro-fibers
  float sheen = pow(1.0 - ndotl, 2.2) * pow(1.0 - abs(dot(L.xy, vec2(0.4, 0.6))) * 0.3, 1.0);
  float rim = pow(1.0 - ndotv, 2.0);
  vec3 deep = vec3(0.14, 0.04, 0.24);
  vec3 plush = vec3(0.58, 0.22, 0.85);
  vec3 col = mix(deep, plush, ndotl * 0.65 + nap * 0.25);
  col += vec3(0.86, 0.58, 1.0) * (sheen * 0.55 + rim * 0.35) * (0.65 + 0.35 * fiber) * u_spec;
  return col;
}

// 3: Woven 2x2 Twill Carbon Fiber
vec3 shadeCarbon(vec2 uv, vec3 L, vec3 V) {
  vec2 g = uv * vec2(26.0, 18.0) * u_scale;
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float twill = mod(cell.x + cell.y, 4.0);
  bool horiz = twill < 2.0;

  // Curved cylindrical tow profile
  float curve = horiz ? (f.y - 0.5) * 2.0 : (f.x - 0.5) * 2.0;
  float strand = horiz ? sin(f.x * 3.14159) : sin(f.y * 3.14159);
  vec3 N = horiz
    ? normalize(vec3(0.0, curve * 0.55, sqrt(max(0.1, 1.0 - curve * curve * 0.3))))
    : normalize(vec3(curve * 0.55, 0.0, sqrt(max(0.1, 1.0 - curve * curve * 0.3))));

  vec3 H = normalize(L + V);
  float aniso = horiz
    ? exp(-(H.x * H.x * 18.0 + H.y * H.y * 2.5) / max(0.15, u_roughness))
    : exp(-(H.y * H.y * 18.0 + H.x * H.x * 2.5) / max(0.15, u_roughness));

  float diff = max(dot(N, L), 0.0);
  vec3 base = vec3(0.055, 0.062, 0.075) * (0.65 + 0.55 * strand);
  return base * (0.45 + 0.75 * diff) + vec3(0.75, 0.82, 0.92) * aniso * strand * 0.75 * u_spec;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / u_res;
  vec3 col = mix(vec3(0.028, 0.032, 0.048), vec3(0.048, 0.052, 0.078), uv.y);

  for (int i = 0; i < 4; i++) {
    vec4 rect = u_cards[i];
    if (rect.z <= 1.0) continue;

    vec2 p = px - rect.xy;
    float r = 44.0;
    float d = sdRoundBox(p, rect.zw, min(r, min(rect.z, rect.w)));

    // Soft drop shadow
    float sh = exp(-max(sdRoundBox(p + vec2(0.0, 14.0), rect.zw, min(r, min(rect.z, rect.w))), 0.0) * 0.035) * 0.55;
    col *= 1.0 - sh * smoothstep(-2.0, 12.0, d);

    float mask = 1.0 - smoothstep(-1.0, 1.0, d);
    if (mask > 0.001) {
      vec2 localUv = (p / (rect.zw * 2.0)) + 0.5;
      vec3 L = normalize(vec3((u_mouse - px) / max(u_res.x * 0.35, 1.0), u_lightZ));
      vec3 V = vec3(0.0, 0.0, 1.0);

      vec3 matCol;
      if (i == 0) matCol = shadeAluminum(localUv, L, V);
      else if (i == 1) matCol = shadeOilSlick(localUv, L, V);
      else if (i == 2) matCol = shadeVelvet(localUv, L, V);
      else matCol = shadeCarbon(localUv, L, V);

      // Subtle dark vignette at bottom for legible UI copy
      matCol *= mix(0.68, 1.05, smoothstep(0.0, 0.65, localUv.y));

      // Crisp metallic border
      float rim = 1.0 - smoothstep(0.0, 2.2, abs(d));
      matCol += vec3(0.75, 0.85, 1.0) * rim * (0.28 + 0.42 * u_hovers[i]);

      col = mix(col, matCol, mask);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  lightZ: 0.55,
  roughness: 0.42,
  scale: 1.0,
  spec: 1.15,
  fallback: false,
  mouse: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.35 },
};

const cards = Array.from({ length: 4 }, (_, i) => document.querySelector(`[data-mat="${i}"]`));
const hoverTargets = new Float32Array(4);
const hoverSmooth = new Float32Array(4);
const cardRects = new Float32Array(4 * 4);

cards.forEach((el, idx) => {
  if (!el) return;
  el.addEventListener('pointerenter', () => { hoverTargets[idx] = 1; });
  el.addEventListener('pointerleave', () => { hoverTargets[idx] = 0; });
});

window.addEventListener('pointermove', (e) => {
  state.mouse.x = e.clientX;
  state.mouse.y = e.clientY;
});

let program = null;
let locs = {};

if (gl) {
  try {
    program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
    gl.useProgram(program);
    createFullscreenQuad(gl, program);
    locs = {
      res: gl.getUniformLocation(program, 'u_res'),
      time: gl.getUniformLocation(program, 'u_time'),
      mouse: gl.getUniformLocation(program, 'u_mouse'),
      cards: gl.getUniformLocation(program, 'u_cards'),
      hovers: gl.getUniformLocation(program, 'u_hovers'),
      lightZ: gl.getUniformLocation(program, 'u_lightZ'),
      roughness: gl.getUniformLocation(program, 'u_roughness'),
      scale: gl.getUniformLocation(program, 'u_scale'),
      spec: gl.getUniformLocation(program, 'u_spec'),
    };
  } catch (err) {
    console.error(err);
    document.body.classList.add('css-fallback');
  }
} else {
  document.body.classList.add('css-fallback');
}

function render(now) {
  requestAnimationFrame(render);
  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  const w = canvas.width;
  const h = canvas.height;
  const dpr = w / Math.max(1, canvas.clientWidth);
  gl.viewport(0, 0, w, h);

  for (let i = 0; i < 4; i++) {
    hoverSmooth[i] += (hoverTargets[i] - hoverSmooth[i]) * 0.14;
    const el = cards[i];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    cardRects[i * 4 + 0] = (r.left + r.width * 0.5) * dpr;
    cardRects[i * 4 + 1] = h - (r.top + r.height * 0.5) * dpr;
    cardRects[i * 4 + 2] = r.width * 0.5 * dpr;
    cardRects[i * 4 + 3] = r.height * 0.5 * dpr;
  }

  gl.uniform2f(locs.res, w, h);
  gl.uniform1f(locs.time, now * 0.001);
  gl.uniform2f(locs.mouse, state.mouse.x * dpr, h - state.mouse.y * dpr);
  gl.uniform4fv(locs.cards, cardRects);
  gl.uniform1fv(locs.hovers, hoverSmooth);
  gl.uniform1f(locs.lightZ, state.lightZ);
  gl.uniform1f(locs.roughness, state.roughness);
  gl.uniform1f(locs.scale, state.scale);
  gl.uniform1f(locs.spec, state.spec);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '04 · Procedural Materials',
  badge: 'Micro-BRDF',
  cssLimitNote: 'CSS gradients are static 2D fills; they cannot evaluate cursor-dependent anisotropic BRDFs, thin-film interference, or woven normal maps per pixel.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'lightZ', label: 'Light Elevation', min: 0.15, max: 1.4, step: 0.05, value: state.lightZ },
    { key: 'roughness', label: 'Surface Roughness', min: 0.12, max: 0.95, step: 0.02, value: state.roughness },
    { key: 'scale', label: 'Pattern Scale', min: 0.5, max: 2.2, step: 0.05, value: state.scale },
    { key: 'spec', label: 'Specular Gain', min: 0.3, max: 2.0, step: 0.05, value: state.spec },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
