import * as THREE from 'three';
import { createPoseDirector } from '../kit/pose-director.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const POSES = {
  overview: {
    label: 'Overview',
    caption: 'Balanced establishing angle framing the levitating gyroscope sculpture and rear display.',
    camX: 5.8,
    camY: 3.6,
    camZ: 6.6,
    lookX: 0,
    lookY: 1.55,
    lookZ: -0.2,
    fov: 44,
  },
  console: {
    label: 'Stage Front',
    caption: 'Low-angle frontal framing across the pedestal emitter toward the suspended core.',
    camX: 0.45,
    camY: 1.45,
    camZ: 4.4,
    lookX: 0,
    lookY: 1.75,
    lookZ: -0.4,
    fov: 40,
  },
  reactor: {
    label: 'Core Macro',
    caption: 'Close-up macro framing of the counter-rotating gyroscope assembly.',
    camX: -2.2,
    camY: 2.35,
    camZ: 2.6,
    lookX: 0,
    lookY: 1.95,
    lookZ: 0.15,
    fov: 34,
  },
  profile: {
    label: 'Side Profile',
    caption: 'Architectural side elevation highlighting the vertical clearance between pedestal, core, and backdrop.',
    camX: 7.4,
    camY: 1.95,
    camZ: 0.15,
    lookX: 0,
    lookY: 1.6,
    lookZ: -0.35,
    fov: 38,
  },
  overhead: {
    label: 'Overhead',
    caption: 'Top-down schematic vantage over the circular stage plinth and grid.',
    camX: 0.15,
    camY: 8.6,
    camZ: 2.1,
    lookX: 0,
    lookY: 0.8,
    lookZ: -0.2,
    fov: 46,
  },
};

const mount = document.getElementById('scene-mount');
const poseNameEl = document.getElementById('pose-name');
const poseCaptionEl = document.getElementById('pose-caption');
const buttonsWrap = document.getElementById('pose-buttons');

// Three.js Scene
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b14);
scene.fog = new THREE.FogExp2(0x070b14, 0.055);

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
mount.appendChild(renderer.domElement);

// Lighting
scene.add(new THREE.AmbientLight(0x64748b, 0.85));
const keyLight = new THREE.PointLight(0x38bdf8, 32, 22);
keyLight.position.set(4.5, 5.5, 4.5);
scene.add(keyLight);

const rimLight = new THREE.PointLight(0xa855f7, 26, 22);
rimLight.position.set(-4.5, 3.8, -4.0);
scene.add(rimLight);

const underGlow = new THREE.PointLight(0x0ea5e9, 12, 8);
underGlow.position.set(0, 0.7, 0.15);
scene.add(underGlow);

// Grid floor
const grid = new THREE.GridHelper(28, 28, 0x38bdf8, 0x1e293b);
scene.add(grid);

// Stage assembly
const stageGroup = new THREE.Group();
scene.add(stageGroup);

// Stepped cylindrical pedestal (y: 0 -> 0.36)
const plinthMat = new THREE.MeshStandardMaterial({
  color: 0x111827,
  metalness: 0.78,
  roughness: 0.28,
});
const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.05, 0.22, 32), plinthMat);
basePlinth.position.set(0, 0.11, 0.15);
stageGroup.add(basePlinth);

const topPlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.48, 0.14, 32), plinthMat);
topPlinth.position.set(0, 0.29, 0.15);
stageGroup.add(topPlinth);

// Emissive levitation ring on pedestal top (y = 0.37)
const emitterMat = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x0284c7,
  emissiveIntensity: 1.4,
  roughness: 0.2,
});
const emitterRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.032, 16, 64), emitterMat);
emitterRing.rotation.x = Math.PI / 2;
emitterRing.position.set(0, 0.375, 0.15);
stageGroup.add(emitterRing);

// Rear architectural display wall placed well back at z = -2.35 (clear of centerpiece)
const frameMat = new THREE.MeshStandardMaterial({
  color: 0x1e293b,
  metalness: 0.82,
  roughness: 0.26,
});
const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(3.45, 1.78, 0.12), frameMat);
screenFrame.position.set(0, 1.75, -2.42);
stageGroup.add(screenFrame);

const screenMat = new THREE.MeshStandardMaterial({
  color: 0x0ea5e9,
  emissive: 0x0369a1,
  emissiveIntensity: 0.75,
  roughness: 0.18,
  metalness: 0.35,
});
const screen = new THREE.Mesh(new THREE.BoxGeometry(3.15, 1.5, 0.05), screenMat);
screen.position.set(0, 1.75, -2.34);
stageGroup.add(screen);

// Levitating gyroscope centerpiece floating cleanly at y = 1.95, z = 0.15
// Max radius = 0.74 -> lowest point y = 1.21 (0.84 units above pedestal, 1.75 units ahead of rear display)
const centerpiece = new THREE.Group();
centerpiece.position.set(0, 1.95, 0.15);
stageGroup.add(centerpiece);

const ringMatA = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x0284c7,
  emissiveIntensity: 0.65,
  metalness: 0.85,
  roughness: 0.2,
});
const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.026, 18, 72), ringMatA);
centerpiece.add(outerRing);

const ringMatB = new THREE.MeshStandardMaterial({
  color: 0xc084fc,
  emissive: 0x7e22ce,
  emissiveIntensity: 0.75,
  metalness: 0.85,
  roughness: 0.2,
});
const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.022, 16, 60), ringMatB);
centerpiece.add(innerRing);

const coreSolidMat = new THREE.MeshStandardMaterial({
  color: 0xa855f7,
  emissive: 0x6b21a8,
  emissiveIntensity: 0.85,
  metalness: 0.4,
  roughness: 0.22,
  flatShading: true,
});
const coreSolid = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), coreSolidMat);
centerpiece.add(coreSolid);

const coreWireMat = new THREE.MeshStandardMaterial({
  color: 0x7dd3fc,
  emissive: 0x38bdf8,
  emissiveIntensity: 0.9,
  wireframe: true,
});
const coreWire = new THREE.Mesh(new THREE.IcosahedronGeometry(0.38, 1), coreWireMat);
centerpiece.add(coreWire);

// Framing architectural pillars well outside the central stage
const pillarGeo = new THREE.BoxGeometry(0.18, 2.7, 0.18);
const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 });
[
  [-3.2, 1.35, -2.2],
  [3.2, 1.35, -2.2],
  [-3.2, 1.35, 2.2],
  [3.2, 1.35, 2.2],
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

    // Gentle levitation bob (stays well above pedestal)
    centerpiece.position.y = 1.95 + Math.sin(elapsed * 1.4) * 0.08;
    outerRing.rotation.y = elapsed * 0.62;
    outerRing.rotation.x = elapsed * 0.28;
    innerRing.rotation.x = -elapsed * 0.85;
    innerRing.rotation.z = elapsed * 0.45;
    coreSolid.rotation.y = elapsed * 0.9;
    coreSolid.rotation.x = elapsed * 0.5;
    coreWire.rotation.y = -elapsed * 0.45;
    coreWire.rotation.z = elapsed * 0.35;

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
  title: '02 - Pose Director',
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
    overview: { camX: 5.8, camY: 3.6, camZ: 6.6, fov: 44 },
    console:  { camX: 0.45, camY: 1.45, camZ: 4.4, fov: 40 },
  },
  initialPose: 'overview',
  stiffness: 110,
  damping: 18,
  onFrame: ({ values, breathing }) => updateCamera(values, breathing),
});

director.setPose('console');`,
});
