import { createTelemetryHud } from '../kit/telemetry-hud.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const canvas = document.getElementById('telemetry-canvas');
const ctx = canvas.getContext('2d');

const sim = {
  nodes: 120,
  speed: 1.0,
  connectLines: true,
  paused: false,
  particles: [],
};

function spawnParticles(count) {
  sim.particles = [];
  for (let i = 0; i < count; i++) {
    sim.particles.push({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      vx: (Math.random() - 0.5) * 2.2,
      vy: (Math.random() - 0.5) * 2.2,
    });
  }
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();
spawnParticles(sim.nodes);

const hud = createTelemetryHud({
  container: document.getElementById('hud-mount'),
  title: 'CYBERDECK',
  status: 'NOMINAL',
  metrics: [
    { id: 'nodes', label: 'NODES', value: sim.nodes },
    { id: 'links', label: 'LINKS', value: 0 },
    { id: 'frameMs', label: 'FRAME', value: '16.6ms' },
  ],
  overrides: [
    { id: 'nodes', type: 'range', label: 'Node Load', min: 30, max: 320, step: 10, value: sim.nodes },
    { id: 'connectLines', type: 'toggle', label: 'Mesh Links', value: true },
    { id: 'paused', type: 'toggle', label: 'Freeze Sim', value: false },
  ],
  onOverrideChange(id, val) {
    if (id === 'nodes') {
      sim.nodes = val;
      spawnParticles(val);
      hud.setMetric('nodes', val);
      hud.setStatus(val > 240 ? 'HIGH LOAD' : 'NOMINAL', val > 240 ? 'warn' : 'ok');
    }
    if (id === 'connectLines') sim.connectLines = val;
    if (id === 'paused') {
      sim.paused = val;
      hud.setStatus(val ? 'PAUSED' : 'NOMINAL', val ? 'warn' : 'ok');
    }
  },
});

let lastTime = performance.now();
function loop(now) {
  const dtMs = Math.max(1, now - lastTime);
  lastTime = now;

  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.fillStyle = 'rgba(5, 8, 17, 0.28)';
  ctx.fillRect(0, 0, w, h);

  let links = 0;
  for (const p of sim.particles) {
    if (!sim.paused) {
      p.x += p.vx * sim.speed;
      p.y += p.vy * sim.speed;
      if (p.x < 0 || p.x > w) p.vx *= -1;
      if (p.y < 0 || p.y > h) p.vy *= -1;
    }
  }

  if (sim.connectLines) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.lineWidth = 1;
    for (let i = 0; i < sim.particles.length; i++) {
      const a = sim.particles[i];
      for (let j = i + 1; j < sim.particles.length; j++) {
        const b = sim.particles[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy < 110 * 110) {
          links += 1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
  }

  ctx.fillStyle = '#38bdf8';
  for (const p of sim.particles) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  hud.setMetric('links', links);
  hud.setMetric('frameMs', `${dtMs.toFixed(1)}ms`);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

initKineticDemoUI({
  title: '06 · Telemetry HUD',
  sourceNote: 'Inspired by CyberDeck & DJwish',
  controls: [
    { id: 'speed', type: 'range', label: 'Sim Velocity', min: 0.2, max: 3, step: 0.1, value: 1.0, unit: 'x' },
    { id: 'diagOpen', type: 'toggle', label: 'Diagnostics Drawer', value: false },
  ],
  onControlChange(id, val) {
    if (id === 'speed') sim.speed = val;
    if (id === 'diagOpen') hud.setDrawerOpen(val);
  },
  snippet: `import { createTelemetryHud } from './kit/telemetry-hud.js';

const hud = createTelemetryHud({
  container: document.querySelector('#hud-mount'),
  title: 'CYBERDECK',
  metrics: [{ id: 'nodes', label: 'NODES', value: 120 }],
  overrides: [{ id: 'paused', type: 'toggle', label: 'Freeze Sim', value: false }],
  onOverrideChange: (id, val) => applyOverride(id, val),
});

hud.setMetric('nodes', 240);`,
});
