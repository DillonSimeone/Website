// Shared by the uploader, public demo and Ember portal.
// The horizontal axis is input MAD. The vertical axis is target disk fill.
const SunResponse = (() => {
  const limit = 30000;
  function fill(mad, threshold, peak, ramp) {
    if (mad <= threshold) return 0;
    const x = (mad - threshold) / (peak - threshold);
    if (ramp) return Math.min(1, x);
    const phase = x <= 1 ? x : 1 + (mad - peak) / (limit - peak);
    return .5 - .5 * Math.cos(Math.PI * Math.min(2, phase));
  }

  function follow(current, target, speed, dt) {
    const rate = 1.25 * 2 ** ((speed - 10) / 43);
    return current + (target - current) * (1 - Math.exp(-dt * rate));
  }

  function mount(container, read, change) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:135px;touch-action:none;cursor:ew-resize;background:#0c1121;border-radius:10px';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'slider');
    canvas.setAttribute('aria-label', 'Full disk at MAD');
    canvas.setAttribute('aria-valuemax', limit - 1);
    const caption = document.createElement('p');
    const label = document.createElement('label');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    label.style.cssText = 'display:flex;gap:10px;align-items:center;margin:10px 0';
    label.append(toggle, 'Ramp · hold full above peak');
    container.append(label, canvas, caption);
    const ctx = canvas.getContext('2d');
    const margin = 16;
    let width = 0;
    const x = mad => margin + mad * (width - 2 * margin) / limit;
    function draw() {
      const [threshold, peak, ramp] = read();
      toggle.checked = !!ramp;
      canvas.setAttribute('aria-valuemin', threshold + 1);
      canvas.setAttribute('aria-valuenow', peak);
      caption.textContent = 'Trigger > '+threshold+' MAD · Drag peak · 100% at '+peak+' MAD';
      width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const scale = window.devicePixelRatio || 1;
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const bottom = height - 28;
      ctx.strokeStyle = '#46516a';
      ctx.lineWidth = 1;
      for (let y = 16; y <= bottom; y += (bottom - 16) / 4) {
        ctx.beginPath(); ctx.moveTo(margin, y); ctx.lineTo(width - margin, y); ctx.stroke();
      }
      ctx.strokeStyle = '#ff8ab0';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x(threshold), 15); ctx.lineTo(x(threshold), bottom); ctx.stroke();
      ctx.beginPath();
      for (let mad = 0; mad <= limit; mad += 50)
        ctx.lineTo(x(mad), bottom - (bottom - 16) * fill(mad, threshold, peak, ramp));
      ctx.strokeStyle = '#68efd3';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#ffdb52';
      ctx.beginPath(); ctx.arc(x(peak), 16, 9, 0, Math.PI * 2); ctx.fill();
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('0', margin, height - 8);
      ctx.textAlign = 'center';
      ctx.fillText('15k', width / 2, height - 8);
      ctx.textAlign = 'right';
      ctx.fillText('30k MAD', width - margin, height - 8);
    }
    function update(n, final) {
      change(Math.max(read()[0] + 1, Math.min(limit - 1, n)), +toggle.checked, final);
      draw();
    }
    function drag(event) {
      const rect = canvas.getBoundingClientRect();
      update(Math.round((event.clientX - rect.left - canvas.clientLeft - margin) / (width - 2 * margin) * limit / 50) * 50, false);
    }
    canvas.onpointerdown = event => { canvas.setPointerCapture(event.pointerId); drag(event); };
    canvas.onpointermove = event => { if (canvas.hasPointerCapture(event.pointerId)) drag(event); };
    canvas.onpointerup = canvas.onpointercancel = toggle.onchange = () => update(read()[1], true);
    canvas.onkeydown = event => {
      if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      update(read()[1] + (event.key === 'ArrowLeft' ? -100 : 100), true);
    };
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    draw();
    return draw;
  }
  return { fill, follow, mount };
})();
if (typeof module !== 'undefined') module.exports = SunResponse;
