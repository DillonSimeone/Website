import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const arms = Array.from(document.querySelectorAll('.pendulum-arm'));
const routeCodeEl = document.getElementById('route-code');
const routeTitleEl = document.getElementById('route-title');
const routeDescEl = document.getElementById('route-desc');
const omegaReadout = document.getElementById('omega-readout');

const ROUTES = [
  {
    code: 'SECTION 01',
    title: 'Studio',
    desc: 'Sweep your cursor swiftly across the hanging plaques above to impart rotational torque, or click any plaque to strike it and switch sections.',
  },
  {
    code: 'SECTION 02',
    title: 'Archive',
    desc: 'Every navigation item obeys damped pendulum equations: angular acceleration is proportional to gravity and sin(theta), damped by air resistance.',
  },
  {
    code: 'SECTION 03',
    title: 'Systems',
    desc: 'Enable Rail Coupling in the playground drawer to transmit subtle sympathetic sway from a struck plaque to its immediate neighbors along the bar.',
  },
  {
    code: 'SECTION 04',
    title: 'Journal',
    desc: 'Pointer velocity across the horizontal axis converts directly into rotational impulse, so slow hovers nudge gently while fast swipes ring like chimes.',
  },
  {
    code: 'SECTION 05',
    title: 'Contact',
    desc: 'Use the Sweep Rail button to send a staggered kinetic cascade across all five hanging plaques at once.',
  },
];

const config = {
  gravity: 28,
  damping: 0.968,
  brushTorque: 0.042,
  coupling: true,
};

const pendulums = arms.map((el, index) => ({
  el,
  index,
  theta: 0,
  omega: 0,
  length: 1 + (index % 2) * 0.08,
  lastHit: 0,
}));

let lastPointerX = 0;
let lastPointerTime = performance.now();
let pointerVx = 0;

window.addEventListener('pointermove', (e) => {
  const now = performance.now();
  const dt = Math.max(4, now - lastPointerTime);
  const rawVx = ((e.clientX - lastPointerX) / dt) * 16;
  pointerVx = Math.max(-45, Math.min(45, rawVx));
  lastPointerX = e.clientX;
  lastPointerTime = now;
});

function selectRoute(idx) {
  const info = ROUTES[idx] || ROUTES[0];
  arms.forEach((btn, i) => btn.classList.toggle('is-active', i === idx));
  routeCodeEl.textContent = info.code;
  routeTitleEl.textContent = info.title;
  routeDescEl.textContent = info.desc;
}

for (const p of pendulums) {
  p.el.addEventListener('pointerenter', () => {
    const now = performance.now();
    if (now - p.lastHit < 70) return;
    p.lastHit = now;
    const impulse = (Math.abs(pointerVx) < 2 ? (p.index % 2 === 0 ? 6 : -6) : pointerVx) * config.brushTorque;
    p.omega -= impulse;
  });

  p.el.addEventListener('pointermove', () => {
    if (Math.abs(pointerVx) > 4) {
      p.omega -= pointerVx * config.brushTorque * 0.14;
    }
  });

  p.el.addEventListener('click', () => {
    const dir = p.omega >= 0 ? 1 : -1;
    p.omega += dir * 0.32;
    selectRoute(p.index);
  });
}

function sweepAll() {
  pendulums.forEach((p, i) => {
    setTimeout(() => {
      p.omega -= 0.42;
    }, i * 75);
  });
}

let prevTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - prevTime) / 1000);
  prevTime = now;

  let peakOmega = 0;

  for (let i = 0; i < pendulums.length; i++) {
    const p = pendulums[i];
    const alpha = -(config.gravity / p.length) * Math.sin(p.theta);

    let coupled = 0;
    if (config.coupling) {
      if (i > 0) coupled += (pendulums[i - 1].theta - p.theta) * 1.4;
      if (i < pendulums.length - 1) coupled += (pendulums[i + 1].theta - p.theta) * 1.4;
    }

    p.omega += (alpha + coupled) * dt;
    p.omega *= Math.pow(config.damping, dt * 60);
    p.theta += p.omega * dt;

    // Clamp extreme angles so plaques stay readable
    const limit = 0.82;
    if (p.theta > limit) {
      p.theta = limit;
      p.omega *= -0.45;
    } else if (p.theta < -limit) {
      p.theta = -limit;
      p.omega *= -0.45;
    }

    const deg = (p.theta * 180) / Math.PI;
    p.el.style.transform = `rotate(${deg.toFixed(2)}deg)`;
    peakOmega = Math.max(peakOmega, Math.abs(p.omega));
  }

  omegaReadout.textContent = `${peakOmega.toFixed(2)} rad/s`;
  requestAnimationFrame(tick);
}

// Gentle opening sway
setTimeout(sweepAll, 180);
requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Pendulum Nav Bar',
  controls: [
    { id: 'gravity', label: 'Gravity', type: 'range', min: 8, max: 60, step: 1, value: config.gravity },
    { id: 'damping', label: 'Swing Damping', type: 'range', min: 0.9, max: 0.992, step: 0.002, value: config.damping },
    { id: 'brushTorque', label: 'Brush Torque', type: 'range', min: 0.01, max: 0.09, step: 0.004, value: config.brushTorque },
    { id: 'coupling', label: 'Rail Coupling', type: 'toggle', value: config.coupling },
    { id: 'sweep', label: 'Sweep Rail', type: 'button' },
  ],
  onControlChange(id, val) {
    if (id === 'sweep') {
      sweepAll();
      return;
    }
    config[id] = val;
  },
  snippet: `// Damped pendulum step per navigation plaque
const alpha = -(gravity / length) * Math.sin(p.theta);
p.omega = (p.omega + alpha * dt) * Math.pow(damping, dt * 60);
p.theta += p.omega * dt;
el.style.transform = \`rotate(\${(p.theta * 180) / Math.PI}deg)\`;`,
});
