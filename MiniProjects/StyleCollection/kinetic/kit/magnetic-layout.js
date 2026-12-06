/**
 * magnetic-layout.js - Kinetic Kit
 * Turns DOM cards and buttons into 2D spring-physics bodies with
 * cursor attraction/repulsion, drag-and-throw inertia, and soft collision settling.
 */

export function createMagneticLayout({
  container,
  selector = '[data-mag-body]',
  mode = 'attract', // 'attract' | 'repel'
  fieldRadius = 220,
  fieldStrength = 520,
  stiffness = 72,
  damping = 8.5,
  collisionBounce = 0.72,
  onStats = () => {},
} = {}) {
  if (!container) throw new Error('createMagneticLayout requires a container.');

  const cfg = {
    mode,
    fieldRadius,
    fieldStrength,
    stiffness,
    damping,
    collisionBounce,
  };

  let bodies = [];
  let pointerX = -9999;
  let pointerY = -9999;
  let pointerActive = false;
  let dragged = null;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let lastDragX = 0;
  let lastDragY = 0;
  let lastDragTime = 0;
  let rafId = null;
  let lastTime = performance.now();
  let destroyed = false;

  function measureBodies() {
    const els = Array.from(container.querySelectorAll(selector));
    const prevMap = new Map(bodies.map((b) => [b.el, b]));

    // Temporarily clear transforms to read true home layout positions
    els.forEach((el) => {
      el.style.transform = 'none';
    });

    const containerRect = container.getBoundingClientRect();
    bodies = els.map((el) => {
      const r = el.getBoundingClientRect();
      const prev = prevMap.get(el);
      const radius = Math.hypot(r.width, r.height) * 0.42;
      const body = {
        el,
        homeX: r.left - containerRect.left + r.width * 0.5,
        homeY: r.top - containerRect.top + r.height * 0.5,
        w: r.width,
        h: r.height,
        radius,
        x: prev ? prev.x : 0,
        y: prev ? prev.y : 0,
        vx: prev ? prev.vx : 0,
        vy: prev ? prev.vy : 0,
        rot: prev ? prev.rot : 0,
      };
      return body;
    });
  }

  function onPointerDown(e) {
    const el = e.target.closest(selector);
    if (!el || !container.contains(el)) return;
    const body = bodies.find((b) => b.el === el);
    if (!body) return;

    e.preventDefault();
    dragged = body;
    el.classList.add('is-dragging');
    const cRect = container.getBoundingClientRect();
    const px = e.clientX - cRect.left;
    const py = e.clientY - cRect.top;
    dragOffsetX = px - (body.homeX + body.x);
    dragOffsetY = py - (body.homeY + body.y);
    lastDragX = px;
    lastDragY = py;
    lastDragTime = performance.now();
    body.vx = 0;
    body.vy = 0;
  }

  function onPointerMove(e) {
    const cRect = container.getBoundingClientRect();
    const px = e.clientX - cRect.left;
    const py = e.clientY - cRect.top;
    pointerX = px;
    pointerY = py;
    pointerActive = true;

    if (dragged) {
      const now = performance.now();
      const dt = Math.max(0.008, (now - lastDragTime) / 1000);
      const nextX = px - dragOffsetX - dragged.homeX;
      const nextY = py - dragOffsetY - dragged.homeY;
      dragged.vx = (px - lastDragX) / dt;
      dragged.vy = (py - lastDragY) / dt;
      dragged.x = nextX;
      dragged.y = nextY;
      lastDragX = px;
      lastDragY = py;
      lastDragTime = now;
    }
  }

  function onPointerUp() {
    if (!dragged) return;
    // Clamp throw speed to keep physics crisp
    const maxSpeed = 1600;
    const speed = Math.hypot(dragged.vx, dragged.vy);
    if (speed > maxSpeed) {
      const s = maxSpeed / speed;
      dragged.vx *= s;
      dragged.vy *= s;
    }
    dragged.el.classList.remove('is-dragging');
    dragged = null;
  }

  function onPointerLeave() {
    pointerActive = false;
  }

  function scatter(strength = 680) {
    for (const b of bodies) {
      const angle = Math.random() * Math.PI * 2;
      const mag = strength * (0.6 + Math.random() * 0.7);
      b.vx += Math.cos(angle) * mag;
      b.vy += Math.sin(angle) * mag;
    }
  }

  function tick(now) {
    if (destroyed) return;
    const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000));
    lastTime = now;

    const cRect = container.getBoundingClientRect();
    let totalEnergy = 0;

    // 1. Integrate home springs + magnetic cursor field
    for (const b of bodies) {
      if (b === dragged) {
        b.rot += (Math.max(-14, Math.min(14, b.vx * 0.015)) - b.rot) * 0.25;
        continue;
      }

      // Hooke spring back to home slot
      let ax = -cfg.stiffness * b.x - cfg.damping * b.vx;
      let ay = -cfg.stiffness * b.y - cfg.damping * b.vy;

      // Magnetic pointer field
      if (pointerActive && !dragged) {
        const cx = b.homeX + b.x;
        const cy = b.homeY + b.y;
        const dx = pointerX - cx;
        const dy = pointerY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > 8 && dist < cfg.fieldRadius) {
          const falloff = 1 - dist / cfg.fieldRadius;
          const force = falloff * falloff * cfg.fieldStrength;
          const dir = cfg.mode === 'repel' ? -1 : 1;
          ax += (dx / dist) * force * dir;
          ay += (dy / dist) * force * dir;
        }
      }

      b.vx += ax * dt;
      b.vy += ay * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Soft container bounds
      const absX = b.homeX + b.x;
      const absY = b.homeY + b.y;
      const padX = b.w * 0.5 + 8;
      const padY = b.h * 0.5 + 8;
      if (absX < padX) {
        b.x = padX - b.homeX;
        b.vx = Math.abs(b.vx) * 0.5;
      } else if (absX > cRect.width - padX) {
        b.x = cRect.width - padX - b.homeX;
        b.vx = -Math.abs(b.vx) * 0.5;
      }
      if (absY < padY) {
        b.y = padY - b.homeY;
        b.vy = Math.abs(b.vy) * 0.5;
      } else if (absY > cRect.height - padY) {
        b.y = cRect.height - padY - b.homeY;
        b.vy = -Math.abs(b.vy) * 0.5;
      }

      const targetRot = Math.max(-14, Math.min(14, b.vx * 0.012));
      b.rot += (targetRot - b.rot) * 0.2;
      totalEnergy += Math.hypot(b.vx, b.vy);
    }

    // 2. Soft pairwise collision resolution
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const ax = a.homeX + a.x;
        const ay = a.homeY + a.y;
        const bx = b.homeX + b.x;
        const by = b.homeY + b.y;
        const dx = bx - ax;
        const dy = by - ay;
        const dist = Math.hypot(dx, dy) || 0.001;
        const minDist = (a.radius + b.radius) * 0.78;

        if (dist < minDist) {
          const overlap = minDist - dist;
          const nx = dx / dist;
          const ny = dy / dist;

          if (a !== dragged) {
            a.x -= nx * overlap * 0.5;
            a.y -= ny * overlap * 0.5;
            a.vx -= nx * overlap * 10 * cfg.collisionBounce;
            a.vy -= ny * overlap * 10 * cfg.collisionBounce;
          }
          if (b !== dragged) {
            b.x += nx * overlap * 0.5;
            b.y += ny * overlap * 0.5;
            b.vx += nx * overlap * 10 * cfg.collisionBounce;
            b.vy += ny * overlap * 10 * cfg.collisionBounce;
          }
        }
      }
    }

    // 3. Apply transforms
    for (const b of bodies) {
      b.el.style.transform = `translate3d(${b.x.toFixed(2)}px, ${b.y.toFixed(2)}px, 0) rotate(${b.rot.toFixed(2)}deg)`;
    }

    onStats({ energy: totalEnergy, bodyCount: bodies.length });
    rafId = requestAnimationFrame(tick);
  }

  measureBodies();
  window.addEventListener('resize', measureBodies);
  container.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  container.addEventListener('pointerleave', onPointerLeave);
  rafId = requestAnimationFrame(tick);

  return {
    scatter,
    remeasure: measureBodies,
    setConfig(partial = {}) {
      if (partial.mode !== undefined) cfg.mode = partial.mode;
      if (partial.fieldRadius !== undefined) cfg.fieldRadius = partial.fieldRadius;
      if (partial.fieldStrength !== undefined) cfg.fieldStrength = partial.fieldStrength;
      if (partial.stiffness !== undefined) cfg.stiffness = partial.stiffness;
      if (partial.damping !== undefined) cfg.damping = partial.damping;
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measureBodies);
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('pointerleave', onPointerLeave);
    },
  };
}
