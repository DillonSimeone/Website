import { createScrollRail } from '../kit/scroll-rail.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const WAYPOINTS = [
  {
    stop: 0,
    title: 'Threshold Gate',
    desc: 'Monolithic brutalist ribbed corridor with overhead light channels. Scroll or use Arrow keys to glide continuously along the Z axis.',
    accent: '#38bdf8',
  },
  {
    stop: 0.25,
    title: 'Harmonic Atrium',
    desc: 'Fluted cylindrical colonnade with vaulted arches. Damped interpolation turns coarse wheel ticks into fluid camera momentum.',
    accent: '#818cf8',
  },
  {
    stop: 0.5,
    title: 'Prism Nexus',
    desc: 'Octagonal crystal-faceted gallery with suspended geometric rings. Each chamber blends smoothly in signed-distance space.',
    accent: '#c084fc',
  },
  {
    stop: 0.75,
    title: 'Resonance Vault',
    desc: 'Hyperbolic cathedral ribs and illuminated floor conduits. Waypoint snapping settles smoothly once scroll velocity decays.',
    accent: '#f472b6',
  },
  {
    stop: 1,
    title: 'Horizon Overlook',
    desc: 'Open cantilevered observatory deck facing the terminal spire. Reverse scroll or pick any section dot below to return.',
    accent: '#34d399',
  },
];

const canvas = document.getElementById('rail-canvas');
const progressFill = document.getElementById('progress-fill');
const waypointCard = document.getElementById('waypoint-card');
const stopIndexEl = document.getElementById('stop-index');
const stopTitleEl = document.getElementById('stop-title');
const stopDescEl = document.getElementById('stop-desc');
const zReadout = document.getElementById('z-readout');
const tReadout = document.getElementById('t-readout');
const vReadout = document.getElementById('v-readout');

const MAX_Z = 64.0;
let renderScale = 1.0;

const VERT_SRC = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;

uniform vec2 u_res;
uniform float u_camZ;
uniform float u_time;
uniform float u_vel;

mat2 rot(float a) {
  float s = sin(a), c = cos(a);
  return mat2(c, -s, s, c);
}

// Smooth minimum for architectural blending
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Chamber 0 (Z ~ 0): Brutalist ribbed rectangular tunnel
float sdChamber0(vec3 p) {
  vec2 q = abs(p.xy) - vec2(2.65, 2.05);
  float tunnel = -max(q.x, q.y);
  // Repeating structural ribs along Z
  float rz = mod(p.z + 1.5, 3.0) - 1.5;
  vec2 rq = abs(p.xy) - vec2(2.35, 1.82);
  float rib = max(-max(rq.x, rq.y), abs(rz) - 0.22);
  // Floor recessed walkway
  float floorStep = p.y + 1.85 - 0.08 * step(1.1, abs(p.x));
  return min(min(tunnel, rib), floorStep);
}

// Chamber 1 (Z ~ 16): Fluted cylindrical colonnade atrium
float sdChamber1(vec3 p) {
  float r = length(p.xy - vec2(0.0, 0.25));
  float vault = 3.25 - r;
  // Side colonnade pillars
  float pz = mod(p.z + 2.0, 4.0) - 2.0;
  vec3 colP = vec3(abs(p.x) - 2.35, p.y, pz);
  float col = length(colP.xz) - 0.34;
  // Subtle fluting
  float flute = sin(atan(colP.z, colP.x) * 8.0) * 0.025;
  col += flute;
  float floorY = p.y + 1.85;
  return min(min(vault, col), floorY);
}

// Chamber 2 (Z ~ 32): Octagonal prism nexus with suspended rings
float sdChamber2(vec3 p) {
  vec2 ap = abs(p.xy);
  float oct = max(max(ap.x, ap.y), (ap.x + ap.y) * 0.70710678);
  float shell = 3.05 - oct;
  // Twisted chamfered rings every 3.5m
  float rz = mod(p.z + 1.75, 3.5) - 1.75;
  vec2 rp = rot(floor((p.z + 1.75) / 3.5) * 0.35) * p.xy;
  vec2 ar = abs(rp);
  float ringOct = max(max(ar.x, ar.y), (ar.x + ar.y) * 0.70710678);
  float ring = max(abs(ringOct - 2.15) - 0.16, abs(rz) - 0.18);
  float floorY = p.y + 1.95;
  return min(min(shell, ring), floorY);
}

