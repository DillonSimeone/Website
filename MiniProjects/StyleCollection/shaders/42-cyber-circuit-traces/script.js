import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_target;
uniform float u_time;
uniform float u_pulseSpeed;
uniform float u_traceDensity;
uniform float u_glow;
uniform float u_copperMix;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Segment distance helper
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h);
}

// Connected orthogonal + 45-degree dogleg route from an edge midpoint to target.
// Returns vec2(distanceToTrace, distanceAlongTraceFromEdge)
vec2 sdDoglegRoute(vec2 p, vec2 startPt, vec2 endPt, bool horizFirst) {
  vec2 delta = endPt - startPt;
  float ax = abs(delta.x);
  float ay = abs(delta.y);
  float diag = min(ax, ay);
  vec2 sgn = vec2(delta.x >= 0.0 ? 1.0 : -1.0, delta.y >= 0.0 ? 1.0 : -1.0);

  vec2 mid1, mid2;
  if (horizFirst) {
    float straightX = max(0.0, ax - diag) * 0.5;
    mid1 = startPt + vec2(sgn.x * straightX, 0.0);
    mid2 = mid1 + vec2(sgn.x * diag, sgn.y * diag);
  } else {
    float straightY = max(0.0, ay - diag) * 0.5;
    mid1 = startPt + vec2(0.0, sgn.y * straightY);
    mid2 = mid1 + vec2(sgn.x * diag, sgn.y * diag);
  }

  float l1 = length(mid1 - startPt);
  float l2 = length(mid2 - mid1);
  float l3 = length(endPt - mid2);

  float d1 = sdSeg(p, startPt, mid1);
  float d2 = sdSeg(p, mid1, mid2);
  float d3 = sdSeg(p, mid2, endPt);

  float minD = d1;
  float along = clamp(dot(p - startPt, normalize(mid1 - startPt + 1e-5)), 0.0, l1);
  if (d2 < minD) {
    minD = d2;
    along = l1 + clamp(dot(p - mid1, normalize(mid2 - mid1 + 1e-5)), 0.0, l2);
  }
  if (d3 < minD) {
    minD = d3;
    along = l1 + l2 + clamp(dot(p - mid2, normalize(endPt - mid2 + 1e-5)), 0.0, l3);
  }
  return vec2(minD, along);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 target = vec2((u_target.x - 0.5) * aspect, u_target.y - 0.5);

  // Solder-mask dark emerald substrate
  vec3 maskCol = vec3(0.014, 0.056, 0.044);
  vec3 copperCol = mix(vec3(0.62, 0.36, 0.14), vec3(0.92, 0.62, 0.30), u_copperMix);
  vec3 packetCol = vec3(0.16, 0.98, 0.85);
  vec3 hotCol = vec3(1.0, 0.86, 0.44);

  // Seamless aligned PCB background grid (every trace crosses cell borders at exact 0.0 midpoints)
  float scale = 7.0 * u_traceDensity;
  vec2 gp = p * scale;
  vec2 id = floor(gp);
  vec2 f = fract(gp) - 0.5;

  float rnd = hash21(id);
  float dBgTrace = min(abs(f.x), abs(f.y));
  // Add aligned 45-degree chamfer bridges connecting midpoints (0, +/-0.5) and (+/-0.5, 0)
  if (rnd < 0.38) {
    dBgTrace = min(dBgTrace, sdSeg(f, vec2(-0.5, 0.0), vec2(0.0, 0.5)));
  } else if (rnd < 0.72) {
    dBgTrace = min(dBgTrace, sdSeg(f, vec2(0.5, 0.0), vec2(0.0, -0.5)));
  }
  float bgTraceMask = smoothstep(0.052, 0.026, dBgTrace);
  float dVia = length(f);
  float viaRing = (smoothstep(0.11, 0.085, dVia) - smoothstep(0.052, 0.036, dVia)) * step(0.45, rnd);
  float viaHole = smoothstep(0.04, 0.024, dVia) * step(0.45, rnd);

  // 4 Primary Cardinal Trunk Buses: from Top, Bottom, Left, and Right edge midpoints to target
  // Each trunk carries 3 parallel differential-pair lanes!
  vec2 topMid = vec2(0.0, 0.5);
  vec2 botMid = vec2(0.0, -0.5);
  vec2 leftMid = vec2(-0.5 * aspect, 0.0);
  vec2 rightMid = vec2(0.5 * aspect, 0.0);

  float trunkMask = 0.0;
  float trunkPacket = 0.0;
  float laneGap = 0.024;
  float traceW = 0.0052;

  for (int lane = -1; lane <= 1; lane++) {
    float off = float(lane) * laneGap;
    float phase = float(lane) * 1.15;

    // Top midpoint -> target
    vec2 rTop = sdDoglegRoute(p, topMid + vec2(off, 0.0), target + vec2(off, 0.0), false);
    float mTop = smoothstep(traceW, traceW * 0.35, rTop.x);
    float pTop = pow(max(0.0, sin(rTop.y * 22.0 - u_time * 6.0 * u_pulseSpeed + phase)), 10.0);

    // Bottom midpoint -> target
    vec2 rBot = sdDoglegRoute(p, botMid + vec2(off, 0.0), target + vec2(off, 0.0), false);
    float mBot = smoothstep(traceW, traceW * 0.35, rBot.x);
    float pBot = pow(max(0.0, sin(rBot.y * 22.0 - u_time * 6.0 * u_pulseSpeed + phase + 0.8)), 10.0);

    // Left midpoint -> target
    vec2 rLeft = sdDoglegRoute(p, leftMid + vec2(0.0, off), target + vec2(0.0, off), true);
    float mLeft = smoothstep(traceW, traceW * 0.35, rLeft.x);
    float pLeft = pow(max(0.0, sin(rLeft.y * 22.0 - u_time * 6.0 * u_pulseSpeed + phase + 1.6)), 10.0);

    // Right midpoint -> target
    vec2 rRight = sdDoglegRoute(p, rightMid + vec2(0.0, off), target + vec2(0.0, off), true);
    float mRight = smoothstep(traceW, traceW * 0.35, rRight.x);
    float pRight = pow(max(0.0, sin(rRight.y * 22.0 - u_time * 6.0 * u_pulseSpeed + phase + 2.4)), 10.0);

    trunkMask = max(trunkMask, max(max(mTop, mBot), max(mLeft, mRight)));
    trunkPacket = max(trunkPacket, max(max(mTop * pTop, mBot * pBot), max(mLeft * pLeft, mRight * pRight)));
  }

  float euclid = length(p - target);
  float manhattan = abs(p.x - target.x) + abs(p.y - target.y);
  float bgWave = pow(max(0.0, sin(manhattan * 14.0 + u_time * 3.6 * u_pulseSpeed)), 12.0);
  float targetProx = exp(-euclid * 2.4);

  // Compose PCB layers
  vec3 col = maskCol + sin(p.x * 180.0) * sin(p.y * 180.0) * 0.01;

  // Aligned background copper mesh & vias
  col = mix(col, copperCol * (0.28 + 0.22 * targetProx), bgTraceMask * 0.65);
  col = mix(col, copperCol * 1.15, clamp(viaRing, 0.0, 1.0));
  col = mix(col, vec3(0.01, 0.02, 0.02), viaHole);
  col += packetCol * bgTraceMask * bgWave * 0.35 * u_glow;

  // Primary cardinal trunk buses + high-speed inward data packets
  col = mix(col, copperCol * 1.15, trunkMask * 0.9);
  col += packetCol * trunkPacket * 1.45 * u_glow;
  col += hotCol * trunkMask * pow(trunkPacket, 2.0) * 0.9 * u_glow;

  // Target pad solder ring at mouse/hovered node
  float targetRing = smoothstep(0.032, 0.024, euclid) - smoothstep(0.018, 0.012, euclid);
  col += hotCol * clamp(targetRing, 0.0, 1.0) * 1.2 * u_glow;
  col += packetCol * exp(-euclid * 5.0) * 0.24 * u_glow;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const cards = Array.from(document.querySelectorAll('.pcb-card'));

const state = {
  pulseSpeed: 1.0,
  traceDensity: 1.15,
  glow: 1.1,
  copperMix: 0.65,
  fallback: false,
};

const targetPos = { x: 0.5, y: 0.42 };
const smoothTarget = { x: 0.5, y: 0.42 };

function setTargetFromCard(card) {
  cards.forEach((c) => c.classList.remove('is-active'));
  card.classList.add('is-active');
  const r = card.getBoundingClientRect();
  targetPos.x = (r.left + r.width * 0.5) / Math.max(window.innerWidth, 1);
  targetPos.y = 1.0 - (r.top + r.height * 0.5) / Math.max(window.innerHeight, 1);
}

cards.forEach((card) => {
  card.addEventListener('pointerenter', () => setTargetFromCard(card));
  card.addEventListener('click', () => setTargetFromCard(card));
});

window.addEventListener('pointermove', (e) => {
  if (!e.target.closest('.pcb-card')) {
    targetPos.x = e.clientX / Math.max(window.innerWidth, 1);
    targetPos.y = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  }
});

const hud = initShaderHud({
  title: 'Cyber Circuit Traces',
  badge: 'PCB Bus',
  cssLimitNote: 'CSS gradients cannot generate procedural 45-degree beveled PCB topology with dynamic per-pixel packet routing toward live DOM nodes.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'pulseSpeed', label: 'Packet Velocity', min: 0.2, max: 2.5, step: 0.05, value: state.pulseSpeed },
    { key: 'traceDensity', label: 'Trace Density', min: 0.6, max: 2.2, step: 0.05, value: state.traceDensity },
    { key: 'glow', label: 'Signal Bloom', min: 0.2, max: 2.0, step: 0.05, value: state.glow },
    { key: 'copperMix', label: 'Copper Sheen', min: 0.0, max: 1.0, step: 0.05, value: state.copperMix },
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
  const uTarget = gl.getUniformLocation(program, 'u_target');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uPulseSpeed = gl.getUniformLocation(program, 'u_pulseSpeed');
  const uTraceDensity = gl.getUniformLocation(program, 'u_traceDensity');
  const uGlow = gl.getUniformLocation(program, 'u_glow');
  const uCopperMix = gl.getUniformLocation(program, 'u_copperMix');

  const start = performance.now();
  if (cards[0]) setTargetFromCard(cards[0]);

  function frame() {
    smoothTarget.x += (targetPos.x - smoothTarget.x) * 0.1;
    smoothTarget.y += (targetPos.y - smoothTarget.y) * 0.1;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uTarget, smoothTarget.x, smoothTarget.y);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform1f(uPulseSpeed, state.pulseSpeed);
      gl.uniform1f(uTraceDensity, state.traceDensity);
      gl.uniform1f(uGlow, state.glow);
      gl.uniform1f(uCopperMix, state.copperMix);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
