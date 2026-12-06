import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';
import { initShaderHud } from '../shared/shader-hud.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform float u_density;
uniform float u_healRate;
uniform float u_seamGlow;
uniform float u_facet;

// 4 card masks: xy = center in aspect space, zw = half-size
uniform vec4 u_cards[4];
// 6 impact slots: xy = pos in aspect space, z = age (sec), w = strength (0 = inactive)
uniform vec4 u_impacts[6];
// Unique per-impact random seeds: x = rotation angle, y = scale jitter, zw = voronoi offset
uniform vec4 u_seeds[6];
// Live press-and-hold stress: xy = pos, z = stress amount
uniform vec3 u_stress;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Returns vec3(edgeDist = F2 - F1, cellId.x, cellId.y)
vec3 voronoiEdge(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);

  float f1 = 8.0;
  float f2 = 8.0;
  vec2 bestId = vec2(0.0);

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        bestId = n + g;
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  float edge = sqrt(f2) - sqrt(f1);
  return vec3(edge, bestId);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);

  // Determine if pixel lies inside any glass card
  float cardSdf = 1e5;
  for (int i = 0; i < 4; i++) {
    vec2 b = u_cards[i].zw;
    if (b.x > 0.001) {
      cardSdf = min(cardSdf, sdRoundBox(p - u_cards[i].xy, b, 0.026));
    }
  }
  float cardMask = smoothstep(0.004, -0.004, cardSdf);
  if (cardMask <= 0.001) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // Accumulate fracture field from all active impacts + live hold stress
  float totalCrack = 0.0;
  float totalHeat = 0.0;
  float totalTilt = 0.0;
  vec2 dominantDir = vec2(0.0);

  for (int i = 0; i < 6; i++) {
    float strength = u_impacts[i].w;
    if (strength <= 0.001) continue;

    vec2 impPos = u_impacts[i].xy;
    float age = u_impacts[i].z;
    float heal = clamp(1.0 - age * u_healRate * 0.34, 0.0, 1.0);
    if (heal <= 0.001) continue;

    vec2 dvec = p - impPos;
    float dist = length(dvec);
    // Shockwave expands quickly, then contracts as it heals
    float expand = smoothstep(0.0, 0.18, age);
    float maxRadius = (0.12 + 0.34 * strength) * expand * pow(heal, 0.55);

    if (dist < maxRadius + 0.06) {
      // Unique per-impact rotation, anisotropic scale, and Voronoi seed offset
      vec4 sd = u_seeds[i];
      float ca = cos(sd.x), sa = sin(sd.x);
      vec2 rotDvec = vec2(dvec.x * ca - dvec.y * sa, dvec.x * sa + dvec.y * ca);
      float aniso = mix(0.75, 1.35, fract(sd.y * 3.17));
      vec2 shaped = vec2(rotDvec.x * aniso, rotDvec.y / aniso);

      float radialMask = smoothstep(maxRadius, maxRadius * 0.12, dist);
      float swirlAmt = (sd.y - 0.5) * 0.45;
      float radialPull = mix(0.12, 0.34, fract(sd.x * 1.73));
      vec2 radialDir = normalize(shaped + 0.0001);
      vec2 perpDir = vec2(-radialDir.y, radialDir.x);

      vec2 warped = shaped * (u_density * mix(0.78, 1.38, sd.y))
        + radialDir * (radialPull / (dist + 0.16))
        + perpDir * (swirlAmt / (dist + 0.25))
        + sd.zw;
      vec3 v = voronoiEdge(warped);

      float seamWidth = mix(0.022, 0.085, radialMask * heal);
      float seam = 1.0 - smoothstep(0.0, seamWidth, v.x);
      float hotRim = 1.0 - smoothstep(0.0, seamWidth * 2.2, v.x);

      // Fine secondary micro-cracks with distinct per-impact offset
      vec3 v2 = voronoiEdge(warped * 2.15 + sd.wz * 1.7 + 7.3);
      float micro = (1.0 - smoothstep(0.0, 0.04, v2.x)) * radialMask * 0.55;

      float cellHash = fract(sin(dot(v.yz + sd.zw, vec2(127.1, 311.7))) * 43758.5453);
      totalCrack = max(totalCrack, (seam + micro) * radialMask * heal);
      totalHeat += hotRim * radialMask * heal * (0.45 + 0.55 * exp(-age * 1.4));
      totalTilt += radialMask * heal * (cellHash - 0.5) * 2.0;
      dominantDir += normalize(dvec + 0.0001) * radialMask * heal;
    }
  }

  // Live press-and-hold stress buildup
  if (u_stress.z > 0.005) {
    vec2 svec = p - u_stress.xy;
    float sdist = length(svec);
    float srad = 0.06 + 0.16 * u_stress.z;
    if (sdist < srad) {
      float smask = smoothstep(srad, 0.0, sdist) * u_stress.z;
      vec3 sv = voronoiEdge(p * (u_density * 1.35));
      float sseam = 1.0 - smoothstep(0.0, 0.055 * smask, sv.x);
      totalCrack = max(totalCrack, sseam * smask);
      totalHeat += sseam * smask * 1.25;
    }
  }

  // Faceted glass specular reflection on tilted shards
  vec3 lightDir = normalize(vec3(0.45, 0.72, 0.65));
  vec3 shardN = normalize(vec3(dominantDir * totalTilt * 0.9, 1.0));
  float spec = pow(max(dot(shardN, lightDir), 0.0), 18.0) * abs(totalTilt) * u_facet;

  // Chromatic fracture glow (ice cyan core + warm amber annealing spark)
  vec3 crackCol = mix(vec3(0.32, 0.85, 1.0), vec3(1.0, 0.84, 0.48), clamp(totalHeat * 0.6, 0.0, 1.0));
  vec3 color = crackCol * totalCrack * (0.95 + 0.75 * u_seamGlow);
  color += vec3(0.68, 0.92, 1.0) * spec * 0.55;
  color += vec3(0.22, 0.74, 1.0) * totalHeat * 0.35 * u_seamGlow;

  float alpha = clamp((totalCrack * 0.92 + totalHeat * 0.32 + spec * 0.42) * cardMask, 0.0, 0.96);
  gl_FragColor = vec4(color * cardMask, alpha);
}
`;

const canvas = document.getElementById('shatter-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });

const MAX_IMPACTS = 6;
const impacts = Array.from({ length: MAX_IMPACTS }, () => ({
  x: 0,
  y: 0,
  born: -999,
  strength: 0,
  angle: 0,
  scaleJitter: 0.5,
  offX: 0,
  offY: 0,
}));
let nextSlot = 0;

const state = {
  density: 11.0,
  healRate: 0.45,
  seamGlow: 1.35,
  facet: 0.9,
  fallback: false,
  holding: false,
  holdX: 0,
  holdY: 0,
  holdStart: 0,
  stressAmt: 0,
};

const cards = Array.from(document.querySelectorAll('[data-glass-card]'));

function clientToAspect(clientX, clientY) {
  const w = Math.max(window.innerWidth, 1);
  const h = Math.max(window.innerHeight, 1);
  const aspect = w / h;
  return {
    x: (clientX / w - 0.5) * aspect,
    y: 0.5 - clientY / h,
  };
}

function addImpact(clientX, clientY, strength = 1.0) {
  const pt = clientToAspect(clientX, clientY);
  const slot = impacts[nextSlot];
  slot.x = pt.x;
  slot.y = pt.y;
  slot.born = performance.now() * 0.001;
  slot.strength = Math.min(1.4, Math.max(0.45, strength));
  slot.angle = Math.random() * Math.PI * 2;
  slot.scaleJitter = Math.random();
  slot.offX = (Math.random() - 0.5) * 80.0;
  slot.offY = (Math.random() - 0.5) * 80.0;
  nextSlot = (nextSlot + 1) % MAX_IMPACTS;
}

cards.forEach((card) => {
  card.addEventListener('pointerdown', (e) => {
    state.holding = true;
    state.holdStart = performance.now();
    const pt = clientToAspect(e.clientX, e.clientY);
    state.holdX = pt.x;
    state.holdY = pt.y;
    card.classList.add('is-impacted');
  });

  card.addEventListener('pointermove', (e) => {
    if (!state.holding) return;
    const pt = clientToAspect(e.clientX, e.clientY);
    state.holdX = pt.x;
    state.holdY = pt.y;
  });
});

window.addEventListener('pointerup', (e) => {
  if (!state.holding) return;
  const heldSec = (performance.now() - state.holdStart) * 0.001;
  state.holding = false;
  state.stressAmt = 0;
  addImpact(e.clientX, e.clientY, 0.8 + Math.min(0.6, heldSec * 0.9));
});

document.getElementById('btn-strike-all')?.addEventListener('click', () => {
  cards.forEach((card, idx) => {
    const r = card.getBoundingClientRect();
    setTimeout(() => {
      addImpact(
        r.left + r.width * (0.35 + Math.random() * 0.3),
        r.top + r.height * (0.35 + Math.random() * 0.3),
        1.15
      );
      card.classList.add('is-impacted');
    }, idx * 80);
  });
});

document.getElementById('btn-heal-now')?.addEventListener('click', () => {
  impacts.forEach((im) => {
    im.strength = 0;
  });
  cards.forEach((c) => {
    c.classList.remove('is-impacted');
    const st = c.querySelector('.g-status');
    if (st) st.textContent = 'INTEGRITY 100%';
  });
});

initShaderHud({
  title: 'Voronoi Shatter Glass',
  badge: 'F2-F1 Glass',
  cssLimitNote: 'CSS cannot generate procedural Voronoi fracture networks, per-shard tilted specular normals, or continuous radial self-healing seams.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'density', label: 'Cell Density', min: 5.0, max: 22.0, step: 0.5, value: state.density },
    { key: 'healRate', label: 'Self-Heal Speed', min: 0.15, max: 1.4, step: 0.05, value: state.healRate },
    { key: 'seamGlow', label: 'Fracture Glow', min: 0.3, max: 2.5, step: 0.05, value: state.seamGlow },
    { key: 'facet', label: 'Shard Specular', min: 0.0, max: 1.8, step: 0.05, value: state.facet },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

if (!gl) {
  document.body.classList.add('css-fallback');
} else {
  const program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
  createFullscreenQuad(gl, program);
  gl.useProgram(program);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const locs = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    density: gl.getUniformLocation(program, 'u_density'),
    healRate: gl.getUniformLocation(program, 'u_healRate'),
    seamGlow: gl.getUniformLocation(program, 'u_seamGlow'),
    facet: gl.getUniformLocation(program, 'u_facet'),
    cards: gl.getUniformLocation(program, 'u_cards[0]'),
    impacts: gl.getUniformLocation(program, 'u_impacts[0]'),
    seeds: gl.getUniformLocation(program, 'u_seeds[0]'),
    stress: gl.getUniformLocation(program, 'u_stress'),
  };

  const cardData = new Float32Array(4 * 4);
  const impactData = new Float32Array(MAX_IMPACTS * 4);
  const seedData = new Float32Array(MAX_IMPACTS * 4);

  // Trigger an initial subtle demo fracture on card 1 so the user sees it immediately
  setTimeout(() => {
    const first = cards[0];
    if (first) {
      const r = first.getBoundingClientRect();
      addImpact(r.left + r.width * 0.58, r.top + r.height * 0.46, 1.0);
    }
  }, 350);

  function updateCardTelemetry(nowSec) {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    const aspect = w / h;

    for (let i = 0; i < 4; i++) {
      const el = cards[i];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const cx = ((r.left + r.width * 0.5) / w - 0.5) * aspect;
      const cy = 0.5 - (r.top + r.height * 0.5) / h;
      const hx = (r.width * 0.5 / w) * aspect;
      const hy = r.height * 0.5 / h;
      cardData[i * 4 + 0] = cx;
      cardData[i * 4 + 1] = cy;
      cardData[i * 4 + 2] = hx;
      cardData[i * 4 + 3] = hy;

      // Compute approximate integrity readout per card
      let damage = 0;
      for (let j = 0; j < MAX_IMPACTS; j++) {
        const im = impacts[j];
        if (im.strength <= 0) continue;
        const age = nowSec - im.born;
        const heal = Math.max(0, 1 - age * state.healRate * 0.34);
        if (heal <= 0.01) continue;
        if (Math.abs(im.x - cx) < hx + 0.08 && Math.abs(im.y - cy) < hy + 0.08) {
          damage = Math.max(damage, heal * im.strength * 0.65);
        }
      }
      const integrity = Math.round((1 - Math.min(0.88, damage)) * 100);
      const st = el.querySelector('.g-status');
      if (st) {
        st.textContent = integrity < 99 ? `ANNEALING ${integrity}%` : 'INTEGRITY 100%';
      }
      if (integrity >= 99) el.classList.remove('is-impacted');
    }
  }

  function render(ms) {
    requestAnimationFrame(render);
    if (state.fallback) return;

    resizeCanvas(canvas, 2);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const t = ms * 0.001;
    updateCardTelemetry(t);

    if (state.holding) {
      state.stressAmt = Math.min(1.0, (ms - state.holdStart) / 650);
    } else {
      state.stressAmt *= 0.85;
    }

    for (let i = 0; i < MAX_IMPACTS; i++) {
      const im = impacts[i];
      impactData[i * 4 + 0] = im.x;
      impactData[i * 4 + 1] = im.y;
      impactData[i * 4 + 2] = Math.max(0, t - im.born);
      impactData[i * 4 + 3] = im.strength;
      seedData[i * 4 + 0] = im.angle;
      seedData[i * 4 + 1] = im.scaleJitter;
      seedData[i * 4 + 2] = im.offX;
      seedData[i * 4 + 3] = im.offY;
    }

    gl.uniform2f(locs.res, canvas.width, canvas.height);
    gl.uniform1f(locs.time, t);
    gl.uniform1f(locs.density, state.density);
    gl.uniform1f(locs.healRate, state.healRate);
    gl.uniform1f(locs.seamGlow, state.seamGlow);
    gl.uniform1f(locs.facet, state.facet);
    gl.uniform4fv(locs.cards, cardData);
    gl.uniform4fv(locs.impacts, impactData);
    gl.uniform4fv(locs.seeds, seedData);
    gl.uniform3f(locs.stress, state.holdX, state.holdY, state.stressAmt);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  requestAnimationFrame(render);
}
