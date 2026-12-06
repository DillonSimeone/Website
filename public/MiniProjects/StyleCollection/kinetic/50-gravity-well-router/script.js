import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const canvas = document.getElementById('gravityCanvas');
const ctx = canvas.getContext('2d');
const nodes = Array.from(document.querySelectorAll('.well-node'));
const workspaceCard = document.getElementById('workspaceCard');
const wsRoute = document.getElementById('wsRoute');
const wsState = document.getElementById('wsState');
const wsTitle = document.getElementById('wsTitle');
const wsDesc = document.getElementById('wsDesc');
const wsStatA = document.getElementById('wsStatA');
const wsLabelA = document.getElementById('wsLabelA');
const wsStatB = document.getElementById('wsStatB');
const wsLabelB = document.getElementById('wsLabelB');

const ROUTES = {
  command: {
    path: '/command',
    title: 'Command Deck',
    desc: 'Click any spatial destination node to collapse the spacetime grid around it and pull this workspace into orbit.',
    statA: '99.94%', labelA: 'Stability',
    statB: '14.2 ms', labelB: 'Orbital Lag',
    hue: 198,
  },
  telemetry: {
    path: '/telemetry',
    title: 'Telemetry Stream',
    desc: 'Live gravitational potential warps every grid vertex radially toward the active route coordinates.',
    statA: '12.8 k/s', labelA: 'Samples',
    statB: '0.01%', labelB: 'Packet Loss',
    hue: 270,
  },
  reactor: {
    path: '/reactor',
    title: 'Core Reactor',
    desc: 'Central mass hub balancing angular momentum when switching between outer constellation sectors.',
    statA: '4.82 GW', labelA: 'Output',
    statB: '620 K', labelB: 'Core Temp',
    hue: 32,
  },
  optics: {
    path: '/optics',
    title: 'Optical Array',
    desc: 'Switch between docked orbital capture and continuous circular orbit inside the playground drawer.',
    statA: '532 nm', labelA: 'Wavelength',
    statB: '1.04 arc', labelB: 'Focus Lock',
    hue: 162,
  },
  archive: {
    path: '/archive',
    title: 'Deep Archive',
    desc: 'Historical snapshots stored in cold orbital rings with zero-cut spatial route transitions.',
    statA: '1.42 PB', labelA: 'Stored',
    statB: '48 Nodes', labelB: 'Replicas',
    hue: 336,
  },
};

const state = {
  activeRoute: 'command',
  wellX: window.innerWidth * 0.2,
  wellY: window.innerHeight * 0.26,
  targetWellX: window.innerWidth * 0.2,
  targetWellY: window.innerHeight * 0.26,
  activeHue: 198,
  cardX: window.innerWidth * 0.35,
  cardY: window.innerHeight * 0.35,
  cardVx: 0,
  cardVy: 0,
  orbitAngle: 0.4,
  orbitMode: 'orbiting',
  orbitSpeed: 0.75,
  gravity: 1.0,
  w: window.innerWidth,
  h: window.innerHeight,
  motes: [],
};

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  state.w = window.innerWidth;
  state.h = window.innerHeight;
  canvas.width = Math.floor(state.w * dpr);
  canvas.height = Math.floor(state.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  syncWellTarget();
}

function getNodeCenter(routeKey) {
  const el = nodes.find((n) => n.dataset.route === routeKey) || nodes[0];
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
}

function syncWellTarget() {
  const c = getNodeCenter(state.activeRoute);
  state.targetWellX = c.x;
  state.targetWellY = c.y;
}

