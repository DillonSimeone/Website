import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const TAGS = [
  'Physics', 'Typography', 'Shaders', 'Micro-UI', 'Haptics',
  'Canvas', 'Springs', 'Gestures', 'Spatial', 'Audio',
  'Motion', 'Layout', 'WebGL', 'Vectors',
];

const tray = document.getElementById('pill-tray');
const selectedListEl = document.getElementById('selected-list');

const config = {
  gravity: 1100,
  bounce: 0.62,
  friction: 0.992,
};

let trayW = tray.clientWidth;
let trayH = tray.clientHeight;

const bodies = [];
let dragged = null;

function updateSelectedReadout() {
  const active = bodies.filter((b) => b.selected).map((b) => b.label);
  selectedListEl.textContent = active.length ? active.join(', ') : 'None';
}

function createPills() {
  tray.innerHTML = '';
  bodies.length = 0;
  trayW = tray.clientWidth;
  trayH = tray.clientHeight;

  TAGS.forEach((label, i) => {
    const el = document.createElement('div');
    el.className = 'pill';
    el.textContent = label;
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    tray.appendChild(el);

    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const col = i % 4;
    const row = Math.floor(i / 4);

    const body = {
      el,
      label,
      w,
      h,
      x: Math.min(trayW - w - 16, Math.max(16, 40 + col * ((trayW - 120) / 4) + (Math.random() - 0.5) * 30)),
      y: 20 + row * 56 + Math.random() * 14,
      vx: (Math.random() - 0.5) * 180,
      vy: Math.random() * 60,
      angle: (Math.random() - 0.5) * 0.25,
      omega: (Math.random() - 0.5) * 1.4,
      selected: false,
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const rect = tray.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      dragged = {
        body,
        pointerId: e.pointerId,
        offsetX: px - body.x,
        offsetY: py - body.y,
        startX: px,
        startY: py,
        lastX: px,
        lastY: py,
        lastTime: performance.now(),
        moved: false,
      };
      body.vx = 0;
      body.vy = 0;
      body.omega = 0;
      el.classList.add('is-dragging');
    });

    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        body.selected = !body.selected;
        el.classList.toggle('is-selected', body.selected);
        body.vy -= 260;
        updateSelectedReadout();
      }
    });

    bodies.push(body);
  });

  updateSelectedReadout();
}

window.addEventListener('pointermove', (e) => {
  if (!dragged || e.pointerId !== dragged.pointerId) return;
  const rect = tray.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const now = performance.now();
  const dt = Math.max(4, now - dragged.lastTime) / 1000;

  if (Math.hypot(px - dragged.startX, py - dragged.startY) > 6) {
    dragged.moved = true;
  }

  const nextX = Math.max(0, Math.min(trayW - dragged.body.w, px - dragged.offsetX));
  const nextY = Math.max(0, Math.min(trayH - dragged.body.h, py - dragged.offsetY));

  dragged.body.vx = (nextX - dragged.body.x) / dt;
  dragged.body.vy = (nextY - dragged.body.y) / dt;
  dragged.body.omega = Math.max(-6, Math.min(6, dragged.body.vx * 0.0035));
  dragged.body.x = nextX;
  dragged.body.y = nextY;

  dragged.lastX = px;
  dragged.lastY = py;
  dragged.lastTime = now;
});

function releaseDrag(e) {
  if (!dragged || e.pointerId !== dragged.pointerId) return;
  const { body, moved } = dragged;
  body.el.classList.remove('is-dragging');

  if (!moved) {
    body.selected = !body.selected;
    body.el.classList.toggle('is-selected', body.selected);
    body.vy = -260;
    body.omega = (Math.random() - 0.5) * 3.2;
    updateSelectedReadout();
  } else {
    body.vx = Math.max(-1400, Math.min(1400, body.vx));
    body.vy = Math.max(-1400, Math.min(1400, body.vy));
  }

  dragged = null;
}

window.addEventListener('pointerup', releaseDrag);
window.addEventListener('pointercancel', releaseDrag);

window.addEventListener('resize', () => {
  trayW = tray.clientWidth;
  trayH = tray.clientHeight;
  for (const b of bodies) {
    b.x = Math.max(0, Math.min(trayW - b.w, b.x));
    b.y = Math.max(0, Math.min(trayH - b.h, b.y));
  }
});

function shakeTray() {
  for (const b of bodies) {
    b.vx += (Math.random() - 0.5) * 900;
    b.vy -= 380 + Math.random() * 520;
    b.omega += (Math.random() - 0.5) * 7;
  }
}

let prevTime = performance.now();

