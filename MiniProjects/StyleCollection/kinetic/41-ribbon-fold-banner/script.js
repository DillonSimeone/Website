import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const viewport = document.getElementById('viewport');
const ribbonStack = document.getElementById('ribbonStack');
const foldReadout = document.getElementById('foldReadout');
const angleReadout = document.getElementById('angleReadout');
const ratioReadout = document.getElementById('ratioReadout');

const state = {
  targetFold: 0.58,
  fold: 0.58,
  velocity: 0,
  panels: 6,
  perspective: 1100,
  tiltX: 0,
  tiltY: 0,
  targetTiltX: 0,
  targetTiltY: 0,
  dragging: false,
  dragStartY: 0,
  dragStartFold: 0.58,
};

let panelNodes = [];

const POSTER_HTML = `
  <div class="poster-copy">
    <span class="poster-kicker">KINETIC SPECIMEN 041</span>
    <h2 class="poster-title">FOLDED<br /><span>GEOMETRY</span></h2>
    <p class="poster-sub">
      Continuous typographic surface segmented across hinged 3D accordion planes with real-time crease shading.
    </p>
    <div class="poster-meta">
      <span>Z-AXIS PLEAT</span>
      <span>60 FPS SPRING</span>
    </div>
  </div>
  <div class="poster-art" aria-hidden="true">
    <div class="art-rings">
      <div class="art-core"></div>
    </div>
  </div>
`;

function buildPanels(count) {
  ribbonStack.innerHTML = '';
  panelNodes = [];
  const totalHeight = ribbonStack.clientHeight || 420;
  const segH = totalHeight / count;

  for (let i = 0; i < count; i++) {
    const panel = document.createElement('div');
    panel.className = 'ribbon-panel';
    panel.style.height = `${segH}px`;

    const poster = document.createElement('div');
    poster.className = 'panel-poster';
    poster.style.height = `${totalHeight}px`;
    poster.style.top = `${-i * segH}px`;
    poster.innerHTML = POSTER_HTML;

    const shade = document.createElement('div');
    shade.className = 'panel-shade';

    panel.appendChild(poster);
    panel.appendChild(shade);

    if (i > 0) {
      const crease = document.createElement('div');
      crease.className = 'panel-crease';
      panel.appendChild(crease);
    }

    ribbonStack.appendChild(panel);
    panelNodes.push({ panel, shade, index: i });
  }
}

