import { createScrollRail } from '../kit/scroll-rail.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const WAYPOINTS = [
  {
    stop: 0,
    title: 'Threshold Gate',
    desc: 'Scroll with mouse wheel, swipe vertically, or use Arrow keys to glide smoothly between spatial waypoints.',
    accent: '#38bdf8',
  },
  {
    stop: 0.25,
    title: 'Harmonic Atrium',
    desc: 'Damped interpolation absorbs coarse wheel ticks and converts them into fluid, cinema-grade rail progress.',
    accent: '#818cf8',
  },
  {
    stop: 0.5,
    title: 'Labyrinth Nexus',
    desc: 'Idle waypoint snapping gently settles onto the nearest stop after scroll momentum decays.',
    accent: '#c084fc',
  },
  {
    stop: 0.75,
    title: 'Resonance Vault',
    desc: 'Section dots and keyboard navigation (Home, End, Arrows, Space) stay synchronized with continuous t ∈ [0, 1].',
    accent: '#f472b6',
  },
  {
    stop: 1,
    title: 'Horizon Overlook',
    desc: 'Terminal waypoint reached. Reverse scroll or click any dot below to traverse back through the corridor.',
    accent: '#34d399',
  },
];

const canvas = document.getElementById('rail-canvas');
const ctx = canvas.getContext('2d');
const progressFill = document.getElementById('progress-fill');
const stopIndexEl = document.getElementById('stop-index');
const stopTitleEl = document.getElementById('stop-title');
const stopDescEl = document.getElementById('stop-desc');
const tReadout = document.getElementById('t-readout');
const vReadout = document.getElementById('v-readout');

let width = window.innerWidth;
let height = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);
let currentAccent = WAYPOINTS[0].accent;

function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function drawCorridor(t, velocity) {
  ctx.fillStyle = '#060812';
  ctx.fillRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const ringCount = 26;
  const travel = t * 14;

  // Radial glow
  const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.65);
  glow.addColorStop(0, `${currentAccent}28`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < ringCount; i++) {
    const rawZ = ((i - (travel % 1)) / ringCount + 1) % 1;
    const depth = Math.max(0.02, rawZ);
    const scale = 1 / depth;
    const radius = Math.min(width, height) * 0.095 * scale;
    const alpha = Math.min(0.85, (1 - depth) * 0.95);
    const twist = (t * 2.4 + i * 0.14) + velocity * 12;

    ctx.save();
    ctx.translate(cx + Math.sin(twist) * 18 * (1 - depth), cy + Math.cos(twist * 0.7) * 12 * (1 - depth));
    ctx.rotate(twist * 0.18);
    ctx.strokeStyle = i % 5 === 0 ? currentAccent : 'rgba(148, 163, 184, 0.35)';
    ctx.globalAlpha = alpha * 0.6;
    ctx.lineWidth = i % 5 === 0 ? 1.8 : 1;

    // Octagonal labyrinth gate
    const sides = 8;
    ctx.beginPath();
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const px = Math.cos(a) * radius;
      const py = Math.sin(a) * radius * 0.72;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }
}

const rail = createScrollRail({
  stops: WAYPOINTS.map((w) => w.stop),
  labels: WAYPOINTS.map((w) => w.title),
  damping: 0.085,
  snap: true,
  mount: document.getElementById('rail-nav-mount'),
  onUpdate: ({ t, velocity }) => {
    progressFill.style.width = `${(t * 100).toFixed(2)}%`;
    tReadout.textContent = t.toFixed(3);
    vReadout.textContent = Math.abs(velocity).toFixed(4);
    drawCorridor(t, velocity);
  },
  onStopChange: ({ index }) => {
    const wp = WAYPOINTS[index] || WAYPOINTS[0];
    currentAccent = wp.accent;
    stopIndexEl.textContent = `STOP 0${index + 1} / 0${WAYPOINTS.length}`;
    stopIndexEl.style.color = wp.accent;
    stopTitleEl.textContent = wp.title;
    stopDescEl.textContent = wp.desc;
  },
});

initKineticDemoUI({
  title: '01 · Scroll Rail',
  sourceNote: 'Inspired by DJwish & Labyrinth',
  controls: [
    { id: 'damping', type: 'range', label: 'Damping', min: 0.02, max: 0.25, step: 0.005, value: 0.085 },
    { id: 'snap', type: 'toggle', label: 'Waypoint Snap', value: true },
    { id: 'next', type: 'button', label: 'Advance Next Stop' },
    { id: 'reset', type: 'button', label: 'Reset to Start' },
  ],
  onControlChange(id, val) {
    if (id === 'damping') rail.setConfig({ damping: val });
    if (id === 'snap') rail.setConfig({ snap: val });
    if (id === 'next') rail.next();
    if (id === 'reset') rail.goToStop(0);
  },
  snippet: `import { createScrollRail } from './kit/scroll-rail.js';

const rail = createScrollRail({
  stops: [0, 0.25, 0.5, 0.75, 1],
  damping: 0.085,
  mount: document.querySelector('#rail-nav'),
  onUpdate: ({ t, velocity }) => renderScene(t, velocity),
  onStopChange: ({ index, label }) => updateHud(index, label),
});`,
});
