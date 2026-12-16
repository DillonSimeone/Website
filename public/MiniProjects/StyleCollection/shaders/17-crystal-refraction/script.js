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
uniform float u_facets;
uniform float u_ior;
uniform float u_dispersion;
uniform float u_bevel;
uniform float u_tintMode;
uniform vec4 u_cards[3];
uniform float u_pulses[3];

vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453123);
}

// Voronoi returning cell ID, distance to center, and edge distance (F2 - F1)
vec4 voronoi(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  vec2 mg = vec2(0.0);
  vec2 mr = vec2(0.0);
  float md = 8.0;

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      o = 0.5 + 0.42 * sin(u_time * 0.22 + 6.2831 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) {
        md = d;
        mr = r;
        mg = g;
      }
    }
  }

  float edgeDist = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      o = 0.5 + 0.42 * sin(u_time * 0.22 + 6.2831 * o);
      vec2 r = g + o - f;
      if (dot(mr - r, mr - r) > 0.0001) {
        edgeDist = min(edgeDist, dot(0.5 * (mr + r), normalize(r - mr)));
      }
    }
  }

  vec2 cellId = hash22(n + mg);
  return vec4(cellId, sqrt(md), edgeDist);
}

float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 sampleBackdrop(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  p.x *= u_res.x / u_res.y;
  float wave1 = sin(p.x * 2.4 + u_time * 0.35 + sin(p.y * 2.1 - u_time * 0.25));
  float wave2 = cos(p.y * 3.1 - u_time * 0.28 + cos(p.x * 1.9));
  vec3 c1 = vec3(0.03, 0.05, 0.11);
  vec3 c2 = vec3(0.11, 0.17, 0.38);
  vec3 c3 = vec3(0.05, 0.36, 0.52);
  vec3 c4 = vec3(0.32, 0.14, 0.46);

  if (u_tintMode > 1.5) {
    c2 = vec3(0.14, 0.34, 0.44);
    c3 = vec3(0.52, 0.24, 0.44);
    c4 = vec3(0.18, 0.48, 0.42);
  } else if (u_tintMode > 0.5) {
    c2 = vec3(0.24, 0.10, 0.42);
    c3 = vec3(0.46, 0.16, 0.56);
    c4 = vec3(0.12, 0.18, 0.44);
  }

  vec3 col = mix(c1, c2, smoothstep(-1.0, 1.0, wave1));
  col = mix(col, c3, 0.38 * smoothstep(-0.6, 0.9, wave2));
  col += c4 * 0.22 * exp(-length(p - vec2(sin(u_time * 0.3) * 0.6, cos(u_time * 0.23) * 0.4)) * 1.6);

  // Subtle architectural grid behind the crystal cards
  vec2 grid = abs(fract(uv * vec2(18.0, 11.0)) - 0.5);
  float line = 1.0 - smoothstep(0.0, 0.03, min(grid.x, grid.y));
  col += vec3(0.22, 0.42, 0.65) * line * 0.08;
  return col;
}

