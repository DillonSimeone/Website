import {
  createPeelCards,
  createRadialDisc,
  createMagneticDock,
  createFanDeck,
} from '../kit/kinetic-menus.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const readout = document.getElementById('action-readout');
const tabs = document.querySelectorAll('.tab-btn');
const panels = document.querySelectorAll('.panel');

function setStatus(msg) {
  if (readout) readout.textContent = msg;
}

// 1. Peel-Off Viewport Cards
const peel = createPeelCards({
  container: document.getElementById('peel-grid'),
  durationMs: 520,
  peelTiltDeg: 14,
  onOpen(card) {
    setStatus(`Peel-Off opened: ${card.dataset.title || 'Card'}`);
  },
  onClose(card) {
    setStatus(`Peel-Off returned to slot: ${card.dataset.title || 'Card'}`);
  },
});

// 2. Rotary Radial Disc
const radial = createRadialDisc({
  mount: document.getElementById('radial-mount'),
  radius: 126,
  hotkey: 's',
  items: [
    { id: 'scan', code: '01', label: 'Scan' },
    { id: 'route', code: '02', label: 'Route' },
    { id: 'synth', code: '03', label: 'Synth' },
    { id: 'vault', code: '04', label: 'Vault' },
    { id: 'pulse', code: '05', label: 'Pulse' },
    { id: 'relay', code: '06', label: 'Relay' },
  ],
  onSelect(item) {
    setStatus(`Radial Disc executed: ${item.label}`);
  },
});

document.getElementById('toggle-radial-btn')?.addEventListener('click', () => {
  radial.toggle();
  setStatus(radial.isOpen() ? 'Radial Disc opened - aim with pointer' : 'Radial Disc closed');
});

// 3. Magnetic Elastic Dock
const dock = createMagneticDock({
  container: document.getElementById('dock-mount'),
  maxScale: 1.65,
  influenceRadius: 150,
  stiffness: 260,
  damping: 16,
  items: [
    { id: 'home', glyph: 'HM', label: 'Overview' },
    { id: 'grid', glyph: 'GR', label: 'Spatial Grid' },
    { id: 'wave', glyph: 'WV', label: 'Waveforms' },
    { id: 'node', glyph: 'ND', label: 'Node Graph' },
    { id: 'lens', glyph: 'LN', label: 'Optics' },
    { id: 'core', glyph: 'CR', label: 'Core Engine' },
    { id: 'sync', glyph: 'SY', label: 'Sync Bus' },
  ],
  onSelect(item) {
    setStatus(`Magnetic Dock launched: ${item.label}`);
  },
});

// 4. 3D Fan-Out Deck
const fan = createFanDeck({
  container: document.getElementById('fan-mount'),
  spreadDeg: 68,
  items: [
    { id: 'motion', tag: 'CORE', label: 'Spring Field', desc: 'Damped harmonic trajectories.', accent: '#38bdf8' },
    { id: 'optics', tag: 'VIEW', label: 'Depth Lens', desc: 'Layered 3D perspective planes.', accent: '#818cf8' },
    { id: 'signal', tag: 'AUDIO', label: 'Harmonic Bus', desc: 'Procedural Web Audio drone.', accent: '#c084fc' },
    { id: 'mesh', tag: 'GRAPH', label: 'Tether Mesh', desc: 'Elastic connected workspaces.', accent: '#f472b6' },
    { id: 'deck', tag: 'STACK', label: 'Inertial Deck', desc: 'Velocity-driven card physics.', accent: '#34d399' },
  ],
  onSelect(item) {
    setStatus(`Fan-Out Deck selected: ${item.label}`);
  },
});

document.getElementById('toggle-fan-btn')?.addEventListener('click', () => {
  fan.toggleFan();
});

// Paradigm switching
function switchParadigm(name) {
  peel.closeActive();
  tabs.forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  panels.forEach((p) => p.classList.toggle('is-active', p.dataset.panel === name));
  if (name === 'radial' && !radial.isOpen()) {
    radial.open();
  }
  setStatus(`Active paradigm: ${name}`);
}

tabs.forEach((btn) => {
  btn.addEventListener('click', () => switchParadigm(btn.dataset.tab));
});

initKineticDemoUI({
  title: '04 - Kinetic Menus',
  controls: [
    { id: 'peelTilt', type: 'range', label: 'Peel 3D Tilt', min: 0, max: 28, step: 1, value: 14, unit: 'deg' },
    { id: 'dockScale', type: 'range', label: 'Dock Max Scale', min: 1.15, max: 2.1, step: 0.05, value: 1.65, unit: 'x' },
    { id: 'dockStiff', type: 'range', label: 'Dock Stiffness', min: 120, max: 420, step: 10, value: 260 },
    { id: 'fanSpread', type: 'range', label: 'Fan Arc Spread', min: 24, max: 110, step: 2, value: 68, unit: 'deg' },
    { id: 'toggleRadial', type: 'button', label: 'Toggle Radial Disc [S]' },
  ],
  onControlChange(id, val) {
    if (id === 'peelTilt') peel.setConfig({ peelTiltDeg: val });
    if (id === 'dockScale') dock.setConfig({ maxScale: val });
    if (id === 'dockStiff') dock.setConfig({ stiffness: val });
    if (id === 'fanSpread') fan.setConfig({ spreadDeg: val });
    if (id === 'toggleRadial') {
      switchParadigm('radial');
      radial.toggle();
    }
  },
  snippet: `import {
  createPeelCards,
  createRadialDisc,
  createMagneticDock,
  createFanDeck,
} from './kit/kinetic-menus.js';

createPeelCards({ container: document.querySelector('#peel-grid') });
createMagneticDock({ container: document.querySelector('#dock'), items });`,
});
