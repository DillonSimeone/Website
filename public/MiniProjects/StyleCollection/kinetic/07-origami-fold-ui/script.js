import { createOrigamiFold } from '../kit/origami-fold.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const vertReadout = document.getElementById('vert-readout');
const triReadout = document.getElementById('tri-readout');

const vertFold = createOrigamiFold({
  container: document.getElementById('vertical-drawer'),
  axis: 'vertical',
  panelSize: 108,
  initialProgress: 0.85,
  stiffness: 140,
  damping: 16,
  shadowIntensity: 0.72,
  onProgress({ progress, angleDeg }) {
    vertReadout.textContent = `${Math.round(progress * 100)}% - ${Math.round(angleDeg)} deg`;
  },
});

const triFold = createOrigamiFold({
  container: document.getElementById('trifold-card'),
  axis: 'trifold',
  panelSize: 150,
  initialProgress: 1.0,
  stiffness: 140,
  damping: 16,
  shadowIntensity: 0.72,
  onProgress({ progress, angleDeg }) {
    triReadout.textContent = `${Math.round(progress * 100)}% - ${Math.round(angleDeg)} deg`;
  },
});

document.getElementById('vert-cap')?.addEventListener('click', () => vertFold.toggle());

initKineticDemoUI({
  title: '07 - Origami Fold UI',
  controls: [
    { id: 'vertProgress', type: 'range', label: 'Drawer Unfold', min: 0, max: 1, step: 0.01, value: 0.85 },
    { id: 'triProgress', type: 'range', label: 'Tri-Fold Open', min: 0, max: 1, step: 0.01, value: 1.0 },
    { id: 'shadow', type: 'range', label: 'Crease Shadow', min: 0, max: 1, step: 0.05, value: 0.72 },
    { id: 'stiffness', type: 'range', label: 'Hinge Stiffness', min: 50, max: 280, step: 10, value: 140 },
    { id: 'toggleAll', type: 'button', label: 'Toggle Both Folds' },
  ],
  onControlChange(id, val) {
    if (id === 'vertProgress') vertFold.setProgress(val);
    if (id === 'triProgress') triFold.setProgress(val);
    if (id === 'shadow') {
      vertFold.setConfig({ shadowIntensity: val });
      triFold.setConfig({ shadowIntensity: val });
    }
    if (id === 'stiffness') {
      vertFold.setConfig({ stiffness: val });
      triFold.setConfig({ stiffness: val });
    }
    if (id === 'toggleAll') {
      vertFold.toggle();
      triFold.toggle();
    }
  },
  snippet: `import { createOrigamiFold } from './kit/origami-fold.js';

const drawer = createOrigamiFold({
  container: document.querySelector('#vertical-drawer'),
  axis: 'vertical',
  panelSize: 108,
  shadowIntensity: 0.72,
});`,
});
