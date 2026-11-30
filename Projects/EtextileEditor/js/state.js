/* js/state.js - Canonical Document State, Needles, Layers, Multi-Selection, Undo/Redo & Debounced Autosave */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  const NEEDLES = [
    { id: 1, name: 'Needle 1 (Red / Rows)', color: '#ff5c5c' },
    { id: 2, name: 'Needle 2 (Cyan / Cols)', color: '#39c5cf' },
    { id: 3, name: 'Needle 3 (Green / GND)', color: '#3fb950' },
    { id: 4, name: 'Needle 4 (Amber / Power)', color: '#f0b429' },
    { id: 5, name: 'Needle 5 (Violet / Signal)', color: '#bc8cff' },
    { id: 6, name: 'Needle 6 (Pink / Aux)', color: '#f778ba' },
    { id: 7, name: 'Needle 7 (Blue / Bus)', color: '#58a6ff' },
    { id: 8, name: 'Needle 8 (Silver / Shield)', color: '#c9d1d9' }
  ];

  const COLLECTION_MAP = {
    outline: 'outlines',
    component: 'components',
    trace: 'traces',
    insulation: 'insulations',
    splicePad: 'splicePads'
  };

  const HOOP_PRESETS = {
    none: { label: 'None', wMm: 0, hMm: 0 },
    '4x4': { label: '4" x 4" (100x100mm)', wMm: 101.6, hMm: 101.6 },
    '5x7': { label: '5" x 7" (130x180mm)', wMm: 127.0, hMm: 177.8 },
    '8x12': { label: '8" x 12" (200x300mm)', wMm: 203.2, hMm: 304.8 },
    '14x14': { label: '14" x 14" (360x360mm)', wMm: 355.6, hMm: 355.6 }
  };

  const STORAGE_KEY = 'etextile_editor_autosave_v1';
  let idCounter = 1;

  function uid(prefix) {
    return `${prefix || 'obj'}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function translateObject(kind, target, source, dx, dy) {
    if (!target || !source) return;
    if (kind === 'component' || kind === 'insulation' || kind === 'splicePad') {
      target.x = source.x + dx;
      target.y = source.y + dy;
    } else if (kind === 'outline') {
      if (target.type === 'polygon') {
        target.points = source.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      } else {
        target.x = source.x + dx;
        target.y = source.y + dy;
      }
    } else if (kind === 'trace') {
      target.points = source.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    }
  }

  function createTrace(doc, overrides) {
    const s = (doc && doc.settings) || {};
    return Object.assign(
      {
        id: uid('tr'),
        net: `NET_${((doc && doc.traces && doc.traces.length) || 0) + 1}`,
        needle: s.activeNeedle || 1,
        passes: s.defaultPasses || 4,
        stitchLengthMm: s.defaultStitchLengthMm || 2.5,
        tieIn: true,
        tieOut: true,
        points: []
      },
      overrides || {}
    );
  }

  function createEmptyDoc(name) {
    return {
      version: 1,
      meta: {
        name: name || 'Untitled E-Textile',
        createdAt: new Date().toISOString(),
        author: 'Etextile Editor'
      },
      settings: {
        theme: 'dark', // 'dark' | 'light'
        unit: 'in', // 'in' | 'cm' | 'mm'
        gridSizeMm: 6.35, // 0.25"
        showStitchTicks: true,
        showTravelLines: true,
        showRulers: true,
        hoopPreset: 'none', // 'none' | '4x4' | '5x7' | '8x12' | '14x14'
        defaultHemMarginMm: 12.7,
        drcWarnPct: 12,
        drcErrPct: 25,
        autosaveEnabled: true,
        snaps: {
          grid: true,
          pad: true,
          endpoint: true,
          midpoint: true,
          edge: true,
          angle45: true
        },
        activeNeedle: 1,
        defaultPasses: 4,
        defaultStitchLengthMm: 2.5,
        threadPresetId: 'silver_2ply',
        customOhmPerMeter: 50,
        supplyVoltage: 3.3,
        motorCurrentMa: 70
      },
      layers: {
        outline: { name: 'Fabric Outline', color: '#8b949e', visible: true, locked: false },
        keepout: { name: 'Hem Keepout', color: '#6e7681', visible: true, locked: false },
        components: { name: 'Components & Pads', color: '#58a6ff', visible: true, locked: false },
        traces: { name: 'Conductive Traces', color: '#ff5c5c', visible: true, locked: false },
        insulation: { name: 'Insulation & Vias', color: '#f0883e', visible: true, locked: false },
        dimensions: { name: 'Dimensions & Labels', color: '#9aa7b8', visible: true, locked: false }
      },
      customComponents: [],
      outlines: [],
      components: [],
      traces: [],
      insulations: [],
      splicePads: []
    };
  }

  class Store {
    constructor() {
      this.doc = createEmptyDoc();
      this.history = [];
      this.future = [];
      this.maxHistory = 60;
      this.listeners = [];
      this.selections = []; // Array<{ kind, id }>
      this.highlightedNet = null;
      this._saveTimer = null;
      this._docVersion = 0;
    }

    get selection() {
      return this.selections.length === 1 ? this.selections[0] : null;
    }

    set selection(ref) {
      this.selections = ref ? [ref] : [];
      this.highlightedNet = null;
      if (ref && ref.kind === 'trace') {
        const obj = this.getObjectByRef(ref);
        if (obj && obj.net) this.highlightedNet = obj.net;
      }
    }

    setSelections(refs) {
      this.selections = Array.isArray(refs) ? refs : [];
      this.highlightedNet = null;
      if (this.selections.length === 1 && this.selections[0].kind === 'trace') {
        const obj = this.getObjectByRef(this.selections[0]);
        if (obj && obj.net) this.highlightedNet = obj.net;
      }
    }

    isSelected(kind, id) {
      return this.selections.some((s) => s.kind === kind && s.id === id);
    }

    toggleSelection(ref) {
      const idx = this.selections.findIndex((s) => s.kind === ref.kind && s.id === ref.id);
      if (idx >= 0) this.selections.splice(idx, 1);
      else this.selections.push(ref);
      this.highlightedNet = null;
      if (this.selections.length === 1 && this.selections[0].kind === 'trace') {
        const obj = this.getObjectByRef(this.selections[0]);
        if (obj && obj.net) this.highlightedNet = obj.net;
      }
    }

    getObjectByRef(ref) {
      if (!ref) return null;
      const key = COLLECTION_MAP[ref.kind];
      if (!key || !this.doc[key]) return null;
      return this.doc[key].find((item) => item.id === ref.id) || null;
    }

    getSelectedObject() {
      return this.selection ? this.getObjectByRef(this.selection) : null;
    }

    getSelectedObjects() {
      return this.selections
        .map((ref) => ({ ref, obj: this.getObjectByRef(ref) }))
        .filter((x) => x.obj != null);
    }

    subscribe(fn) {
      this.listeners.push(fn);
    }

    notify() {
      for (const fn of this.listeners) fn(this.doc);
    }

    pushHistory() {
      this.history.push(JSON.stringify(this.doc));
      if (this.history.length > this.maxHistory) this.history.shift();
      this.future = [];
    }

    commit(mutator, skipHistory) {
      if (!skipHistory) this.pushHistory();
      mutator(this.doc);
      this._docVersion++;
      this.scheduleAutosave();
      this.notify();
    }

    undo() {
      if (!this.history.length) return false;
      this.future.push(JSON.stringify(this.doc));
      this.doc = JSON.parse(this.history.pop());
      this.selections = [];
      this.highlightedNet = null;
      this._docVersion++;
      this.scheduleAutosave();
      this.notify();
      return true;
    }

    redo() {
      if (!this.future.length) return false;
      this.history.push(JSON.stringify(this.doc));
      this.doc = JSON.parse(this.future.pop());
      this.selections = [];
      this.highlightedNet = null;
      this._docVersion++;
      this.scheduleAutosave();
      this.notify();
      return true;
    }

    loadDoc(newDoc, skipHistory) {
      if (!skipHistory) this.pushHistory();
      const base = createEmptyDoc(newDoc?.meta?.name);
      this.doc = Object.assign(base, newDoc);
      this.doc.settings = Object.assign(base.settings, newDoc?.settings || {});
      this.doc.settings.snaps = Object.assign(base.settings.snaps, newDoc?.settings?.snaps || {});
      this.doc.layers = Object.assign(base.layers, newDoc?.layers || {});
      for (const k of ['customComponents', 'outlines', 'components', 'traces', 'insulations', 'splicePads']) {
        if (!Array.isArray(this.doc[k])) this.doc[k] = [];
      }
      this.selections = [];
      this.highlightedNet = null;
      this._docVersion++;
      this.scheduleAutosave();
      this.notify();
    }

    deleteSelected() {
      if (!this.selections.length) return false;
      const toDelete = this.selections.slice();
      this.selections = [];
      this.highlightedNet = null;
      this.commit((d) => {
        for (const { kind, id } of toDelete) {
          const key = COLLECTION_MAP[kind];
          if (key && d[key]) d[key] = d[key].filter((item) => item.id !== id);
        }
      });
      return true;
    }

    duplicateSelected(offsetMm) {
      const items = this.getSelectedObjects();
      if (!items.length) return 0;
      const dx = offsetMm || 12.7;
      const dy = offsetMm || 12.7;
      const newRefs = [];
      this.pushHistory();
      for (const { ref, obj } of items) {
        const key = COLLECTION_MAP[ref.kind];
        if (!key || !this.doc[key]) continue;
        const clone = JSON.parse(JSON.stringify(obj));
        clone.id = uid(ref.kind.slice(0, 3));
        translateObject(ref.kind, clone, obj, dx, dy);
        this.doc[key].push(clone);
        newRefs.push({ kind: ref.kind, id: clone.id });
      }
      this.setSelections(newRefs);
      this._docVersion++;
      this.scheduleAutosave();
      this.notify();
      return newRefs.length;
    }

    scheduleAutosave() {
      if (this.doc?.settings?.autosaveEnabled === false) return;
      if (typeof setTimeout === 'undefined') {
        this.autosaveNow();
        return;
      }
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(() => this.autosaveNow(), 350);
    }

    autosaveNow() {
      if (this.doc?.settings?.autosaveEnabled === false) return;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.doc));
        }
      } catch (_) {}
    }

    autosave() {
      this.scheduleAutosave();
    }

    clearAutosave() {
      clearTimeout(this._saveTimer);
      try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
      } catch (_) {}
    }

    loadAutosave() {
      try {
        if (typeof localStorage === 'undefined') return false;
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 1) {
          this.loadDoc(parsed, true); // skipHistory so initial undo stack stays clean
          return true;
        }
      } catch (_) {}
      return false;
    }
  }

  function getNeedle(id) {
    return NEEDLES.find((n) => n.id === id) || NEEDLES[0];
  }

  E.State = {
    NEEDLES,
    COLLECTION_MAP,
    HOOP_PRESETS,
    uid,
    escapeHtml,
    translateObject,
    createTrace,
    createEmptyDoc,
    Store,
    getNeedle
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = E.State;
  }
})(typeof window !== 'undefined' ? window : globalThis);
