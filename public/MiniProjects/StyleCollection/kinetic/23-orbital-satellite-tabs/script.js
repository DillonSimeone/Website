import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const TOPICS = [
  {
    name: 'Telemetry',
    color: '#38bdf8',
    desc: 'Low-latency sensor streams synchronized across distributed ground stations with sub-millisecond drift correction.',
    stats: [
      { label: 'Latency', value: '1.4 ms' },
      { label: 'Channels', value: '128 ch' },
    ],
  },
  {
    name: 'Guidance',
    color: '#a78bfa',
    desc: 'Closed-loop rotational kinematics compute the shortest angular arc so every transition avoids redundant full turns.',
    stats: [
      { label: 'Arc Solver', value: 'Shortest' },
      { label: 'Precision', value: '0.02 deg' },
    ],
  },
  {
    name: 'Optics',
    color: '#34d399',
    desc: 'Adaptive aperture framing balances depth-of-field clarity with high-contrast focal locking at the docking zenith.',
    stats: [
      { label: 'Aperture', value: 'f/1.8' },
      { label: 'Gain', value: '+14 dB' },
    ],
  },
  {
    name: 'Acoustics',
    color: '#fb7185',
    desc: 'Harmonic damping curves shape physical settle behavior so docked nodes land firmly without brittle snapping.',
    stats: [
      { label: 'Damping', value: '0.78 zeta' },
      { label: 'Floor', value: '-92 dB' },
    ],
  },
  {
    name: 'Power Grid',
    color: '#fbbf24',
    desc: 'Dynamic load routing prioritizes active docking bay modules while putting peripheral nodes into low-draw cruise.',
    stats: [
      { label: 'Reserve', value: '94.2%' },
      { label: 'Bus Draw', value: '4.8 kW' },
    ],
  },
  {
    name: 'Comms Array',
    color: '#2dd4bf',
    desc: 'Phase-locked relay beacons maintain uninterrupted handoff between adjacent satellites during high-speed sweeps.',
    stats: [
      { label: 'Uplink', value: '2.4 Gbps' },
      { label: 'Lock', value: '99.98%' },
    ],
  },
];

const DOCK_ANGLE = -Math.PI / 2; // 12 o'clock
const STEP_ANGLE = (Math.PI * 2) / TOPICS.length;

const state = {
  activeIndex: 0,
  angle: 0,
  targetAngle: 0,
  velocity: 0,
  radius: 225,
  tilt: 0.84,
  stiffness: 150,
  damping: 16,
  autoCycle: false,
};

const stage = document.getElementById('orbitStage');
const orbitRingOuter = document.getElementById('orbitRingOuter');
const dockingBay = document.getElementById('dockingBay');
const tetherLayer = document.getElementById('tetherLayer');
const satellitesWrap = document.getElementById('satellites');
const centralHub = document.getElementById('centralHub');
const hubIndex = document.getElementById('hubIndex');
const hubTitle = document.getElementById('hubTitle');
const hubDesc = document.getElementById('hubDesc');
const hubStats = document.getElementById('hubStats');

const satButtons = TOPICS.map((topic, idx) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sat-btn';
  btn.role = 'tab';
  btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
  btn.innerHTML = `<span class="sat-dot" style="background:${topic.color}"></span><span>${topic.name}</span>`;
  btn.addEventListener('click', () => selectSatellite(idx));
  satellitesWrap.appendChild(btn);
  return btn;
});

// Create SVG tether lines
const tetherLines = TOPICS.map(() => {
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('stroke', 'rgba(148, 163, 184, 0.16)');
  line.setAttribute('stroke-width', '1');
  tetherLayer.appendChild(line);
  return line;
});

function renderHub(idx) {
  const topic = TOPICS[idx];
  centralHub.classList.add('is-switching');
  setTimeout(() => centralHub.classList.remove('is-switching'), 160);

  hubIndex.textContent = `NODE 0${idx + 1} / 0${TOPICS.length}`;
  hubIndex.style.color = topic.color;
  hubTitle.textContent = topic.name;
  hubDesc.textContent = topic.desc;
  centralHub.style.borderColor = `${topic.color}55`;

  hubStats.innerHTML = topic.stats
    .map((s) => `<div class="hub-stat"><strong>${s.value}</strong><span>${s.label}</span></div>`)
    .join('');

  satButtons.forEach((btn, i) => {
    const docked = i === idx;
    btn.classList.toggle('is-docked', docked);
    btn.setAttribute('aria-selected', String(docked));
  });
}

