import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const METRICS = [
  { id: 'latency', name: 'Frame Latency', unit: 'ms', base: 4.2, jitter: 0.9, min: '3.1 ms', max: '5.8 ms', color: '#38bdf8' },
  { id: 'throughput', name: 'Bus Throughput', unit: 'GB/s', base: 18.4, jitter: 2.1, min: '14.2', max: '21.9', color: '#34d399' },
  { id: 'thermal', name: 'Core Thermal', unit: 'C', base: 54.0, jitter: 1.6, min: '49.0 C', max: '61.5 C', color: '#fbbf24' },
  { id: 'jitter', name: 'Clock Jitter', unit: 'us', base: 11.8, jitter: 2.4, min: '8.4 us', max: '16.2 us', color: '#a78bfa' },
  { id: 'power', name: 'Rail Draw', unit: 'W', base: 38.6, jitter: 3.0, min: '32.0 W', max: '44.8 W', color: '#fb7185' },
  { id: 'sync', name: 'Phase Lock', unit: '%', base: 99.4, jitter: 0.4, min: '98.8%', max: '100.0%', color: '#2dd4bf' },
];

const gridEl = document.getElementById('metricGrid');
const loupeEl = document.getElementById('loupeRing');
const loupeLabel = document.getElementById('loupeLabel');

const config = {
  magnetRadius: 125,
  stiffness: 220,
  damping: 20,
  liveTelemetry: true,
};

const cards = METRICS.map((m, idx) => {
  const el = document.createElement('article');
  el.className = 'data-card';
  el.style.setProperty('--card-color', m.color);
  const barsHtml = Array.from({ length: 10 }, () => `<span class="spark-bar" style="height:${25 + Math.random() * 70}%"></span>`).join('');
  el.innerHTML = `
    <div class="card-top">
      <span class="card-name">${m.name}</span>
    </div>
    <div class="card-value" data-val>${m.base.toFixed(1)} ${m.unit}</div>
    <div class="card-expanded">
      <div class="spark-bars" data-bars>${barsHtml}</div>
      <div class="card-detail-row">
        <span>MIN ${m.min}</span>
        <span>MAX ${m.max}</span>
      </div>
    </div>
  `;
  gridEl.appendChild(el);

  return {
    idx,
    metric: m,
    el,
    valEl: el.querySelector('[data-val]'),
    bars: Array.from(el.querySelectorAll('.spark-bar')),
    cx: 0,
    cy: 0,
  };
});

function measureCards() {
  for (const c of cards) {
    const r = c.el.getBoundingClientRect();
    c.cx = r.left + r.width * 0.5;
    c.cy = r.top + r.height * 0.5;
  }
}

measureCards();
window.addEventListener('resize', measureCards);

let x = cards[0].cx;
let y = cards[0].cy;
let vx = 0;
let vy = 0;
let scale = 1;
let scaleVel = 0;

let dragging = false;
let pointerId = null;
let dragOffsetX = 0;
let dragOffsetY = 0;
let pointerX = x;
let pointerY = y;
let lockedIdx = 0;

function setLockedCard(idx) {
  lockedIdx = idx;
  cards.forEach((c, i) => c.el.classList.toggle('is-locked', i === idx));
  loupeEl.classList.toggle('is-locked', idx !== -1);
  loupeLabel.textContent = idx !== -1 ? 'LOCKED' : 'FREE';
  // Re-measure after expansion settles slightly
  setTimeout(measureCards, 60);
}

setLockedCard(0);

cards.forEach((c) => {
  c.el.addEventListener('click', () => {
    measureCards();
    setLockedCard(c.idx);
    pointerX = c.cx;
    pointerY = c.cy;
  });
});

loupeEl.addEventListener('pointerdown', (e) => {
  measureCards();
  dragging = true;
  pointerId = e.pointerId;
  loupeEl.setPointerCapture(e.pointerId);
  loupeEl.classList.add('is-dragging');
  dragOffsetX = x - e.clientX;
  dragOffsetY = y - e.clientY;
  pointerX = e.clientX + dragOffsetX;
  pointerY = e.clientY + dragOffsetY;
});

