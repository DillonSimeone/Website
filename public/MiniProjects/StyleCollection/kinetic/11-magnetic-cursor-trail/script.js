import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const canvas = document.getElementById('trail-canvas');
const ctx = canvas.getContext('2d');
const buttons = Array.from(document.querySelectorAll('.magnet-btn'));
const statSpeed = document.getElementById('stat-speed');
const statTarget = document.getElementById('stat-target');
const statClick = document.getElementById('stat-click');

const config = {
  stiffness: 0.34,
  damping: 0.62,
  nodeCount: 18,
  magnetRadius: 150,
  magnetStrength: 0.36,
  ribbonStyle: 'liquid',
  showFields: false,
};

let width = window.innerWidth;
let height = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

const pointer = {
  x: width * 0.5,
  y: height * 0.45,
  prevX: width * 0.5,
  prevY: height * 0.45,
  speed: 0,
  active: false,
};

const ripples = [];
let nodes = [];

function buildNodes(count) {
  const prevHead = nodes[0] || { x: pointer.x, y: pointer.y };
  nodes = Array.from({ length: count }, () => ({
    x: prevHead.x,
    y: prevHead.y,
    vx: 0,
    vy: 0,
  }));
}

const magnetStates = buttons.map((el) => ({
  el,
  inner: el.querySelector('.magnet-inner'),
  label: el.dataset.label || el.textContent.trim(),
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  ix: 0,
  iy: 0,
  ivx: 0,
  ivy: 0,
  active: false,
}));

function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function updateFieldSizes() {
  const size = `${config.magnetRadius * 2}px`;
  for (const state of magnetStates) {
    state.el.style.setProperty('--field-size', size);
  }
}

window.addEventListener('resize', resize);
window.addEventListener('pointermove', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
});

window.addEventListener('pointerdown', (e) => {
  ripples.push({
    x: e.clientX,
    y: e.clientY,
    r: 6,
    alpha: 0.85,
  });
});

for (const state of magnetStates) {
  state.el.addEventListener('click', (e) => {
    const rect = state.el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    state.vy += 12;
    state.ivy += 18;
    ripples.push({ x: e.clientX || cx, y: e.clientY || cy, r: 10, alpha: 1 });
    statClick.textContent = `${state.label} engaged`;
  });
}

function stepPhysics() {
  const dxPtr = pointer.x - pointer.prevX;
  const dyPtr = pointer.y - pointer.prevY;
  const instSpeed = Math.hypot(dxPtr, dyPtr) * 60;
  pointer.speed += (instSpeed - pointer.speed) * 0.16;
  pointer.prevX = pointer.x;
  pointer.prevY = pointer.y;

  let activeTarget = null;
  let headTargetX = pointer.x;
  let headTargetY = pointer.y;

  for (const state of magnetStates) {
    const rect = state.el.getBoundingClientRect();
    // Compensate for current translation so field center stays anchored
    const restCx = rect.left + rect.width * 0.5 - state.x;
    const restCy = rect.top + rect.height * 0.5 - state.y;
    const dx = pointer.x - restCx;
    const dy = pointer.y - restCy;
    const dist = Math.hypot(dx, dy);

    let tx = 0;
    let ty = 0;
    let itx = 0;
    let ity = 0;

    if (pointer.active && dist < config.magnetRadius) {
      const pull = (1 - dist / config.magnetRadius) * config.magnetStrength;
      tx = dx * pull;
      ty = dy * pull;
      itx = dx * pull * 0.55;
      ity = dy * pull * 0.55;
      state.active = true;
      activeTarget = state;

      // Subtle magnetic pull on cursor ribbon head toward button center
      headTargetX = pointer.x - dx * 0.14 * (1 - dist / config.magnetRadius);
      headTargetY = pointer.y - dy * 0.14 * (1 - dist / config.magnetRadius);

      const gx = ((pointer.x - rect.left) / Math.max(rect.width, 1)) * 100;
      const gy = ((pointer.y - rect.top) / Math.max(rect.height, 1)) * 100;
      state.el.style.setProperty('--gx', `${gx.toFixed(1)}%`);
      state.el.style.setProperty('--gy', `${gy.toFixed(1)}%`);
    } else {
      state.active = false;
    }

    state.el.classList.toggle('is-active', state.active);

    const k = 0.18;
    const damp = 0.72;
    state.vx = (state.vx + (tx - state.x) * k) * damp;
    state.vy = (state.vy + (ty - state.y) * k) * damp;
    state.x += state.vx;
    state.y += state.vy;

    state.ivx = (state.ivx + (itx - state.ix) * 0.22) * 0.68;
    state.ivy = (state.ivy + (ity - state.iy) * 0.22) * 0.68;
    state.ix += state.ivx;
    state.iy += state.ivy;

    state.el.style.transform = `translate3d(${state.x.toFixed(2)}px, ${state.y.toFixed(2)}px, 0)`;
    state.inner.style.transform = `translate3d(${state.ix.toFixed(2)}px, ${state.iy.toFixed(2)}px, 0)`;
  }

  // Update spring-chained cursor trail nodes
  if (nodes.length > 0) {
    const head = nodes[0];
    head.vx = (head.vx + (headTargetX - head.x) * config.stiffness) * config.damping;
    head.vy = (head.vy + (headTargetY - head.y) * config.stiffness) * config.damping;
    head.x += head.vx;
    head.y += head.vy;

    for (let i = 1; i < nodes.length; i++) {
      const prev = nodes[i - 1];
      const curr = nodes[i];
      const chainK = Math.min(0.65, config.stiffness + 0.12);
      curr.vx = (curr.vx + (prev.x - curr.x) * chainK) * config.damping;
      curr.vy = (curr.vy + (prev.y - curr.y) * chainK) * config.damping;
      curr.x += curr.vx;
      curr.y += curr.vy;
    }
  }

  statSpeed.textContent = `${Math.round(pointer.speed)} px/s`;
  statTarget.textContent = activeTarget ? activeTarget.label : 'None';
}