function selectSatellite(idx) {
  const wrapped = ((idx % TOPICS.length) + TOPICS.length) % TOPICS.length;
  state.activeIndex = wrapped;

  // Desired ring angle so that idx sits at DOCK_ANGLE:
  // nodeAngle = idx * STEP_ANGLE + ringAngle => we want idx * STEP_ANGLE + targetAngle = 0 (mod 2PI)
  const desired = -wrapped * STEP_ANGLE;
  // Compute shortest angular delta from current targetAngle
  let delta = (desired - state.targetAngle) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;

  state.targetAngle += delta;
  renderHub(wrapped);
}

// Keyboard & wheel cycling
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') selectSatellite(state.activeIndex + 1);
  if (e.key === 'ArrowLeft') selectSatellite(state.activeIndex - 1);
});

let wheelLock = 0;
stage.addEventListener(
  'wheel',
  (e) => {
    const now = performance.now();
    if (now - wheelLock < 220) return;
    wheelLock = now;
    if (e.deltaY > 0 || e.deltaX > 0) selectSatellite(state.activeIndex + 1);
    else selectSatellite(state.activeIndex - 1);
  },
  { passive: true }
);

let autoTimer = null;
function syncAutoCycle() {
  if (autoTimer) clearInterval(autoTimer);
  if (state.autoCycle) {
    autoTimer = setInterval(() => {
      selectSatellite(state.activeIndex + 1);
    }, 2600);
  }
}

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  // Spring toward targetAngle
  const force = (state.targetAngle - state.angle) * state.stiffness;
  const damp = -state.velocity * state.damping;
  state.velocity += (force + damp) * dt;
  state.angle += state.velocity * dt;

  const rect = stage.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const maxR = Math.min(rect.width * 0.42, rect.height * 0.44);
  const rx = Math.min(state.radius, maxR);
  const ry = rx * state.tilt;

  orbitRingOuter.style.width = `${rx * 2}px`;
  orbitRingOuter.style.height = `${ry * 2}px`;
  dockingBay.style.transform = `translate(-50%, calc(-50% - ${ry + 32}px))`;

  TOPICS.forEach((topic, i) => {
    const theta = DOCK_ANGLE + i * STEP_ANGLE + state.angle;
    const x = Math.cos(theta) * rx;
    const y = Math.sin(theta) * ry;

    // Depth cue: top docking bay scales slightly larger
    const depth = (Math.sin(theta) * -0.5 + 0.5); // 1 at top, 0 at bottom
    const scale = 0.9 + depth * 0.16;

    satButtons[i].style.transform = `translate3d(calc(-50% + ${x.toFixed(1)}px), calc(-50% + ${y.toFixed(1)}px), 0) scale(${scale.toFixed(3)})`;
    satButtons[i].style.zIndex = String(Math.round(10 + depth * 10));

    const line = tetherLines[i];
    line.setAttribute('x1', cx.toFixed(1));
    line.setAttribute('y1', cy.toFixed(1));
    line.setAttribute('x2', (cx + x).toFixed(1));
    line.setAttribute('y2', (cy + y).toFixed(1));
    line.setAttribute('stroke', i === state.activeIndex ? `${topic.color}88` : 'rgba(148, 163, 184, 0.14)');
    line.setAttribute('stroke-width', i === state.activeIndex ? '1.8' : '1');
  });

  requestAnimationFrame(tick);
}

renderHub(0);
requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Orbital Satellite Tabs',
  controls: [
    { id: 'radius', type: 'range', label: 'Orbit Radius', min: 175, max: 280, step: 5, value: state.radius, unit: 'px' },
    { id: 'tilt', type: 'range', label: 'Ellipse Aspect', min: 0.65, max: 1.0, step: 0.01, value: state.tilt },
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 60, max: 300, step: 10, value: state.stiffness },
    { id: 'autoCycle', type: 'toggle', label: 'Auto-Orbit Cycle', value: state.autoCycle },
    { id: 'next', type: 'button', label: 'Dock Next Satellite' },
  ],
  onControlChange(id, value) {
    if (id === 'radius') state.radius = value;
    if (id === 'tilt') state.tilt = value;
    if (id === 'stiffness') state.stiffness = value;
    if (id === 'autoCycle') {
      state.autoCycle = value;
      syncAutoCycle();
    }
    if (id === 'next') selectSatellite(state.activeIndex + 1);
  },
  snippet: `// Shortest-arc orbital rotation into docking bay
let delta = (-index * stepAngle - targetAngle) % (Math.PI * 2);
if (delta > Math.PI) delta -= Math.PI * 2;
if (delta < -Math.PI) delta += Math.PI * 2;
targetAngle += delta;`,
});
