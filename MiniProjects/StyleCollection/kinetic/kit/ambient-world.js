/**
 * ambient-world.js — Kinetic Kit
 * Damped pointer drag-to-look parallax canvas, drifting ambient entities,
 * and optional toggleable generative Web Audio drone.
 */

export function createAmbientWorld({
  canvas,
  entityCount = 64,
  dragSensitivity = 1.0,
  damping = 0.08,
  audioEnabled = false,
  palette = ['#7dd3fc', '#c084fc', '#fde68a', '#5eead4'],
  onLookChange = () => {},
} = {}) {
  if (!canvas) {
    throw new Error('createAmbientWorld requires a canvas element.');
  }

  const ctx = canvas.getContext('2d');
  const state = {
    entityCount,
    dragSensitivity,
    damping,
    audioEnabled: Boolean(audioEnabled),
    dragging: false,
    lastPointerX: 0,
    lastPointerY: 0,
    targetLookX: 0,
    targetLookY: 0,
    lookX: 0,
    lookY: 0,
    width: 1,
    height: 1,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    rafId: null,
    destroyed: false,
    time: 0,
    entities: [],
  };

  // Optional Web Audio generative drone
  let audioCtx = null;
  let masterGain = null;
  let filterNode = null;
  let oscs = [];

  function initAudio() {
    if (audioCtx) return;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    audioCtx = new AudioCtor();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.0001;

    filterNode = audioCtx.createBiquadFilter();
    filterNode.type = 'lowpass';
    filterNode.frequency.value = 340;
    filterNode.Q.value = 2.2;

    const freqs = [110, 164.81, 220, 277.18];
    oscs = freqs.map((f, i) => {
      const osc = audioCtx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = f;
      const g = audioCtx.createGain();
      g.gain.value = 0.06 / (i + 1);
      osc.connect(g);
      g.connect(filterNode);
      osc.start();
      return osc;
    });

    filterNode.connect(masterGain);
    masterGain.connect(audioCtx.destination);
  }

  function setAudioEnabled(enabled) {
    state.audioEnabled = Boolean(enabled);
    if (state.audioEnabled) {
      initAudio();
      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      if (masterGain && audioCtx) {
        masterGain.gain.setTargetAtTime(0.35, audioCtx.currentTime, 0.35);
      }
    } else if (masterGain && audioCtx) {
      masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.25);
    }
  }

  function spawnEntities(count) {
    state.entities = [];
    for (let i = 0; i < count; i++) {
      const depth = 0.25 + Math.random() * 0.95;
      state.entities.push({
        x: Math.random(),
        y: Math.random(),
        depth,
        radius: 1.5 + depth * 3.8,
        vx: (Math.random() - 0.5) * 0.00035 * depth,
        vy: -0.00015 - Math.random() * 0.0004 * depth,
        phase: Math.random() * Math.PI * 2,
        color: palette[i % palette.length],
      });
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    state.width = Math.max(1, rect.width);
    state.height = Math.max(1, rect.height);
    canvas.width = Math.round(state.width * state.dpr);
    canvas.height = Math.round(state.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  }

  function onPointerDown(e) {
    if (e.target && e.target.closest && e.target.closest('.kui-drawer')) return;
    state.dragging = true;
    state.lastPointerX = e.clientX;
    state.lastPointerY = e.clientY;
    canvas.style.cursor = 'grabbing';
  }

  function onPointerMove(e) {
    if (!state.dragging) return;
    const dx = (e.clientX - state.lastPointerX) / Math.max(1, state.width);
    const dy = (e.clientY - state.lastPointerY) / Math.max(1, state.height);
    state.lastPointerX = e.clientX;
    state.lastPointerY = e.clientY;
    state.targetLookX = clamp(state.targetLookX + dx * 2.2 * state.dragSensitivity, -1, 1);
    state.targetLookY = clamp(state.targetLookY + dy * 2.2 * state.dragSensitivity, -1, 1);
  }

  function onPointerUp() {
    state.dragging = false;
    canvas.style.cursor = 'grab';
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function draw() {
    if (state.destroyed) return;
    state.time += 0.016;
    state.lookX += (state.targetLookX - state.lookX) * state.damping;
    state.lookY += (state.targetLookY - state.lookY) * state.damping;

    // Modulate filter cutoff gently with look angle
    if (filterNode && audioCtx && state.audioEnabled) {
      const targetFreq = 260 + Math.abs(state.lookX) * 420 + (state.lookY + 1) * 140;
      filterNode.frequency.setTargetAtTime(targetFreq, audioCtx.currentTime, 0.15);
    }

    onLookChange({ x: state.lookX, y: state.lookY });

    const w = state.width;
    const h = state.height;

    // Deep nocturnal gradient sky
    const grad = ctx.createRadialGradient(
      w * (0.5 - state.lookX * 0.18),
      h * (0.42 - state.lookY * 0.18),
      20,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.85
    );
    grad.addColorStop(0, '#131d36');
    grad.addColorStop(0.55, '#090e1c');
    grad.addColorStop(1, '#04060d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle parallax horizon rings
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.07)';
    ctx.lineWidth = 1;
    for (let r = 1; r <= 4; r++) {
      const rx = w * 0.5 - state.lookX * r * 28;
      const ry = h * 0.52 - state.lookY * r * 22;
      ctx.beginPath();
      ctx.ellipse(rx, ry, r * 140, r * 54, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Drifting ambient entities with depth-scaled parallax
    for (const ent of state.entities) {
      ent.x = (ent.x + ent.vx + 1) % 1;
      ent.y = (ent.y + ent.vy + 1) % 1;

      const px = ((ent.x * w - state.lookX * ent.depth * 180) % w + w) % w;
      const py = ((ent.y * h - state.lookY * ent.depth * 130) % h + h) % h;
      const pulse = 0.65 + 0.35 * Math.sin(state.time * 1.8 + ent.phase);

      ctx.save();
      ctx.globalAlpha = (0.25 + ent.depth * 0.6) * pulse;
      ctx.fillStyle = ent.color;
      ctx.shadowColor = ent.color;
      ctx.shadowBlur = 14 * ent.depth;
      ctx.beginPath();
      ctx.arc(px, py, ent.radius * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    state.rafId = requestAnimationFrame(draw);
  }

  canvas.style.cursor = 'grab';
  resize();
  spawnEntities(state.entityCount);

  window.addEventListener('resize', resize);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

  if (state.audioEnabled) setAudioEnabled(true);
  state.rafId = requestAnimationFrame(draw);

  return {
    setAudioEnabled,
    recenter() {
      state.targetLookX = 0;
      state.targetLookY = 0;
    },
    setConfig(partial = {}) {
      if (partial.entityCount !== undefined && partial.entityCount !== state.entityCount) {
        state.entityCount = Math.max(8, Math.round(partial.entityCount));
        spawnEntities(state.entityCount);
      }
      if (partial.dragSensitivity !== undefined) state.dragSensitivity = partial.dragSensitivity;
      if (partial.damping !== undefined) state.damping = partial.damping;
      if (partial.audioEnabled !== undefined) setAudioEnabled(partial.audioEnabled);
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      if (audioCtx) {
        oscs.forEach((o) => {
          try {
            o.stop();
          } catch {}
        });
        audioCtx.close().catch(() => {});
      }
    },
  };
}
