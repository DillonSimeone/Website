import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const puck = document.getElementById('catapultPuck');
const puckTitle = document.getElementById('puckTitle');
const puckTension = document.getElementById('puckTension');
const receiverHud = document.getElementById('receiverHud');
const receiverCount = document.getElementById('receiverCount');
const receiverStatus = document.getElementById('receiverStatus');
const cordLeft = document.getElementById('cordLeft');
const cordRight = document.getElementById('cordRight');
const postLeft = document.getElementById('postLeft');
const postRight = document.getElementById('postRight');
const trajectoryPath = document.getElementById('trajectoryPath');
const projectileLayer = document.getElementById('projectileLayer');

const config = {
  cordStiffness: 360,
  cordDamping: 16,
  maxPull: 135,
  showTrajectory: true,
};

let count = 0;
let px = 0;
let py = 0;
let pvx = 0;
let pvy = 0;

let hudScale = 1;
let hudScaleVel = 0;

let dragging = false;
let pointerId = null;
let startX = 0;
let startY = 0;

let originX = 0;
let originY = 0;
let targetHudX = 0;
let targetHudY = 0;

const projectiles = [];

function measureAnchors() {
  puck.style.transform = 'translate3d(0px, 0px, 0px)';
  const pr = puck.getBoundingClientRect();
  originX = pr.left + pr.width * 0.5;
  originY = pr.top + pr.height * 0.5;

  const hr = receiverHud.getBoundingClientRect();
  targetHudX = hr.left + hr.width * 0.5;
  targetHudY = hr.top + hr.height * 0.5;

  postLeft.setAttribute('cx', String(originX - 118));
  postLeft.setAttribute('cy', String(originY));
  postRight.setAttribute('cx', String(originX + 118));
  postRight.setAttribute('cy', String(originY));
}

measureAnchors();
window.addEventListener('resize', measureAnchors);

function launchProjectile(fromX, fromY, pullRatio) {
  const el = document.createElement('div');
  el.className = 'token-shot';
  el.textContent = '+1 SENT';
  projectileLayer.appendChild(el);

  const duration = 0.58 - pullRatio * 0.12;
  const ctrlX = (fromX + targetHudX) * 0.5 + (originX - fromX) * 0.85;
  const ctrlY = Math.min(fromY, targetHudY) - 110 - pullRatio * 70;

  projectiles.push({
    el,
    t: 0,
    duration,
    x0: fromX,
    y0: fromY,
    cx: ctrlX,
    cy: ctrlY,
    x1: targetHudX,
    y1: targetHudY,
  });
}

function triggerAutoLaunch() {
  py = config.maxPull * 0.9;
  px = (Math.random() - 0.5) * 40;
  pvy = -1200;
  pvx = -px * 8;
  launchProjectile(originX + px, originY + py, 0.9);
  receiverStatus.textContent = 'Payload in flight...';
}

puck.addEventListener('pointerdown', (e) => {
  dragging = true;
  pointerId = e.pointerId;
  puck.setPointerCapture(e.pointerId);
  puck.classList.add('is-dragging');
  startX = e.clientX;
  startY = e.clientY;
  pvx = 0;
  pvy = 0;
});

puck.addEventListener('pointermove', (e) => {
  if (!dragging || e.pointerId !== pointerId) return;
  let dx = e.clientX - startX;
  let dy = Math.max(-18, e.clientY - startY);
  const dist = Math.hypot(dx, dy);
  if (dist > config.maxPull) {
    const k = config.maxPull / dist;
    dx *= k;
    dy *= k;
  }
  px = dx;
  py = dy;
});

function releasePuck(e) {
  if (!dragging || e.pointerId !== pointerId) return;
  dragging = false;
  pointerId = null;
  puck.classList.remove('is-dragging');
  puck.classList.remove('is-armed');

  const pullDist = Math.hypot(px, Math.max(0, py));
  const pullRatio = Math.min(1, pullDist / config.maxPull);

  if (py > 48 && pullRatio >= 0.42) {
    launchProjectile(originX + px, originY + py, pullRatio);
    pvy -= 900 * pullRatio;
    pvx -= px * 6;
    receiverStatus.textContent = 'Payload launched!';
  } else {
    receiverStatus.textContent = 'Pull further back to arm';
  }
}

