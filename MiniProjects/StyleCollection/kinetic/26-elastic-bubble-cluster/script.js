import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const TOPICS = [
  { name: 'Spatial Audio', detail: '3D HRTF soundfields that react to listener orientation.', bg: 'radial-gradient(circle at 30% 25%, #38bdf8, #0369a1)', glow: 'rgba(56,189,248,0.4)' },
  { name: 'Haptics', detail: 'Tactile micro-pulses synced to spring collision events.', bg: 'radial-gradient(circle at 30% 25%, #fb7185, #be123c)', glow: 'rgba(251,113,133,0.4)' },
  { name: 'Shaders', detail: 'Real-time fragment fields for glass, caustics, and grain.', bg: 'radial-gradient(circle at 30% 25%, #a78bfa, #5b21b6)', glow: 'rgba(167,139,250,0.4)' },
  { name: 'Kinematics', detail: 'Inverse solver chains for fluid articulated interfaces.', bg: 'radial-gradient(circle at 30% 25%, #34d399, #047857)', glow: 'rgba(52,211,153,0.4)' },
  { name: 'Optics', detail: 'Refractive depth layering and specular rim highlights.', bg: 'radial-gradient(circle at 30% 25%, #fbbf24, #b45309)', glow: 'rgba(251,191,36,0.4)' },
  { name: 'Typography', detail: 'Variable axes modulated continuously by velocity.', bg: 'radial-gradient(circle at 30% 25%, #f472b6, #9d174d)', glow: 'rgba(244,114,182,0.4)' },
  { name: 'Gestures', detail: 'Velocity-aware flicks, pinches, and magnetic detents.', bg: 'radial-gradient(circle at 30% 25%, #2dd4bf, #0f766e)', glow: 'rgba(45,212,191,0.4)' },
  { name: 'Lighting', detail: 'Dynamic directional falloff across elevated surfaces.', bg: 'radial-gradient(circle at 30% 25%, #60a5fa, #1d4ed8)', glow: 'rgba(96,165,250,0.4)' },
  { name: 'Acoustics', detail: 'Harmonic resonance curves for subtle UI feedback.', bg: 'radial-gradient(circle at 30% 25%, #c084fc, #6b21a8)', glow: 'rgba(192,132,252,0.4)' },
];

const state = {
  baseRadius: 52,
  activeRadius: 102,
  gravity: 3.4,
  repulsion: 0.65,
  padding: 10,
  multiSelect: false,
};

const arena = document.getElementById('bubbleArena');
const summaryEl = document.getElementById('selectionSummary');

const nodes = TOPICS.map((topic, i) => {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'bubble';
  el.style.background = topic.bg;
  el.style.setProperty('--glow', topic.glow);
  el.innerHTML = `<span class="bubble-label">${topic.name}</span><span class="bubble-detail">${topic.detail}</span>`;
  arena.appendChild(el);

  const angle = (i / TOPICS.length) * Math.PI * 2;
  return {
    id: i,
    topic,
    el,
    active: i === 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    r: i === 0 ? state.activeRadius : state.baseRadius,
    vr: 0,
    initAngle: angle,
  };
});

function seedPositions() {
  const rect = arena.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  for (const n of nodes) {
    const dist = n.active ? 0 : 140 + (n.id % 3) * 30;
    n.x = cx + Math.cos(n.initAngle) * dist;
    n.y = cy + Math.sin(n.initAngle) * dist;
    n.vx = 0;
    n.vy = 0;
  }
}

function updateSummary() {
  const activeNames = nodes.filter((n) => n.active).map((n) => n.topic.name);
  summaryEl.textContent = activeNames.length
    ? `Active selection: ${activeNames.join(', ')}`
    : 'No bubble selected: click any sphere to inflate';
}

function syncActiveClasses() {
  for (const n of nodes) {
    n.el.classList.toggle('is-active', n.active);
    n.el.setAttribute('aria-pressed', String(n.active));
  }
  updateSummary();
}

// Drag & click interaction
let dragged = null;
let dragStartX = 0;
let dragStartY = 0;
let dragMoved = 0;
let lastPtrX = 0;
let lastPtrY = 0;

for (const node of nodes) {
  node.el.addEventListener('pointerdown', (e) => {
    dragged = node;
    dragMoved = 0;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    node.el.setPointerCapture(e.pointerId);
  });

  node.el.addEventListener('pointermove', (e) => {
    if (dragged !== node) return;
    const dx = e.clientX - lastPtrX;
    const dy = e.clientY - lastPtrY;
    dragMoved += Math.hypot(dx, dy);
    node.x += dx;
    node.y += dy;
    node.vx = dx * 18;
    node.vy = dy * 18;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
  });

  const finishPointer = (e) => {
    if (dragged !== node) return;
    if (node.el.hasPointerCapture(e.pointerId)) {
      node.el.releasePointerCapture(e.pointerId);
    }
    dragged = null;

    if (dragMoved < 8) {
      if (state.multiSelect) {
        node.active = !node.active;
      } else {
        const wasActive = node.active;
        for (const n of nodes) n.active = false;
        node.active = !wasActive;
      }
      syncActiveClasses();
    }
  };

  node.el.addEventListener('pointerup', finishPointer);
  node.el.addEventListener('pointercancel', finishPointer);
}

