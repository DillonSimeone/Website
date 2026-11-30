/**
 * theme-bus.js — Kinetic Kit
 * Pub/sub theme controller that syncs CSS custom properties on
 * `document.documentElement` and emits numeric palette/uniform objects
 * for WebGL shaders, Three.js materials, and 2D Canvas.
 */

export function createThemeBus({
  themes = {},
  initial = null,
  target = document.documentElement,
  onChange = null,
} = {}) {
  const names = Object.keys(themes);
  if (names.length === 0) {
    throw new Error('createThemeBus requires at least one theme definition.');
  }

  let currentName = initial && themes[initial] ? initial : names[0];
  const listeners = new Set();
  if (typeof onChange === 'function') listeners.add(onChange);

  function hexToRgb01(hex) {
    const clean = String(hex || '#000000').replace('#', '').trim();
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  function hexToInt(hex) {
    const clean = String(hex || '#000000').replace('#', '').trim();
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean.padEnd(6, '0').slice(0, 6);
    return parseInt(full, 16);
  }

  function buildPayload(name) {
    const def = themes[name];
    const cssVars = def.css || {};
    const rawColors = def.colors || {};
    const rgb = {};
    const hexInt = {};
    for (const [k, hex] of Object.entries(rawColors)) {
      rgb[k] = hexToRgb01(hex);
      hexInt[k] = hexToInt(hex);
    }
    return {
      name,
      label: def.label || name,
      css: cssVars,
      colors: rawColors,
      rgb,
      hexInt,
      uniforms: def.uniforms || {},
    };
  }

  function applyTheme(name) {
    if (!themes[name]) return null;
    currentName = name;
    const payload = buildPayload(name);
    if (target && target.style) {
      for (const [prop, val] of Object.entries(payload.css)) {
        const key = prop.startsWith('--') ? prop : `--${prop}`;
        target.style.setProperty(key, String(val));
      }
      target.dataset.kineticTheme = name;
    }
    for (const fn of listeners) {
      fn(payload);
    }
    return payload;
  }

  function subscribe(fn, emitImmediate = true) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    if (emitImmediate) fn(buildPayload(currentName));
    return () => listeners.delete(fn);
  }

  function cycle() {
    const idx = names.indexOf(currentName);
    const next = names[(idx + 1) % names.length];
    return applyTheme(next);
  }

  // Initialize immediately
  applyTheme(currentName);

  return {
    setTheme: applyTheme,
    cycle,
    subscribe,
    getTheme: () => buildPayload(currentName),
    getThemeNames: () => [...names],
    destroy() {
      listeners.clear();
    },
  };
}
