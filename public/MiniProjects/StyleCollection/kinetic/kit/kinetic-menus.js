/**
 * kinetic-menus.js - Kinetic Kit
 * Four kinetic menu paradigms:
 *  1. createPeelCards   - Physical in-place 3D peel-off viewport card expansion
 *  2. createRadialDisc  - Tactile rotary command wheel with pointer-angle tracking
 *  3. createMagneticDock - Spring-physics magnetic scaling dock with velocity overshoot
 *  4. createFanDeck     - 3D arc fan-out stacked deck menu
 */

/* -------------------------------------------------------------------------- */
/* 1. Peel-Off Viewport Cards                                                 */
/* -------------------------------------------------------------------------- */
export function createPeelCards({
  container,
  durationMs = 520,
  peelTiltDeg = 14,
  onOpen = () => {},
  onClose = () => {},
} = {}) {
  if (!container) throw new Error('createPeelCards requires a container.');

  let activeCard = null;
  let placeholder = null;
  let animating = false;
  const config = { durationMs, peelTiltDeg };

  const backdrop = document.createElement('div');
  backdrop.className = 'k-peel-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  document.body.appendChild(backdrop);

  function openCard(card) {
    if (animating || activeCard === card) return;
    if (activeCard) closeActive();

    animating = true;
    activeCard = card;

    const rect = card.getBoundingClientRect();
    placeholder = document.createElement('div');
    placeholder.className = 'k-peel-placeholder';
    placeholder.style.width = `${rect.width}px`;
    placeholder.style.height = `${rect.height}px`;
    card.parentNode.insertBefore(placeholder, card);

    // Pin the exact DOM element to its viewport coordinates before peeling
    card.style.position = 'fixed';
    card.style.left = `${rect.left}px`;
    card.style.top = `${rect.top}px`;
    card.style.width = `${rect.width}px`;
    card.style.height = `${rect.height}px`;
    card.style.margin = '0';
    card.style.zIndex = '920';
    card.style.transformOrigin = 'center center';
    card.style.transition = 'none';
    card.style.transform = 'perspective(1200px) translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg)';
    card.classList.add('is-peeled');

    // Compute target centered expanded box
    const targetW = Math.min(640, window.innerWidth - 48);
    const targetH = Math.min(430, window.innerHeight - 96);
    const targetLeft = (window.innerWidth - targetW) * 0.5;
    const targetTop = (window.innerHeight - targetH) * 0.5;

    // Direction-aware peel tilt
    const dx = targetLeft + targetW * 0.5 - (rect.left + rect.width * 0.5);
    const dy = targetTop + targetH * 0.5 - (rect.top + rect.height * 0.5);
    const tiltY = Math.max(-1, Math.min(1, dx / 360)) * config.peelTiltDeg;
    const tiltX = Math.max(-1, Math.min(1, -dy / 360)) * config.peelTiltDeg;

    // Force layout flush
    card.getBoundingClientRect();

    backdrop.classList.add('is-visible');

    // Stage 1: Lift & peel off the grid plane
    const liftDur = Math.round(config.durationMs * 0.35);
    const settleDur = Math.round(config.durationMs * 0.65);

    card.style.transition = `transform ${liftDur}ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow ${liftDur}ms ease`;
    card.style.transform = `perspective(1200px) translate3d(0, -14px, 50px) rotateX(${tiltX.toFixed(1)}deg) rotateY(${tiltY.toFixed(1)}deg) scale(1.03)`;

    setTimeout(() => {
      if (activeCard !== card) return;
      // Stage 2: Glide and expand into center viewport
      card.style.transition =
        `left ${settleDur}ms cubic-bezier(0.2, 0.9, 0.2, 1), ` +
        `top ${settleDur}ms cubic-bezier(0.2, 0.9, 0.2, 1), ` +
        `width ${settleDur}ms cubic-bezier(0.2, 0.9, 0.2, 1), ` +
        `height ${settleDur}ms cubic-bezier(0.2, 0.9, 0.2, 1), ` +
        `transform ${settleDur}ms cubic-bezier(0.2, 0.9, 0.2, 1)`;
      card.style.left = `${targetLeft}px`;
      card.style.top = `${targetTop}px`;
      card.style.width = `${targetW}px`;
      card.style.height = `${targetH}px`;
      card.style.transform = 'perspective(1200px) translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg) scale(1)';
      card.classList.add('is-expanded');

      setTimeout(() => {
        animating = false;
        onOpen(card);
      }, settleDur);
    }, liftDur);
  }

  function closeActive() {
    if (!activeCard || animating) return;
    animating = true;
    const card = activeCard;
    const slot = placeholder;
    const slotRect = slot.getBoundingClientRect();

    card.classList.remove('is-expanded');
    backdrop.classList.remove('is-visible');

    const dur = Math.round(config.durationMs * 0.8);
    card.style.transition =
      `left ${dur}ms cubic-bezier(0.32, 0, 0.2, 1), ` +
      `top ${dur}ms cubic-bezier(0.32, 0, 0.2, 1), ` +
      `width ${dur}ms cubic-bezier(0.32, 0, 0.2, 1), ` +
      `height ${dur}ms cubic-bezier(0.32, 0, 0.2, 1), ` +
      `transform ${dur}ms cubic-bezier(0.32, 0, 0.2, 1)`;
    card.style.left = `${slotRect.left}px`;
    card.style.top = `${slotRect.top}px`;
    card.style.width = `${slotRect.width}px`;
    card.style.height = `${slotRect.height}px`;
    card.style.transform = `perspective(1200px) translate3d(0, 0, 0) rotateX(${(config.peelTiltDeg * 0.45).toFixed(1)}deg) scale(1)`;

    setTimeout(() => {
      card.style.transition = 'none';
      card.style.position = '';
      card.style.left = '';
      card.style.top = '';
      card.style.width = '';
      card.style.height = '';
      card.style.margin = '';
      card.style.zIndex = '';
      card.style.transform = '';
      card.style.transformOrigin = '';
      card.classList.remove('is-peeled');
      if (slot && slot.parentNode) {
        slot.parentNode.replaceChild(card, slot);
      }
      activeCard = null;
      placeholder = null;
      animating = false;
      onClose(card);
    }, dur + 20);
  }

  function onContainerClick(e) {
    const closeBtn = e.target.closest('[data-peel-close]');
    if (closeBtn && activeCard) {
      e.stopPropagation();
      closeActive();
      return;
    }
    const card = e.target.closest('[data-peel-card]');
    if (!card || !container.contains(card)) return;
    if (activeCard === card) return;
    openCard(card);
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && activeCard) {
      closeActive();
    }
  }

  container.addEventListener('click', onContainerClick);
  backdrop.addEventListener('click', closeActive);
  window.addEventListener('keydown', onKeyDown);

  return {
    openCard,
    closeActive,
    setConfig(partial = {}) {
      if (partial.durationMs !== undefined) config.durationMs = partial.durationMs;
      if (partial.peelTiltDeg !== undefined) config.peelTiltDeg = partial.peelTiltDeg;
    },
    destroy() {
      container.removeEventListener('click', onContainerClick);
      backdrop.removeEventListener('click', closeActive);
      window.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Rotary Radial Disc                                                      */
/* -------------------------------------------------------------------------- */
export function createRadialDisc({
  mount,
  items = [],
  radius = 128,
  hotkey = 's',
  onSelect = () => {},
} = {}) {
  if (!mount) throw new Error('createRadialDisc requires a mount element.');

  const state = {
    open: false,
    activeIndex: 0,
    pointerAngle: 0,
    displayAngle: 0,
    radius,
    rafId: null,
    destroyed: false,
  };

  const disc = document.createElement('div');
  disc.className = 'k-radial-disc';
  disc.setAttribute('role', 'menu');

  const ring = document.createElement('div');
  ring.className = 'k-radial-ring';

  const needle = document.createElement('div');
  needle.className = 'k-radial-needle';

  const hub = document.createElement('button');
  hub.type = 'button';
  hub.className = 'k-radial-hub';
  hub.innerHTML = `<span class="k-radial-hub-label">SELECT</span><span class="k-radial-hub-sub">Press [S]</span>`;
  hub.addEventListener('click', () => {
    if (state.open) {
      selectActive();
    } else {
      open();
    }
  });

  const nodes = items.map((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'k-radial-node';
    btn.setAttribute('role', 'menuitem');
    btn.innerHTML = `<span class="k-radial-code">${item.code || `0${idx + 1}`}</span><span class="k-radial-name">${item.label}</span>`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.activeIndex = idx;
      selectActive();
    });
    btn.addEventListener('pointerenter', () => {
      state.activeIndex = idx;
      updateActiveStyles();
    });
    disc.appendChild(btn);
    return btn;
  });

  disc.append(ring, needle, hub);
  mount.appendChild(disc);

  function layoutNodes() {
    const count = Math.max(1, nodes.length);
    nodes.forEach((btn, idx) => {
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(angle) * state.radius;
      const y = Math.sin(angle) * state.radius;
      btn.style.setProperty('--rx', `${x.toFixed(1)}px`);
      btn.style.setProperty('--ry', `${y.toFixed(1)}px`);
    });
  }

  function updateActiveStyles() {
    nodes.forEach((n, i) => n.classList.toggle('is-active', i === state.activeIndex));
    const current = items[state.activeIndex];
    const lbl = hub.querySelector('.k-radial-hub-label');
    if (lbl && current) lbl.textContent = current.label;
  }

  function selectActive() {
    const item = items[state.activeIndex];
    if (item) onSelect(item, state.activeIndex);
  }

  function open() {
    state.open = true;
    disc.classList.add('is-open');
    updateActiveStyles();
  }

  function close() {
    state.open = false;
    disc.classList.remove('is-open');
  }

  function toggle() {
    if (state.open) close();
    else open();
  }

  function onPointerMove(e) {
    if (!state.open) return;
    const rect = disc.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < 28 || dist > state.radius + 110) return;

    let angle = Math.atan2(dy, dx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    state.pointerAngle = (angle * 180) / Math.PI;

    const sector = (Math.PI * 2) / Math.max(1, items.length);
    const idx = Math.floor(((angle + sector * 0.5) % (Math.PI * 2)) / sector);
    if (idx !== state.activeIndex) {
      state.activeIndex = idx;
      updateActiveStyles();
    }
  }

  function onKeyDown(e) {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (hotkey && e.key.toLowerCase() === hotkey.toLowerCase()) {
      e.preventDefault();
      toggle();
    } else if (e.key === 'Escape' && state.open) {
      close();
    }
  }

  function tick() {
    if (state.destroyed) return;
    // Shortest angular interpolation for needle
    let diff = ((state.pointerAngle - state.displayAngle + 540) % 360) - 180;
    state.displayAngle += diff * 0.18;
    needle.style.transform = `translate(-50%, -100%) rotate(${state.displayAngle.toFixed(1)}deg)`;
    state.rafId = requestAnimationFrame(tick);
  }

  layoutNodes();
  updateActiveStyles();
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('keydown', onKeyDown);
  state.rafId = requestAnimationFrame(tick);

  return {
    open,
    close,
    toggle,
    isOpen: () => state.open,
    setConfig(partial = {}) {
      if (partial.radius !== undefined) {
        state.radius = partial.radius;
        layoutNodes();
      }
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('keydown', onKeyDown);
      disc.remove();
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Magnetic Elastic Dock                                                   */
/* -------------------------------------------------------------------------- */
export function createMagneticDock({
  container,
  items = [],
  maxScale = 1.65,
  influenceRadius = 150,
  stiffness = 260,
  damping = 16,
  onSelect = () => {},
} = {}) {
  if (!container) throw new Error('createMagneticDock requires a container.');

  const cfg = { maxScale, influenceRadius, stiffness, damping };
  const dockEl = document.createElement('div');
  dockEl.className = 'k-mag-dock';
  container.appendChild(dockEl);

  let pointerX = -9999;
  let pointerY = -9999;
  let pointerInside = false;
  let rafId = null;
  let destroyed = false;
  let lastTime = performance.now();

  const entries = items.map((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'k-mag-item';
    btn.innerHTML = `
      <span class="k-mag-glyph">${item.glyph || `0${idx + 1}`}</span>
      <span class="k-mag-tip">${item.label}</span>
    `;
    const entry = {
      item,
      el: btn,
      scale: 1,
      vScale: 0,
      tx: 0,
      vTx: 0,
      ty: 0,
      vTy: 0,
    };
    btn.addEventListener('click', () => {
      // Elastic bounce impulse
      entry.vTy -= 320;
      entry.vScale += 4.2;
      entries.forEach((e) => e.el.classList.remove('is-selected'));
      btn.classList.add('is-selected');
      onSelect(item, idx);
    });
    dockEl.appendChild(btn);
    return entry;
  });

  function onPointerMove(e) {
    pointerX = e.clientX;
    pointerY = e.clientY;
    const r = dockEl.getBoundingClientRect();
    pointerInside =
      e.clientX >= r.left - 80 &&
      e.clientX <= r.right + 80 &&
      e.clientY >= r.top - 90 &&
      e.clientY <= r.bottom + 90;
  }

  function tick(now) {
    if (destroyed) return;
    const dt = Math.min(0.033, Math.max(0.004, (now - lastTime) / 1000));
    lastTime = now;

    for (const entry of entries) {
      const rect = entry.el.getBoundingClientRect();
      // Remove current translation from center estimate for stability
      const cx = rect.left + rect.width * 0.5 - entry.tx;
      const cy = rect.top + rect.height * 0.5 - entry.ty;

      let targetScale = 1;
      let targetTx = 0;
      let targetTy = 0;

      if (pointerInside) {
        const dx = pointerX - cx;
        const dy = pointerY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < cfg.influenceRadius) {
          const falloff = Math.cos((dist / cfg.influenceRadius) * (Math.PI * 0.5));
          const weight = falloff * falloff;
          targetScale = 1 + (cfg.maxScale - 1) * weight;
          targetTx = dx * 0.22 * weight;
          targetTy = -22 * weight + dy * 0.08 * weight;
        }
      }

      // Spring integration with overshoot
      const aScale = -cfg.stiffness * (entry.scale - targetScale) - cfg.damping * entry.vScale;
      entry.vScale += aScale * dt;
      entry.scale += entry.vScale * dt;

      const aTx = -cfg.stiffness * (entry.tx - targetTx) - cfg.damping * entry.vTx;
      entry.vTx += aTx * dt;
      entry.tx += entry.vTx * dt;

      const aTy = -cfg.stiffness * (entry.ty - targetTy) - cfg.damping * entry.vTy;
      entry.vTy += aTy * dt;
      entry.ty += entry.vTy * dt;

      entry.el.style.transform = `translate3d(${entry.tx.toFixed(2)}px, ${entry.ty.toFixed(2)}px, 0) scale(${Math.max(0.75, entry.scale).toFixed(3)})`;
      entry.el.style.zIndex = String(Math.round(entry.scale * 20));
    }

    rafId = requestAnimationFrame(tick);
  }

  window.addEventListener('pointermove', onPointerMove);
  rafId = requestAnimationFrame(tick);

  return {
    setConfig(partial = {}) {
      if (partial.maxScale !== undefined) cfg.maxScale = partial.maxScale;
      if (partial.influenceRadius !== undefined) cfg.influenceRadius = partial.influenceRadius;
      if (partial.stiffness !== undefined) cfg.stiffness = partial.stiffness;
      if (partial.damping !== undefined) cfg.damping = partial.damping;
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      dockEl.remove();
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 3D Fan-Out Deck Menu                                                    */
/* -------------------------------------------------------------------------- */
export function createFanDeck({
  container,
  items = [],
  spreadDeg = 68,
  onSelect = () => {},
} = {}) {
  if (!container) throw new Error('createFanDeck requires a container.');

  const cfg = { spreadDeg };
  let fanned = false;
  let hoveredIdx = -1;
  let selectedIdx = 0;

  const deck = document.createElement('div');
  deck.className = 'k-fan-deck';
  container.appendChild(deck);

  const cards = items.map((item, idx) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'k-fan-card';
    el.style.setProperty('--card-accent', item.accent || '#38bdf8');
    el.innerHTML = `
      <div class="k-fan-top">
        <span class="k-fan-idx">0${idx + 1}</span>
        <span class="k-fan-tag">${item.tag || 'MODULE'}</span>
      </div>
      <div class="k-fan-title">${item.label}</div>
      <div class="k-fan-desc">${item.desc || ''}</div>
    `;
    el.addEventListener('pointerenter', () => {
      hoveredIdx = idx;
      fanned = true;
      render();
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!fanned) {
        fanned = true;
      } else {
        selectedIdx = idx;
        onSelect(item, idx);
      }
      render();
    });
    deck.appendChild(el);
    return el;
  });

  function render() {
    const n = cards.length;
    const mid = (n - 1) * 0.5;
    cards.forEach((el, i) => {
      const offset = i - mid;
      const isSelected = i === selectedIdx;
      const isHovered = i === hoveredIdx;
      el.classList.toggle('is-selected', isSelected);

      if (!fanned) {
        const stackZ = -i * 12;
        const stackY = i * 5;
        const stackRot = (i - mid) * 2.2;
        el.style.transform = `translate3d(-50%, -50%, ${stackZ}px) translateY(${stackY}px) rotateZ(${stackRot}deg) rotateX(8deg)`;
        el.style.zIndex = String(n - i);
      } else {
        const stepDeg = n > 1 ? cfg.spreadDeg / (n - 1) : 0;
        const rotZ = offset * stepDeg;
        const tx = offset * 92;
        const ty = Math.abs(offset) * Math.abs(offset) * 14 - (isHovered ? 34 : 0);
        const tz = (isHovered ? 75 : 20) - Math.abs(offset) * 14;
        const rotY = -offset * 7;
        el.style.transform = `translate3d(calc(-50% + ${tx}px), calc(-50% + ${ty}px), ${tz}px) rotateY(${rotY}deg) rotateZ(${rotZ}deg)`;
        el.style.zIndex = String(isHovered ? 40 : 20 - Math.round(Math.abs(offset)));
      }
    });
  }

  function onDeckLeave() {
    hoveredIdx = -1;
    fanned = false;
    render();
  }

  deck.addEventListener('pointerleave', onDeckLeave);
  render();

  return {
    toggleFan() {
      fanned = !fanned;
      render();
    },
    setConfig(partial = {}) {
      if (partial.spreadDeg !== undefined) {
        cfg.spreadDeg = partial.spreadDeg;
        render();
      }
    },
    destroy() {
      deck.removeEventListener('pointerleave', onDeckLeave);
      deck.remove();
    },
  };
}
