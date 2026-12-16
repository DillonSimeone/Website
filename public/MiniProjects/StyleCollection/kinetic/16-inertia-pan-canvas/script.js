import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const WORLD_W = 2200;
const WORLD_H = 1400;
const MIN_SCALE = 0.45;
const MAX_SCALE = 2.2;

const viewport = document.getElementById('viewport');
const world = document.getElementById('world');
const minimapBox = document.getElementById('minimap-box');
const minimapView = document.getElementById('minimap-view');
const hudReadout = document.getElementById('hud-readout');

const config = {
  friction: 0.935,
  rubberStrength: 0.16,
  zoomSpeed: 0.0014,
  showGrid: true,
};

const cam = {
  x: 0,
  y: 0,
  scale: 0.88,
  vx: 0,
  vy: 0,
  targetScale: 0.88,
  zoomAnchorX: window.innerWidth * 0.5,
  zoomAnchorY: window.innerHeight * 0.5,
  isZooming: false,
};

let dragging = false;
let lastPtrX = 0;
let lastPtrY = 0;
let lastMoveTime = 0;

function getBounds(scale) {
  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;
  const pad = 120;
  const scaledW = WORLD_W * scale;
  const scaledH = WORLD_H * scale;

  let minX;
  let maxX;
  if (scaledW <= vw - pad * 2) {
    const cx = (vw - scaledW) * 0.5;
    minX = cx;
    maxX = cx;
  } else {
    minX = vw - scaledW - pad;
    maxX = pad;
  }

  let minY;
  let maxY;
  if (scaledH <= vh - pad * 2) {
    const cy = (vh - scaledH) * 0.5;
    minY = cy;
    maxY = cy;
  } else {
    minY = vh - scaledH - pad;
    maxY = pad;
  }

  return { minX, maxX, minY, maxY };
}

function fitWorkspace() {
  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;
  const s = Math.max(MIN_SCALE, Math.min(1.05, Math.min((vw - 120) / WORLD_W, (vh - 120) / WORLD_H)));
  cam.targetScale = s;
  cam.scale = s;
  cam.x = (vw - WORLD_W * s) * 0.5;
  cam.y = (vh - WORLD_H * s) * 0.5;
  cam.vx = 0;
  cam.vy = 0;
  cam.isZooming = false;
}

viewport.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragging = true;
  viewport.classList.add('is-dragging');
  viewport.setPointerCapture(e.pointerId);
  lastPtrX = e.clientX;
  lastPtrY = e.clientY;
  lastMoveTime = performance.now();
  cam.vx = 0;
  cam.vy = 0;
  cam.isZooming = false;
});

viewport.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const now = performance.now();
  const dt = Math.max(4, now - lastMoveTime);
  let dx = e.clientX - lastPtrX;
  let dy = e.clientY - lastPtrY;

  const b = getBounds(cam.scale);
  if (cam.x < b.minX || cam.x > b.maxX) dx *= 0.35;
  if (cam.y < b.minY || cam.y > b.maxY) dy *= 0.35;

  cam.x += dx;
  cam.y += dy;

  const instVx = (dx / dt) * 16;
  const instVy = (dy / dt) * 16;
  cam.vx = cam.vx * 0.35 + instVx * 0.65;
  cam.vy = cam.vy * 0.35 + instVy * 0.65;

  lastPtrX = e.clientX;
  lastPtrY = e.clientY;
  lastMoveTime = now;
});

function endDrag() {
  if (!dragging) return;
  dragging = false;
  viewport.classList.remove('is-dragging');
  if (performance.now() - lastMoveTime > 90) {
    cam.vx = 0;
    cam.vy = 0;
  }
}

viewport.addEventListener('pointerup', endDrag);
viewport.addEventListener('pointercancel', endDrag);

viewport.addEventListener('dblclick', () => {
  fitWorkspace();
});

viewport.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * config.zoomSpeed);
    cam.targetScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cam.targetScale * factor));
    cam.zoomAnchorX = e.clientX;
    cam.zoomAnchorY = e.clientY;
    cam.isZooming = true;
  },
  { passive: false }
);

