import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';
import { initShaderHud } from '../shared/shader-hud.js';

const SIM_FRAG = `
precision highp float;

varying vec2 v_uv;

uniform sampler2D u_state;
uniform vec2 u_texel;
uniform float u_damping;
uniform float u_speed;
uniform vec4 u_drop;   // xy = uv, z = radius, w = strength
uniform float u_clear;

float decode16(vec2 c) {
  float v = (c.x * 255.0 * 256.0 + c.y * 255.0) / 65535.0;
  return v * 2.0 - 1.0;
}

vec2 encode16(float h) {
  float n = clamp(h * 0.5 + 0.5, 0.0, 1.0) * 65535.0;
  float hi = floor(n / 256.0) / 255.0;
  float lo = mod(n, 256.0) / 255.0;
  return vec2(hi, lo);
}

void main() {
  if (u_clear > 0.5) {
    vec2 z = encode16(0.0);
    gl_FragColor = vec4(z, z);
    return;
  }

  vec4 curTex = texture2D(u_state, v_uv);
  float curr = decode16(curTex.rg);
  float prev = decode16(curTex.ba);

  float n = decode16(texture2D(u_state, v_uv + vec2(0.0, u_texel.y)).rg);
  float s = decode16(texture2D(u_state, v_uv - vec2(0.0, u_texel.y)).rg);
  float e = decode16(texture2D(u_state, v_uv + vec2(u_texel.x, 0.0)).rg);
  float w = decode16(texture2D(u_state, v_uv - vec2(u_texel.x, 0.0)).rg);

  float laplacian = (n + s + e + w - 4.0 * curr);
  float next = (2.0 * curr - prev + laplacian * u_speed) * u_damping;

  if (u_drop.w != 0.0) {
    float d = length(v_uv - u_drop.xy);
    float imp = exp(-(d * d) / max(u_drop.z * u_drop.z, 0.00005));
    next += imp * u_drop.w;
  }

  next = clamp(next, -0.98, 0.98);
  gl_FragColor = vec4(encode16(next), encode16(curr));
}
`;

const DISPLAY_FRAG = `
precision highp float;

varying vec2 v_uv;

uniform sampler2D u_state;
uniform vec2 u_res;
uniform vec2 u_simTexel;
uniform float u_refract;
uniform float u_caustic;

float decode16(vec2 c) {
  float v = (c.x * 255.0 * 256.0 + c.y * 255.0) / 65535.0;
  return v * 2.0 - 1.0;
}

float sampleHeight(vec2 uv) {
  return decode16(texture2D(u_state, clamp(uv, 0.002, 0.998)).rg);
}

float gridPattern(vec2 p, float scale) {
  vec2 g = abs(fract(p * scale - 0.5) - 0.5);
  float minor = 1.0 - smoothstep(0.0, 0.032, min(g.x, g.y));
  vec2 gm = abs(fract(p * (scale * 0.25) - 0.5) - 0.5);
  float major = 1.0 - smoothstep(0.0, 0.018, min(gm.x, gm.y));
  return minor * 0.35 + major * 0.85;
}

void main() {
  float aspect = u_res.x / max(u_res.y, 1.0);
  float hL = sampleHeight(v_uv - vec2(u_simTexel.x, 0.0));
  float hR = sampleHeight(v_uv + vec2(u_simTexel.x, 0.0));
  float hD = sampleHeight(v_uv - vec2(0.0, u_simTexel.y));
  float hU = sampleHeight(v_uv + vec2(0.0, u_simTexel.y));
  float hC = sampleHeight(v_uv);

  vec2 grad = vec2(hR - hL, hU - hD);
  vec3 normal = normalize(vec3(-grad.x * 6.5, -grad.y * 6.5, 1.0));

  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 refractUv = p + grad * u_refract * 2.6;

  // Chromatic split across refracted grid lines
  float gR = gridPattern(refractUv + grad * u_refract * 0.45, 16.0);
  float gG = gridPattern(refractUv, 16.0);
  float gB = gridPattern(refractUv - grad * u_refract * 0.45, 16.0);

  vec3 bg = mix(vec3(0.016, 0.032, 0.062), vec3(0.035, 0.068, 0.12), 1.0 - length(p) * 0.7);
  vec3 gridCol = vec3(gR * 0.24, gG * 0.68, gB * 1.0) * 0.85;

  // Specular caustics from dual overhead lights
  vec3 lightDir1 = normalize(vec3(0.45, 0.6, 0.72));
  vec3 lightDir2 = normalize(vec3(-0.55, -0.35, 0.75));
  float spec1 = pow(max(dot(normal, lightDir1), 0.0), 28.0);
  float spec2 = pow(max(dot(normal, lightDir2), 0.0), 20.0);

  vec3 waveTint = vec3(0.08, 0.52, 0.95) * max(hC, 0.0) * 0.75
                + vec3(0.42, 0.16, 0.88) * max(-hC, 0.0) * 0.55;

  vec3 color = bg + gridCol + waveTint * u_caustic;
  color += vec3(0.55, 0.9, 1.0) * spec1 * 0.75 * u_caustic;
  color += vec3(0.58, 0.42, 1.0) * spec2 * 0.45 * u_caustic;

  // Subtle nodal dots at major intersections
  vec2 nodeCell = fract(refractUv * 4.0) - 0.5;
  float nodeDot = smoothstep(0.045, 0.015, length(nodeCell));
  color += vec3(0.35, 0.82, 1.0) * nodeDot * (0.28 + abs(hC) * 1.4);

  gl_FragColor = vec4(color, 1.0);
}
`;

