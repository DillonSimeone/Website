import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const SNAP_STOPS = [0.25, 0.5, 0.75];
const MIN_RATIO = 0.16;
const MAX_RATIO = 0.84;

const state = {
  ratio: 0.5,
  target: 0.5,
  velocity: 0,
  stiffness: 240,
  damping: 18,
  magneticSnap: true,
  dragging: false,
};

const shell = document.getElementById('splitShell');
const divider = document.getElementById('divider');
const leftPane = document.getElementById('leftPane');
const rightPane = document.getElementById('rightPane');
const ratioPill = document.getElementById('ratioPill');
const leftWidthMeta = document.getElementById('leftWidthMeta');
const rightWidthMeta = document.getElementById('rightWidthMeta');
const snapButtons = Array.from(document.querySelectorAll('.snap-btn'));

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function updateActiveStopUI(targetVal) {
  for (const btn of snapButtons) {
    const stop = Number(btn.dataset.snap);
    btn.classList.toggle('is-active', Math.abs(stop - targetVal) < 0.03);
  }
}

function applySplit(r) {
  const pct = (r * 100).toFixed(2);
  shell.style.setProperty('--split', `${pct}%`);
  divider.setAttribute('aria-valuenow', String(Math.round(r * 100)));
  ratioPill.textContent = `${(r * 100).toFixed(1)}% / ${((1 - r) * 100).toFixed(1)}%`;
  leftWidthMeta.textContent = `${Math.round(leftPane.clientWidth)} px`;
  rightWidthMeta.textContent = `${Math.round(rightPane.clientWidth)} px`;
}

function pickSnapStop(currentRatio, releaseVel) {
  // Project forward slightly using release velocity so flicks cross stops naturally
  const projected = clamp(currentRatio + releaseVel * 0.11, MIN_RATIO, MAX_RATIO);
  let nearest = SNAP_STOPS[0];
  let bestDist = Infinity;
  for (const stop of SNAP_STOPS) {
    const d = Math.abs(stop - projected);
    if (d < bestDist) {
      bestDist = d;
      nearest = stop;
    }
  }
  return bestDist < 0.16 ? nearest : projected;
}

let lastX = 0;
let lastPointerTime = 0;

divider.addEventListener('pointerdown', (e) => {
  state.dragging = true;
  state.velocity = 0;
  lastX = e.clientX;
  lastPointerTime = performance.now();
  divider.classList.add('is-dragging');
  divider.setPointerCapture(e.pointerId);
});

divider.addEventListener('pointermove', (e) => {
  if (!state.dragging) return;
  const rect = shell.getBoundingClientRect();
  const now = performance.now();
  const dt = Math.max(0.008, (now - lastPointerTime) / 1000);
  const nextRatio = clamp((e.clientX - rect.left) / rect.width, MIN_RATIO, MAX_RATIO);
  const instVel = ((e.clientX - lastX) / rect.width) / dt;

  state.velocity = state.velocity * 0.65 + instVel * 0.35;
  state.ratio = nextRatio;
  state.target = nextRatio;
  lastX = e.clientX;
  lastPointerTime = now;
  applySplit(state.ratio);
  updateActiveStopUI(state.ratio);
});

function releaseDrag(e) {
  if (!state.dragging) return;
  state.dragging = false;
  divider.classList.remove('is-dragging');
  if (e && divider.hasPointerCapture(e.pointerId)) {
    divider.releasePointerCapture(e.pointerId);
  }
  if (state.magneticSnap) {
    state.target = pickSnapStop(state.ratio, state.velocity);
  } else {
    state.target = clamp(state.ratio + state.velocity * 0.06, MIN_RATIO, MAX_RATIO);
  }
  updateActiveStopUI(state.target);
}

divider.addEventListener('pointerup', releaseDrag);
divider.addEventListener('pointercancel', releaseDrag);

divider.addEventListener('dblclick', () => {
  state.target = 0.5;
  updateActiveStopUI(0.5);
});

divider.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') {
    state.target = clamp(state.target - 0.125, MIN_RATIO, MAX_RATIO);
    updateActiveStopUI(state.target);
  } else if (e.key === 'ArrowRight') {
    state.target = clamp(state.target + 0.125, MIN_RATIO, MAX_RATIO);
    updateActiveStopUI(state.target);
  }
});

for (const btn of snapButtons) {
  btn.addEventListener('click', () => {
    state.target = Number(btn.dataset.snap);
    updateActiveStopUI(state.target);
  });
}

let lastFrame = performance.now();

function animate(now) {
  const dt = Math.min(0.032, (now - lastFrame) / 1000);
  lastFrame = now;

  if (!state.dragging) {
    const force = (state.target - state.ratio) * state.stiffness;
    const dampingForce = -state.velocity * state.damping;
    state.velocity += (force + dampingForce) * dt;
    state.ratio += state.velocity * dt;

    if (state.ratio < MIN_RATIO) {
      state.ratio = MIN_RATIO;
      state.velocity *= -0.35;
    } else if (state.ratio > MAX_RATIO) {
      state.ratio = MAX_RATIO;
      state.velocity *= -0.35;
    }

    if (Math.abs(state.target - state.ratio) < 0.0004 && Math.abs(state.velocity) < 0.0004) {
      state.ratio = state.target;
      state.velocity = 0;
    }

    applySplit(state.ratio);
  }

  requestAnimationFrame(animate);
}

applySplit(state.ratio);
window.addEventListener('resize', () => applySplit(state.ratio));
requestAnimationFrame(animate);

initKineticDemoUI({
  title: 'Spring Split-Pane',
  controls: [
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 80, max: 480, step: 10, value: state.stiffness },
    { id: 'damping', type: 'range', label: 'Spring Damping', min: 6, max: 36, step: 1, value: state.damping },
    { id: 'magneticSnap', type: 'toggle', label: 'Magnetic Snap Stops', value: state.magneticSnap },
    {
      id: 'preset',
      type: 'select',
      label: 'Jump to Detent',
      value: '0.5',
      options: [
        { value: '0.25', label: 'Left Focus (25 / 75)' },
        { value: '0.5', label: 'Balanced (50 / 50)' },
        { value: '0.75', label: 'Right Focus (75 / 25)' },
      ],
    },
    { id: 'fling', type: 'button', label: 'Test Overshoot Impulse' },
  ],
  onControlChange(id, value) {
    if (id === 'stiffness') state.stiffness = value;
    if (id === 'damping') state.damping = value;
    if (id === 'magneticSnap') state.magneticSnap = value;
    if (id === 'preset') {
      state.target = Number(value);
      updateActiveStopUI(state.target);
    }
    if (id === 'fling') {
      state.target = state.target > 0.5 ? 0.25 : 0.75;
      state.velocity += state.target > state.ratio ? 1.8 : -1.8;
      updateActiveStopUI(state.target);
    }
  },
  snippet: `// Spring-integrated split-pane with magnetic detents
const acc = (target - ratio) * stiffness - velocity * damping;
velocity += acc * dt;
ratio += velocity * dt;
shell.style.setProperty('--split', \`\${(ratio * 100).toFixed(2)}%\`);`,
});
