import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_time;
uniform float u_radius;
uniform float u_magnify;
uniform float u_dispersion;
uniform float u_edgeGlow;

// Rich optical calibration pattern so magnification & RGB dispersion are unmistakable
vec3 sampleScene(vec2 p) {
  vec3 bg = vec3(0.055, 0.065, 0.09);

  // Fine millimeter grid
  vec2 g1 = abs(fract(p * 18.0 - 0.5) - 0.5);
  float fineGrid = smoothstep(0.04, 0.0, min(g1.x, g1.y));
  vec2 g2 = abs(fract(p * 3.0 - 0.5) - 0.5);
  float majorGrid = smoothstep(0.015, 0.0, min(g2.x, g2.y));

  vec3 col = bg;
  col += vec3(0.08, 0.10, 0.14) * fineGrid;
  col += vec3(0.22, 0.27, 0.36) * majorGrid;

  // Concentric Siemens-star / optical resolution target at center-right
  vec2 tc = p - vec2(0.18, 0.02);
  float r = length(tc);
  float ang = atan(tc.y, tc.x);
  float star = smoothstep(-0.08, 0.08, sin(ang * 24.0 + u_time * 0.2));
  float starMask = smoothstep(0.32, 0.31, r) * smoothstep(0.055, 0.062, r);
  col = mix(col, mix(vec3(0.09, 0.11, 0.15), vec3(0.92, 0.95, 1.0), star), starMask * 0.85);

  // Concentric measurement rings around target
  float rings = smoothstep(0.008, 0.0, abs(fract(r * 16.0) - 0.5)) * smoothstep(0.42, 0.38, r);
  col += vec3(0.35, 0.78, 1.0) * rings * 0.55;

  // High-contrast halftone dot array on lower-left
  vec2 hc = p - vec2(-0.34, -0.05);
  vec2 cell = fract(hc * 22.0) - 0.5;
  float dotMask = smoothstep(0.24, 0.17, length(cell));
  float boxMask = smoothstep(0.24, 0.23, max(abs(hc.x), abs(hc.y)));
  col = mix(col, vec3(0.95, 0.88, 0.72), dotMask * boxMask * 0.75);

  // Diagonal micro-lines (resolution bars)
  vec2 bc = p - vec2(-0.34, 0.26);
  float bars = smoothstep(-0.1, 0.1, sin((bc.x + bc.y) * 140.0));
  float barBox = smoothstep(0.14, 0.13, abs(bc.x)) * smoothstep(0.06, 0.055, abs(bc.y));
  col = mix(col, mix(vec3(0.07), vec3(0.96), bars), barBox);

  // Color calibration swatches on right margin
  vec2 sc = p - vec2(0.62, 0.0);
  if (abs(sc.x) < 0.045 && abs(sc.y) < 0.28) {
    float idx = floor((sc.y + 0.28) / 0.112);
    vec3 swatch = idx < 1.0 ? vec3(0.95, 0.22, 0.32)
                : idx < 2.0 ? vec3(0.98, 0.74, 0.18)
                : idx < 3.0 ? vec3(0.18, 0.86, 0.62)
                : idx < 4.0 ? vec3(0.22, 0.65, 0.98)
                : vec3(0.95, 0.96, 1.0);
    col = swatch;
  }

  return col;
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 m = vec2((u_mouse.x - 0.5) * aspect, u_mouse.y - 0.5);

  vec2 diff = p - m;
  float dist = length(diff);
  float R = u_radius;

  vec3 col = sampleScene(p);

  if (dist < R * 1.15) {
    float nd = clamp(dist / R, 0.0, 1.0);
    // Smooth spherical dome normal for lens refraction
    float dome = sqrt(max(0.0, 1.0 - nd * nd));
    float edgeMask = smoothstep(R, R - 0.006, dist);

    // Magnifying distortion pushes sample coordinates toward lens center
    float magFactor = 1.0 - (1.0 - 1.0 / max(u_magnify, 1.01)) * (1.0 - nd * nd * 0.55);

    // Chromatic dispersion shifts R, G, B radially by distinct refractive strengths
    float disp = u_dispersion * (0.35 + 0.65 * nd * nd);
    vec2 dir = dist > 0.0001 ? diff / dist : vec2(0.0);

    vec2 pR = m + diff * magFactor + dir * (disp * 0.028);
    vec2 pG = m + diff * magFactor;
    vec2 pB = m + diff * magFactor - dir * (disp * 0.028);

    vec3 lensCol = vec3(
      sampleScene(pR).r,
      sampleScene(pG).g,
      sampleScene(pB).b
    );

    // Optical glass Fresnel rim + top-left studio specular glint
    float fresnel = pow(nd, 3.2) * u_edgeGlow;
    vec3 rimTint = mix(vec3(0.45, 0.85, 1.0), vec3(1.0, 0.55, 0.85), 0.5 + 0.5 * dir.x);
    lensCol += rimTint * fresnel * 0.65;

    vec2 specPos = diff - vec2(-R * 0.34, R * 0.36);
    float spec = exp(-dot(specPos, specPos) / (R * R * 0.07)) * 0.45 * dome;
    lensCol += vec3(0.95, 0.98, 1.0) * spec;

    // Subtle glass rim shadow outside aperture
    float dropShadow = smoothstep(R * 1.14, R * 0.98, dist) * (1.0 - edgeMask);
    col *= (1.0 - dropShadow * 0.45);

    // Crisp beveled outer glass ring
    float bezel = smoothstep(0.008, 0.0, abs(dist - R));
    col = mix(col, lensCol, edgeMask);
    col += vec3(0.85, 0.93, 1.0) * bezel * (0.45 + 0.35 * u_edgeGlow);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  radius: 0.21,
  magnify: 1.65,
  dispersion: 1.0,
  edgeGlow: 0.75,
  fallback: false,
};

const targetMouse = { x: 0.56, y: 0.52 };
const smoothMouse = { x: 0.56, y: 0.52 };

window.addEventListener('pointermove', (e) => {
  targetMouse.x = e.clientX / Math.max(window.innerWidth, 1);
  targetMouse.y = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
});

const hud = initShaderHud({
  title: 'Chromatic Aberration Lens',
  badge: 'Optics',
  cssLimitNote: 'CSS backdrop-filter cannot perform per-pixel radial lens refraction or wavelength-dependent RGB chromatic dispersion.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'radius', label: 'Lens Radius', min: 0.1, max: 0.38, step: 0.01, value: state.radius },
    { key: 'magnify', label: 'Magnification', min: 1.05, max: 2.6, step: 0.05, value: state.magnify },
    { key: 'dispersion', label: 'RGB Dispersion', min: 0.0, max: 2.5, step: 0.05, value: state.dispersion },
    { key: 'edgeGlow', label: 'Glass Fresnel Rim', min: 0.0, max: 1.5, step: 0.05, value: state.edgeGlow },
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
  const uMouse = gl.getUniformLocation(program, 'u_mouse');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uRadius = gl.getUniformLocation(program, 'u_radius');
  const uMagnify = gl.getUniformLocation(program, 'u_magnify');
  const uDispersion = gl.getUniformLocation(program, 'u_dispersion');
  const uEdgeGlow = gl.getUniformLocation(program, 'u_edgeGlow');

  const start = performance.now();

  function frame() {
    smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.14;
    smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.14;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform1f(uRadius, state.radius);
      gl.uniform1f(uMagnify, state.magnify);
      gl.uniform1f(uDispersion, state.dispersion);
      gl.uniform1f(uEdgeGlow, state.edgeGlow);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
