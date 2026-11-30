import { createRadialDisc } from '../kit/radial-disc.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const MODES = [
  { id: 'pulse', label: 'Pulse Synth', icon: '◈', accent: '#38bdf8', desc: 'Crisp harmonic arpeggiation synchronized to viewport tempo.' },
  { id: 'velvet', label: 'Velvet Pad', icon: '✦', accent: '#f472b6', desc: 'Lush warm chord bed inspired by late-night DJwish lounges.' },
  { id: 'orbit', label: 'Orbit Echo', icon: '◎', accent: '#a855f7', desc: 'Spatial ping-pong delay orbiting the listener head.' },
  { id: 'solar', label: 'Solar Flare', icon: '☀', accent: '#f59e0b', desc: 'High-energy brassy filter sweep with golden resonance.' },
  { id: 'sub', label: 'Sub Drift', icon: '⬡', accent: '#34d399', desc: 'Deep sub-bass foundation with slow organic LFO modulation.' },
  { id: 'mute', label: 'Silence', icon: '◌', accent: '#94a3b8', desc: 'All audio-visual channels muted to standby.' },
];

const modeTitle = document.getElementById('active-mode');
const modeDesc = document.getElementById('active-desc');
const stageOrb = document.getElementById('stage-orb');

const disc = createRadialDisc({
  items: MODES,
  shortcutKey: 's',
  radius: 126,
  onSelect(item) {
    modeTitle.textContent = item.label;
    modeDesc.textContent = item.desc;
    document.documentElement.style.setProperty('--disc-accent', item.accent);
    stageOrb.style.transform = 'scale(1.16)';
    setTimeout(() => {
      stageOrb.style.transform = 'scale(1)';
    }, 260);
  },
});

document.getElementById('open-disc-btn').addEventListener('click', () => disc.toggle());

initKineticDemoUI({
  title: '08 · Radial Disc',
  sourceNote: 'Inspired by DJwish',
  controls: [
    { id: 'radius', type: 'range', label: 'Wheel Radius', min: 90, max: 165, step: 2, value: 126, unit: 'px' },
    { id: 'toggle', type: 'button', label: 'Toggle Disc [S]' },
  ],
  onControlChange(id, val) {
    if (id === 'radius') disc.setConfig({ radius: val });
    if (id === 'toggle') disc.toggle();
  },
  snippet: `import { createRadialDisc } from './kit/radial-disc.js';

const disc = createRadialDisc({
  items: [
    { id: 'pulse', label: 'Pulse Synth', icon: '◈' },
    { id: 'velvet', label: 'Velvet Pad', icon: '✦' },
  ],
  shortcutKey: 's',
  onSelect: (item) => activateMode(item.id),
});`,
});