seedPositions();
syncActiveClasses();

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.03, (now - lastTime) / 1000);
  lastTime = now;

  const rect = arena.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;

  // 1. Radius spring & center gravity
  for (const n of nodes) {
    const targetR = n.active ? state.activeRadius : state.baseRadius;
    const rAcc = (targetR - n.r) * 190 - n.vr * 16;
    n.vr += rAcc * dt;
    n.r = Math.max(30, n.r + n.vr * dt);

    if (dragged !== n) {
      const pull = n.active ? state.gravity * 1.45 : state.gravity;
      n.vx += (cx - n.x) * pull * dt;
      n.vy += (cy - n.y) * pull * dt;

      // Damping
      const damp = Math.pow(0.88, dt * 60);
      n.vx *= damp;
      n.vy *= damp;

      n.x += n.vx * dt;
      n.y += n.vy * dt;
    }
  }

  // 2. Iterative circle-packing collision solver
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        const minDist = a.r + b.r + state.padding;

        if (dist < minDist) {
          if (dist < 0.01) {
            dx = 1;
            dy = 0;
            dist = 1;
          }
          const overlap = (minDist - dist) * state.repulsion;
          const nx = dx / dist;
          const ny = dy / dist;

          const aShare = dragged === a ? 0 : dragged === b ? 1 : 0.5;
          const bShare = 1 - aShare;

          a.x -= nx * overlap * aShare;
          a.y -= ny * overlap * aShare;
          b.x += nx * overlap * bShare;
          b.y += ny * overlap * bShare;

          // Subtle velocity impulse for elastic feel
          a.vx -= nx * overlap * 3.5 * aShare;
          a.vy -= ny * overlap * 3.5 * aShare;
          b.vx += nx * overlap * 3.5 * bShare;
          b.vy += ny * overlap * 3.5 * bShare;
        }
      }
    }
  }

  // 3. Keep within arena bounds and render
  for (const n of nodes) {
    const pad = n.r + 8;
    if (n.x < pad) {
      n.x = pad;
      n.vx *= -0.4;
    } else if (n.x > rect.width - pad) {
      n.x = rect.width - pad;
      n.vx *= -0.4;
    }
    if (n.y < pad) {
      n.y = pad;
      n.vy *= -0.4;
    } else if (n.y > rect.height - pad) {
      n.y = rect.height - pad;
      n.vy *= -0.4;
    }

    const d = n.r * 2;
    n.el.style.width = `${d.toFixed(1)}px`;
    n.el.style.height = `${d.toFixed(1)}px`;
    n.el.style.transform = `translate3d(${(n.x - n.r).toFixed(1)}px, ${(n.y - n.r).toFixed(1)}px, 0)`;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Elastic Bubble Cluster',
  controls: [
    { id: 'activeRadius', type: 'range', label: 'Inflated Radius', min: 76, max: 132, step: 2, value: state.activeRadius, unit: 'px' },
    { id: 'gravity', type: 'range', label: 'Cluster Gravity', min: 1.0, max: 7.0, step: 0.2, value: state.gravity },
    { id: 'padding', type: 'range', label: 'Bubble Gap', min: 2, max: 24, step: 1, value: state.padding, unit: 'px' },
    { id: 'multiSelect', type: 'toggle', label: 'Multi-Select Mode', value: state.multiSelect },
    { id: 'shuffle', type: 'button', label: 'Scatter & Re-Pack' },
  ],
  onControlChange(id, value) {
    if (id === 'activeRadius') state.activeRadius = value;
    if (id === 'gravity') state.gravity = value;
    if (id === 'padding') state.padding = value;
    if (id === 'multiSelect') state.multiSelect = value;
    if (id === 'shuffle') {
      for (const n of nodes) {
        const a = Math.random() * Math.PI * 2;
        const speed = 380 + Math.random() * 420;
        n.vx += Math.cos(a) * speed;
        n.vy += Math.sin(a) * speed;
      }
    }
  },
  snippet: `// Pairwise circle-packing repulsion with radius spring
const overlap = (a.r + b.r + gap - dist) * 0.65;
if (overlap > 0) {
  a.x -= (dx / dist) * overlap * 0.5;
  b.x += (dx / dist) * overlap * 0.5;
}`,
});
