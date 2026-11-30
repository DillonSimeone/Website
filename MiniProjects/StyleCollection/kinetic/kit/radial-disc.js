/**
 * radial-disc.js — Kinetic Kit
 * Diegetic circular rotary control wheel toggled via trigger button or [S] key
 * with pointer-angle sector highlighting and click/release selection.
 */

export function createRadialDisc({
  items = [],
  shortcutKey = 's',
  radius = 124,
  mount = document.body,
  onSelect = () => {},
  onToggle = () => {},
} = {}) {
  const state = {
    open: false,
    radius,
    shortcutKey: String(shortcutKey || 's').toLowerCase(),
    hoveredIndex: -1,
    activeIndex: 0,
    destroyed: false,
  };

  const overlay = document.createElement('div');
  overlay.className = 'k-radial-overlay';
  overlay.setAttribute('aria-hidden', 'true');

  const disc = document.createElement('div');
  disc.className = 'k-radial-disc';
  disc.setAttribute('role', 'menu');

  const ring = document.createElement('div');
  ring.className = 'k-radial-ring';

  const needle = document.createElement('div');
  needle.className = 'k-radial-needle';

  const centerHub = document.createElement('div');
  centerHub.className = 'k-radial-hub';
  centerHub.innerHTML = `<span class="k-radial-hub-label">SELECT</span><span class="k-radial-hub-hint">[${state.shortcutKey.toUpperCase()}]</span>`;

  disc.append(ring, needle, centerHub);
  overlay.appendChild(disc);
  mount.appendChild(overlay);

  const itemEls = [];

  function layoutItems() {
    itemEls.forEach((el) => el.remove());
    itemEls.length = 0;
    const count = Math.max(1, items.length);

    items.forEach((item, idx) => {
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(angle) * state.radius;
      const y = Math.sin(angle) * state.radius;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'k-radial-item';
      btn.setAttribute('role', 'menuitem');
      btn.style.setProperty('--x', `${x.toFixed(1)}px`);
      btn.style.setProperty('--y', `${y.toFixed(1)}px`);
      btn.innerHTML = `
        <span class="k-radial-item-icon">${item.icon || '◈'}</span>
        <span class="k-radial-item-label">${item.label || item.id}</span>
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectIndex(idx);
      });
      disc.appendChild(btn);
      itemEls.push(btn);
    });
    syncActiveState();
  }

  function syncActiveState() {
    itemEls.forEach((el, i) => {
      el.classList.toggle('is-hovered', i === state.hoveredIndex);
      el.classList.toggle('is-active', i === state.activeIndex);
    });
    const labelEl = centerHub.querySelector('.k-radial-hub-label');
    const focused = state.hoveredIndex >= 0 ? items[state.hoveredIndex] : items[state.activeIndex];
    if (labelEl && focused) {
      labelEl.textContent = focused.label || focused.id;
    }
  }

  function selectIndex(idx) {
    if (idx < 0 || idx >= items.length) return;
    state.activeIndex = idx;
    syncActiveState();
    onSelect(items[idx], idx);
    close();
  }

  function open() {
    if (state.open || state.destroyed) return;
    state.open = true;
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    onToggle(true);
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    state.hoveredIndex = -1;
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
    syncActiveState();
    onToggle(false);
  }

  function toggle() {
    if (state.open) close();
    else open();
  }

  function onPointerMove(e) {
    if (!state.open || items.length === 0) return;
    const rect = disc.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist < 26) {
      state.hoveredIndex = -1;
      syncActiveState();
      return;
    }

    // Angle normalized so 0 is top (-90 deg)
    let angle = Math.atan2(dy, dx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    const deg = (angle * 180) / Math.PI;
    needle.style.transform = `translate(-50%, -100%) rotate(${deg.toFixed(1)}deg)`;

    const sector = (Math.PI * 2) / items.length;
    const idx = Math.floor(((angle + sector / 2) % (Math.PI * 2)) / sector);
    if (idx !== state.hoveredIndex) {
      state.hoveredIndex = idx;
      syncActiveState();
    }
  }

  function onOverlayClick(e) {
    if (!state.open) return;
    if (state.hoveredIndex >= 0 && e.target === disc) {
      selectIndex(state.hoveredIndex);
    } else if (e.target === overlay || e.target === centerHub || centerHub.contains(e.target)) {
      close();
    }
  }

  function onKeyDown(e) {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.key.toLowerCase() === state.shortcutKey) {
      e.preventDefault();
      toggle();
    } else if (e.key === 'Escape' && state.open) {
      e.preventDefault();
      close();
    }
  }

  overlay.addEventListener('pointermove', onPointerMove);
  overlay.addEventListener('click', onOverlayClick);
  window.addEventListener('keydown', onKeyDown);

  layoutItems();

  return {
    overlay,
    open,
    close,
    toggle,
    isOpen: () => state.open,
    setConfig(partial = {}) {
      if (partial.radius !== undefined) {
        state.radius = partial.radius;
        layoutItems();
      }
      if (partial.shortcutKey !== undefined) {
        state.shortcutKey = String(partial.shortcutKey).toLowerCase();
        const hintEl = centerHub.querySelector('.k-radial-hub-hint');
        if (hintEl) hintEl.textContent = `[${state.shortcutKey.toUpperCase()}]`;
      }
    },
    destroy() {
      state.destroyed = true;
      overlay.removeEventListener('pointermove', onPointerMove);
      overlay.removeEventListener('click', onOverlayClick);
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();
    },
  };
}
