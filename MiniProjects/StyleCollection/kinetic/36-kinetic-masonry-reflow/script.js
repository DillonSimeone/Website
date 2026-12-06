import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const ITEMS = [
  { id: 1, cat: 'motion', color: '#38bdf8', h: 190, title: 'Verlet Ribbon', desc: 'Multi-node distance constraints with directional velocity damping.', meta: '120 Hz' },
  { id: 2, cat: 'shaders', color: '#a855f7', h: 250, title: 'Signed Distance Rim', desc: 'Smooth boolean metaball blending computed per pixel with analytic normals and specular falloff.', meta: 'GLSL' },
  { id: 3, cat: 'audio', color: '#34d399', h: 170, title: 'Sub-Bass Envelope', desc: 'Zero-latency FFT bin tracker driving tactile spring pulses.', meta: '48 kHz' },
  { id: 4, cat: 'hardware', color: '#fbbf24', h: 225, title: 'Linear Resonant Coil', desc: '175 Hz resonant voice-coil actuator tuned for sharp click detents and clean stop braking.', meta: 'PWM' },
  { id: 5, cat: 'motion', color: '#38bdf8', h: 235, title: 'Momentum Scroller', desc: 'Rubber-band boundary clamping paired with exponential deceleration and snap targets.', meta: 'Spring' },
  { id: 6, cat: 'shaders', color: '#a855f7', h: 180, title: 'Chromatic Dispersion', desc: 'Subtle RGB channel split scaled proportionally to drag acceleration.', meta: '2D LUT' },
  { id: 7, cat: 'hardware', color: '#fbbf24', h: 205, title: 'Rotary Detent Ring', desc: 'Hall-effect encoder mapped to virtual magnetic notches with adaptive torque.', meta: 'SPI' },
  { id: 8, cat: 'audio', color: '#34d399', h: 240, title: 'Granular Grain Deck', desc: 'Windowed micro-samples pitched smoothly in response to pointer velocity and scrub depth.', meta: 'DSP' },
  { id: 9, cat: 'motion', color: '#38bdf8', h: 175, title: 'Spring FLIP Matrix', desc: 'Interruptible layout transitions that preserve mid-flight velocity on rapid clicks.', meta: '60+ FPS' },
  { id: 10, cat: 'shaders', color: '#a855f7', h: 215, title: 'Caustic Refraction', desc: 'Animated Voronoi refractions projected onto a dark frosted glass deck.', meta: 'Noise' },
  { id: 11, cat: 'audio', color: '#34d399', h: 195, title: 'Modal Bell Synth', desc: 'Six tuned resonator filters excited by virtual collision impulses.', meta: 'Biquad' },
  { id: 12, cat: 'hardware', color: '#fbbf24', h: 180, title: 'Capacitive Touch Strip', desc: 'Continuous 1D slider sampling pressure centroid at 500 Hz.', meta: 'I2C' },
];

const canvas = document.getElementById('masonryCanvas');
const filterBtns = Array.from(document.querySelectorAll('.filter-btn'));
const shuffleBtn = document.getElementById('shuffleBtn');

const config = {
  stiffness: 200,
  damping: 22,
  columns: 'auto',
};

let activeFilter = 'all';
let order = ITEMS.map((item) => item.id);

const cardMap = new Map();

for (const item of ITEMS) {
  const el = document.createElement('article');
  el.className = 'm-card';
  el.style.height = `${item.h}px`;
  el.innerHTML = `
    <div class="m-card-accent" style="background:${item.color}"></div>
    <div>
      <div class="m-card-cat" style="color:${item.color}">${item.cat}</div>
      <h2>${item.title}</h2>
      <p>${item.desc}</p>
    </div>
    <div class="m-card-foot">
      <span>#${String(item.id).padStart(2, '0')}</span>
      <span>${item.meta}</span>
    </div>
  `;
  canvas.appendChild(el);
  cardMap.set(item.id, {
    item,
    el,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    scale: 1,
    vScale: 0,
    tScale: 1,
    opacity: 1,
    tOpacity: 1,
    visible: true,
    initialized: false,
  });
}

