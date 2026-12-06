import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const deck = document.getElementById('oceanDeck');
const canvas = document.getElementById('waveCanvas');
const ctx = canvas.getContext('2d');
const cards = Array.from(document.querySelectorAll('.buoy-card'));

const COLS = 84;
const heights = new Float32Array(COLS);
const velocities = new Float32Array(COLS);
const leftDeltas = new Float32Array(COLS);
const rightDeltas = new Float32Array(COLS);

const config = {
  tension: 0.028,
  damping: 0.024,
  spread: 0.26,
  ambientSwell: true,
};

let width = 0;
let height = 0;
let dpr = Math.min(2, window.devicePixelRatio || 1);
let cardCenters = [];

function resize() {
  const rect = deck.getBoundingClientRect();
  width = rect.width;
  height = rect.height;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  cardCenters = cards.map((card) => {
    const cr = card.getBoundingClientRect();
    const cx = cr.left + cr.width * 0.5 - rect.left;
    return {
      el: card,
      readout: card.querySelector('[data-readout]'),
      normX: Math.max(0, Math.min(1, cx / Math.max(1, width))),
      spanNorm: Math.max(0.03, (cr.width * 0.45) / Math.max(1, width)),
    };
  });
}

resize();
window.addEventListener('resize', resize);

let pointerActive = false;
let pointerNormX = 0.5;
let pointerDown = false;

function injectSplash(normX, force, radius = 3) {
  const centerIdx = Math.round(normX * (COLS - 1));
  for (let i = -radius; i <= radius; i++) {
    const idx = centerIdx + i;
    if (idx >= 0 && idx < COLS) {
      const falloff = Math.cos((i / (radius + 1)) * Math.PI * 0.5);
      velocities[idx] += force * falloff;
    }
  }
}

deck.addEventListener('pointermove', (e) => {
  const rect = deck.getBoundingClientRect();
  pointerNormX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
  pointerActive = true;
});

deck.addEventListener('pointerleave', () => {
  pointerActive = false;
  pointerDown = false;
});

deck.addEventListener('pointerdown', (e) => {
  const rect = deck.getBoundingClientRect();
  const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
  pointerDown = true;
  injectSplash(nx, 24, 5);
});

window.addEventListener('pointerup', () => {
  pointerDown = false;
});

function sampleHeight(normX) {
  const f = Math.max(0, Math.min(COLS - 1.001, normX * (COLS - 1)));
  const i0 = Math.floor(f);
  const t = f - i0;
  return heights[i0] * (1 - t) + heights[i0 + 1] * t;
}

let simTime = 0;

function stepWave() {
  simTime += 0.016;

  if (pointerActive) {
    const weight = pointerDown ? 3.4 : 1.15;
    injectSplash(pointerNormX, weight, 3);
  }

  for (let i = 0; i < COLS; i++) {
    const ambient = config.ambientSwell
      ? Math.sin(simTime * 1.9 + i * 0.19) * 0.16 + Math.cos(simTime * 1.1 - i * 0.11) * 0.1
      : 0;
    const displacement = -heights[i];
    velocities[i] += config.tension * displacement - velocities[i] * config.damping + ambient;
    heights[i] += velocities[i];
    heights[i] = Math.max(-90, Math.min(90, heights[i]));
  }

  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < COLS; i++) {
      if (i > 0) {
        leftDeltas[i] = config.spread * (heights[i] - heights[i - 1]);
        velocities[i - 1] += leftDeltas[i];
      }
      if (i < COLS - 1) {
        rightDeltas[i] = config.spread * (heights[i] - heights[i + 1]);
        velocities[i + 1] += rightDeltas[i];
      }
    }
    for (let i = 0; i < COLS; i++) {
      if (i > 0) heights[i - 1] += leftDeltas[i];
      if (i < COLS - 1) heights[i + 1] += rightDeltas[i];
    }
  }
}

function drawWater() {
  ctx.clearRect(0, 0, width, height);
  const waterLine = height * 0.62;
  const stepX = width / (COLS - 1);

  // Back subtle wave layer
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let i = 0; i < COLS; i++) {
    const x = i * stepX;
    const y = waterLine + heights[i] * 0.55 - 12;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fillStyle = 'rgba(14, 116, 144, 0.18)';
  ctx.fill();

  // Main fluid fill
  const grad = ctx.createLinearGradient(0, waterLine - 40, 0, height);
  grad.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
  grad.addColorStop(0.45, 'rgba(14, 116, 144, 0.26)');
  grad.addColorStop(1, 'rgba(6, 20, 38, 0.88)');

  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let i = 0; i < COLS; i++) {
    const x = i * stepX;
    const y = waterLine + heights[i];
    if (i === 0) ctx.lineTo(x, y);
    else {
      const prevX = (i - 1) * stepX;
      const prevY = waterLine + heights[i - 1];
      ctx.quadraticCurveTo(prevX, prevY, (prevX + x) * 0.5, (prevY + y) * 0.5);
    }
  }
  ctx.lineTo(width, waterLine + heights[COLS - 1]);
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Luminous meniscus crest line
  ctx.beginPath();
  for (let i = 0; i < COLS; i++) {
    const x = i * stepX;
    const y = waterLine + heights[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
  ctx.lineWidth = 2.2;
  ctx.stroke();
}

function updateCards() {
  for (const item of cardCenters) {
    const hCenter = sampleHeight(item.normX);
    const hLeft = sampleHeight(Math.max(0, item.normX - item.spanNorm));
    const hRight = sampleHeight(Math.min(1, item.normX + item.spanNorm));
    const slope = (hRight - hLeft) * 0.28;
    const clampedRot = Math.max(-14, Math.min(14, slope));

    item.el.style.transform = `translate3d(0, ${(hCenter * 0.88).toFixed(2)}px, 0) rotate(${clampedRot.toFixed(2)}deg)`;
    if (item.readout) {
      const sign = hCenter >= 0 ? '+' : '';
      item.readout.textContent = `${sign}${hCenter.toFixed(1)} px`;
    }
  }
}

function loop() {
  stepWave();
  drawWater();
  updateCards();
  requestAnimationFrame(loop);
}

// Initial gentle welcome wave
injectSplash(0.5, 18, 6);
requestAnimationFrame(loop);

initKineticDemoUI({
  title: 'Floating Buoyancy Cards',
  controls: [
    { id: 'tension', type: 'range', label: 'Surface Tension', min: 0.01, max: 0.07, step: 0.002, value: config.tension },
    { id: 'damping', type: 'range', label: 'Fluid Damping', min: 0.008, max: 0.08, step: 0.002, value: config.damping },
    { id: 'spread', type: 'range', label: 'Ripple Coupling', min: 0.08, max: 0.36, step: 0.02, value: config.spread },
    { id: 'ambientSwell', type: 'toggle', label: 'Ambient Swell', value: config.ambientSwell },
    { id: 'splash', type: 'button', label: 'Drop Center Splash' },
  ],
  onControlChange(id, value) {
    if (id === 'splash') {
      injectSplash(0.5, 32, 6);
    } else {
      config[id] = value;
    }
  },
  snippet: `// 1D spring-column wave + buoyancy card transform
velocities[i] += tension * -heights[i] - velocities[i] * damping;
heights[i] += velocities[i];
const tiltDeg = (sampleHeight(x + dx) - sampleHeight(x - dx)) * 0.28;
card.style.transform = \`translate3d(0, \${h}px, 0) rotate(\${tiltDeg}deg)\`;`,
});
