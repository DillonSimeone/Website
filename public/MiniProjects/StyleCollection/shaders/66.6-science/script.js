import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const GALAXY_PREVIEW_FRAG = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;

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
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = r * p * 2.03;
    a *= 0.5;
  }
  return v;
}

float tattooMask(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  float ring = smoothstep(0.42, 0.39, r) * smoothstep(0.02, 0.06, r);
  float petals = 0.31 + 0.085 * cos(a * 6.0 + u_time * 0.25);
  float outer = smoothstep(petals + 0.02, petals - 0.01, r);
  float diamond = smoothstep(0.28, 0.26, abs(p.x) + abs(p.y));
  return max(outer, diamond * 0.9) * smoothstep(0.46, 0.43, r) + ring * 0.15;
}

void main() {
  vec2 uv = v_uv - 0.5;
  uv.x *= u_res.x / max(u_res.y, 1.0);
  float t = u_time * 0.35;

  float mask = clamp(tattooMask(uv), 0.0, 1.0);
  float r = length(uv);
  float a = atan(uv.y, uv.x);

  vec3 col = vec3(0.018, 0.02, 0.04);
  if (mask > 0.01) {
    vec3 gal = vec3(0.01, 0.008, 0.03);
    for (int i = 0; i < 12; i++) {
      float fi = float(i) / 12.0;
      float depth = mix(0.65, 2.2, fi);
      float twist = r * 7.5 - t * (0.7 + fi * 0.3);
      vec2 sp = vec2(cos(a + twist), sin(a + twist)) * r * depth;
      float arm = pow(max(0.0, cos((a + r * 7.0 - t) * 2.0)), 2.5);
      float n = fbm(sp * 3.8 + vec2(fi * 4.1, -t * 0.25));
      float d = smoothstep(0.32, 0.85, n) * (0.35 + 0.65 * arm) * exp(-r * 2.6);
      vec3 tint = mix(vec3(0.62, 0.18, 1.0), vec3(0.12, 0.9, 1.0), fi);
      tint = mix(tint, vec3(1.0, 0.42, 0.85), arm * 0.45);
      gal += tint * d * 0.28;
    }
    gal += vec3(1.0, 0.92, 0.85) * exp(-r * 14.0) * 1.4;
    col = mix(col, gal, mask);
  }

  float edge = smoothstep(0.08, 0.0, abs(mask - 0.5));
  col += mix(vec3(0.75, 0.25, 1.0), vec3(0.15, 0.92, 1.0), 0.5 + 0.5 * sin(u_time + a * 3.0)) * edge * 0.7;

  gl_FragColor = vec4(col, 1.0);
}
`;

const VISCERA_PREVIEW_FRAG = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;

mat2 rm2d(float a) {
  return mat2(cos(a), sin(a), -sin(a), cos(a));
}

float aperiodicSin(float x) {
  return sin(1.3591409 * x + 1.04) * sin(3.141592 * x);
}

float fbm(vec2 uv) {
  vec2 n = vec2(0.0);
  vec2 q = vec2(0.0);
  vec2 u = uv - 0.5;
  float centeredDot = dot(u, u);
  float freq = 11.0 - (0.5 - centeredDot) * 6.0;
  float result = 0.0;
  mat2 m = rm2d(5.0);
  for (int i = 0; i < 16; i++) {
    u = m * u;
    n = m * n;
    q = u * freq + u_time * 1.1 + aperiodicSin(u_time * 0.7 - centeredDot * 1.2) * 0.55 + float(i) + n;
    result += dot(cos(q) / freq, vec2(1.8));
    n -= sin(q);
    freq *= 1.18;
  }
  return result;
}

void main() {
  vec2 uv = (v_uv - 0.5);
  uv.x *= u_res.x / max(u_res.y, 1.0);
  uv = uv * 0.85 + 0.5;

  float e = 0.004;
  float h0 = clamp(fbm(uv), 0.0, 1.0);
  float hx = clamp(fbm(uv + vec2(e, 0.0)), 0.0, 1.0);
  float hy = clamp(fbm(uv + vec2(0.0, e)), 0.0, 1.0);

  vec3 nrm = normalize(vec3((hx - h0) * 14.0, (hy - h0) * 14.0, 0.55));
  vec3 lDir = normalize(vec3(0.45, 0.55, 0.7));
  vec3 vDir = vec3(0.0, 0.0, 1.0);
  float diff = pow(max(dot(nrm, lDir), 0.0), 3.0);
  float spec = pow(max(dot(reflect(-lDir, nrm), vDir), 0.0), 38.0);
  float fres = pow(1.0 - max(dot(nrm, vDir), 0.0), 2.8);

  vec3 col = vec3(h0 * 0.92, h0 * 0.03, h0 * 0.16);
  col += vec3(1.0, 0.32, 0.18) * diff * 0.55;
  col += vec3(1.0, 0.85, 0.88) * spec * 1.1;
  col += vec3(1.0, 0.06, 0.24) * fres * 0.65;

  gl_FragColor = vec4(col, 1.0);
}
`;

function startPreview(canvasId, fragSrc) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) return;

  const program = createProgram(gl, FULLSCREEN_VERT, fragSrc);
  gl.useProgram(program);
  createFullscreenQuad(gl, program);

  const uRes = gl.getUniformLocation(program, 'u_res');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const start = performance.now();

  function tick() {
    resizeCanvas(canvas, 1.5);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, (performance.now() - start) * 0.001);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

startPreview('preview-galaxy', GALAXY_PREVIEW_FRAG);
startPreview('preview-viscera', VISCERA_PREVIEW_FRAG);