const canvas = document.getElementById('wave-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });

const state = {
  damping: 0.985,
  speed: 0.24,
  refract: 0.032,
  caustic: 1.1,
  rain: true,
  fallback: false,
  clearNext: false,
  dropQueue: [],
};

initShaderHud({
  title: 'Acoustic Wave Grid',
  badge: 'FBO PDE',
  cssLimitNote: 'CSS cannot run iterative ping-pong GPU framebuffers to integrate a 2D wave PDE with real-time interference and normal-based grid refraction.',
  fragmentSource: `${SIM_FRAG}\n\n// --- Display Pass ---\n${DISPLAY_FRAG}`,
  uniforms: [
    { key: 'damping', label: 'Wave Damping', min: 0.94, max: 0.996, step: 0.002, value: state.damping },
    { key: 'speed', label: 'Wave Speed', min: 0.08, max: 0.44, step: 0.01, value: state.speed },
    { key: 'refract', label: 'Grid Refraction', min: 0.0, max: 0.08, step: 0.002, value: state.refract },
    { key: 'caustic', label: 'Highlight Gain', min: 0.2, max: 2.0, step: 0.05, value: state.caustic },
  ],
  onUniformChange(key, val) {
    state[key] = val;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});

function enqueueDrop(clientX, clientY, radius = 0.022, strength = 0.45) {
  const x = clientX / Math.max(window.innerWidth, 1);
  const y = 1.0 - clientY / Math.max(window.innerHeight, 1);
  state.dropQueue.push({ x, y, radius, strength });
}

let isPointerDown = false;
let lastHoverTs = 0;

window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.shud-root, .shud-back-pill')) return;
  isPointerDown = true;
  enqueueDrop(e.clientX, e.clientY, 0.026, 0.62);
});

window.addEventListener('pointerup', () => {
  isPointerDown = false;
});

window.addEventListener('pointermove', (e) => {
  if (e.target.closest('.shud-root, .shud-back-pill')) return;
  const now = performance.now();
  if (isPointerDown) {
    enqueueDrop(e.clientX, e.clientY, 0.02, 0.36);
  } else if (now - lastHoverTs > 45) {
    lastHoverTs = now;
    enqueueDrop(e.clientX, e.clientY, 0.016, 0.14);
  }
});

document.getElementById('btn-dual')?.addEventListener('click', () => {
  state.dropQueue.push({ x: 0.32, y: 0.52, radius: 0.028, strength: 0.72 });
  state.dropQueue.push({ x: 0.68, y: 0.48, radius: 0.028, strength: 0.72 });
});

document.getElementById('btn-ring')?.addEventListener('click', () => {
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    state.dropQueue.push({
      x: 0.5 + Math.cos(a) * 0.22,
      y: 0.5 + Math.sin(a) * 0.22,
      radius: 0.022,
      strength: 0.55,
    });
  }
});

const rainBtn = document.getElementById('btn-rain');
rainBtn?.addEventListener('click', () => {
  state.rain = !state.rain;
  rainBtn.classList.toggle('is-active', state.rain);
  rainBtn.textContent = `Ambient Rain: ${state.rain ? 'On' : 'Off'}`;
});

document.getElementById('btn-clear')?.addEventListener('click', () => {
  state.clearNext = true;
  state.dropQueue.length = 0;
});

