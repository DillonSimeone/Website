import * as THREE from 'three';
import { createPoseDirector } from '../kit/pose-director.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const POSES = {
  overview: {
    label: 'Overview',
    caption: 'Balanced establishing angle framing the full CyberDeck rig.',
    camX: 5.5,
    camY: 3.4,
    camZ: 6.4,
    lookX: 0,
    lookY: 0.4,
    lookZ: 0,
    fov: 44,
  },
  console: {
    label: 'Deck Console',
    caption: 'Tight low-angle focus on the holographic keyboard & display array.',
    camX: 0.4,
    camY: 1.5,
    camZ: 3.3,
    lookX: 0,
    lookY: 0.75,
    lookZ: -0.3,
    fov: 38,
  },
  reactor: {
    label: 'Core Reactor',
    caption: 'Close-up macro framing of the rotating energy core.',
    camX: -2.4,
    camY: 1.9,
    camZ: 2.5,
    lookX: 0,
    lookY: 1.15,
    lookZ: 0,
    fov: 34,
  },
  profile: {
    label: 'Side Profile',
    caption: 'Architectural side elevation highlighting chassis silhouette.',
    camX: 7.2,
    camY: 1.4,
    camZ: 0.2,
    lookX: 0,
    lookY: 0.7,
    lookZ: 0,
    fov: 40,
  },
  overhead: {
    label: 'Overhead',
    caption: 'Top-down schematic vantage over the grid floor.',
    camX: 0.2,
    camY: 8.2,
    camZ: 1.8,
    lookX: 0,
    lookY: 0,
    lookZ: 0,
    fov: 48,
  },
};

const mount = document.getElementById('scene-mount');
const poseNameEl = document.getElementById('pose-name');
const poseCaptionEl = document.getElementById('pose-caption');
const buttonsWrap = document.getElementById('pose-buttons');

// Three.js Scene
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b14);
scene.fog = new THREE.FogExp2(0x070b14, 0.065);

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
mount.appendChild(renderer.domElement);

// Lighting
scene.add(new THREE.AmbientLight(0x64748b, 0.7));
const keyLight = new THREE.PointLight(0x38bdf8, 28, 18);
keyLight.position.set(4, 5, 4);
scene.add(keyLight);

const rimLight = new THREE.PointLight(0xa855f7, 22, 18);
rimLight.position.set(-4, 3, -4);
scene.add(rimLight);

// Grid floor
const grid = new THREE.GridHelper(24, 24, 0x38bdf8, 0x1e293b);
scene.add(grid);

// CyberDeck centerpiece assembly
const deckGroup = new THREE.Group();
scene.add(deckGroup);

const chassisMat = new THREE.MeshStandardMaterial({
  color: 0x111827,
  metalness: 0.75,
  roughness: 0.28,
});
const chassis = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.35, 2.0), chassisMat);
chassis.position.y = 0.22;
deckGroup.add(chassis);

const screenMat = new THREE.MeshStandardMaterial({
  color: 0x0ea5e9,
  emissive: 0x0284c7,
  emissiveIntensity: 0.85,
  roughness: 0.2,
  metalness: 0.3,
});
const screen = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.25, 0.08), screenMat);
screen.position.set(0, 1.15, -0.78);
screen.rotation.x = -0.18;
deckGroup.add(screen);

// Rotating core torus knot
const coreMat = new THREE.MeshStandardMaterial({
  color: 0xc084fc,
  emissive: 0x7e22ce,
  emissiveIntensity: 0.9,
  wireframe: true,
});
const core = new THREE.Mesh(new THREE.TorusKnotGeometry(0.55, 0.16, 84, 14), coreMat);
core.position.set(0, 1.2, 0.15);
deckGroup.add(core);

// Accent pillars
const pillarGeo = new THREE.BoxGeometry(0.18, 2.2, 0.18);
const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 });
[
  [-2.6, 1.1, -1.8],
  [2.6, 1.1, -1.8],
  [-2.6, 1.1, 1.8],
  [2.6, 1.1, 1.8],
].forEach(([x, y, z]) => {
  const p = new THREE.Mesh(pillarGeo, pillarMat);
  p.position.set(x, y, z);
  scene.add(p);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Pose Director
const director = createPoseDirector({
  poses: POSES,
  initialPose: 'overview',
  stiffness: 110,
  damping: 18,
  breathing: { amplitude: 0.12, speed: 1.15 },
  onPoseChange(name, pose) {
    poseNameEl.textContent = pose.label;
    poseCaptionEl.textContent = pose.caption;
    buttonsWrap.querySelectorAll('.pose-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.pose === name);
    });
  },
  onFrame({ values, breathing, elapsed }) {
    camera.position.set(
      values.camX + breathing.x,
      values.camY + breathing.y,
      values.camZ
    );
    camera.fov = values.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(values.lookX, values.lookY, values.lookZ);

    core.rotation.y = elapsed * 0.65;
    core.rotation.x = elapsed * 0.35;
    renderer.render(scene, camera);
  },
});

// Render pose buttons
for (const [key, pose] of Object.entries(POSES)) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pose-btn' + (key === 'overview' ? ' is-active' : '');
  btn.dataset.pose = key;
  btn.textContent = pose.label;
  btn.addEventListener('click', () => director.setPose(key));
  buttonsWrap.appendChild(btn);
}

initKineticDemoUI({
  title: '02 · Pose Director',
  sourceNote: 'Inspired by CyberDeck',
  controls: [
    {
      id: 'pose',
      type: 'select',
      label: 'Active Pose',
      value: 'overview',
      options: Object.entries(POSES).map(([value, p]) => ({ value, label: p.label })),
    },
    { id: 'stiffness', type: 'range', label: 'Spring Stiffness', min: 30, max: 260, step: 5, value: 110 },
    { id: 'damping', type: 'range', label: 'Spring Damping', min: 6, max: 40, step: 1, value: 18 },
    { id: 'breathAmp', type: 'range', label: 'Idle Breathing', min: 0, max: 0.35, step: 0.01, value: 0.12 },
  ],
  onControlChange(id, val) {
    if (id === 'pose') director.setPose(val);
    if (id === 'stiffness') director.setConfig({ stiffness: val });
    if (id === 'damping') director.setConfig({ damping: val });
    if (id === 'breathAmp') director.setConfig({ breathAmp: val });
  },
  snippet: `import { createPoseDirector } from './kit/pose-director.js';

const director = createPoseDirector({
  poses: {
    overview: { camX: 5.5, camY: 3.4, camZ: 6.4, fov: 44 },
    console:  { camX: 0.4, camY: 1.5, camZ: 3.3, fov: 38 },
  },
  initialPose: 'overview',
  stiffness: 110,
  damping: 18,
  onFrame: ({ values, breathing }) => updateCamera(values, breathing),
});

director.setPose('console');`,
});
