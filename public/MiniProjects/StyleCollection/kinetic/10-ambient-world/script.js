import { createAmbientWorld } from '../kit/ambient-world.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const canvas = document.getElementById('ambient-canvas');
const lookXEl = document.getElementById('look-x');
const lookYEl = document.getElementById('look-y');
const audioBtn = document.getElementById('audio-btn');
const recenterBtn = document.getElementById('recenter-btn');

let audioOn = false;

const world = createAmbientWorld({
  canvas,
  entityCount: 72,
  dragSensitivity: 1.0,
  damping: 0.08,
  audioEnabled: false,
  onLookChange({ x, y }) {
    lookXEl.textContent = x.toFixed(2);
    lookYEl.textContent = y.toFixed(2);
  },
});

function setAudio(enabled) {
  audioOn = Boolean(enabled);
  world.setAudioEnabled(audioOn);
  audioBtn.textContent = audioOn ? 'Mute Ambient Drone' : 'Enable Ambient Drone';
  audioBtn.classList.toggle('is-active', audioOn);
  demoUI.setControlValue('audioEnabled', audioOn);
}

audioBtn.addEventListener('click', () => setAudio(!audioOn));
recenterBtn.addEventListener('click', () => world.recenter());

const demoUI = initKineticDemoUI({
  title: '10 · Ambient World',
  sourceNote: 'Inspired by Library & Labyrinth',
  controls: [
    { id: 'entityCount', type: 'range', label: 'Ambient Entities', min: 16, max: 180, step: 4, value: 72 },
    { id: 'dragSensitivity', type: 'range', label: 'Drag Sensitivity', min: 0.3, max: 2.5, step: 0.1, value: 1.0, unit: 'x' },
    { id: 'audioEnabled', type: 'toggle', label: 'Generative Audio Drone', value: false },
    { id: 'recenter', type: 'button', label: 'Recenter Gaze' },
  ],
  onControlChange(id, val) {
    if (id === 'entityCount') world.setConfig({ entityCount: val });
    if (id === 'dragSensitivity') world.setConfig({ dragSensitivity: val });
    if (id === 'audioEnabled') setAudio(val);
    if (id === 'recenter') world.recenter();
  },
  snippet: `import { createAmbientWorld } from './kit/ambient-world.js';

const world = createAmbientWorld({
  canvas: document.querySelector('#ambient-canvas'),
  entityCount: 72,
  dragSensitivity: 1.0,
  audioEnabled: false,
});`,
});
