import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const dropLane = document.getElementById('dropLane');
const countReadout = document.getElementById('countReadout');
const hitReadout = document.getElementById('hitReadout');

const TEMPLATES = {
  deploy: [
    ['Edge Build Live', 'Bundle hash 8a4f2c propagated to 14 regions.'],
    ['Shader Pipeline Ready', 'Compiled 12 WebGL passes in 42 ms.'],
  ],
  success: [
    ['State Synchronized', 'Local telemetry merged without conflicts.'],
    ['Snapshot Verified', 'Integrity checksum matched baseline.'],
  ],
  warning: [
    ['Frame Budget Tight', 'Physics sub-step exceeded 8.4 ms window.'],
    ['Buffer Threshold', 'Queue reached 80% capacity on worker 2.'],
  ],
  error: [
    ['Socket Interrupted', 'Reconnecting to telemetry relay in 2 s.'],
    ['Checksum Mismatch', 'Retrying chunk 04 from secondary mirror.'],
  ],
};

const state = {
  gravity: 2100,
  restitution: 0.42,
  gap: 10,
  collisions: 0,
  nextId: 1,
  toasts: [],
};

function floorY() {
  return dropLane.clientHeight - 24;
}

function nowStamp() {
  const d = new Date();
  return `${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function spawnToast(kind = 'deploy') {
  const pool = TEMPLATES[kind] || TEMPLATES.deploy;
  const [title, desc] = pool[Math.floor(Math.random() * pool.length)];

  const el = document.createElement('article');
  el.className = 'toast-card';
  el.dataset.kind = kind;
  el.innerHTML = `
    <div class="toast-accent"></div>
    <div class="toast-body">
      <h3>${title}</h3>
      <p>${desc}</p>
    </div>
    <span class="toast-time">${nowStamp()}</span>
  `;

  dropLane.appendChild(el);
  const h = el.offsetHeight || 72;

  const toast = {
    id: state.nextId++,
    el,
    h,
    x: (Math.random() - 0.5) * 18,
    y: -h - 14,
    vx: 0,
    vy: 120,
    rot: (Math.random() - 0.5) * 4,
    vrot: 0,
    opacity: 1,
    dragging: false,
    dismissing: false,
    dragStartX: 0,
    dragStartToastX: 0,
    lastPointerX: 0,
    lastPointerTime: 0,
    pointerVx: 0,
  };

  el.addEventListener('pointerdown', (e) => {
    if (toast.dismissing) return;
    toast.dragging = true;
    toast.dragStartX = e.clientX;
    toast.dragStartToastX = toast.x;
    toast.lastPointerX = e.clientX;
    toast.lastPointerTime = performance.now();
    toast.pointerVx = 0;
    toast.vx = 0;
    el.setPointerCapture(e.pointerId);
  });

  el.addEventListener('pointermove', (e) => {
    if (!toast.dragging) return;
    const now = performance.now();
    const dt = Math.max(0.004, (now - toast.lastPointerTime) / 1000);
    toast.pointerVx = (e.clientX - toast.lastPointerX) / dt;
    toast.lastPointerX = e.clientX;
    toast.lastPointerTime = now;

    toast.x = toast.dragStartToastX + (e.clientX - toast.dragStartX);
    toast.rot = toast.x * 0.055;
  });

  const endDrag = () => {
    if (!toast.dragging) return;
    toast.dragging = false;
    if (Math.abs(toast.pointerVx) > 460 || Math.abs(toast.x) > 135) {
      toast.dismissing = true;
      const dir = Math.abs(toast.pointerVx) > 120 ? Math.sign(toast.pointerVx) : Math.sign(toast.x || 1);
      toast.vx = Math.abs(toast.pointerVx) > 460 ? toast.pointerVx * 0.85 : dir * 920;
      toast.vy = -240;
      toast.vrot = dir * 180;
    }
  };

  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);

  state.toasts.push(toast);

  // Cap stack height cleanly by flinging the oldest if too many pile up
  const active = state.toasts.filter((t) => !t.dismissing);
  if (active.length > 7) {
    const oldest = active[0];
    oldest.dismissing = true;
    oldest.vx = 780;
    oldest.vy = -160;
    oldest.vrot = 140;
  }
}

document.querySelectorAll('.spawn-btn').forEach((btn) => {
  btn.addEventListener('click', () => spawnToast(btn.dataset.kind));
});

function clearAll() {
  for (const t of state.toasts) {
    if (!t.dismissing) {
      t.dismissing = true;
      const dir = Math.random() > 0.5 ? 1 : -1;
      t.vx = dir * (650 + Math.random() * 420);
      t.vy = -220 - Math.random() * 180;
      t.vrot = dir * (120 + Math.random() * 140);
    }
  }
}

initKineticDemoUI({
  title: 'Collision Toast Stack',
  controls: [
    { id: 'gravity', type: 'range', label: 'Gravity', min: 700, max: 3600, step: 100, value: 2100 },
    { id: 'restitution', type: 'range', label: 'Bounce', min: 0.1, max: 0.78, step: 0.02, value: 0.42 },
    { id: 'spawn', type: 'button', label: 'Spawn Random Toast' },
    { id: 'clear', type: 'button', label: 'Fling Clear All' },
  ],
  snippet: `// Vertical Stack Collision & Restitution
toasts.sort((a, b) => b.y - a.y);
for (let i = 1; i < toasts.length; i++) {
  const upper = toasts[i], lower = toasts[i - 1];
  const limit = lower.y - upper.h - gap;
  if (upper.y > limit) {
    upper.y = limit;
    if (upper.vy > 0) upper.vy = -upper.vy * restitution;
  }
}`,
  onControlChange(id, value) {
    if (id === 'gravity') state.gravity = value;
    else if (id === 'restitution') state.restitution = value;
    else if (id === 'spawn') {
      const kinds = ['deploy', 'success', 'warning', 'error'];
      spawnToast(kinds[Math.floor(Math.random() * kinds.length)]);
    } else if (id === 'clear') {
      clearAll();
    }
  },
});

// Initial staggered cascade
setTimeout(() => spawnToast('deploy'), 140);
setTimeout(() => spawnToast('success'), 480);
setTimeout(() => spawnToast('warning'), 820);

let lastTime = performance.now();
function tick(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  const floor = floorY();
  const active = [];

  for (let i = state.toasts.length - 1; i >= 0; i--) {
    const t = state.toasts[i];
    if (t.dismissing) {
      t.vy += state.gravity * 0.75 * dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.rot += t.vrot * dt;
      t.opacity = Math.max(0, t.opacity - dt * 1.9);

      if (t.opacity <= 0.01 || Math.abs(t.x) > 900 || t.y > floor + 400) {
        t.el.remove();
        state.toasts.splice(i, 1);
        continue;
      }
    } else {
      t.vy += state.gravity * dt;
      t.y += t.vy * dt;

      if (!t.dragging) {
        // Spring horizontal offset and tilt back to center
        t.vx += (-t.x * 160 - t.vx * 16) * dt;
        t.x += t.vx * dt;
        t.rot += (-t.rot * 14) * dt;
      }

      if (t.y + t.h > floor) {
        t.y = floor - t.h;
        if (t.vy > 110) {
          t.vy = -t.vy * state.restitution;
          state.collisions++;
        } else {
          t.vy = 0;
        }
      }
      active.push(t);
    }
  }

  // Resolve toast-on-toast vertical collisions (bottom to top)
  active.sort((a, b) => b.y - a.y);
  for (let i = 1; i < active.length; i++) {
    const upper = active[i];
    const lower = active[i - 1];
    const maxY = lower.y - upper.h - state.gap;
    if (upper.y > maxY) {
      upper.y = maxY;
      const relV = upper.vy - lower.vy;
      if (relV > 90) {
        upper.vy = lower.vy - relV * state.restitution;
        lower.vy += relV * 0.18;
        state.collisions++;
      } else if (upper.vy > lower.vy) {
        upper.vy = lower.vy;
      }
    }
  }

  for (const t of state.toasts) {
    t.el.style.transform = `translate3d(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px, 0) rotate(${t.rot.toFixed(2)}deg)`;
    t.el.style.opacity = t.opacity.toFixed(3);
  }

  countReadout.textContent = String(active.length);
  hitReadout.textContent = String(state.collisions);

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
