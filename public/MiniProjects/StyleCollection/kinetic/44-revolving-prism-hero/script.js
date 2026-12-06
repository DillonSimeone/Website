import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const prismViewport = document.getElementById('prismViewport');
const prismCube = document.getElementById('prismCube');
const faces = Array.from(prismCube.querySelectorAll('.prism-face'));
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const dots = Array.from(document.querySelectorAll('.dot'));

const state = {
  axis: 'horizontal',
  stepIndex: 0,
  angle: 0,
  targetAngle: 0,
  velocity: 0,
  stiffness: 170,
  damping: 14,
  dragging: false,
  dragStartPos: 0,
  dragStartAngle: 0,
  wheelLock: 0,
};

function getRadius() {
  return state.axis === 'horizontal'
    ? prismViewport.clientWidth / 2
    : prismViewport.clientHeight / 2;
}

function layoutFaces() {
  const r = getRadius();
  faces.forEach((face, i) => {
    const deg = i * 90;
    if (state.axis === 'horizontal') {
      face.style.transform = `rotateY(${deg}deg) translateZ(${r.toFixed(1)}px)`;
    } else {
      face.style.transform = `rotateX(${-deg}deg) translateZ(${r.toFixed(1)}px)`;
    }
  });
}

function updateDots() {
  const activeFace = ((state.stepIndex % 4) + 4) % 4;
  dots.forEach((dot, i) => {
    dot.classList.toggle('is-active', i === activeFace);
  });
}

function goToStep(newStep) {
  state.stepIndex = newStep;
  state.targetAngle = newStep * -90;
  updateDots();
}

prevBtn.addEventListener('click', () => goToStep(state.stepIndex - 1));
nextBtn.addEventListener('click', () => goToStep(state.stepIndex + 1));

dots.forEach((dot) => {
  dot.addEventListener('click', () => {
    const desired = parseInt(dot.dataset.face, 10);
    const currentMod = ((state.stepIndex % 4) + 4) % 4;
    let delta = desired - currentMod;
    if (delta > 2) delta -= 4;
    if (delta < -2) delta += 4;
    goToStep(state.stepIndex + delta);
  });
});

prismViewport.addEventListener('pointerdown', (e) => {
  state.dragging = true;
  state.dragStartPos = state.axis === 'horizontal' ? e.clientX : e.clientY;
  state.dragStartAngle = state.angle;
  state.velocity = 0;
  prismViewport.setPointerCapture(e.pointerId);
});

prismViewport.addEventListener('pointermove', (e) => {
  if (!state.dragging) return;
  const pos = state.axis === 'horizontal' ? e.clientX : e.clientY;
  const delta = pos - state.dragStartPos;
  const span = state.axis === 'horizontal' ? prismViewport.clientWidth : prismViewport.clientHeight;
  const deg = (delta / Math.max(240, span)) * 135;
  state.angle = state.dragStartAngle + (state.axis === 'horizontal' ? deg : -deg);
  state.targetAngle = state.angle;
});

function endDrag() {
  if (!state.dragging) return;
  state.dragging = false;
  const snappedStep = Math.round(-state.angle / 90);
  goToStep(snappedStep);
}

prismViewport.addEventListener('pointerup', endDrag);
prismViewport.addEventListener('pointercancel', endDrag);

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    goToStep(state.stepIndex + 1);
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    goToStep(state.stepIndex - 1);
  }
});

window.addEventListener(
  'wheel',
  (e) => {
    if (e.target.closest('.kui-drawer')) return;
    const now = performance.now();
    if (now - state.wheelLock < 320) return;
    if (Math.abs(e.deltaY) > 18 || Math.abs(e.deltaX) > 18) {
      state.wheelLock = now;
      const dir = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) > 0 ? 1 : -1;
      goToStep(state.stepIndex + dir);
    }
  },
  { passive: true }
);

window.addEventListener('resize', layoutFaces);

initKineticDemoUI({
  title: 'Revolving Prism Hero',
  controls: [
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 70, max: 340, step: 10, value: 170 },
    { id: 'damping', type: 'range', label: 'Spring Damping', min: 6, max: 28, step: 1, value: 14 },
    {
      id: 'axis',
      type: 'select',
      label: 'Rotation Axis',
      value: 'horizontal',
      options: [
        { value: 'horizontal', label: 'Horizontal (Yaw)' },
        { value: 'vertical', label: 'Vertical (Pitch)' },
      ],
    },
    { id: 'next', type: 'button', label: 'Revolve +90 deg' },
  ],
  snippet: `// 4-Sided 3D Prism Spring Rotation
const force = (targetAngle - angle) * stiffness;
velocity += (force - velocity * damping) * dt;
angle += velocity * dt;

// Recede slightly during mid-turn so prism corners never clip
const midTurn = Math.abs(Math.sin((angle * Math.PI) / 90));
const z = -radius - midTurn * 110;
cube.style.transform = \`translateZ(\${z}px) rotateY(\${angle}deg)\`;`,
  onControlChange(id, value) {
    if (id === 'stiffness') state.stiffness = value;
    else if (id === 'damping') state.damping = value;
    else if (id === 'axis') {
      state.axis = value;
      layoutFaces();
    } else if (id === 'next') {
      goToStep(state.stepIndex + 1);
    }
  },
});

layoutFaces();

let lastTime = performance.now();
function tick(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  if (!state.dragging) {
    const force = (state.targetAngle - state.angle) * state.stiffness;
    state.velocity += (force - state.velocity * state.damping) * dt;
    state.angle += state.velocity * dt;
  }

  const r = getRadius();
  const midTurn = Math.abs(Math.sin((state.angle * Math.PI) / 90));
  const zOffset = -r - midTurn * 95;

  if (state.axis === 'horizontal') {
    prismCube.style.transform = `translateZ(${zOffset.toFixed(1)}px) rotateY(${state.angle.toFixed(2)}deg)`;
  } else {
    prismCube.style.transform = `translateZ(${zOffset.toFixed(1)}px) rotateX(${(-state.angle).toFixed(2)}deg)`;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
