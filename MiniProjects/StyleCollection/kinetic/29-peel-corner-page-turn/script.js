import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const SHEETS = [
  {
    issue: 'EDITION 01',
    section: 'TACTILE PAPER',
    headline: 'Geometry of a Curled Corner',
    lead: 'Dragging the lower-right corner constructs a live perpendicular bisector between the corner anchor and your pointer, slicing the top sheet cleanly along the crease.',
    statLabel: 'FOLD PRECISION',
    statValue: '0.1 deg',
    bg: '#f5f0e6',
    ink: '#18181b',
    accentBg: '#e7decb',
    flapBg: 'linear-gradient(135deg, #fffdf9, #dfd6c3 55%, #b8ae99)',
  },
  {
    issue: 'EDITION 02',
    section: 'OPTICAL DEPTH',
    headline: 'Crease Shadow & Paper Grain',
    lead: 'As the sheet lifts away from the stack, a dynamic shadow gradient tracks the fold vector while the reflected underside catches ambient studio light.',
    statLabel: 'LAYER STACK',
    statValue: '4 SHEETS',
    bg: '#161b26',
    ink: '#f1f5f9',
    accentBg: '#202838',
    flapBg: 'linear-gradient(135deg, #334155, #1e293b 55%, #0f172a)',
  },
  {
    issue: 'EDITION 03',
    section: 'SPRING RELEASE',
    headline: 'Commit or Snap Back',
    lead: 'Release past the threshold to let momentum carry the full sheet off the desk, or let go early to watch the corner spring cleanly back into alignment.',
    statLabel: 'THRESHOLD',
    statValue: '42 %',
    bg: '#ece8df',
    ink: '#1c1917',
    accentBg: '#dcd5c6',
    flapBg: 'linear-gradient(135deg, #faf8f4, #d6cec0 55%, #aba293)',
  },
  {
    issue: 'EDITION 04',
    section: 'EDITORIAL MOTION',
    headline: 'Continuous Stack Loop',
    lead: 'Every completed turn promotes the underlying sheet seamlessly to the top plane and stages the next editorial spread underneath with zero layout jump.',
    statLabel: 'LOOP STATE',
    statValue: 'INFINITE',
    bg: '#1e1b18',
    ink: '#f5f0e6',
    accentBg: '#2c2723',
    flapBg: 'linear-gradient(135deg, #44403c, #292524 55%, #1c1917)',
  },
];

const state = {
  index: 0,
  shadowStrength: 0.42,
  threshold: 0.42,
  cornerPeek: true,
  dragging: false,
  hoveringCorner: false,
  completing: false,
  // Corner tip coordinates in sheet space (W, H when flat)
  tipX: 0,
  tipY: 0,
  targetX: 0,
  targetY: 0,
  vx: 0,
  vy: 0,
};

const stage = document.getElementById('bookStage');
const underSheet = document.getElementById('underSheet');
const topSheet = document.getElementById('topSheet');
const foldShadow = document.getElementById('foldShadow');
const foldFlap = document.getElementById('foldFlap');
const foldFlapSheen = foldFlap.querySelector('.fold-flap-sheen');
const cornerHitbox = document.getElementById('cornerHitbox');
const pageCounter = document.getElementById('pageCounter');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');

function sheetHTML(item, num) {
  return `
    <div class="sheet-top-meta">
      <span>${item.issue}</span>
      <span>${item.section}</span>
    </div>
    <div class="sheet-body">
      <div>
        <h2 class="sheet-headline">${item.headline}</h2>
        <p class="sheet-lead">${item.lead}</p>
      </div>
      <div class="sheet-figure" style="background:${item.accentBg}">
        <span class="sheet-figure-code">${item.statLabel}</span>
        <span class="sheet-figure-stat">${item.statValue}</span>
      </div>
    </div>
    <div class="sheet-footer">
      <span>ARCHIVAL SHEET 0${num + 1}</span>
      <span>DRAG LOWER-RIGHT CORNER</span>
    </div>
  `;
}

function renderSheets() {
  const cur = SHEETS[state.index];
  const nextIdx = (state.index + 1) % SHEETS.length;
  const nxt = SHEETS[nextIdx];

  topSheet.style.background = cur.bg;
  topSheet.style.color = cur.ink;
  topSheet.innerHTML = sheetHTML(cur, state.index);

  underSheet.style.background = nxt.bg;
  underSheet.style.color = nxt.ink;
  underSheet.innerHTML = sheetHTML(nxt, nextIdx);

  foldFlapSheen.style.background = cur.flapBg;
  pageCounter.textContent = `SHEET 0${state.index + 1} / 0${SHEETS.length}`;
}

function getStageSize() {
  return { w: stage.clientWidth || 760, h: stage.clientHeight || 500 };
}