function updateMinimap() {
  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;
  const mw = minimapBox.clientWidth;
  const mh = minimapBox.clientHeight;

  const worldLeft = -cam.x / cam.scale;
  const worldTop = -cam.y / cam.scale;
  const worldViewW = vw / cam.scale;
  const worldViewH = vh / cam.scale;

  const left = (worldLeft / WORLD_W) * mw;
  const top = (worldTop / WORLD_H) * mh;
  const w = (worldViewW / WORLD_W) * mw;
  const h = (worldViewH / WORLD_H) * mh;

  minimapView.style.left = `${left.toFixed(1)}px`;
  minimapView.style.top = `${top.toFixed(1)}px`;
  minimapView.style.width = `${Math.max(12, w).toFixed(1)}px`;
  minimapView.style.height = `${Math.max(10, h).toFixed(1)}px`;

  hudReadout.textContent = `${Math.round(cam.scale * 100)}% | X: ${Math.round(worldLeft)} Y: ${Math.round(worldTop)}`;
}

function tick() {
  // Smooth zoom-to-cursor
  if (cam.isZooming) {
    const prevScale = cam.scale;
    const nextScale = prevScale + (cam.targetScale - prevScale) * 0.22;
    const worldX = (cam.zoomAnchorX - cam.x) / prevScale;
    const worldY = (cam.zoomAnchorY - cam.y) / prevScale;
    cam.scale = nextScale;
    cam.x = cam.zoomAnchorX - worldX * nextScale;
    cam.y = cam.zoomAnchorY - worldY * nextScale;

    if (Math.abs(cam.targetScale - cam.scale) < 0.0005) {
      cam.scale = cam.targetScale;
      cam.isZooming = false;
    }
  }

  // Inertial glide + rubber-band spring back inside bounds
  if (!dragging) {
    cam.x += cam.vx;
    cam.y += cam.vy;
    cam.vx *= config.friction;
    cam.vy *= config.friction;

    const b = getBounds(cam.scale);
    if (cam.x < b.minX) {
      cam.x += (b.minX - cam.x) * config.rubberStrength;
      cam.vx *= 0.72;
    } else if (cam.x > b.maxX) {
      cam.x += (b.maxX - cam.x) * config.rubberStrength;
      cam.vx *= 0.72;
    }

    if (cam.y < b.minY) {
      cam.y += (b.minY - cam.y) * config.rubberStrength;
      cam.vy *= 0.72;
    } else if (cam.y > b.maxY) {
      cam.y += (b.maxY - cam.y) * config.rubberStrength;
      cam.vy *= 0.72;
    }

    if (Math.abs(cam.vx) < 0.04) cam.vx = 0;
    if (Math.abs(cam.vy) < 0.04) cam.vy = 0;
  }

  world.style.transform = `translate3d(${cam.x.toFixed(2)}px, ${cam.y.toFixed(2)}px, 0) scale(${cam.scale.toFixed(4)})`;
  updateMinimap();
  requestAnimationFrame(tick);
}

fitWorkspace();
requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Inertia Pan Canvas',
  controls: [
    { id: 'friction', label: 'Glide Friction', type: 'range', min: 0.85, max: 0.98, step: 0.005, value: config.friction },
    { id: 'rubberStrength', label: 'Rubber-Band Snap', type: 'range', min: 0.06, max: 0.35, step: 0.02, value: config.rubberStrength },
    { id: 'zoomSpeed', label: 'Zoom Sensitivity', type: 'range', min: 0.0006, max: 0.003, step: 0.0002, value: config.zoomSpeed },
    { id: 'showGrid', label: 'Coordinate Grid', type: 'toggle', value: config.showGrid },
    { id: 'recenter', label: 'Fit Workspace', type: 'button' },
  ],
  onControlChange(id, val) {
    if (id === 'recenter') {
      fitWorkspace();
      return;
    }
    if (id === 'showGrid') {
      config.showGrid = val;
      document.body.classList.toggle('hide-grid', !val);
      return;
    }
    config[id] = val;
  },
  snippet: `// Zoom-to-cursor + inertial glide
const worldX = (cursorX - cam.x) / prevScale;
const worldY = (cursorY - cam.y) / prevScale;
cam.scale = nextScale;
cam.x = cursorX - worldX * nextScale;
cam.y = cursorY - worldY * nextScale;`,
});
