import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const MILESTONES = [
  {
    year: '2020',
    title: 'Analog Prototype',
    copy: 'First hardware encoder experiments mapping physical brass detents into browser pointer angles with zero-latency visual feedback.',
  },
  {
    year: '2021',
    title: 'Spring Integrator',
    copy: 'Replaced fixed-duration CSS transitions with continuous second-order angular springs so rapid scrubbing preserves momentum.',
  },
  {
    year: '2022',
    title: 'Magnetic Detents',
    copy: 'Added sinusoidal detent torque wells every 60 degrees, pulling the rotor naturally into each milestone when released.',
  },
  {
    year: '2023',
    title: 'Tactile Indexing',
    copy: 'Synchronized 60 radial scale ticks around the housing rim so crossing each 6-degree increment registers crisp optical feedback.',
  },
  {
    year: '2024',
    title: 'Multi-Input Control',
    copy: 'Unified circular pointer dragging, mouse wheel scrubbing, direct milestone buttons, and keyboard arrows onto one angular state.',
  },
  {
    year: '2025',
    title: 'Precision System',
    copy: 'Tunable detent stiffness and rotational damping let the same encoder behave like a heavy studio jog wheel or a light click dial.',
  },
];

const STEP_DEG = 360 / MILESTONES.length;

const housing = document.getElementById('dial-housing');
const rotor = document.getElementById('dial-rotor');
const ticksWrap = document.getElementById('dial-ticks');
const dialYearEl = document.getElementById('dial-year');
const dialDegEl = document.getElementById('dial-deg');
const cardEl = document.getElementById('milestone-card');
const msIndexEl = document.getElementById('ms-index');
const msTitleEl = document.getElementById('ms-title');
const msCopyEl = document.getElementById('ms-copy');
const msEraEl = document.getElementById('ms-era');
const msAngleEl = document.getElementById('ms-angle');
const msSignalEl = document.getElementById('ms-signal');
const stopDotsEl = document.getElementById('stop-dots');

const config = {
  detentStrength: 22,
  damping: 0.9,
  magneticDetents: true,
};

// Build 60 radial ticks (every 6 deg)
const tickEls = [];
for (let i = 0; i < 60; i++) {
  const t = document.createElement('span');
  t.className = 'tick' + (i % 10 === 0 ? ' is-major' : '');
  t.style.transform = `rotate(${i * 6}deg)`;
  ticksWrap.appendChild(t);
  tickEls.push(t);
}

// Build milestone quick buttons
const stopBtns = MILESTONES.map((ms, idx) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'stop-btn' + (idx === 0 ? ' is-active' : '');
  btn.textContent = ms.year;
  btn.addEventListener('click', () => snapToIndex(idx));
  stopDotsEl.appendChild(btn);
  return btn;
});

let angleDeg = 0;
let omegaDeg = 0;
let dragging = false;
let lastPointerAngle = 0;
let activeIndex = -1;
let tickFlashTimer = 0;

function normalizeDeg(deg) {
  return ((deg % 360) + 360) % 360;
}

function getPointerAngle(clientX, clientY) {
  const rect = housing.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
}

function shortestDelta(fromDeg, toDeg) {
  let d = toDeg - fromDeg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function snapToIndex(idx) {
  const currentNorm = normalizeDeg(angleDeg);
  const targetNorm = idx * STEP_DEG;
  const delta = shortestDelta(currentNorm, targetNorm);
  omegaDeg += delta * 5.2;
}

function updateMilestone(idx) {
  if (idx === activeIndex) return;
  activeIndex = idx;
  const ms = MILESTONES[idx];
  msIndexEl.textContent = `DETENT 0${idx + 1} / 0${MILESTONES.length}`;
  msTitleEl.textContent = ms.title;
  msCopyEl.textContent = ms.copy;
  msEraEl.textContent = ms.year;
  msAngleEl.textContent = `${idx * STEP_DEG} deg`;
  dialYearEl.textContent = ms.year;

  stopBtns.forEach((b, i) => b.classList.toggle('is-active', i === idx));

  cardEl.classList.add('is-tick');
  clearTimeout(tickFlashTimer);
  tickFlashTimer = setTimeout(() => cardEl.classList.remove('is-tick'), 160);
}

housing.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  dragging = true;
  housing.classList.add('is-dragging');
  housing.setPointerCapture(e.pointerId);
  lastPointerAngle = getPointerAngle(e.clientX, e.clientY);
  omegaDeg = 0;
});

housing.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const nextA = getPointerAngle(e.clientX, e.clientY);
  const delta = shortestDelta(lastPointerAngle, nextA);
  angleDeg += delta;
  omegaDeg = omegaDeg * 0.4 + delta * 36 * 0.6;
  lastPointerAngle = nextA;
});

function releaseDial() {
  if (!dragging) return;
  dragging = false;
  housing.classList.remove('is-dragging');
}

housing.addEventListener('pointerup', releaseDial);
housing.addEventListener('pointercancel', releaseDial);

housing.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    omegaDeg += (e.deltaY > 0 ? 1 : -1) * 140;
  },
  { passive: false }
);

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') snapToIndex((activeIndex + 1) % MILESTONES.length);
  if (e.key === 'ArrowLeft') snapToIndex((activeIndex - 1 + MILESTONES.length) % MILESTONES.length);
});

let prevTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - prevTime) / 1000);
  prevTime = now;

  if (!dragging) {
    if (config.magneticDetents) {
      // Nearest 60-degree detent well
      const nearestDetent = Math.round(angleDeg / STEP_DEG) * STEP_DEG;
      const err = nearestDetent - angleDeg;
      omegaDeg += err * config.detentStrength * dt;
    }

    omegaDeg *= Math.pow(config.damping, dt * 60);
    angleDeg += omegaDeg * dt;
  }

  const norm = normalizeDeg(angleDeg);
  const idx = Math.round(norm / STEP_DEG) % MILESTONES.length;
  updateMilestone(idx);

  const activeTickIdx = Math.round(norm / 6) % 60;
  tickEls.forEach((el, i) => el.classList.toggle('is-active', i === activeTickIdx));

  rotor.style.transform = `rotate(${angleDeg.toFixed(2)}deg)`;
  dialDegEl.textContent = `${String(Math.round(norm)).padStart(3, '0')} deg`;
  msSignalEl.textContent = Math.abs(omegaDeg) > 12 ? 'Scrubbing' : 'Locked';

  requestAnimationFrame(tick);
}

updateMilestone(0);
requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Rotary Dial Timeline',
  controls: [
    { id: 'detentStrength', label: 'Detent Torque', type: 'range', min: 6, max: 48, step: 2, value: config.detentStrength },
    { id: 'damping', label: 'Rotor Damping', type: 'range', min: 0.78, max: 0.96, step: 0.01, value: config.damping },
    { id: 'magneticDetents', label: 'Magnetic Detents', type: 'toggle', value: config.magneticDetents },
    { id: 'stepForward', label: 'Step Forward', type: 'button' },
  ],
  onControlChange(id, val) {
    if (id === 'stepForward') {
      snapToIndex((activeIndex + 1) % MILESTONES.length);
      return;
    }
    config[id] = val;
  },
  snippet: `// Magnetic rotary detent torque every 60 deg
const nearest = Math.round(angleDeg / 60) * 60;
omegaDeg += (nearest - angleDeg) * detentStrength * dt;
omegaDeg *= Math.pow(damping, dt * 60);
angleDeg += omegaDeg * dt;`,
});
