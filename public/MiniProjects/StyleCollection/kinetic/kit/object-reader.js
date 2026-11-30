/**
 * object-reader.js — Kinetic Kit
 * Smooth spatial focus transition from clicking an in-world card or tome
 * into a crisp, readable overlay modal — closing cleanly on Escape or backdrop click.
 */

export function createObjectReader({
  root = document.body,
  selector = '[data-readable]',
  transitionMs = 380,
  onOpen = () => {},
  onClose = () => {},
} = {}) {
  const state = {
    transitionMs,
    isOpen: false,
    activeSource: null,
    destroyed: false,
  };

  const backdrop = document.createElement('div');
  backdrop.className = 'k-reader-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <article class="k-reader-sheet" role="dialog" aria-modal="true" aria-labelledby="k-reader-title">
      <header class="k-reader-header">
        <div>
          <div class="k-reader-kicker"></div>
          <h2 id="k-reader-title" class="k-reader-title"></h2>
        </div>
        <button type="button" class="k-reader-close" aria-label="Close reader">ESC ✕</button>
      </header>
      <div class="k-reader-body"></div>
      <footer class="k-reader-footer">
        <span class="k-reader-meta"></span>
        <span class="k-reader-hint">Press Esc or click outside to return</span>
      </footer>
    </article>
  `;

  const sheet = backdrop.querySelector('.k-reader-sheet');
  const kickerEl = backdrop.querySelector('.k-reader-kicker');
  const titleEl = backdrop.querySelector('.k-reader-title');
  const bodyEl = backdrop.querySelector('.k-reader-body');
  const metaEl = backdrop.querySelector('.k-reader-meta');
  const closeBtn = backdrop.querySelector('.k-reader-close');

  document.body.appendChild(backdrop);

  function open(sourceEl, payload = null) {
    if (state.destroyed) return;
    const data = payload || {
      kicker: sourceEl?.dataset?.readerKicker || 'ARCHIVE ITEM',
      title: sourceEl?.dataset?.readerTitle || sourceEl?.textContent?.trim() || 'Untitled',
      body: sourceEl?.dataset?.readerBody || '',
      meta: sourceEl?.dataset?.readerMeta || '',
    };

    state.activeSource = sourceEl || null;
    state.isOpen = true;

    kickerEl.textContent = data.kicker || '';
    titleEl.textContent = data.title || '';
    bodyEl.innerHTML = data.html || escapeParagraphs(data.body || '');
    metaEl.textContent = data.meta || '';

    backdrop.style.setProperty('--k-reader-ms', `${state.transitionMs}ms`);
    backdrop.setAttribute('aria-hidden', 'false');
    backdrop.classList.add('is-open');

    // FLIP-style spatial origin offset from clicked in-world object
    if (sourceEl && sourceEl.getBoundingClientRect) {
      const srcRect = sourceEl.getBoundingClientRect();
      const sheetRect = sheet.getBoundingClientRect();
      const dx = srcRect.left + srcRect.width / 2 - (sheetRect.left + sheetRect.width / 2);
      const dy = srcRect.top + srcRect.height / 2 - (sheetRect.top + sheetRect.height / 2);
      const sx = Math.max(0.25, Math.min(1, srcRect.width / Math.max(1, sheetRect.width)));
      const sy = Math.max(0.25, Math.min(1, srcRect.height / Math.max(1, sheetRect.height)));

      sheet.style.transition = 'none';
      sheet.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      sheet.style.opacity = '0.2';
      void sheet.offsetWidth;
      sheet.style.transition = `transform ${state.transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(state.transitionMs * 0.7)}ms ease`;
      sheet.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
      sheet.style.opacity = '1';
    }

    onOpen({ sourceEl, data });
  }

  function close() {
    if (!state.isOpen) return;
    const prevSource = state.activeSource;
    state.isOpen = false;
    state.activeSource = null;

    if (prevSource && prevSource.getBoundingClientRect) {
      const srcRect = prevSource.getBoundingClientRect();
      const sheetRect = sheet.getBoundingClientRect();
      const dx = srcRect.left + srcRect.width / 2 - (sheetRect.left + sheetRect.width / 2);
      const dy = srcRect.top + srcRect.height / 2 - (sheetRect.top + sheetRect.height / 2);
      sheet.style.transition = `transform ${Math.round(state.transitionMs * 0.75)}ms cubic-bezier(0.4, 0, 0.2, 1), opacity ${Math.round(state.transitionMs * 0.6)}ms ease`;
      sheet.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(0.45)`;
      sheet.style.opacity = '0';
    }

    backdrop.classList.remove('is-open');
    backdrop.setAttribute('aria-hidden', 'true');
    onClose({ sourceEl: prevSource });
  }

  function onRootClick(e) {
    const target = e.target && e.target.closest ? e.target.closest(selector) : null;
    if (target && root.contains(target)) {
      e.preventDefault();
      open(target);
    }
  }

  function onBackdropClick(e) {
    if (e.target === backdrop) close();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && state.isOpen) {
      e.preventDefault();
      close();
    }
  }

  root.addEventListener('click', onRootClick);
  backdrop.addEventListener('click', onBackdropClick);
  closeBtn.addEventListener('click', close);
  window.addEventListener('keydown', onKeyDown);

  return {
    open,
    close,
    isOpen: () => state.isOpen,
    setConfig(partial = {}) {
      if (partial.transitionMs !== undefined) state.transitionMs = partial.transitionMs;
    },
    destroy() {
      state.destroyed = true;
      root.removeEventListener('click', onRootClick);
      backdrop.removeEventListener('click', onBackdropClick);
      window.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
    },
  };
}

function escapeParagraphs(text) {
  return String(text)
    .split(/\n\n+/)
    .map(
      (p) =>
        `<p>${p
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')}</p>`
    )
    .join('');
}
