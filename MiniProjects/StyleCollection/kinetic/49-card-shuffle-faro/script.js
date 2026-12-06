import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const deckStage = document.getElementById('deckStage');
const orderReadout = document.getElementById('orderReadout');
const shuffleCountEl = document.getElementById('shuffleCount');
const phaseReadout = document.getElementById('phaseReadout');
const shuffleBtn = document.getElementById('shuffleBtn');
const resetBtn = document.getElementById('resetBtn');

const CARD_DEFS = [
  { id: '01', suit: 'SPRING', title: 'Harmonic Core', desc: 'Underdamped second-order integrator for tactile snaps.', accent: '#38bdf8' },
  { id: '02', suit: 'INERTIA', title: 'Momentum Glide', desc: 'Exponential decay curve preserving gesture velocity.', accent: '#a855f7' },
  { id: '03', suit: 'DETENT', title: 'Magnetic Notch', desc: 'Local potential well locking dials to major ticks.', accent: '#34d399' },
  { id: '04', suit: 'TETHER', title: 'Elastic Cord', desc: 'Secondary midpoint mass with live Bezier tension.', accent: '#f472b6' },
  { id: '05', suit: 'ORBIT', title: 'Gravity Well', desc: 'Tangential steering vector capturing active views.', accent: '#fb923c' },
  { id: '06', suit: 'PLEAT', title: 'Z-Fold Plane', desc: 'Hinged 3D accordion strips with angle shading.', accent: '#facc15' },
  { id: '07', suit: 'PRISM', title: 'Quad Viewport', desc: 'Four orthogonal hero faces on one CSS cube.', accent: '#2dd4bf' },
  { id: '08', suit: 'SWARM', title: 'Boid Flocking', desc: 'Cohesion, alignment, and separation at 60 FPS.', accent: '#fb7185' },
];

const state = {
  cards: [],
  order: [], // array of card objects in current deck order (0 = bottom, 7 = top)
  fanSpread: 44,
  speed: 1.0,
  faroType: 'out',
  shuffles: 0,
  animating: false,
  hoveredCard: null,
  phase: 'Fanned',
};

function createDeck() {
  deckStage.innerHTML = '';
  state.cards = CARD_DEFS.map((def, idx) => {
    const el = document.createElement('article');
    el.className = 'faro-card';
    el.style.setProperty('--card-accent', def.accent);
    el.innerHTML = `
      <div class="card-top">
        <span class="card-num">${def.id}</span>
        <span class="card-suit">${def.suit}</span>
      </div>
      <div class="card-mid">
        <h2>${def.title}</h2>
        <p>${def.desc}</p>
      </div>
      <div class="card-foot">
        <span>FARO DECK</span>
        <span>SLOT #${def.id}</span>
      </div>
    `;

    const card = {
      ...def,
      el,
      x: 0, y: 0, rot: 0, scale: 1, z: idx,
      tx: 0, ty: 0, trot: 0, tscale: 1,
      vx: 0, vy: 0, vrot: 0, vscale: 0,
    };

    el.addEventListener('pointerenter', () => {
      if (!state.animating) state.hoveredCard = card;
    });
    el.addEventListener('pointerleave', () => {
      if (state.hoveredCard === card) state.hoveredCard = null;
    });

    deckStage.appendChild(el);
    return card;
  });

  state.order = [...state.cards];
  applyFanTargets();
  updateStatus();
}

function applyFanTargets() {
  const n = state.order.length;
  const mid = (n - 1) / 2;
  const spread = state.fanSpread;
  const stepAngle = spread / Math.max(1, n - 1);

  state.order.forEach((card, i) => {
    const offset = i - mid;
    const isHover = !state.animating && state.hoveredCard === card;
    card.tx = offset * 44;
    card.ty = Math.abs(offset) * Math.abs(offset) * 5.2 - (isHover ? 34 : 0);
    card.trot = offset * stepAngle;
    card.tscale = isHover ? 1.06 : 1;
    card.z = i + (isHover ? 20 : 1);
  });
}

function updateStatus() {
  orderReadout.textContent = state.order.map((c) => c.id).join(' ');
  shuffleCountEl.textContent = String(state.shuffles);
  phaseReadout.textContent = state.phase;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms / state.speed));
}

