/**
 * Shared Demo UI Helper for the Kinetic Tab.
 * Injects:
 *  - Floating top-left "Back to Hub" pill linking to ../../index.html?tab=kinetic
 *  - Compact collapsible bottom-right Playground & Code drawer with live controls
 *    ('range', 'select', 'toggle', 'button') and a copyable "Drop-in Usage" snippet.
 */

export function initKineticDemoUI({
  title = 'Kinetic Demo',
  sourceNote = '',
  controls = [],
  snippet = '',
  onControlChange = () => {},
  collapsedByDefault = false,
} = {}) {
  // Remove previous instance if re-initialized
  document.querySelectorAll('.kui-back-pill, .kui-drawer').forEach((el) => el.remove());

  // 1. Floating top-left Back to Hub pill
  const backLink = document.createElement('a');
  backLink.className = 'kui-back-pill';
  backLink.href = '../../index.html?tab=kinetic';
  backLink.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M19 12H5"></path>
      <path d="M12 19l-7-7 7-7"></path>
    </svg>
    <span>Back to Hub</span>
  `;
  document.body.appendChild(backLink);

  // 2. Collapsible bottom-right Playground & Code drawer
  const drawer = document.createElement('aside');
  drawer.className = 'kui-drawer' + (collapsedByDefault ? ' is-collapsed' : '');
  drawer.setAttribute('aria-label', `${title} playground controls`);

  const header = document.createElement('div');
  header.className = 'kui-drawer-header';
  header.innerHTML = `
    <div class="kui-drawer-title-wrap">
      <div class="kui-drawer-title">
        <span class="kui-drawer-dot" aria-hidden="true"></span>
        <span>${escapeHtml(title)}</span>
      </div>
      ${sourceNote ? `<div class="kui-drawer-note">${escapeHtml(sourceNote)}</div>` : ''}
    </div>
    <button type="button" class="kui-toggle-btn" aria-label="Toggle playground drawer" aria-expanded="${!collapsedByDefault}">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M6 9l6 6 6-6"></path>
      </svg>
    </button>
  `;

  const toggleDrawer = () => {
    const collapsed = drawer.classList.toggle('is-collapsed');
    const btn = header.querySelector('.kui-toggle-btn');
    if (btn) btn.setAttribute('aria-expanded', String(!collapsed));
  };
  header.addEventListener('click', toggleDrawer);

  const body = document.createElement('div');
  body.className = 'kui-drawer-body';

  const controlRefs = new Map();

  if (controls.length > 0) {
    const controlsSection = document.createElement('div');
    const label = document.createElement('div');
    label.className = 'kui-section-label';
    label.textContent = 'Playground Controls';
    controlsSection.appendChild(label);

    const list = document.createElement('div');
    list.className = 'kui-controls';

    for (const ctrl of controls) {
      const row = document.createElement('div');
      row.className = 'kui-control-row';

      if (ctrl.type === 'range') {
        const meta = document.createElement('div');
        meta.className = 'kui-control-meta';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = ctrl.label || ctrl.id;
        const valSpan = document.createElement('span');
        valSpan.className = 'kui-control-val';
        const formatVal = (v) => (ctrl.unit ? `${v}${ctrl.unit}` : String(v));
        valSpan.textContent = formatVal(ctrl.value);
        meta.append(nameSpan, valSpan);

        const input = document.createElement('input');
        input.type = 'range';
        input.className = 'kui-range';
        if (ctrl.min !== undefined) input.min = String(ctrl.min);
        if (ctrl.max !== undefined) input.max = String(ctrl.max);
        if (ctrl.step !== undefined) input.step = String(ctrl.step);
        input.value = String(ctrl.value);

        input.addEventListener('input', () => {
          const num = parseFloat(input.value);
          valSpan.textContent = formatVal(num);
          onControlChange(ctrl.id, num);
        });

        row.append(meta, input);
        controlRefs.set(ctrl.id, {
          setValue: (v) => {
            input.value = String(v);
            valSpan.textContent = formatVal(v);
          },
        });
      } else if (ctrl.type === 'select') {
        const meta = document.createElement('div');
        meta.className = 'kui-control-meta';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = ctrl.label || ctrl.id;
        meta.appendChild(nameSpan);

        const select = document.createElement('select');
        select.className = 'kui-select';
        for (const opt of ctrl.options || []) {
          const option = document.createElement('option');
          if (typeof opt === 'string') {
            option.value = opt;
            option.textContent = opt;
          } else {
            option.value = opt.value;
            option.textContent = opt.label ?? opt.value;
          }
          if (option.value === String(ctrl.value)) option.selected = true;
          select.appendChild(option);
        }

        select.addEventListener('change', () => {
          onControlChange(ctrl.id, select.value);
        });

        row.append(meta, select);
        controlRefs.set(ctrl.id, {
          setValue: (v) => {
            select.value = String(v);
          },
        });
      } else if (ctrl.type === 'toggle') {
        row.classList.add('is-inline');
        const nameSpan = document.createElement('span');
        nameSpan.style.fontSize = '12px';
        nameSpan.textContent = ctrl.label || ctrl.id;

        const switchLabel = document.createElement('label');
        switchLabel.className = 'kui-switch';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = Boolean(ctrl.value);
        const track = document.createElement('span');
        track.className = 'kui-switch-track';
        switchLabel.append(input, track);

        input.addEventListener('change', () => {
          onControlChange(ctrl.id, input.checked);
        });

        row.append(nameSpan, switchLabel);
        controlRefs.set(ctrl.id, {
          setValue: (v) => {
            input.checked = Boolean(v);
          },
        });
      } else if (ctrl.type === 'button') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'kui-btn';
        btn.textContent = ctrl.label || ctrl.id;
        btn.addEventListener('click', () => {
          onControlChange(ctrl.id, true);
        });
        row.appendChild(btn);
        controlRefs.set(ctrl.id, { button: btn });
      }

      list.appendChild(row);
    }

    controlsSection.appendChild(list);
    body.appendChild(controlsSection);
  }

  if (snippet) {
    const codeWrap = document.createElement('div');
    codeWrap.className = 'kui-code-wrap';

    const codeBar = document.createElement('div');
    codeBar.className = 'kui-code-bar';
    const barLabel = document.createElement('span');
    barLabel.textContent = 'Drop-in Usage';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'kui-copy-btn';
    copyBtn.textContent = 'Copy';

    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(snippet);
        copyBtn.textContent = 'Copied!';
        copyBtn.classList.add('is-copied');
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
          copyBtn.classList.remove('is-copied');
        }, 1600);
      } catch {
        // Fallback selection copy
        const ta = document.createElement('textarea');
        ta.value = snippet;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        copyBtn.textContent = 'Copied!';
        copyBtn.classList.add('is-copied');
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
          copyBtn.classList.remove('is-copied');
        }, 1600);
      }
    });

    codeBar.append(barLabel, copyBtn);

    const pre = document.createElement('pre');
    pre.className = 'kui-code-pre';
    const code = document.createElement('code');
    code.textContent = snippet.trim();
    pre.appendChild(code);

    codeWrap.append(codeBar, pre);
    body.appendChild(codeWrap);
  }

  drawer.append(header, body);
  document.body.appendChild(drawer);

  return {
    backLink,
    drawer,
    setControlValue(id, value) {
      controlRefs.get(id)?.setValue?.(value);
    },
    setCollapsed(collapsed) {
      drawer.classList.toggle('is-collapsed', Boolean(collapsed));
    },
    destroy() {
      backLink.remove();
      drawer.remove();
    },
  };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
