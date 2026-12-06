import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const COLS = 5;
const ROWS = 4;
const LABELS = [
  'Node A1', 'Wave B1', 'Pulse C1', 'Flux D1', 'Echo E1',
  'Mesh A2', 'Harmonic', 'Tension', 'Vector', 'Drift E2',
  'Phase A3', 'Spring', 'Resonate', 'Lattice', 'Crest E3',
  'Shear A4', 'Ripple', 'Trough', 'Damped', 'Anchor E4',
];

const gridEl = document.getElementById('lattice-grid');

const config = {
  tension: 0.085,
  damping: 0.915,
  spread: 0.24,
  impulse: 52,
  hoverWake: true,
};

const nodes = [];

for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const idx = r * COLS + c;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lattice-card';
    btn.innerHTML = `
      <span class="lattice-coord">R${r + 1}:C${c + 1}</span>
      <span class="lattice-label">${LABELS[idx]}</span>
      <span class="lattice-bar"><span class="lattice-bar-fill"></span></span>
    `;

    const node = {
      r,
      c,
      el: btn,
      fill: btn.querySelector('.lattice-bar-fill'),
      z: 0,
      vz: 0,
    };

    btn.addEventListener('pointerdown', () => {
      triggerWave(r, c, -config.impulse);
    });

    btn.addEventListener('pointerenter', () => {
      if (config.hoverWake) {
        node.vz -= config.impulse * 0.28;
      }
    });

    gridEl.appendChild(btn);
    nodes.push(node);
  }
}

function getNode(r, c) {
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
  return nodes[r * COLS + c];
}

function triggerWave(r, c, strength) {
  const center = getNode(r, c);
  if (!center) return;
  center.vz += strength;
  const neighbors = [
    getNode(r - 1, c),
    getNode(r + 1, c),
    getNode(r, c - 1),
    getNode(r, c + 1),
  ];
  for (const nb of neighbors) {
    if (nb) nb.vz += strength * 0.22;
  }
}

function stepLattice() {
  // 1. Compute spring force back to z=0 plus 4-neighbor wave coupling
  const acc = new Float32Array(nodes.length);

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    let force = -n.z * config.tension;

    const up = getNode(n.r - 1, n.c);
    const down = getNode(n.r + 1, n.c);
    const left = getNode(n.r, n.c - 1);
    const right = getNode(n.r, n.c + 1);

    let neighborDiff = 0;
    if (up) neighborDiff += up.z - n.z;
    if (down) neighborDiff += down.z - n.z;
    if (left) neighborDiff += left.z - n.z;
    if (right) neighborDiff += right.z - n.z;

    force += neighborDiff * config.spread;
    acc[i] = force;
  }

  // 2. Integrate velocity and position
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    n.vz = (n.vz + acc[i]) * config.damping;
    n.z += n.vz;
  }

  // 3. Apply 3D transform and surface lighting from height gradient
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const leftZ = getNode(n.r, n.c - 1)?.z ?? n.z;
    const rightZ = getNode(n.r, n.c + 1)?.z ?? n.z;
    const upZ = getNode(n.r - 1, n.c)?.z ?? n.z;
    const downZ = getNode(n.r + 1, n.c)?.z ?? n.z;

    const tiltY = Math.max(-22, Math.min(22, (rightZ - leftZ) * 0.45));
    const tiltX = Math.max(-22, Math.min(22, (upZ - downZ) * 0.45));
    const scale = 1 + Math.max(-0.1, Math.min(0.14, n.z * 0.0022));
    const energy = Math.min(1, Math.abs(n.z) / 38);

    n.el.style.transform = `translate3d(0, ${(-n.z * 0.35).toFixed(2)}px, ${(n.z * 0.9).toFixed(2)}px) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
    n.el.style.borderColor = `rgba(34, 211, 238, ${(0.18 + energy * 0.72).toFixed(3)})`;
    n.el.style.boxShadow = `0 ${(14 + n.z * 0.25).toFixed(1)}px ${(26 + energy * 18).toFixed(1)}px rgba(0, 0, 0, 0.42), 0 0 ${(energy * 26).toFixed(1)}px rgba(34, 211, 238, ${(energy * 0.28).toFixed(3)})`;

    const barPct = Math.max(12, Math.min(100, 35 + n.z * 1.4));
    n.fill.style.width = `${barPct.toFixed(1)}%`;
  }

  requestAnimationFrame(stepLattice);
}

setTimeout(() => triggerWave(1, 2, -config.impulse), 220);
requestAnimationFrame(stepLattice);

initKineticDemoUI({
  title: 'Elastic Grid Ripple',
  controls: [
    { id: 'tension', label: 'Spring Tension', type: 'range', min: 0.03, max: 0.2, step: 0.005, value: config.tension },
    { id: 'damping', label: 'Wave Damping', type: 'range', min: 0.82, max: 0.97, step: 0.005, value: config.damping },
    { id: 'spread', label: 'Neighbor Coupling', type: 'range', min: 0.06, max: 0.42, step: 0.02, value: config.spread },
    { id: 'hoverWake', label: 'Hover Wake', type: 'toggle', value: config.hoverWake },
    { id: 'pulseCenter', label: 'Drop Center Wave', type: 'button' },
  ],
  onControlChange(id, val) {
    if (id === 'pulseCenter') {
      triggerWave(1, 2, -config.impulse * 1.15);
      return;
    }
    config[id] = val;
  },
  snippet: `// 2D spring lattice wave propagation
const neighborDiff = (up.z + down.z + left.z + right.z) - 4 * node.z;
const force = -node.z * tension + neighborDiff * spread;
node.vz = (node.vz + force) * damping;
node.z += node.vz;`,
});