// Chamber 3 (Z ~ 48): Vaulted cathedral ribs & conduits
float sdChamber3(vec3 p) {
  // Pointed gothic-like arch cross-section
  float archX = abs(p.x) - 2.55;
  float archY = (p.y - 0.35) + abs(p.x) * 0.55 - 2.25;
  float shell = -max(archX, archY);
  // Repeating diagonal ribs
  float rz = mod(p.z + 1.25, 2.5) - 1.25;
  float ribArch = -max(abs(p.x) - 2.2, (p.y - 0.35) + abs(p.x) * 0.55 - 1.95);
  float rib = max(ribArch, abs(rz) - 0.16);
  // Twin floor rail conduits
  float rail = max(abs(abs(p.x) - 1.35) - 0.14, abs(p.y + 1.72) - 0.14);
  float floorY = p.y + 1.85;
  return min(min(min(shell, rib), floorY), rail);
}

// Chamber 4 (Z ~ 64): Open observatory deck + terminal horizon spire
float sdChamber4(vec3 p) {
  // Open floor deck with side low parapets
  float deck = max(p.y + 1.85, abs(p.x) - 3.6);
  float parapet = max(abs(abs(p.x) - 3.45) - 0.18, abs(p.y + 1.35) - 0.45);
  // Overhead cantilevered frame beams every 6m
  float bz = mod(p.z + 3.0, 6.0) - 3.0;
  float beam = max(abs(p.y - 2.95) - 0.16, abs(bz) - 0.22);
  float sidePost = max(abs(abs(p.x) - 3.45) - 0.18, abs(bz) - 0.22);
  float canopy = min(beam, sidePost);
  // Distant horizon spire monolith at Z = 76
  vec3 sp = p - vec3(0.0, 0.8, 76.0);
  sp.xz = rot(u_time * 0.25) * sp.xz;
  float spire = max(max(abs(sp.x), abs(sp.z)) - 0.95 + sp.y * 0.06, abs(sp.y) - 7.5);
  // Halo ring around spire
  vec3 hp = p - vec3(0.0, 1.4, 76.0);
  float halo = length(vec2(length(hp.xy) - 2.6, hp.z)) - 0.14;
  return min(min(min(deck, parapet), canopy), min(spire, halo));
}

// Blend across the 5 chambers continuously based on world Z
float mapScene(vec3 p) {
  float zNorm = clamp(p.z / 16.0, 0.0, 4.0);
  float d0 = sdChamber0(p);
  float d1 = sdChamber1(p);
  float d2 = sdChamber2(p);
  float d3 = sdChamber3(p);
  float d4 = sdChamber4(p);

  float d = d0;
  d = mix(d, d1, smoothstep(0.35, 0.85, zNorm));
  d = mix(d, d2, smoothstep(1.35, 1.85, zNorm));
  d = mix(d, d3, smoothstep(2.35, 2.85, zNorm));
  d = mix(d, d4, smoothstep(3.35, 3.85, zNorm));

  // Ensure camera flight corridor is always unobstructed
  float safeTube = 1.05 - length(p.xy - vec2(sin(p.z * 0.07) * 0.25, -0.1));
  return max(d, safeTube * 0.0);
}

vec3 chamberAccent(float z) {
  float zNorm = clamp(z / 16.0, 0.0, 4.0);
  vec3 c0 = vec3(0.22, 0.74, 0.97); // Cyan
  vec3 c1 = vec3(0.51, 0.55, 0.97); // Indigo
  vec3 c2 = vec3(0.75, 0.52, 0.99); // Violet
  vec3 c3 = vec3(0.96, 0.45, 0.71); // Rose
  vec3 c4 = vec3(0.20, 0.83, 0.60); // Emerald
  vec3 c = c0;
  c = mix(c, c1, smoothstep(0.3, 1.0, zNorm));
  c = mix(c, c2, smoothstep(1.3, 2.0, zNorm));
  c = mix(c, c3, smoothstep(2.3, 3.0, zNorm));
  c = mix(c, c4, smoothstep(3.3, 4.0, zNorm));
  return c;
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.004, 0.0);
  return normalize(vec3(
    mapScene(p + e.xyy) - mapScene(p - e.xyy),
    mapScene(p + e.yxy) - mapScene(p - e.yxy),
    mapScene(p + e.yyx) - mapScene(p - e.yyx)
  ));
}

float calcAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.06 + 0.16 * float(i);
    float d = mapScene(p + h * n);
    occ += (h - d) * sca;
    sca *= 0.65;
  }
  return clamp(1.0 - 1.35 * occ, 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);

  // Subtle camera sway & velocity-reactive roll/FOV
  float camX = sin(u_camZ * 0.07) * 0.24;
  float camY = -0.15 + cos(u_camZ * 0.09) * 0.10;
  vec3 ro = vec3(camX, camY, u_camZ);

  float lookZ = u_camZ + 6.0;
  vec3 ta = vec3(sin(lookZ * 0.07) * 0.18, -0.10, lookZ);
  vec3 cw = normalize(ta - ro);
  vec3 up = vec3(sin(u_vel * 18.0) * 0.12, 1.0, 0.0);
  vec3 cu = normalize(cross(cw, up));
  vec3 cv = cross(cu, cw);

  float fov = 1.18 - clamp(abs(u_vel) * 14.0, 0.0, 0.22);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + fov * cw);

  float t = 0.0;
  float maxDist = 48.0;
  bool hit = false;
  for (int i = 0; i < 84; i++) {
    vec3 p = ro + rd * t;
    float d = mapScene(p);
    if (d < 0.004) {
      hit = true;
      break;
    }
    t += d * 0.85;
    if (t > maxDist) break;
  }

  vec3 accent = chamberAccent(u_camZ + 4.0);
  vec3 skyCol = vec3(0.025, 0.035, 0.07) + accent * (0.09 * smoothstep(-0.2, 0.6, rd.y));

  // Subtle starfield in open overlook chamber
  float openFactor = smoothstep(46.0, 60.0, u_camZ);
  if (!hit && openFactor > 0.01) {
    vec2 sg = floor(rd.xy * 110.0);
    float star = fract(sin(dot(sg, vec2(127.1, 311.7))) * 43758.5453);
    if (star > 0.992) {
      skyCol += vec3(0.85, 0.95, 1.0) * openFactor * 0.7;
    }
  }

  vec3 col = skyCol;

  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    float ao = calcAO(p, n);
    vec3 localAccent = chamberAccent(p.z);

    // Key light moving ahead of camera + soft fill
    vec3 lightPos = vec3(0.0, 1.35, u_camZ + 7.5);
    vec3 lDir = normalize(lightPos - p);
    float lDist = length(lightPos - p);
    float atten = 1.0 / (1.0 + 0.045 * lDist + 0.008 * lDist * lDist);

    float diff = max(dot(n, lDir), 0.0);
    vec3 h = normalize(lDir - rd);
    float spec = pow(max(dot(n, h), 0.0), 32.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);

    // Architectural surface shading
    vec3 baseMat = vec3(0.08, 0.10, 0.16);
    // Subtle panel grid lines
    float panelZ = smoothstep(0.95, 0.99, abs(sin(p.z * 3.14159 * 0.5)));
    float panelX = smoothstep(0.96, 0.995, abs(sin(p.x * 3.14159)));
    baseMat += vec3(0.03, 0.04, 0.06) * max(panelZ, panelX);

    col = baseMat * (0.35 + diff * 1.45 * atten) * ao;
    col += localAccent * (spec * 0.85 * atten + fres * 0.22);

    // Emissive architectural light strips
    float stripZ = smoothstep(0.92, 0.985, cos(p.z * 1.5707));
    float ceilStrip = smoothstep(0.28, 0.04, abs(p.x)) * step(1.5, p.y);
    float sideStrip = smoothstep(0.10, 0.02, abs(p.y + 1.72)) * smoothstep(0.18, 0.02, abs(abs(p.x) - 1.35));
    float ribGlow = stripZ * smoothstep(0.8, 0.99, abs(n.z));
    float spireGlow = smoothstep(71.0, 74.5, p.z) * (0.45 + 0.35 * sin(u_time * 2.2 + p.y));

    col += localAccent * (ceilStrip * 1.15 + sideStrip * 0.95 + ribGlow * 0.35 + spireGlow * 0.9);

    // Distance atmospheric fog
    float fog = 1.0 - exp(-0.0022 * t * t);
    col = mix(col, skyCol + localAccent * 0.08, clamp(fog, 0.0, 1.0));
  }

  // Tone mapping & vignette
  col = col / (col + vec3(0.85));
  col = pow(col, vec3(0.92));
  float vig = 1.0 - 0.32 * dot(uv, uv);
  col *= clamp(vig, 0.55, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

function initWebGL() {
  const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'high-performance' });
  if (!gl) return null;

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('ScrollRail shader error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) return null;

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('ScrollRail link error:', gl.getProgramInfoLog(prog));
    return null;
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(prog);

  return {
    gl,
    uRes: gl.getUniformLocation(prog, 'u_res'),
    uCamZ: gl.getUniformLocation(prog, 'u_camZ'),
    uTime: gl.getUniformLocation(prog, 'u_time'),
    uVel: gl.getUniformLocation(prog, 'u_vel'),
  };
}

