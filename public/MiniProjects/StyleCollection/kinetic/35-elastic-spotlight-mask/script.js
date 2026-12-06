import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const stage = document.getElementById('spotlightStage');
const vividLayer = document.getElementById('vividLayer');
const reticle = document.getElementById('lensReticle');

const config = {
  radius: 175,
  stiffness: 150,
  damping: 16,
  velocityStretch: true,
};

let targetX = window.innerWidth * 0.5;
let targetY = window.innerHeight * 0.48;
let x = targetX;
let y = targetY;
let vx = 0;
let vy = 0;

let radius = config.radius;
let radiusVel = 0;
let isPressed = false;
let hasMoved = false;

stage.addEventListener('pointermove', (e) => {
  hasMoved = true;
  targetX = e.clientX;
  targetY = e.clientY;
});

stage.addEventListener('pointerdown', (e) => {
  hasMoved = true;
  targetX = e.clientX;
  targetY = e.clientY;
  isPressed = true;
});

window.addEventListener('pointerup', () => {
  isPressed = false;
});

window.addEventListener('resize', () => {
  if (!hasMoved) {
    targetX = window.innerWidth * 0.5;
    targetY = window.innerHeight * 0.48;
  }
});

function triggerPulse() {
  radiusVel += 1200;
}

let lastTime = performance.now();
let idleClock = 0;

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;
  idleClock += dt;

  // Gentle figure-8 drift before first pointer interaction
  if (!hasMoved) {
    targetX = window.innerWidth * 0.5 + Math.sin(idleClock * 0.9) * Math.min(260, window.innerWidth * 0.24);
    targetY = window.innerHeight * 0.48 + Math.sin(idleClock * 1.8) * 95;
  }

  // Position spring
  const ax = (targetX - x) * config.stiffness - vx * config.damping;
  const ay = (targetY - y) * config.stiffness - vy * config.damping;
  vx += ax * dt;
  vy += ay * dt;
  x += vx * dt;
  y += vy * dt;

  // Radius spring
  const desiredR = isPressed ? config.radius * 1.65 : config.radius;
  const ar = (desiredR - radius) * 210 - radiusVel * 16;
  radiusVel += ar * dt;
  radius = Math.max(48, radius + radiusVel * dt);

  const speed = Math.hypot(vx, vy);
  const stretch = config.velocityStretch ? Math.min(0.28, speed * 0.00018) : 0;
  const angleRad = Math.atan2(vy, vx);
  const rx = radius * (1 + stretch);
  const ry = radius * (1 - stretch * 0.55);

  vividLayer.style.clipPath = `ellipse(${rx.toFixed(1)}px ${ry.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`;

  const d = radius * 2;
  reticle.style.width = `${d.toFixed(1)}px`;
  reticle.style.height = `${d.toFixed(1)}px`;
  reticle.style.transform = `translate3d(${(x - radius).toFixed(1)}px, ${(y - radius).toFixed(1)}px, 0) rotate(${angleRad.toFixed(3)}rad) scale(${(1 + stretch).toFixed(3)}, ${(1 - stretch * 0.55).toFixed(3)})`;

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Elastic Spotlight Mask',
  controls: [
    { id: 'radius', type: 'range', label: 'Lens Radius', min: 90, max: 300, step: 5, value: config.radius, unit: 'px' },
    { id: 'stiffness', type: 'range', label: 'Tracking Stiffness', min: 50, max: 340, step: 10, value: config.stiffness },
    { id: 'damping', type: 'range', label: 'Tracking Damping', min: 6, max: 32, step: 1, value: config.damping },
    { id: 'velocityStretch', type: 'toggle', label: 'Velocity Stretch', value: config.velocityStretch },
    { id: 'pulse', type: 'button', label: 'Pulse Aperture' },
  ],
  onControlChange(id, value) {
    if (id === 'pulse') {
      triggerPulse();
    } else {
      config[id] = value;
    }
  },
  snippet: `// Spring-lagged spotlight mask
vx += ((targetX - x) * stiffness - vx * damping) * dt;
vy += ((targetY - y) * stiffness - vy * damping) * dt;
x += vx * dt; y += vy * dt;
vividLayer.style.clipPath = \`circle(\${radius}px at \${x}px \${y}px)\`;`,
});
