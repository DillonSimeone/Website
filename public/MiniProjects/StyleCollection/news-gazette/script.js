document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('news-page');
  const lens = document.getElementById('mag-lens');
  const ZOOM = 1.75;

  // Clone the newspaper DOM inside the lens so real typography & halftone graphics magnify
  const clone = page.cloneNode(true);
  clone.removeAttribute('id');
  clone.classList.add('magnifier-lens-clone');
  clone.setAttribute('aria-hidden', 'true');
  lens.innerHTML = '';
  lens.appendChild(clone);

  function syncCloneDimensions() {
    const rect = page.getBoundingClientRect();
    clone.style.width = `${rect.width}px`;
    clone.style.height = `${rect.height}px`;
  }

  syncCloneDimensions();
  window.addEventListener('resize', syncCloneDimensions);

  page.addEventListener('mousemove', (e) => {
    const rect = page.getBoundingClientRect();
    if (clone.offsetWidth !== Math.round(rect.width)) {
      syncCloneDimensions();
    }

    const lensRadius = lens.offsetWidth / 2;
    const pageX = e.clientX - rect.left;
    const pageY = e.clientY - rect.top;

    lens.classList.add('active');
    lens.style.left = `${e.clientX - lensRadius}px`;
    lens.style.top = `${e.clientY - lensRadius}px`;

    // Align the zoomed clone directly under the cursor inside the circular lens
    const tx = lensRadius - pageX * ZOOM;
    const ty = lensRadius - pageY * ZOOM;
    clone.style.transform = `translate(${tx}px, ${ty}px) scale(${ZOOM})`;
  });

  page.addEventListener('mouseleave', () => {
    lens.classList.remove('active');
  });
});
