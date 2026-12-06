import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const CELLS = [
  { code: 'G-01', title: 'Pitch Axis', metric: 'X-PLANE', accent: '#38bdf8' },
  { code: 'G-02', title: 'Specular Sweep', metric: 'UNIFIED', accent: '#818cf8' },
  { code: 'G-03', title: 'Yaw Torque', metric: 'Y-PLANE', accent: '#34d399' },
  { code: 'G-04', title: 'Rigid Coupling', metric: '9 CELLS', accent: '#fbbf24' },
  { code: 'G-05', title: 'Gimbal Core', metric: 'ORIGIN', accent: '#f472b6' },
  { code: 'G-06', title: 'Light Vector', metric: 'SHARED', accent: '#2dd4bf' },
  { code: 'G-07', title: 'Damped Spring', metric: '0.84 ZETA', accent: '#a78bfa' },
  { code: 'G-08', title: 'Z-Elevation', metric: '+34 PX', accent: '#fb7185' },
  { code: 'G-09', title: 'Horizon Lock', metric: 'ACTIVE', accent: '#60a5fa' },
];

const state = {
  maxTilt: 16,
  specular: 0.28,
  stiffness: 140,
  damping: 16,
  precession: false,
  pitch: 0,
  yaw: 0,
  vPitch: 0,
  vYaw: 0,
  targetPitch: 0,
  targetYaw: 0,
  lightX: 0.5,
  lightY: 0.5,
  targetLightX: 0.5,
  targetLightY: 0.5,
};

const stage = document.getElementById('gyroStage');
const plate = document.getElementById('gyroPlate');
const plateSheen = document.getElementById('plateSheen');
const pitchReadout = document.getElementById('pitchReadout');
const yawReadout = document.getElementById('yawReadout');

const cardEls = CELLS.map((item, idx) => {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'gyro-card' + (idx === 4 ? ' is-elevated' : '');
  card.style.setProperty('--cell-accent', item.accent);
  card.style.textAlign = 'left';
  card.innerHTML = `
    <div>
      <div class="card-code">${item.code}</div>
      <div class="card-title">${item.title}</div>
    </div>
    <div class="card-metric">${item.metric}</div>
  `;
  card.addEventListener('click', () => {
    card.classList.toggle('is-elevated');
  });
  plate.appendChild(card);
  return card;
});

stage.addEventListener('pointermove', (e) => {
  if (state.precession) return;
  if (e.target.closest('.kui-drawer')) return;
  const rect = plate.getBoundingClientRect();
  const nx = Math.max(-1.2, Math.min(1.2, ((e.clientX - rect.left) / rect.width) * 2 - 1));
  const ny = Math.max(-1.2, Math.min(1.2, ((e.clientY - rect.top) / rect.height) * 2 - 1));

  state.targetYaw = nx * state.maxTilt;
  state.targetPitch = -ny * state.maxTilt;
  state.targetLightX = (nx + 1) * 0.5;
  state.targetLightY = (ny + 1) * 0.5;
});

stage.addEventListener('pointerleave', () => {
  if (state.precession) return;
  state.targetPitch = 0;
  state.targetYaw = 0;
  state.targetLightX = 0.5;
  state.targetLightY = 0.5;
});

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  if (state.precession) {
    const t = now * 0.0014;
    state.targetYaw = Math.cos(t) * state.maxTilt * 0.82;
    state.targetPitch = Math.sin(t * 1.15) * state.maxTilt * 0.78;
    state.targetLightX = 0.5 + Math.cos(t) * 0.45;
    state.targetLightY = 0.5 - Math.sin(t * 1.15) * 0.45;
  }

  // Gyroscope spring integration
  const aPitch = (state.targetPitch - state.pitch) * state.stiffness - state.vPitch * state.damping;
  const aYaw = (state.targetYaw - state.yaw) * state.stiffness - state.vYaw * state.damping;
  state.vPitch += aPitch * dt;
  state.vYaw += aYaw * dt;
  state.pitch += state.vPitch * dt;
  state.yaw += state.vYaw * dt;

  const lightLerp = Math.min(1, dt * 10);
  state.lightX += (state.targetLightX - state.lightX) * lightLerp;
  state.lightY += (state.targetLightY - state.lightY) * lightLerp;

  plate.style.transform = `rotateX(${state.pitch.toFixed(2)}deg) rotateY(${state.yaw.toFixed(2)}deg)`;

  // Unified plate specular highlight band
  const sheenX = (state.lightX * 100).toFixed(1);
  const sheenY = (state.lightY * 100).toFixed(1);
  plateSheen.style.background = `radial-gradient(circle 340px at ${sheenX}% ${sheenY}%, rgba(255,255,255,${(state.specular * 0.65).toFixed(3)}), transparent 70%)`;

  // Map shared light coordinate into each card's local coordinate space
  const plateW = plate.clientWidth || 600;
  const plateH = plate.clientHeight || 450;
  const globalLx = state.lightX * plateW;
  const globalLy = state.lightY * plateH;

  for (const card of cardEls) {
    const localX = globalLx - card.offsetLeft;
    const localY = globalLy - card.offsetTop;
    card.style.setProperty('--lx', `${localX.toFixed(1)}px`);
    card.style.setProperty('--ly', `${localY.toFixed(1)}px`);
    card.style.setProperty('--spec', state.specular.toFixed(2));
  }

  const pSign = state.pitch >= 0 ? '+' : '';
  const ySign = state.yaw >= 0 ? '+' : '';
  pitchReadout.textContent = `PITCH ${pSign}${state.pitch.toFixed(1)} deg`;
  yawReadout.textContent = `YAW ${ySign}${state.yaw.toFixed(1)} deg`;

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Gyroscope Tilt Grid',
  controls: [
    { id: 'maxTilt', type: 'range', label: 'Max Tilt Angle', min: 6, max: 28, step: 1, value: state.maxTilt, unit: ' deg' },
    { id: 'specular', type: 'range', label: 'Specular Sheen', min: 0.05, max: 0.55, step: 0.02, value: state.specular },
    { id: 'stiffness', type: 'range', label: 'Gyro Stiffness', min: 60, max: 280, step: 10, value: state.stiffness },
    { id: 'precession', type: 'toggle', label: 'Auto Precession', value: state.precession },
    { id: 'pulse', type: 'button', label: 'Calibration Impulse' },
  ],
  onControlChange(id, value) {
    if (id === 'maxTilt') state.maxTilt = value;
    if (id === 'specular') state.specular = value;
    if (id === 'stiffness') state.stiffness = value;
    if (id === 'precession') state.precession = value;
    if (id === 'pulse') {
      state.vPitch += (Math.random() > 0.5 ? 1 : -1) * 140;
      state.vYaw += (Math.random() > 0.5 ? 1 : -1) * 140;
    }
  },
  snippet: `// Unified 3x3 gyroscope tilt + per-card specular coordinate mapping
plate.style.transform = \`rotateX(\${pitch}deg) rotateY(\${yaw}deg)\`;
for (const card of cards) {
  card.style.setProperty('--lx', \`\${lightX * plateW - card.offsetLeft}px\`);
  card.style.setProperty('--ly', \`\${lightY * plateH - card.offsetTop}px\`);
}`,
});
