import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const FRAMES = [
  {
    code: 'LAYER 01',
    title: 'Perspective Entry',
    body: 'Each card sits at a discrete Z-coordinate inside a hardware-accelerated 3D perspective stage. Scroll smoothly to glide directly through the corridor.',
    accent: '#38bdf8',
    action: 'Advance to Layer 02',
    metric: 'Z = 0 px',
  },
  {
    code: 'LAYER 02',
    title: 'Atmospheric Depth',
    body: 'Distance-mapped opacity and scale falloff naturally separate foreground focus from receding frames without sacrificing text crispness on the active plane.',
    accent: '#34d399',
    action: 'Advance to Layer 03',
    metric: 'Z = -620 px',
  },
  {
    code: 'LAYER 03',
    title: 'Spring Camera Rig',
    body: 'Wheel impulses and pointer drags feed a damped spring target along Z so rapid scrolling carries momentum before locking cleanly onto each station.',
    accent: '#fbbf24',
    action: 'Advance to Layer 04',
    metric: 'Z = -1240 px',
  },
  {
    code: 'LAYER 04',
    title: 'Parallax Horizon',
    body: 'Subtle pointer-driven pitch and yaw rotate the corridor around the active focal plane, reinforcing spatial parallax across deeper cards.',
    accent: '#f472b6',
    action: 'Advance to Layer 05',
    metric: 'Z = -1860 px',
  },
  {
    code: 'LAYER 05',
    title: 'Interactive Focus Lock',
    body: 'Only the frame currently within the focal plane enables pointer events, preventing accidental clicks on cards waiting further down the tunnel.',
    accent: '#a78bfa',
    action: 'Advance to Layer 06',
    metric: 'Z = -2480 px',
  },
  {
    code: 'LAYER 06',
    title: 'Vanishing Point Terminal',
    body: 'You have reached the end of the corridor. Return directly to Layer 01 to watch all six perspective planes rush back through the viewport.',
    accent: '#fb7185',
    action: 'Return to Layer 01',
    metric: 'Z = -3100 px',
  },
];

const state = {
  spacing: 620,
  perspective: 960,
  parallax: true,
  cameraZ: 0,
  targetZ: 0,
  velZ: 0,
  rotX: 0,
  rotY: 0,
  targetRotX: 0,
  targetRotY: 0,
};

const app = document.getElementById('tunnelApp');
const viewport3d = document.getElementById('viewport3d');
const world3d = document.getElementById('world3d');
const depthNav = document.getElementById('depthNav');
const depthReadout = document.getElementById('depthReadout');

const frameEls = [];
const navDots = [];

function maxDepth() {
  return (FRAMES.length - 1) * state.spacing;
}

function goToFrame(index) {
  const clamped = ((index % FRAMES.length) + FRAMES.length) % FRAMES.length;
  state.targetZ = clamped * state.spacing;
}

FRAMES.forEach((item, idx) => {
  const el = document.createElement('article');
  el.className = 'z-frame';
  el.style.setProperty('--frame-accent', item.accent);
  el.innerHTML = `
    <div>
      <div class="frame-top">
        <span>${item.code}</span>
        <span>0${idx + 1} / 0${FRAMES.length}</span>
      </div>
      <h2>${item.title}</h2>
      <p>${item.body}</p>
    </div>
    <div class="frame-actions">
      <button type="button" class="frame-action-btn">${item.action}</button>
      <span class="frame-note">${item.metric}</span>
    </div>
  `;
  el.querySelector('.frame-action-btn').addEventListener('click', () => {
    goToFrame((idx + 1) % FRAMES.length);
  });
  world3d.appendChild(el);
  frameEls.push(el);

  const dot = document.createElement('button');
  dot.type = 'button';
  dot.className = 'depth-dot';
  dot.style.setProperty('--dot-color', item.accent);
  dot.textContent = `0${idx + 1}`;
  dot.addEventListener('click', () => goToFrame(idx));
  depthNav.appendChild(dot);
  navDots.push(dot);
});

// Wheel drives targetZ
window.addEventListener(
  'wheel',
  (e) => {
    if (e.target.closest('.kui-drawer')) return;
    state.targetZ = Math.max(0, Math.min(maxDepth(), state.targetZ + e.deltaY * 1.15));
  },
  { passive: true }
);

// Vertical touch/pointer drag
let dragging = false;
let lastY = 0;

app.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.kui-drawer') || e.target.closest('.kui-back-pill') || e.target.closest('button')) return;
  dragging = true;
  lastY = e.clientY;
});

