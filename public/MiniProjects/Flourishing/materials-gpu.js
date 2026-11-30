/**
 * materials-gpu.js
 * Transparent fullscreen WebGL procedural micro-surface BRDF shader layer.
 * Renders real-time anisotropic bronze/steel, thin-film iridescence, velvet sheen,
 * and 2x2 twill carbon fiber directly behind DOM .gpu-card elements.
 */

const MAX_CARDS = 8;

const VERT_SRC = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform vec4 u_cards[${MAX_CARDS}];
uniform float u_mats[${MAX_CARDS}];
uniform float u_hovers[${MAX_CARDS}];
uniform float u_selected[${MAX_CARDS}];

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

// 0: Anisotropic Brushed Bronze / Aged Steel (Ward BRDF)
vec3 shadeBrushedMetal(vec2 uv, vec3 L, vec3 V, float warmth) {
  float streak = noise(vec2(uv.x * 14.0, uv.y * 240.0));
  float fine = noise(vec2(uv.x * 44.0, uv.y * 480.0));
  float grain = mix(streak, fine, 0.45);
  vec3 N = normalize(vec3((grain - 0.5) * 0.14, (fine - 0.5) * 0.32, 1.0));
  vec3 H = normalize(L + V);
  float ax = 0.11;
  float ay = 0.62;
  float aniso = exp(-((H.x * H.x) / (ax * ax) + (H.y * H.y) / (ay * ay)) * 1.7);
  float diff = max(dot(N, L), 0.0);
  vec3 bronzeBase = vec3(0.24, 0.19, 0.13);
  vec3 steelBase = vec3(0.18, 0.21, 0.26);
  vec3 base = mix(steelBase, bronzeBase, warmth) * (0.78 + 0.28 * grain);
  vec3 specTint = mix(vec3(0.84, 0.90, 0.98), vec3(0.98, 0.85, 0.64), warmth);
  return base * (0.42 + 0.68 * diff) + specTint * aniso * 0.78;
}

// 1: Oil-Slick Thin-Film Iridescence
vec3 shadeOilSlick(vec2 uv, vec3 L, vec3 V) {
  vec2 p = uv * 3.4;
  float n1 = fbm(p + vec2(u_time * 0.045, -u_time * 0.03));
  float n2 = fbm(p * 1.7 + n1 * 2.0);
  vec3 N = normalize(vec3((n1 - 0.5) * 0.6, (n2 - 0.5) * 0.6, 1.0));
  vec3 H = normalize(L + V);
  float ndotv = max(dot(N, V), 0.0);
  float ndoth = max(dot(N, H), 0.0);
  vec3 irid = thinFilm(n2 * 1.65 + (1.0 - ndotv) * 1.3 + dot(L.xy, uv - 0.5) * 0.8);
  float spec = pow(ndoth, 42.0);
  vec3 base = vec3(0.035, 0.045, 0.068) + irid * (0.18 + 0.24 * max(dot(N, L), 0.0));
  return base + mix(irid, vec3(0.95, 0.96, 1.0), 0.45) * spec * 0.72;
}

// 2: Royal Velvet Sheen (Charlie grazing lobe)
vec3 shadeVelvet(vec2 uv, vec3 L, vec3 V) {
  float fiber = noise(uv * 220.0);
  float nap = fbm(uv * 7.5);
  vec3 N = normalize(vec3((fiber - 0.5) * 0.24 + (nap - 0.5) * 0.28, (nap - 0.5) * 0.28, 1.0));
  float ndotl = max(dot(N, L), 0.0);
  float ndotv = max(dot(N, V), 0.0);
  float sheen = pow(1.0 - ndotl, 2.2) * pow(1.0 - abs(dot(L.xy, vec2(0.4, 0.6))) * 0.3, 1.0);
  float rim = pow(1.0 - ndotv, 2.0);
  vec3 deep = vec3(0.11, 0.04, 0.18);
  vec3 plush = vec3(0.38, 0.16, 0.56);
  vec3 col = mix(deep, plush, ndotl * 0.62 + nap * 0.24);
  col += vec3(0.84, 0.62, 0.98) * (sheen * 0.48 + rim * 0.28) * (0.65 + 0.35 * fiber);
  return col;
}

