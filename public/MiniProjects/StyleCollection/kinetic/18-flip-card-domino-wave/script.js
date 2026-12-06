import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const COLS = 6;
const ROWS = 4;

const gridEl = document.getElementById('domino-grid');

const config = {
  waveDelay: 55,
  stiffness: 185,
  damping: 16,
  pattern: 'radial',
  axis: 'Y',
};

const cards = [];
let globalWaveParity = 0;

for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const idx = r * COLS + c;
    const slot = document.createElement('div');
    slot.className = 'card-slot';
    slot.dataset.axis = config.axis;
    slot.setAttribute('role', 'button');
    slot.setAttribute('tabindex', '0');

    const num = String(idx + 1).padStart(2, '0');
    slot.innerHTML = `
      <div class="card-body">
        <div class="card-face card-front">
          <span class="face-code">R${r + 1}:C${c + 1}</span>
          <span class="face-glyph">${num}</span>
          <span class="face-state">Side A</span>
        </div>
        <div class="card-face card-back">
          <span class="face-code">R${r + 1}:C${c + 1}</span>
          <span class="face-glyph">${num}</span>
          <span class="face-state">Side B</span>
        </div>
      </div>
    `;

    const card = {
      r,
      c,
      slot,
      body: slot.querySelector('.card-body'),
      angle: 0,
      target: 0,
      vel: 0,
      timer: 0,
    };

    slot.addEventListener('click', () => triggerWave(r, c));
    slot.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerWave(r, c);
      }
    });

    gridEl.appendChild(slot);
    cards.push(card);
  }
}

function computeDistance(r1, c1, r2, c2) {
  if (config.pattern === 'diamond') {
    return Math.abs(r1 - r2) + Math.abs(c1 - c2);
  }
  if (config.pattern === 'diagonal') {
    return Math.abs((r2 + c2) - (r1 + c1));
  }
  if (config.pattern === 'row') {
    return Math.abs(c2 - c1) + Math.abs(r2 - r1) * 0.35;
  }
  return Math.hypot(r2 - r1, c2 - c1);
}

function triggerWave(originR, originC) {
  globalWaveParity = 1 - globalWaveParity;
  const targetAngle = globalWaveParity * 180;

  for (const card of cards) {
    clearTimeout(card.timer);
    const dist = computeDistance(originR, originC, card.r, card.c);
    const delay = dist * config.waveDelay;

    card.timer = setTimeout(() => {
      card.target = targetAngle;
      card.vel += (targetAngle > card.angle ? 1 : -1) * 240;
    }, delay);
  }
}

function syncAxisAttr() {
  for (const card of cards) {
    card.slot.dataset.axis = config.axis;
  }
}

let prevTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - prevTime) / 1000);
  prevTime = now;

  for (const card of cards) {
    const force = (card.target - card.angle) * config.stiffness - card.vel * config.damping;
    card.vel += force * dt;
    card.angle += card.vel * dt;

    // Lift card along Z during the mid-flip so it physically clears neighbors
    const rad = (card.angle * Math.PI) / 180;
    const lift = Math.abs(Math.sin(rad)) * 42;
    const rotCmd = config.axis === 'X' ? `rotateX(${card.angle.toFixed(2)}deg)` : `rotateY(${card.angle.toFixed(2)}deg)`;
    card.body.style.transform = `translateZ(${lift.toFixed(1)}px) ${rotCmd}`;
  }

  requestAnimationFrame(tick);
}

setTimeout(() => triggerWave(1, 2), 260);
requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Flip Card Domino Wave',
  controls: [
    { id: 'waveDelay', label: 'Wave Delay', type: 'range', min: 15, max: 120, step: 5, unit: 'ms', value: config.waveDelay },
    { id: 'stiffness', label: 'Flip Stiffness', type: 'range', min: 70, max: 320, step: 10, value: config.stiffness },
    { id: 'damping', label: 'Flip Damping', type: 'range', min: 6, max: 28, step: 1, value: config.damping },
    {
      id: 'pattern',
      label: 'Wave Pattern',
      type: 'select',
      value: config.pattern,
      options: [
        { value: 'radial', label: 'Radial Ring' },
        { value: 'diamond', label: 'Manhattan Diamond' },
        { value: 'diagonal', label: 'Diagonal Sweep' },
        { value: 'row', label: 'Column Cascade' },
      ],
    },
    {
      id: 'axis',
      label: 'Flip Axis',
      type: 'select',
      value: config.axis,
      options: [
        { value: 'Y', label: 'Horizontal (rotateY)' },
        { value: 'X', label: 'Vertical (rotateX)' },
      ],
    },
    { id: 'triggerRandom', label: 'Trigger Random Wave', type: 'button' },
  ],
  onControlChange(id, val) {
    if (id === 'triggerRandom') {
      triggerWave(Math.floor(Math.random() * ROWS), Math.floor(Math.random() * COLS));
      return;
    }
    config[id] = val;
    if (id === 'axis') syncAxisAttr();
  },
  snippet: `// Staggered 3D spring flip with mid-flip Z-lift
const delay = Math.hypot(card.r - originR, card.c - originC) * waveDelay;
setTimeout(() => { card.target = nextAngle; }, delay);
const lift = Math.abs(Math.sin((card.angle * Math.PI) / 180)) * 42;
cardEl.style.transform = \`translateZ(\${lift}px) rotateY(\${card.angle}deg)\`;`,
});
