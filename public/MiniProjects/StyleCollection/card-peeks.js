// Live Card Peeks for Shader (S-01..S-50) and Kinetic (K-01..K-50) Hub Cards.
// Uses lazy IntersectionObserver rendering + hover-only 60fps animation so 100 cards cost near-zero idle GPU.

export function initCardPeeks() {
  initShaderCardPeeks();
  initKineticCardPeeks();
}

function initShaderCardPeeks() {
  const shaderCards = document.querySelectorAll('[data-panel="shader"] a.hub-card[data-peek]');
  if (!shaderCards.length) return;

  const activeLoops = new Map();

  function drawShaderPeek(canvas, mode, t, mx, my) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle dark base
    ctx.fillStyle = '#090d18';
    ctx.fillRect(0, 0, w, h);

    const cx = w * mx;
    const cy = h * my;

    switch (mode) {
      case 'atlas':
      case 'xray':
      case 'circuit': {
        ctx.strokeStyle = mode === 'circuit' ? 'rgba(52,211,153,0.45)' : 'rgba(56,189,248,0.4)';
        ctx.lineWidth = 1;
        for (let x = (t * 18) % 24; x < w; x += 24) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
        }
        for (let y = 12; y < h; y += 20) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
        const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 85);
        g.addColorStop(0, mode === 'circuit' ? 'rgba(52,211,153,0.55)' : 'rgba(56,189,248,0.55)');
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        break;
      }
      case 'glass':
      case 'crystal':
      case 'ice':
      case 'prism':
      case 'loupe': {
        const hueShift = (t * 40) % 360;
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, `hsla(${(195 + hueShift) % 360}, 85%, 55%, 0.45)`);
        g.addColorStop(0.5, `hsla(${(265 + hueShift) % 360}, 85%, 60%, 0.35)`);
        g.addColorStop(1, `hsla(${(320 + hueShift) % 360}, 85%, 60%, 0.4)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        // Faceted refraction lines
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 7; i++) {
          const a = i * 0.9 + t * 0.3;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * 140, cy + Math.sin(a) * 90);
          ctx.stroke();
        }
        break;
      }
      case 'metaball':
      case 'liquid':
      case 'bubble':
      case 'caustics': {
        for (let i = 0; i < 5; i++) {
          const bx = w * (0.2 + 0.16 * i) + Math.sin(t * 1.4 + i * 1.7) * 26;
          const by = h * 0.5 + Math.cos(t * 1.1 + i * 2.1) * 24;
          const r = 24 + Math.sin(t * 2 + i) * 7;
          const g = ctx.createRadialGradient(bx - 5, by - 5, 2, bx, by, r);
          g.addColorStop(0, mode === 'bubble' ? 'rgba(244,114,182,0.85)' : 'rgba(56,189,248,0.85)');
          g.addColorStop(0.6, 'rgba(129,140,248,0.45)');
          g.addColorStop(1, 'transparent');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(bx, by, r, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'material':
      case 'foil':
      case 'flesh':
      case 'sand':
      case 'wind': {
        const g = ctx.createLinearGradient(cx - 120, cy - 60, cx + 120, cy + 60);
        if (mode === 'flesh') {
          g.addColorStop(0, '#5a2621'); g.addColorStop(0.5, '#d98f7c'); g.addColorStop(1, '#7a332b');
        } else if (mode === 'sand') {
          g.addColorStop(0, '#452b16'); g.addColorStop(0.5, '#d69e5c'); g.addColorStop(1, '#5e3c1e');
        } else if (mode === 'wind') {
          g.addColorStop(0, '#122b44'); g.addColorStop(0.5, '#5cc8e6'); g.addColorStop(1, '#1c3e5e');
        } else {
          g.addColorStop(0, '#1e293b'); g.addColorStop(0.45, '#94a3b8'); g.addColorStop(0.55, '#38bdf8'); g.addColorStop(1, '#1e1b4b');
        }
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        for (let y = 0; y < h; y += 9) {
          ctx.beginPath();
          for (let x = 0; x <= w; x += 16) {
            const dy = Math.sin(x * 0.04 + t * 2.4 + y * 0.12) * 4;
            if (x === 0) ctx.moveTo(x, y + dy);
            else ctx.lineTo(x, y + dy);
          }
          ctx.stroke();
        }
        break;
      }
      case 'raymarch':
      case 'sonar':
      case 'hyperbolic':
      case 'kaleido': {
        ctx.strokeStyle = mode === 'sonar' ? 'rgba(52,211,153,0.65)' : 'rgba(168,85,247,0.65)';
        ctx.lineWidth = 1.4;
        for (let i = 0; i < 8; i++) {
          const p = ((i / 8) + t * 0.25) % 1;
          const rx = p * w * 0.65;
          const ry = p * h * 0.72;
          ctx.globalAlpha = 1 - p;
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(2, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        break;
      }
      case 'shatter':
      case 'kintsugi':
      case 'stained':
      case 'lava': {
        const seamCol = mode === 'kintsugi' ? '#f5c249' : mode === 'lava' ? '#ff5e1a' : '#67e8f9';
        ctx.strokeStyle = seamCol;
        ctx.lineWidth = 1.5;
        const pts = [
          [cx, cy],
          [w * 0.15, h * 0.2], [w * 0.85, h * 0.18],
          [w * 0.22, h * 0.85], [w * 0.78, h * 0.82],
          [w * 0.52, h * 0.08], [w * 0.48, h * 0.94]
        ];
        pts.slice(1).forEach(([px, py], i) => {
          const jitter = Math.sin(t * 2 + i * 2) * 4;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo((cx + px) * 0.5 + jitter, (cy + py) * 0.5 - jitter);
          ctx.lineTo(px, py);
          ctx.stroke();
        });
        break;
      }
      case 'thermal':
      case 'aurora':
      case 'nebula':
      case 'radiance':
      case 'volumetric': {
        const g1 = ctx.createRadialGradient(cx, cy, 4, cx, cy, 110);
        if (mode === 'thermal') {
          g1.addColorStop(0, '#fef08a'); g1.addColorStop(0.35, '#f97316'); g1.addColorStop(0.7, '#7e22ce'); g1.addColorStop(1, '#0b0820');
        } else if (mode === 'aurora') {
          g1.addColorStop(0, '#34d399'); g1.addColorStop(0.45, '#38bdf8'); g1.addColorStop(0.8, '#6366f1'); g1.addColorStop(1, '#070a14');
        } else {
          g1.addColorStop(0, '#f472b6'); g1.addColorStop(0.45, '#818cf8'); g1.addColorStop(1, '#070a14');
        }
        ctx.fillStyle = g1;
        ctx.fillRect(0, 0, w, h);
        break;
      }
      default: {
        // Particles / Automata / Fluid / Glitch / Topo / Engraving
        for (let i = 0; i < 28; i++) {
          const px = ((i * 37 + t * 28 * (1 + (i % 3) * 0.3)) % w);
          const py = h * 0.5 + Math.sin(i * 1.3 + t * 2.2) * (h * 0.38);
          ctx.fillStyle = i % 2 === 0 ? 'rgba(56,189,248,0.75)' : 'rgba(168,85,247,0.7)';
          ctx.fillRect(px, py, 3, 3);
        }
      }
    }
  }

  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const card = entry.target;
      const canvas = card.querySelector('.shader-peek-canvas');
      if (canvas && !canvas.dataset.drawn) {
        canvas.dataset.drawn = '1';
        drawShaderPeek(canvas, card.dataset.peek, 0.8, 0.55, 0.45);
      }
    });
  }, { rootMargin: '120px' });

  shaderCards.forEach((card) => {
    const canvas = document.createElement('canvas');
    canvas.className = 'shader-peek-canvas';
    canvas.width = 240;
    canvas.height = 110;
    canvas.setAttribute('aria-hidden', 'true');
    card.insertBefore(canvas, card.firstChild);
    io.observe(card);

    let mx = 0.55;
    let my = 0.45;

    card.addEventListener('pointerenter', () => {
      if (activeLoops.has(card)) return;
      const start = performance.now();
      const loop = (now) => {
        if (!activeLoops.has(card)) return;
        drawShaderPeek(canvas, card.dataset.peek, (now - start) * 0.001 + 0.8, mx, my);
        activeLoops.set(card, requestAnimationFrame(loop));
      };
      activeLoops.set(card, requestAnimationFrame(loop));
    });

    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      mx = Math.max(0.05, Math.min(0.95, (e.clientX - r.left) / Math.max(1, r.width)));
      my = Math.max(0.05, Math.min(0.95, (e.clientY - r.top) / Math.max(1, r.height)));
    });

    card.addEventListener('pointerleave', () => {
      const raf = activeLoops.get(card);
      if (raf) cancelAnimationFrame(raf);
      activeLoops.delete(card);
    });
  });
}

function initKineticCardPeeks() {
  const kineticCards = document.querySelectorAll('[data-panel="kinetic"] a.hub-card[data-kpeek]');
  if (!kineticCards.length) return;

  kineticCards.forEach((card) => {
    const mode = card.dataset.kpeek;
    const indicator = document.createElement('div');
    indicator.className = 'k-peek-strip';
    indicator.setAttribute('aria-hidden', 'true');
    indicator.innerHTML = '<span></span><span></span><span></span><span></span>';
    card.appendChild(indicator);

    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      const nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
      const ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;

      if (mode === 'tilt' || mode === 'stage' || mode === 'fold' || mode === 'prism') {
        card.style.transform = `perspective(700px) rotateX(${(-ny * 12).toFixed(2)}deg) rotateY(${(nx * 14).toFixed(2)}deg) translateY(-4px)`;
      } else if (mode === 'magnetic' || mode === 'tether' || mode === 'gravity') {
        card.style.transform = `translate3d(${(nx * 14).toFixed(1)}px, ${(ny * 10 - 4).toFixed(1)}px, 0)`;
      } else if (mode === 'skew' || mode === 'marquee' || mode === 'wave') {
        card.style.transform = `translateY(-4px) skewX(${(nx * 8).toFixed(2)}deg)`;
      } else if (mode === 'pendulum' || mode === 'deck' || mode === 'dial') {
        card.style.transform = `translateY(-4px) rotate(${(nx * 5).toFixed(2)}deg)`;
      } else {
        card.style.transform = `translateY(-6px) scale(1.015)`;
      }
      card.style.setProperty('--kx', `${((nx + 0.5) * 100).toFixed(1)}%`);
      card.style.setProperty('--ky', `${((ny + 0.5) * 100).toFixed(1)}%`);
    });

    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
    });
  });
}
