/**
 * pose-director.js
 * Spring-damped camera and transform pose director with subtle organic breathing.
 */

export function createPoseDirector({
  poses = {},
  initialPose = null,
  stiffness = 85,
  damping = 16,
  breathing = { amplitude: 0.1, speed: 0.85 },
  onFrame = () => {},
  onPoseChange = () => {},
} = {}) {
  const poseNames = Object.keys(poses);
  const startName = initialPose && poses[initialPose] ? initialPose : poseNames[0];
  if (!startName) {
    throw new Error('createPoseDirector requires at least one named pose.');
  }

  const channels = new Set();
  for (const name of poseNames) {
    for (const [k, v] of Object.entries(poses[name])) {
      if (typeof v === 'number') channels.add(k);
    }
  }

  const current = {};
  const velocity = {};
  const target = {};
  for (const ch of channels) {
    const val = poses[startName][ch] ?? 0;
    current[ch] = val;
    target[ch] = val;
    velocity[ch] = 0;
  }

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = {
    activePose: startName,
    stiffness,
    damping,
    breathAmp: prefersReducedMotion ? 0 : (breathing?.amplitude ?? 0.1),
    breathSpeed: breathing?.speed ?? 0.85,
    lastTime: performance.now(),
    elapsed: 0,
    rafId: null,
    destroyed: false,
  };

  function setPose(name) {
    if (!poses[name]) return;
    state.activePose = name;
    for (const ch of channels) {
      if (typeof poses[name][ch] === 'number') {
        target[ch] = poses[name][ch];
        if (prefersReducedMotion) {
          current[ch] = poses[name][ch];
          velocity[ch] = 0;
        }
      }
    }
    onPoseChange(name, poses[name]);
  }

  function tick(now) {
    if (state.destroyed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - state.lastTime) / 1000));
    state.lastTime = now;
    state.elapsed += dt;

    const frameValues = {};
    const breathPhase = state.elapsed * state.breathSpeed;
    const breathY = Math.sin(breathPhase) * state.breathAmp;
    const breathX = Math.cos(breathPhase * 0.67) * state.breathAmp * 0.45;
    const breathRoll = Math.sin(breathPhase * 0.5) * state.breathAmp * 0.18;

    for (const ch of channels) {
      const disp = current[ch] - target[ch];
      const accel = -state.stiffness * disp - state.damping * velocity[ch];
      velocity[ch] += accel * dt;
      current[ch] += velocity[ch] * dt;
      frameValues[ch] = current[ch];
    }

    onFrame({
      pose: state.activePose,
      values: frameValues,
      breathing: { x: breathX, y: breathY, roll: breathRoll },
      elapsed: state.elapsed,
      dt,
    });

    state.rafId = requestAnimationFrame(tick);
  }

  onPoseChange(startName, poses[startName]);
  state.rafId = requestAnimationFrame(tick);

  return {
    setPose,
    getActivePose: () => state.activePose,
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
    },
  };
}