const webgl = initWebGL();
const fallbackCtx = webgl ? null : canvas.getContext('2d');

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * renderScale;
  canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
  canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
  if (webgl) {
    webgl.gl.viewport(0, 0, canvas.width, canvas.height);
  }
}
window.addEventListener('resize', resize);
resize();

const startTime = performance.now();

function renderCorridor(t, velocity) {
  const camZ = t * MAX_Z;
  if (webgl) {
    const { gl, uRes, uCamZ, uTime, uVel } = webgl;
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uCamZ, camZ);
    gl.uniform1f(uTime, (performance.now() - startTime) * 0.001);
    gl.uniform1f(uVel, velocity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  } else if (fallbackCtx) {
    const w = canvas.width;
    const h = canvas.height;
    fallbackCtx.fillStyle = '#060812';
    fallbackCtx.fillRect(0, 0, w, h);
    fallbackCtx.fillStyle = 'rgba(56,189,248,0.25)';
    fallbackCtx.font = '14px monospace';
    fallbackCtx.fillText(`WebGL unavailable - Z: ${camZ.toFixed(1)}m`, 24, h - 24);
  }
}

const rail = createScrollRail({
  stops: WAYPOINTS.map((w) => w.stop),
  labels: WAYPOINTS.map((w) => w.title),
  damping: 0.085,
  snap: true,
  mount: document.getElementById('rail-nav-mount'),
  onUpdate: ({ t, velocity }) => {
    progressFill.style.width = `${(t * 100).toFixed(2)}%`;
    zReadout.textContent = `${(t * MAX_Z).toFixed(1)}m`;
    tReadout.textContent = t.toFixed(3);
    vReadout.textContent = Math.abs(velocity).toFixed(4);
    renderCorridor(t, velocity);
  },
  onStopChange: ({ index }) => {
    const wp = WAYPOINTS[index] || WAYPOINTS[0];
    stopIndexEl.textContent = `CHAMBER 0${index + 1} / 0${WAYPOINTS.length}`;
    stopIndexEl.style.color = wp.accent;
    stopTitleEl.textContent = wp.title;
    stopDescEl.textContent = wp.desc;
    if (waypointCard) {
      waypointCard.style.borderColor = `${wp.accent}55`;
    }
  },
});

initKineticDemoUI({
  title: '01 - Scroll Rail',
  controls: [
    { id: 'damping', type: 'range', label: 'Damping', min: 0.02, max: 0.25, step: 0.005, value: 0.085 },
    { id: 'quality', type: 'range', label: 'Render Scale', min: 0.5, max: 1.25, step: 0.05, value: 1.0, unit: 'x' },
    { id: 'snap', type: 'toggle', label: 'Waypoint Snap', value: true },
    { id: 'next', type: 'button', label: 'Advance Next Chamber' },
    { id: 'reset', type: 'button', label: 'Reset to Gate' },
  ],
  onControlChange(id, val) {
    if (id === 'damping') rail.setConfig({ damping: val });
    if (id === 'quality') {
      renderScale = val;
      resize();
    }
    if (id === 'snap') rail.setConfig({ snap: val });
    if (id === 'next') rail.next();
    if (id === 'reset') rail.goToStop(0);
  },
  snippet: `import { createScrollRail } from './kit/scroll-rail.js';

const rail = createScrollRail({
  stops: [0, 0.25, 0.5, 0.75, 1],
  damping: 0.085,
  mount: document.querySelector('#rail-nav'),
  onUpdate: ({ t, velocity }) => updateCameraZ(t * 64, velocity),
  onStopChange: ({ index, label }) => updateHud(index, label),
});`,
});