function stepPhysics(now) {
  const dt = Math.min(0.025, (now - prevTime) / 1000);
  prevTime = now;

  // 1. Integrate forces & boundaries
  for (const b of bodies) {
    if (dragged && dragged.body === b) continue;

    b.vy += config.gravity * dt;
    b.vx *= Math.pow(config.friction, dt * 60);
    b.vy *= Math.pow(config.friction, dt * 60);

    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.angle += b.omega * dt;
    b.omega *= Math.pow(0.95, dt * 60);

    // Subtle self-righting torque so labels stay readable when settled
    b.omega -= b.angle * 3.8 * dt;

    if (b.x < 0) {
      b.x = 0;
      b.vx = Math.abs(b.vx) * config.bounce;
      b.omega += b.vy * 0.002;
    } else if (b.x + b.w > trayW) {
      b.x = trayW - b.w;
      b.vx = -Math.abs(b.vx) * config.bounce;
      b.omega -= b.vy * 0.002;
    }

    if (b.y < 0) {
      b.y = 0;
      b.vy = Math.abs(b.vy) * config.bounce;
    } else if (b.y + b.h > trayH) {
      b.y = trayH - b.h;
      b.vy = -Math.abs(b.vy) * config.bounce;
      b.vx *= 0.92;
      if (Math.abs(b.vy) < 18) b.vy = 0;
    }
  }

  // 2. Pill-to-pill AABB overlap resolution (2 passes for stability)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const ax = a.x + a.w * 0.5;
        const ay = a.y + a.h * 0.5;
        const bx = b.x + b.w * 0.5;
        const by = b.y + b.h * 0.5;

        const overlapX = (a.w + b.w) * 0.5 - Math.abs(ax - bx);
        const overlapY = (a.h + b.h) * 0.5 - Math.abs(ay - by);

        if (overlapX > 0 && overlapY > 0) {
          const aDragged = dragged && dragged.body === a;
          const bDragged = dragged && dragged.body === b;

          if (overlapX < overlapY) {
            const dir = ax < bx ? -1 : 1;
            const sep = overlapX * 0.5;
            if (!aDragged) a.x += dir * sep;
            if (!bDragged) b.x -= dir * sep;
            const avgVx = (a.vx + b.vx) * 0.5;
            const relVx = a.vx - b.vx;
            if (!aDragged) a.vx = avgVx - relVx * config.bounce * 0.45;
            if (!bDragged) b.vx = avgVx + relVx * config.bounce * 0.45;
          } else {
            const dir = ay < by ? -1 : 1;
            const sep = overlapY * 0.5;
            if (!aDragged) a.y += dir * sep;
            if (!bDragged) b.y -= dir * sep;
            const avgVy = (a.vy + b.vy) * 0.5;
            const relVy = a.vy - b.vy;
            if (!aDragged) a.vy = avgVy - relVy * config.bounce * 0.45;
            if (!bDragged) b.vy = avgVy + relVy * config.bounce * 0.45;
            if (!aDragged) a.omega += (ax - bx) * 0.004;
            if (!bDragged) b.omega -= (ax - bx) * 0.004;
          }
        }
      }
    }
  }

  // 3. Render transforms
  for (const b of bodies) {
    const deg = (b.angle * 180) / Math.PI;
    b.el.style.transform = `translate3d(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px, 0) rotate(${deg.toFixed(2)}deg)`;
  }

  requestAnimationFrame(stepPhysics);
}

createPills();
requestAnimationFrame(stepPhysics);

initKineticDemoUI({
  title: 'Gravity Pill Tray',
  controls: [
    { id: 'gravity', label: 'Gravity', type: 'range', min: -900, max: 1800, step: 50, value: config.gravity },
    { id: 'bounce', label: 'Restitution', type: 'range', min: 0.2, max: 0.92, step: 0.04, value: config.bounce },
    { id: 'friction', label: 'Air Drag', type: 'range', min: 0.96, max: 0.998, step: 0.002, value: config.friction },
    { id: 'shake', label: 'Shake Tray', type: 'button' },
    { id: 'reset', label: 'Drop Fresh', type: 'button' },
  ],
  onControlChange(id, val) {
    if (id === 'shake') {
      shakeTray();
      return;
    }
    if (id === 'reset') {
      createPills();
      return;
    }
    config[id] = val;
  },
  snippet: `// 2D gravity + bounce + velocity toss
b.vy += gravity * dt;
b.x += b.vx * dt;
b.y += b.vy * dt;
if (b.y + b.h > trayH) {
  b.y = trayH - b.h;
  b.vy = -Math.abs(b.vy) * bounce;
}`,
});
