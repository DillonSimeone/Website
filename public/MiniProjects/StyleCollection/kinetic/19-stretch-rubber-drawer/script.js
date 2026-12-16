import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const frameEl = document.getElementById('phone-frame');
const backdropEl = document.getElementById('backdrop-canvas');
const scrimEl = document.getElementById('scrim');
const sheetEl = document.getElementById('drawer-sheet');
const detentBtns = Array.from(document.querySelectorAll('.detent-btn'));
const statDetentEl = document.getElementById('stat-detent');
const statStretchEl = document.getElementById('stat-stretch');
const statVelEl = document.getElementById('stat-vel');
const drawerStateLabel = document.getElementById('drawer-state-label');

const config = {
  rubberResistance: 0.34,
  tension: 240,
  friction: 22,
  velocityBias: 0.16,
};

let frameH = frameEl.clientHeight;

function getDetents() {
  return {
    full: Math.round(frameH * 0.1),
    half: Math.round(frameH * 0.48),
    closed: Math.round(frameH - 86),
  };
}

let detents = getDetents();
let currentDetent = 'half';
let y = detents.half;
let targetY = detents.half;
let vy = 0;
let dragging = false;
let dragStartPointerY = 0;
let dragStartSheetY = 0;
let lastPointerY = 0;
let lastMoveTime = 0;

function rubberBand(offset, limit, resistance) {
  const abs = Math.abs(offset);
  const damped = (abs * limit * resistance) / (limit + abs * resistance);
  return Math.sign(offset) * damped;
}

function setDetent(name) {
  currentDetent = name;
  targetY = detents[name];
  detentBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.detent === name));
  const label = name.charAt(0).toUpperCase() + name.slice(1);
  statDetentEl.textContent = label;
}

detentBtns.forEach((btn) => {
  btn.addEventListener('click', () => setDetent(btn.dataset.detent));
});

sheetEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  dragging = true;
  sheetEl.classList.add('is-dragging');
  sheetEl.setPointerCapture(e.pointerId);
  dragStartPointerY = e.clientY;
  dragStartSheetY = y;
  lastPointerY = e.clientY;
  lastMoveTime = performance.now();
  vy = 0;
});

sheetEl.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const now = performance.now();
  const dt = Math.max(4, now - lastMoveTime) / 1000;
  const rawY = dragStartSheetY + (e.clientY - dragStartPointerY);

  let nextY = rawY;
  if (rawY < detents.full) {
    nextY = detents.full + rubberBand(rawY - detents.full, 180, config.rubberResistance);
  } else if (rawY > detents.closed) {
    nextY = detents.closed + rubberBand(rawY - detents.closed, 140, config.rubberResistance);
  }

  const instVy = (e.clientY - lastPointerY) / dt;
  vy = vy * 0.35 + instVy * 0.65;
  y = nextY;

  lastPointerY = e.clientY;
  lastMoveTime = now;
});

function releaseSheet() {
  if (!dragging) return;
  dragging = false;
  sheetEl.classList.remove('is-dragging');

  if (performance.now() - lastMoveTime > 90) {
    vy = 0;
  }

  const projectedY = y + vy * config.velocityBias;
  const entries = Object.entries(detents);
  let best = entries[0];
  let bestDist = Infinity;
  for (const entry of entries) {
    const d = Math.abs(projectedY - entry[1]);
    if (d < bestDist) {
      bestDist = d;
      best = entry;
    }
  }
  setDetent(best[0]);
}

sheetEl.addEventListener('pointerup', releaseSheet);
sheetEl.addEventListener('pointercancel', releaseSheet);

window.addEventListener('resize', () => {
  frameH = frameEl.clientHeight;
  detents = getDetents();
  targetY = detents[currentDetent];
});

let prevTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - prevTime) / 1000);
  prevTime = now;

  if (!dragging) {
    const force = (targetY - y) * config.tension - vy * config.friction;
    vy += force * dt;
    y += vy * dt;
    if (Math.abs(targetY - y) < 0.08 && Math.abs(vy) < 0.5) {
      y = targetY;
      vy = 0;
    }
  }

  // Elastic stretch beyond bounds
  let overscroll = 0;
  if (y < detents.full) overscroll = detents.full - y;
  else if (y > detents.closed) overscroll = detents.closed - y;

  const stretchY = 1 + Math.max(-0.04, Math.min(0.08, overscroll * 0.0014));
  sheetEl.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scaleY(${stretchY.toFixed(4)})`;

  // Backdrop depth & scrim coupling
  const progress = Math.max(0, Math.min(1, (detents.closed - y) / Math.max(1, detents.closed - detents.full)));
  const bgScale = 1 - progress * 0.06;
  backdropEl.style.transform = `scale(${bgScale.toFixed(4)})`;
  scrimEl.style.opacity = (progress * 0.72).toFixed(3);

  statStretchEl.textContent = `${Math.round(overscroll)} px`;
  statVelEl.textContent = `${Math.round(vy)} px/s`;
  drawerStateLabel.textContent = `${Math.round(progress * 100)}% Open`;

  requestAnimationFrame(tick);
}

setDetent('half');
requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Stretch Rubber Drawer',
  controls: [
    { id: 'rubberResistance', label: 'Rubber Stretch', type: 'range', min: 0.12, max: 0.75, step: 0.03, value: config.rubberResistance },
    { id: 'tension', label: 'Spring Tension', type: 'range', min: 100, max: 420, step: 10, value: config.tension },
    { id: 'friction', label: 'Spring Friction', type: 'range', min: 10, max: 38, step: 1, value: config.friction },
    { id: 'velocityBias', label: 'Flick Sensitivity', type: 'range', min: 0.04, max: 0.35, step: 0.02, value: config.velocityBias },
    { id: 'cycleDetent', label: 'Cycle Detent', type: 'button' },
  ],
  onControlChange(id, val) {
    if (id === 'cycleDetent') {
      const order = ['closed', 'half', 'full'];
      const next = order[(order.indexOf(currentDetent) + 1) % order.length];
      setDetent(next);
      return;
    }
    config[id] = val;
  },
  snippet: `// Nonlinear rubber-band overscroll + velocity detent snap
const damped = (Math.abs(offset) * limit * k) / (limit + Math.abs(offset) * k);
const projectedY = y + vy * velocityBias;
const nearestDetent = findClosest(detents, projectedY);`,
});
