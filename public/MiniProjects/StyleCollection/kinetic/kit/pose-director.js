/**
 * pose-director.js — Kinetic Kit
 * Spring-damped transitions between named camera/transform poses
 * with subtle organic idle breathing.
 */

export function createPoseDirector({
  poses = {},
  initialPose = null,
  stiffness = 120,
  damping = 18,
  breathing = { amplitude: 0.08, speed: 1.1 },
  onFrame = () => {},
  onPoseChange = () => {},
} = {}) {
  const poseNames = Object.keys(poses);
  const startName = initialPose && poses[initialPose] ? initialPose : poseNames[0];
  if (!startName) {
    throw new Error('createPoseDirector requires at least one named pose.');
  }

  // Collect all numeric channels across all poses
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

  const state = {
    activePose: startName,
    stiffness,
    damping,
    breathAmp: breathing?.amplitude ?? 0.08,
    breathSpeed: breathing?.speed ?? 1.1,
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
    const breathRoll = Math.sin(breathPhase * 0.5) * state.breathAmp * 0.2;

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
    });

    state.rafId = requestAnimationFrame(tick);
  }

  onPoseChange(startName, poses[startName]);
  state.rafId = requestAnimationFrame(tick);

  return {
    setPose,
    getActivePose: () => state.activePose,
    getPoses: () => Object.keys(poses),
    setConfig(partial = {}) {
      if (partial.stiffness !== undefined) state.stiffness = partial.stiffness;
      if (partial.damping !== undefined) state.damping = partial.damping;
      if (partial.breathAmp !== undefined) state.breathAmp = partial.breathAmp;
      if (partial.breathSpeed !== undefined) state.breathSpeed = partial.breathSpeed;
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
    },
  };
}
