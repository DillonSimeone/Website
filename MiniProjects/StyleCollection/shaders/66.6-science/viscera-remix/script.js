import { initShaderHud } from '../../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../../shared/webgl-utils.js';

const FRAG_SRC = `
#extension GL_OES_standard_derivatives : enable
precision highp float;

varying vec2 v_uv;

uniform vec2 u_res;
uniform vec2 u_mouse;
uniform vec2 u_orbA;
uniform vec2 u_orbB;
uniform float u_time;
uniform float u_lurchiness;
uniform float u_speed;
uniform float u_fluidStrength;
uniform float u_specular;
uniform float u_rotation;
uniform int u_viewMode;
uniform int u_palette;
uniform sampler2D u_noiseTex;

#define ITERATIONS 28
#define FREQUENCY_MULTIPLIER 1.18
#define DIFFUSE_STRENGTH 20.0
#define SPECULAR_SHININESS 50.0
#define DIFFUSE_FRESNEL_BIAS 1.0
#define SPECULAR_FRESNEL_BIAS 4.0

mat2 RM2D(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

float aperiodicSin(float x) {
  float eOver2 = 1.3591409;
  float pi = 3.141592;
  return sin(eOver2 * x + 1.04) * sin(pi * x);
}

// MirzaBeig freaky FBM core from ShaderToy X3BGD1
float FBM(vec2 uv) {
  vec2 n = vec2(0.0);
  vec2 q = vec2(0.0);
  vec2 u = uv - 0.5;
  float centeredDot = dot(u, u);
  float frequency = 15.0 - (0.5 - centeredDot) * 8.0;
  float result = 0.0;
  mat2 matrix = RM2D(u_rotation);

  for (int i = 0; i < ITERATIONS; i++) {
    float fi = float(i);
    u = matrix * u;
    n = matrix * n;
    q = u * frequency
      + u_time * u_speed
      + aperiodicSin(u_time * u_lurchiness - centeredDot * 1.2) * 0.4 * u_lurchiness
      + fi
      + n;
    result += dot(cos(q) / frequency, vec2(2.0, 2.0));
    n -= sin(q);
    frequency *= FREQUENCY_MULTIPLIER;
  }
  return result;
}

float CalculateDiffuseLight(vec3 normal, vec3 lightDirection) {
  float maxBrightness = 0.3;
  return pow(max(dot(normal, lightDirection), 0.0), DIFFUSE_STRENGTH) * maxBrightness;
}

float CalculateSpecularLight(vec3 normal, vec3 lightDirection, vec3 currentPosition) {
  vec3 lightSource = vec3(0.9, 0.1, 1.0);
  vec3 reflectedDirection = reflect(-lightDirection, normal);
  vec3 viewDirection = normalize(lightSource - currentPosition);
  return pow(max(dot(viewDirection, reflectedDirection), 0.0), SPECULAR_SHININESS);
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void getPalette(int id, out vec3 ambientCol, out vec3 diffuseCol, out vec3 highlightCol, out vec3 specCol, out vec3 fresnelCol) {
  if (id == 1) {
    // Bioluminescent Ichor
    ambientCol = vec3(0.02, 0.08, 0.18) * 0.12;
    diffuseCol = vec3(0.06, 0.72, 1.0);
    highlightCol = vec3(0.45, 0.95, 1.0);
    specCol = vec3(0.86, 0.98, 1.0) * 0.48;
    fresnelCol = vec3(0.55, 0.18, 1.0);
  } else if (id == 2) {
    // Acid Bile
    ambientCol = vec3(0.06, 0.12, 0.01) * 0.12;
    diffuseCol = vec3(0.48, 0.95, 0.08);
    highlightCol = vec3(0.96, 0.88, 0.22);
    specCol = vec3(0.96, 1.0, 0.78) * 0.45;
    fresnelCol = vec3(0.18, 1.0, 0.45);
  } else if (id == 3) {
    // Obsidian Oil Slick
    ambientCol = vec3(0.02, 0.02, 0.04) * 0.25;
    diffuseCol = vec3(0.16, 0.14, 0.24);
    highlightCol = vec3(0.55, 0.25, 0.92);
    specCol = vec3(0.32, 0.96, 0.92) * 0.65;
    fresnelCol = vec3(0.95, 0.25, 0.75);
  } else {
    // Classic Crimson Viscera (X3BGD1)
    ambientCol = vec3(1.0, 0.05, 0.2) * 0.02;
    diffuseCol = vec3(1.0, 0.0, 0.2);
    highlightCol = vec3(1.0, 0.35, 0.2);
    specCol = vec3(1.0, 0.8, 0.8) * 0.4;
    fresnelCol = vec3(1.0, 0.05, 0.2);
  }
}

vec3 shadeViscera(vec2 uv) {
  float noise = FBM(uv);
  float originalNoise = noise;
  noise = clamp(noise, 0.0, 1.0);

  vec3 currentPosition = vec3(uv, 1.0);
  vec3 lightSource = vec3(0.76, 0.7, 0.0);
  vec3 lightDirection = normalize(currentPosition - lightSource);

  // Fluid noise in dark crevices (procedural replacement for iChannel0)
  float fluidViscosity = 681.72;
  float fluidNoiseAngle = originalNoise * 13.05 + u_time * 0.78;
  vec2 fluidOffset = vec2(
    cos(fluidNoiseAngle) + originalNoise * 14.0,
    sin(fluidNoiseAngle) + u_time * 5.5
  ) / fluidViscosity;
  float texSample = texture2D(u_noiseTex, uv * 0.12 + fluidOffset).x;
  float fluidNoise = pow(max(texSample, 0.0001), 5.5 * max(u_fluidStrength, 0.05)) * 0.27;
  noise += fluidNoise * smoothstep(0.4, 0.0, noise);

  vec3 normal = normalize(vec3(dFdx(noise), dFdy(noise), clamp(originalNoise * 0.01, 0.0005, 1.0)));

  float brightness = CalculateDiffuseLight(normal, lightDirection);

  // Schlick Fresnel
  vec3 viewLight = vec3(0.9, 0.1, 1.0);
  vec3 viewDirection = normalize(viewLight - currentPosition);
  float base = clamp(1.0 - dot(viewDirection, normal), 0.0, 1.0);
  float exponential = pow(base, 0.2);
  float R = exponential + DIFFUSE_FRESNEL_BIAS * (1.0 - exponential);
  R *= 0.05;

  float specBase = clamp(1.0 - clamp(dot(viewDirection, reflect(-lightDirection, normal)), 0.0, 1.0), 0.0, 1.0);
  float specExp = pow(specBase, 0.2);
  float specR = specExp + SPECULAR_FRESNEL_BIAS * (1.0 - specExp);

  vec3 ambientCol, diffuseCol, highlightCol, specCol, fresnelCol;
  getPalette(u_palette, ambientCol, diffuseCol, highlightCol, specCol, fresnelCol);

  float combined = noise + brightness;
  vec3 fresnel = fresnelCol * clamp(R, 0.04, 1.0);
  vec3 col = combined * diffuseCol;
  col += highlightCol * brightness;
  col += specCol * CalculateSpecularLight(normal, lightDirection, currentPosition) * specR * u_specular;
  col += fresnel;
  col += ambientCol;
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - u_res.xy * 0.5) / u_res.xx + 0.5;
  uv = (uv - 0.5) * 2.2 * 0.5 + 0.5;

  vec2 mouseMovement = u_mouse - 0.5;
  float ml = max(length(mouseMovement), 0.001);
  uv += mouseMovement * clamp(0.2 / ml + 0.2, 0.0, 1.0) * 0.35;

  vec3 slime = shadeViscera(uv);

  if (u_viewMode == 1) {
    gl_FragColor = vec4(slime, 1.0);
    return;
  }

  // Aspect-corrected space for dual-object alignment masks
  vec2 p = (gl_FragCoord.xy - u_res.xy * 0.5) / min(u_res.x, u_res.y);
  vec2 a = (u_orbA - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 b = (u_orbB - 0.5) * vec2(u_res.x / max(u_res.y, 1.0), 1.0);

  vec3 ambientCol, diffuseCol, highlightCol, specCol, fresnelCol;
  getPalette(u_palette, ambientCol, diffuseCol, highlightCol, specCol, fresnelCol);

  // Dark lab backdrop with subtle vignette and reference crosshairs
  vec3 bg = vec3(0.025, 0.022, 0.032) + ambientCol * 0.35;
  float grid = smoothstep(0.015, 0.0, abs(fract(p.x * 8.0) - 0.5)) * 0.035
             + smoothstep(0.015, 0.0, abs(fract(p.y * 8.0) - 0.5)) * 0.035;
  bg += vec3(0.8, 0.85, 0.95) * grid;

  float dA;
  float dB;
  if (u_viewMode == 0) {
    // Two draggable orbs sharing the exact same world-space viscera field
    dA = length(p - a) - 0.265;
    dB = length(p - b) - 0.265;
  } else {
    // Two overlapping vertical slabs sharing the same world-space viscera field
    dA = sdRoundBox(p - a, vec2(0.19, 0.31), 0.035);
    dB = sdRoundBox(p - b, vec2(0.19, 0.31), 0.035);
  }

  float dMin = min(dA, dB);
  float mask = smoothstep(0.004, -0.004, dMin);

  // Wet outer meniscus glow & crisp edge highlights for BOTH objects so overlap stays visible
  float rimA = exp(-abs(dA) * 145.0);
  float rimB = exp(-abs(dB) * 145.0);
  float aura = exp(-max(dMin, 0.0) * 14.0) * 0.28;

  // Spherical dome shading cue on orbs
  float dome = 1.0;
  if (u_viewMode == 0) {
    float rLocal = min(length(p - a), length(p - b)) / 0.265;
    dome = 0.72 + 0.38 * sqrt(max(1.0 - rLocal * rLocal, 0.0));
  }

  vec3 col = bg + fresnelCol * aura;
  col = mix(col, slime * dome, mask);
  col += mix(highlightCol, vec3(1.0), 0.45) * (rimA + rimB) * 0.65;

  gl_FragColor = vec4(col, 1.0);
}
`;

