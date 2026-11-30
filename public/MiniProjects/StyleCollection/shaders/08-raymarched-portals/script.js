import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform vec4 u_cards[3];
uniform float u_hovers[3];
uniform float u_parallax;
uniform float u_fov;
uniform float u_glow;
uniform float u_speed;

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float sdRoundBox2D(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float sdOctahedron(vec3 p, float s) {
  p = abs(p);
  return (p.x + p.y + p.z - s) * 0.57735027;
}

float sdTorus(vec3 p, vec2 t) {
  vec2 q = vec2(length(p.xz) - t.x, p.y);
  return length(q) - t.y;
}

// Portal 0: Infinite Geometric Corridor
float mapCorridor(vec3 p, float t) {
  vec3 q = p;
  q.z = mod(q.z + t * 1.4, 2.2) - 1.1;
  float walls = -sdBox(vec3(q.xy, 0.0), vec3(1.15, 1.35, 10.0));
  float arch = max(sdBox(q, vec3(1.22, 1.42, 0.16)), -sdBox(q, vec3(0.86, 1.05, 0.35)));
  float rails = min(length(vec2(abs(q.x) - 0.84, q.y + 1.02)) - 0.045,
                    length(vec2(abs(q.x) - 0.84, q.y - 1.02)) - 0.045);
  return min(min(walls, arch), rails);
}

// Portal 1: Glowing Octahedral Shrine
float mapShrine(vec3 p, float t) {
  float room = -sdBox(p - vec3(0.0, 0.0, 2.5), vec3(1.65, 1.85, 2.6));
  vec3 q = p - vec3(0.0, sin(t * 1.3) * 0.12, 2.45);
  q.xz *= rot(t * 0.85);
  q.xy *= rot(t * 0.45);
  float crystal = sdOctahedron(q, 0.68);
  vec3 r = p - vec3(0.0, 0.0, 2.45);
  r.xy *= rot(-t * 0.5);
  float ring = sdTorus(r.xzy, vec2(0.95, 0.05));
  return min(room, min(crystal, ring));
}

// Portal 2: Liquid Crystal Torus
float mapTorus(vec3 p, float t) {
  vec3 q = p - vec3(0.0, 0.0, 2.55);
  q.xz *= rot(t * 0.7);
  q.yz *= rot(t * 0.45);
  float twist = sin(q.y * 5.0 + t * 2.2) * 0.08;
  float d = sdTorus(q, vec2(0.72, 0.25 + twist));
  return d + sin(q.x * 8.0 + t) * sin(q.y * 8.0) * 0.025;
}

float mapScene(int id, vec3 p, float t) {
  if (id == 0) return mapCorridor(p, t);
  if (id == 1) return mapShrine(p, t);
  return mapTorus(p, t);
}

vec3 calcNormal(int id, vec3 p, float t) {
  vec2 e = vec2(0.0025, 0.0);
  return normalize(vec3(
    mapScene(id, p + e.xyy, t) - mapScene(id, p - e.xyy, t),
    mapScene(id, p + e.yxy, t) - mapScene(id, p - e.yxy, t),
    mapScene(id, p + e.yyx, t) - mapScene(id, p - e.yyx, t)
  ));
}

vec3 renderPortal(int id, vec2 localUv, vec2 par, float t, float hov) {
  vec3 ro = vec3(par.x * u_parallax, par.y * u_parallax, 0.0);
  vec3 rd = normalize(vec3(localUv - par * u_parallax * 0.35, u_fov));

  float dist = 0.0;
  float glowAcc = 0.0;
  bool hit = false;
  for (int i = 0; i < 48; i++) {
    vec3 p = ro + rd * dist;
    float d = mapScene(id, p, t);
    glowAcc += exp(-abs(d) * 7.5) * 0.032;
    if (d < 0.003) {
      hit = true;
      break;
    }
    dist += d * 0.85;
    if (dist > 14.0) break;
  }

  vec3 accent = id == 0 ? vec3(0.1, 0.88, 1.0) : (id == 1 ? vec3(0.68, 0.42, 1.0) : vec3(1.0, 0.35, 0.72));
  vec3 col = mix(vec3(0.015, 0.02, 0.045), accent * 0.16, glowAcc * u_glow);

  if (hit) {
    vec3 p = ro + rd * dist;
    vec3 N = calcNormal(id, p, t);
    vec3 L = normalize(vec3(par.x * 1.4, 0.8 + par.y, -0.6));
    float diff = max(dot(N, L), 0.0);
    float fres = pow(1.0 - max(dot(N, -rd), 0.0), 3.0);
    float fog = exp(-dist * 0.16);

    vec3 surf = vec3(0.09, 0.11, 0.18) * (0.35 + 0.85 * diff);
    if (id == 2) {
      vec3 irid = 0.55 + 0.45 * cos(6.28318 * (fres * 1.3 + t * 0.15 + vec3(0.0, 0.33, 0.67)));
      surf = mix(surf, irid, 0.75);
    } else if (id == 1 && dist < 3.4) {
      surf += accent * (0.25 + 0.55 * fres);
    } else if (id == 0) {
      float stripes = smoothstep(0.85, 0.98, abs(sin(p.z * 2.85 + t * 4.0)));
      surf += accent * stripes * 0.55;
    }

    col = mix(vec3(0.015, 0.02, 0.045), surf + accent * fres * (0.85 + 0.35 * hov), fog);
  }

  col += accent * glowAcc * 0.55 * u_glow;
  return col;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / u_res;
  vec3 col = mix(vec3(0.022, 0.025, 0.048), vec3(0.045, 0.036, 0.085), uv.y);

  vec2 par = (u_mouse / max(u_res, vec2(1.0)) - 0.5) * 1.25;
  float t = u_time * u_speed;

  for (int i = 0; i < 3; i++) {
    vec4 rect = u_cards[i];
    if (rect.z <= 1.0) continue;

    vec2 p = px - rect.xy;
    float r = min(44.0, min(rect.z, rect.w));
    float d = sdRoundBox2D(p, rect.zw, r);

    float sh = exp(-max(sdRoundBox2D(p + vec2(0.0, 14.0), rect.zw, r), 0.0) * 0.035) * 0.52;
    col *= 1.0 - sh * smoothstep(-2.0, 12.0, d);

    float mask = 1.0 - smoothstep(-1.0, 1.0, d);
    if (mask > 0.001) {
      vec2 localUv = p / max(min(rect.z, rect.w), 1.0);
      vec3 portal = renderPortal(i, localUv, par, t, u_hovers[i]);

      float rim = 1.0 - smoothstep(0.0, 2.4, abs(d));
      portal += vec3(0.65, 0.82, 1.0) * rim * (0.35 + 0.55 * u_hovers[i]);
      col = mix(col, portal, mask);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  parallax: 0.65,
  fov: 1.35,
  glow: 1.15,
  speed: 1.0,
  fallback: false,
  mouse: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 },
  smoothMouse: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 },
};

const cards = Array.from({ length: 3 }, (_, i) => document.querySelector(`[data-portal="${i}"]`));
const hoverTargets = new Float32Array(3);
const hoverSmooth = new Float32Array(3);
const cardRects = new Float32Array(3 * 4);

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
      parallax: gl.getUniformLocation(program, 'u_parallax'),
      fov: gl.getUniformLocation(program, 'u_fov'),
      glow: gl.getUniformLocation(program, 'u_glow'),
      speed: gl.getUniformLocation(program, 'u_speed'),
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

  resizeCanvas(canvas, 1.75);
  const w = canvas.width;
  const h = canvas.height;
  const dpr = w / Math.max(1, canvas.clientWidth);
  gl.viewport(0, 0, w, h);

  state.smoothMouse.x += (state.mouse.x - state.smoothMouse.x) * 0.1;
  state.smoothMouse.y += (state.mouse.y - state.smoothMouse.y) * 0.1;

  for (let i = 0; i < 3; i++) {
    hoverSmooth[i] += (hoverTargets[i] - hoverSmooth[i]) * 0.12;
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
  gl.uniform2f(locs.mouse, state.smoothMouse.x * dpr, h - state.smoothMouse.y * dpr);
  gl.uniform4fv(locs.cards, cardRects);
  gl.uniform1fv(locs.hovers, hoverSmooth);
  gl.uniform1f(locs.parallax, state.parallax);
  gl.uniform1f(locs.fov, state.fov);
  gl.uniform1f(locs.glow, state.glow);
  gl.uniform1f(locs.speed, state.speed);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '08 · Raymarched Portals',
  badge: '3D SDF',
  cssLimitNote: 'CSS 3D transforms only rotate flat 2D planes; they cannot raymarch infinite 3D chambers or curved non-Euclidean volumes inside a card.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'parallax', label: 'Parallax Depth', min: 0.0, max: 1.4, step: 0.05, value: state.parallax },
    { key: 'fov', label: 'Portal Lens FOV', min: 0.8, max: 2.2, step: 0.05, value: state.fov },
    { key: 'glow', label: 'Volumetric Glow', min: 0.3, max: 2.2, step: 0.05, value: state.glow },
    { key: 'speed', label: 'Motion Speed', min: 0.0, max: 2.5, step: 0.05, value: state.speed },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
