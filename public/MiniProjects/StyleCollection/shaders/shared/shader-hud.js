/**
 * Shared floating Shader Inspector HUD + Back-to-Hub pill.
 * Usage:
 *   import { initShaderHud } from '../shared/shader-hud.js';
 *   initShaderHud({ title, badge, cssLimitNote, fragmentSource, uniforms, onUniformChange, onToggleFallback });
 */

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatValue(val, step) {
  const s = String(step ?? 0.01);
  const decimals = s.includes('.') ? s.split('.')[1].length : 0;
  return Number(val).toFixed(Math.min(decimals, 3));
}

export function initShaderHud({
  title = 'WebGL Shader',
  badge = 'GLSL',
  cssLimitNote = 'CSS cannot execute per-pixel fragment math on the GPU.',
  fragmentSource = '',
  uniforms = [],
  onUniformChange = () => {},
  onToggleFallback = () => {},
} = {}) {
  // Remove previous HUD if re-initialized
  document.querySelectorAll('.shud-back-pill, .shud-root').forEach((el) => el.remove());

  // 1. Floating top-left Back-to-Hub pill
  const backLink = document.createElement('a');
  backLink.className = 'shud-back-pill';
  backLink.href = '../../index.html?tab=shader';
  backLink.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M19 12H5"></path>
      <path d="M12 19l-7-7 7-7"></path>
    </svg>
    <span>Shader Hub</span>
  `;
  document.body.appendChild(backLink);

  // 2. Collapsible bottom-right Shader Inspector HUD
  const root = document.createElement('aside');
  root.className = 'shud-root';
  root.setAttribute('aria-label', 'Shader Inspector');

  const controlsHtml = uniforms
    .map((u) => {
      const step = u.step ?? 0.01;
      const val = u.value ?? u.min ?? 0;
      return `
        <label class="shud-slider-row">
          <span class="shud-slider-meta">
            <span class="shud-slider-label">${escapeHtml(u.label)}</span>
            <span class="shud-slider-val" data-val-for="${escapeHtml(u.key)}">${formatValue(val, step)}</span>
          </span>
          <input
            class="shud-range"
            type="range"
            data-key="${escapeHtml(u.key)}"
            data-step="${escapeHtml(step)}"
            min="${u.min}"
            max="${u.max}"
            step="${step}"
            value="${val}"
          />
        </label>
      `;
    })
    .join('');

  root.innerHTML = `
    <div class="shud-header" role="button" tabindex="0" aria-expanded="true">
      <div class="shud-title-wrap">
        <span class="shud-dot" aria-hidden="true"></span>
        <span class="shud-title">${escapeHtml(title)}</span>
        <span class="shud-badge">${escapeHtml(badge)}</span>
      </div>
      <button type="button" class="shud-collapse-btn" aria-label="Toggle inspector">▾</button>
    </div>
    <div class="shud-body">
      <div class="shud-controls">${controlsHtml}</div>
      <div class="shud-actions">
        <button type="button" class="shud-btn" data-action="fallback">Mode: WebGL</button>
        <button type="button" class="shud-btn" data-action="glsl">Inspect GLSL</button>
      </div>
      <div class="shud-note"><strong>Why WebGL?</strong> ${escapeHtml(cssLimitNote)}</div>
      <div class="shud-code-drawer" data-drawer="glsl">
        <div class="shud-code-bar">
          <span>Fragment Shader (GLSL)</span>
          <button type="button" class="shud-copy-btn" data-action="copy">Copy GLSL</button>
        </div>
        <pre class="shud-pre"><code>${escapeHtml(fragmentSource.trim())}</code></pre>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  const header = root.querySelector('.shud-header');
  const fallbackBtn = root.querySelector('[data-action="fallback"]');
  const glslBtn = root.querySelector('[data-action="glsl"]');
  const drawer = root.querySelector('[data-drawer="glsl"]');
  const copyBtn = root.querySelector('[data-action="copy"]');

  let isFallback = false;

  const toggleCollapse = () => {
    const collapsed = root.classList.toggle('is-collapsed');
    header.setAttribute('aria-expanded', String(!collapsed));
  };

  header.addEventListener('click', toggleCollapse);
  header.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleCollapse();
    }
  });

  root.querySelectorAll('.shud-range').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.key;
      const step = input.dataset.step;
      const num = parseFloat(input.value);
      const valEl = root.querySelector(`[data-val-for="${CSS.escape(key)}"]`);
      if (valEl) valEl.textContent = formatValue(num, step);
      onUniformChange(key, num);
    });
  });

  fallbackBtn.addEventListener('click', () => {
    isFallback = !isFallback;
    document.body.classList.toggle('css-fallback', isFallback);
    root.classList.toggle('is-fallback', isFallback);
    fallbackBtn.classList.toggle('is-fallback-active', isFallback);
    fallbackBtn.textContent = isFallback ? 'Mode: CSS Fallback' : 'Mode: WebGL';
    onToggleFallback(isFallback);
  });

  glslBtn.addEventListener('click', () => {
    const open = drawer.classList.toggle('is-open');
    glslBtn.classList.toggle('is-active', open);
    glslBtn.textContent = open ? 'Hide GLSL' : 'Inspect GLSL';
  });

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(fragmentSource.trim());
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = 'Copy GLSL';
      }, 1400);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = fragmentSource.trim();
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = 'Copy GLSL';
      }, 1400);
    }
  });

  return {
    setFallback(flag) {
      if (flag !== isFallback) fallbackBtn.click();
    },
    setCollapsed(flag) {
      root.classList.toggle('is-collapsed', Boolean(flag));
      header.setAttribute('aria-expanded', String(!flag));
    },
  };
}

if (typeof window !== 'undefined') {
  window.initShaderHud = initShaderHud;
}
