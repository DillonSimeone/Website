/**
 * velocity-warp.js - Kinetic Kit
 * Smooth wheel & drag scroll surface where scroll velocity physically skews,
 * stretches, and shears headlines and media strips with damped spring rebound.
 */

export function createVelocityWarp({
  viewport,
  content,
  skewGain = 0.018,
  stretchGain = 0.00055,
  maxSkewDeg = 18,
  stiffness = 135,
  damping = 14,
  scrollSmoothing = 0.11,
  onFrame = () => {},
} = {}) {
  if (!viewport || !content) {
    throw new Error('createVelocityWarp requires viewport and content elements.');
  }

  const cfg = {
    skewGain,
    stretchGain,
    maxSkewDeg,
    stiffness,
    damping,
    scrollSmoothing,
  };

  const headlines = Array.from(content.querySelectorAll('[data-warp-headline]'));
  const strips = Array.from(content.querySelectorAll('[data-warp-strip]'));

  const state = {
    targetY: 0,
    currentY: 0,
    scrollVel: 0,
    warp: 0,
    warpVel: 0,
    dragging: false,
    lastDragY: 0,
    lastTime: performance.now(),
    rafId: null,
    destroyed: false,
  };

  function getMaxScroll() {
    return Math.max(0, content.scrollHeight - viewport.clientHeight);
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function onWheel(e) {
    if (e.target && e.target.closest && e.target.closest('.kui-drawer')) return;
    e.preventDefault();
    state.targetY = clamp(state.targetY + e.deltaY * 1.15, 0, getMaxScroll());
  }

  function onPointerDown(e) {
    if (e.target && e.target.closest && (e.target.closest('.kui-drawer') || e.target.closest('.kui-back-pill') || e.target.closest('button'))) {
      return;
    }
    state.dragging = true;
    state.lastDragY = e.clientY;
    viewport.classList.add('is-dragging');
  }

  function onPointerMove(e) {
    if (!state.dragging) return;
    const dy = state.lastDragY - e.clientY;
    state.lastDragY = e.clientY;
    state.targetY = clamp(state.targetY + dy * 1.65, 0, getMaxScroll());
  }

  function onPointerUp() {
    if (!state.dragging) return;
    state.dragging = false;
    viewport.classList.remove('is-dragging');
  }

  function impulse(deltaY = 950) {
    const maxS = getMaxScroll();
    const next = state.targetY + deltaY;
    state.targetY = next > maxS ? Math.max(0, state.targetY - Math.abs(deltaY)) : clamp(next, 0, maxS);
  }

  function tick(now) {
    if (state.destroyed) return;
    const dt = Math.min(0.033, Math.max(0.004, (now - state.lastTime) / 1000));
    state.lastTime = now;

    const prevY = state.currentY;
    state.currentY += (state.targetY - state.currentY) * cfg.scrollSmoothing;
    if (Math.abs(state.targetY - state.currentY) < 0.05) {
      state.currentY = state.targetY;
    }

    // Pixels per second scroll velocity
    state.scrollVel = (state.currentY - prevY) / dt;

    // Target warp driven by instantaneous scroll velocity
    const rawTargetWarp = clamp(state.scrollVel * cfg.skewGain, -cfg.maxSkewDeg, cfg.maxSkewDeg);

    // Second-order spring rebound on warp deformation
    const accel = -cfg.stiffness * (state.warp - rawTargetWarp) - cfg.damping * state.warpVel;
    state.warpVel += accel * dt;
    state.warp += state.warpVel * dt;

    const absWarp = Math.abs(state.warp);
    const stretchY = 1 + Math.min(0.32, absWarp * cfg.stretchGain * 26);
    const compressX = 1 - Math.min(0.08, absWarp * cfg.stretchGain * 6);
    const shearX = state.warp * 1.35;
    const skewY = state.warp * 0.42;
    const chromaPx = Math.min(10, absWarp * 0.55);

    content.style.transform = `translate3d(0, ${(-state.currentY).toFixed(2)}px, 0)`;

    headlines.forEach((el, idx) => {
      const dir = idx % 2 === 0 ? 1 : -1;
      el.style.transform = `skewX(${(shearX * dir).toFixed(2)}deg) scaleY(${stretchY.toFixed(3)})`;
      el.style.textShadow =
        chromaPx > 0.35
          ? `${(chromaPx * dir).toFixed(1)}px 0 0 rgba(56, 189, 248, 0.55), ${(-chromaPx * dir).toFixed(1)}px 0 0 rgba(244, 114, 182, 0.55)`
          : 'none';
    });

    strips.forEach((el, idx) => {
      const lag = (idx % 2 === 0 ? 1 : -1) * state.warp * 1.8;
      el.style.transform = `translate3d(${lag.toFixed(2)}px, 0, 0) skewY(${skewY.toFixed(2)}deg) scale(${compressX.toFixed(3)}, ${stretchY.toFixed(3)})`;
    });

    onFrame({
      scrollY: state.currentY,
      maxScroll: getMaxScroll(),
      velocity: state.scrollVel,
      warpDeg: state.warp,
      stretchY,
    });

    state.rafId = requestAnimationFrame(tick);
  }

  viewport.addEventListener('wheel', onWheel, { passive: false });
  viewport.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  state.rafId = requestAnimationFrame(tick);

  return {
    impulse,
    scrollToTop() {
      state.targetY = 0;
    },
    setConfig(partial = {}) {
      if (partial.skewGain !== undefined) cfg.skewGain = partial.skewGain;
      if (partial.maxSkewDeg !== undefined) cfg.maxSkewDeg = partial.maxSkewDeg;
      if (partial.stiffness !== undefined) cfg.stiffness = partial.stiffness;
      if (partial.damping !== undefined) cfg.damping = partial.damping;
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      viewport.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    },
  };
}