function selectRoute(routeKey) {
  state.activeRoute = routeKey;
  const info = ROUTES[routeKey];
  state.activeHue = info.hue;

  nodes.forEach((n) => n.classList.toggle('is-active', n.dataset.route === routeKey));
  syncWellTarget();

  // Give the workspace card a tangential gravitational slingshot impulse
  const dx = state.targetWellX - state.cardX;
  const dy = state.targetWellY - state.cardY;
  const dist = Math.hypot(dx, dy) || 1;
  state.cardVx += (-dy / dist) * 260 * state.gravity;
  state.cardVy += (dx / dist) * 260 * state.gravity;

  wsRoute.textContent = info.path;
  wsRoute.style.color = `hsl(${info.hue}, 90%, 66%)`;
  workspaceCard.style.borderColor = `hsla(${info.hue}, 90%, 62%, 0.52)`;
  wsTitle.textContent = info.title;
  wsDesc.textContent = info.desc;
  wsStatA.textContent = info.statA;
  wsLabelA.textContent = info.labelA;
  wsStatB.textContent = info.statB;
  wsLabelB.textContent = info.labelB;
}

nodes.forEach((node) => {
  node.addEventListener('click', () => selectRoute(node.dataset.route));
});

// Ambient orbital motes pulled into the active gravity well
for (let i = 0; i < 48; i++) {
  state.motes.push({
    angle: Math.random() * Math.PI * 2,
    radius: 40 + Math.random() * 260,
    speed: 0.4 + Math.random() * 1.1,
    size: 1.2 + Math.random() * 1.8,
  });
}

window.addEventListener('resize', resize);

initKineticDemoUI({
  title: 'Gravity Well Router',
  controls: [
    { id: 'gravity', type: 'range', label: 'Gravity Strength', min: 0.4, max: 2.0, step: 0.1, value: 1.0 },
    {
      id: 'orbitMode',
      type: 'select',
      label: 'Capture Mode',
      value: 'orbiting',
      options: [
        { value: 'orbiting', label: 'Continuous Orbit' },
        { value: 'docked', label: 'Docked Beside Well' },
      ],
    },
    { id: 'orbitSpeed', type: 'range', label: 'Orbit Velocity', min: 0.2, max: 1.8, step: 0.1, value: 0.75 },
    { id: 'nextRoute', type: 'button', label: 'Next Gravity Well' },
  ],
  snippet: `// Spacetime Grid Vertex Warp Toward Active Route Well
const dx = wellX - vx, dy = wellY - vy;
const dist = Math.hypot(dx, dy) + 38;
const pull = (gravity * 5200) / (dist * dist + 2400);
const warpedX = vx + dx * Math.min(0.62, pull);
const warpedY = vy + dy * Math.min(0.62, pull);`,
  onControlChange(id, value) {
    if (id === 'gravity') state.gravity = value;
    else if (id === 'orbitMode') {
      state.orbitMode = value;
      wsState.textContent = value === 'orbiting' ? 'IN ORBIT' : 'DOCKED';
    } else if (id === 'orbitSpeed') state.orbitSpeed = value;
    else if (id === 'nextRoute') {
      const keys = Object.keys(ROUTES);
      const next = keys[(keys.indexOf(state.activeRoute) + 1) % keys.length];
      selectRoute(next);
    }
  },
});

resize();
state.wellX = state.targetWellX;
state.wellY = state.targetWellY;
selectRoute('command');

function warpPoint(x, y) {
  const dx = state.wellX - x;
  const dy = state.wellY - y;
  const distSq = dx * dx + dy * dy;
  const pull = Math.min(0.64, (state.gravity * 16500) / (distSq + 18000));
  return { x: x + dx * pull, y: y + dy * pull };
}

