import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const TAB_CONTENT = [
  {
    index: 'TAB 01',
    title: 'Liquid Spring Continuity',
    copy: 'Unlike fixed-duration CSS transitions, a physical spring preserves its velocity when you interrupt a tab switch mid-flight, producing uninterrupted directional flow.',
    stats: [
      { value: '2 Springs', label: 'Position + Width' },
      { value: 'Zero Snap', label: 'Mid-Flight Retarget' },
      { value: '60 fps', label: 'GPU Transform' },
    ],
  },
  {
    index: 'TAB 02',
    title: 'Independent Width Integrator',
    copy: 'Both the horizontal X-position and pill width run on coupled harmonic oscillators so transitioning between narrow and wide labels feels organic and balanced.',
    stats: [
      { value: 'k = 280', label: 'Default Stiffness' },
      { value: 'c = 22', label: 'Default Damping' },
      { value: '1.0x', label: 'Mass Unit' },
    ],
  },
  {
    index: 'TAB 03',
    title: 'Velocity-Proportional Stretch',
    copy: 'As the pill accelerates across the rail, horizontal scaleX elongates proportionally to speed while vertical scaleY compresses to preserve visual volume.',
    stats: [
      { value: '1.24x', label: 'Max Stretch Cap' },
      { value: '0.88x', label: 'Squash Floor' },
      { value: 'Volume', label: 'Area Preserved' },
    ],
  },
  {
    index: 'TAB 04',
    title: 'Keyboard & Pointer Ready',
    copy: 'Use Left and Right arrow keys or click any label directly. The indicator immediately recalculates its target bounding box even after window resizes.',
    stats: [
      { value: 'ARIA', label: 'Tablist Roles' },
      { value: 'Resize', label: 'Auto Re-Measure' },
      { value: 'Touch', label: 'Zero Delay' },
    ],
  },
  {
    index: 'TAB 05',
    title: 'Drop-In Architecture',
    copy: 'Zero external animation libraries required. A 35-line requestAnimationFrame spring loop drives the indicator transform directly on the compositor thread.',
    stats: [
      { value: '0 deps', label: 'Vanilla ES Module' },
      { value: '< 2 KB', label: 'Core Physics' },
      { value: '3 Styles', label: 'Pill / Bar / Line' },
    ],
  },
];

const state = {
  activeIndex: 0,
  stiffness: 280,
  damping: 22,
  stretchFactor: 0.00028,
  style: 'pill',
  x: 0,
  vx: 0,
  targetX: 0,
  w: 100,
  vw: 0,
  targetW: 100,
};

const rail = document.getElementById('tabRail');
const pill = document.getElementById('liquidPill');
const tabs = Array.from(rail.querySelectorAll('.tab-btn'));
const panelCard = document.getElementById('panelCard');
const panelIndex = document.getElementById('panelIndex');
const panelTitle = document.getElementById('panelTitle');
const panelCopy = document.getElementById('panelCopy');
const panelBars = document.getElementById('panelBars');
const stretchMeter = document.getElementById('stretchMeter');

function measureTarget(idx, snapImmediately = false) {
  const btn = tabs[idx];
  if (!btn) return;
  state.targetX = btn.offsetLeft;
  state.targetW = btn.offsetWidth;
  if (snapImmediately) {
    state.x = state.targetX;
    state.w = state.targetW;
    state.vx = 0;
    state.vw = 0;
  }
}

function selectTab(idx) {
  const wrapped = ((idx % tabs.length) + tabs.length) % tabs.length;
  state.activeIndex = wrapped;

  tabs.forEach((btn, i) => {
    const active = i === wrapped;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  measureTarget(wrapped, false);

  const info = TAB_CONTENT[wrapped];
  panelCard.classList.add('is-nudge');
  setTimeout(() => panelCard.classList.remove('is-nudge'), 140);
  panelIndex.textContent = info.index;
  panelTitle.textContent = info.title;
  panelCopy.textContent = info.copy;
  panelBars.innerHTML = info.stats
    .map((s) => `<div class="stat-tile"><strong>${s.value}</strong><span>${s.label}</span></div>`)
    .join('');
}

tabs.forEach((btn, i) => {
  btn.addEventListener('click', () => selectTab(i));
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') selectTab(state.activeIndex + 1);
  if (e.key === 'ArrowLeft') selectTab(state.activeIndex - 1);
});

window.addEventListener('resize', () => measureTarget(state.activeIndex, true));

measureTarget(0, true);
selectTab(0);

let lastTime = performance.now();

function tick(now) {
  const dt = Math.min(0.032, (now - lastTime) / 1000);
  lastTime = now;

  // Spring X
  const ax = (state.targetX - state.x) * state.stiffness - state.vx * state.damping;
  state.vx += ax * dt;
  state.x += state.vx * dt;

  // Spring Width
  const aw = (state.targetW - state.w) * state.stiffness - state.vw * state.damping;
  state.vw += aw * dt;
  state.w = Math.max(24, state.w + state.vw * dt);

  // Velocity-proportional liquid squash & stretch
  const speed = Math.abs(state.vx);
  const stretch = Math.min(0.28, speed * state.stretchFactor);
  const scaleX = 1 + stretch;
  const scaleY = state.style === 'underline' ? 1 : Math.max(0.84, 1 - stretch * 0.45);

  pill.style.width = `${state.w.toFixed(2)}px`;
  pill.style.transform = `translate3d(${state.x.toFixed(2)}px, 0, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
  stretchMeter.textContent = `STRETCH: ${scaleX.toFixed(2)}x`;

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

initKineticDemoUI({
  title: 'Spring Tab Indicator',
  controls: [
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 100, max: 520, step: 10, value: state.stiffness },
    { id: 'damping', type: 'range', label: 'Spring Damping', min: 8, max: 42, step: 1, value: state.damping },
    { id: 'stretchFactor', type: 'range', label: 'Liquid Stretch', min: 0, max: 0.0006, step: 0.00004, value: state.stretchFactor },
    {
      id: 'style',
      type: 'select',
      label: 'Indicator Style',
      value: state.style,
      options: [
        { value: 'pill', label: 'Solid Liquid Pill' },
        { value: 'underline', label: 'Elastic Underline' },
        { value: 'capsule', label: 'Outline Capsule' },
      ],
    },
    { id: 'jump', type: 'button', label: 'Jump Opposite Tab' },
  ],
  onControlChange(id, value) {
    if (id === 'stiffness') state.stiffness = value;
    if (id === 'damping') state.damping = value;
    if (id === 'stretchFactor') state.stretchFactor = value;
    if (id === 'style') {
      state.style = value;
      rail.classList.remove('style-pill', 'style-underline', 'style-capsule');
      rail.classList.add(`style-${value}`);
    }
    if (id === 'jump') {
      selectTab(state.activeIndex < 2 ? tabs.length - 1 : 0);
    }
  },
  snippet: `// Liquid velocity-stretched spring tab pill
vx += ((targetX - x) * stiffness - vx * damping) * dt;
x += vx * dt;
const stretch = Math.min(0.28, Math.abs(vx) * 0.00028);
pill.style.transform = \`translate3d(\${x}px,0,0) scale(\${1 + stretch}, \${1 - stretch * 0.45})\`;`,
});
