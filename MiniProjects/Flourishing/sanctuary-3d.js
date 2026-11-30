/**
 * sanctuary-3d.js
 * Kinetic 3D architectural sanctuary driven by spring-damped Pose Director.
 * Five pillar monoliths and nested astrolabe rings react live to the user's reflection.
 */

import * as THREE from 'three';
import { createPoseDirector } from './pose-director.js';
import { PILLARS } from './intake-engine.js';

const POSES = {
  threshold: {
    camX: 0.0,
    camY: 3.1,
    camZ: 8.6,
    lookX: 0.0,
    lookY: 0.65,
    lookZ: 0.0,
    fov: 42,
    ringSpeed: 0.22,
  },
  calibration: {
    camX: 4.8,
    camY: 4.4,
    camZ: 6.4,
    lookX: 0.0,
    lookY: 0.8,
    lookZ: 0.0,
    fov: 44,
    ringSpeed: 0.35,
  },
  excavation: {
    camX: -2.6,
    camY: 2.1,
    camZ: 4.4,
    lookX: 0.0,
    lookY: 1.15,
    lookZ: 0.0,
    fov: 36,
    ringSpeed: 0.58,
  },
  reflection: {
    camX: 6.4,
    camY: 1.9,
    camZ: 2.2,
    lookX: 0.0,
    lookY: 1.0,
    lookZ: 0.0,
    fov: 38,
    ringSpeed: 0.16,
  },
  synthesis: {
    camX: 0.4,
    camY: 6.8,
    camZ: 4.9,
    lookX: 0.0,
    lookY: 0.6,
    lookZ: 0.0,
    fov: 45,
    ringSpeed: 0.42,
  },
};

