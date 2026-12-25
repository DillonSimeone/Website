import { createAmbientTelemetry } from '../kit/ambient-telemetry.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

window.addEventListener('pagehide', () => world.destroy(), { once: true });

const fpsEl = document.getElementById('tel-fps');
const msEl = document.getElementById('tel-ms');
const nodesEl = document.getElementById('tel-nodes');
const anglesEl = document.getElementById('tel-angles');
const sparkCanvas = document.getElementById('tel-spark');
const sparkCtx = sparkCanvas.getContext('2d');
const audioBtn = document.getElementById('audio-btn');

function drawSparkline(history) {
  const w = sparkCanvas.width;
  const h = sparkCanvas.height;
  sparkCtx.clearRect(0, 0, w, h);
  sparkCtx.strokeStyle = '#38bdf8';
  sparkCtx.lineWidth = 1.4;
  sparkCtx.beginPath();
  for (let i = 0; i < history.length; i++) {
    const x = (i / Math.max(1, history.length - 1)) * w;
    const norm = Math.min(1, history[i] / 35);
    const y = h - 3 - norm * (h - 6);
    if (i === 0) sparkCtx.moveTo(x, y);
    else sparkCtx.lineTo(x, y);
  }
  sparkCtx.stroke();
}

const world = createAmbientTelemetry({
  canvas: document.getElementById('world-canvas'),
  nodeCount: 120,
  driftSpeed: 0.28,
  damping: 0.08,
  connectionDist: 145,
  parallaxStrength: 0.22,
  onTelemetry({ fps, frameMs, history, visibleNodes, yawDeg, pitchDeg }) {
    fpsEl.textContent = fps.toFixed(1);
    msEl.textContent = `${frameMs.toFixed(1)}ms`;
    nodesEl.textContent = String(visibleNodes);
    anglesEl.textContent = `${yawDeg.toFixed(0)} / ${pitchDeg.toFixed(0)}`;
    drawSparkline(history);
  },
});

function syncAudioBtn(active) {
  audioBtn.textContent = active ? 'Drone: On' : 'Drone: Off';
  audioBtn.classList.toggle('is-on', active);
}

audioBtn.addEventListener('click', () => {
  const active = world.toggleAudio();
  syncAudioBtn(active);
  ui.setControlValue('drone', active);
});

const ui = initKineticDemoUI({
  title: 'Constellation controls',
  collapsedByDefault: true,
  controls: [
    { id: 'nodeCount', type: 'range', label: 'Node Density', min: 40, max: 220, step: 10, value: 120 },
    { id: 'driftSpeed', type: 'range', label: 'Drift Speed', min: 0, max: 1.5, step: 0.05, value: 0.28 },
    { id: 'connectionDist', type: 'range', label: 'Link Radius', min: 60, max: 240, step: 5, value: 145, unit: 'px' },
    { id: 'damping', type: 'range', label: 'Camera Damping', min: 0.02, max: 0.25, step: 0.01, value: 0.08 },
    { id: 'drone', type: 'toggle', label: 'Generative Drone', value: false },
    { id: 'pulse', type: 'button', label: 'Emit Harmonic Pulse' },
  ],
  onControlChange(id, val) {
    if (id === 'nodeCount') world.setConfig({ nodeCount: val });
    if (id === 'driftSpeed') world.setConfig({ driftSpeed: val });
    if (id === 'connectionDist') world.setConfig({ connectionDist: val });
    if (id === 'damping') world.setConfig({ damping: val });
    if (id === 'drone') syncAudioBtn(world.toggleAudio(val));
    if (id === 'pulse') world.pulseCenter();
  },
  snippet: `import { createAmbientTelemetry } from './kit/ambient-telemetry.js';

const world = createAmbientTelemetry({
  canvas: document.querySelector('#world-canvas'),
  nodeCount: 120,
  driftSpeed: 0.28,
  onTelemetry: ({ fps, frameMs }) => updateHud(fps, frameMs),
});`,
});