loupeEl.addEventListener('pointermove', (e) => {
  if (!dragging || e.pointerId !== pointerId) return;
  pointerX = e.clientX + dragOffsetX;
  pointerY = e.clientY + dragOffsetY;
});

function endDrag(e) {
  if (!dragging || e.pointerId !== pointerId) return;
  dragging = false;
  pointerId = null;
  loupeEl.classList.remove('is-dragging');
}

loupeEl.addEventListener('pointerup', endDrag);
loupeEl.addEventListener('pointercancel', endDrag);

function findNearestCard(px, py) {
  let bestIdx = -1;
  let bestDist = Infinity;
  for (const c of cards) {
    const d = Math.hypot(px - c.cx, py - c.cy);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = c.idx;
    }
  }
  return bestDist <= config.magnetRadius ? bestIdx : -1;
}

let telemetryTimer = 0;

function updateTelemetry(dt) {
  if (!config.liveTelemetry) return;
  telemetryTimer += dt;
  if (telemetryTimer < 0.26) return;
  telemetryTimer = 0;

  for (const c of cards) {
    const wave = (Math.random() - 0.5) * 2 * c.metric.jitter;
    const nextVal = Math.max(0, c.metric.base + wave);
    c.valEl.textContent = `${nextVal.toFixed(1)} ${c.metric.unit}`;
    if (c.idx === lockedIdx) {
      c.bars.forEach((bar) => {
        bar.style.height = `${Math.round(20 + Math.random() * 78)}%`;
      });
    }
  }
}

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  updateTelemetry(dt);

  let goalX = pointerX;
  let goalY = pointerY;

  if (dragging) {
    const nearIdx = findNearestCard(pointerX, pointerY);
    if (nearIdx !== lockedIdx) setLockedCard(nearIdx);

    if (nearIdx !== -1) {
      // Soft magnetic pull while dragging inside capture radius
      const c = cards[nearIdx];
      goalX = pointerX * 0.42 + c.cx * 0.58;
      goalY = pointerY * 0.42 + c.cy * 0.58;
    }
  } else if (lockedIdx !== -1) {
    const c = cards[lockedIdx];
    goalX = c.cx;
    goalY = c.cy;
  }

  const ax = (goalX - x) * config.stiffness - vx * config.damping;
  const ay = (goalY - y) * config.stiffness - vy * config.damping;
  vx += ax * dt;
  vy += ay * dt;
  x += vx * dt;
  y += vy * dt;

  const targetScale = lockedIdx !== -1 ? 1.18 : dragging ? 1.05 : 1.0;
  const aScale = (targetScale - scale) * 240 - scaleVel * 18;
  scaleVel += aScale * dt;
  scale += scaleVel * dt;

  loupeEl.style.transform = `translate3d(${(x - 62).toFixed(2)}px, ${(y - 62).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Magnetic Snap Loupe',
  controls: [
    { id: 'magnetRadius', type: 'range', label: 'Capture Radius', min: 65, max: 200, step: 5, value: config.magnetRadius, unit: 'px' },
    { id: 'stiffness', type: 'range', label: 'Snap Stiffness', min: 90, max: 380, step: 10, value: config.stiffness },
    { id: 'damping', type: 'range', label: 'Snap Damping', min: 10, max: 34, step: 1, value: config.damping },
    { id: 'liveTelemetry', type: 'toggle', label: 'Live Telemetry', value: config.liveTelemetry },
    { id: 'nextCard', type: 'button', label: 'Snap Next Card' },
  ],
  onControlChange(id, value) {
    if (id === 'nextCard') {
      measureCards();
      const next = (lockedIdx + 1) % cards.length;
      setLockedCard(next);
      pointerX = cards[next].cx;
      pointerY = cards[next].cy;
    } else {
      config[id] = value;
    }
  },
  snippet: `// Magnetic capture + damped spring loupe
const dist = Math.hypot(pointerX - card.cx, pointerY - card.cy);
const goalX = dist < magnetRadius ? card.cx : pointerX;
const goalY = dist < magnetRadius ? card.cy : pointerY;
vx += ((goalX - x) * stiffness - vx * damping) * dt;
x += vx * dt;
loupe.style.transform = \`translate3d(\${x - 62}px, \${y - 62}px, 0)\`;`,
});
