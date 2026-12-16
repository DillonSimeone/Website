/**
 * origami-fold.js - Kinetic Kit
 * 3D CSS hinged multi-panel origami folding sections and drawers
 * with exact trigonometric crease locking, dynamic crease-shadow darkening,
 * and spring-damped drag handle or click actuation.
 */

export function createOrigamiFold({
  container,
  axis = 'vertical', // 'vertical' | 'trifold'
  panelSize = 112,
  initialProgress = 0.85,
  stiffness = 140,
  damping = 16,
  shadowIntensity = 0.72,
  onProgress = () => {},
} = {}) {
  if (!container) throw new Error('createOrigamiFold requires a container.');

  const panels = Array.from(container.querySelectorAll('[data-origami-panel]'));
  const handle = container.querySelector('[data-origami-handle]');
  const body = container.querySelector('[data-origami-body]') || container;

  const cfg = {
    axis,
    panelSize,
    stiffness,
    damping,
    shadowIntensity,
  };

  // Inject crease shade overlays into each panel
  const shades = panels.map((panel) => {
    let shade = panel.querySelector('.k-origami-shade');
    if (!shade) {
      shade = document.createElement('div');
      shade.className = 'k-origami-shade';
      shade.setAttribute('aria-hidden', 'true');
      panel.appendChild(shade);
    }
    return shade;
  });

  const state = {
    progress: initialProgress,
    target: initialProgress,
    velocity: 0,
    dragging: false,
    dragStartPos: 0,
    dragStartProgress: initialProgress,
    dragMoved: false,
    lastTime: performance.now(),
    rafId: null,
    destroyed: false,
  };

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function setProgress(p, immediate = false) {
    state.target = clamp(p, 0, 1);
    if (immediate) {
      state.progress = state.target;
      state.velocity = 0;
    }
  }

  function toggle() {
    setProgress(state.target > 0.5 ? 0 : 1);
  }

  function onHandleDown(e) {
    e.preventDefault();
    state.dragging = true;
    state.dragMoved = false;
    state.dragStartPos = cfg.axis === 'vertical' ? e.clientY : e.clientX;
    state.dragStartProgress = state.progress;
    if (handle) handle.classList.add('is-dragging');
  }

  function onPointerMove(e) {
    if (!state.dragging) return;
    const cur = cfg.axis === 'vertical' ? e.clientY : e.clientX;
    const delta = cur - state.dragStartPos;
    if (Math.abs(delta) > 4) state.dragMoved = true;
    const span = cfg.axis === 'vertical' ? panels.length * cfg.panelSize : cfg.panelSize * 2.2;
    state.target = clamp(state.dragStartProgress + delta / Math.max(60, span), 0, 1);
    state.progress = state.target;
    state.velocity = 0;
  }

  function onPointerUp() {
    if (!state.dragging) return;
    state.dragging = false;
    if (handle) handle.classList.remove('is-dragging');
    if (!state.dragMoved) {
      toggle();
    } else {
      // Gently snap near extremes
      if (state.target < 0.14) state.target = 0;
      else if (state.target > 0.86) state.target = 1;
    }
  }

  function renderFold(p) {
    const foldFactor = 1 - clamp(p, 0, 1);
    const maxAngle = Math.PI * 0.485; // ~87.3 deg
    const theta = foldFactor * maxAngle;
    const deg = (theta * 180) / Math.PI;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    if (cfg.axis === 'vertical') {
      const H = cfg.panelSize;
      const totalH = Math.max(12, panels.length * H * cosT);
      body.style.height = `${totalH.toFixed(1)}px`;

      panels.forEach((panel, i) => {
        const isOdd = i % 2 === 1;
        const y = i * H * cosT;
        const z = isOdd ? -H * sinT : 0;
        const rotX = isOdd ? deg : -deg;

        panel.style.height = `${H}px`;
        panel.style.transformOrigin = 'top center';
        panel.style.transform = `translate3d(0, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateX(${rotX.toFixed(2)}deg)`;

        // Dynamic crease shadow: upper valley face darkens more, lower catches rim light
        const dark = (isOdd ? 0.88 : 0.42) * sinT * cfg.shadowIntensity;
        const highlight = (!isOdd ? 0.14 : 0.04) * sinT;
        shades[i].style.background = isOdd
          ? `linear-gradient(180deg, rgba(2, 6, 16, ${(dark * 1.1).toFixed(3)}) 0%, rgba(2, 6, 16, ${(dark * 0.55).toFixed(3)}) 100%)`
          : `linear-gradient(180deg, rgba(125, 211, 252, ${highlight.toFixed(3)}) 0%, rgba(2, 6, 16, ${dark.toFixed(3)}) 100%)`;
      });
    } else if (cfg.axis === 'trifold') {
      // 3 panels: [0] left wing, [1] center spine, [2] right wing
      const wingDeg = foldFactor * 108;
      const shadeVal = Math.sin(Math.min(Math.PI / 2, (wingDeg * Math.PI) / 180)) * cfg.shadowIntensity;

      if (panels[0]) {
        panels[0].style.transformOrigin = 'right center';
        panels[0].style.transform = `rotateY(${wingDeg.toFixed(2)}deg)`;
        shades[0].style.background = `linear-gradient(90deg, rgba(2, 6, 16, ${(shadeVal * 0.35).toFixed(3)}) 0%, rgba(2, 6, 16, ${(shadeVal * 0.95).toFixed(3)}) 100%)`;
      }
      if (panels[1]) {
        panels[1].style.transform = 'translateZ(0px)';
        shades[1].style.background = `linear-gradient(90deg, rgba(2, 6, 16, ${(shadeVal * 0.45).toFixed(3)}) 0%, transparent 25%, transparent 75%, rgba(2, 6, 16, ${(shadeVal * 0.45).toFixed(3)}) 100%)`;
      }
      if (panels[2]) {
        panels[2].style.transformOrigin = 'left center';
        panels[2].style.transform = `rotateY(${(-wingDeg).toFixed(2)}deg)`;
        shades[2].style.background = `linear-gradient(270deg, rgba(2, 6, 16, ${(shadeVal * 0.35).toFixed(3)}) 0%, rgba(2, 6, 16, ${(shadeVal * 0.95).toFixed(3)}) 100%)`;
      }
    }

    onProgress({ progress: clamp(p, 0, 1), angleDeg: deg });
  }

  function tick(now) {
    if (state.destroyed) return;
    const dt = Math.min(0.033, Math.max(0.004, (now - state.lastTime) / 1000));
    state.lastTime = now;

    if (!state.dragging) {
      const accel = -cfg.stiffness * (state.progress - state.target) - cfg.damping * state.velocity;
      state.velocity += accel * dt;
      state.progress += state.velocity * dt;
      if (Math.abs(state.progress - state.target) < 0.0004 && Math.abs(state.velocity) < 0.0004) {
        state.progress = state.target;
        state.velocity = 0;
      }
    }

    renderFold(state.progress);
    state.rafId = requestAnimationFrame(tick);
  }

  if (handle) handle.addEventListener('pointerdown', onHandleDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  renderFold(state.progress);
  state.rafId = requestAnimationFrame(tick);

  return {
    setProgress,
    toggle,
    getProgress: () => state.progress,
    setConfig(partial = {}) {
      if (partial.stiffness !== undefined) cfg.stiffness = partial.stiffness;
      if (partial.damping !== undefined) cfg.damping = partial.damping;
      if (partial.shadowIntensity !== undefined) cfg.shadowIntensity = partial.shadowIntensity;
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      if (handle) handle.removeEventListener('pointerdown', onHandleDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    },
  };
}
