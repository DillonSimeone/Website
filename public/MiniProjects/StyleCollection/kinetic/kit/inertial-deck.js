/**
 * inertial-deck.js - Kinetic Kit
 * Swipeable and throwable 3D card stack with realistic velocity-based 3D tilt,
 * angular momentum flick-to-dismiss, spring snap-back, and undo/reshuffle.
 */

export function createInertialDeck({
  container,
  cards = [],
  dismissDistance = 165,
  dismissVelocity = 760,
  stiffness = 190,
  damping = 16,
  tiltFactor = 1.0,
  onDismiss = () => {},
  onStackChange = () => {},
} = {}) {
  if (!container) throw new Error('createInertialDeck requires a container.');

  const cfg = { dismissDistance, dismissVelocity, stiffness, damping, tiltFactor };

  const deckWrap = document.createElement('div');
  deckWrap.className = 'k-deck-stage';
  container.appendChild(deckWrap);

  const items = cards.map((card, idx) => {
    const el = document.createElement('article');
    el.className = 'k-deck-card';
    el.style.setProperty('--deck-accent', card.accent || '#38bdf8');
    el.innerHTML = `
      <div class="k-deck-top">
        <span class="k-deck-code">${card.code || `C0${idx + 1}`}</span>
        <span class="k-deck-tag">${card.tag || 'CARD'}</span>
      </div>
      <h2 class="k-deck-title">${card.title}</h2>
      <p class="k-deck-body">${card.body || ''}</p>
      <div class="k-deck-foot">
        <span>${card.meta || 'Drag or flick to dismiss'}</span>
        <span class="k-deck-stamp">SWIPE</span>
      </div>
    `;
    deckWrap.appendChild(el);

    return {
      id: card.id || `card-${idx}`,
      data: card,
      el,
      state: 'stacked', // 'stacked' | 'dragging' | 'flying' | 'dismissed'
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      vRotZ: 0,
      scale: 1,
      opacity: 1,
    };
  });

  // Order of active stacked card indices (top card is activeStack[0])
  let activeStack = items.map((_, i) => i);
  const dismissedHistory = [];

  let draggingItem = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let grabOffsetY = 0;
  let lastX = 0;
  let lastY = 0;
  let lastMoveTime = 0;
  let rafId = null;
  let lastTime = performance.now();
  let destroyed = false;

  function getTopItem() {
    if (activeStack.length === 0) return null;
    return items[activeStack[0]];
  }

  function emitStack() {
    onStackChange({
      remaining: activeStack.length,
      total: items.length,
      topCard: getTopItem()?.data || null,
    });
  }

  function onPointerDown(e) {
    const top = getTopItem();
    if (!top || top.state !== 'stacked') return;
    if (!top.el.contains(e.target)) return;

    e.preventDefault();
    draggingItem = top;
    top.state = 'dragging';
    top.el.classList.add('is-dragging');
    const rect = top.el.getBoundingClientRect();
    grabOffsetY = (e.clientY - (rect.top + rect.height * 0.5)) / Math.max(1, rect.height * 0.5);
    dragStartX = e.clientX - top.x;
    dragStartY = e.clientY - top.y;
    lastX = e.clientX;
    lastY = e.clientY;
    lastMoveTime = performance.now();
    top.vx = 0;
    top.vy = 0;
  }

  function onPointerMove(e) {
    if (!draggingItem) return;
    const now = performance.now();
    const dt = Math.max(0.008, (now - lastMoveTime) / 1000);
    const vx = (e.clientX - lastX) / dt;
    const vy = (e.clientY - lastY) / dt;
    draggingItem.vx = draggingItem.vx * 0.45 + vx * 0.55;
    draggingItem.vy = draggingItem.vy * 0.45 + vy * 0.55;
    draggingItem.x = e.clientX - dragStartX;
    draggingItem.y = e.clientY - dragStartY;
    lastX = e.clientX;
    lastY = e.clientY;
    lastMoveTime = now;
  }

  function dismissItem(item, vx, vy) {
    const idxInItems = items.indexOf(item);
    const pos = activeStack.indexOf(idxInItems);
    if (pos !== -1) activeStack.splice(pos, 1);
    dismissedHistory.push(idxInItems);

    item.state = 'flying';
    item.vx = vx;
    item.vy = vy;
    // Angular momentum proportional to horizontal throw + grab leverage
    item.vRotZ = (vx * 0.22 + (vx >= 0 ? 1 : -1) * 90) * (1 - grabOffsetY * 0.35);

    const dir =
      Math.abs(vx) >= Math.abs(vy)
        ? vx >= 0
          ? 'right'
          : 'left'
        : vy >= 0
          ? 'down'
          : 'up';
    onDismiss({ card: item.data, direction: dir, speed: Math.hypot(vx, vy) });
    emitStack();
  }

  function onPointerUp() {
    if (!draggingItem) return;
    const item = draggingItem;
    draggingItem = null;
    item.el.classList.remove('is-dragging');

    const dist = Math.hypot(item.x, item.y);
    const speed = Math.hypot(item.vx, item.vy);

    if (dist > cfg.dismissDistance || speed > cfg.dismissVelocity) {
      const boost = Math.max(1.15, 1100 / Math.max(240, speed));
      const launchVx = speed > 160 ? item.vx * boost : (item.x / Math.max(1, dist)) * 1250;
      const launchVy = speed > 160 ? item.vy * boost : (item.y / Math.max(1, dist)) * 1250;
      dismissItem(item, launchVx, launchVy);
    } else {
      item.state = 'stacked';
    }
  }

  function flick(direction = 'right') {
    const top = getTopItem();
    if (!top || top.state !== 'stacked') return;
    const vx = direction === 'right' ? 1350 : direction === 'left' ? -1350 : 120;
    const vy = direction === 'up' ? -1350 : -140;
    dismissItem(top, vx, vy);
  }

  function undo() {
    if (dismissedHistory.length === 0) return;
    const idx = dismissedHistory.pop();
    const item = items[idx];
    item.state = 'stacked';
    item.opacity = 1;
    item.vx = 0;
    item.vy = 0;
    item.vRotZ = 0;
    activeStack.unshift(idx);
    emitStack();
  }

  function resetDeck() {
    dismissedHistory.length = 0;
    activeStack = items.map((_, i) => i);
    items.forEach((item, i) => {
      item.state = 'stacked';
      item.x = (i % 2 === 0 ? -1 : 1) * 40;
      item.y = -30;
      item.vx = 0;
      item.vy = 0;
      item.rotZ = (i - 2) * 4;
      item.vRotZ = 0;
      item.opacity = 1;
    });
    emitStack();
  }

  function tick(now) {
    if (destroyed) return;
    const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000));
    lastTime = now;

    // Progress of top card drag (0..1) smoothly lifts underlying cards forward
    const top = getTopItem();
    const dragProgress = top ? Math.min(1, Math.hypot(top.x, top.y) / cfg.dismissDistance) : 0;

    items.forEach((item, idx) => {
      const stackRank = activeStack.indexOf(idx);

      if (item.state === 'dragging') {
        const targetRotZ = Math.max(-28, Math.min(28, item.x * 0.085 + item.vx * 0.008));
        const targetRotY = Math.max(-22, Math.min(22, item.vx * 0.016 * cfg.tiltFactor));
        const targetRotX = Math.max(-18, Math.min(18, -item.vy * 0.014 * cfg.tiltFactor));
        item.rotZ += (targetRotZ - item.rotZ) * 0.25;
        item.rotY += (targetRotY - item.rotY) * 0.22;
        item.rotX += (targetRotX - item.rotX) * 0.22;
        item.z += (42 - item.z) * 0.2;
        item.scale += (1.03 - item.scale) * 0.2;
        item.opacity = 1;
        item.el.style.zIndex = '60';
        item.el.style.pointerEvents = 'auto';
      } else if (item.state === 'stacked' && stackRank !== -1) {
        const effectiveRank = Math.max(0, stackRank - (stackRank > 0 ? dragProgress : 0));
        const targetY = effectiveRank * 14;
        const targetZ = -effectiveRank * 38;
        const targetScale = Math.max(0.8, 1 - effectiveRank * 0.045);
        const targetRotZ = stackRank === 0 ? 0 : (stackRank % 2 === 0 ? 1 : -1) * Math.min(3.5, effectiveRank * 1.4);

        const ax = -cfg.stiffness * item.x - cfg.damping * item.vx;
        const ay = -cfg.stiffness * (item.y - targetY) - cfg.damping * item.vy;
        item.vx += ax * dt;
        item.vy += ay * dt;
        item.x += item.vx * dt;
        item.y += item.vy * dt;

        item.z += (targetZ - item.z) * 0.16;
        item.scale += (targetScale - item.scale) * 0.16;
        item.rotZ += (targetRotZ - item.rotZ) * 0.18;
        item.rotX += (0 - item.rotX) * 0.18;
        item.rotY += (0 - item.rotY) * 0.18;
        item.opacity = stackRank > 4 ? 0 : Math.max(0.25, 1 - effectiveRank * 0.16);
        item.el.style.zIndex = String(50 - stackRank);
        item.el.style.pointerEvents = stackRank === 0 ? 'auto' : 'none';
      } else if (item.state === 'flying') {
        item.vy += 420 * dt; // subtle gravity arc
        item.x += item.vx * dt;
        item.y += item.vy * dt;
        item.rotZ += item.vRotZ * dt;
        item.rotY += (item.vx > 0 ? 22 : -22) * dt;
        item.opacity = Math.max(0, item.opacity - 1.4 * dt);
        item.el.style.zIndex = '70';
        item.el.style.pointerEvents = 'none';
        if (item.opacity <= 0.01 || Math.hypot(item.x, item.y) > 1500) {
          item.state = 'dismissed';
          item.opacity = 0;
        }
      } else {
        item.opacity = 0;
        item.el.style.pointerEvents = 'none';
      }

      item.el.style.opacity = item.opacity.toFixed(3);
      item.el.style.transform =
        `translate3d(-50%, -50%, 0) ` +
        `translate3d(${item.x.toFixed(2)}px, ${item.y.toFixed(2)}px, ${item.z.toFixed(2)}px) ` +
        `rotateX(${item.rotX.toFixed(2)}deg) rotateY(${item.rotY.toFixed(2)}deg) rotateZ(${item.rotZ.toFixed(2)}deg) ` +
        `scale(${item.scale.toFixed(3)})`;
    });

    rafId = requestAnimationFrame(tick);
  }

  deckWrap.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  emitStack();
  rafId = requestAnimationFrame(tick);

  return {
    flick,
    undo,
    resetDeck,
    setConfig(partial = {}) {
      if (partial.dismissDistance !== undefined) cfg.dismissDistance = partial.dismissDistance;
      if (partial.stiffness !== undefined) cfg.stiffness = partial.stiffness;
      if (partial.damping !== undefined) cfg.damping = partial.damping;
      if (partial.tiltFactor !== undefined) cfg.tiltFactor = partial.tiltFactor;
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      deckWrap.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      deckWrap.remove();
    },
  };
}
