import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const canvas = document.getElementById('swarmCanvas');
const ctx = canvas.getContext('2d');
const navItems = Array.from(document.querySelectorAll('.nav-item'));
const cardKicker = document.getElementById('cardKicker');
const cardTitle = document.getElementById('cardTitle');
const cardBody = document.getElementById('cardBody');
const targetReadout = document.getElementById('targetReadout');
const flockReadout = document.getElementById('flockReadout');

const SECTIONS = {
  overview: {
    kicker: 'SECTION 01 - OVERVIEW',
    title: 'Emergent Navigation',
    body: 'Hover any destination above to herd the boid flock toward that target. Click a destination to lock the swarm into a live tangential orbit around the active section.',
    hue: 198,
  },
  kinematics: {
    kicker: 'SECTION 02 - KINEMATICS',
    title: 'Steering Vectors',
    body: 'Each particle balances separation, neighbor alignment, and flock cohesion while blending a soft orbital tangent around the selected navigation anchor.',
    hue: 265,
  },
  acoustics: {
    kicker: 'SECTION 03 - ACOUSTICS',
    title: 'Resonant Streams',
    body: 'Velocity-colored trails reveal how quickly the swarm banks when your pointer glides from one menu item to another.',
    hue: 32,
  },
  optics: {
    kicker: 'SECTION 04 - OPTICS',
    title: 'Luminous Filaments',
    body: 'Low-alpha persistence clears leave subtle directional wakes across the canvas without sacrificing crisp 60 FPS frame pacing.',
    hue: 160,
  },
  archive: {
    kicker: 'SECTION 05 - ARCHIVE',
    title: 'Persistent Memory',
    body: 'Trigger a radial scatter burst from the playground drawer to watch the flock fragment and reform around the active orbit.',
    hue: 336,
  },
};

const state = {
  count: 110,
  cohesion: 0.75,
  orbitRadius: 96,
  activeKey: 'overview',
  hoveredKey: null,
  activeHue: 198,
  boids: [],
  w: window.innerWidth,
  h: window.innerHeight,
};

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  state.w = window.innerWidth;
  state.h = window.innerHeight;
  canvas.width = Math.floor(state.w * dpr);
  canvas.height = Math.floor(state.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function getButtonCenter(key) {
  const el = navItems.find((b) => b.dataset.section === key) || navItems[0];
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
}

function createBoid() {
  const angle = Math.random() * Math.PI * 2;
  const speed = 1.6 + Math.random() * 1.8;
  return {
    x: Math.random() * state.w,
    y: Math.random() * state.h,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    hueShift: (Math.random() - 0.5) * 32,
  };
}

function syncBoidCount() {
  while (state.boids.length < state.count) state.boids.push(createBoid());
  if (state.boids.length > state.count) state.boids.length = state.count;
  flockReadout.textContent = String(state.boids.length);
}

function scatterFlock() {
  const center = getButtonCenter(state.hoveredKey || state.activeKey);
  for (const b of state.boids) {
    const dx = b.x - center.x;
    const dy = b.y - center.y;
    const dist = Math.hypot(dx, dy) || 1;
    b.vx += (dx / dist) * (5 + Math.random() * 4);
    b.vy += (dy / dist) * (5 + Math.random() * 4);
  }
}

function selectSection(key) {
  state.activeKey = key;
  const data = SECTIONS[key];
  state.activeHue = data.hue;
  cardKicker.textContent = data.kicker;
  cardTitle.textContent = data.title;
  cardBody.textContent = data.body;
  navItems.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.section === key));
  updateTargetReadout();
}

function updateTargetReadout() {
  if (state.hoveredKey && state.hoveredKey !== state.activeKey) {
    const label = state.hoveredKey.charAt(0).toUpperCase() + state.hoveredKey.slice(1);
    targetReadout.textContent = `${label} (Herding)`;
  } else {
    const label = state.activeKey.charAt(0).toUpperCase() + state.activeKey.slice(1);
    targetReadout.textContent = `${label} (Orbit)`;
  }
}

navItems.forEach((btn) => {
  btn.addEventListener('pointerenter', () => {
    state.hoveredKey = btn.dataset.section;
    updateTargetReadout();
  });
  btn.addEventListener('pointerleave', () => {
    if (state.hoveredKey === btn.dataset.section) {
      state.hoveredKey = null;
      updateTargetReadout();
    }
  });
  btn.addEventListener('click', () => {
    selectSection(btn.dataset.section);
  });
});

window.addEventListener('resize', resize);

