import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const cardEls = Array.from(document.querySelectorAll('.depth-card'));

const config = {
  maxTilt: 16,
  depthScale: 1.0,
  glare: true,
  explodeView: false,
  autoOrbit: false,
};

const cards = cardEls.map((el, index) => {
  const inner = el.querySelector('.card-inner');
  const layers = Array.from(inner.querySelectorAll('.layer')).map((layerEl) => ({
    el: layerEl,
    baseZ: parseFloat(layerEl.dataset.depth || '0'),
  }));

  const state = {
    el,
    inner,
    layers,
    index,
    rx: 0,
    ry: 0,
    vrx: 0,
    vry: 0,
    targetRx: 0,
    targetRy: 0,
    gx: 50,
    gy: 50,
    hovered: false,
  };

  el.addEventListener('pointerenter', () => {
    state.hovered = true;
    el.classList.add('is-hovered');
  });

  el.addEventListener('pointermove', (e) => {
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    state.targetRy = nx * config.maxTilt;
    state.targetRx = -ny * config.maxTilt;
    state.gx = ((e.clientX - rect.left) / rect.width) * 100;
    state.gy = ((e.clientY - rect.top) / rect.height) * 100;
  });

  el.addEventListener('pointerleave', () => {
    state.hovered = false;
    el.classList.remove('is-hovered');
    state.targetRx = 0;
    state.targetRy = 0;
  });

  return state;
});

let prevTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - prevTime) / 1000);
  prevTime = now;

  const t = now * 0.0014;

  for (const c of cards) {
    let desiredRx = c.targetRx;
    let desiredRy = c.targetRy;

    if (config.explodeView) {
      desiredRx = 14;
      desiredRy = -34;
    } else if (config.autoOrbit && !c.hovered) {
      desiredRy = Math.sin(t + c.index * 1.1) * config.maxTilt * 0.72;
      desiredRx = Math.cos(t * 0.8 + c.index * 1.1) * config.maxTilt * 0.55;
    }

    const k = 150;
    const damp = 16;
    c.vrx += ((desiredRx - c.rx) * k - c.vrx * damp) * dt;
    c.vry += ((desiredRy - c.ry) * k - c.vry * damp) * dt;
    c.rx += c.vrx * dt;
    c.ry += c.vry * dt;

    c.inner.style.transform = `rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg)`;
    c.inner.style.setProperty('--gx', `${c.gx.toFixed(1)}%`);
    c.inner.style.setProperty('--gy', `${c.gy.toFixed(1)}%`);

    const zMult = config.depthScale * (config.explodeView ? 1.85 : 1);
    for (const layer of c.layers) {
      const z = layer.baseZ * zMult;
      const shiftX = (c.ry / Math.max(1, config.maxTilt)) * (layer.baseZ * 0.14 * config.depthScale);
      const shiftY = (-c.rx / Math.max(1, config.maxTilt)) * (layer.baseZ * 0.14 * config.depthScale);
      layer.el.style.transform = `translate3d(${shiftX.toFixed(2)}px, ${shiftY.toFixed(2)}px, ${z.toFixed(1)}px)`;
    }
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Parallax Depth Cards',
  controls: [
    { id: 'maxTilt', label: 'Max Tilt', type: 'range', min: 5, max: 28, step: 1, unit: 'deg', value: config.maxTilt },
    { id: 'depthScale', label: 'Z-Depth Scale', type: 'range', min: 0.4, max: 2.0, step: 0.1, unit: 'x', value: config.depthScale },
    { id: 'glare', label: 'Specular Glare', type: 'toggle', value: config.glare },
    { id: 'explodeView', label: 'Inspect Z-Layers', type: 'toggle', value: config.explodeView },
    { id: 'autoOrbit', label: 'Auto Orbit', type: 'toggle', value: config.autoOrbit },
  ],
  onControlChange(id, val) {
    config[id] = val;
    if (id === 'glare') {
      document.body.classList.toggle('no-glare', !val);
    }
  },
  snippet: `// Multi-layer 3D parallax card with Z-plane separation
cardInner.style.transform = \`rotateX(\${rx}deg) rotateY(\${ry}deg)\`;
layers.forEach((layer) => {
  layer.el.style.transform = \`translate3d(\${dx}px, \${dy}px, \${layer.z * depthScale}px)\`;
});`,
});
