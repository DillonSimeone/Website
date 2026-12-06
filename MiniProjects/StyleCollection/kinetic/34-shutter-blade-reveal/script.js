import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const SCENES = [
  {
    fstop: 'f/1.4 - 50mm',
    title: 'Optical Prime',
    desc: 'Eight overlapping iris leaves pivot synchronously around outer hinge pins, snapping shut to swap frames and springing open with mechanical precision.',
    exposure: '1/1000s',
    iso: 'ISO 100',
    bg: 'radial-gradient(circle at 30% 25%, #0ea5e9 0%, #1e3a8a 48%, #090d1a 100%)',
  },
  {
    fstop: 'f/2.8 - 85mm',
    title: 'Amber Meridian',
    desc: 'Each blade rotates along a calibrated radial arc so the polygonal aperture stays symmetric from wide open down to a light-tight center seal.',
    exposure: '1/500s',
    iso: 'ISO 200',
    bg: 'radial-gradient(circle at 70% 25%, #f59e0b 0%, #9a3412 46%, #130b08 100%)',
  },
  {
    fstop: 'f/4.0 - 35mm',
    title: 'Spectral Emerald',
    desc: 'Use the manual aperture slider in the playground to inspect partial stops, or switch between 6, 8, and 10 iris blades live.',
    exposure: '1/250s',
    iso: 'ISO 400',
    bg: 'radial-gradient(circle at 35% 75%, #10b981 0%, #065f46 46%, #041512 100%)',
  },
  {
    fstop: 'f/8.0 - 135mm',
    title: 'Violet Nocturne',
    desc: 'Click directly on the lens window or press Spacebar at any time to cycle frames through a full mechanical shutter blink.',
    exposure: '1/125s',
    iso: 'ISO 800',
    bg: 'radial-gradient(circle at 65% 70%, #a855f7 0%, #4c1d95 48%, #0c0717 100%)',
  },
];

const bladeGroup = document.getElementById('bladeGroup');
const apertureWindow = document.getElementById('apertureWindow');
const sceneLayer = document.getElementById('sceneLayer');
const sceneFstop = document.getElementById('sceneFstop');
const sceneTitle = document.getElementById('sceneTitle');
const sceneDesc = document.getElementById('sceneDesc');
const sceneExposure = document.getElementById('sceneExposure');
const sceneIso = document.getElementById('sceneIso');
const sceneDots = document.getElementById('sceneDots');
const prevSceneBtn = document.getElementById('prevSceneBtn');
const fireShutterBtn = document.getElementById('fireShutterBtn');

const config = {
  bladeCount: 8,
  stiffness: 260,
  damping: 24,
  manualOpen: 100, // 0 = closed, 100 = open
};

let currentScene = 0;
let pendingScene = null;
let phase = 'idle'; // 'idle' | 'closing' | 'opening'

// openness: 0 (fully closed) .. 1 (fully open)
let openness = 1;
let openVel = 0;
let targetOpen = 1;

let bladeEls = [];

function buildBlades(count) {
  bladeGroup.innerHTML = '';
  bladeEls = [];
  const ns = 'http://www.w3.org/2000/svg';
  const hingeR = 232;

  for (let i = 0; i < count; i++) {
    const baseAngle = (i * 360) / count;
    const holder = document.createElementNS(ns, 'g');
    holder.setAttribute('transform', `rotate(${baseAngle}) translate(${hingeR}, 0)`);

    const pivot = document.createElementNS(ns, 'g');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('class', 'iris-blade');
    // Curved iris leaf anchored at outer hinge: closes light-tight at 0 deg, clears aperture completely at 104 deg
    path.setAttribute('d', 'M 0 0 L -248 -118 A 260 260 0 0 1 -248 92 L -16 115 Z');
    pivot.appendChild(path);
    holder.appendChild(pivot);
    bladeGroup.appendChild(holder);
    bladeEls.push(pivot);
  }
}

function applyScene(idx) {
  currentScene = (idx + SCENES.length) % SCENES.length;
  const s = SCENES[currentScene];
  sceneLayer.style.background = s.bg;
  sceneFstop.textContent = s.fstop;
  sceneTitle.textContent = s.title;
  sceneDesc.textContent = s.desc;
  sceneExposure.textContent = s.exposure;
  sceneIso.textContent = s.iso;

  Array.from(sceneDots.children).forEach((dot, i) => {
    dot.classList.toggle('is-active', i === currentScene);
    dot.setAttribute('aria-selected', String(i === currentScene));
  });
}