void main() {
  vec2 uv = v_uv;
  vec2 px = uv * u_res;
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec3 bg = sampleBackdrop(uv);

  // Cursor spotlight in backdrop
  vec2 mDist = (uv - u_mouse) * aspect;
  bg += vec3(0.16, 0.30, 0.52) * exp(-dot(mDist, mDist) * 5.5) * 0.45;

  vec3 color = bg;

  for (int i = 0; i < 3; i++) {
    vec4 rect = u_cards[i];
    if (rect.z <= 1.0 || rect.w <= 1.0) continue;

    vec2 center = rect.xy + rect.zw * 0.5;
    vec2 halfSize = rect.zw * 0.5;
    float d = sdRoundRect(px - center, halfSize, 22.0);

    // Outer caustic shadow / prism halo
    float halo = exp(-max(d, 0.0) * 0.045) * 0.28;
    color += vec3(0.28, 0.62, 0.95) * halo * (0.6 + 0.4 * u_pulses[i]);

    if (d < 0.0) {
      vec2 localUv = (px - rect.xy) / rect.zw;
      vec2 vorUv = localUv * vec2(u_facets, u_facets * (rect.w / max(rect.z, 1.0))) + vec2(float(i) * 3.7, float(i) * 1.9);
      vec4 v = voronoi(vorUv);

      // Per-facet tilted surface normal
      vec2 facetTilt = (v.xy - 0.5) * 1.15;
      float edgeBevel = smoothstep(0.0, 0.16 * u_bevel, v.w);
      vec2 cardEdgeGrad = clamp((px - center) / max(halfSize, vec2(1.0)), -1.0, 1.0);
      float rimFactor = smoothstep(-28.0, 0.0, d);

      vec3 normal = normalize(vec3(
        facetTilt.x * (0.45 + 0.55 * edgeBevel) + cardEdgeGrad.x * rimFactor * 0.65,
        facetTilt.y * (0.45 + 0.55 * edgeBevel) + cardEdgeGrad.y * rimFactor * 0.65,
        1.0
      ));

      vec3 viewDir = vec3(0.0, 0.0, 1.0);
      vec3 lightPos = vec3((u_mouse - uv) * aspect * 2.2, 0.85);
      vec3 lightDir = normalize(lightPos);
      vec3 halfVec = normalize(lightDir + viewDir);

      // Snell refraction with 3-channel RGB spectral dispersion
      float pulseBoost = 1.0 + u_pulses[i] * 0.9;
      float invIor = 1.0 / max(u_ior, 1.05);
      vec3 refrR = refract(-viewDir, normal, clamp(invIor - u_dispersion * 0.035 * pulseBoost, 0.25, 0.98));
      vec3 refrG = refract(-viewDir, normal, clamp(invIor, 0.25, 0.98));
      vec3 refrB = refract(-viewDir, normal, clamp(invIor + u_dispersion * 0.035 * pulseBoost, 0.25, 0.98));

      float refractScale = 0.085 * pulseBoost;
      float r = sampleBackdrop(uv + refrR.xy * refractScale).r;
      float g = sampleBackdrop(uv + refrG.xy * refractScale).g;
      float b = sampleBackdrop(uv + refrB.xy * refractScale).b;
      vec3 refracted = vec3(r, g, b);

      // Internal facet reflection + Fresnel + chromatic ridge glints
      float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 3.0);
      float spec = pow(max(dot(normal, halfVec), 0.0), 36.0);
      float facetEdge = 1.0 - smoothstep(0.0, 0.055 * u_bevel, v.w);

      vec3 prismHue = 0.55 + 0.45 * cos(6.2831 * (v.x + dot(normal.xy, lightDir.xy) * 0.65 + vec3(0.0, 0.33, 0.67)));
      vec3 crystalCol = refracted * 1.15;
      crystalCol += prismHue * (fresnel * 0.42 + facetEdge * 0.32 * u_dispersion);
      crystalCol += vec3(0.95, 0.98, 1.0) * spec * (0.85 + 0.55 * u_pulses[i]);
      crystalCol += prismHue * u_pulses[i] * 0.28 * (1.0 - v.z);

      // Smooth interior anti-aliased blend
      float mask = smoothstep(0.0, -2.0, d);
      color = mix(color, crystalCol, mask * 0.92);
    }
  }

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });

const state = {
  facets: 5.5,
  ior: 1.85,
  dispersion: 1.25,
  bevel: 1.0,
  tintMode: 0.0,
  mouseX: 0.5,
  mouseY: 0.5,
  targetX: 0.5,
  targetY: 0.5,
  fallback: false,
  pulses: [0, 0, 0],
};

const cardEls = Array.from(document.querySelectorAll('.prism-card'));
const presetBtns = Array.from(document.querySelectorAll('.preset-btn'));

