import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const DRAWER_DATA = [
  { code: 'FOLDER 01', title: 'Structural Blueprints', desc: 'CAD tolerances, chassis fastener maps, and extruded rail tolerances.', color: '#38bdf8' },
  { code: 'FOLDER 02', title: 'Material Swatches', desc: 'Anodized bead-blast aluminum, matte polycarb, and silicone durometer logs.', color: '#34d399' },
  { code: 'FOLDER 03', title: 'Acoustic Telemetry', desc: 'Impulse response spectra and enclosure resonance damping benchmarks.', color: '#fbbf24' },
  { code: 'FOLDER 04', title: 'Firmware Schematics', desc: 'Low-latency interrupt schedules and brushed driver state machines.', color: '#f472b6' },
  { code: 'FOLDER 05', title: 'Release Archive', desc: 'Signed build manifests, calibration snapshots, and field test notes.', color: '#a78bfa' },
];

const stackEl = document.getElementById('drawerStack');

const config = {
  stiffness: 210,
  damping: 16,
  pullDistance: 150,
  autoTuck: true,
};

const drawers = DRAWER_DATA.map((item, idx) => {
  const el = document.createElement('div');
  el.className = 'file-drawer';
  el.style.setProperty('--drawer-color', item.color);
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.setAttribute('aria-expanded', 'false');
  el.innerHTML = `
    <div class="drawer-content">
      <span class="drawer-code">${item.code}</span>
      <span class="drawer-title">${item.title}</span>
      <span class="drawer-desc">${item.desc}</span>
    </div>
    <div class="drawer-tab">
      <span class="tab-handle" aria-hidden="true"></span>
      <span class="tab-state" data-state>Tucked</span>
    </div>
  `;
  stackEl.appendChild(el);

  return {
    idx,
    el,
    stateLabel: el.querySelector('[data-state]'),
    open: idx === 0,
    x: 0,
    vx: 0,
    dragging: false,
    pointerId: null,
    startClientX: 0,
    startX: 0,
    moved: false,
  };
});

function setDrawerOpen(targetIdx, isOpen, impulse = 0) {
  drawers.forEach((d, i) => {
    if (i === targetIdx) {
      d.open = isOpen;
      d.vx += impulse;
    } else if (config.autoTuck && isOpen && d.open) {
      d.open = false;
      d.vx -= 220;
    }
    // Mechanical sympathy: slight neighbor nudge
    if (Math.abs(i - targetIdx) === 1) {
      d.vx += isOpen ? 95 : -65;
    }
    syncDrawerAttrs(d);
  });
}

function syncDrawerAttrs(d) {
  d.el.classList.toggle('is-open', d.open);
  d.el.setAttribute('aria-expanded', String(d.open));
  d.stateLabel.textContent = d.open ? 'Open' : 'Tucked';
}

drawers.forEach((d) => {
  syncDrawerAttrs(d);

  d.el.addEventListener('pointerdown', (e) => {
    d.dragging = true;
    d.pointerId = e.pointerId;
    d.startClientX = e.clientX;
    d.startX = d.x;
    d.moved = false;
    d.el.setPointerCapture(e.pointerId);
    d.el.classList.add('is-dragging');
  });

  d.el.addEventListener('pointermove', (e) => {
    if (!d.dragging || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.startClientX;
    if (Math.abs(dx) > 6) d.moved = true;
    const raw = d.startX + dx;
    const maxPull = config.pullDistance * 1.35;
    d.x = Math.max(-24, Math.min(maxPull, raw));
    d.vx = 0;
  });

  const finishDrag = (e) => {
    if (!d.dragging || e.pointerId !== d.pointerId) return;
    d.dragging = false;
    d.pointerId = null;
    d.el.classList.remove('is-dragging');

    if (!d.moved) {
      setDrawerOpen(d.idx, !d.open, !d.open ? 280 : -240);
    } else {
      const shouldOpen = d.x > config.pullDistance * 0.45;
      setDrawerOpen(d.idx, shouldOpen, 0);
    }
  };

  d.el.addEventListener('pointerup', finishDrag);
  d.el.addEventListener('pointercancel', finishDrag);

  d.el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setDrawerOpen(d.idx, !d.open, !d.open ? 260 : -220);
    }
  });
});

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  for (const d of drawers) {
    if (!d.dragging) {
      const targetX = d.open ? config.pullDistance : 0;
      const ax = (targetX - d.x) * config.stiffness - d.vx * config.damping;
      d.vx += ax * dt;
      d.x += d.vx * dt;
    }

    const tilt = Math.max(-1.6, Math.min(1.6, d.vx * 0.0014));
    d.el.style.transform = `translate3d(${d.x.toFixed(2)}px, 0, 0) skewX(${(-tilt).toFixed(2)}deg)`;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

let cycleCursor = 0;

initKineticDemoUI({
  title: 'Spring Drawer Stack',
  controls: [
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 90, max: 380, step: 10, value: config.stiffness },
    { id: 'damping', type: 'range', label: 'Damping', min: 8, max: 30, step: 1, value: config.damping },
    { id: 'pullDistance', type: 'range', label: 'Slide Distance', min: 80, max: 240, step: 10, value: config.pullDistance, unit: 'px' },
    { id: 'autoTuck', type: 'toggle', label: 'Auto-Tuck Siblings', value: config.autoTuck },
    { id: 'cycle', type: 'button', label: 'Cycle Next Drawer' },
  ],
  onControlChange(id, value) {
    if (id === 'cycle') {
      cycleCursor = (cycleCursor + 1) % drawers.length;
      setDrawerOpen(cycleCursor, true, 300);
    } else {
      config[id] = value;
    }
  },
  snippet: `// Horizontal drawer overshoot + sibling tuck
const targetX = drawer.open ? pullDistance : 0;
const ax = (targetX - drawer.x) * stiffness - drawer.vx * damping;
drawer.vx += ax * dt;
drawer.x += drawer.vx * dt;
drawer.el.style.transform = \`translate3d(\${drawer.x}px, 0, 0)\`;`,
});
