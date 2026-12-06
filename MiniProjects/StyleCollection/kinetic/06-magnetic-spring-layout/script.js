import { createMagneticLayout } from '../kit/magnetic-layout.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const energyEl = document.getElementById('energy-val');
const attractBtn = document.getElementById('mode-attract');
const repelBtn = document.getElementById('mode-repel');
const scatterBtn = document.getElementById('scatter-btn');

const layout = createMagneticLayout({
  container: document.getElementById('mag-arena'),
  mode: 'attract',
  fieldRadius: 230,
  fieldStrength: 560,
  stiffness: 72,
  damping: 8.5,
  onStats({ energy }) {
    energyEl.textContent = Math.round(energy).toString();
  },
});

function setMode(mode) {
  layout.setConfig({ mode });
  attractBtn.classList.toggle('is-active', mode === 'attract');
  repelBtn.classList.toggle('is-active', mode === 'repel');
  ui.setControlValue('mode', mode);
}

attractBtn.addEventListener('click', () => setMode('attract'));
repelBtn.addEventListener('click', () => setMode('repel'));
scatterBtn.addEventListener('click', () => layout.scatter(740));

const ui = initKineticDemoUI({
  title: '06 - Magnetic Spring Layout',
  controls: [
    {
      id: 'mode',
      type: 'select',
      label: 'Cursor Field Mode',
      value: 'attract',
      options: [
        { value: 'attract', label: 'Attract' },
        { value: 'repel', label: 'Repel' },
      ],
    },
    { id: 'fieldStrength', type: 'range', label: 'Field Strength', min: 0, max: 1200, step: 20, value: 560 },
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 20, max: 180, step: 4, value: 72 },
    { id: 'damping', type: 'range', label: 'Damping', min: 2, max: 20, step: 0.5, value: 8.5 },
    { id: 'scatter', type: 'button', label: 'Scatter Impulse' },
  ],
  onControlChange(id, val) {
    if (id === 'mode') setMode(val);
    if (id === 'fieldStrength') layout.setConfig({ fieldStrength: val });
    if (id === 'stiffness') layout.setConfig({ stiffness: val });
    if (id === 'damping') layout.setConfig({ damping: val });
    if (id === 'scatter') layout.scatter(740);
  },
  snippet: `import { createMagneticLayout } from './kit/magnetic-layout.js';

const layout = createMagneticLayout({
  container: document.querySelector('#mag-arena'),
  mode: 'attract',
  stiffness: 72,
  damping: 8.5,
});`,
});
