import { createBootVeil } from '../kit/boot-veil.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const logList = document.getElementById('boot-log');

function appendLog(msg) {
  const li = document.createElement('li');
  const ts = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  li.textContent = `[${ts}] ${msg}`;
  logList.prepend(li);
}

const veil = createBootVeil({
  title: 'ARCHIVE // DJWISH',
  subtitle: 'HYDRATING SPATIAL SANCTUARY',
  stages: [
    '01 · CHECKING REDUCED-MOTION PREFERENCE',
    '02 · WARMING SHADER & AUDIO CONTEXT',
    '03 · UNVEILING KINETIC STAGE',
  ],
  durationMs: 2800,
  onStage({ text }) {
    appendLog(`Stage: ${text}`);
  },
  onComplete({ reason }) {
    appendLog(`Veil dismissed (${reason})`);
  },
});

document.getElementById('replay-btn').addEventListener('click', () => {
  appendLog('Replay triggered');
  veil.replay();
});

initKineticDemoUI({
  title: '04 · Boot Veil',
  sourceNote: 'Inspired by DJwish & Library',
  controls: [
    { id: 'durationMs', type: 'range', label: 'Duration', min: 800, max: 6000, step: 200, value: 2800, unit: 'ms' },
    { id: 'reducedMotion', type: 'toggle', label: 'Respect Reduced Motion', value: true },
    { id: 'replay', type: 'button', label: 'Replay Boot Veil' },
  ],
  onControlChange(id, val) {
    if (id === 'durationMs') veil.setConfig({ durationMs: val });
    if (id === 'reducedMotion') veil.setConfig({ respectReducedMotion: val });
    if (id === 'replay') {
      appendLog('Replay triggered from drawer');
      veil.replay();
    }
  },
  snippet: `import { createBootVeil } from './kit/boot-veil.js';

const veil = createBootVeil({
  title: 'ARCHIVE // DJWISH',
  subtitle: 'HYDRATING SPATIAL SANCTUARY',
  durationMs: 2800,
  onComplete: ({ reason }) => console.log('Ready:', reason),
});

// Later: veil.replay();`,
});
