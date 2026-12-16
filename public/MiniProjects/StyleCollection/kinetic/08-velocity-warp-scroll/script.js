import { createVelocityWarp } from '../kit/velocity-warp.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const velPxEl = document.getElementById('vel-px');
const velDegEl = document.getElementById('vel-deg');
const velStretchEl = document.getElementById('vel-stretch');

const warp = createVelocityWarp({
  viewport: document.getElementById('warp-viewport'),
  content: document.getElementById('warp-content'),
  skewGain: 0.018,
  maxSkewDeg: 18,
  stiffness: 135,
  damping: 14,
  onFrame({ velocity, warpDeg, stretchY }) {
    velPxEl.textContent = `${Math.round(velocity)} px/s`;
    velDegEl.textContent = `${warpDeg.toFixed(1)} deg`;
    velStretchEl.textContent = `${stretchY.toFixed(2)}x`;
  },
});

initKineticDemoUI({
  title: '08 - Velocity Warp Scroll',
  controls: [
    { id: 'skewGain', type: 'range', label: 'Warp Gain', min: 0.004, max: 0.04, step: 0.002, value: 0.018 },
    { id: 'maxSkewDeg', type: 'range', label: 'Max Shear', min: 4, max: 32, step: 1, value: 18, unit: 'deg' },
    { id: 'stiffness', type: 'range', label: 'Rebound Stiffness', min: 50, max: 280, step: 5, value: 135 },
    { id: 'damping', type: 'range', label: 'Rebound Damping', min: 4, max: 28, step: 1, value: 14 },
    { id: 'whip', type: 'button', label: 'Trigger Whip Impulse' },
    { id: 'top', type: 'button', label: 'Return to Top' },
  ],
  onControlChange(id, val) {
    if (id === 'skewGain') warp.setConfig({ skewGain: val });
    if (id === 'maxSkewDeg') warp.setConfig({ maxSkewDeg: val });
    if (id === 'stiffness') warp.setConfig({ stiffness: val });
    if (id === 'damping') warp.setConfig({ damping: val });
    if (id === 'whip') warp.impulse(980);
    if (id === 'top') warp.scrollToTop();
  },
  snippet: `import { createVelocityWarp } from './kit/velocity-warp.js';

const warp = createVelocityWarp({
  viewport: document.querySelector('#warp-viewport'),
  content: document.querySelector('#warp-content'),
  stiffness: 135,
  damping: 14,
});`,
});
