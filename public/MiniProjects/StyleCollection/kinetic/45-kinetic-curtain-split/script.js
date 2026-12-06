import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const stage = document.getElementById('curtainStage');
const blueprintPane = document.getElementById('blueprintPane');
const dividerLine = document.getElementById('dividerLine');
const flashLeft = document.getElementById('flashLeft');
const flashRight = document.getElementById('flashRight');
const splitReadout = document.getElementById('splitReadout');
const velReadout = document.getElementById('velReadout');
const bounceReadout = document.getElementById('bounceReadout');

const state = {
  x: window.innerWidth * 0.5,
  vx: 0,
  friction: 2.8,
  restitution: 0.72,
  dragging: false,
  lastX: 0,
  lastTime: 0,
  rebounds: 0,
  edgeMargin: 28,
};

function flashEdge(side) {
  const el = side === 'left' ? flashLeft : flashRight;
  el.classList.add('is-lit');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => el.classList.remove('is-lit'));
  });
}

function clampX(val) {
  return Math.max(state.edgeMargin, Math.min(window.innerWidth - state.edgeMargin, val));
}

stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.kui-drawer, .kui-back-pill')) return;
  state.dragging = true;
  state.x = clampX(e.clientX);
  state.vx = 0;
  state.lastX = e.clientX;
  state.lastTime = performance.now();
  stage.setPointerCapture(e.pointerId);
});

stage.addEventListener('pointermove', (e) => {
  if (!state.dragging) return;
  const now = performance.now();
  const dt = Math.max(0.004, (now - state.lastTime) / 1000);
  const instVx = (e.clientX - state.lastX) / dt;
  // Smooth velocity estimator for crisp flicks
  state.vx = state.vx * 0.45 + instVx * 0.55;
  state.lastX = e.clientX;
  state.lastTime = now;
  state.x = clampX(e.clientX);
});

function endDrag() {
  if (!state.dragging) return;
  state.dragging = false;
  // Cap extreme spikes
  state.vx = Math.max(-4200, Math.min(4200, state.vx));
}

stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

dividerLine.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') state.vx -= 950;
  else if (e.key === 'ArrowRight') state.vx += 950;
});

window.addEventListener('resize', () => {
  state.x = clampX(state.x);
});

initKineticDemoUI({
  title: 'Kinetic Curtain Split',
  controls: [
    { id: 'friction', type: 'range', label: 'Glide Friction', min: 0.6, max: 7, step: 0.2, value: 2.8 },
    { id: 'restitution', type: 'range', label: 'Edge Rebound', min: 0.2, max: 0.95, step: 0.05, value: 0.72 },
    { id: 'flick', type: 'button', label: 'Impulse Flick' },
    { id: 'center', type: 'button', label: 'Reset to 50%' },
  ],
  snippet: `// Inertial Curtain Divider with Edge Rebound
vx *= Math.exp(-friction * dt);
x += vx * dt;

if (x <= margin) {
  x = margin;
  vx = Math.abs(vx) * restitution;
} else if (x >= width - margin) {
  x = width - margin;
  vx = -Math.abs(vx) * restitution;
}
overlay.style.clipPath = \`inset(0 \${100 - (x / width) * 100}% 0 0)\`;`,
  onControlChange(id, value) {
    if (id === 'friction') state.friction = value;
    else if (id === 'restitution') state.restitution = value;
    else if (id === 'flick') {
      const dir = state.x > window.innerWidth * 0.5 ? -1 : 1;
      state.vx = dir * 2400;
    } else if (id === 'center') {
      state.x = window.innerWidth * 0.5;
      state.vx = 0;
    }
  },
});

let lastFrame = performance.now();
function tick(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.033);
  lastFrame = now;

  const w = window.innerWidth;
  const minX = state.edgeMargin;
  const maxX = w - state.edgeMargin;

  if (!state.dragging) {
    state.vx *= Math.exp(-state.friction * dt);
    state.x += state.vx * dt;

    if (state.x <= minX) {
      state.x = minX;
      if (Math.abs(state.vx) > 90) {
        state.vx = Math.abs(state.vx) * state.restitution;
        state.rebounds++;
        flashEdge('left');
      } else {
        state.vx = 0;
      }
    } else if (state.x >= maxX) {
      state.x = maxX;
      if (Math.abs(state.vx) > 90) {
        state.vx = -Math.abs(state.vx) * state.restitution;
        state.rebounds++;
        flashEdge('right');
      } else {
        state.vx = 0;
      }
    }

    if (Math.abs(state.vx) < 2) state.vx = 0;
  }

  const pct = (state.x / w) * 100;
  const skew = Math.max(-7, Math.min(7, state.vx * 0.0022));

  blueprintPane.style.clipPath = `inset(0 ${(100 - pct).toFixed(3)}% 0 0)`;
  dividerLine.style.transform = `translate3d(${state.x.toFixed(2)}px, 0, 0) skewX(${skew.toFixed(2)}deg)`;
  dividerLine.setAttribute('aria-valuenow', String(Math.round(pct)));

  splitReadout.textContent = `${pct.toFixed(1)}%`;
  velReadout.textContent = `${Math.round(state.vx)} px/s`;
  bounceReadout.textContent = String(state.rebounds);

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
