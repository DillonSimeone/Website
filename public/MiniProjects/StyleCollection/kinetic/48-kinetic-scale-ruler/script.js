import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const rulerShell = document.getElementById('rulerShell');
const canvas = document.getElementById('rulerCanvas');
const ctx = canvas.getContext('2d');
const centerReticle = document.getElementById('centerReticle');
const valueDisplay = document.getElementById('valueDisplay');
const unitDisplay = document.getElementById('unitDisplay');
const zoomReadout = document.getElementById('zoomReadout');
const stepReadout = document.getElementById('stepReadout');
const detentReadout = document.getElementById('detentReadout');

const state = {
  value: 0,           // current world coordinate at center hairline
  vel: 0,             // world units / sec
  pxPerUnit: 12,      // zoom factor (pixels per 1 world unit)
  targetPxPerUnit: 12,
  friction: 3.4,
  snapEnabled: true,
  unit: 'mm',
  dragging: false,
  lastX: 0,
  lastTime: 0,
  targetJump: null,
  w: 800,
  h: 196,
};

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const r = rulerShell.getBoundingClientRect();
  state.w = r.width;
  state.h = r.height;
  canvas.width = Math.floor(state.w * dpr);
  canvas.height = Math.floor(state.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function getMajorStep(pxPerUnit) {
  // Choose a clean 1 / 2 / 5 * 10^n major tick interval (~90-160px apart)
  const rawStep = 110 / pxPerUnit;
  const pow = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / pow;
  if (norm < 1.5) return pow;
  if (norm < 3.5) return 2 * pow;
  if (norm < 7.5) return 5 * pow;
  return 10 * pow;
}

function formatTickLabel(val, majorStep) {
  const decimals = majorStep < 1 ? Math.min(3, Math.ceil(-Math.log10(majorStep))) : 0;
  const clean = Math.abs(val) < 1e-9 ? 0 : val;
  return clean.toFixed(decimals);
}

rulerShell.addEventListener('pointerdown', (e) => {
  state.dragging = true;
  state.targetJump = null;
  state.vel = 0;
  state.lastX = e.clientX;
  state.lastTime = performance.now();
  rulerShell.setPointerCapture(e.pointerId);
});

rulerShell.addEventListener('pointermove', (e) => {
  if (!state.dragging) return;
  const now = performance.now();
  const dt = Math.max(0.004, (now - state.lastTime) / 1000);
  const dx = e.clientX - state.lastX;
  const dVal = -dx / state.pxPerUnit;
  state.value += dVal;
  const instVel = dVal / dt;
  state.vel = state.vel * 0.45 + instVel * 0.55;
  state.lastX = e.clientX;
  state.lastTime = now;
});

function endDrag() {
  state.dragging = false;
}

rulerShell.addEventListener('pointerup', endDrag);
rulerShell.addEventListener('pointercancel', endDrag);

rulerShell.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      state.targetJump = null;
      state.vel += (e.deltaX / state.pxPerUnit) * 6;
    } else {
      const factor = Math.exp(-e.deltaY * 0.0014);
      state.targetPxPerUnit = Math.max(0.4, Math.min(180, state.targetPxPerUnit * factor));
      ui.setControlValue('zoom', Number((state.targetPxPerUnit / 12).toFixed(2)));
    }
  },
  { passive: false }
);

document.querySelectorAll('.jump-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.vel = 0;
    if (btn.dataset.zero) {
      state.targetJump = 0;
    } else {
      const delta = parseFloat(btn.dataset.delta);
      const base = state.targetJump !== null ? state.targetJump : state.value;
      state.targetJump = Math.round((base + delta) * 100) / 100;
    }
  });
});

window.addEventListener('resize', resize);

const ui = initKineticDemoUI({
  title: 'Kinetic Scale Ruler',
  controls: [
    { id: 'zoom', type: 'range', label: 'Zoom Scale', min: 0.1, max: 10, step: 0.05, value: 1, unit: 'x' },
    { id: 'friction', type: 'range', label: 'Flick Friction', min: 1, max: 8, step: 0.2, value: 3.4 },
    { id: 'snap', type: 'toggle', label: 'Major-Tick Detents', value: true },
    {
      id: 'unit',
      type: 'select',
      label: 'Unit',
      value: 'mm',
      options: ['mm', 'px', 'deg'],
    },
    { id: 'zero', type: 'button', label: 'Return to Zero' },
  ],
  snippet: `// Infinite Ruler with Inertial Flick & Major-Tick Detent
vel *= Math.exp(-friction * dt);
value += vel * dt;

if (snapEnabled && Math.abs(vel) < majorStep * 0.6) {
  const nearest = Math.round(value / majorStep) * majorStep;
  value += (nearest - value) * Math.min(1, dt * 12);
}`,
  onControlChange(id, value) {
    if (id === 'zoom') state.targetPxPerUnit = Math.max(0.4, value * 12);
    else if (id === 'friction') state.friction = value;
    else if (id === 'snap') state.snapEnabled = Boolean(value);
    else if (id === 'unit') {
      state.unit = value;
      unitDisplay.textContent = value;
    } else if (id === 'zero') {
      state.vel = 0;
      state.targetJump = 0;
    }
  },
});