function drawRibbon() {
  ctx.clearRect(0, 0, width, height);

  // Ripples
  for (let i = ripples.length - 1; i >= 0; i--) {
    const rp = ripples[i];
    rp.r += 4.2;
    rp.alpha *= 0.92;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(56, 189, 248, ${rp.alpha.toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    if (rp.alpha < 0.02) ripples.splice(i, 1);
  }

  if (nodes.length < 2) return;

  const speedBoost = Math.min(1, pointer.speed / 1600);
  const maxWidth = config.ribbonStyle === 'ink' ? 18 : 13 + speedBoost * 8;

  for (let i = 0; i < nodes.length - 1; i++) {
    const p0 = nodes[i];
    const p1 = nodes[i + 1];
    const t = 1 - i / (nodes.length - 1);
    const segWidth = Math.max(1.2, maxWidth * t * t);

    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    if (i < nodes.length - 2) {
      const p2 = nodes[i + 2];
      const midX = (p1.x + p2.x) * 0.5;
      const midY = (p1.y + p2.y) * 0.5;
      ctx.quadraticCurveTo(p1.x, p1.y, midX, midY);
    } else {
      ctx.lineTo(p1.x, p1.y);
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = segWidth;

    if (config.ribbonStyle === 'neon') {
      const hue = 192 + (1 - t) * 90;
      ctx.strokeStyle = `hsla(${hue}, 95%, 64%, ${(t * 0.9).toFixed(3)})`;
      ctx.shadowColor = `hsla(${hue}, 95%, 60%, 0.55)`;
      ctx.shadowBlur = 12 * t;
    } else if (config.ribbonStyle === 'ink') {
      ctx.strokeStyle = `rgba(226, 232, 240, ${(t * 0.85).toFixed(3)})`;
      ctx.shadowBlur = 0;
    } else {
      const hue = 198 + (1 - t) * 44;
      ctx.strokeStyle = `hsla(${hue}, 90%, 62%, ${(t * 0.78).toFixed(3)})`;
      ctx.shadowColor = 'rgba(56, 189, 248, 0.35)';
      ctx.shadowBlur = 8 * t;
    }

    ctx.stroke();
  }

  // Head reticle
  const head = nodes[0];
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(head.x, head.y, 4.5 + speedBoost * 2, 0, Math.PI * 2);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
}

function tick() {
  stepPhysics();
  drawRibbon();
  requestAnimationFrame(tick);
}

resize();
buildNodes(config.nodeCount);
updateFieldSizes();
requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Magnetic Cursor Trail',
  controls: [
    { id: 'stiffness', label: 'Spring Stiffness', type: 'range', min: 0.1, max: 0.6, step: 0.02, value: config.stiffness },
    { id: 'damping', label: 'Spring Damping', type: 'range', min: 0.4, max: 0.85, step: 0.01, value: config.damping },
    { id: 'nodeCount', label: 'Ribbon Nodes', type: 'range', min: 8, max: 32, step: 1, value: config.nodeCount },
    { id: 'magnetRadius', label: 'Magnet Radius', type: 'range', min: 70, max: 240, step: 10, unit: 'px', value: config.magnetRadius },
    {
      id: 'ribbonStyle',
      label: 'Ribbon Style',
      type: 'select',
      value: config.ribbonStyle,
      options: [
        { value: 'liquid', label: 'Liquid Cyan' },
        { value: 'neon', label: 'Neon Spectrum' },
        { value: 'ink', label: 'Chalk Ink' },
      ],
    },
    { id: 'showFields', label: 'Show Magnet Fields', type: 'toggle', value: config.showFields },
  ],
  onControlChange(id, val) {
    if (id === 'nodeCount') {
      config.nodeCount = Math.round(val);
      buildNodes(config.nodeCount);
    } else if (id === 'magnetRadius') {
      config.magnetRadius = val;
      updateFieldSizes();
    } else if (id === 'showFields') {
      config.showFields = val;
      document.body.classList.toggle('show-fields', val);
    } else {
      config[id] = val;
    }
  },
  snippet: `// Spring-chained trail + magnetic button pull
const pull = Math.max(0, 1 - dist / radius) * strength;
btn.vx = (btn.vx + (dx * pull - btn.x) * 0.18) * 0.72;
btn.x += btn.vx;
el.style.transform = \`translate3d(\${btn.x}px, \${btn.y}px, 0)\`;`,
});