function drawSpaceField(dt) {
  const w = state.w;
  const h = state.h;
  ctx.clearRect(0, 0, w, h);

  // Radial glow at gravity well
  const glow = ctx.createRadialGradient(state.wellX, state.wellY, 6, state.wellX, state.wellY, 280 * state.gravity);
  glow.addColorStop(0, `hsla(${state.activeHue}, 95%, 60%, 0.28)`);
  glow.addColorStop(0.45, `hsla(${state.activeHue}, 85%, 52%, 0.08)`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Warped spacetime grid
  const spacing = 46;
  const cols = Math.ceil(w / spacing) + 1;
  const rows = Math.ceil(h / spacing) + 1;
  ctx.strokeStyle = `hsla(${state.activeHue}, 75%, 62%, 0.16)`;
  ctx.lineWidth = 1;

  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    for (let c = 0; c <= cols; c++) {
      const p = warpPoint(c * spacing, r * spacing);
      if (c === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }

  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    for (let r = 0; r <= rows; r++) {
      const p = warpPoint(c * spacing, r * spacing);
      if (r === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }

  // Concentric orbital rings around active well
  for (let ring = 1; ring <= 3; ring++) {
    ctx.beginPath();
    ctx.arc(state.wellX, state.wellY, ring * 68, 0, Math.PI * 2);
    ctx.strokeStyle = `hsla(${state.activeHue}, 90%, 66%, ${(0.28 - ring * 0.06).toFixed(2)})`;
    ctx.setLineDash(ring === 2 ? [5, 7] : []);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Orbiting field motes
  ctx.fillStyle = `hsla(${state.activeHue}, 95%, 74%, 0.8)`;
  for (const m of state.motes) {
    m.angle += m.speed * state.orbitSpeed * dt;
    m.radius -= 18 * state.gravity * dt;
    if (m.radius < 22) m.radius = 180 + Math.random() * 140;
    const mx = state.wellX + Math.cos(m.angle) * m.radius;
    const my = state.wellY + Math.sin(m.angle) * m.radius;
    ctx.beginPath();
    ctx.arc(mx, my, m.size, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tether beam from well to workspace card center
  const cardW = workspaceCard.offsetWidth || 296;
  const cardH = workspaceCard.offsetHeight || 180;
  const cx = state.cardX + cardW * 0.5;
  const cy = state.cardY + cardH * 0.5;

  const beam = ctx.createLinearGradient(state.wellX, state.wellY, cx, cy);
  beam.addColorStop(0, `hsla(${state.activeHue}, 95%, 68%, 0.8)`);
  beam.addColorStop(1, `hsla(${state.activeHue}, 95%, 68%, 0.1)`);
  ctx.strokeStyle = beam;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(state.wellX, state.wellY);
  ctx.lineTo(cx, cy);
  ctx.stroke();
}

let lastTime = performance.now();
function tick(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  syncWellTarget();
  state.wellX += (state.targetWellX - state.wellX) * Math.min(1, dt * 8);
  state.wellY += (state.targetWellY - state.wellY) * Math.min(1, dt * 8);

  const cardW = workspaceCard.offsetWidth || 296;
  const cardH = workspaceCard.offsetHeight || 180;

  let desiredCenterX = state.wellX;
  let desiredCenterY = state.wellY;

  if (state.orbitMode === 'orbiting') {
    state.orbitAngle += state.orbitSpeed * dt;
    const rx = Math.min(165, state.w * 0.22);
    const ry = Math.min(110, state.h * 0.18);
    desiredCenterX = state.wellX + Math.cos(state.orbitAngle) * rx;
    desiredCenterY = state.wellY + Math.sin(state.orbitAngle) * ry;
  } else {
    // Dock cleanly beside the gravity well, flipping inward from screen edges
    const dirX = state.wellX > state.w * 0.55 ? -1 : 1;
    const dirY = state.wellY > state.h * 0.65 ? -1 : 1;
    desiredCenterX = state.wellX + dirX * 195;
    desiredCenterY = state.wellY + dirY * 65;
  }

  // Clamp workspace card comfortably inside viewport
  const targetX = Math.max(20, Math.min(state.w - cardW - 20, desiredCenterX - cardW * 0.5));
  const targetY = Math.max(66, Math.min(state.h - cardH - 24, desiredCenterY - cardH * 0.5));

  const k = 90 * state.gravity;
  const d = 11.5;
  state.cardVx += ((targetX - state.cardX) * k - state.cardVx * d) * dt;
  state.cardVy += ((targetY - state.cardY) * k - state.cardVy * d) * dt;
  state.cardX += state.cardVx * dt;
  state.cardY += state.cardVy * dt;

  const tilt = Math.max(-4.5, Math.min(4.5, state.cardVx * 0.005));
  workspaceCard.style.transform = `translate3d(${state.cardX.toFixed(1)}px, ${state.cardY.toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg)`;

  drawSpaceField(dt);
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