window.addEventListener('pointermove', (e) => {
  if (state.parallax) {
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = (e.clientY / window.innerHeight) * 2 - 1;
    state.targetRotY = nx * 5.5;
    state.targetRotX = -ny * 4.5;
  } else {
    state.targetRotX = 0;
    state.targetRotY = 0;
  }

  if (!dragging) return;
  const dy = e.clientY - lastY;
  lastY = e.clientY;
  state.targetZ = Math.max(0, Math.min(maxDepth(), state.targetZ - dy * 3.2));
});

window.addEventListener('pointerup', () => {
  dragging = false;
});

window.addEventListener('keydown', (e) => {
  const currentIdx = Math.round(state.targetZ / state.spacing);
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
    goToFrame(Math.min(FRAMES.length - 1, currentIdx + 1));
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
    goToFrame(Math.max(0, currentIdx - 1));
  }
});

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  // Spring Z
  const force = (state.targetZ - state.cameraZ) * 90;
  const damp = -state.velZ * 15;
  state.velZ += (force + damp) * dt;
  state.cameraZ += state.velZ * dt;

  // Smooth parallax angles
  const lerp = Math.min(1, dt * 8);
  state.rotX += (state.targetRotX - state.rotX) * lerp;
  state.rotY += (state.targetRotY - state.rotY) * lerp;

  viewport3d.style.perspective = `${state.perspective}px`;
  world3d.style.transform = `rotateX(${state.rotX.toFixed(2)}deg) rotateY(${state.rotY.toFixed(2)}deg)`;

  const activeIdx = Math.max(0, Math.min(FRAMES.length - 1, Math.round(state.cameraZ / state.spacing)));

  frameEls.forEach((el, idx) => {
    const relZ = state.cameraZ - idx * state.spacing; // 0 when focused, negative in distance, positive behind camera
    let opacity = 1;
    if (relZ > 0) {
      opacity = Math.max(0, 1 - relZ / 260);
    } else {
      const distRatio = Math.abs(relZ) / (state.spacing * 3.2);
      opacity = Math.max(0.06, 1 - distRatio);
    }

    const isFocused = Math.abs(relZ) < state.spacing * 0.42;
    el.style.transform = `translate3d(-50%, -50%, ${relZ.toFixed(1)}px)`;
    el.style.opacity = opacity.toFixed(3);
    el.style.pointerEvents = isFocused ? 'auto' : 'none';
    el.style.visibility = relZ > 280 ? 'hidden' : 'visible';
  });

  navDots.forEach((dot, idx) => {
    dot.classList.toggle('is-active', idx === activeIdx);
  });

  depthReadout.textContent = `DEPTH: ${String(Math.round(state.cameraZ)).padStart(4, '0')} px | LAYER 0${activeIdx + 1}`;

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Scroll Perspective Tunnel',
  controls: [
    { id: 'spacing', type: 'range', label: 'Z Frame Spacing', min: 420, max: 900, step: 20, value: state.spacing, unit: 'px' },
    { id: 'perspective', type: 'range', label: 'Camera FOV', min: 520, max: 1400, step: 20, value: state.perspective, unit: 'px' },
    { id: 'parallax', type: 'toggle', label: 'Pointer Parallax', value: state.parallax },
    {
      id: 'jump',
      type: 'select',
      label: 'Jump to Layer',
      value: '0',
      options: FRAMES.map((f, i) => ({ value: String(i), label: `${f.code} - ${f.title}` })),
    },
    { id: 'next', type: 'button', label: 'Fly to Next Layer' },
  ],
  onControlChange(id, value) {
    if (id === 'spacing') {
      const currentRatio = state.targetZ / state.spacing;
      state.spacing = value;
      state.targetZ = currentRatio * state.spacing;
    }
    if (id === 'perspective') state.perspective = value;
    if (id === 'parallax') state.parallax = value;
    if (id === 'jump') goToFrame(Number(value));
    if (id === 'next') {
      const nextIdx = (Math.round(state.targetZ / state.spacing) + 1) % FRAMES.length;
      goToFrame(nextIdx);
    }
  },
  snippet: `// 3D perspective Z-tunnel transform per frame
const relZ = cameraZ - index * spacing;
const opacity = relZ > 0 ? Math.max(0, 1 - relZ / 260) : Math.max(0.06, 1 - Math.abs(relZ) / (spacing * 3.2));
frame.style.transform = \`translate3d(-50%, -50%, \${relZ}px)\`;
frame.style.opacity = opacity;`,
});