// 3: Woven 2x2 Twill Carbon Fiber
vec3 shadeCarbon(vec2 uv, vec3 L, vec3 V) {
  vec2 g = uv * vec2(26.0, 18.0);
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float twill = mod(cell.x + cell.y, 4.0);
  bool horiz = twill < 2.0;

  float curve = horiz ? (f.y - 0.5) * 2.0 : (f.x - 0.5) * 2.0;
  float strand = horiz ? sin(f.x * 3.14159) : sin(f.y * 3.14159);
  vec3 N = horiz
    ? normalize(vec3(0.0, curve * 0.55, sqrt(max(0.1, 1.0 - curve * curve * 0.3))))
    : normalize(vec3(curve * 0.55, 0.0, sqrt(max(0.1, 1.0 - curve * curve * 0.3))));

  vec3 H = normalize(L + V);
  float aniso = horiz
    ? exp(-(H.x * H.x * 16.0 + H.y * H.y * 2.4) / 0.44)
    : exp(-(H.y * H.y * 16.0 + H.x * H.x * 2.4) / 0.44);

  float diff = max(dot(N, L), 0.0);
  vec3 base = vec3(0.055, 0.065, 0.082) * (0.68 + 0.52 * strand);
  return base * (0.45 + 0.72 * diff) + vec3(0.76, 0.86, 0.96) * aniso * strand * 0.68;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec4 outCol = vec4(0.0);

  for (int i = 0; i < ${MAX_CARDS}; i++) {
    vec4 rect = u_cards[i];
    if (rect.z <= 1.0) continue;

    vec2 p = px - rect.xy;
    float r = 28.0;
    float d = sdRoundBox(p, rect.zw, min(r, min(rect.z, rect.w)));

    // Soft drop shadow beneath card onto transparent background
    float dShadow = sdRoundBox(p + vec2(0.0, 12.0), rect.zw, min(r, min(rect.z, rect.w)));
    float shadowAlpha = exp(-max(dShadow, 0.0) * 0.045) * 0.48 * smoothstep(-2.0, 10.0, d);
    if (shadowAlpha > 0.002) {
      outCol = mix(outCol, vec4(0.01, 0.012, 0.02, 1.0), shadowAlpha * (1.0 - outCol.a));
      outCol.a = max(outCol.a, shadowAlpha);
    }

    float mask = 1.0 - smoothstep(-1.0, 1.0, d);
    if (mask > 0.001) {
      vec2 localUv = (p / (rect.zw * 2.0)) + 0.5;
      vec3 L = normalize(vec3((u_mouse - px) / max(u_res.x * 0.34, 1.0), 0.58));
      vec3 V = vec3(0.0, 0.0, 1.0);

      float matType = u_mats[i];
      vec3 matCol;
      if (matType < 0.5) matCol = shadeBrushedMetal(localUv, L, V, 0.78);
      else if (matType < 1.5) matCol = shadeOilSlick(localUv, L, V);
      else if (matType < 2.5) matCol = shadeVelvet(localUv, L, V);
      else if (matType < 3.5) matCol = shadeCarbon(localUv, L, V);
      else matCol = shadeBrushedMetal(localUv, L, V, 0.08);

      // Legibility darkening gradient so UI typography stays crisp
      matCol *= mix(0.56, 0.92, smoothstep(0.0, 0.72, localUv.y));

      // Subtle warm golden lift when selected
      float sel = u_selected[i];
      float hov = u_hovers[i];
      matCol += vec3(0.18, 0.13, 0.05) * sel * 0.45;

      // Crisp specular rim border
      float rim = 1.0 - smoothstep(0.0, 2.2, abs(d));
      vec3 rimCol = mix(vec3(0.76, 0.84, 0.96), vec3(0.96, 0.78, 0.46), clamp(sel + hov * 0.4, 0.0, 1.0));
      matCol += rimCol * rim * (0.24 + 0.38 * hov + 0.52 * sel);

      // Slight glass translucency (0.91 alpha) so sanctuary depth subtly breathes through
      float cardAlpha = mask * 0.91;
      outCol.rgb = mix(outCol.rgb, matCol, cardAlpha);
      outCol.a = max(outCol.a, cardAlpha);
    }
  }

  // Premultiplied alpha output
  gl_FragColor = vec4(outCol.rgb * outCol.a, outCol.a);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

export function createMaterialSurfaceLayer(canvas) {
  const gl = canvas.getContext('webgl', {
    antialias: true,
    alpha: true,
    premultipliedAlpha: true,
  });

  if (!gl) {
    document.body.classList.add('css-fallback');
    return {
      syncCards() {},
      destroy() {},
    };
  }

  let program;
  try {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
  } catch (err) {
    console.error('Procedural GPU material init failed:', err);
    document.body.classList.add('css-fallback');
    return {
      syncCards() {},
      destroy() {},
    };
  }

  gl.useProgram(program);
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );
  const posLoc = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  const locs = {
    res: gl.getUniformLocation(program, 'u_res'),
    time: gl.getUniformLocation(program, 'u_time'),
    mouse: gl.getUniformLocation(program, 'u_mouse'),
    cards: gl.getUniformLocation(program, 'u_cards'),
    mats: gl.getUniformLocation(program, 'u_mats'),
    hovers: gl.getUniformLocation(program, 'u_hovers'),
    selected: gl.getUniformLocation(program, 'u_selected'),
  };

  let trackedCards = [];
  const cardRects = new Float32Array(MAX_CARDS * 4);
  const cardMats = new Float32Array(MAX_CARDS);
  const hoverTargets = new Float32Array(MAX_CARDS);
  const hoverSmooth = new Float32Array(MAX_CARDS);
  const selectedSmooth = new Float32Array(MAX_CARDS);

  const pointer = {
    x: window.innerWidth * 0.5,
    y: window.innerHeight * 0.32,
    tx: window.innerWidth * 0.5,
    ty: window.innerHeight * 0.32,
  };

  function onPointerMove(e) {
    pointer.tx = e.clientX;
    pointer.ty = e.clientY;
  }
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  function syncCards() {
    const nodes = Array.from(document.querySelectorAll('.gpu-card')).slice(0, MAX_CARDS);
    trackedCards = nodes;
    hoverTargets.fill(0);

    nodes.forEach((el, idx) => {
      if (el.dataset.gpuBound) return;
      el.dataset.gpuBound = '1';
      el.addEventListener('pointerenter', () => {
        const currentIndex = trackedCards.indexOf(el);
        if (currentIndex >= 0) hoverTargets[currentIndex] = 1;
      });
      el.addEventListener('pointerleave', () => {
        const currentIndex = trackedCards.indexOf(el);
        if (currentIndex >= 0) hoverTargets[currentIndex] = 0;
      });
    });
  }

  let rafId = null;
  let destroyed = false;

  function render(now) {
    if (destroyed) return;
    rafId = requestAnimationFrame(render);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayW = Math.max(1, Math.floor(window.innerWidth * dpr));
    const displayH = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== displayW || canvas.height !== displayH) {
      canvas.width = displayW;
      canvas.height = displayH;
    }

    gl.viewport(0, 0, displayW, displayH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    pointer.x += (pointer.tx - pointer.x) * 0.16;
    pointer.y += (pointer.ty - pointer.y) * 0.16;

    cardRects.fill(0);
    for (let i = 0; i < MAX_CARDS; i++) {
      const el = trackedCards[i];
      if (!el || !el.isConnected) {
        hoverSmooth[i] *= 0.85;
        selectedSmooth[i] *= 0.85;
        continue;
      }
      const r = el.getBoundingClientRect();
      // Skip cards completely outside viewport
      if (r.width < 2 || r.height < 2 || r.bottom < -40 || r.top > window.innerHeight + 40) {
        continue;
      }

      cardRects[i * 4 + 0] = (r.left + r.width * 0.5) * dpr;
      cardRects[i * 4 + 1] = displayH - (r.top + r.height * 0.5) * dpr;
      cardRects[i * 4 + 2] = r.width * 0.5 * dpr;
      cardRects[i * 4 + 3] = r.height * 0.5 * dpr;
      cardMats[i] = Number(el.dataset.mat ?? (i % 4));

      const isSelected = el.classList.contains('is-selected') ? 1 : 0;
      hoverSmooth[i] += (hoverTargets[i] - hoverSmooth[i]) * 0.14;
      selectedSmooth[i] += (isSelected - selectedSmooth[i]) * 0.14;
    }

    gl.uniform2f(locs.res, displayW, displayH);
    gl.uniform1f(locs.time, now * 0.001);
    gl.uniform2f(locs.mouse, pointer.x * dpr, displayH - pointer.y * dpr);
    gl.uniform4fv(locs.cards, cardRects);
    gl.uniform1fv(locs.mats, cardMats);
    gl.uniform1fv(locs.hovers, hoverSmooth);
    gl.uniform1fv(locs.selected, selectedSmooth);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  rafId = requestAnimationFrame(render);

  return {
    syncCards,
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
    },
  };
}
