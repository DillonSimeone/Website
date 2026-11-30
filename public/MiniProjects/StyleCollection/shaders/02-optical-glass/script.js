import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec4 u_panels[3];
uniform float u_hovers[3];
uniform float u_ior;
uniform float u_dispersion;
uniform float u_caustics;
uniform float u_thickness;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

// Rich procedural architectural optical backdrop
vec3 sampleBackdrop(vec2 uv) {
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec2 p = (uv - 0.5) * aspect;

  vec3 col = mix(vec3(0.03, 0.04, 0.09), vec3(0.08, 0.05, 0.16), uv.y);

  // Diagonal luminous ribbons
  float diag = sin((p.x * 7.5 + p.y * 5.2) + u_time * 0.45);
  col += vec3(0.14, 0.36, 0.58) * smoothstep(0.55, 0.98, diag) * 0.55;

  // High-contrast crisp grid lines to showcase refraction bending
  vec2 g = abs(fract(p * 11.0) - 0.5);
  float gridLine = smoothstep(0.035, 0.008, min(g.x, g.y));
  col += vec3(0.32, 0.62, 0.85) * gridLine * 0.35;

  // Vibrant moving bokeh spheres
  vec2 c1 = vec2(sin(u_time * 0.35) * 0.42, cos(u_time * 0.28) * 0.22);
  vec2 c2 = vec2(cos(u_time * 0.31) * 0.45, sin(u_time * 0.41) * 0.26);
  vec2 c3 = vec2(sin(u_time * 0.22 + 2.0) * 0.35, cos(u_time * 0.33 + 1.0) * 0.25);

  col += vec3(1.0, 0.32, 0.62) * smoothstep(0.38, 0.04, length(p - c1)) * 0.85;
  col += vec3(0.15, 0.85, 1.0) * smoothstep(0.42, 0.05, length(p - c2)) * 0.82;
  col += vec3(0.98, 0.72, 0.22) * smoothstep(0.30, 0.03, length(p - c3)) * 0.70;

  return col;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / u_res;
  vec3 col = sampleBackdrop(uv);

  float radius = 26.0 * (u_res.x / max(u_res.x / 2.0, 1.0));
  float bevelW = 34.0 * u_thickness;

  for (int i = 0; i < 3; i++) {
    vec4 rect = u_panels[i];
    if (rect.z <= 1.0) continue;

    vec2 p = px - rect.xy;
    float r = min(46.0, min(rect.z, rect.w));
    float d = sdRoundBox(p, rect.zw, r);

    // Focused caustics cast slightly offset below each glass panel
    vec2 cp = p + vec2(-12.0, 18.0);
    float cd = sdRoundBox(cp, rect.zw, r);
    float causticBand = exp(-abs(cd + 14.0) * 0.09) * smoothstep(-28.0, 6.0, cd);
    float shimmer = 0.65 + 0.35 * sin(cp.x * 0.045 + cp.y * 0.035 + u_time * 2.1 + float(i));
    col += vec3(0.62, 0.92, 1.0) * causticBand * shimmer * 0.45 * u_caustics * smoothstep(-2.0, 8.0, d);

    // Soft glass shadow
    float sh = exp(-max(cd, 0.0) * 0.04) * 0.42;
    col *= 1.0 - sh * smoothstep(-1.0, 10.0, d);

    float mask = 1.0 - smoothstep(-1.2, 1.2, d);
    if (mask > 0.001) {
      // Analytical SDF gradient for curved glass bevel normal
      vec2 eps = vec2(1.5, 0.0);
      vec2 grad = normalize(vec2(
        sdRoundBox(p + eps.xy, rect.zw, r) - sdRoundBox(p - eps.xy, rect.zw, r),
        sdRoundBox(p + eps.yx, rect.zw, r) - sdRoundBox(p - eps.yx, rect.zw, r)
      ) + 1e-5);

      // Dome / rounded bevel height profile
      float edgeFactor = clamp(1.0 + d / max(bevelW, 1.0), 0.0, 1.0);
      float tilt = pow(edgeFactor, 1.65) * 0.85;
      vec3 N = normalize(vec3(grad * tilt, sqrt(max(0.05, 1.0 - tilt * tilt))));
      vec3 V = vec3(0.0, 0.0, 1.0);

      // Snell's Law RGB chromatic dispersion
      float etaG = 1.0 / max(u_ior, 1.02);
      float etaR = 1.0 / max(u_ior - u_dispersion, 1.01);
      float etaB = 1.0 / max(u_ior + u_dispersion, 1.03);

      vec3 refrR = refract(-V, N, etaR);
      vec3 refrG = refract(-V, N, etaG);
      vec3 refrB = refract(-V, N, etaB);

      float scale = 0.075 * u_thickness;
      vec3 refracted;
      refracted.r = sampleBackdrop(uv + refrR.xy * scale).r;
      refracted.g = sampleBackdrop(uv + refrG.xy * scale).g;
      refracted.b = sampleBackdrop(uv + refrB.xy * scale).b;

      // Subtle frosted tint + Fresnel rim + specular highlight
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      vec3 L = normalize(vec3(-0.45, 0.65, 0.85));
      float spec = pow(max(dot(reflect(-L, N), V), 0.0), 32.0);

      vec3 glass = refracted * 0.92 + vec3(0.06, 0.11, 0.18) * (0.28 + 0.15 * u_hovers[i]);
      glass += vec3(0.75, 0.93, 1.0) * fresnel * (0.65 + 0.35 * u_hovers[i]);
      glass += vec3(1.0, 0.98, 0.95) * spec * 0.85;

      // Specular caustic glint along the inner rim
      float rim = 1.0 - smoothstep(0.0, 2.4, abs(d));
      glass += vec3(0.85, 0.96, 1.0) * rim * 0.65;

      col = mix(col, glass, mask);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  ior: 1.48,
  dispersion: 0.075,
  caustics: 1.15,
  thickness: 1.1,
  fallback: false,
};

const panels = Array.from(document.querySelectorAll('.glass-panel'));
const hoverTargets = new Float32Array(3);
const hoverSmooth = new Float32Array(3);
const panelRects = new Float32Array(3 * 4);

// Draggable glass panels
panels.forEach((panel, idx) => {
  panel.addEventListener('pointerenter', () => { hoverTargets[idx] = 1; });
  panel.addEventListener('pointerleave', () => { hoverTargets[idx] = 0; });

  let dragging = false;
  let offsetX = 0;
  let offsetY = 0;

  panel.addEventListener('pointerdown', (e) => {
    dragging = true;
    panel.setPointerCapture(e.pointerId);
    const rect = panel.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;
    panel.style.zIndex = '10';
  });

  panel.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const x = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, e.clientX - offsetX));
    const y = Math.max(8, Math.min(window.innerHeight - panel.offsetHeight - 8, e.clientY - offsetY));
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
  });

  panel.addEventListener('pointerup', (e) => {
    dragging = false;
    panel.releasePointerCapture(e.pointerId);
    panel.style.zIndex = '';
  });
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
      panels: gl.getUniformLocation(program, 'u_panels'),
      hovers: gl.getUniformLocation(program, 'u_hovers'),
      ior: gl.getUniformLocation(program, 'u_ior'),
      dispersion: gl.getUniformLocation(program, 'u_dispersion'),
      caustics: gl.getUniformLocation(program, 'u_caustics'),
      thickness: gl.getUniformLocation(program, 'u_thickness'),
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

  for (let i = 0; i < 3; i++) {
    hoverSmooth[i] += (hoverTargets[i] - hoverSmooth[i]) * 0.14;
    const el = panels[i];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    panelRects[i * 4 + 0] = (r.left + r.width * 0.5) * dpr;
    panelRects[i * 4 + 1] = h - (r.top + r.height * 0.5) * dpr;
    panelRects[i * 4 + 2] = r.width * 0.5 * dpr;
    panelRects[i * 4 + 3] = r.height * 0.5 * dpr;
  }

  gl.uniform2f(locs.res, w, h);
  gl.uniform1f(locs.time, now * 0.001);
  gl.uniform4fv(locs.panels, panelRects);
  gl.uniform1fv(locs.hovers, hoverSmooth);
  gl.uniform1f(locs.ior, state.ior);
  gl.uniform1f(locs.dispersion, state.dispersion);
  gl.uniform1f(locs.caustics, state.caustics);
  gl.uniform1f(locs.thickness, state.thickness);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
requestAnimationFrame(render);

initShaderHud({
  title: '02 · Optical Glass',
  badge: 'Snell + RGB',
  cssLimitNote: 'CSS backdrop-filter: blur() only averages pixels linearly—it cannot compute Snell refraction, RGB dispersion, or focused caustics.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'ior', label: 'Refractive Index (IOR)', min: 1.05, max: 2.1, step: 0.02, value: state.ior },
    { key: 'dispersion', label: 'RGB Dispersion', min: 0.0, max: 0.2, step: 0.005, value: state.dispersion },
    { key: 'caustics', label: 'Caustic Focus', min: 0.0, max: 2.0, step: 0.05, value: state.caustics },
    { key: 'thickness', label: 'Bevel Thickness', min: 0.4, max: 2.2, step: 0.05, value: state.thickness },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
