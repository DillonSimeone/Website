import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const viewport = document.getElementById('trackViewport');
const ribbon = document.getElementById('trackRibbon');
const cards = Array.from(document.querySelectorAll('.step-card'));
const detentBtns = Array.from(document.querySelectorAll('.detent-btn'));
const railFill = document.getElementById('railFill');
const railCarriage = document.getElementById('railCarriage');
const stepCounter = document.getElementById('stepCounter');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');

const TOTAL = cards.length;
const MAX_INDEX = TOTAL - 1;

const config = {
  stiffness: 210,
  damping: 22,
  flickPower: 0.22,
  rubberBand: true,
};

let pos = 0; // continuous step index [0 .. MAX_INDEX]
let vel = 0; // steps per second
let targetIndex = 0;

let dragging = false;
let pointerId = null;
let dragStartX = 0;
let dragStartPos = 0;
let lastPointerX = 0;
let lastPointerTime = 0;
let dragVelocity = 0;

function setTargetStep(idx) {
  targetIndex = Math.max(0, Math.min(MAX_INDEX, idx));
  updateActiveUI(targetIndex);
}

function updateActiveUI(idx) {
  stepCounter.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(TOTAL).padStart(2, '0')}`;
  detentBtns.forEach((btn, i) => {
    const active = i === idx;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  prevBtn.disabled = idx === 0;
  nextBtn.disabled = idx === MAX_INDEX;
}

updateActiveUI(0);

detentBtns.forEach((btn, i) => {
  btn.addEventListener('click', () => setTargetStep(i));
});

prevBtn.addEventListener('click', () => setTargetStep(targetIndex - 1));
nextBtn.addEventListener('click', () => setTargetStep(targetIndex + 1));

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') setTargetStep(targetIndex + 1);
  if (e.key === 'ArrowLeft') setTargetStep(targetIndex - 1);
});

viewport.addEventListener('pointerdown', (e) => {
  dragging = true;
  pointerId = e.pointerId;
  viewport.setPointerCapture(e.pointerId);
  viewport.classList.add('is-dragging');
  dragStartX = e.clientX;
  dragStartPos = pos;
  lastPointerX = e.clientX;
  lastPointerTime = performance.now();
  dragVelocity = 0;
  vel = 0;
});

viewport.addEventListener('pointermove', (e) => {
  if (!dragging || e.pointerId !== pointerId) return;
  const width = Math.max(200, viewport.clientWidth);
  const dx = e.clientX - dragStartX;
  let rawPos = dragStartPos - dx / width;

  if (rawPos < 0) {
    rawPos = config.rubberBand ? rawPos * 0.28 : 0;
  } else if (rawPos > MAX_INDEX) {
    rawPos = config.rubberBand ? MAX_INDEX + (rawPos - MAX_INDEX) * 0.28 : MAX_INDEX;
  }

  const now = performance.now();
  const dt = Math.max(0.004, (now - lastPointerTime) / 1000);
  const instVel = -((e.clientX - lastPointerX) / width) / dt;
  dragVelocity = dragVelocity * 0.55 + instVel * 0.45;
  lastPointerX = e.clientX;
  lastPointerTime = now;
  pos = rawPos;
});

function endDrag(e) {
  if (!dragging || e.pointerId !== pointerId) return;
  dragging = false;
  pointerId = null;
  viewport.classList.remove('is-dragging');

  vel = Math.max(-14, Math.min(14, dragVelocity));
  const projected = Math.round(pos + vel * config.flickPower);
  setTargetStep(projected);
}

viewport.addEventListener('pointerup', endDrag);
viewport.addEventListener('pointercancel', endDrag);

let lastFrame = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastFrame) / 1000);
  lastFrame = now;

  if (!dragging) {
    const accel = (targetIndex - pos) * config.stiffness - vel * config.damping;
    vel += accel * dt;
    pos += vel * dt;
  }

  const width = viewport.clientWidth || 1;
  const translatePx = -pos * width;
  ribbon.style.transform = `translate3d(${translatePx.toFixed(2)}px, 0, 0)`;

  const skew = Math.max(-5, Math.min(5, -vel * 0.85));
  for (let i = 0; i < cards.length; i++) {
    const dist = Math.abs(i - pos);
    const scale = Math.max(0.94, 1 - dist * 0.045);
    cards[i].style.transform = `scale(${scale.toFixed(4)}) skewX(${skew.toFixed(2)}deg)`;
  }

  const clampedPct = Math.max(0, Math.min(1, pos / MAX_INDEX)) * 100;
  const stretch = 1 + Math.min(0.35, Math.abs(vel) * 0.045);
  railFill.style.width = `${clampedPct.toFixed(2)}%`;
  railCarriage.style.left = `${clampedPct.toFixed(2)}%`;
  railCarriage.style.transform = `translate(-50%, -50%) scaleX(${stretch.toFixed(3)})`;

  detentBtns.forEach((btn, i) => {
    const dot = btn.querySelector('.detent-dot');
    const proximity = Math.max(0, 1 - Math.abs(pos - i) * 1.4);
    const s = 1 + proximity * 0.65;
    dot.style.transform = `scale(${s.toFixed(3)})`;
  });

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Kinetic Stepper Track',
  controls: [
    { id: 'stiffness', type: 'range', label: 'Detent Stiffness', min: 80, max: 420, step: 10, value: config.stiffness },
    { id: 'damping', type: 'range', label: 'Damping', min: 10, max: 38, step: 1, value: config.damping },
    { id: 'flickPower', type: 'range', label: 'Flick Projection', min: 0.05, max: 0.5, step: 0.01, value: config.flickPower },
    { id: 'rubberBand', type: 'toggle', label: 'Rubber-Band Edges', value: config.rubberBand },
    { id: 'cycle', type: 'button', label: 'Advance Detent' },
  ],
  onControlChange(id, value) {
    if (id === 'cycle') {
      setTargetStep((targetIndex + 1) % TOTAL);
    } else {
      config[id] = value;
    }
  },
  snippet: `// Momentum detent projection + harmonic spring snap
const projected = Math.round(pos + vel * flickPower);
const target = Math.max(0, Math.min(maxIndex, projected));
const accel = (target - pos) * stiffness - vel * damping;
vel += accel * dt;
pos += vel * dt;
ribbon.style.transform = \`translate3d(\${-pos * width}px, 0, 0)\`;`,
});
