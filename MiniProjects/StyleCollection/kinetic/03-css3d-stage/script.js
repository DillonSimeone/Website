import { createCSS3DStage } from '../kit/css3d-stage.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const container = document.getElementById('css3d-container');

const stage = createCSS3DStage({
  container,
  perspective: 1100,
  maxTiltDeg: 14,
  panRange: 85,
  cards: [
    {
      id: 'center-console',
      x: 0,
      y: -10,
      z: 90,
      rotY: 0,
      html: `
        <div class="card-kicker">PLANE 01 · FOREGROUND</div>
        <h2 class="card-title">Live Signal Counter</h2>
        <p class="card-text">Real DOM buttons remain crisp and clickable at any 3D angle.</p>
        <button type="button" class="card-action-btn" id="pulse-btn">Send Pulse (0)</button>
      `,
    },
    {
      id: 'left-mixer',
      x: -320,
      y: 25,
      z: -40,
      rotY: 18,
      html: `
        <div class="card-kicker">PLANE 02 · LEFT WING</div>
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
      z: -30,
      rotY: -18,
      html: `
        <div class="card-kicker">PLANE 03 · RIGHT WING</div>
        <h2 class="card-title">Live Broadcast Note</h2>
        <p class="card-text">Type directly inside a rotated 3D plane:</p>
        <input type="text" class="card-input" value="DJwish Spatial Deck Ready" aria-label="Broadcast note" />
      `,
    },
    {
      id: 'deep-backdrop',
      x: 0,
      y: 165,
      z: -180,
      rotX: 12,
      html: `
        <div class="card-kicker">PLANE 04 · DEEP STAGE</div>
        <h2 class="card-title">Depth-Sorted Layer</h2>
        <p class="card-text">Automatic z-index sorting keeps closer planes above distant ones as camera yaw shifts.</p>
      `,
    },
  ],
});

// Wire interactive card controls
let pulses = 0;
const pulseBtn = document.getElementById('pulse-btn');
pulseBtn?.addEventListener('click', () => {
  pulses += 1;
  pulseBtn.textContent = `Send Pulse (${pulses})`;
});

['low', 'mid', 'air'].forEach((band) => {
  const input = document.getElementById(`eq-${band}`);
  const val = document.getElementById(`eq-${band}-val`);
  input?.addEventListener('input', () => {
    if (val) val.textContent = `${input.value}%`;
  });
});

initKineticDemoUI({
  title: '03 · CSS3D Stage',
  sourceNote: 'Inspired by DJwish',
  controls: [
    { id: 'perspective', type: 'range', label: 'Perspective', min: 500, max: 2000, step: 50, value: 1100, unit: 'px' },
    { id: 'maxTiltDeg', type: 'range', label: 'Max Tilt', min: 0, max: 28, step: 1, value: 14, unit: '°' },
    { id: 'panRange', type: 'range', label: 'Pan Range', min: 0, max: 180, step: 5, value: 85, unit: 'px' },
    { id: 'parallax', type: 'toggle', label: 'Pointer Parallax', value: true },
  ],
  onControlChange(id, val) {
    if (id === 'perspective') stage.setConfig({ perspective: val });
    if (id === 'maxTiltDeg') stage.setConfig({ maxTiltDeg: val });
    if (id === 'panRange') stage.setConfig({ panRange: val });
    if (id === 'parallax') stage.setConfig({ pointerParallax: val });
  },
  snippet: `import { createCSS3DStage } from './kit/css3d-stage.js';

const stage = createCSS3DStage({
  container: document.querySelector('#css3d-container'),
  perspective: 1100,
  cards: [
    { id: 'center', x: 0, y: 0, z: 90, html: '<h2>Interactive Card</h2>' },
    { id: 'left',   x: -320, y: 20, z: -40, rotY: 18, html: '<p>Wing</p>' },
  ],
});`,
});
