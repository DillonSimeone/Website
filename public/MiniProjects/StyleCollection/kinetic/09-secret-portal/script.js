import { createSecretPortal } from '../kit/secret-portal.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const triggerEl = document.getElementById('portal-trigger');
const sigilLabel = document.getElementById('sigil-label');
const chamber = document.getElementById('portal-chamber');
const hashReadout = document.getElementById('hash-readout');

function syncHashReadout() {
  hashReadout.textContent = window.location.hash || '(none)';
}

const portal = createSecretPortal({
  triggerEl,
  holdMs: 1100,
  hashKey: '#secret-vault',
  onProgress(p) {
    if (p > 0 && p < 1) {
      sigilLabel.textContent = `CHARGING ${Math.round(p * 100)}%`;
    } else if (p === 0) {
      sigilLabel.textContent = 'HOLD TO ENTER';
    }
  },
  onEnter() {
    chamber.classList.add('is-open');
    chamber.setAttribute('aria-hidden', 'false');
    syncHashReadout();
  },
  onExit() {
    chamber.classList.remove('is-open');
    chamber.setAttribute('aria-hidden', 'true');
    syncHashReadout();
  },
});

document.getElementById('exit-portal-btn').addEventListener('click', () => {
  portal.exit();
});

syncHashReadout();

initKineticDemoUI({
  title: '09 · Secret Portal',
  sourceNote: 'Inspired by Library & Labyrinth',
  controls: [
    { id: 'holdMs', type: 'range', label: 'Hold Duration', min: 400, max: 2500, step: 100, value: 1100, unit: 'ms' },
    { id: 'enterNow', type: 'button', label: 'Enter Portal Now' },
    { id: 'exitNow', type: 'button', label: 'Exit Portal' },
  ],
  onControlChange(id, val) {
    if (id === 'holdMs') portal.setConfig({ holdMs: val });
    if (id === 'enterNow') portal.enter();
    if (id === 'exitNow') portal.exit();
  },
  snippet: `import { createSecretPortal } from './kit/secret-portal.js';

const portal = createSecretPortal({
  triggerEl: document.querySelector('#portal-trigger'),
  holdMs: 1100,
  hashKey: '#secret-vault',
  onEnter: () => chamber.classList.add('is-open'),
  onExit:  () => chamber.classList.remove('is-open'),
});`,
});
