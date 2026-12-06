/**
 * ambient-telemetry.js - Kinetic Kit
 * Drag-to-look 3D-projected spatial particle world with pointer parallax,
 * interactive constellation pulses, optional Web Audio generative drone,
 * and live frame/physics telemetry callbacks.
 */

export function createAmbientTelemetry({
  canvas,
  nodeCount = 120,
  driftSpeed = 0.25,
  damping = 0.08,
  connectionDist = 140,
  parallaxStrength = 0.22,
  onTelemetry = () => {},
} = {}) {
  if (!canvas) throw new Error('createAmbientTelemetry requires a canvas element.');
  const ctx = canvas.getContext('2d');

  const cfg = {
    nodeCount,
    driftSpeed,
    damping,
    connectionDist,
    parallaxStrength,
  };

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  // Camera orbital look state
  const cam = {
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    velYaw: 0,
    velPitch: 0,
    parallaxX: 0,
    parallaxY: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };

  let pointerX = -9999;
  let pointerY = -9999;
  let nodes = [];
  let pulses = [];
  let rafId = null;
  let destroyed = false;

  // Frame telemetry
  let lastFrame = performance.now();
  let fpsSmooth = 60;
  let frameMsSmooth = 16.6;
  const frameHistory = new Array(48).fill(16.6);
  let frameCounter = 0;

  // Optional Web Audio generative drone
  let audioCtx = null;
  let masterGain = null;
  let filterNode = null;
  let audioActive = false;

  function buildNodes(count) {
    nodes = [];
    for (let i = 0; i < count; i++) {
      // Distribute inside a 3D spherical shell
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 180 + Math.random() * 420;
      nodes.push({
        x: r * Math.sin(phi) * Math.cos(theta),
        y: r * Math.sin(phi) * Math.sin(theta),
        z: r * Math.cos(phi),
        vx: (Math.random() - 0.5) * 14,
        vy: (Math.random() - 0.5) * 14,
        vz: (Math.random() - 0.5) * 14,
        size: 1.4 + Math.random() * 2.4,
        hue: 192 + Math.random() * 92,
        energy: 0,
      });
    }
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function toggleAudio(enable) {
    const nextState = enable !== undefined ? Boolean(enable) : !audioActive;
    if (nextState === audioActive) return audioActive;

    if (nextState) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return false;
      if (!audioCtx) {
        audioCtx = new AudioCtor();
        masterGain = audioCtx.createGain();
        masterGain.gain.value = 0.0001;

        filterNode = audioCtx.createBiquadFilter();
        filterNode.type = 'lowpass';
        filterNode.frequency.value = 420;
        filterNode.Q.value = 2.4;

        filterNode.connect(masterGain);
        masterGain.connect(audioCtx.destination);

        const freqs = [55.0, 82.41, 110.0, 164.81];
        freqs.forEach((f, i) => {
          const osc = audioCtx.createOscillator();
          osc.type = i % 2 === 0 ? 'sine' : 'triangle';
          osc.frequency.value = f;
          osc.detune.value = (i - 1.5) * 7;
          const g = audioCtx.createGain();
          g.gain.value = 0.06 / (i * 0.4 + 1);
          osc.connect(g);
          g.connect(filterNode);
          osc.start();
        });
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      masterGain.gain.setTargetAtTime(0.32, audioCtx.currentTime, 0.35);
      audioActive = true;
    } else if (audioCtx && masterGain) {
      masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.25);
      audioActive = false;
    }
    return audioActive;
  }

  function triggerChime(freq = 330) {
    if (!audioActive || !audioCtx || !masterGain) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + 0.35);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.65);
  }

  function onPointerDown(e) {
    if (e.target.closest && (e.target.closest('.kui-drawer') || e.target.closest('.kui-back-pill') || e.target.closest('.telemetry-strip'))) {
      return;
    }
    cam.dragging = true;
    cam.lastX = e.clientX;
    cam.lastY = e.clientY;
    canvas.style.cursor = 'grabbing';
  }

  function onPointerMove(e) {
    pointerX = e.clientX;
    pointerY = e.clientY;
    const nx = (e.clientX / Math.max(1, width)) * 2 - 1;
    const ny = (e.clientY / Math.max(1, height)) * 2 - 1;
    cam.parallaxX = nx * cfg.parallaxStrength;
    cam.parallaxY = ny * cfg.parallaxStrength;

    if (cam.dragging) {
      const dx = e.clientX - cam.lastX;
      const dy = e.clientY - cam.lastY;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
      cam.velYaw = dx * 0.0042;
      cam.velPitch = dy * 0.0036;
      cam.targetYaw += cam.velYaw;
      cam.targetPitch = Math.max(-1.2, Math.min(1.2, cam.targetPitch + cam.velPitch));
    }
  }

  function onPointerUp(e) {
    if (!cam.dragging) return;
    cam.dragging = false;
    canvas.style.cursor = 'grab';

    // If barely dragged, emit an interactive pulse at pointer
    if (Math.hypot(cam.velYaw, cam.velPitch) < 0.004) {
      pulses.push({ x: e.clientX, y: e.clientY, r: 8, alpha: 0.9 });
      triggerChime(260 + Math.random() * 240);
    }
  }

  function tick(now) {
    if (destroyed) return;
    const rawDt = now - lastFrame;
    lastFrame = now;
    const dt = Math.min(0.05, Math.max(0.004, rawDt / 1000));

    // Telemetry smoothing
    frameMsSmooth += (rawDt - frameMsSmooth) * 0.14;
    const instFps = rawDt > 0 ? 1000 / rawDt : 60;
    fpsSmooth += (instFps - fpsSmooth) * 0.12;
    frameHistory.push(Math.min(50, rawDt));
    if (frameHistory.length > 48) frameHistory.shift();

    // Apply orbital inertia when not dragging
    if (!cam.dragging) {
      cam.velYaw *= 0.93;
      cam.velPitch *= 0.93;
      cam.targetYaw += cam.velYaw + cfg.driftSpeed * 0.0018;
      cam.targetPitch = Math.max(-1.2, Math.min(1.2, cam.targetPitch + cam.velPitch));
    }

    cam.yaw += (cam.targetYaw + cam.parallaxX - cam.yaw) * cfg.damping;
    cam.pitch += (cam.targetPitch + cam.parallaxY - cam.pitch) * cfg.damping;

    // Modulate audio filter with camera speed
    const angSpeed = Math.hypot(cam.velYaw, cam.velPitch);
    if (audioActive && filterNode && audioCtx) {
      const targetFreq = 320 + Math.min(1400, angSpeed * 18000) + Math.abs(cam.pitch) * 260;
      filterNode.frequency.setTargetAtTime(targetFreq, audioCtx.currentTime, 0.12);
    }

    // Clear with subtle deep space radial gradient
    const bgGrad = ctx.createRadialGradient(width * 0.5, height * 0.5, 40, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
    bgGrad.addColorStop(0, '#0d152a');
    bgGrad.addColorStop(1, '#050811');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const cosY = Math.cos(cam.yaw);
    const sinY = Math.sin(cam.yaw);
    const cosX = Math.cos(cam.pitch);
    const sinX = Math.sin(cam.pitch);
    const fov = Math.min(width, height) * 0.85;
    const cx = width * 0.5;
    const cy = height * 0.5;

    const projected = [];

    for (const n of nodes) {
      // Gentle drift inside bounding sphere
      n.x += n.vx * dt * cfg.driftSpeed;
      n.y += n.vy * dt * cfg.driftSpeed;
      n.z += n.vz * dt * cfg.driftSpeed;
      const rSq = n.x * n.x + n.y * n.y + n.z * n.z;
      if (rSq > 620 * 620) {
        n.vx *= -1;
        n.vy *= -1;
        n.vz *= -1;
      }

      // Rotate by camera yaw & pitch
      const rx = n.x * cosY - n.z * sinY;
      const rz1 = n.x * sinY + n.z * cosY;
      const ry = n.y * cosX - rz1 * sinX;
      const rz = n.y * sinX + rz1 * cosX + 680;

      if (rz < 40) continue;
      const scale = fov / rz;
      const sx = cx + rx * scale;
      const sy = cy + ry * scale;

      // Pointer proximity energy
      const pDist = Math.hypot(sx - pointerX, sy - pointerY);
      const targetEnergy = pDist < 130 ? 1 - pDist / 130 : 0;
      n.energy += (targetEnergy - n.energy) * 0.16;

      projected.push({ sx, sy, rz, scale, node: n });
    }

    // Draw constellation links
    const maxD = cfg.connectionDist;
    const maxDSq = maxD * maxD;
    ctx.lineWidth = 1;
    for (let i = 0; i < projected.length; i++) {
      const a = projected[i];
      for (let j = i + 1; j < projected.length; j++) {
        const b = projected[j];
        const dx = a.sx - b.sx;
        const dy = a.sy - b.sy;
        const dSq = dx * dx + dy * dy;
        if (dSq < maxDSq) {
          const alpha = (1 - Math.sqrt(dSq) / maxD) * 0.28 * Math.min(1, a.scale * 1.15);
          const boost = Math.max(a.node.energy, b.node.energy) * 0.45;
          ctx.strokeStyle = `rgba(56, 189, 248, ${(alpha + boost).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
      }
    }

    // Draw 3D-projected nodes
    for (const p of projected) {
      const radius = Math.max(1, p.node.size * p.scale * (1 + p.node.energy * 0.85));
      const alpha = Math.min(1, 0.35 + p.scale * 0.65);
      ctx.fillStyle = `hsla(${p.node.hue.toFixed(0)}, 88%, ${(64 + p.node.energy * 26).toFixed(0)}%, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw interactive click pulses
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      p.r += 240 * dt;
      p.alpha -= 1.25 * dt;
      if (p.alpha <= 0) {
        pulses.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(125, 211, 252, ${p.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    frameCounter += 1;
    if (frameCounter % 3 === 0) {
      onTelemetry({
        fps: fpsSmooth,
        frameMs: frameMsSmooth,
        history: frameHistory,
        visibleNodes: projected.length,
        totalNodes: nodes.length,
        yawDeg: ((cam.yaw * 180) / Math.PI) % 360,
        pitchDeg: (cam.pitch * 180) / Math.PI,
        angSpeed,
        audioActive,
      });
    }

    rafId = requestAnimationFrame(tick);
  }

  buildNodes(cfg.nodeCount);
  resize();
  canvas.style.cursor = 'grab';
  window.addEventListener('resize', resize);
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  rafId = requestAnimationFrame(tick);

  return {
    toggleAudio,
    isAudioActive: () => audioActive,
    pulseCenter() {
      pulses.push({ x: width * 0.5, y: height * 0.5, r: 10, alpha: 0.95 });
      triggerChime(329.63);
    },
    setConfig(partial = {}) {
      if (partial.nodeCount !== undefined && partial.nodeCount !== cfg.nodeCount) {
        cfg.nodeCount = partial.nodeCount;
        buildNodes(cfg.nodeCount);
      }
      if (partial.driftSpeed !== undefined) cfg.driftSpeed = partial.driftSpeed;
      if (partial.damping !== undefined) cfg.damping = partial.damping;
      if (partial.connectionDist !== undefined) cfg.connectionDist = partial.connectionDist;
      if (partial.parallaxStrength !== undefined) cfg.parallaxStrength = partial.parallaxStrength;
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (audioCtx) audioCtx.close().catch(() => {});
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    },
  };
}
