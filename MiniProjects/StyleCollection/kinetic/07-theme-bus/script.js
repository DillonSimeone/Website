import * as THREE from 'three';
import { createThemeBus } from '../kit/theme-bus.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const THEMES = {
  cyberdeck: {
    label: 'CyberDeck Cyan',
    css: {
      '--tb-bg': '#050914',
      '--tb-surface': 'rgba(10, 17, 34, 0.8)',
      '--tb-accent': '#38bdf8',
      '--tb-secondary': '#a855f7',
      '--kui-accent': '#38bdf8',
    },
    colors: { bg: '#050914', primary: '#38bdf8', secondary: '#a855f7' },
    uniforms: { spinSpeed: 0.75, bloomGain: 1.1 },
  },
  velvet: {
    label: 'DJwish Velvet',
    css: {
      '--tb-bg': '#110618',
      '--tb-surface': 'rgba(26, 10, 38, 0.8)',
      '--tb-accent': '#f472b6',
      '--tb-secondary': '#c084fc',
      '--kui-accent': '#f472b6',
    },
    colors: { bg: '#110618', primary: '#f472b6', secondary: '#c084fc' },
    uniforms: { spinSpeed: 1.15, bloomGain: 1.4 },
  },
  solar: {
    label: 'Solar Amber',
    css: {
      '--tb-bg': '#120b05',
      '--tb-surface': 'rgba(30, 18, 9, 0.82)',
      '--tb-accent': '#f59e0b',
      '--tb-secondary': '#ef4444',
      '--kui-accent': '#f59e0b',
    },
    colors: { bg: '#120b05', primary: '#f59e0b', secondary: '#ef4444' },
    uniforms: { spinSpeed: 0.9, bloomGain: 1.25 },
  },
  verdant: {
    label: 'Verdant Signal',
    css: {
      '--tb-bg': '#04120e',
      '--tb-surface': 'rgba(7, 28, 22, 0.82)',
      '--tb-accent': '#34d399',
      '--tb-secondary': '#22d3ee',
      '--kui-accent': '#34d399',
    },
    colors: { bg: '#04120e', primary: '#34d399', secondary: '#22d3ee' },
    uniforms: { spinSpeed: 0.65, bloomGain: 1.0 },
  },
};

// Three.js Scene
const stage = document.getElementById('webgl-stage');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0.8, 5.2);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
stage.appendChild(renderer.domElement);

const keyLight = new THREE.PointLight(0x38bdf8, 32, 20);
keyLight.position.set(3.5, 3, 4);
scene.add(keyLight);

const fillLight = new THREE.PointLight(0xa855f7, 24, 20);
fillLight.position.set(-3.5, -2, 3);
scene.add(fillLight);

scene.add(new THREE.AmbientLight(0xffffff, 0.25));

const crystalMat = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x38bdf8,
  emissiveIntensity: 0.35,
  metalness: 0.65,
  roughness: 0.22,
});
const crystal = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35, 1), crystalMat);
scene.add(crystal);

const cageMat = new THREE.MeshBasicMaterial({ color: 0xa855f7, wireframe: true, transparent: true, opacity: 0.45 });
const cage = new THREE.Mesh(new THREE.IcosahedronGeometry(1.85, 1), cageMat);
scene.add(cage);

let spinSpeed = 0.75;

const titleEl = document.getElementById('theme-title');
const readoutEl = document.getElementById('uniform-readout');
const swatchBar = document.getElementById('swatch-bar');

const bus = createThemeBus({
  themes: THEMES,
  initial: 'cyberdeck',
  onChange(payload) {
    titleEl.textContent = payload.label;
    scene.background = new THREE.Color(payload.hexInt.bg);
    keyLight.color.setHex(payload.hexInt.primary);
    fillLight.color.setHex(payload.hexInt.secondary);
    crystalMat.color.setHex(payload.hexInt.primary);
    crystalMat.emissive.setHex(payload.hexInt.primary);
    cageMat.color.setHex(payload.hexInt.secondary);
    spinSpeed = payload.uniforms.spinSpeed ?? 0.75;

    swatchBar.querySelectorAll('.swatch-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.theme === payload.name);
    });

    readoutEl.textContent = JSON.stringify(
      {
        theme: payload.name,
        rgbPrimary: payload.rgb.primary.map((n) => Number(n.toFixed(2))),
        uniforms: payload.uniforms,
      },
      null,
      2
    );
  },
});

for (const [key, def] of Object.entries(THEMES)) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'swatch-btn' + (key === 'cyberdeck' ? ' is-active' : '');
  btn.dataset.theme = key;
  btn.innerHTML = `<span class="swatch-dot" style="background:${def.colors.primary}"></span><span>${def.label}</span>`;
  btn.addEventListener('click', () => {
    bus.setTheme(key);
    demoUI.setControlValue('theme', key);
  });
  swatchBar.appendChild(btn);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let last = performance.now();
function animate(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  crystal.rotation.y += dt * spinSpeed;
  crystal.rotation.x += dt * spinSpeed * 0.45;
  cage.rotation.y -= dt * spinSpeed * 0.55;
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

const demoUI = initKineticDemoUI({
  title: '07 · Theme Bus',
  sourceNote: 'Inspired by DJwish & CyberDeck',
  controls: [
    {
      id: 'theme',
      type: 'select',
      label: 'Active Theme',
      value: 'cyberdeck',
      options: Object.entries(THEMES).map(([value, t]) => ({ value, label: t.label })),
    },
    { id: 'cycle', type: 'button', label: 'Cycle Next Theme' },
  ],
  onControlChange(id, val) {
    if (id === 'theme') bus.setTheme(val);
    if (id === 'cycle') {
      const next = bus.cycle();
      if (next) demoUI.setControlValue('theme', next.name);
    }
  },
  snippet: `import { createThemeBus } from './kit/theme-bus.js';

const bus = createThemeBus({
  themes: {
    cyberdeck: {
      css: { '--accent': '#38bdf8' },
      colors: { primary: '#38bdf8', bg: '#050914' },
    },
  },
  initial: 'cyberdeck',
  onChange: ({ hexInt, rgb }) => material.color.setHex(hexInt.primary),
});`,
});