if (!gl) {
  document.body.classList.add('css-fallback');
} else {
  const SIM_SIZE = 256;

  const simProgram = createProgram(gl, FULLSCREEN_VERT, SIM_FRAG);
  const dispProgram = createProgram(gl, FULLSCREEN_VERT, DISPLAY_FRAG);

  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  function bindQuad(prog) {
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  function makeFbo() {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    // Initialize to 0.5 (zero height in signed 16-bit encoding: hi=128, lo=0)
    const init = new Uint8Array(SIM_SIZE * SIM_SIZE * 4);
    for (let i = 0; i < init.length; i += 4) {
      init[i + 0] = 128;
      init[i + 1] = 0;
      init[i + 2] = 128;
      init[i + 3] = 0;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SIM_SIZE, SIM_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, init);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo };
  }

  let readFbo = makeFbo();
  let writeFbo = makeFbo();

  const simLocs = {
    state: gl.getUniformLocation(simProgram, 'u_state'),
    texel: gl.getUniformLocation(simProgram, 'u_texel'),
    damping: gl.getUniformLocation(simProgram, 'u_damping'),
    speed: gl.getUniformLocation(simProgram, 'u_speed'),
    drop: gl.getUniformLocation(simProgram, 'u_drop'),
    clear: gl.getUniformLocation(simProgram, 'u_clear'),
  };

  const dispLocs = {
    state: gl.getUniformLocation(dispProgram, 'u_state'),
    res: gl.getUniformLocation(dispProgram, 'u_res'),
    simTexel: gl.getUniformLocation(dispProgram, 'u_simTexel'),
    refract: gl.getUniformLocation(dispProgram, 'u_refract'),
    caustic: gl.getUniformLocation(dispProgram, 'u_caustic'),
  };

  // Seed initial interference burst
  state.dropQueue.push({ x: 0.35, y: 0.52, radius: 0.028, strength: 0.65 });
  state.dropQueue.push({ x: 0.65, y: 0.48, radius: 0.028, strength: 0.65 });

  let nextRainAt = performance.now() + 900;

  function stepSim(drop, clearFlag) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeFbo.fbo);
    gl.viewport(0, 0, SIM_SIZE, SIM_SIZE);
    gl.useProgram(simProgram);
    bindQuad(simProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readFbo.tex);
    gl.uniform1i(simLocs.state, 0);
    gl.uniform2f(simLocs.texel, 1 / SIM_SIZE, 1 / SIM_SIZE);
    gl.uniform1f(simLocs.damping, state.damping);
    gl.uniform1f(simLocs.speed, state.speed);
    gl.uniform1f(simLocs.clear, clearFlag ? 1.0 : 0.0);
    if (drop) {
      gl.uniform4f(simLocs.drop, drop.x, drop.y, drop.radius, drop.strength);
    } else {
      gl.uniform4f(simLocs.drop, 0, 0, 0.02, 0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    const tmp = readFbo;
    readFbo = writeFbo;
    writeFbo = tmp;
  }

  function render(now) {
    requestAnimationFrame(render);
    if (state.fallback) return;

    if (state.rain && now >= nextRainAt) {
      nextRainAt = now + 950 + Math.random() * 1100;
      state.dropQueue.push({
        x: 0.15 + Math.random() * 0.7,
        y: 0.18 + Math.random() * 0.64,
        radius: 0.02,
        strength: 0.42,
      });
    }

    if (state.clearNext) {
      stepSim(null, true);
      stepSim(null, true);
      state.clearNext = false;
    } else {
      const drop = state.dropQueue.shift() || null;
      stepSim(drop, false);
      // Drain extra simultaneous drops gently on second sub-step
      const drop2 = state.dropQueue.shift() || null;
      stepSim(drop2, false);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    resizeCanvas(canvas, 2);
    gl.viewport(0, 0, canvas.width, canvas.height);

    gl.useProgram(dispProgram);
    bindQuad(dispProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readFbo.tex);
    gl.uniform1i(dispLocs.state, 0);
    gl.uniform2f(dispLocs.res, canvas.width, canvas.height);
    gl.uniform2f(dispLocs.simTexel, 1 / SIM_SIZE, 1 / SIM_SIZE);
    gl.uniform1f(dispLocs.refract, state.refract);
    gl.uniform1f(dispLocs.caustic, state.caustic);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  requestAnimationFrame(render);
}
