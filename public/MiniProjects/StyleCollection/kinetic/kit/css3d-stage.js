/**
 * css3d-stage.js — Kinetic Kit
 * Projects real, interactive HTML cards into 3D space with synchronized
 * camera pan/tilt, perspective depth, and z-index sorting.
 */

export function createCSS3DStage({
  container,
  perspective = 1100,
  cards = [],
  damping = 0.1,
  maxTiltDeg = 14,
  panRange = 90,
  pointerParallax = true,
} = {}) {
  if (!container) {
    throw new Error('createCSS3DStage requires a container element.');
  }

  container.style.position = container.style.position || 'relative';
  container.style.perspective = `${perspective}px`;
  container.style.overflow = 'hidden';

  const world = document.createElement('div');
  world.className = 'k-css3d-world';
  world.style.position = 'absolute';
  world.style.inset = '0';
  world.style.transformStyle = 'preserve-3d';
  world.style.willChange = 'transform';
  container.appendChild(world);

  const state = {
    perspective,
    damping,
    maxTiltDeg,
    panRange,
    pointerParallax,
    targetRotX: 0,
    targetRotY: 0,
    targetPanX: 0,
    targetPanY: 0,
    targetZoom: 0,
    rotX: 0,
    rotY: 0,
    panX: 0,
    panY: 0,
    zoom: 0,
    rafId: null,
    destroyed: false,
  };

  const cardItems = cards.map((cfg, idx) => {
    const el = cfg.element || document.createElement('div');
    if (!cfg.element && cfg.html) {
      el.innerHTML = cfg.html;
    }
    el.classList.add('k-css3d-card');
    el.style.position = 'absolute';
    el.style.left = '50%';
    el.style.top = '50%';
    el.style.transformStyle = 'preserve-3d';
    el.style.willChange = 'transform';
    world.appendChild(el);

    return {
      id: cfg.id || `card-${idx}`,
      el,
      x: cfg.x ?? 0,
      y: cfg.y ?? 0,
      z: cfg.z ?? 0,
      rotX: cfg.rotX ?? 0,
      rotY: cfg.rotY ?? 0,
      rotZ: cfg.rotZ ?? 0,
      scale: cfg.scale ?? 1,
    };
  });

  function onPointerMove(e) {
    if (!state.pointerParallax) return;
    const rect = container.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    state.targetRotY = nx * state.maxTiltDeg;
    state.targetRotX = -ny * state.maxTiltDeg * 0.75;
    state.targetPanX = -nx * state.panRange;
    state.targetPanY = -ny * state.panRange * 0.5;
  }

  function onPointerLeave() {
    if (!state.pointerParallax) return;
    state.targetRotX = 0;
    state.targetRotY = 0;
    state.targetPanX = 0;
    state.targetPanY = 0;
  }

  function setCamera({ rotX, rotY, panX, panY, zoom } = {}) {
    if (rotX !== undefined) state.targetRotX = rotX;
    if (rotY !== undefined) state.targetRotY = rotY;
    if (panX !== undefined) state.targetPanX = panX;
    if (panY !== undefined) state.targetPanY = panY;
    if (zoom !== undefined) state.targetZoom = zoom;
  }

  function tick() {
    if (state.destroyed) return;
    const k = state.damping;
    state.rotX += (state.targetRotX - state.rotX) * k;
    state.rotY += (state.targetRotY - state.rotY) * k;
    state.panX += (state.targetPanX - state.panX) * k;
    state.panY += (state.targetPanY - state.panY) * k;
    state.zoom += (state.targetZoom - state.zoom) * k;

    world.style.transform =
      `translate3d(${state.panX.toFixed(2)}px, ${state.panY.toFixed(2)}px, ${state.zoom.toFixed(2)}px) ` +
      `rotateX(${state.rotX.toFixed(2)}deg) rotateY(${state.rotY.toFixed(2)}deg)`;

    // Compute approximate projected depth for crisp DOM stacking order
    const radY = (state.rotY * Math.PI) / 180;
    const radX = (state.rotX * Math.PI) / 180;
    const sinY = Math.sin(radY);
    const cosY = Math.cos(radY);
    const sinX = Math.sin(radX);
    const cosX = Math.cos(radX);

    const sorted = cardItems.map((c) => {
      const zAfterY = c.z * cosY - c.x * sinY;
      const depth = zAfterY * cosX + c.y * sinX;
      return { card: c, depth };
    });
    sorted.sort((a, b) => a.depth - b.depth);

    sorted.forEach(({ card }, order) => {
      card.el.style.zIndex = String(10 + order);
      card.el.style.transform =
        `translate3d(-50%, -50%, 0) ` +
        `translate3d(${card.x}px, ${card.y}px, ${card.z}px) ` +
        `rotateX(${card.rotX}deg) rotateY(${card.rotY}deg) rotateZ(${card.rotZ}deg) ` +
        `scale(${card.scale})`;
    });

    state.rafId = requestAnimationFrame(tick);
  }

  container.addEventListener('pointermove', onPointerMove);
  container.addEventListener('pointerleave', onPointerLeave);
  state.rafId = requestAnimationFrame(tick);

  return {
    world,
    cards: cardItems,
    setCamera,
    setConfig(partial = {}) {
      if (partial.perspective !== undefined) {
        state.perspective = partial.perspective;
        container.style.perspective = `${partial.perspective}px`;
      }
      if (partial.maxTiltDeg !== undefined) state.maxTiltDeg = partial.maxTiltDeg;
      if (partial.panRange !== undefined) state.panRange = partial.panRange;
      if (partial.damping !== undefined) state.damping = partial.damping;
      if (partial.pointerParallax !== undefined) state.pointerParallax = Boolean(partial.pointerParallax);
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerleave', onPointerLeave);
      world.remove();
    },
  };
}
