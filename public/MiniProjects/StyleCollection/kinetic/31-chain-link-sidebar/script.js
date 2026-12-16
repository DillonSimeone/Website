import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const SECTIONS = [
  {
    num: '01 / 07',
    title: 'Overview',
    lead: 'Grab the top anchor handle and drag it across the canvas. Each navigation item is coupled to its neighbor via a damped spring chain, creating realistic whip propagation and rotational follow-through.',
    heading: 'Coupled Mass-Spring Topology',
    body: 'Every link integrates two restoring forces: a primary tether to the link directly above it and a soft homing spring toward its resting slot. Increasing chain coupling amplifies wave travel down the menu.',
  },
  {
    num: '02 / 07',
    title: 'Kinematics',
    lead: 'Velocity-driven tilt maps lateral momentum into subtle angular deflection around each item pivot pin, giving the sidebar a physical hanging-tag feel.',
    heading: 'Angular Deflection & Drag',
    body: 'Each node computes instantaneous horizontal speed and applies a clamped rotation in degrees. Rapid reversals whip the tail in the opposite direction while damping brings the chain to rest.',
  },
  {
    num: '03 / 07',
    title: 'Telemetry',
    lead: 'Real-time readouts measure anchor displacement, terminal node speed, and peak swing angle on every animation frame.',
    heading: 'Frame-Rate Independent Stepping',
    body: 'Sub-stepped semi-implicit Euler integration with clamped delta time ensures identical spring stiffness across 60 Hz, 120 Hz, and 240 Hz displays without numerical blowup.',
  },
  {
    num: '04 / 07',
    title: 'Surface Mesh',
    lead: 'The live SVG spline threads through the exact transformed coordinates of the anchor and every navigation link.',
    heading: 'Quadratic Spline Continuity',
    body: 'Midpoint quadratic curves join consecutive nodes so the tension spine bends smoothly under high-velocity whips and snaps straight when the sidebar settles.',
  },
  {
    num: '05 / 07',
    title: 'Harmonics',
    lead: 'Lower damping exposes standing waves along the seven-link chain, letting you pluck the handle and watch oscillations ripple downward.',
    heading: 'Phase Lag Cascade',
    body: 'Because force propagates one link per integration step, downstream items naturally lag behind the anchor, producing organic S-curves during circular drags.',
  },
  {
    num: '06 / 07',
    title: 'Pipelines',
    lead: 'Transform-only GPU compositing keeps layout thrash at zero even while every item translates and rotates simultaneously.',
    heading: 'Zero-Reflow Animation Loop',
    body: 'Home coordinates are measured only on mount and viewport resize. During motion, only translate3d and rotate transforms plus the SVG path attribute update.',
  },
  {
    num: '07 / 07',
    title: 'Calibration',
    lead: 'Use the Playground drawer to dial stiffness, damping, and link coupling, or fire a synthetic whip impulse to test transient response.',
    heading: 'Tuning Tactile Feel',
    body: 'High stiffness with moderate damping feels crisp and metallic; lower stiffness with high chain coupling feels fluid and ribbon-like.',
  },
];

const state = {
  stiffness: 190,
  damping: 14,
  coupling: 0.72,
  showSpine: true,
};

const anchorEl = document.getElementById('anchorHandle');
const linkEls = Array.from(document.querySelectorAll('.chain-link'));
const chainPath = document.getElementById('chainPath');
const panelIndex = document.getElementById('panelIndex');
const panelTitle = document.getElementById('panelTitle');
const panelLead = document.getElementById('panelLead');
const panelCard = document.getElementById('panelCard');
const cardHeading = document.getElementById('cardHeading');
const cardBody = document.getElementById('cardBody');
const metricOffset = document.getElementById('metricOffset');
const metricSpeed = document.getElementById('metricSpeed');
const metricAngle = document.getElementById('metricAngle');

// Node 0 is the anchor handle, nodes 1..N are the nav links
const allEls = [anchorEl, ...linkEls];
const nodes = allEls.map((el) => ({
  el,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  angle: 0,
  baseX: 0,
  baseY: 0,
}));

function measureBasePositions() {
  for (const node of nodes) {
    node.el.style.transform = 'translate3d(0px, 0px, 0px)';
  }
  for (const node of nodes) {
    const rect = node.el.getBoundingClientRect();
    node.baseX = rect.left + 24;
    node.baseY = rect.top + rect.height * 0.5;
  }
}

measureBasePositions();
window.addEventListener('resize', measureBasePositions);

let dragging = false;
let activePointerId = null;
let dragStartX = 0;
let dragStartY = 0;
let originOffsetX = 0;
let originOffsetY = 0;
let targetAnchorX = 0;
let targetAnchorY = 0;

anchorEl.addEventListener('pointerdown', (e) => {
  dragging = true;
  activePointerId = e.pointerId;
  anchorEl.setPointerCapture(e.pointerId);
  anchorEl.classList.add('is-dragging');
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  originOffsetX = nodes[0].x;
  originOffsetY = nodes[0].y;
});

anchorEl.addEventListener('pointermove', (e) => {
  if (!dragging || e.pointerId !== activePointerId) return;
  const dx = e.clientX - dragStartX;
  const dy = e.clientY - dragStartY;
  targetAnchorX = Math.max(-60, Math.min(340, originOffsetX + dx));
  targetAnchorY = Math.max(-50, Math.min(260, originOffsetY + dy));
});