function renderDots() {
  sceneDots.innerHTML = '';
  SCENES.forEach((_, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'scene-dot' + (i === 0 ? ' is-active' : '');
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-label', `Frame ${i + 1}`);
    btn.addEventListener('click', () => triggerShutterTo(i));
    sceneDots.appendChild(btn);
  });
}

function triggerShutterTo(nextIdx) {
  pendingScene = (nextIdx + SCENES.length) % SCENES.length;
  phase = 'closing';
  targetOpen = 0;
  openVel -= 1.8;
}

buildBlades(config.bladeCount);
renderDots();
applyScene(0);

fireShutterBtn.addEventListener('click', () => triggerShutterTo(currentScene + 1));
prevSceneBtn.addEventListener('click', () => triggerShutterTo(currentScene - 1));
apertureWindow.addEventListener('click', () => triggerShutterTo(currentScene + 1));

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    triggerShutterTo(currentScene + 1);
  } else if (e.key === 'ArrowRight') {
    triggerShutterTo(currentScene + 1);
  } else if (e.key === 'ArrowLeft') {
    triggerShutterTo(currentScene - 1);
  }
});

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  const accel = (targetOpen - openness) * config.stiffness - openVel * config.damping;
  openVel += accel * dt;
  openness += openVel * dt;

  if (phase === 'closing' && openness <= 0.03) {
    if (pendingScene !== null) {
      applyScene(pendingScene);
      pendingScene = null;
    }
    phase = 'opening';
    targetOpen = config.manualOpen / 100;
  } else if (phase === 'opening' && Math.abs(openness - targetOpen) < 0.01 && Math.abs(openVel) < 0.05) {
    phase = 'idle';
  }

  // Map openness [0..1] to blade pivot angle + radial pullback so blades clear 100% of aperture when open
  const clamped = Math.max(-0.04, Math.min(1.12, openness));
  const bladeDeg = clamped * 104;
  const pullOut = Math.max(0, clamped) * 42;
  for (let i = 0; i < bladeEls.length; i++) {
    bladeEls[i].setAttribute('transform', `translate(${pullOut.toFixed(2)}, 0) rotate(${bladeDeg.toFixed(2)})`);
  }

  // Subtle barrel zoom on scene layer during reveal
  const scale = 0.92 + Math.max(0, clamped) * 0.08;
  sceneLayer.style.transform = `scale(${scale.toFixed(4)})`;

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

const ui = initKineticDemoUI({
  title: 'Shutter Blade Reveal',
  controls: [
    {
      id: 'bladeCount',
      type: 'select',
      label: 'Iris Blades',
      value: String(config.bladeCount),
      options: [
        { value: '6', label: '6 Blades (Hex)' },
        { value: '8', label: '8 Blades (Octagon)' },
        { value: '10', label: '10 Blades (Circular)' },
      ],
    },
    { id: 'stiffness', type: 'range', label: 'Shutter Speed', min: 100, max: 460, step: 10, value: config.stiffness },
    { id: 'damping', type: 'range', label: 'Blade Damping', min: 12, max: 40, step: 1, value: config.damping },
    { id: 'manualOpen', type: 'range', label: 'Aperture Open', min: 0, max: 100, step: 1, value: config.manualOpen, unit: '%' },
    { id: 'fire', type: 'button', label: 'Fire Shutter Cycle' },
  ],
  onControlChange(id, value) {
    if (id === 'bladeCount') {
      config.bladeCount = Number(value);
      buildBlades(config.bladeCount);
    } else if (id === 'manualOpen') {
      config.manualOpen = value;
      phase = 'idle';
      targetOpen = value / 100;
    } else if (id === 'fire') {
      if (config.manualOpen < 20) {
        config.manualOpen = 100;
        ui.setControlValue('manualOpen', 100);
      }
      triggerShutterTo(currentScene + 1);
    } else {
      config[id] = value;
    }
  },
  snippet: `// 8-blade radial iris spring reveal
const bladeDeg = openness * 64; // 0deg closed -> 64deg wide open
blades.forEach((pivot, i) => {
  pivot.setAttribute('transform', \`rotate(\${bladeDeg})\`);
});`,
});
