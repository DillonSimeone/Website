/**
 * tether-graph.js - Kinetic Kit
 * Spatial page sections connected by Hooke's law spring-physics SVG cables.
 * Dragging any node pulls tethered neighbors; clicking a node smoothly zooms
 * the camera viewport into its workspace.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export function createTetherGraph({
  container,
  nodes = [],
  edges = [],
  edgeStiffness = 28,
  anchorStiffness = 7,
  damping = 5.2,
  repulsion = 48000,
  onFocusChange = () => {},
} = {}) {
  if (!container) throw new Error('createTetherGraph requires a container.');

  const cfg = { edgeStiffness, anchorStiffness, damping, repulsion };

  const camera = document.createElement('div');
  camera.className = 'k-tether-camera';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'k-tether-svg');
  camera.appendChild(svg);

  const nodesLayer = document.createElement('div');
  nodesLayer.className = 'k-tether-nodes';
  camera.appendChild(nodesLayer);

  container.appendChild(camera);

  const nodeMap = new Map();
  const nodeList = nodes.map((n, idx) => {
    const el = document.createElement('section');
    el.className = 'k-tether-node';
    el.dataset.nodeId = n.id;
    el.style.setProperty('--node-accent', n.accent || '#38bdf8');
    el.innerHTML = `
      <div class="k-tether-node-head">
        <span class="k-tether-code">${n.code || `N0${idx + 1}`}</span>
        <span class="k-tether-pill">Click to Zoom</span>
      </div>
      <h2 class="k-tether-title">${n.title}</h2>
      <p class="k-tether-sub">${n.summary || ''}</p>
      <div class="k-tether-workspace">${n.workspaceHtml || ''}</div>
    `;
    nodesLayer.appendChild(el);

    const item = {
      id: n.id,
      title: n.title,
      el,
      homeX: n.x ?? 0,
      homeY: n.y ?? 0,
      x: n.x ?? 0,
      y: n.y ?? 0,
      vx: 0,
      vy: 0,
    };
    nodeMap.set(n.id, item);
    return item;
  });

  const edgeList = edges
    .map((e) => {
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (!a || !b) return null;
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('class', 'k-tether-cable');
      svg.appendChild(path);
      const restLen = e.restLength ?? Math.hypot(b.homeX - a.homeX, b.homeY - a.homeY);
      return { a, b, restLen, path };
    })
    .filter(Boolean);

  const camState = {
    x: 0,
    y: 0,
    scale: 1,
    targetX: 0,
    targetY: 0,
    targetScale: 1,
    focusedId: null,
  };

  let dragged = null;
  let dragStartClientX = 0;
  let dragStartClientY = 0;
  let dragStartNodeX = 0;
  let dragStartNodeY = 0;
  let dragMoved = false;
  let rafId = null;
  let lastTime = performance.now();
  let destroyed = false;

  function focusNode(id) {
    const target = id ? nodeMap.get(id) : null;
    camState.focusedId = target ? target.id : null;
    nodeList.forEach((n) => {
      n.el.classList.toggle('is-focused', n.id === camState.focusedId);
      n.el.classList.toggle('is-dimmed', Boolean(camState.focusedId && n.id !== camState.focusedId));
    });
    if (target) {
      camState.targetX = -target.x;
      camState.targetY = -target.y;
      camState.targetScale = 1.65;
    } else {
      camState.targetX = 0;
      camState.targetY = 0;
      camState.targetScale = 1;
    }
    onFocusChange(target ? { id: target.id, title: target.title } : null);
  }

  function onPointerDown(e) {
    const nodeEl = e.target.closest('.k-tether-node');
    if (!nodeEl) {
      if (camState.focusedId && !e.target.closest('.kui-drawer') && !e.target.closest('.kui-back-pill')) {
        focusNode(null);
      }
      return;
    }
    // Let interactive elements inside a focused workspace work normally
    if (camState.focusedId === nodeEl.dataset.nodeId && e.target.closest('button, input, textarea, select')) {
      return;
    }
    const item = nodeMap.get(nodeEl.dataset.nodeId);
    if (!item) return;

    dragged = item;
    dragStartClientX = e.clientX;
    dragStartClientY = e.clientY;
    dragStartNodeX = item.x;
    dragStartNodeY = item.y;
    dragMoved = false;
    item.el.classList.add('is-dragging');
  }

  function onPointerMove(e) {
    if (!dragged) return;
    const dx = e.clientX - dragStartClientX;
    const dy = e.clientY - dragStartClientY;
    if (Math.hypot(dx, dy) > 6) dragMoved = true;

    dragged.x = dragStartNodeX + dx / camState.scale;
    dragged.y = dragStartNodeY + dy / camState.scale;
    dragged.vx = 0;
    dragged.vy = 0;
  }

  function onPointerUp() {
    if (!dragged) return;
    const released = dragged;
    released.el.classList.remove('is-dragging');
    dragged = null;

    if (!dragMoved) {
      if (camState.focusedId === released.id) {
        // Already focused
      } else {
        focusNode(released.id);
      }
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && camState.focusedId) {
      focusNode(null);
    }
  }

  function pulseGraph(strength = 420) {
    for (const n of nodeList) {
      const a = Math.random() * Math.PI * 2;
      n.vx += Math.cos(a) * strength;
      n.vy += Math.sin(a) * strength;
    }
  }

  function tick(now) {
    if (destroyed) return;
    const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000));
    lastTime = now;

    // 1. Accumulate forces
    const fx = new Map(nodeList.map((n) => [n.id, 0]));
    const fy = new Map(nodeList.map((n) => [n.id, 0]));

    // Weak home anchor spring + velocity damping
    for (const n of nodeList) {
      fx.set(n.id, -cfg.anchorStiffness * (n.x - n.homeX) - cfg.damping * n.vx);
      fy.set(n.id, -cfg.anchorStiffness * (n.y - n.homeY) - cfg.damping * n.vy);
    }

    // Hooke's law edge springs
    for (const edge of edgeList) {
      const dx = edge.b.x - edge.a.x;
      const dy = edge.b.y - edge.a.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const stretch = dist - edge.restLen;
      const force = cfg.edgeStiffness * stretch;
      const nx = dx / dist;
      const ny = dy / dist;

      fx.set(edge.a.id, fx.get(edge.a.id) + nx * force);
      fy.set(edge.a.id, fy.get(edge.a.id) + ny * force);
      fx.set(edge.b.id, fx.get(edge.b.id) - nx * force);
      fy.set(edge.b.id, fy.get(edge.b.id) - ny * force);
    }

    // Pairwise soft repulsion
    for (let i = 0; i < nodeList.length; i++) {
      for (let j = i + 1; j < nodeList.length; j++) {
        const a = nodeList[i];
        const b = nodeList[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dSq = Math.max(2200, dx * dx + dy * dy);
        const dist = Math.sqrt(dSq);
        const rep = cfg.repulsion / dSq;
        const nx = dx / dist;
        const ny = dy / dist;

        fx.set(a.id, fx.get(a.id) - nx * rep);
        fy.set(a.id, fy.get(a.id) - ny * rep);
        fx.set(b.id, fx.get(b.id) + nx * rep);
        fy.set(b.id, fy.get(b.id) + ny * rep);
      }
    }

    // Integrate positions
    for (const n of nodeList) {
      if (n === dragged) continue;
      n.vx += fx.get(n.id) * dt;
      n.vy += fy.get(n.id) * dt;
      n.x += n.vx * dt;
      n.y += n.vy * dt;
    }

    // If focused, keep camera locked onto focused node smoothly
    if (camState.focusedId) {
      const f = nodeMap.get(camState.focusedId);
      if (f) {
        camState.targetX = -f.x;
        camState.targetY = -f.y;
      }
    }

    // Smooth camera pan & zoom
    camState.x += (camState.targetX - camState.x) * 0.12;
    camState.y += (camState.targetY - camState.y) * 0.12;
    camState.scale += (camState.targetScale - camState.scale) * 0.12;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const cx = w * 0.5;
    const cy = h * 0.5;

    camera.style.transform =
      `translate3d(${(cx + camState.x * camState.scale).toFixed(2)}px, ${(cy + camState.y * camState.scale).toFixed(2)}px, 0) ` +
      `scale(${camState.scale.toFixed(4)})`;

    // Render SVG cables with sag and tension coloring
    for (const edge of edgeList) {
      const ax = edge.a.x;
      const ay = edge.a.y;
      const bx = edge.b.x;
      const by = edge.b.y;
      const dist = Math.hypot(bx - ax, by - ay);
      const tension = Math.max(0, Math.min(1, Math.abs(dist - edge.restLen) / 140));
      const sag = Math.max(0, (edge.restLen - dist) * 0.35);
      const mx = (ax + bx) * 0.5;
      const my = (ay + by) * 0.5 + sag;

      edge.path.setAttribute('d', `M ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`);
      const hue = Math.round(198 + tension * 125); // Cyan -> Magenta under high tension
      edge.path.style.stroke = `hsla(${hue}, 92%, 65%, ${(0.38 + tension * 0.55).toFixed(2)})`;
      edge.path.style.strokeWidth = `${(1.8 + tension * 2.2).toFixed(2)}px`;
    }

    // Position DOM nodes
    for (const n of nodeList) {
      n.el.style.transform = `translate3d(-50%, -50%, 0) translate3d(${n.x.toFixed(2)}px, ${n.y.toFixed(2)}px, 0)`;
    }

    rafId = requestAnimationFrame(tick);
  }

  container.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  rafId = requestAnimationFrame(tick);

  return {
    focusNode,
    zoomOut: () => focusNode(null),
    pulseGraph,
    setConfig(partial = {}) {
      if (partial.edgeStiffness !== undefined) cfg.edgeStiffness = partial.edgeStiffness;
      if (partial.anchorStiffness !== undefined) cfg.anchorStiffness = partial.anchorStiffness;
      if (partial.damping !== undefined) cfg.damping = partial.damping;
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      camera.remove();
    },
  };
}