function createNoiseTexture(gl, size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.floor(Math.random() * 255);
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = Math.floor(Math.random() * 255);
    data[idx + 2] = Math.floor(Math.random() * 255);
    data[idx + 3] = 255;
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  lurchiness: 1.5,
  speed: 2.0,
  fluidStrength: 0.5,
  specular: 1.0,
  rotation: 5.0,
  viewMode: 0,
  palette: 0,
  fallback: false,
};

const targetMouse = { x: 0.5, y: 0.5 };
const smoothMouse = { x: 0.5, y: 0.5 };
const orbA = { x: 0.37, y: 0.52 };
const orbB = { x: 0.63, y: 0.52 };
let dragTarget = null;

function hitTestOrb(nx, ny, orb) {
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  const dx = (nx - orb.x) * aspect;
  const dy = ny - orb.y;
  return Math.hypot(dx, dy) < 0.28;
}

canvas.addEventListener('pointerdown', (e) => {
  const nx = e.clientX / Math.max(window.innerWidth, 1);
  const ny = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  if (state.viewMode !== 1) {
    if (hitTestOrb(nx, ny, orbA)) dragTarget = orbA;
    else if (hitTestOrb(nx, ny, orbB)) dragTarget = orbB;
  }
  if (dragTarget) canvas.setPointerCapture(e.pointerId);
});