function getColumnCount(width) {
  if (config.columns !== 'auto') return Number(config.columns);
  if (width >= 960) return 4;
  if (width >= 680) return 3;
  if (width >= 440) return 2;
  return 1;
}

function computeLayout(instant = false) {
  const gap = 16;
  const width = canvas.clientWidth || 800;
  const cols = getColumnCount(width);
  const colW = (width - gap * (cols - 1)) / cols;
  const colHeights = new Array(cols).fill(0);

  for (const id of order) {
    const node = cardMap.get(id);
    const match = activeFilter === 'all' || node.item.cat === activeFilter;
    node.visible = match;
    node.el.style.width = `${colW.toFixed(1)}px`;
    node.el.style.pointerEvents = match ? 'auto' : 'none';

    if (match) {
      let minCol = 0;
      for (let c = 1; c < cols; c++) {
        if (colHeights[c] < colHeights[minCol]) minCol = c;
      }
      node.tx = minCol * (colW + gap);
      node.ty = colHeights[minCol];
      node.tScale = 1;
      node.tOpacity = 1;
      colHeights[minCol] += node.item.h + gap;

      if (instant || !node.initialized) {
        node.x = node.tx;
        node.y = node.ty;
        node.scale = 1;
        node.opacity = 1;
        node.initialized = true;
      }
    } else {
      node.tScale = 0.72;
      node.tOpacity = 0;
    }
  }

  const maxH = Math.max(360, ...colHeights);
  canvas.style.height = `${maxH}px`;
}

filterBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    filterBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    activeFilter = btn.dataset.filter;
    computeLayout(false);
  });
});

function shuffleOrder() {
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  computeLayout(false);
}

shuffleBtn.addEventListener('click', shuffleOrder);
window.addEventListener('resize', () => computeLayout(false));

computeLayout(true);

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  for (const node of cardMap.values()) {
    const ax = (node.tx - node.x) * config.stiffness - node.vx * config.damping;
    const ay = (node.ty - node.y) * config.stiffness - node.vy * config.damping;
    node.vx += ax * dt;
    node.vy += ay * dt;
    node.x += node.vx * dt;
    node.y += node.vy * dt;

    const aScale = (node.tScale - node.scale) * (config.stiffness * 1.1) - node.vScale * (config.damping * 0.95);
    node.vScale += aScale * dt;
    node.scale = Math.max(0.2, node.scale + node.vScale * dt);

    node.opacity += (node.tOpacity - node.opacity) * Math.min(1, dt * 12);

    const tilt = Math.max(-5, Math.min(5, node.vx * 0.0045));
    node.el.style.transform = `translate3d(${node.x.toFixed(2)}px, ${node.y.toFixed(2)}px, 0) scale(${node.scale.toFixed(3)}) rotate(${tilt.toFixed(2)}deg)`;
    node.el.style.opacity = node.opacity.toFixed(3);
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Kinetic Masonry Reflow',
  controls: [
    { id: 'stiffness', type: 'range', label: 'Reflow Stiffness', min: 80, max: 400, step: 10, value: config.stiffness },
    { id: 'damping', type: 'range', label: 'Damping', min: 10, max: 36, step: 1, value: config.damping },
    {
      id: 'columns',
      type: 'select',
      label: 'Columns',
      value: config.columns,
      options: [
        { value: 'auto', label: 'Auto Responsive' },
        { value: '2', label: '2 Columns' },
        { value: '3', label: '3 Columns' },
        { value: '4', label: '4 Columns' },
      ],
    },
    { id: 'shuffle', type: 'button', label: 'Shuffle Cards' },
  ],
  onControlChange(id, value) {
    if (id === 'shuffle') {
      shuffleOrder();
    } else {
      config[id] = value;
      if (id === 'columns') computeLayout(false);
    }
  },
  snippet: `// Interruptible spring FLIP per card
const ax = (card.tx - card.x) * stiffness - card.vx * damping;
const ay = (card.ty - card.y) * stiffness - card.vy * damping;
card.vx += ax * dt; card.vy += ay * dt;
card.x += card.vx * dt; card.y += card.vy * dt;
card.el.style.transform = \`translate3d(\${card.x}px, \${card.y}px, 0)\`;`,
});