const PRESETS = {
  quartz: { tintMode: 0.0, ior: 1.54, dispersion: 0.85 },
  amethyst: { tintMode: 1.0, ior: 1.92, dispersion: 1.35 },
  opal: { tintMode: 2.0, ior: 2.35, dispersion: 1.85 },
};

presetBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    presetBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    const p = PRESETS[btn.dataset.preset];
    if (p) {
      state.tintMode = p.tintMode;
      state.ior = p.ior;
      state.dispersion = p.dispersion;
    }
  });
});

document.querySelectorAll('.card-cta').forEach((btn) => {
  btn.addEventListener('click', () => {
    const idx = Number(btn.dataset.pulse);
    if (!Number.isNaN(idx) && idx >= 0 && idx < 3) {
      state.pulses[idx] = 1.0;
    }
  });
});

window.addEventListener('pointermove', (e) => {
  state.targetX = e.clientX / Math.max(window.innerWidth, 1);
  state.targetY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

initShaderHud({
  title: 'Crystal Prism Refraction',
  badge: 'Voronoi + Snell',
  cssLimitNote:
    'CSS backdrop-filter blurs uniformly and cannot compute Voronoi facet normals, Snell refraction vectors, or per-channel RGB dispersion.',
  fragmentSource: FRAGMENT_SRC,
  uniforms: [
    { key: 'facets', label: 'Facet Density', min: 2.5, max: 11.0, step: 0.5, value: state.facets },
    { key: 'ior', label: 'Refractive Index (IOR)', min: 1.15, max: 2.6, step: 0.01, value: state.ior },
    { key: 'dispersion', label: 'RGB Dispersion', min: 0.0, max: 2.2, step: 0.05, value: state.dispersion },
    { key: 'bevel', label: 'Facet Bevel Width', min: 0.3, max: 2.0, step: 0.05, value: state.bevel },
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
    facets: gl.getUniformLocation(program, 'u_facets'),
    ior: gl.getUniformLocation(program, 'u_ior'),
    dispersion: gl.getUniformLocation(program, 'u_dispersion'),
    bevel: gl.getUniformLocation(program, 'u_bevel'),
    tintMode: gl.getUniformLocation(program, 'u_tintMode'),
    cards: gl.getUniformLocation(program, 'u_cards'),
    pulses: gl.getUniformLocation(program, 'u_pulses'),
  };

  const cardData = new Float32Array(12);
  let lastTs = performance.now();

  function render(now) {
    const dt = Math.min((now - lastTs) * 0.001, 0.05);
    lastTs = now;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);

      state.mouseX += (state.targetX - state.mouseX) * 0.12;
      state.mouseY += (state.targetY - state.mouseY) * 0.12;

      const dpr = canvas.width / Math.max(canvas.clientWidth, 1);
      for (let i = 0; i < 3; i++) {
        state.pulses[i] = Math.max(0, state.pulses[i] - dt * 1.4);
        const el = cardEls[i];
        if (el) {
          const r = el.getBoundingClientRect();
          cardData[i * 4 + 0] = r.left * dpr;
          cardData[i * 4 + 1] = (window.innerHeight - r.bottom) * dpr;
          cardData[i * 4 + 2] = r.width * dpr;
          cardData[i * 4 + 3] = r.height * dpr;
        }
      }

      gl.uniform2f(locs.res, canvas.width, canvas.height);
      gl.uniform1f(locs.time, now * 0.001);
      gl.uniform2f(locs.mouse, state.mouseX, state.mouseY);
      gl.uniform1f(locs.facets, state.facets);
      gl.uniform1f(locs.ior, state.ior);
      gl.uniform1f(locs.dispersion, state.dispersion);
      gl.uniform1f(locs.bevel, state.bevel);
      gl.uniform1f(locs.tintMode, state.tintMode);
      gl.uniform4fv(locs.cards, cardData);
      gl.uniform1fv(locs.pulses, state.pulses);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
}
