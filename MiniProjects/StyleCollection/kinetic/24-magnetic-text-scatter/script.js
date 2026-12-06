import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const HEADLINE_LINES = ['KINETIC', 'LETTERS'];

const state = {
  radius: 170,
  strength: 95,
  stiffness: 180,
  damping: 14,
  mode: 'repel', // 'repel' | 'attract' | 'swirl'
  pointerX: -9999,
  pointerY: -9999,
  pointerActive: false,
};

const stage = document.getElementById('fieldStage');
const headlineEl = document.getElementById('scatterHeadline');
const cursorRing = document.getElementById('cursorRing');
const fieldStatus = document.getElementById('fieldStatus');

const glyphs = [];

function buildHeadline() {
  headlineEl.innerHTML = '';
  glyphs.length = 0;

  for (const lineText of HEADLINE_LINES) {
    const lineEl = document.createElement('span');
    lineEl.className = 'headline-line';

    for (const ch of lineText) {
      if (ch === ' ') {
        const sp = document.createElement('span');
        sp.className = 'glyph-space';
        sp.textContent = ' ';
        lineEl.appendChild(sp);
        continue;
      }
      const span = document.createElement('span');
      span.className = 'glyph';
      span.textContent = ch;
      lineEl.appendChild(span);

      glyphs.push({
        el: span,
        originX: 0,
        originY: 0,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        rot: 0,
        vrot: 0,
      });
    }
    headlineEl.appendChild(lineEl);
  }
  measureOrigins();
}

function measureOrigins() {
  for (const g of glyphs) {
    g.el.style.transform = 'translate3d(0,0,0) rotate(0deg)';
  }
  for (const g of glyphs) {
    const r = g.el.getBoundingClientRect();
    g.originX = r.left + r.width / 2;
    g.originY = r.top + r.height / 2;
  }
}

buildHeadline();
window.addEventListener('resize', measureOrigins);

function updateCursorRing() {
  const size = state.radius * 2;
  cursorRing.style.width = `${size}px`;
  cursorRing.style.height = `${size}px`;
  cursorRing.style.transform = `translate3d(${state.pointerX - state.radius}px, ${state.pointerY - state.radius}px, 0)`;
}

stage.addEventListener('pointermove', (e) => {
  if (e.target.closest('.kui-drawer')) {
    state.pointerActive = false;
    cursorRing.classList.remove('is-visible');
    return;
  }
  state.pointerX = e.clientX;
  state.pointerY = e.clientY;
  state.pointerActive = true;
  cursorRing.classList.add('is-visible');
  updateCursorRing();
  fieldStatus.textContent = `Mode: ${state.mode.toUpperCase()} | Radius: ${state.radius}px`;
});

stage.addEventListener('pointerleave', () => {
  state.pointerActive = false;
  cursorRing.classList.remove('is-visible');
  fieldStatus.textContent = 'Field idle: glyphs settling into alignment';
});

function triggerShockwave(cx, cy) {
  for (const g of glyphs) {
    const dx = g.originX + g.x - cx;
    const dy = g.originY + g.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const impulse = Math.max(220, 1100 - dist * 1.4);
    g.vx += (dx / dist) * impulse;
    g.vy += (dy / dist) * impulse;
    g.vrot += ((dx >= 0 ? 1 : -1) * impulse) * 0.22;
  }
}

stage.addEventListener('click', (e) => {
  if (e.target.closest('.kui-drawer') || e.target.closest('.kui-back-pill')) return;
  triggerShockwave(e.clientX, e.clientY);
});

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  for (const g of glyphs) {
    let targetX = 0;
    let targetY = 0;
    let targetRot = 0;

    if (state.pointerActive) {
      const dx = g.originX - state.pointerX;
      const dy = g.originY - state.pointerY;
      const dist = Math.hypot(dx, dy);

      if (dist < state.radius && dist > 0.01) {
        const falloff = Math.pow(1 - dist / state.radius, 1.45);
        const mag = falloff * state.strength;
        const nx = dx / dist;
        const ny = dy / dist;

        if (state.mode === 'repel') {
          targetX = nx * mag;
          targetY = ny * mag;
          targetRot = (nx * 18 - ny * 10) * falloff;
        } else if (state.mode === 'attract') {
          targetX = -nx * mag * 0.72;
          targetY = -ny * mag * 0.72;
          targetRot = (-nx * 12) * falloff;
        } else {
          // Swirl tangential vector
          targetX = -ny * mag * 0.95 + nx * mag * 0.25;
          targetY = nx * mag * 0.95 + ny * mag * 0.25;
          targetRot = 32 * falloff;
        }
      }
    }

    // Spring physics back to target
    const ax = (targetX - g.x) * state.stiffness - g.vx * state.damping;
    const ay = (targetY - g.y) * state.stiffness - g.vy * state.damping;
    const arot = (targetRot - g.rot) * (state.stiffness * 0.8) - g.vrot * state.damping;

    g.vx += ax * dt;
    g.vy += ay * dt;
    g.vrot += arot * dt;

    g.x += g.vx * dt;
    g.y += g.vy * dt;
    g.rot += g.vrot * dt;

    const disp = Math.hypot(g.x, g.y);
    g.el.style.transform = `translate3d(${g.x.toFixed(2)}px, ${g.y.toFixed(2)}px, 0) rotate(${g.rot.toFixed(2)}deg)`;

    if (disp > 4) {
      g.el.style.color = state.mode === 'attract' ? '#38bdf8' : '#ff5b37';
    } else {
      g.el.style.color = '';
    }
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Magnetic Text Scatter',
  controls: [
    { id: 'radius', type: 'range', label: 'Field Radius', min: 90, max: 300, step: 10, value: state.radius, unit: 'px' },
    { id: 'strength', type: 'range', label: 'Force Strength', min: 30, max: 180, step: 5, value: state.strength, unit: 'px' },
    { id: 'stiffness', type: 'range', label: 'Spring Return', min: 70, max: 320, step: 10, value: state.stiffness },
    {
      id: 'mode',
      type: 'select',
      label: 'Field Behavior',
      value: state.mode,
      options: [
        { value: 'repel', label: 'Magnetic Repel' },
        { value: 'attract', label: 'Gravity Attract' },
        { value: 'swirl', label: 'Vortex Swirl' },
      ],
    },
    { id: 'burst', type: 'button', label: 'Trigger Center Shockwave' },
  ],
  onControlChange(id, value) {
    if (id === 'radius') {
      state.radius = value;
      updateCursorRing();
    }
    if (id === 'strength') state.strength = value;
    if (id === 'stiffness') state.stiffness = value;
    if (id === 'mode') state.mode = value;
    if (id === 'burst') {
      triggerShockwave(window.innerWidth / 2, window.innerHeight / 2);
    }
  },
  snippet: `// Per-glyph repulsion + damped spring return
const falloff = Math.pow(1 - dist / radius, 1.45);
const tx = (dx / dist) * falloff * strength;
vx += ((tx - x) * stiffness - vx * damping) * dt;
x += vx * dt;
glyph.style.transform = \`translate3d(\${x}px, \${y}px, 0) rotate(\${rot}deg)\`;`,
});