initKineticDemoUI({
  title: 'Swarm Boids Nav',
  controls: [
    { id: 'count', type: 'range', label: 'Flock Size', min: 40, max: 180, step: 10, value: 110 },
    { id: 'cohesion', type: 'range', label: 'Cohesion', min: 0.2, max: 1.6, step: 0.05, value: 0.75 },
    { id: 'orbitRadius', type: 'range', label: 'Orbit Radius', min: 50, max: 180, step: 5, value: 96, unit: 'px' },
    { id: 'scatter', type: 'button', label: 'Scatter Burst' },
  ],
  snippet: `// Boids Orbital Steering Around Active Nav Target
const dx = target.x - boid.x, dy = target.y - boid.y;
const dist = Math.hypot(dx, dy) || 1;
const radialErr = dist - orbitRadius;
// Combine radial pull with clockwise tangential orbit
boid.vx += ((dx / dist) * radialErr * 0.0022 - (dy / dist) * 0.16);
boid.vy += ((dy / dist) * radialErr * 0.0022 + (dx / dist) * 0.16);`,
  onControlChange(id, value) {
    if (id === 'count') {
      state.count = value;
      syncBoidCount();
    } else if (id === 'cohesion') {
      state.cohesion = value;
    } else if (id === 'orbitRadius') {
      state.orbitRadius = value;
    } else if (id === 'scatter') {
      scatterFlock();
    }
  },
});

resize();
syncBoidCount();
selectSection('overview');

function tick() {
  // Subtle trail persistence clear
  ctx.fillStyle = 'rgba(5, 8, 17, 0.24)';
  ctx.fillRect(0, 0, state.w, state.h);

  const isHerding = Boolean(state.hoveredKey && state.hoveredKey !== state.activeKey);
  const target = getButtonCenter(state.hoveredKey || state.activeKey);
  const targetHue = SECTIONS[state.hoveredKey || state.activeKey].hue;

  // Faint orbital ring guide
  ctx.save();
  ctx.beginPath();
  ctx.arc(target.x, target.y, state.orbitRadius, 0, Math.PI * 2);
  ctx.strokeStyle = `hsla(${targetHue}, 85%, 65%, ${isHerding ? 0.22 : 0.12})`;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  ctx.stroke();
  ctx.restore();

  const boids = state.boids;
  const n = boids.length;
  const perception = 58;
  const sepDist = 24;
  const maxSpeed = isHerding ? 4.8 : 3.9;
  const minSpeed = 1.6;

  for (let i = 0; i < n; i++) {
    const b = boids[i];
    let alignX = 0, alignY = 0;
    let cohX = 0, cohY = 0;
    let sepX = 0, sepY = 0;
    let neighbors = 0;

    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const o = boids[j];
      const dx = o.x - b.x;
      const dy = o.y - b.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < perception * perception && dSq > 0.01) {
        alignX += o.vx;
        alignY += o.vy;
        cohX += o.x;
        cohY += o.y;
        neighbors++;
        if (dSq < sepDist * sepDist) {
          const inv = 1 / Math.sqrt(dSq);
          sepX -= dx * inv;
          sepY -= dy * inv;
        }
      }
    }

    if (neighbors > 0) {
      b.vx += (alignX / neighbors - b.vx) * 0.04;
      b.vy += (alignY / neighbors - b.vy) * 0.04;
      b.vx += ((cohX / neighbors - b.x) * 0.0014) * state.cohesion;
      b.vy += ((cohY / neighbors - b.y) * 0.0014) * state.cohesion;
      b.vx += sepX * 0.14;
      b.vy += sepY * 0.14;
    }

    // Target herding + tangential orbit steering
    const tdx = target.x - b.x;
    const tdy = target.y - b.y;
    const dist = Math.hypot(tdx, tdy) || 1;
    const nx = tdx / dist;
    const ny = tdy / dist;

    if (isHerding) {
      const pull = Math.min(0.28, dist * 0.0016);
      b.vx += nx * pull - ny * 0.08;
      b.vy += ny * pull + nx * 0.08;
    } else {
      const radialErr = dist - state.orbitRadius;
      const radialForce = Math.max(-0.22, Math.min(0.22, radialErr * 0.0022));
      // Clockwise tangential swirl around active section
      b.vx += nx * radialForce - ny * 0.15;
      b.vy += ny * radialForce + nx * 0.15;
    }

    // Soft screen margin push
    const pad = 40;
    if (b.x < pad) b.vx += 0.35;
    else if (b.x > state.w - pad) b.vx -= 0.35;
    if (b.y < pad) b.vy += 0.35;
    else if (b.y > state.h - pad) b.vy -= 0.35;

    const speed = Math.hypot(b.vx, b.vy) || 1;
    if (speed > maxSpeed) {
      b.vx = (b.vx / speed) * maxSpeed;
      b.vy = (b.vy / speed) * maxSpeed;
    } else if (speed < minSpeed) {
      b.vx = (b.vx / speed) * minSpeed;
      b.vy = (b.vy / speed) * minSpeed;
    }

    b.x += b.vx;
    b.y += b.vy;

    // Draw directional chevron boid
    const angle = Math.atan2(b.vy, b.vx);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-5, 3.6);
    ctx.lineTo(-2.6, 0);
    ctx.lineTo(-5, -3.6);
    ctx.closePath();
    ctx.fillStyle = `hsla(${targetHue + b.hueShift}, 90%, 68%, 0.9)`;
    ctx.fill();
    ctx.restore();
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
