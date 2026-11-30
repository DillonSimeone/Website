/**
 * boot-veil.js — Kinetic Kit
 * Staged cinematic intro veil with [SPACE] skip, replay method,
 * and automatic `prefers-reduced-motion` instant skip.
 */

export function createBootVeil({
  title = 'SYSTEM INITIALIZING',
  subtitle = 'ESTABLISHING SIGNAL LINK',
  stages = [
    'CALIBRATING VIEWPORT MATRIX',
    'MOUNTING AUDIO-VISUAL BUS',
    'SYNCHRONIZING KINETIC STAGE',
  ],
  durationMs = 2600,
  respectReducedMotion = true,
  autoPlay = true,
  onStage = () => {},
  onComplete = () => {},
} = {}) {
  const state = {
    durationMs,
    respectReducedMotion,
    active: false,
    timers: [],
    rafId: null,
    destroyed: false,
  };

  const veil = document.createElement('div');
  veil.className = 'k-boot-veil';
  veil.setAttribute('role', 'status');
  veil.setAttribute('aria-live', 'polite');
  veil.innerHTML = `
    <div class="k-boot-veil-inner">
      <div class="k-boot-kicker">BOOT SEQUENCE</div>
      <h1 class="k-boot-title"></h1>
      <p class="k-boot-subtitle"></p>
      <div class="k-boot-bar-track">
        <div class="k-boot-bar-fill"></div>
      </div>
      <div class="k-boot-footer">
        <span class="k-boot-stage"></span>
        <button type="button" class="k-boot-skip">PRESS [SPACE] TO SKIP</button>
      </div>
    </div>
  `;

  const titleEl = veil.querySelector('.k-boot-title');
  const subtitleEl = veil.querySelector('.k-boot-subtitle');
  const fillEl = veil.querySelector('.k-boot-bar-fill');
  const stageEl = veil.querySelector('.k-boot-stage');
  const skipBtn = veil.querySelector('.k-boot-skip');

  titleEl.textContent = title;
  subtitleEl.textContent = subtitle;
  document.body.appendChild(veil);

  function clearAllTimers() {
    state.timers.forEach((t) => clearTimeout(t));
    state.timers = [];
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
  }

  function finish(reason = 'completed') {
    if (!state.active) return;
    state.active = false;
    clearAllTimers();
    fillEl.style.width = '100%';
    veil.classList.add('is-exiting');
    const hideTimer = setTimeout(() => {
      veil.classList.remove('is-visible', 'is-exiting');
      veil.style.display = 'none';
      onComplete({ reason });
    }, reason === 'reduced-motion' ? 0 : 420);
    state.timers.push(hideTimer);
  }

  function play() {
    if (state.destroyed) return;
    clearAllTimers();

    const prefersReduced =
      state.respectReducedMotion &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      state.active = true;
      veil.style.display = 'none';
      finish('reduced-motion');
      return;
    }

    state.active = true;
    veil.style.display = 'grid';
    veil.classList.remove('is-exiting');
    // Force reflow for clean CSS transitions
    void veil.offsetWidth;
    veil.classList.add('is-visible');
    fillEl.style.width = '0%';

    const total = Math.max(400, state.durationMs);
    const startTime = performance.now();
    let lastStageIdx = -1;

    function animateProgress(now) {
      if (!state.active || state.destroyed) return;
      const pct = Math.min(1, (now - startTime) / total);
      fillEl.style.width = `${(pct * 100).toFixed(1)}%`;

      const stageIdx = Math.min(stages.length - 1, Math.floor(pct * stages.length));
      if (stageIdx !== lastStageIdx && stages[stageIdx]) {
        lastStageIdx = stageIdx;
        stageEl.textContent = stages[stageIdx];
        onStage({ index: stageIdx, text: stages[stageIdx], progress: pct });
      }

      if (pct < 1) {
        state.rafId = requestAnimationFrame(animateProgress);
      } else {
        finish('completed');
      }
    }

    state.rafId = requestAnimationFrame(animateProgress);
  }

  function onKeyDown(e) {
    if (!state.active) return;
    if (e.code === 'Space' || e.key === 'Escape') {
      e.preventDefault();
      finish('skipped');
    }
  }

  skipBtn.addEventListener('click', () => finish('skipped'));
  window.addEventListener('keydown', onKeyDown);

  if (autoPlay) {
    play();
  } else {
    veil.style.display = 'none';
  }

  return {
    el: veil,
    play,
    replay: play,
    skip: () => finish('skipped'),
    setConfig(partial = {}) {
      if (partial.durationMs !== undefined) state.durationMs = partial.durationMs;
      if (partial.respectReducedMotion !== undefined) {
        state.respectReducedMotion = Boolean(partial.respectReducedMotion);
      }
      if (partial.title !== undefined) titleEl.textContent = partial.title;
      if (partial.subtitle !== undefined) subtitleEl.textContent = partial.subtitle;
    },
    destroy() {
      state.destroyed = true;
      clearAllTimers();
      window.removeEventListener('keydown', onKeyDown);
      veil.remove();
    },
  };
}
