import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const tetherSvg = document.getElementById('tetherSvg');
const tetherGlow = document.getElementById('tetherGlow');
const tetherPath = document.getElementById('tetherPath');
const anchorDot = document.getElementById('anchorDot');
const tipDot = document.getElementById('tipDot');
const floatingTip = document.getElementById('floatingTip');
const tipTitle = document.getElementById('tipTitle');
const tipMetric = document.getElementById('tipMetric');
const tipDesc = document.getElementById('tipDesc');
const tensionReadout = document.getElementById('tensionReadout');
const nodes = Array.from(document.querySelectorAll('.anchor-node'));

const state = {
  activeNode: null,
  pinned: false,
  pointerX: window.innerWidth * 0.5,
  pointerY: window.innerHeight * 0.5,
  tipX: window.innerWidth * 0.5,
  tipY: window.innerHeight * 0.5,
  tipVx: 0,
  tipVy: 0,
  midX: window.innerWidth * 0.5,
  midY: window.innerHeight * 0.5,
  midVx: 0,
  midVy: 0,
  stiffness: 150,
  sag: 48,
  offset: 34,
};

function getAnchorCenter(node) {
  const r = node.getBoundingClientRect();
  return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
}

function activateNode(node, snapStart = false) {
  state.activeNode = node;
  nodes.forEach((n) => n.classList.toggle('is-active', n === node));
  tipTitle.textContent = node.dataset.title;
  tipMetric.textContent = node.dataset.metric;
  tipDesc.textContent = node.dataset.desc;

  if (snapStart) {
    const c = getAnchorCenter(node);
    state.tipX = c.x + 28;
    state.tipY = c.y - 28;
    state.midX = c.x;
    state.midY = c.y;
    state.tipVx = 0;
    state.tipVy = 0;
    state.midVx = 0;
    state.midVy = 0;
  }

  floatingTip.classList.add('is-visible');
  floatingTip.setAttribute('aria-hidden', 'false');
  tetherSvg.classList.add('is-visible');
}

function clearActive() {
  if (state.pinned) return;
  state.activeNode = null;
  nodes.forEach((n) => n.classList.remove('is-active'));
  floatingTip.classList.remove('is-visible');
  floatingTip.setAttribute('aria-hidden', 'true');
  tetherSvg.classList.remove('is-visible');
}

nodes.forEach((node) => {
  node.addEventListener('pointerenter', () => {
    if (!state.pinned) activateNode(node, !state.activeNode);
  });
  node.addEventListener('click', () => {
    if (state.activeNode === node && state.pinned) {
      state.pinned = false;
      ui.setControlValue('pin', false);
      clearActive();
    } else {
      activateNode(node, !state.activeNode);
    }
  });
  node.addEventListener('focus', () => activateNode(node, !state.activeNode));
});

window.addEventListener('pointermove', (e) => {
  state.pointerX = e.clientX;
  state.pointerY = e.clientY;
});

document.addEventListener('pointerleave', clearActive);

const ui = initKineticDemoUI({
  title: 'Elastic Tooltip Tether',
  controls: [
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 50, max: 320, step: 10, value: 150 },
    { id: 'sag', type: 'range', label: 'Cord Gravity Sag', min: 0, max: 110, step: 5, value: 48, unit: 'px' },
    { id: 'offset', type: 'range', label: 'Cursor Standoff', min: 14, max: 80, step: 2, value: 34, unit: 'px' },
    { id: 'pin', type: 'toggle', label: 'Pin Active Node', value: false },
  ],
  snippet: `// Secondary Spring Control Point for Elastic SVG Tether
const targetMidX = (anchor.x + tip.x) * 0.5;
const targetMidY = (anchor.y + tip.y) * 0.5 + sag;
midVx += ((targetMidX - midX) * 210 - midVx * 11) * dt;
midVy += ((targetMidY - midY) * 210 - midVy * 11) * dt;
midX += midVx * dt;
midY += midVy * dt;
path.setAttribute('d', \`M \${anchor.x} \${anchor.y} Q \${midX} \${midY} \${tip.x} \${tip.y}\`);`,
  onControlChange(id, value) {
    if (id === 'stiffness') state.stiffness = value;
    else if (id === 'sag') state.sag = value;
    else if (id === 'offset') state.offset = value;
    else if (id === 'pin') {
      state.pinned = Boolean(value);
      if (state.pinned && !state.activeNode) activateNode(nodes[0], true);
    }
  },
});

