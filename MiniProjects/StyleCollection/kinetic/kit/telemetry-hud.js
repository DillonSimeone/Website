/**
 * telemetry-hud.js — Kinetic Kit
 * Live FPS counter, blinking status badge, metric readouts,
 * and collapsible diagnostics / override drawer.
 */

export function createTelemetryHud({
  container = document.body,
  title = 'TELEMETRY',
  status = 'ONLINE',
  metrics = [],
  overrides = [],
  onOverrideChange = () => {},
} = {}) {
  const state = {
    frames: 0,
    lastSample: performance.now(),
    fps: 60,
    rafId: null,
    destroyed: false,
    drawerOpen: false,
  };

  const root = document.createElement('section');
  root.className = 'k-telemetry-hud';
  root.setAttribute('aria-label', `${title} telemetry overlay`);

  root.innerHTML = `
    <div class="k-tel-bar">
      <div class="k-tel-status">
        <span class="k-tel-led" aria-hidden="true"></span>
        <span class="k-tel-title"></span>
        <span class="k-tel-badge"></span>
      </div>
      <div class="k-tel-fps-wrap">
        <span class="k-tel-fps">60</span>
        <span class="k-tel-unit">FPS</span>
      </div>
      <button type="button" class="k-tel-diag-btn" aria-expanded="false">DIAG</button>
    </div>
    <div class="k-tel-metrics"></div>
    <div class="k-tel-drawer" hidden>
      <div class="k-tel-drawer-head">OVERRIDES & DIAGNOSTICS</div>
      <div class="k-tel-overrides"></div>
    </div>
  `;

  const titleEl = root.querySelector('.k-tel-title');
  const badgeEl = root.querySelector('.k-tel-badge');
  const fpsEl = root.querySelector('.k-tel-fps');
  const diagBtn = root.querySelector('.k-tel-diag-btn');
  const metricsEl = root.querySelector('.k-tel-metrics');
  const drawerEl = root.querySelector('.k-tel-drawer');
  const overridesEl = root.querySelector('.k-tel-overrides');

  titleEl.textContent = title;
  badgeEl.textContent = status;

  const metricNodes = new Map();
  for (const m of metrics) {
    const item = document.createElement('div');
    item.className = 'k-tel-metric';
    const k = document.createElement('span');
    k.className = 'k-tel-metric-label';
    k.textContent = m.label || m.id;
    const v = document.createElement('span');
    v.className = 'k-tel-metric-val';
    v.textContent = m.value !== undefined ? String(m.value) : '—';
    item.append(k, v);
    metricsEl.appendChild(item);
    metricNodes.set(m.id, v);
  }

  for (const ov of overrides) {
    const row = document.createElement('label');
    row.className = 'k-tel-override';
    const text = document.createElement('span');
    text.textContent = ov.label || ov.id;
    const input = document.createElement('input');
    input.type = ov.type === 'range' ? 'range' : 'checkbox';
    if (ov.type === 'range') {
      input.min = String(ov.min ?? 0);
      input.max = String(ov.max ?? 100);
      input.step = String(ov.step ?? 1);
      input.value = String(ov.value ?? 50);
      input.addEventListener('input', () => {
        onOverrideChange(ov.id, parseFloat(input.value));
      });
    } else {
      input.checked = Boolean(ov.value);
      input.addEventListener('change', () => {
        onOverrideChange(ov.id, input.checked);
      });
    }
    row.append(text, input);
    overridesEl.appendChild(row);
  }

  if (overrides.length === 0) {
    diagBtn.style.display = 'none';
  }

  diagBtn.addEventListener('click', () => {
    state.drawerOpen = !state.drawerOpen;
    drawerEl.hidden = !state.drawerOpen;
    diagBtn.setAttribute('aria-expanded', String(state.drawerOpen));
    root.classList.toggle('is-diag-open', state.drawerOpen);
  });

  container.appendChild(root);

  function tick(now) {
    if (state.destroyed) return;
    state.frames += 1;
    const delta = now - state.lastSample;
    if (delta >= 400) {
      state.fps = Math.round((state.frames * 1000) / delta);
      fpsEl.textContent = String(state.fps);
      fpsEl.dataset.health = state.fps >= 50 ? 'good' : state.fps >= 30 ? 'warn' : 'low';
      state.frames = 0;
      state.lastSample = now;
    }
    state.rafId = requestAnimationFrame(tick);
  }

  state.rafId = requestAnimationFrame(tick);

  return {
    el: root,
    setMetric(id, value) {
      const node = metricNodes.get(id);
      if (node) node.textContent = String(value);
    },
    setStatus(label, level = 'ok') {
      badgeEl.textContent = label;
      root.dataset.level = level;
    },
    setDrawerOpen(open) {
      state.drawerOpen = Boolean(open);
      drawerEl.hidden = !state.drawerOpen;
      diagBtn.setAttribute('aria-expanded', String(state.drawerOpen));
      root.classList.toggle('is-diag-open', state.drawerOpen);
    },
    getFps: () => state.fps,
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      root.remove();
    },
  };
}