function endDrag(e) {
  if (!dragging || e.pointerId !== activePointerId) return;
  dragging = false;
  activePointerId = null;
  anchorEl.classList.remove('is-dragging');
  targetAnchorX = 0;
  targetAnchorY = 0;
}

anchorEl.addEventListener('pointerup', endDrag);
anchorEl.addEventListener('pointercancel', endDrag);

anchorEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    triggerWhipImpulse();
  }
});

linkEls.forEach((btn, idx) => {
  btn.addEventListener('click', () => {
    linkEls.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    const data = SECTIONS[idx];
    panelCard.classList.add('is-switching');
    setTimeout(() => {
      panelIndex.textContent = data.num;
      panelTitle.textContent = data.title;
      panelLead.textContent = data.lead;
      cardHeading.textContent = data.heading;
      cardBody.textContent = data.body;
      panelCard.classList.remove('is-switching');
    }, 110);

    // Small tactile nudge on click
    const node = nodes[idx + 1];
    node.vx += 420;
  });
});

function triggerWhipImpulse() {
  nodes[0].vx += 1350;
  nodes[0].vy += 260;
}

let lastTime = performance.now();

function stepPhysics(dt) {
  const k = state.stiffness;
  const c = state.damping;
  const couple = state.coupling;

  // Anchor node
  const anchor = nodes[0];
  if (dragging) {
    const ax = (targetAnchorX - anchor.x) * 420 - anchor.vx * 28;
    const ay = (targetAnchorY - anchor.y) * 420 - anchor.vy * 28;
    anchor.vx += ax * dt;
    anchor.vy += ay * dt;
  } else {
    const ax = -anchor.x * k - anchor.vx * c;
    const ay = -anchor.y * k - anchor.vy * c;
    anchor.vx += ax * dt;
    anchor.vy += ay * dt;
  }
  anchor.x += anchor.vx * dt;
  anchor.y += anchor.vy * dt;

  // Chained link nodes
  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1];
    const curr = nodes[i];
    const targetX = prev.x * couple;
    const targetY = prev.y * couple;

    const localK = k * (1 - i * 0.045);
    const localC = c * (1 - i * 0.025);

    const ax = (targetX - curr.x) * localK - curr.vx * localC;
    const ay = (targetY - curr.y) * localK - curr.vy * localC;
    curr.vx += ax * dt;
    curr.vy += ay * dt;
    curr.x += curr.vx * dt;
    curr.y += curr.vy * dt;

    const targetAngle = Math.max(-18, Math.min(18, curr.vx * 0.018));
    curr.angle += (targetAngle - curr.angle) * Math.min(1, dt * 16);
  }
}

function render(now) {
  const rawDt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  // 2 substeps for crisp high-stiffness stability
  const substeps = 2;
  const dt = rawDt / substeps;
  for (let s = 0; s < substeps; s++) {
    stepPhysics(dt);
  }

  let maxAngle = 0;
  const pts = [];

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const rot = i === 0 ? Math.max(-10, Math.min(10, n.vx * 0.008)) : n.angle;
    if (Math.abs(rot) > maxAngle) maxAngle = Math.abs(rot);
    n.el.style.transform = `translate3d(${n.x.toFixed(2)}px, ${n.y.toFixed(2)}px, 0px) rotate(${rot.toFixed(2)}deg)`;
    pts.push({ x: n.baseX + n.x, y: n.baseY + n.y });
  }

  if (state.showSpine && pts.length > 1) {
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    chainPath.setAttribute('d', d);
    chainPath.style.opacity = '1';
  } else {
    chainPath.style.opacity = '0';
  }

  const tail = nodes[nodes.length - 1];
  const tailSpeed = Math.hypot(tail.vx, tail.vy);
  metricOffset.textContent = `${Math.round(nodes[0].x)}, ${Math.round(nodes[0].y)} px`;
  metricSpeed.textContent = `${tailSpeed.toFixed(1)} px/s`;
  metricAngle.textContent = `${maxAngle.toFixed(1)} deg`;

  requestAnimationFrame(render);
}

requestAnimationFrame(render);

initKineticDemoUI({
  title: 'Chain-Link Sidebar',
  controls: [
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 80, max: 360, step: 10, value: state.stiffness },
    { id: 'damping', type: 'range', label: 'Damping', min: 4, max: 28, step: 1, value: state.damping },
    { id: 'coupling', type: 'range', label: 'Chain Coupling', min: 0.3, max: 0.96, step: 0.02, value: state.coupling },
    { id: 'showSpine', type: 'toggle', label: 'Show Tension Spine', value: state.showSpine },
    { id: 'whip', type: 'button', label: 'Trigger Whip Impulse' },
  ],
  onControlChange(id, value) {
    if (id === 'whip') {
      triggerWhipImpulse();
    } else {
      state[id] = value;
    }
  },
  snippet: `// Coupled spring-chain step (per frame)
for (let i = 1; i < nodes.length; i++) {
  const prev = nodes[i - 1], curr = nodes[i];
  const ax = (prev.x * coupling - curr.x) * stiffness - curr.vx * damping;
  curr.vx += ax * dt;
  curr.x += curr.vx * dt;
  curr.el.style.transform =
    \`translate3d(\${curr.x}px, \${curr.y}px, 0) rotate(\${curr.vx * 0.018}deg)\`;
}`,
});