resize();

function drawRuler(majorStep) {
  const w = state.w;
  const h = state.h;
  const cx = w * 0.5;
  ctx.clearRect(0, 0, w, h);

  // Subtle horizontal rail
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - 42);
  ctx.lineTo(w, h - 42);
  ctx.stroke();

  const minorStep = majorStep / 10;
  const halfUnits = cx / state.pxPerUnit;
  const startIndex = Math.floor((state.value - halfUnits) / minorStep) - 2;
  const endIndex = Math.ceil((state.value + halfUnits) / minorStep) + 2;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';

  for (let i = startIndex; i <= endIndex; i++) {
    const tickVal = i * minorStep;
    const x = cx + (tickVal - state.value) * state.pxPerUnit;
    if (x < -40 || x > w + 40) continue;

    const isMajor = i % 10 === 0;
    const isMid = !isMajor && i % 5 === 0;
    const distFromCenter = Math.abs(x - cx);
    const proximity = Math.max(0, 1 - distFromCenter / (w * 0.5));

    let tickH = 22;
    let stroke = `rgba(148, 163, 184, ${(0.22 + proximity * 0.25).toFixed(2)})`;
    let lineW = 1;

    if (isMajor) {
      tickH = 68;
      stroke = distFromCenter < 14
        ? '#38bdf8'
        : `rgba(248, 250, 252, ${(0.45 + proximity * 0.5).toFixed(2)})`;
      lineW = 1.6;
    } else if (isMid) {
      tickH = 42;
      stroke = `rgba(148, 163, 184, ${(0.35 + proximity * 0.4).toFixed(2)})`;
      lineW = 1.25;
    }

    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.moveTo(x, h - 42);
    ctx.lineTo(x, h - 42 - tickH);
    ctx.stroke();

    if (isMajor) {
      ctx.fillStyle = distFromCenter < 14 ? '#38bdf8' : `rgba(203, 213, 225, ${(0.45 + proximity * 0.5).toFixed(2)})`;
      ctx.fillText(formatTickLabel(tickVal, majorStep), x, h - 30);
    }
  }

  // Edge fade vignette
  const leftGrad = ctx.createLinearGradient(0, 0, 72, 0);
  leftGrad.addColorStop(0, 'rgba(9, 13, 24, 0.96)');
  leftGrad.addColorStop(1, 'rgba(9, 13, 24, 0)');
  ctx.fillStyle = leftGrad;
  ctx.fillRect(0, 0, 72, h);

  const rightGrad = ctx.createLinearGradient(w - 72, 0, w, 0);
  rightGrad.addColorStop(0, 'rgba(9, 13, 24, 0)');
  rightGrad.addColorStop(1, 'rgba(9, 13, 24, 0.96)');
  ctx.fillStyle = rightGrad;
  ctx.fillRect(w - 72, 0, 72, h);
}

let lastFrame = performance.now();
function tick(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.033);
  lastFrame = now;

  // Smooth zoom interpolation
  state.pxPerUnit += (state.targetPxPerUnit - state.pxPerUnit) * Math.min(1, dt * 11);
  const majorStep = getMajorStep(state.pxPerUnit);
  let snapped = false;

  if (!state.dragging) {
    if (state.targetJump !== null) {
      const diff = state.targetJump - state.value;
      state.value += diff * Math.min(1, dt * 10);
      if (Math.abs(diff) < majorStep * 0.002) {
        state.value = state.targetJump;
        state.targetJump = null;
      }
    } else {
      state.vel *= Math.exp(-state.friction * dt);
      state.value += state.vel * dt;

      if (state.snapEnabled && Math.abs(state.vel) < majorStep * 0.65) {
        const nearest = Math.round(state.value / majorStep) * majorStep;
        const err = nearest - state.value;
        state.value += err * Math.min(1, dt * 12);
        state.vel *= Math.exp(-10 * dt);
        if (Math.abs(err) < majorStep * 0.02) {
          snapped = true;
        }
      }
      if (Math.abs(state.vel) < 0.0005) state.vel = 0;
    }
  }

  drawRuler(majorStep);

  centerReticle.classList.toggle('is-snapped', snapped);
  const cleanVal = Math.abs(state.value) < 0.005 ? 0 : state.value;
  valueDisplay.textContent = cleanVal.toFixed(2);
  zoomReadout.textContent = `${(state.pxPerUnit / 12).toFixed(2)}x`;
  stepReadout.textContent = `${formatTickLabel(majorStep, majorStep)} ${state.unit}`;
  detentReadout.textContent = !state.snapEnabled ? 'Free' : snapped ? 'Locked' : 'Gliding';

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
