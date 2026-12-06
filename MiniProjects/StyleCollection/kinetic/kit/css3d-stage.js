/**
 * css3d-stage.js - Kinetic Kit
 * Projects real, interactive HTML cards into 3D space with synchronized
 * camera pan/tilt, positive-Z hit-testing guarantee, z-index sorting,
 * and smooth click-to-focus transitions.
 */

export function createCSS3DStage({
  container,
  perspective = 1100,
  cards = [],
  damping = 0.1,
  maxTiltDeg = 14,
  panRange = 90,
  pointerParallax = true,
  clickToFocus = true,
  onFocusChange = () => {},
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
  world.style.pointerEvents = 'none';
  world.style.willChange = 'transform';
  container.appendChild(world);

  const state = {
    perspective,
    damping,
    maxTiltDeg,
    panRange,
    pointerParallax,
    clickToFocus,
    focusedId: null,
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
    el.style.pointerEvents = 'auto';
    el.style.willChange = 'transform';
    world.appendChild(el);

    const home = {
      x: cfg.x ?? 0,
      y: cfg.y ?? 0,
      z: cfg.z ?? 0,
      rotX: cfg.rotX ?? 0,
      rotY: cfg.rotY ?? 0,
      rotZ: cfg.rotZ ?? 0,
      scale: cfg.scale ?? 1,
    };

    const item = {
      id: cfg.id || `card-${idx}`,
      el,
      home,
      cur: { ...home },
      target: { ...home },
    };

    el.addEventListener('pointerdown', (e) => {
      if (!state.clickToFocus) return;
      if (state.focusedId !== item.id) {
        focusCard(item.id);
      }
      e.stopPropagation();
    });

    return item;
  });

  // Ensure every card's rendered translateZ stays strictly >= 40px so browsers
  // never clip pointer hit-testing behind the z=0 container plane.
  const minHomeZ = cardItems.reduce((acc, c) => Math.min(acc, c.home.z), 0);
  const maxHomeZ = cardItems.reduce((acc, c) => Math.max(acc, c.home.z), 0);
  const zFloorShift = Math.max(0, -minHomeZ) + 80;

  function focusCard(id) {
    const valid = id ? cardItems.find((c) => c.id === id) : null;
    state.focusedId = valid ? valid.id : null;

    for (const item of cardItems) {
      const isFocused = item.id === state.focusedId;
      item.el.classList.toggle('is-focused', isFocused);
      item.el.classList.toggle('is-dimmed', Boolean(state.focusedId && !isFocused));

      if (isFocused) {
        item.target = {
          x: 0,
          y: -12,
          z: maxHomeZ + 110,
          rotX: 0,
          rotY: 0,
          rotZ: 0,
          scale: 1.06,
        };
      } else if (state.focusedId) {
        // Gently push non-focused cards slightly outward and back
        const pushX = item.home.x === 0 ? (item.home.y > 0 ? 0 : -260) : Math.sign(item.home.x) * (Math.abs(item.home.x) + 60);
        item.target = {
          x: pushX,
          y: item.home.y,
          z: Math.max(minHomeZ - 30, item.home.z - 55),
          rotX: item.home.rotX,
          rotY: item.home.rotY,
          rotZ: item.home.rotZ,
          scale: item.home.scale * 0.94,
        };
      } else {
        item.target = { ...item.home };
      }
    }

    onFocusChange(state.focusedId);
  }

  function onContainerPointerDown(e) {
    if (e.target === container && state.focusedId) {
      focusCard(null);
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && state.focusedId) {
      focusCard(null);
    }
  }

  function onPointerMove(e) {
    if (!state.pointerParallax) return;
    const rect = container.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    const dampFactor = state.focusedId ? 0.35 : 1;
    state.targetRotY = nx * state.maxTiltDeg * dampFactor;
    state.targetRotX = -ny * state.maxTiltDeg * 0.75 * dampFactor;
    state.targetPanX = -nx * state.panRange * dampFactor;
    state.targetPanY = -ny * state.panRange * 0.5 * dampFactor;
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

    const worldZ = state.zoom - zFloorShift;
    world.style.transform =
      `translate3d(${state.panX.toFixed(2)}px, ${state.panY.toFixed(2)}px, ${worldZ.toFixed(2)}px) ` +
      `rotateX(${state.rotX.toFixed(2)}deg) rotateY(${state.rotY.toFixed(2)}deg)`;

    // Smoothly interpolate each card's transform toward its target pose
    const cardK = Math.min(0.22, k * 1.35);
    for (const c of cardItems) {
      c.cur.x += (c.target.x - c.cur.x) * cardK;
      c.cur.y += (c.target.y - c.cur.y) * cardK;
      c.cur.z += (c.target.z - c.cur.z) * cardK;
      c.cur.rotX += (c.target.rotX - c.cur.rotX) * cardK;
      c.cur.rotY += (c.target.rotY - c.cur.rotY) * cardK;
      c.cur.rotZ += (c.target.rotZ - c.cur.rotZ) * cardK;
      c.cur.scale += (c.target.scale - c.cur.scale) * cardK;
    }

    // Compute approximate projected depth for crisp DOM stacking order
    const radY = (state.rotY * Math.PI) / 180;
    const radX = (state.rotX * Math.PI) / 180;
    const sinY = Math.sin(radY);
    const cosY = Math.cos(radY);
    const sinX = Math.sin(radX);
    const cosX = Math.cos(radX);

    const sorted = cardItems.map((c) => {
      const zAfterY = c.cur.z * cosY - c.cur.x * sinY;
      const depth = zAfterY * cosX + c.cur.y * sinX;
      return { card: c, depth };
    });
    sorted.sort((a, b) => a.depth - b.depth);

    sorted.forEach(({ card }, order) => {
      const zIndex = card.id === state.focusedId ? 50 : 10 + order;
      const safeZ = Math.max(20, card.cur.z + zFloorShift);
      card.el.style.zIndex = String(zIndex);
      card.el.style.transform =
        `translate3d(-50%, -50%, 0) ` +
        `translate3d(${card.cur.x.toFixed(2)}px, ${card.cur.y.toFixed(2)}px, ${safeZ.toFixed(2)}px) ` +
        `rotateX(${card.cur.rotX.toFixed(2)}deg) rotateY(${card.cur.rotY.toFixed(2)}deg) rotateZ(${card.cur.rotZ.toFixed(2)}deg) ` +
        `scale(${card.cur.scale.toFixed(3)})`;
    });

    state.rafId = requestAnimationFrame(tick);
  }

  window.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerleave', onPointerLeave);
  container.addEventListener('pointerdown', onContainerPointerDown);
  window.addEventListener('keydown', onKeyDown);
  state.rafId = requestAnimationFrame(tick);

  return {
    world,
    cards: cardItems,
    setCamera,
    focusCard,
    resetFocus: () => focusCard(null),
    getFocusedId: () => state.focusedId,
    setConfig(partial = {}) {
      if (partial.perspective !== undefined) {
        state.perspective = partial.perspective;
        container.style.perspective = `${partial.perspective}px`;
      }
      if (partial.maxTiltDeg !== undefined) state.maxTiltDeg = partial.maxTiltDeg;
      if (partial.panRange !== undefined) state.panRange = partial.panRange;
      if (partial.damping !== undefined) state.damping = partial.damping;
      if (partial.pointerParallax !== undefined) state.pointerParallax = Boolean(partial.pointerParallax);
      if (partial.clickToFocus !== undefined) state.clickToFocus = Boolean(partial.clickToFocus);
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      container.removeEventListener('pointerdown', onContainerPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      world.remove();
    },
  };
}
