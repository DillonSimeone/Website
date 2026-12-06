import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const BANDS = [
  { hz: '24 Hz', name: 'Sub Floor', note: 'Tactile low-end foundation felt more than heard.' },
  { hz: '32 Hz', name: 'Deep Rumble', note: 'Cinema sub-harmonic extension with slow decay.' },
  { hz: '45 Hz', name: 'Kick Weight', note: 'Primary drum chest thump and low-octave mass.' },
  { hz: '63 Hz', name: 'Bass Core', note: 'Fundamental synth bass warmth and groove drive.' },
  { hz: '90 Hz', name: 'Punch', note: 'Tight rhythmic articulation for percussive hits.' },
  { hz: '125 Hz', name: 'Body', note: 'Fullness for acoustic instruments and baritone voices.' },
  { hz: '180 Hz', name: 'Warmth', note: 'Low-mid harmonic density and analog glue.' },
  { hz: '250 Hz', name: 'Wood', note: 'Cabinet resonance and close-mic timber character.' },
  { hz: '400 Hz', name: 'Mid Core', note: 'Central weight of guitars, snares, and keys.' },
  { hz: '630 Hz', name: 'Hollow', note: 'Notch zone for sculpting boxiness out of mixes.' },
  { hz: '1.0 kHz', name: 'Focus', note: 'Direct vocal intelligibility and lead cut.' },
  { hz: '2.0 kHz', name: 'Attack', note: 'Transient pick snap and consonant clarity.' },
  { hz: '3.5 kHz', name: 'Presence', note: 'Forward ear-canal sensitivity for lead focus.' },
  { hz: '6.0 kHz', name: 'Crisp', note: 'Hi-hat shimmer and acoustic string definition.' },
  { hz: '10 kHz', name: 'Brilliance', note: 'Open studio sparkle across stereo overheads.' },
  { hz: '16 kHz', name: 'Air', note: 'Ultra-high harmonic sheen and room openness.' },
];

const housing = document.getElementById('drumHousing');
const cylinder = document.getElementById('drumCylinder');
const selectedTitle = document.getElementById('selectedTitle');
const selectedDetail = document.getElementById('selectedDetail');
const statIndex = document.getElementById('statIndex');
const statVel = document.getElementById('statVel');

const COUNT = BANDS.length;
const STEP_DEG = 360 / COUNT;

const config = {
  radius: 155,
  friction: 2.8,
  detentStiffness: 180,
  perspectiveTilt: true,
};

let angle = 5 * STEP_DEG; // degrees
let angVel = 0; // deg/sec
let targetAngle = angle;
let snapping = true;

let dragging = false;
let pointerId = null;
let lastY = 0;
let lastTimePtr = 0;
let tiltX = 0;
let tiltY = 0;

const slotEls = BANDS.map((band, i) => {
  const el = document.createElement('div');
  el.className = 'drum-slot';
  el.innerHTML = `<span class="slot-hz">${band.hz}</span><span class="slot-name">${band.name}</span>`;
  cylinder.appendChild(el);
  return el;
});

function layoutCylinder() {
  slotEls.forEach((el, i) => {
    const slotAngle = i * STEP_DEG;
    el.style.transform = `rotateX(${-slotAngle}deg) translateZ(${config.radius}px)`;
  });
}

layoutCylinder();

function getIndexFromAngle(deg) {
  const raw = Math.round(deg / STEP_DEG);
  return ((raw % COUNT) + COUNT) % COUNT;
}

let lastReportedIdx = -1;

function updateSelectionUI(deg) {
  const idx = getIndexFromAngle(deg);
  if (idx !== lastReportedIdx) {
    lastReportedIdx = idx;
    const band = BANDS[idx];
    selectedTitle.textContent = `${band.hz} - ${band.name}`;
    selectedDetail.textContent = band.note;
    statIndex.textContent = `${String(idx + 1).padStart(2, '0')} / ${COUNT}`;
    slotEls.forEach((el, i) => el.classList.toggle('is-center', i === idx));
  }
}

housing.addEventListener('pointerdown', (e) => {
  dragging = true;
  snapping = false;
  pointerId = e.pointerId;
  housing.setPointerCapture(e.pointerId);
  housing.classList.add('is-dragging');
  lastY = e.clientY;
  lastTimePtr = performance.now();
  angVel = 0;
});