window.addEventListener('pointermove', (e) => {
  const nx = e.clientX / Math.max(window.innerWidth, 1);
  const ny = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
  targetMouse.x = nx;
  targetMouse.y = ny;
  if (dragTarget) {
    dragTarget.x = Math.max(0.08, Math.min(0.92, nx));
    dragTarget.y = Math.max(0.12, Math.min(0.88, ny));
  }
});

window.addEventListener('pointerup', () => {
  dragTarget = null;
});

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.viewMode = Number(btn.dataset.view);
    document.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
  });
});

document.querySelectorAll('.pal-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.palette = Number(btn.dataset.pal);
    document.querySelectorAll('.pal-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
  });
});

const hud = initShaderHud({
  title: 'Viscera Remix',
  badge: 'FBM Slime',
  cssLimitNote: 'CSS cannot evaluate 28-octave rotated FBM noise with screen-space dFdx/dFdy surface normals, Schlick Fresnel, and wet specular highlights.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'lurchiness', label: 'Lurchiness', min: 0.0, max: 3.0, step: 0.05, value: state.lurchiness },
    { key: 'speed', label: 'Flow Speed', min: 0.0, max: 4.0, step: 0.05, value: state.speed },
    { key: 'fluidStrength', label: 'Fluid Crevices', min: 0.05, max: 1.5, step: 0.05, value: state.fluidStrength },
    { key: 'specular', label: 'Wet Specular', min: 0.0, max: 2.5, step: 0.05, value: state.specular },
    { key: 'rotation', label: 'FBM Rotation', min: 0.5, max: 10.0, step: 0.1, value: state.rotation },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

// Point back pill to the S66.6 Science collection page
const backPill = document.querySelector('.shud-back-pill');
if (backPill) {
  backPill.href = '../index.html';
  const span = backPill.querySelector('span');
  if (span) span.textContent = 'S66.6 Science';
}

if (!gl) {
  hud.setFallback(true);
} else {
  const ext = gl.getExtension('OES_standard_derivatives');
  if (!ext) {
    hud.setFallback(true);
  } else {
    const program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
    gl.useProgram(program);
    createFullscreenQuad(gl, program);

    const noiseTex = createNoiseTexture(gl, 256);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);

    const uRes = gl.getUniformLocation(program, 'u_res');
    const uMouse = gl.getUniformLocation(program, 'u_mouse');
    const uOrbA = gl.getUniformLocation(program, 'u_orbA');
    const uOrbB = gl.getUniformLocation(program, 'u_orbB');
    const uTime = gl.getUniformLocation(program, 'u_time');
    const uLurch = gl.getUniformLocation(program, 'u_lurchiness');
    const uSpeed = gl.getUniformLocation(program, 'u_speed');
    const uFluid = gl.getUniformLocation(program, 'u_fluidStrength');
    const uSpec = gl.getUniformLocation(program, 'u_specular');
    const uRot = gl.getUniformLocation(program, 'u_rotation');
    const uView = gl.getUniformLocation(program, 'u_viewMode');
    const uPal = gl.getUniformLocation(program, 'u_palette');
    const uNoise = gl.getUniformLocation(program, 'u_noiseTex');

    gl.uniform1i(uNoise, 0);
    const start = performance.now();

    function frame() {
      smoothMouse.x += (targetMouse.x - smoothMouse.x) * 0.08;
      smoothMouse.y += (targetMouse.y - smoothMouse.y) * 0.08;

      if (!state.fallback) {
        resizeCanvas(canvas, 1.5);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uRes, canvas.width, canvas.height);
        gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
        gl.uniform2f(uOrbA, orbA.x, orbA.y);
        gl.uniform2f(uOrbB, orbB.x, orbB.y);
        gl.uniform1f(uTime, (performance.now() - start) * 0.001);
        gl.uniform1f(uLurch, state.lurchiness);
        gl.uniform1f(uSpeed, state.speed);
        gl.uniform1f(uFluid, state.fluidStrength);
        gl.uniform1f(uSpec, state.specular);
        gl.uniform1f(uRot, state.rotation);
        gl.uniform1i(uView, state.viewMode);
        gl.uniform1i(uPal, state.palette);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
}
