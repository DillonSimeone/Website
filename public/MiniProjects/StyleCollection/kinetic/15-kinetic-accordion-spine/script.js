import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const VOLUMES = [
  {
    num: '01',
    title: 'Mechanics',
    kicker: 'Volume I - Hinged Equilibrium',
    summary: 'Each standing spine acts as a damped torsional leaf. When selected, its spring target shifts from 0 to 1 while sibling leaves fold back into perspective.',
    metricA: ['Mass', '1.00 kg'],
    metricB: ['Axis', 'Left Hinge'],
    bg: 'linear-gradient(155deg, #271a16 0%, #140f12 100%)',
    accent: '#f97316',
  },
  {
    num: '02',
    title: 'Acoustics',
    kicker: 'Volume II - Resonant Chambers',
    summary: 'Lowering damping introduces audible-style visual overshoot: the opened leaf rocks gently past its resting plane before locking flush.',
    metricA: ['Resonance', '4.2 Hz'],
    metricB: ['Decay', 'Exponential'],
    bg: 'linear-gradient(155deg, #132533 0%, #0b141e 100%)',
    accent: '#38bdf8',
  },
  {
    num: '03',
    title: 'Optics',
    kicker: 'Volume III - Foreshortening',
    summary: 'Closed volumes rotate slightly around their Y spine so the shelf reads like physical hardcovers catching directional studio light.',
    metricA: ['Depth', '1400 px'],
    metricB: ['Shading', 'Edge Rim'],
    bg: 'linear-gradient(155deg, #1e1936 0%, #100e20 100%)',
    accent: '#a78bfa',
  },
  {
    num: '04',
    title: 'Kinematics',
    kicker: 'Volume IV - Continuous Integration',
    summary: 'Because every panel runs its own second-order spring ODE, interrupting an opening animation mid-flight preserves momentum cleanly with zero jump cuts.',
    metricA: ['Solver', 'Semi-Implicit'],
    metricB: ['Frame Cap', '32 ms'],
    bg: 'linear-gradient(155deg, #112922 0%, #091613 100%)',
    accent: '#34d399',
  },
  {
    num: '05',
    title: 'Materials',
    kicker: 'Volume V - Tactile Surfaces',
    summary: 'Subtle spine borders, vertical typography, and layered specular gradients separate the hinge rib from the interior folio page.',
    metricA: ['Finish', 'Matte Anodized'],
    metricB: ['Contrast', 'High'],
    bg: 'linear-gradient(155deg, #2b1824 0%, #160c13 100%)',
    accent: '#fb7185',
  },
  {
    num: '06',
    title: 'Telemetry',
    kicker: 'Volume VI - Live Tuning',
    summary: 'Adjust spring stiffness, damping, perspective depth, and closed spine tilt angle in real time using the drawer controls.',
    metricA: ['Channels', '6 Active'],
    metricB: ['Input', 'Click / Keys'],
    bg: 'linear-gradient(155deg, #272214 0%, #15120a 100%)',
    accent: '#facc15',
  },
];

const perspectiveEl = document.getElementById('shelf-perspective');
const shelfEl = document.getElementById('spine-shelf');

const config = {
  stiffness: 170,
  damping: 16,
  perspective: 1400,
  tiltAngle: 24,
};

let activeIndex = 0;

const panels = VOLUMES.map((vol, idx) => {
  const el = document.createElement('article');
  el.className = 'spine-panel' + (idx === 0 ? ' is-open' : '');
  el.style.setProperty('--panel-bg', vol.bg);
  el.style.setProperty('--panel-accent', vol.accent);
  el.setAttribute('role', 'tab');
  el.setAttribute('tabindex', '0');
  el.setAttribute('aria-selected', String(idx === 0));

  el.innerHTML = `
    <div class="spine-strip">
      <span class="spine-num">${vol.num}</span>
      <span class="spine-vert-title">${vol.title}</span>
      <span class="spine-dot" aria-hidden="true"></span>
    </div>
    <div class="panel-content">
      <div>
        <p class="panel-kicker">${vol.kicker}</p>
        <h2>${vol.title}</h2>
        <p>${vol.summary}</p>
      </div>
      <div class="panel-specs">
        <div class="spec-item">
          <span class="spec-key">${vol.metricA[0]}</span>
          <span class="spec-val">${vol.metricA[1]}</span>
        </div>
        <div class="spec-item">
          <span class="spec-key">${vol.metricB[0]}</span>
          <span class="spec-val">${vol.metricB[1]}</span>
        </div>
      </div>
    </div>
  `;

  el.addEventListener('click', () => setActive(idx));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setActive(idx);
    }
  });

  shelfEl.appendChild(el);

  return {
    el,
    content: el.querySelector('.panel-content'),
    open: idx === 0 ? 1 : 0,
    vel: 0,
  };
});