housing.addEventListener('pointermove', (e) => {
  const rect = housing.getBoundingClientRect();
  const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
  const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
  tiltY = nx * 8;
  tiltX = -ny * 6;

  if (!dragging || e.pointerId !== pointerId) return;
  const now = performance.now();
  const dy = e.clientY - lastY;
  const dt = Math.max(0.004, (now - lastTimePtr) / 1000);
  const deltaDeg = -dy * 0.48;
  angle += deltaDeg;
  const instVel = deltaDeg / dt;
  angVel = angVel * 0.5 + instVel * 0.5;
  lastY = e.clientY;
  lastTimePtr = now;
});

function endDrag(e) {
  if (!dragging || e.pointerId !== pointerId) return;
  dragging = false;
  pointerId = null;
  housing.classList.remove('is-dragging');
  angVel = Math.max(-1400, Math.min(1400, angVel));
  if (Math.abs(angVel) < 45) {
    targetAngle = Math.round(angle / STEP_DEG) * STEP_DEG;
    snapping = true;
  }
}

housing.addEventListener('pointerup', endDrag);
housing.addEventListener('pointercancel', endDrag);
housing.addEventListener('pointerleave', () => {
  tiltX = 0;
  tiltY = 0;
});

housing.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const dir = Math.sign(e.deltaY);
    targetAngle = Math.round(angle / STEP_DEG + dir) * STEP_DEG;
    snapping = true;
    angVel += dir * 80;
  },
  { passive: false }
);

housing.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
    e.preventDefault();
    targetAngle = Math.round(angle / STEP_DEG + 1) * STEP_DEG;
    snapping = true;
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
    e.preventDefault();
    targetAngle = Math.round(angle / STEP_DEG - 1) * STEP_DEG;
    snapping = true;
  }
});

function flickWheel() {
  snapping = false;
  angVel = 780 + Math.random() * 420;
}

let lastFrame = performance.now();
let smoothTiltX = 0;
let smoothTiltY = 0;

function tick(now) {
  const dt = Math.min(0.032, (now - lastFrame) / 1000);
  lastFrame = now;

  if (!dragging) {
    if (!snapping) {
      angle += angVel * dt;
      angVel *= Math.exp(-config.friction * dt);
      if (Math.abs(angVel) < 55) {
        targetAngle = Math.round(angle / STEP_DEG) * STEP_DEG;
        snapping = true;
      }
    } else {
      const damping = 2 * Math.sqrt(config.detentStiffness) * 0.82;
      const accel = (targetAngle - angle) * config.detentStiffness - angVel * damping;
      angVel += accel * dt;
      angle += angVel * dt;
    }
  }

  cylinder.style.transform = `translateZ(${-config.radius}px) rotateX(${angle.toFixed(2)}deg)`;

  const goalTX = config.perspectiveTilt ? tiltX + Math.max(-7, Math.min(7, -angVel * 0.008)) : 0;
  const goalTY = config.perspectiveTilt ? tiltY : 0;
  smoothTiltX += (goalTX - smoothTiltX) * Math.min(1, dt * 10);
  smoothTiltY += (goalTY - smoothTiltY) * Math.min(1, dt * 10);
  housing.style.transform = `perspective(900px) rotateX(${smoothTiltX.toFixed(2)}deg) rotateY(${smoothTiltY.toFixed(2)}deg)`;

  updateSelectionUI(angle);
  statVel.textContent = `${angVel.toFixed(1)} deg/s`;

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Kinetic Wheel Picker',
  controls: [
    { id: 'radius', type: 'range', label: 'Drum Radius', min: 115, max: 210, step: 5, value: config.radius, unit: 'px' },
    { id: 'friction', type: 'range', label: 'Coast Friction', min: 1.0, max: 6.0, step: 0.2, value: config.friction },
    { id: 'detentStiffness', type: 'range', label: 'Detent Snap', min: 80, max: 340, step: 10, value: config.detentStiffness },
    { id: 'perspectiveTilt', type: 'toggle', label: '3D Housing Tilt', value: config.perspectiveTilt },
    { id: 'spin', type: 'button', label: 'Flick Drum' },
  ],
  onControlChange(id, value) {
    if (id === 'spin') {
      flickWheel();
    } else {
      config[id] = value;
      if (id === 'radius') layoutCylinder();
    }
  },
  snippet: `// 3D cylindrical drum with momentum coast + detent snap
if (!snapping) {
  angle += angVel * dt;
  angVel *= Math.exp(-friction * dt);
  if (Math.abs(angVel) < 55) {
    targetAngle = Math.round(angle / stepDeg) * stepDeg;
    snapping = true;
  }
}
cylinder.style.transform = \`translateZ(-\${r}px) rotateX(\${angle}deg)\`;`,
});
