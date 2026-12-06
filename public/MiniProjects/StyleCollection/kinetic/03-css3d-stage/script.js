import { createCSS3DStage } from '../kit/css3d-stage.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const container = document.getElementById('css3d-container');
const hintEl = document.getElementById('stage-hint');

const stage = createCSS3DStage({
  container,
  perspective: 1100,
  maxTiltDeg: 14,
  panRange: 85,
  clickToFocus: true,
  onFocusChange(focusedId) {
    if (!hintEl) return;
    hintEl.textContent = focusedId
      ? `Focused: ${focusedId} - click another card, click background, or press Esc to reset.`
      : 'Move pointer to pan & tilt - click any card (including rear layers) to bring it forward. Press Esc or click background to reset.';
  },
  cards: [
    {
      id: 'center-console',
      x: 0,
      y: -15,
      z: 90,
      rotY: 0,
      html: `
        <div class="card-kicker">PLANE 01 - FOREGROUND</div>
        <h2 class="card-title">Live Signal Counter</h2>
        <p class="card-text">Real DOM buttons remain crisp and clickable at any 3D angle.</p>
        <button type="button" class="card-action-btn" id="pulse-btn">Send Pulse (0)</button>
      `,
    },
    {
      id: 'left-mixer',
      x: -320,
      y: 20,
      z: -40,
      rotY: 18,
      html: `
        <div class="card-kicker">PLANE 02 - LEFT WING</div>
        <h2 class="card-title">Spectral Mixer</h2>
        <div class="eq-row">
          <label><span>LOW</span><span id="eq-low-val">72%</span></label>
          <input type="range" min="0" max="100" value="72" id="eq-low" />
          <label><span>MID</span><span id="eq-mid-val">54%</span></label>
          <input type="range" min="0" max="100" value="54" id="eq-mid" />
          <label><span>AIR</span><span id="eq-air-val">88%</span></label>
          <input type="range" min="0" max="100" value="88" id="eq-air" />
        </div>
      `,
    },
    {
      id: 'right-notes',
      x: 320,
      y: -30,
      z: -35,
      rotY: -18,
      html: `
        <div class="card-kicker">PLANE 03 - RIGHT WING</div>
        <h2 class="card-title">Live Broadcast Note</h2>
        <p class="card-text">Type directly inside a rotated 3D plane:</p>
        <input type="text" class="card-input" value="Spatial Deck Ready" aria-label="Broadcast note" />
      `,
    },
    {
      id: 'deep-backdrop',
      x: 0,
      y: 165,
      z: -160,
      rotX: 12,
      html: `
        <div class="card-kicker">PLANE 04 - REAR LAYER</div>
        <h2 class="card-title">Depth-Sorted Layer</h2>
        <p class="card-text">Even deep background planes stay 100% hit-testable and glide forward on click.</p>
        <button type="button" class="card-action-btn" id="rear-ping-btn">Ping Rear Layer (0)</button>
      `,
    },
  ],
});

// Wire interactive card controls
let pulses = 0;
const pulseBtn = document.getElementById('pulse-btn');
pulseBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  pulses += 1;
  pulseBtn.textContent = `Send Pulse (${pulses})`;
});

let rearPings = 0;
const rearPingBtn = document.getElementById('rear-ping-btn');
rearPingBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  rearPings += 1;
  rearPingBtn.textContent = `Ping Rear Layer (${rearPings})`;
  stage.focusCard('deep-backdrop');
});

['low', 'mid', 'air'].forEach((band) => {
  const input = document.getElementById(`eq-${band}`);
  const val = document.getElementById(`eq-${band}-val`);
  input?.addEventListener('input', () => {
    if (val) val.textContent = `${input.value}%`;
  });
});

initKineticDemoUI({
  title: '03 - CSS3D Stage',
  controls: [
    { id: 'perspective', type: 'range', label: 'Perspective', min: 500, max: 2000, step: 50, value: 1100, unit: 'px' },
    { id: 'maxTiltDeg', type: 'range', label: 'Max Tilt', min: 0, max: 28, step: 1, value: 14, unit: 'deg' },
    { id: 'panRange', type: 'range', label: 'Pan Range', min: 0, max: 180, step: 5, value: 85, unit: 'px' },
    { id: 'parallax', type: 'toggle', label: 'Pointer Parallax', value: true },
    { id: 'resetFocus', type: 'button', label: 'Reset Card Focus' },
  ],
  onControlChange(id, val) {
    if (id === 'perspective') stage.setConfig({ perspective: val });
    if (id === 'maxTiltDeg') stage.setConfig({ maxTiltDeg: val });
    if (id === 'panRange') stage.setConfig({ panRange: val });
    if (id === 'parallax') stage.setConfig({ pointerParallax: val });
    if (id === 'resetFocus') stage.resetFocus();
  },
  snippet: `import { createCSS3DStage } from './kit/css3d-stage.js';

const stage = createCSS3DStage({
  container: document.querySelector('#css3d-container'),
  perspective: 1100,
  clickToFocus: true,
  cards: [
    { id: 'center', x: 0, y: 0, z: 90, html: '<h2>Interactive Card</h2>' },
    { id: 'rear',   x: 0, y: 160, z: -160, html: '<p>Rear Layer</p>' },
  ],
});`,
});
