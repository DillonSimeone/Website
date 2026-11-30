/**
 * secret-portal.js — Kinetic Kit
 * Press-and-hold radial ring progress trigger + `history.pushState` / `popstate`
 * reversible secret portal state.
 */

export function createSecretPortal({
  triggerEl,
  holdMs = 1100,
  hashKey = '#portal',
  onProgress = () => {},
  onEnter = () => {},
  onExit = () => {},
} = {}) {
  if (!triggerEl) {
    throw new Error('createSecretPortal requires a triggerEl.');
  }

  const state = {
    holdMs,
    hashKey: hashKey.startsWith('#') ? hashKey : `#${hashKey}`,
    holding: false,
    inPortal: false,
    startTime: 0,
    progress: 0,
    rafId: null,
    destroyed: false,
  };

  // Inject SVG progress ring inside triggerEl
  const ringSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ringSvg.setAttribute('viewBox', '0 0 100 100');
  ringSvg.setAttribute('class', 'k-portal-ring');
  ringSvg.setAttribute('aria-hidden', 'true');

  const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  track.setAttribute('cx', '50');
  track.setAttribute('cy', '50');
  track.setAttribute('r', '45');
  track.setAttribute('class', 'k-portal-ring-track');

  const fill = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  fill.setAttribute('cx', '50');
  fill.setAttribute('cy', '50');
  fill.setAttribute('r', '45');
  fill.setAttribute('class', 'k-portal-ring-fill');

  const circumference = 2 * Math.PI * 45;
  fill.style.strokeDasharray = `${circumference}`;
  fill.style.strokeDashoffset = `${circumference}`;

  ringSvg.append(track, fill);
  triggerEl.classList.add('k-portal-trigger');
  triggerEl.appendChild(ringSvg);

  function setVisualProgress(p) {
    const clamped = Math.max(0, Math.min(1, p));
    state.progress = clamped;
    fill.style.strokeDashoffset = `${(circumference * (1 - clamped)).toFixed(2)}`;
    onProgress(clamped);
  }

  function enter({ pushHistory = true } = {}) {
    if (state.inPortal) return;
    state.inPortal = true;
    state.holding = false;
    setVisualProgress(0);
    triggerEl.classList.remove('is-holding');
    if (pushHistory && window.location.hash !== state.hashKey) {
      history.pushState({ kineticPortal: state.hashKey }, '', state.hashKey);
    }
    onEnter({ hashKey: state.hashKey });
  }

  function exit({ useHistoryBack = false } = {}) {
    if (!state.inPortal) return;
    state.inPortal = false;
    if (useHistoryBack && window.location.hash === state.hashKey) {
      history.back();
    } else if (window.location.hash === state.hashKey) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    onExit({ hashKey: state.hashKey });
  }

  function tick(now) {
    if (!state.holding || state.destroyed) return;
    const elapsed = now - state.startTime;
    const p = Math.min(1, elapsed / Math.max(200, state.holdMs));
    setVisualProgress(p);
    if (p >= 1) {
      enter({ pushHistory: true });
      return;
    }
    state.rafId = requestAnimationFrame(tick);
  }

  function startHold(e) {
    if (state.inPortal || state.destroyed) return;
    if (e.type === 'pointerdown' && e.button !== 0) return;
    state.holding = true;
    state.startTime = performance.now();
    triggerEl.classList.add('is-holding');
    state.rafId = requestAnimationFrame(tick);
  }

  function cancelHold() {
    if (!state.holding) return;
    state.holding = false;
    if (state.rafId) cancelAnimationFrame(state.rafId);
    triggerEl.classList.remove('is-holding');
    setVisualProgress(0);
  }

  function onPopState() {
    const hasHash = window.location.hash === state.hashKey;
    if (hasHash && !state.inPortal) {
      enter({ pushHistory: false });
    } else if (!hasHash && state.inPortal) {
      state.inPortal = false;
      onExit({ hashKey: state.hashKey });
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && state.inPortal) {
      e.preventDefault();
      exit({ useHistoryBack: true });
    }
  }

  triggerEl.addEventListener('pointerdown', startHold);
  window.addEventListener('pointerup', cancelHold);
  window.addEventListener('pointercancel', cancelHold);
  triggerEl.addEventListener('pointerleave', cancelHold);
  window.addEventListener('popstate', onPopState);
  window.addEventListener('keydown', onKeyDown);

  // Respect initial hash if page loaded directly into portal
  if (window.location.hash === state.hashKey) {
    enter({ pushHistory: false });
  }

  return {
    enter: () => enter({ pushHistory: true }),
    exit: () => exit({ useHistoryBack: true }),
    isInPortal: () => state.inPortal,
    setConfig(partial = {}) {
      if (partial.holdMs !== undefined) state.holdMs = partial.holdMs;
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      triggerEl.removeEventListener('pointerdown', startHold);
      window.removeEventListener('pointerup', cancelHold);
      window.removeEventListener('pointercancel', cancelHold);
      triggerEl.removeEventListener('pointerleave', cancelHold);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
      ringSvg.remove();
    },
  };
}