// Start attached to node 1 so the effect is visible immediately
activateNode(nodes[0], true);
state.pointerX = window.innerWidth * 0.5 + 140;
state.pointerY = window.innerHeight * 0.5 - 80;

let lastTime = performance.now();
function tick(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  if (state.activeNode) {
    const anchor = getAnchorCenter(state.activeNode);

    // Keep tooltip within viewport bounds with cursor standoff
    const tipW = floatingTip.offsetWidth || 268;
    const tipH = floatingTip.offsetHeight || 110;
    const rawTargetX = state.pointerX + state.offset;
    const flipX = rawTargetX + tipW > window.innerWidth - 18;
    const targetX = flipX ? state.pointerX - tipW - state.offset : rawTargetX;
    const targetY = Math.max(18, Math.min(window.innerHeight - tipH - 18, state.pointerY - tipH * 0.5));

    // Tooltip 2D spring
    const damp = Math.sqrt(state.stiffness) * 1.45;
    state.tipVx += ((targetX - state.tipX) * state.stiffness - state.tipVx * damp) * dt;
    state.tipVy += ((targetY - state.tipY) * state.stiffness - state.tipVy * damp) * dt;
    state.tipX += state.tipVx * dt;
    state.tipY += state.tipVy * dt;

    // Connection point on nearest side of tooltip
    const tipAnchorX = flipX ? state.tipX + tipW : state.tipX;
    const tipAnchorY = state.tipY + tipH * 0.5;

    // Secondary spring for curved cord midpoint (whip + gravity sag)
    const dist = Math.hypot(tipAnchorX - anchor.x, tipAnchorY - anchor.y);
    const dynamicSag = state.sag * Math.max(0.15, 1 - dist / 650);
    const desiredMidX = (anchor.x + tipAnchorX) * 0.5;
    const desiredMidY = (anchor.y + tipAnchorY) * 0.5 + dynamicSag;

    state.midVx += ((desiredMidX - state.midX) * 200 - state.midVx * 10.5) * dt;
    state.midVy += ((desiredMidY - state.midY) * 200 - state.midVy * 10.5) * dt;
    state.midX += state.midVx * dt;
    state.midY += state.midVy * dt;

    const tilt = Math.max(-5, Math.min(5, state.tipVx * 0.005));
    floatingTip.style.transform = `translate3d(${state.tipX.toFixed(1)}px, ${state.tipY.toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg)`;

    const d = `M ${anchor.x.toFixed(1)} ${anchor.y.toFixed(1)} Q ${state.midX.toFixed(1)} ${state.midY.toFixed(1)} ${tipAnchorX.toFixed(1)} ${tipAnchorY.toFixed(1)}`;
    tetherPath.setAttribute('d', d);
    tetherGlow.setAttribute('d', d);
    const strokeW = Math.max(1.6, 3.2 - dist / 420);
    tetherPath.style.strokeWidth = `${strokeW.toFixed(2)}px`;

    anchorDot.setAttribute('cx', anchor.x.toFixed(1));
    anchorDot.setAttribute('cy', anchor.y.toFixed(1));
    tipDot.setAttribute('cx', tipAnchorX.toFixed(1));
    tipDot.setAttribute('cy', tipAnchorY.toFixed(1));

    tensionReadout.textContent = `${Math.round(dist)} px`;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
