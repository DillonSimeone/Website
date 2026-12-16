import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const FRAG_SRC = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_beamAngle;
uniform float u_time;
uniform float u_dispersion;
uniform float u_beamIntensity;
uniform float u_prismSize;
uniform float u_caustics;

// Equilateral triangle signed distance function (centered at origin)
float sdEquilateralTriangle(vec2 p, float r) {
  const float k = 1.7320508;
  p.x = abs(p.x) - r;
  p.y = p.y + r / k;
  if (p.x + k * p.y > 0.0) {
    p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
  }
  p.x -= clamp(p.x, -2.0 * r, 0.0);
  return -length(p) * sign(p.y);
}

// Smooth spectral rainbow palette for t in [0, 1] (red -> orange -> yellow -> green -> cyan -> blue -> violet)
vec3 spectralColor(float t) {
  vec3 c = vec3(
    smoothstep(0.55, 0.05, t) + smoothstep(0.75, 1.0, t) * 0.45,
    sin(clamp(t, 0.0, 1.0) * 3.14159) * 1.05,
    smoothstep(0.32, 0.85, t)
  );
  return clamp(c, 0.0, 1.0);
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);

  vec3 col = vec3(0.014, 0.016, 0.025);

  // Subtle dark optical bench radial falloff
  col += vec3(0.025, 0.03, 0.048) * exp(-dot(p, p) * 2.2);

  // Central glass prism geometry
  float rPrism = 0.21 * u_prismSize;
  vec2 prismPos = p - vec2(0.0, -0.02);
  float dPrism = sdEquilateralTriangle(prismPos, rPrism);

  // Incoming collimated white light beam from the left hitting the left prism face
  vec2 hitLeft = vec2(-rPrism * 0.46, 0.01);
  vec2 inDir = normalize(vec2(cos(u_beamAngle), sin(u_beamAngle)));
  vec2 toLeft = p - hitLeft;
  float projIn = dot(toLeft, -inDir);
  float perpIn = abs(dot(toLeft, vec2(-inDir.y, inDir.x)));

  if (projIn > -0.01 && dPrism > -0.005) {
    float core = exp(-pow(perpIn / 0.009, 2.0));
    float halo = exp(-pow(perpIn / 0.048, 2.0)) * 0.35;
    // Soft atmospheric dust shimmer along the white beam
    float dust = 0.88 + 0.12 * sin(projIn * 36.0 - u_time * 3.0 + perpIn * 40.0);
    col += vec3(0.98, 0.99, 1.0) * (core + halo) * dust * u_beamIntensity;
  }

  // Internal refracted beam crossing inside the glass prism
  vec2 hitRight = vec2(rPrism * 0.48, -0.02 - sin(u_beamAngle) * 0.05);
  if (dPrism <= 0.002) {
    vec2 seg = hitRight - hitLeft;
    float segLen = max(length(seg), 0.001);
    vec2 segDir = seg / segLen;
    vec2 rel = p - hitLeft;
    float tSeg = clamp(dot(rel, segDir) / segLen, 0.0, 1.0);
    float dSeg = length(rel - segDir * (tSeg * segLen));

    // Beam gradually widens and splits inside the prism
    float wInt = mix(0.012, 0.042 * u_dispersion, tSeg);
    float intGlow = exp(-pow(dSeg / max(wInt, 0.008), 2.0));
    float crossPos = clamp((dot(rel, vec2(-segDir.y, segDir.x)) / (wInt * 2.2)) + 0.5, 0.0, 1.0);
    vec3 intTint = mix(vec3(1.0), spectralColor(1.0 - crossPos), tSeg * 0.72);
    col += intTint * intGlow * 0.85 * u_beamIntensity;

    // Glass body internal reflection tint
    float innerBevel = smoothstep(-0.045, 0.0, dPrism);
    col += vec3(0.14, 0.18, 0.26) * (0.35 + 0.65 * innerBevel);
  }

  // Outgoing continuous spectral rainbow caustic fan on the right side
  vec2 fromExit = p - hitRight;
  float distExit = length(fromExit);
  if (fromExit.x > -0.02 && dPrism > -0.004) {
    float outAngle = atan(fromExit.y, fromExit.x);
    float centerAngle = -0.18 + u_beamAngle * 0.52;
    float halfSpread = 0.22 * u_dispersion;

    // Normalized wavelength coordinate across the fan [0 = red top, 1 = violet bottom]
    float specT = (centerAngle + halfSpread - outAngle) / max(halfSpread * 2.0, 0.001);

    if (specT > -0.15 && specT < 1.15) {
      float fanMask = smoothstep(-0.08, 0.06, specT) * smoothstep(1.08, 0.94, specT);
      float fade = exp(-distExit * 0.95) * smoothstep(0.0, 0.05, distExit);

      // Caustic optical interference ripples radiating inside the rainbow fan
      float causticWave = 0.72 + 0.28 * sin(specT * 34.0 - u_time * 2.2 + distExit * 18.0)
                                      * cos(distExit * 22.0 - u_time * 1.5);
      float causticBoost = mix(1.0, causticWave * 1.35, clamp(u_caustics, 0.0, 1.5) * 0.65);

      vec3 rainbow = spectralColor(clamp(specT, 0.0, 1.0));
      col += rainbow * fanMask * fade * causticBoost * 1.15 * u_beamIntensity;

      // Soft outer spectral bloom
      float bloom = exp(-pow((specT - 0.5) * 1.6, 2.0)) * fade * 0.24;
      col += rainbow * bloom * u_beamIntensity;
    }
  }

  // Crisp glass prism beveled edges and grazing Fresnel glint
  float edgeLine = exp(-pow(dPrism / 0.005, 2.0));
  float outerHalo = exp(-pow(max(dPrism, 0.0) / 0.024, 2.0)) * 0.22;
  col += vec3(0.86, 0.93, 1.0) * edgeLine * 0.9;
  col += vec3(0.45, 0.75, 1.0) * outerHalo;

  // Entry & exit caustic hotspot sparkles on prism faces
  col += vec3(1.0, 0.98, 0.94) * exp(-length(p - hitLeft) * 32.0) * 0.95 * u_beamIntensity;
  col += vec3(0.95, 0.96, 1.0) * exp(-length(p - hitRight) * 26.0) * 0.75 * u_beamIntensity;

  gl_FragColor = vec4(col, 1.0);
}
`;

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
const angleReadout = document.getElementById('angle-readout');

const state = {
  dispersion: 1.1,
  beamIntensity: 1.15,
  prismSize: 1.05,
  caustics: 0.95,
  fallback: false,
};

let targetAngle = 0.28;
let smoothAngle = 0.28;

window.addEventListener('pointermove', (e) => {
  const ny = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  // Map vertical pointer position to incoming beam incidence angle
  targetAngle = (0.5 - ny) * 1.15;
});

const hud = initShaderHud({
  title: 'Prism Rainbow Caustics',
  badge: 'Dispersion',
  cssLimitNote: 'CSS gradients cannot compute ray-prism SDF intersections, wavelength-dependent dispersion fans, and live caustic interference.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'dispersion', label: 'Spectral Spread', min: 0.4, max: 2.0, step: 0.05, value: state.dispersion },
    { key: 'beamIntensity', label: 'Beam Luminance', min: 0.4, max: 2.0, step: 0.05, value: state.beamIntensity },
    { key: 'prismSize', label: 'Prism Scale', min: 0.65, max: 1.5, step: 0.05, value: state.prismSize },
    { key: 'caustics', label: 'Caustic Shimmer', min: 0.0, max: 1.5, step: 0.05, value: state.caustics },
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
  const uBeamAngle = gl.getUniformLocation(program, 'u_beamAngle');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uDispersion = gl.getUniformLocation(program, 'u_dispersion');
  const uBeamIntensity = gl.getUniformLocation(program, 'u_beamIntensity');
  const uPrismSize = gl.getUniformLocation(program, 'u_prismSize');
  const uCaustics = gl.getUniformLocation(program, 'u_caustics');

  const start = performance.now();

  function frame() {
    smoothAngle += (targetAngle - smoothAngle) * 0.1;
    const deg = ((smoothAngle * 180) / Math.PI).toFixed(1);
    angleReadout.textContent = `${deg} DEG`;

    if (!state.fallback) {
      resizeCanvas(canvas, 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uBeamAngle, smoothAngle);
      gl.uniform1f(uTime, (performance.now() - start) * 0.001);
      gl.uniform1f(uDispersion, state.dispersion);
      gl.uniform1f(uBeamIntensity, state.beamIntensity);
      gl.uniform1f(uPrismSize, state.prismSize);
      gl.uniform1f(uCaustics, state.caustics);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
