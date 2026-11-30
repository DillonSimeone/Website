/**
 * scroll-rail.js — Kinetic Kit
 * Wheel, touch, and keyboard-driven smooth progress rail `t ∈ [0, 1]`
 * with waypoint snapping, section dots, and prev/next navigation.
 */

export function createScrollRail({
  stops = [0, 0.25, 0.5, 0.75, 1],
  labels = [],
  damping = 0.085,
  wheelSensitivity = 0.00055,
  snap = true,
  snapDelayMs = 260,
  mount = null,
  onUpdate = () => {},
  onStopChange = () => {},
} = {}) {
  const state = {
    stops: normalizeStops(stops),
    labels,
    damping,
    wheelSensitivity,
    snap,
    snapDelayMs,
    target: 0,
    current: 0,
    velocity: 0,
    activeStop: 0,
    rafId: null,
    snapTimer: null,
    destroyed: false,
    touchY: null,
  };

  let navEl = null;
  let dotButtons = [];
  let prevBtn = null;
  let nextBtn = null;

  function normalizeStops(raw) {
    if (!Array.isArray(raw) || raw.length === 0) return [0, 1];
    return raw.map((v) => clamp(Number(v) || 0, 0, 1)).sort((a, b) => a - b);
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function nearestStopIndex(t) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < state.stops.length; i++) {
      const d = Math.abs(state.stops[i] - t);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function scheduleSnap() {
    if (state.snapTimer) clearTimeout(state.snapTimer);
    if (!state.snap) return;
    state.snapTimer = setTimeout(() => {
      const idx = nearestStopIndex(state.target);
      state.target = state.stops[idx];
    }, state.snapDelayMs);
  }

  function goToStop(index) {
    const clamped = clamp(index, 0, state.stops.length - 1);
    state.target = state.stops[clamped];
    if (state.snapTimer) clearTimeout(state.snapTimer);
  }

  function next() {
    const idx = nearestStopIndex(state.target);
    goToStop(idx + 1);
  }

  function prev() {
    const idx = nearestStopIndex(state.target);
    goToStop(idx - 1);
  }

  function setProgress(t, immediate = false) {
    state.target = clamp(t, 0, 1);
    if (immediate) state.current = state.target;
  }

  function onWheel(e) {
    // Allow scrolling inside the demo drawer without hijacking
    if (e.target && e.target.closest && e.target.closest('.kui-drawer')) return;
    e.preventDefault();
    const delta = e.deltaY * state.wheelSensitivity;
    state.target = clamp(state.target + delta, 0, 1);
    scheduleSnap();
  }

  function onTouchStart(e) {
    if (e.target && e.target.closest && e.target.closest('.kui-drawer')) return;
    if (e.touches.length === 1) {
      state.touchY = e.touches[0].clientY;
    }
  }

  function onTouchMove(e) {
    if (state.touchY === null || e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    const dy = state.touchY - y;
    state.touchY = y;
    state.target = clamp(state.target + dy * state.wheelSensitivity * 2.4, 0, 1);
    scheduleSnap();
  }

  function onTouchEnd() {
    state.touchY = null;
  }

  function onKeyDown(e) {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
      e.preventDefault();
      next();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      prev();
    } else if (e.key === 'Home') {
      e.preventDefault();
      goToStop(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      goToStop(state.stops.length - 1);
    }
  }

  function renderControls(container) {
    if (!container) return;
    navEl = document.createElement('nav');
    navEl.className = 'k-scroll-rail-nav';
    navEl.setAttribute('aria-label', 'Scroll rail waypoints');

    prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'k-rail-arrow';
    prevBtn.setAttribute('aria-label', 'Previous waypoint');
    prevBtn.textContent = '‹';
    prevBtn.addEventListener('click', prev);

    const dotsWrap = document.createElement('div');
    dotsWrap.className = 'k-rail-dots';

    dotButtons = state.stops.map((stop, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'k-rail-dot';
      const lbl = state.labels[idx] || `Stop ${idx + 1}`;
      btn.setAttribute('aria-label', lbl);
      btn.title = lbl;
      btn.addEventListener('click', () => goToStop(idx));
      dotsWrap.appendChild(btn);
      return btn;
    });

    nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'k-rail-arrow';
    nextBtn.setAttribute('aria-label', 'Next waypoint');
    nextBtn.textContent = '›';
    nextBtn.addEventListener('click', next);

    navEl.append(prevBtn, dotsWrap, nextBtn);
    container.appendChild(navEl);
    updateNavUI(0);
  }

  function updateNavUI(activeIdx) {
    dotButtons.forEach((btn, i) => {
      btn.classList.toggle('is-active', i === activeIdx);
      btn.setAttribute('aria-current', i === activeIdx ? 'step' : 'false');
    });
    if (prevBtn) prevBtn.disabled = activeIdx <= 0;
    if (nextBtn) nextBtn.disabled = activeIdx >= state.stops.length - 1;
  }

  function tick() {
    if (state.destroyed) return;
    const prevVal = state.current;
    state.current += (state.target - state.current) * state.damping;
    if (Math.abs(state.target - state.current) < 0.00005) {
      state.current = state.target;
    }
    state.velocity = state.current - prevVal;

    const stopIdx = nearestStopIndex(state.current);
    if (stopIdx !== state.activeStop) {
      state.activeStop = stopIdx;
      updateNavUI(stopIdx);
      onStopChange({
        index: stopIdx,
        stop: state.stops[stopIdx],
        label: state.labels[stopIdx] || `Stop ${stopIdx + 1}`,
      });
    }

    onUpdate({
      t: state.current,
      target: state.target,
      velocity: state.velocity,
      stopIndex: state.activeStop,
    });

    state.rafId = requestAnimationFrame(tick);
  }

  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('keydown', onKeyDown);

  if (mount) renderControls(mount);
  onStopChange({
    index: 0,
    stop: state.stops[0],
    label: state.labels[0] || 'Stop 1',
  });
  state.rafId = requestAnimationFrame(tick);

  return {
    goToStop,
    next,
    prev,
    setProgress,
    getState: () => ({
      t: state.current,
      target: state.target,
      stopIndex: state.activeStop,
    }),
    setConfig(partial = {}) {
      if (partial.damping !== undefined) state.damping = partial.damping;
      if (partial.snap !== undefined) state.snap = Boolean(partial.snap);
      if (partial.wheelSensitivity !== undefined) state.wheelSensitivity = partial.wheelSensitivity;
      if (partial.snapDelayMs !== undefined) state.snapDelayMs = partial.snapDelayMs;
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      if (state.snapTimer) clearTimeout(state.snapTimer);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('keydown', onKeyDown);
      if (navEl) navEl.remove();
    },
  };
}