function resetTipFlat() {
  const { w, h } = getStageSize();
  state.tipX = w;
  state.tipY = h;
  state.targetX = w;
  state.targetY = h;
  state.vx = 0;
  state.vy = 0;
}

function applyPeelGeometry(px, py) {
  const { w, h } = getStageSize();
  const dx = w - px;
  const dy = h - py;
  const dist = Math.hypot(dx, dy);

  if (dist < 1.5) {
    topSheet.style.clipPath = 'none';
    foldFlap.style.opacity = '0';
    foldShadow.style.opacity = '0';
    return;
  }

  // Perpendicular bisector between corner C=(w,h) and tip P=(px,py)
  // Midpoint M = ((w+px)/2, (h+py)/2), normal n = (dx, dy)
  // Line equation: dx * (x - mx) + dy * (y - my) = 0
  const mx = (w + px) * 0.5;
  const my = (h + py) * 0.5;
  const rhs = dx * mx + dy * my;

  // Intersection with bottom edge y = h:
  const bx = dx > 0.001 ? (rhs - dy * h) / dx : -9999;
  // Intersection with right edge x = w:
  const ry = dy > 0.001 ? (rhs - dx * w) / dy : -9999;
  // Intersection with top edge y = 0:
  const tx = dx > 0.001 ? rhs / dx : -9999;
  // Intersection with left edge x = 0:
  const ly = dy > 0.001 ? rhs / dy : -9999;

  // Build top sheet polygon (all vertices with dx*x + dy*y <= rhs)
  // Using Sutherland-Hodgman clip of rectangle [(0,0),(w,0),(w,h),(0,h)] against half-plane dx*x + dy*y <= rhs
  const rectPts = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];

  const inside = (pt) => dx * pt[0] + dy * pt[1] <= rhs;
  const intersect = (a, b) => {
    const da = dx * a[0] + dy * a[1] - rhs;
    const db = dx * b[0] + dy * b[1] - rhs;
    const t = da / (da - db);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };

  const clipped = [];
  const foldEdgePts = [];

  for (let i = 0; i < rectPts.length; i++) {
    const a = rectPts[i];
    const b = rectPts[(i + 1) % rectPts.length];
    const aIn = inside(a);
    const bIn = inside(b);

    if (aIn && bIn) {
      clipped.push(b);
    } else if (aIn && !bIn) {
      const p = intersect(a, b);
      clipped.push(p);
      foldEdgePts.push(p);
    } else if (!aIn && bIn) {
      const p = intersect(a, b);
      clipped.push(p);
      clipped.push(b);
      foldEdgePts.push(p);
    }
  }

  if (clipped.length >= 3) {
    const poly = clipped.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ');
    topSheet.style.clipPath = `polygon(${poly})`;
  } else {
    topSheet.style.clipPath = 'polygon(0 0, 0 0, 0 0)';
  }

  // Reflect the cut-off corner polygon across the bisector to form the folded flap!
  const cutOff = [];
  for (let i = 0; i < rectPts.length; i++) {
    const a = rectPts[i];
    const b = rectPts[(i + 1) % rectPts.length];
    const aOut = !inside(a);
    const bOut = !inside(b);

    if (aOut && bOut) {
      cutOff.push(b);
    } else if (aOut && !bOut) {
      cutOff.push(intersect(a, b));
    } else if (!aOut && bOut) {
      cutOff.push(intersect(a, b));
      cutOff.push(b);
    }
  }

  const normSq = dx * dx + dy * dy;
  const reflect = ([x, y]) => {
    const signed = (dx * x + dy * y - rhs) / normSq;
    return [x - 2 * signed * dx, y - 2 * signed * dy];
  };

  if (cutOff.length >= 3) {
    const flapPoly = cutOff
      .map(reflect)
      .map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`)
      .join(', ');
    foldFlap.style.clipPath = `polygon(${flapPoly})`;
    foldFlap.style.opacity = '1';
  } else {
    foldFlap.style.opacity = '0';
  }

  // Dynamic crease shadow aligned with fold normal
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const progress = Math.min(1, dist / Math.hypot(w, h));
  const shadowAlpha = (state.shadowStrength * Math.sin(progress * Math.PI)).toFixed(3);
  foldShadow.style.opacity = '1';
  foldShadow.style.background = `linear-gradient(${angleDeg + 90}deg, transparent 42%, rgba(0,0,0,${shadowAlpha}) 50%, transparent 58%)`;
  // Suppress unused vars warning if any
  void bx; void ry; void tx; void ly; void foldEdgePts;
}

function triggerTurnNext() {
  if (state.completing) return;
  const { w, h } = getStageSize();
  state.completing = true;
  state.dragging = false;
  state.targetX = -w * 0.85;
  state.targetY = h * 0.12;
}

function triggerTurnPrev() {
  state.completing = false;
  state.index = (state.index - 1 + SHEETS.length) % SHEETS.length;
  renderSheets();
  const { w, h } = getStageSize();
  state.tipX = w * 0.2;
  state.tipY = h * 0.35;
  state.targetX = w;
  state.targetY = h;
}

stage.addEventListener('pointerdown', (e) => {
  if (state.completing) return;
  const rect = stage.getBoundingClientRect();
  const lx = e.clientX - rect.left;
  const ly = e.clientY - rect.top;
  state.dragging = true;
  state.targetX = Math.min(rect.width - 2, lx);
  state.targetY = Math.min(rect.height - 2, ly);
  stage.classList.add('is-peeling');
  stage.setPointerCapture(e.pointerId);
});

stage.addEventListener('pointermove', (e) => {
  const rect = stage.getBoundingClientRect();
  const lx = e.clientX - rect.left;
  const ly = e.clientY - rect.top;

  if (state.dragging) {
    state.targetX = Math.max(-rect.width * 0.35, Math.min(rect.width - 2, lx));
    state.targetY = Math.max(-rect.height * 0.2, Math.min(rect.height - 2, ly));
  }
});

function releasePeel(e) {
  if (!state.dragging) return;
  state.dragging = false;
  stage.classList.remove('is-peeling');
  if (e && stage.hasPointerCapture(e.pointerId)) {
    stage.releasePointerCapture(e.pointerId);
  }
  const { w, h } = getStageSize();
  const progress = (w - state.tipX) / w;
  if (progress >= state.threshold) {
    triggerTurnNext();
  } else {
    state.targetX = w;
    state.targetY = h;
  }
}

stage.addEventListener('pointerup', releasePeel);
stage.addEventListener('pointercancel', releasePeel);

cornerHitbox.addEventListener('pointerenter', () => {
  state.hoveringCorner = true;
  if (!state.dragging && !state.completing && state.cornerPeek) {
    const { w, h } = getStageSize();
    state.targetX = w - 68;
    state.targetY = h - 54;
  }
});

cornerHitbox.addEventListener('pointerleave', () => {
  state.hoveringCorner = false;
  if (!state.dragging && !state.completing) {
    const { w, h } = getStageSize();
    state.targetX = w;
    state.targetY = h;
  }
});

nextBtn.addEventListener('click', triggerTurnNext);
prevBtn.addEventListener('click', triggerTurnPrev);

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') triggerTurnNext();
  if (e.key === 'ArrowLeft') triggerTurnPrev();
});

renderSheets();
resetTipFlat();
window.addEventListener('resize', () => {
  if (!state.dragging && !state.completing) resetTipFlat();
});

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  const stiffness = state.dragging ? 240 : state.completing ? 120 : 190;
  const damping = state.dragging ? 24 : state.completing ? 18 : 22;

  const ax = (state.targetX - state.tipX) * stiffness - state.vx * damping;
  const ay = (state.targetY - state.tipY) * stiffness - state.vy * damping;
  state.vx += ax * dt;
  state.vy += ay * dt;
  state.tipX += state.vx * dt;
  state.tipY += state.vy * dt;

  applyPeelGeometry(state.tipX, state.tipY);

  if (state.completing) {
    const { w } = getStageSize();
    if (state.tipX < -w * 0.65) {
      state.completing = false;
      state.index = (state.index + 1) % SHEETS.length;
      renderSheets();
      resetTipFlat();
      applyPeelGeometry(state.tipX, state.tipY);
    }
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Peel-Corner Page Turn',
  controls: [
    { id: 'shadowStrength', type: 'range', label: 'Crease Shadow', min: 0, max: 0.8, step: 0.05, value: state.shadowStrength },
    { id: 'threshold', type: 'range', label: 'Turn Threshold', min: 0.2, max: 0.65, step: 0.05, value: state.threshold },
    { id: 'cornerPeek', type: 'toggle', label: 'Hover Corner Peek', value: state.cornerPeek },
    { id: 'turnNext', type: 'button', label: 'Peel Next Sheet' },
    { id: 'turnPrev', type: 'button', label: 'Previous Sheet' },
  ],
  onControlChange(id, value) {
    if (id === 'shadowStrength') state.shadowStrength = value;
    if (id === 'threshold') state.threshold = value;
    if (id === 'cornerPeek') state.cornerPeek = value;
    if (id === 'turnNext') triggerTurnNext();
    if (id === 'turnPrev') triggerTurnPrev();
  },
  snippet: `// Perpendicular bisector fold-line clip-path
const mx = (w + px) / 2, my = (h + py) / 2;
const rhs = (w - px) * mx + (h - py) * my;
// Clip sheet to half-plane (w-px)*x + (h-py)*y <= rhs
// and reflect cut-off corner vertices across the bisector.`,
});
