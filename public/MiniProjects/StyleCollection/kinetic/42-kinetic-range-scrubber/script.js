import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const scrubberZone = document.getElementById('scrubberZone');
const stringSvg = document.getElementById('stringSvg');
const trackBase = document.getElementById('trackBase');
const trackActive = document.getElementById('trackActive');
const thumbGroup = document.getElementById('thumbGroup');
const rippleRing = document.getElementById('rippleRing');
const waveformEl = document.getElementById('waveform');
const currentTimeEl = document.getElementById('currentTime');
const bendReadout = document.getElementById('bendReadout');
const velReadout = document.getElementById('velReadout');
const playBtn = document.getElementById('playBtn');

const TOTAL_SECONDS = 225; // 03:45.00
const LEFT_X = 32;
const RIGHT_X = 768;
const CENTER_Y = 90;
const BAR_COUNT = 56;

const state = {
  progress: 0.35,
  playing: false,
  dragging: false,
  bendY: 0,
  bendVel: 0,
  targetBendY: 0,
  stiffness: 420,
  damping: 7.5,
  maxBend: 68,
  rippleProgress: 1,
};

// Build decorative waveform bars
const waveBars = [];
const baseHeights = [];
for (let i = 0; i < BAR_COUNT; i++) {
  const bar = document.createElement('div');
  bar.className = 'wave-bar';
  const h = 16 + Math.abs(Math.sin(i * 0.43) * 34 + Math.cos(i * 1.15) * 18);
  baseHeights.push(h);
  bar.style.height = `${h.toFixed(1)}px`;
  waveformEl.appendChild(bar);
  waveBars.push(bar);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function triggerPluck(strength = 54) {
  state.bendY = strength;
  state.bendVel = -strength * 4;
  state.rippleProgress = 0;
}

function pointerToSvg(e) {
  const rect = stringSvg.getBoundingClientRect();
  const sx = ((e.clientX - rect.left) / rect.width) * 800;
  const sy = ((e.clientY - rect.top) / rect.height) * 180;
  return { sx, sy };
}

scrubberZone.addEventListener('pointerdown', (e) => {
  state.dragging = true;
  scrubberZone.setPointerCapture(e.pointerId);
  const { sx, sy } = pointerToSvg(e);
  state.progress = clamp((sx - LEFT_X) / (RIGHT_X - LEFT_X), 0, 1);
  state.targetBendY = clamp(sy - CENTER_Y, -state.maxBend, state.maxBend);
  state.bendY = state.targetBendY;
  state.bendVel = 0;
});

scrubberZone.addEventListener('pointermove', (e) => {
  if (!state.dragging) return;
  const { sx, sy } = pointerToSvg(e);
  state.progress = clamp((sx - LEFT_X) / (RIGHT_X - LEFT_X), 0, 1);
  const rawDy = sy - CENTER_Y;
  // Soft elastic resistance near maxBend
  const limited = state.maxBend * Math.tanh(rawDy / state.maxBend);
  state.targetBendY = limited;
  state.bendY = limited;
  state.bendVel = 0;
});

function releaseString() {
  if (!state.dragging) return;
  state.dragging = false;
  if (Math.abs(state.bendY) > 6) {
    state.rippleProgress = 0;
  }
  state.targetBendY = 0;
}

scrubberZone.addEventListener('pointerup', releaseString);
scrubberZone.addEventListener('pointercancel', releaseString);

scrubberZone.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') {
    state.progress = clamp(state.progress + 0.02, 0, 1);
    triggerPluck(18);
  } else if (e.key === 'ArrowLeft') {
    state.progress = clamp(state.progress - 0.02, 0, 1);
    triggerPluck(-18);
  } else if (e.key === ' ') {
    e.preventDefault();
    togglePlay();
  }
});

function togglePlay() {
  state.playing = !state.playing;
  playBtn.textContent = state.playing ? 'Pause' : 'Play';
}

playBtn.addEventListener('click', togglePlay);