puck.addEventListener('pointerup', releasePuck);
puck.addEventListener('pointercancel', releasePuck);

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  if (!dragging) {
    const ax = -px * config.cordStiffness - pvx * config.cordDamping;
    const ay = -py * config.cordStiffness - pvy * config.cordDamping;
    pvx += ax * dt;
    pvy += ay * dt;
    px += pvx * dt;
    py += pvy * dt;
  }

  const pullDist = Math.hypot(px, Math.max(0, py));
  const pullRatio = Math.min(1, pullDist / config.maxPull);
  const armed = dragging && py > 48 && pullRatio >= 0.42;

  puck.classList.toggle('is-armed', armed);
  puckTitle.textContent = armed ? 'Release to Fire' : 'Pull to Launch';
  puckTension.textContent = `${Math.round(pullRatio * 100)}% Tension`;

  // Micro jitter when fully armed
  const jitterX = armed ? (Math.random() - 0.5) * pullRatio * 2.4 : 0;
  const jitterY = armed ? (Math.random() - 0.5) * pullRatio * 2.4 : 0;
  const tilt = Math.max(-14, Math.min(14, -px * 0.1));

  puck.style.transform = `translate3d(${(px + jitterX).toFixed(2)}px, ${(py + jitterY).toFixed(2)}px, 0) rotate(${tilt.toFixed(2)}deg)`;

  // Update SVG slingshot cords
  const cx = originX + px;
  const cy = originY + py;
  const lx = originX - 118;
  const rx = originX + 118;
  cordLeft.setAttribute('d', `M ${lx} ${originY} L ${(cx - 72).toFixed(1)} ${cy.toFixed(1)}`);
  cordRight.setAttribute('d', `M ${rx} ${originY} L ${(cx + 72).toFixed(1)} ${cy.toFixed(1)}`);
  const cordColor = armed ? '#fb7185' : '#38bdf8';
  cordLeft.style.stroke = cordColor;
  cordRight.style.stroke = cordColor;

  if (config.showTrajectory && armed) {
    const midX = (cx + targetHudX) * 0.5 + (originX - cx) * 0.85;
    const midY = Math.min(cy, targetHudY) - 110 - pullRatio * 70;
    trajectoryPath.setAttribute('d', `M ${cx.toFixed(1)} ${cy.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${targetHudX.toFixed(1)} ${targetHudY.toFixed(1)}`);
    trajectoryPath.style.opacity = '1';
  } else {
    trajectoryPath.style.opacity = '0';
  }

  // Update launched projectiles
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.t += dt / p.duration;
    if (p.t >= 1) {
      p.el.remove();
      projectiles.splice(i, 1);
      count += 1;
      receiverCount.textContent = String(count).padStart(2, '0');
      receiverStatus.textContent = `Confirmed #${count}`;
      hudScaleVel += 3.8;
      continue;
    }
    const u = 1 - p.t;
    const bx = u * u * p.x0 + 2 * u * p.t * p.cx + p.t * p.t * p.x1;
    const by = u * u * p.y0 + 2 * u * p.t * p.cy + p.t * p.t * p.y1;
    const s = 0.85 + Math.sin(p.t * Math.PI) * 0.45;
    p.el.style.transform = `translate3d(${(bx - 34).toFixed(1)}px, ${(by - 14).toFixed(1)}px, 0) scale(${s.toFixed(3)})`;
    p.el.style.opacity = String(p.t > 0.85 ? (1 - p.t) / 0.15 : 1);
  }

  // Receiver HUD impact spring
  const aHud = (1 - hudScale) * 280 - hudScaleVel * 16;
  hudScaleVel += aHud * dt;
  hudScale += hudScaleVel * dt;
  receiverHud.style.transform = `scale(${hudScale.toFixed(4)})`;

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Catapult Action Button',
  controls: [
    { id: 'cordStiffness', type: 'range', label: 'Band Stiffness', min: 140, max: 540, step: 10, value: config.cordStiffness },
    { id: 'cordDamping', type: 'range', label: 'Band Damping', min: 6, max: 30, step: 1, value: config.cordDamping },
    { id: 'maxPull', type: 'range', label: 'Max Draw', min: 90, max: 180, step: 5, value: config.maxPull, unit: 'px' },
    { id: 'showTrajectory', type: 'toggle', label: 'Show Launch Arc', value: config.showTrajectory },
    { id: 'fire', type: 'button', label: 'Test Full Launch' },
  ],
  onControlChange(id, value) {
    if (id === 'fire') {
      triggerAutoLaunch();
    } else {
      config[id] = value;
    }
  },
  snippet: `// Slingshot spring release + quadratic ballistic arc
const ax = -px * cordStiffness - pvx * cordDamping;
const ay = -py * cordStiffness - pvy * cordDamping;
pvx += ax * dt; pvy += ay * dt;
px += pvx * dt; py += pvy * dt;
// Quadratic Bezier flight to receiver:
const bx = (1-t)*(1-t)*x0 + 2*(1-t)*t*cx + t*t*x1;`,
});