export function createSanctuaryStage(mountEl) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  } catch (err) {
    console.warn('3D sanctuary unavailable:', err);
    return {
      setPose() {},
      updatePillars() {},
      destroy() {},
    };
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07090f);
  scene.fog = new THREE.FogExp2(0x07090f, 0.055);

  const camera = new THREE.PerspectiveCamera(
    42,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    100
  );

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  mountEl.appendChild(renderer.domElement);

  // Lighting: warm antique gold key + cool sapphire rim + deep ambient
  scene.add(new THREE.AmbientLight(0x5b6b84, 0.75));

  const keyLight = new THREE.PointLight(0xe6b566, 36, 24);
  keyLight.position.set(4.5, 6.0, 4.5);
  scene.add(keyLight);

  const rimLight = new THREE.PointLight(0x63a4ff, 26, 24);
  rimLight.position.set(-5.0, 3.2, -4.5);
  scene.add(rimLight);

  const underLight = new THREE.PointLight(0x8e5ce6, 14, 16);
  underLight.position.set(0, -1.2, 0);
  scene.add(underLight);

  // Subtle architectural floor rings
  const floorGroup = new THREE.Group();
  scene.add(floorGroup);

  const ringRadii = [1.8, 3.2, 4.8, 6.8];
  ringRadii.forEach((radius, idx) => {
    const geo = new THREE.RingGeometry(radius - 0.015, radius + 0.015, 72);
    const mat = new THREE.MeshBasicMaterial({
      color: idx === 1 ? 0x3b4861 : 0x1c2436,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: idx === 1 ? 0.55 : 0.35,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.01;
    floorGroup.add(mesh);
  });

  // Central Astrolabe Orrery
  const orrery = new THREE.Group();
  orrery.position.y = 1.45;
  scene.add(orrery);

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc99c55,
    metalness: 0.85,
    roughness: 0.26,
  });

  const obsidianMat = new THREE.MeshStandardMaterial({
    color: 0x161c29,
    metalness: 0.72,
    roughness: 0.32,
  });

  const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.028, 16, 96), brassMat);
  const ringMid = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.022, 16, 80), obsidianMat);
  const ringInner = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.02, 16, 64), brassMat);
  orrery.add(ringOuter, ringMid, ringInner);

  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xe6be7a,
    emissive: 0x8f5b24,
    emissiveIntensity: 0.65,
    wireframe: true,
  });
  const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 1), coreMat);
  orrery.add(coreMesh);

  const coreInnerMat = new THREE.MeshStandardMaterial({
    color: 0x1c2538,
    emissive: 0x3b82f6,
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.8,
  });
  const coreSolid = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), coreInnerMat);
  orrery.add(coreSolid);

  // Five Pillar Monoliths arranged radially
  const pillarNodes = PILLARS.map((pillar, idx) => {
    const angle = (idx / PILLARS.length) * Math.PI * 2 - Math.PI / 2;
    const radius = 3.2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.lookAt(0, 0, 0);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x141925,
      metalness: 0.76,
      roughness: 0.34,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.0, 0.34), bodyMat);
    body.position.y = 0.5;
    group.add(body);

    const accentColor = new THREE.Color(pillar.colorHex);
    const crownMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.4,
    });
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.06, 0.38), crownMat);
    crown.position.y = 1.04;
    group.add(crown);

    scene.add(group);

    return {
      id: pillar.id,
      group,
      body,
      crown,
      crownMat,
      targetHeight: 1.5,
      currentHeight: 1.5,
      targetGlow: 0.55,
      currentGlow: 0.55,
    };
  });

  // Subtle ambient dust particles
  const particleCount = 120;
  const positions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    const r = 1.5 + Math.random() * 7.5;
    const theta = Math.random() * Math.PI * 2;
    positions[i * 3 + 0] = Math.cos(theta) * r;
    positions[i * 3 + 1] = 0.3 + Math.random() * 4.5;
    positions[i * 3 + 2] = Math.sin(theta) * r;
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const particleMat = new THREE.PointsMaterial({
    color: 0xd9c298,
    size: 0.035,
    transparent: true,
    opacity: 0.42,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  scene.add(particles);

  function onResize() {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener('resize', onResize);

  const director = createPoseDirector({
    poses: POSES,
    initialPose: 'threshold',
    stiffness: 72,
    damping: 15,
    breathing: { amplitude: 0.11, speed: 0.72 },
    onFrame({ values, breathing, elapsed }) {
      camera.position.set(
        values.camX + breathing.x,
        values.camY + breathing.y,
        values.camZ
      );
      camera.fov = values.fov;
      camera.updateProjectionMatrix();
      camera.lookAt(values.lookX, values.lookY, values.lookZ);

      const speed = values.ringSpeed || 0.25;
      ringOuter.rotation.x = elapsed * speed * 0.65;
      ringOuter.rotation.y = elapsed * speed * 0.45;
      ringMid.rotation.y = -elapsed * speed * 0.8;
      ringMid.rotation.z = elapsed * speed * 0.35;
      ringInner.rotation.x = -elapsed * speed * 0.9;
      ringInner.rotation.z = -elapsed * speed * 0.5;

      coreMesh.rotation.y = elapsed * 0.32;
      coreMesh.rotation.x = elapsed * 0.18;
      coreSolid.rotation.y = -elapsed * 0.55;
      particles.rotation.y = elapsed * 0.03;

      // Smoothly interpolate pillar heights and crown glow
      for (const node of pillarNodes) {
        node.currentHeight += (node.targetHeight - node.currentHeight) * 0.08;
        node.currentGlow += (node.targetGlow - node.currentGlow) * 0.08;
        node.body.scale.y = node.currentHeight;
        node.body.position.y = node.currentHeight * 0.5;
        node.crown.position.y = node.currentHeight + 0.05;
        node.crownMat.emissiveIntensity = node.currentGlow;
      }

      renderer.render(scene, camera);
    },
  });

  function updatePillars(pillarsMap) {
    if (!pillarsMap) return;
    for (const node of pillarNodes) {
      const entry = pillarsMap[node.id];
      if (!entry) continue;
      // Height reflects lived reality; glow intensity reflects importance/tension
      node.targetHeight = 0.55 + (entry.reality / 10) * 2.15;
      const gap = Math.max(0, entry.importance - entry.reality);
      node.targetGlow = 0.35 + (entry.importance / 10) * 0.55 + (gap / 10) * 0.7;
    }
  }

  return {
    setPose(name) {
      director.setPose(name);
    },
    updatePillars,
    destroy() {
      director.destroy();
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    },
  };
}