function setActive(idx) {
  activeIndex = (idx + panels.length) % panels.length;
  panels.forEach((p, i) => {
    const isOpen = i === activeIndex;
    p.el.classList.toggle('is-open', isOpen);
    p.el.setAttribute('aria-selected', String(isOpen));
  });
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') setActive(activeIndex + 1);
  if (e.key === 'ArrowLeft') setActive(activeIndex - 1);
});

let prevTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - prevTime) / 1000);
  prevTime = now;

  const isCompact = window.innerWidth <= 780;

  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const target = i === activeIndex ? 1 : 0;
    const force = (target - p.open) * config.stiffness - p.vel * config.damping;
    p.vel += force * dt;
    p.open += p.vel * dt;

    const clamped = Math.max(-0.08, Math.min(1.16, p.open));
    const flexVal = Math.max(0.65, 1 + clamped * 5.2);
    const closedness = 1 - Math.max(0, Math.min(1, clamped));
    const dir = i < activeIndex ? 1 : -1;
    const angle = closedness * config.tiltAngle * dir;
    const zShift = (1 - closedness) * 28 - closedness * 14;

    if (isCompact) {
      p.el.style.flexGrow = '0';
      p.el.style.height = `${Math.round(54 + Math.max(0, clamped) * 240)}px`;
      p.el.style.transform = `translate3d(0, 0, ${zShift.toFixed(1)}px)`;
    } else {
      p.el.style.height = '';
      p.el.style.flexGrow = flexVal.toFixed(3);
      p.el.style.transform = `translate3d(0, 0, ${zShift.toFixed(1)}px) rotateY(${angle.toFixed(2)}deg)`;
    }

    const contentAlpha = Math.max(0, Math.min(1, (clamped - 0.25) / 0.65));
    const slideX = (1 - contentAlpha) * 24;
    p.content.style.opacity = contentAlpha.toFixed(3);
    p.content.style.transform = `translate3d(${slideX.toFixed(1)}px, 0, 0)`;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Kinetic Accordion Spine',
  controls: [
    { id: 'stiffness', label: 'Spring Stiffness', type: 'range', min: 60, max: 320, step: 10, value: config.stiffness },
    { id: 'damping', label: 'Spring Damping', type: 'range', min: 6, max: 32, step: 1, value: config.damping },
    { id: 'perspective', label: 'Perspective', type: 'range', min: 650, max: 2200, step: 50, unit: 'px', value: config.perspective },
    { id: 'tiltAngle', label: 'Closed Spine Tilt', type: 'range', min: 0, max: 38, step: 1, unit: 'deg', value: config.tiltAngle },
    { id: 'next', label: 'Next Volume', type: 'button' },
  ],
  onControlChange(id, val) {
    if (id === 'next') {
      setActive(activeIndex + 1);
      return;
    }
    config[id] = val;
    if (id === 'perspective') {
      perspectiveEl.style.perspective = `${val}px`;
    }
  },
  snippet: `// Second-order spring driving 3D book-spine accordion
const force = (target - p.open) * stiffness - p.vel * damping;
p.vel += force * dt;
p.open += p.vel * dt;
panel.style.flexGrow = (1 + p.open * 5.2).toFixed(3);
panel.style.transform = \`rotateY(\${(1 - p.open) * tiltAngle}deg)\`;`,
});