function renderString() {
  const t = state.progress;
  const px = LEFT_X + t * (RIGHT_X - LEFT_X);

  // Quadratic Bezier control point chosen so curve passes through (px, CENTER_Y + bendY) at parameter t
  // For stability near edges, blend control X toward the thumb X
  const ctrlX = px;
  const ctrlY = CENTER_Y + state.bendY * 2;

  // Point on full quadratic curve at parameter t
  const mt = 1 - t;
  const curveX = mt * mt * LEFT_X + 2 * mt * t * ctrlX + t * t * RIGHT_X;
  const curveY = mt * mt * CENTER_Y + 2 * mt * t * ctrlY + t * t * CENTER_Y;

  // Exact De Casteljau split of quadratic Bezier for active left segment [0..t]
  const q1x = mt * LEFT_X + t * ctrlX;
  const q1y = mt * CENTER_Y + t * ctrlY;

  trackBase.setAttribute('d', `M ${LEFT_X} ${CENTER_Y} Q ${ctrlX.toFixed(2)} ${ctrlY.toFixed(2)} ${RIGHT_X} ${CENTER_Y}`);
  trackActive.setAttribute('d', `M ${LEFT_X} ${CENTER_Y} Q ${q1x.toFixed(2)} ${q1y.toFixed(2)} ${curveX.toFixed(2)} ${curveY.toFixed(2)}`);
  thumbGroup.setAttribute('transform', `translate(${curveX.toFixed(2)}, ${curveY.toFixed(2)})`);

  // Ripple ring on release
  if (state.rippleProgress < 1) {
    const r = 12 + state.rippleProgress * 46;
    rippleRing.setAttribute('cx', curveX.toFixed(2));
    rippleRing.setAttribute('cy', curveY.toFixed(2));
    rippleRing.setAttribute('r', r.toFixed(2));
    rippleRing.style.opacity = String((1 - state.rippleProgress) * 0.75);
  } else {
    rippleRing.style.opacity = '0';
  }

  // Update waveform bars with subtle harmonic vibration
  const activeIdx = Math.floor(t * BAR_COUNT);
  for (let i = 0; i < BAR_COUNT; i++) {
    const bar = waveBars[i];
    bar.classList.toggle('is-past', i <= activeIdx);
    const dist = Math.abs(i - activeIdx) / BAR_COUNT;
    const harmonic = Math.max(0, 1 - dist * 2.4) * Math.abs(state.bendY) * 0.42;
    const scaleY = 1 + harmonic / 38;
    bar.style.transform = `scaleY(${scaleY.toFixed(3)})`;
  }

  currentTimeEl.textContent = formatTime(t * TOTAL_SECONDS);
  bendReadout.textContent = `${Math.round(state.bendY)} px`;
  velReadout.textContent = `${Math.round(state.bendVel)} px/s`;
  scrubberZone.setAttribute('aria-valuenow', String(Math.round(t * 100)));
}

initKineticDemoUI({
  title: 'Kinetic Range Scrubber',
  controls: [
    { id: 'stiffness', type: 'range', label: 'String Tension', min: 140, max: 850, step: 10, value: 420 },
    { id: 'damping', type: 'range', label: 'Damping', min: 2, max: 20, step: 0.5, value: 7.5 },
    { id: 'maxBend', type: 'range', label: 'Max Pull', min: 25, max: 95, step: 5, value: 68, unit: 'px' },
    { id: 'pluck', type: 'button', label: 'Pluck String' },
  ],
  snippet: `// Plucked Guitar-String Spring Scrubber
const force = -stiffness * bendY - damping * bendVel;
bendVel += force * dt;
bendY += bendVel * dt;

// De Casteljau split at progress t
const q1x = (1 - t) * x0 + t * ctrlX;
const q1y = (1 - t) * cy + t * (cy + bendY * 2);
activePath.setAttribute('d', \`M \${x0} \${cy} Q \${q1x} \${q1y} \${thumbX} \${thumbY}\`);`,
  onControlChange(id, value) {
    if (id === 'stiffness') state.stiffness = value;
    else if (id === 'damping') state.damping = value;
    else if (id === 'maxBend') state.maxBend = value;
    else if (id === 'pluck') triggerPluck(state.maxBend * 0.8);
  },
});

let lastTime = performance.now();
function tick(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  if (state.playing && !state.dragging) {
    state.progress += dt / 36;
    if (state.progress > 1) state.progress = 0;
  }

  if (!state.dragging) {
    // Sub-step spring integration for crisp high-frequency oscillation
    const steps = 3;
    const subDt = dt / steps;
    for (let s = 0; s < steps; s++) {
      const accel = -state.stiffness * state.bendY - state.damping * state.bendVel;
      state.bendVel += accel * subDt;
      state.bendY += state.bendVel * subDt;
    }
    if (Math.abs(state.bendY) < 0.05 && Math.abs(state.bendVel) < 0.05) {
      state.bendY = 0;
      state.bendVel = 0;
    }
  }

  if (state.rippleProgress < 1) {
    state.rippleProgress = Math.min(1, state.rippleProgress + dt * 2.4);
  }

  renderString();
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