async function runFaroShuffle() {
  if (state.animating) return;
  state.animating = true;
  state.hoveredCard = null;

  // Phase 1: Gather into tight packet
  state.phase = 'Gather';
  updateStatus();
  state.order.forEach((c, i) => {
    c.tx = 0;
    c.ty = -i * 1.4;
    c.trot = 0;
    c.tscale = 0.98;
    c.z = i + 1;
  });
  await wait(340);

  // Phase 2: Cleanly split into left & right halves
  state.phase = 'Split';
  updateStatus();
  const half = state.order.length / 2;
  const leftHalf = state.order.slice(0, half);
  const rightHalf = state.order.slice(half);

  leftHalf.forEach((c, i) => {
    c.tx = -138;
    c.ty = -i * 2.2;
    c.trot = -7;
    c.tscale = 0.98;
  });
  rightHalf.forEach((c, i) => {
    c.tx = 138;
    c.ty = -i * 2.2;
    c.trot = 7;
    c.tscale = 0.98;
  });
  await wait(380);

  // Phase 3: Interleave one-by-one (Faro Riffle)
  state.phase = 'Riffle Interleave';
  updateStatus();
  const interleaved = [];
  for (let i = 0; i < half; i++) {
    if (state.faroType === 'out') {
      interleaved.push(leftHalf[i], rightHalf[i]);
    } else {
      interleaved.push(rightHalf[i], leftHalf[i]);
    }
  }

  for (let i = 0; i < interleaved.length; i++) {
    const c = interleaved[i];
    c.z = i + 1;
    c.tx = 0;
    c.ty = -26 - i * 2.4; // slight bridge lift
    c.trot = (i % 2 === 0 ? -1 : 1) * 1.5;
    c.tscale = 1;
    await wait(70);
  }
  await wait(240);

  // Phase 4: Settle bridge & re-deal fan
  state.order = interleaved;
  state.shuffles++;
  state.phase = 'Deal Fan';
  updateStatus();
  state.animating = false;
  applyFanTargets();

  await wait(320);
  state.phase = 'Fanned';
  updateStatus();
}

function resetDeck() {
  if (state.animating) return;
  state.order = [...state.cards];
  state.shuffles = 0;
  state.phase = 'Fanned';
  applyFanTargets();
  updateStatus();
}

deckStage.addEventListener('click', runFaroShuffle);
shuffleBtn.addEventListener('click', runFaroShuffle);
resetBtn.addEventListener('click', resetDeck);

initKineticDemoUI({
  title: 'Card Shuffle Faro',
  controls: [
    { id: 'fanSpread', type: 'range', label: 'Fan Arc', min: 16, max: 76, step: 2, value: 44, unit: 'deg' },
    { id: 'speed', type: 'range', label: 'Riffle Speed', min: 0.5, max: 2.0, step: 0.1, value: 1.0, unit: 'x' },
    {
      id: 'faroType',
      type: 'select',
      label: 'Faro Mode',
      value: 'out',
      options: [
        { value: 'out', label: 'Out-Faro (Ends Fixed)' },
        { value: 'in', label: 'In-Faro (Ends Shift)' },
      ],
    },
    { id: 'shuffle', type: 'button', label: 'Run Faro Shuffle' },
  ],
  snippet: `// Perfect Out-Faro Permutation
const half = deck.length / 2;
const left = deck.slice(0, half);
const right = deck.slice(half);
const shuffled = [];
for (let i = 0; i < half; i++) {
  shuffled.push(left[i], right[i]);
}`,
  onControlChange(id, value) {
    if (id === 'fanSpread') {
      state.fanSpread = value;
      if (!state.animating) applyFanTargets();
    } else if (id === 'speed') {
      state.speed = value;
    } else if (id === 'faroType') {
      state.faroType = value;
    } else if (id === 'shuffle') {
      runFaroShuffle();
    }
  },
});

createDeck();

let lastTime = performance.now();
function tick(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  if (!state.animating) {
    applyFanTargets();
  }

  const k = 180;
  const d = 17;

  for (const c of state.cards) {
    c.vx += ((c.tx - c.x) * k - c.vx * d) * dt;
    c.vy += ((c.ty - c.y) * k - c.vy * d) * dt;
    c.vrot += ((c.trot - c.rot) * k - c.vrot * d) * dt;
    c.vscale += ((c.tscale - c.scale) * k - c.vscale * d) * dt;

    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.rot += c.vrot * dt;
    c.scale += c.vscale * dt;

    c.el.style.zIndex = String(c.z);
    c.el.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0) rotate(${c.rot.toFixed(2)}deg) scale(${c.scale.toFixed(3)})`;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
