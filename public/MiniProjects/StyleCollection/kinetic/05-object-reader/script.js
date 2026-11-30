import { createObjectReader } from '../kit/object-reader.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const shelf = document.getElementById('archive-shelf');
let lastOpened = 'None';

const reader = createObjectReader({
  root: shelf,
  transitionMs: 380,
  onOpen({ data }) {
    lastOpened = data.title;
  },
  onClose() {
    // Returned smoothly to shelf
  },
});

initKineticDemoUI({
  title: '05 · Object Reader',
  sourceNote: 'Inspired by Library & Labyrinth',
  controls: [
    { id: 'transitionMs', type: 'range', label: 'Transition Speed', min: 150, max: 800, step: 25, value: 380, unit: 'ms' },
    { id: 'openFirst', type: 'button', label: 'Open First Tome' },
    { id: 'closeActive', type: 'button', label: 'Close Active Reader' },
  ],
  onControlChange(id, val) {
    if (id === 'transitionMs') reader.setConfig({ transitionMs: val });
    if (id === 'openFirst') {
      const first = shelf.querySelector('[data-readable]');
      if (first) reader.open(first);
    }
    if (id === 'closeActive') reader.close();
  },
  snippet: `import { createObjectReader } from './kit/object-reader.js';

const reader = createObjectReader({
  root: document.querySelector('#archive-shelf'),
  transitionMs: 380,
  onOpen: ({ data }) => console.log('Reading:', data.title),
  onClose: () => console.log('Returned to scene'),
});`,
});