function updateLayout() {
  const count = panelNodes.length;
  if (!count) return;

  const totalHeight = ribbonStack.clientHeight || 420;
  const segH = totalHeight / count;
  const maxAngleDeg = 76;
  const angleDeg = state.fold * maxAngleDeg;
  const rad = (angleDeg * Math.PI) / 180;

  const projectedSegH = segH * Math.cos(rad);
  const depthStep = segH * Math.sin(rad);
  const totalProjectedH = projectedSegH * count;
  const yOffset = (totalHeight - totalProjectedH) * 0.5;

  for (let i = 0; i < count; i++) {
    const { panel, shade } = panelNodes[i];
    const isEven = i % 2 === 0;
    const y = yOffset + i * projectedSegH;
    const z = isEven ? 0 : depthStep;
    const rotX = isEven ? -angleDeg : angleDeg;

    panel.style.height = `${segH + 0.5}px`;
    panel.style.transform = `translate3d(0, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateX(${rotX.toFixed(2)}deg)`;

    const intensity = state.fold;
    if (isEven) {
      const alpha = (intensity * 0.48).toFixed(3);
      shade.style.background = `linear-gradient(180deg, rgba(2, 6, 23, ${alpha}), rgba(2, 6, 23, ${(intensity * 0.14).toFixed(3)}))`;
    } else {
      const hi = (intensity * 0.18).toFixed(3);
      const lo = (intensity * 0.34).toFixed(3);
      shade.style.background = `linear-gradient(180deg, rgba(255, 255, 255, ${hi}), rgba(2, 6, 23, ${lo}))`;
    }
  }

  ribbonStack.style.transform = `rotateX(${state.tiltX.toFixed(2)}deg) rotateY(${state.tiltY.toFixed(2)}deg)`;

  foldReadout.textContent = `${Math.round(state.fold * 100)}%`;
  angleReadout.textContent = `${Math.round(angleDeg)} deg`;
  ratioReadout.textContent = `${Math.round(Math.cos(rad) * 100)}%`;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function setTargetFold(val, syncUI = true) {
  state.targetFold = clamp(val, 0, 1);
  if (syncUI && ui) {
    ui.setControlValue('fold', Math.round(state.targetFold * 100));
  }
}

viewport.addEventListener('pointerdown', (e) => {
  state.dragging = true;
  state.dragStartY = e.clientY;
  state.dragStartFold = state.targetFold;
  viewport.setPointerCapture(e.pointerId);
});

viewport.addEventListener('pointermove', (e) => {
  const rect = viewport.getBoundingClientRect();
  const nx = (e.clientX - rect.left) / rect.width - 0.5;
  const ny = (e.clientY - rect.top) / rect.height - 0.5;
  state.targetTiltY = nx * 16;
  state.targetTiltX = -ny * 10;

  if (state.dragging) {
    const dy = e.clientY - state.dragStartY;
    setTargetFold(state.dragStartFold - dy / 260, true);
  }
});

viewport.addEventListener('pointerup', () => {
  state.dragging = false;
});

viewport.addEventListener('pointerleave', () => {
  state.targetTiltX = 0;
  state.targetTiltY = 0;
});

window.addEventListener(
  'wheel',
  (e) => {
    if (e.target.closest('.kui-drawer')) return;
    e.preventDefault();
    setTargetFold(state.targetFold + e.deltaY * 0.0008, true);
  },
  { passive: false }
);

window.addEventListener('resize', () => {
  buildPanels(state.panels);
  updateLayout();
});

const ui = initKineticDemoUI({
  title: 'Ribbon Fold Banner',
  controls: [
    { id: 'fold', type: 'range', label: 'Fold Depth', min: 0, max: 100, step: 1, value: 58, unit: '%' },
    {
      id: 'panels',
      type: 'select',
      label: 'Pleat Segments',
      value: '6',
      options: [
        { value: '4', label: '4 Panels' },
        { value: '6', label: '6 Panels' },
        { value: '8', label: '8 Panels' },
      ],
    },
    { id: 'perspective', type: 'range', label: 'Perspective', min: 650, max: 1800, step: 50, value: 1100, unit: 'px' },
    { id: 'toggleFold', type: 'button', label: 'Unfold Flat / Pleat' },
  ],
  snippet: `// 3D Z-Fold Ribbon Geometry
const rad = (fold * 76 * Math.PI) / 180;
const projH = segH * Math.cos(rad);
const depth = segH * Math.sin(rad);

panels.forEach((panel, i) => {
  const even = i % 2 === 0;
  const y = yOffset + i * projH;
  const z = even ? 0 : depth;
  const rx = even ? -fold * 76 : fold * 76;
  panel.style.transform = \`translate3d(0,\${y}px,\${z}px) rotateX(\${rx}deg)\`;
});`,
  onControlChange(id, value) {
    if (id === 'fold') {
      setTargetFold(value / 100, false);
    } else if (id === 'panels') {
      state.panels = parseInt(value, 10);
      buildPanels(state.panels);
      updateLayout();
    } else if (id === 'perspective') {
      state.perspective = value;
      document.documentElement.style.setProperty('--perspective', `${value}px`);
    } else if (id === 'toggleFold') {
      setTargetFold(state.targetFold > 0.25 ? 0 : 0.78, true);
    }
  },
});

buildPanels(state.panels);

let lastTime = performance.now();
function tick(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  // Critically tuned spring for fold depth
  const stiffness = 140;
  const damping = 18;
  const force = (state.targetFold - state.fold) * stiffness;
  state.velocity += (force - state.velocity * damping) * dt;
  state.fold = clamp(state.fold + state.velocity * dt, 0, 1);

  state.tiltX += (state.targetTiltX - state.tiltX) * Math.min(1, dt * 8);
  state.tiltY += (state.targetTiltY - state.tiltY) * Math.min(1, dt * 8);

  updateLayout();
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
