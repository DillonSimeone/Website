import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const PHRASES = [
  ['VELOCITY SHEAR', 'BIDIRECTIONAL FLOW', 'INERTIA DRIFT', 'KINETIC TYPE'],
  ['MOMENTUM LOOP', 'ELASTIC VECTOR', 'PHASE SHIFT', 'TACTILE SCROLL'],
  ['COUNTER TORQUE', 'ZERO LATENCY', 'SPRING DAMPING', 'MOTION GRID'],
  ['DRAG IMPULSE', 'OPTICAL WARP', 'DYNAMIC SKEW', 'FLUID RIBBON'],
];

const state = {
  baseSpeed: 68,
  skewFactor: 0.018,
  friction: 0.92,
  reverseFlow: false,
  impulseVelocity: 0,
  smoothVelocity: 0,
};

const stage = document.getElementById('stage');
const velReadout = document.getElementById('velReadout');
const skewReadout = document.getElementById('skewReadout');
const dirReadout = document.getElementById('dirReadout');
const activeWord = document.getElementById('activeWord');
const ribbonEls = Array.from(document.querySelectorAll('.ribbon'));

const tracks = ribbonEls.map((ribbonEl, index) => {
  const trackEl = ribbonEl.querySelector('.ribbon-track');
  const words = PHRASES[index % PHRASES.length];

  const makeGroup = () => {
    const group = document.createElement('div');
    group.className = 'ribbon-group';
    for (const phrase of words) {
      const item = document.createElement('span');
      item.className = 'ribbon-item';
      item.dataset.phrase = phrase;
      item.innerHTML = `<span>${phrase}</span><span class="ribbon-dot" aria-hidden="true"></span>`;
      group.appendChild(item);
    }
    return group;
  };

  trackEl.innerHTML = '';
  const firstGroup = makeGroup();
  trackEl.append(firstGroup, makeGroup(), makeGroup());

  return {
    ribbonEl,
    trackEl,
    baseDir: Number(ribbonEl.dataset.dir) || 1,
    scale: Number(ribbonEl.dataset.scale) || 1,
    offset: 0,
    groupWidth: 0,
  };
});

function measureTracks() {
  for (const t of tracks) {
    const first = t.trackEl.firstElementChild;
    t.groupWidth = first ? first.getBoundingClientRect().width : 800;
  }
}

measureTracks();
window.addEventListener('resize', measureTracks);

// Wheel input injects kinetic impulse
window.addEventListener(
  'wheel',
  (e) => {
    if (e.target.closest('.kui-drawer')) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    state.impulseVelocity += delta * 4.2;
  },
  { passive: true }
);

// Pointer drag across the stage
let dragging = false;
let lastPointerX = 0;
let lastPointerTime = 0;
let dragDistance = 0;

stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.kui-drawer') || e.target.closest('.kui-back-pill')) return;
  dragging = true;
  dragDistance = 0;
  lastPointerX = e.clientX;
  lastPointerTime = performance.now();
  stage.classList.add('is-dragging');
  stage.setPointerCapture(e.pointerId);
});

stage.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const now = performance.now();
  const dx = e.clientX - lastPointerX;
  const dt = Math.max(8, now - lastPointerTime);
  dragDistance += Math.abs(dx);
  state.impulseVelocity += (-dx / dt) * 180;
  lastPointerX = e.clientX;
  lastPointerTime = now;
});

function endDrag(e) {
  if (!dragging) return;
  dragging = false;
  stage.classList.remove('is-dragging');
  if (e && stage.hasPointerCapture(e.pointerId)) {
    stage.releasePointerCapture(e.pointerId);
  }
}

stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

// Click any phrase to trigger a directional kinetic pulse
stage.addEventListener('click', (e) => {
  if (dragDistance > 8) return;
  const item = e.target.closest('.ribbon-item');
  if (!item) return;
  const dir = Number(item.closest('.ribbon')?.dataset.dir) || 1;
  state.impulseVelocity += dir * 920;
  activeWord.textContent = `Pulse triggered: ${item.dataset.phrase}`;
});

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Apply friction to impulse velocity
  const decay = Math.pow(state.friction, dt * 60);
  state.impulseVelocity *= decay;
  if (Math.abs(state.impulseVelocity) < 0.15) state.impulseVelocity = 0;

  // Clamp extreme spikes
  state.impulseVelocity = Math.max(-2400, Math.min(2400, state.impulseVelocity));

  // Smooth velocity for skew
  state.smoothVelocity += (state.impulseVelocity - state.smoothVelocity) * Math.min(1, dt * 14);

  const flowSign = state.reverseFlow ? -1 : 1;

  for (const t of tracks) {
    const velocity = (state.baseSpeed * flowSign * t.baseDir + state.smoothVelocity * t.baseDir) * t.scale;
    t.offset -= velocity * dt;

    if (t.groupWidth > 0) {
      while (t.offset <= -t.groupWidth) t.offset += t.groupWidth;
      while (t.offset > 0) t.offset -= t.groupWidth;
    }

    const skew = Math.max(-24, Math.min(24, state.smoothVelocity * t.baseDir * state.skewFactor));
    t.trackEl.style.transform = `translate3d(${t.offset.toFixed(2)}px, 0, 0) skewX(${skew.toFixed(2)}deg)`;
  }

  const displayVel = Math.round(state.baseSpeed * flowSign + state.smoothVelocity);
  const displaySkew = Math.max(-24, Math.min(24, state.smoothVelocity * state.skewFactor));
  velReadout.textContent = `${displayVel} px/s`;
  skewReadout.textContent = `${displaySkew.toFixed(1)} deg`;
  dirReadout.textContent = displayVel >= 0 ? 'FWD' : 'REV';

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Kinetic Marquee Warp',
  controls: [
    { id: 'baseSpeed', type: 'range', label: 'Base Speed', min: 0, max: 220, step: 4, value: state.baseSpeed, unit: 'px/s' },
    { id: 'skewFactor', type: 'range', label: 'Warp Shear', min: 0, max: 0.04, step: 0.002, value: state.skewFactor },
    { id: 'friction', type: 'range', label: 'Glide Inertia', min: 0.82, max: 0.98, step: 0.01, value: state.friction },
    { id: 'reverseFlow', type: 'toggle', label: 'Reverse Base Flow', value: state.reverseFlow },
    { id: 'impulse', type: 'button', label: 'Inject Velocity Burst' },
  ],
  onControlChange(id, value) {
    if (id === 'baseSpeed') state.baseSpeed = value;
    if (id === 'skewFactor') state.skewFactor = value;
    if (id === 'friction') state.friction = value;
    if (id === 'reverseFlow') state.reverseFlow = value;
    if (id === 'impulse') {
      state.impulseVelocity += (Math.random() > 0.5 ? 1 : -1) * 1400;
    }
  },
  snippet: `// Bidirectional velocity-warped marquee loop
velocity *= Math.pow(0.92, dt * 60);
offset = (offset - (baseSpeed + velocity) * dir * dt) % groupWidth;
const skew = Math.max(-24, Math.min(24, velocity * dir * 0.018));
track.style.transform = \`translate3d(\${offset}px,0,0) skewX(\${skew}deg)\`;`,
});
