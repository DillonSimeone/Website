/* js/app.js - Thin Application Bootstrapper: Store, Cached DRC, Topbar, Settings, Modals & File I/O */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  document.addEventListener('DOMContentLoaded', () => {
    const Geo = E.Geometry;
    const State = E.State;
    const Comp = E.Components;
    const Elec = E.Electrical;
    const Gen = E.Generator;
    const SvgImp = E.SvgImport;
    const Exp = E.Exporters;
    const Rend = E.Renderer;

    const store = new State.Store();
    const canvas = document.getElementById('cad-canvas');
    const renderer = new Rend.Renderer(canvas);

    const ui = {
      tool: 'select',
      activeComponentDefId: 'haptic_coin_10mm',
      hoverRotation: 0,
      draftStart: null,
      draftPoints: [],
      marquee: null,
      cursorWorld: { x: 0, y: 0 },
      cursorSnap: { x: 0, y: 0, type: 'none', label: 'Free' },
      snapPoint: null,
      spaceDown: false,
      shiftDown: false,
      isPanning: false,
      panStart: null,
      dragItems: null,
      dragVertex: null,
      dragStartWorld: null,
      dragMoved: false,
      isSelected: (kind, id) => store.isSelected(kind, id),
      get selections() { return store.selections; },
      get highlightedNet() { return store.highlightedNet; }
    };

    // Cached electrical / DRC report (recomputed ONLY when store._docVersion changes!)
    let cachedVersion = -1;
    let cachedElecReport = null;
    function getElecReport() {
      if (cachedVersion !== store._docVersion || !cachedElecReport) {
        cachedElecReport = Elec.analyzeDocument(store.doc);
        cachedVersion = store._docVersion;
      }
      return cachedElecReport;
    }

    // DOM refs
    const projectNameInput = document.getElementById('project-name-input');
    const vcbUnit = document.getElementById('vcb-unit');
    const statusCoords = document.getElementById('status-coords');
    const statusSnap = document.getElementById('status-snap');
    const statusNeedle = document.getElementById('status-needle');
    const statusDrc = document.getElementById('status-drc');
    const statusCounts = document.getElementById('status-counts');
    const btnZoomFit = document.getElementById('btn-zoom-fit');
    const btnUndo = document.getElementById('btn-undo');
    const btnRedo = document.getElementById('btn-redo');
    const snapSummary = document.getElementById('snap-summary');
    const gridPresetList = document.getElementById('grid-preset-list');
    const toastEl = document.getElementById('toast');

    let toastTimer = null;
    function showToast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.remove('hidden');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
    }

    function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
    function closeModal(id) { document.getElementById(id).classList.add('hidden'); }
    function toggleModal(id) { document.getElementById(id).classList.toggle('hidden'); }

    function closeAllDropdowns() {
      document.querySelectorAll('.dropdown-menu.open').forEach((m) => m.classList.remove('open'));
    }

    function updateStatusBar() {
      const unit = store.doc.settings.unit;
      const pt = ui.cursorSnap || ui.cursorWorld;
      const rpt = getElecReport();
      statusCoords.textContent = `X: ${Geo.formatUnit(pt.x, unit)}   Y: ${Geo.formatUnit(pt.y, unit)}`;
      statusSnap.textContent = `Snap: ${ui.cursorSnap?.label || 'Free'}`;
      const n = State.getNeedle(store.doc.settings.activeNeedle);
      statusNeedle.textContent = `${n.name} | ${store.doc.settings.defaultPasses}p | ${store.doc.settings.defaultStitchLengthMm}mm`;
      btnZoomFit.textContent = `${Math.round(renderer.view.zoom * 100)}%`;
      statusDrc.className = `drc-pill ${rpt.overallStatus}`;
      statusDrc.textContent =
        rpt.overallStatus === 'ok'
          ? 'DRC: OK'
          : `DRC: ${rpt.drcIssues.length} issue${rpt.drcIssues.length > 1 ? 's' : ''}`;
      statusCounts.textContent = `${store.doc.components.length} parts | ${store.doc.traces.length} traces | ${store.doc.insulations.length} insul`;
    }

    function redraw() {
      renderer.render(store.doc, ui, getElecReport());
      updateStatusBar();
    }

    function zoomBy(factor, cx, cy) {
      const centerX = cx != null ? cx : renderer.width / 2;
      const centerY = cy != null ? cy : renderer.height / 2;
      const before = renderer.screenToWorld(centerX, centerY);
      renderer.view.zoom = Math.max(0.15, Math.min(25, renderer.view.zoom * factor));
      renderer.view.offsetX = centerX - before.x * renderer.view.zoom;
      renderer.view.offsetY = centerY - before.y * renderer.view.zoom;
      redraw();
    }

    function safeFileBase() {
      return (store.doc.meta?.name || 'etextile').replace(/[^a-zA-Z0-9_-]+/g, '_');
    }

    const actions = {
      newBlank() {
        closeAllDropdowns();
        store.loadDoc(State.createEmptyDoc('New E-Textile Design'));
        renderer.fitToDocument(store.doc);
        redraw();
        showToast('Created blank canvas - press R & type "16, 28" + Enter to start an outline');
      },
      saveJson() {
        closeAllDropdowns();
        const blob = new Blob([JSON.stringify(store.doc, null, 2)], { type: 'application/json' });
        Exp.downloadBlob(blob, `${safeFileBase()}.json`);
        showToast(`Saved ${safeFileBase()}.json`);
      }
    };

    // Instantiate Inspector & ToolController
    let tools = null;
    const inspector = new E.Inspector.Inspector({
      store,
      renderer,
      ui,
      getElecReport,
      setTool: (t) => tools && tools.setTool(t),
      redraw,
      showToast,
      openModal
    });

    tools = new E.Tools.ToolController({
      canvas,
      store,
      renderer,
      ui,
      inspector,
      redraw,
      showToast,
      openModal,
      toggleModal,
      zoomBy,
      actions
    });

    // Initial load
    if (!store.loadAutosave()) {
      store.loadDoc(Gen.createHandTowelTemplate('4x4_matrix'), true);
    }

    renderer.resize();
    renderer.fitToDocument(store.doc);

    function syncUnitButtons() {
      const unit = store.doc.settings.unit;
      document.querySelectorAll('#unit-toggle button').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.unit === unit);
      });
      vcbUnit.textContent = unit;
      document.querySelectorAll('.unit-lbl').forEach((el) => (el.textContent = unit));
    }

    function syncSnapMenu() {
      const unit = store.doc.settings.unit;
      const gMm = store.doc.settings.gridSizeMm;
      const presets = Geo.GRID_PRESETS[unit] || Geo.GRID_PRESETS.mm;

      gridPresetList.innerHTML = '';
      let activeLabel = Geo.formatUnit(gMm, unit, true);
      presets.forEach((p) => {
        const b = document.createElement('button');
        b.className = 'grid-preset-btn';
        if (Math.abs(p.mm - gMm) < 0.05) {
          b.classList.add('active');
          activeLabel = p.label;
        }
        b.textContent = p.label;
        b.addEventListener('click', () => {
          store.commit((d) => {
            d.settings.gridSizeMm = p.mm;
            d.settings.snaps.grid = true;
          }, true);
        });
        gridPresetList.appendChild(b);
      });

      snapSummary.textContent = store.doc.settings.snaps.grid ? `Snap: ${activeLabel}` : 'Snap: Free';
      document.querySelectorAll('#snap-menu input[data-snap]').forEach((cb) => {
        cb.checked = !!store.doc.settings.snaps[cb.dataset.snap];
      });
    }

    function syncSettingsMenu() {
      const s = store.doc.settings;
      const isLight = s.theme === 'light';
      document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
      document.getElementById('set-light-mode').checked = isLight;
      document.getElementById('set-stitch-ticks').checked = s.showStitchTicks !== false;
      document.getElementById('set-travel-lines').checked = s.showTravelLines !== false;
      document.getElementById('set-rulers').checked = s.showRulers !== false;
      document.getElementById('set-hoop-preset').value = s.hoopPreset || 'none';
      document.getElementById('set-hem-margin').value = Geo.mmToUnit(s.defaultHemMarginMm ?? 12.7, s.unit).toFixed(2);
      document.getElementById('set-drc-warn').value = s.drcWarnPct ?? 12;
      document.getElementById('set-drc-err').value = s.drcErrPct ?? 25;
      document.getElementById('set-autosave').checked = s.autosaveEnabled !== false;
    }

    function syncAllUI() {
      projectNameInput.value = store.doc.meta?.name || 'Untitled';
      btnUndo.disabled = store.history.length === 0;
      btnRedo.disabled = store.future.length === 0;
      syncUnitButtons();
      syncSnapMenu();
      syncSettingsMenu();
      inspector.renderAll();
      redraw();
    }

    store.subscribe(() => syncAllUI());

    // Dropdowns & Modals
    document.querySelectorAll('[data-dropdown]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const menu = document.getElementById(btn.dataset.dropdown);
        const wasOpen = menu.classList.contains('open');
        closeAllDropdowns();
        if (!wasOpen) menu.classList.add('open');
      });
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.dropdown')) closeAllDropdowns();
    });
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => { if (e.target === bd) bd.classList.add('hidden'); });
    });

    // Inspector Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
      });
    });

    // Topbar Controls
    projectNameInput.addEventListener('change', () => {
      store.commit((d) => (d.meta.name = projectNameInput.value.trim() || 'Untitled E-Textile'), true);
    });
    btnUndo.addEventListener('click', () => store.undo());
    btnRedo.addEventListener('click', () => store.redo());
    document.getElementById('btn-zoom-in').addEventListener('click', () => zoomBy(1.25));
    document.getElementById('btn-zoom-out').addEventListener('click', () => zoomBy(0.8));
    btnZoomFit.addEventListener('click', () => { renderer.fitToDocument(store.doc); redraw(); });
    document.getElementById('btn-manual').addEventListener('click', () => openModal('modal-manual'));

    document.querySelectorAll('#unit-toggle button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const oldUnit = store.doc.settings.unit;
        const newUnit = btn.dataset.unit;
        if (oldUnit === newUnit) return;
        // Convert modal numeric defaults cleanly to the new unit
        for (const id of ['mg-spacing', 'svg-target-width']) {
          const el = document.getElementById(id);
          if (el) {
            const mm = Geo.unitToMm(parseFloat(el.value) || 1, oldUnit);
            el.value = Number(Geo.mmToUnit(mm, newUnit).toFixed(2));
          }
        }
        store.commit((d) => {
          d.settings.unit = newUnit;
          const presets = Geo.GRID_PRESETS[newUnit];
          if (presets && presets[1]) d.settings.gridSizeMm = presets[1].mm;
        }, true);
      });
    });

    document.querySelectorAll('#snap-menu input[data-snap]').forEach((cb) => {
      cb.addEventListener('change', () => {
        store.commit((d) => (d.settings.snaps[cb.dataset.snap] = cb.checked), true);
      });
    });

    document.getElementById('btn-auto-insulate').addEventListener('click', () => {
      let added = 0;
      store.commit((d) => (added = Gen.autoInsulateCrossings(d)));
      showToast(added > 0 ? `Placed ${added} insulation bridge${added > 1 ? 's' : ''}` : 'All trace crossings are already insulated');
    });

    function loadTemplate(variant, toastMsg) {
      closeAllDropdowns();
      store.loadDoc(Gen.createHandTowelTemplate(variant));
      renderer.fitToDocument(store.doc);
      redraw();
      showToast(toastMsg);
    }

    // File Menu
    document.getElementById('btn-new-blank').addEventListener('click', () => actions.newBlank());
    document.getElementById('btn-save-json').addEventListener('click', () => actions.saveJson());
    document.getElementById('btn-tpl-towel').addEventListener('click', () =>
      loadTemplate('4x4_matrix', 'Loaded 16"x28" Hand Towel (4x4 Haptic Matrix)')
    );
    document.getElementById('btn-tpl-towel-3x4').addEventListener('click', () =>
      loadTemplate('3x4_direct', 'Loaded 16"x28" Hand Towel (3x4 Common-GND Direct)')
    );
    document.getElementById('btn-tpl-devkit6').addEventListener('click', () =>
      loadTemplate('devkit_6led', 'Loaded 16"x28" DevKit (4x4 + 6-LED Rings)')
    );

    const fileOpenInput = document.getElementById('file-open-input');
    document.getElementById('btn-open-json').addEventListener('click', () => {
      closeAllDropdowns();
      fileOpenInput.value = '';
      fileOpenInput.click();
    });
    fileOpenInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          store.loadDoc(JSON.parse(reader.result));
          renderer.fitToDocument(store.doc);
          redraw();
          showToast(`Opened ${file.name}`);
        } catch (_) {
          showToast('Invalid JSON project file');
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('btn-export-dst').addEventListener('click', () => {
      closeAllDropdowns();
      const res = Exp.exportDST(store.doc);
      Exp.downloadBlob(new Blob([res.bytes], { type: 'application/octet-stream' }), `${safeFileBase()}.DST`);
      showToast(`Exported ${safeFileBase()}.DST (${res.stitchCount.toLocaleString()} stitches, ${res.colorChanges + 1} needles)`);
    });
    document.getElementById('btn-export-svg').addEventListener('click', () => {
      closeAllDropdowns();
      const { svg } = Exp.exportSpecSVG(store.doc, getElecReport());
      Exp.downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${safeFileBase()}_spec.svg`);
      showToast(`Exported ${safeFileBase()}_spec.svg`);
    });
    document.getElementById('btn-export-png').addEventListener('click', () => {
      closeAllDropdowns();
      Exp.exportSpecPNG(store.doc, getElecReport(), `${safeFileBase()}_spec.png`);
      showToast(`Exported ${safeFileBase()}_spec.png`);
    });
    document.getElementById('btn-download-app').addEventListener('click', async () => {
      closeAllDropdowns();
      try {
        const res = await Exp.downloadOfflineApp();
        showToast(res.ok ? 'Downloaded EtextileEditor_Offline.html - double-click to run offline' : res.error || 'Could not bundle app');
      } catch (err) {
        showToast('Download failed: ' + err.message);
      }
    });
    document.getElementById('btn-about-legendary').addEventListener('click', () => {
      closeAllDropdowns();
      openModal('modal-about-legendary');
    });

    // Settings Menu
    document.getElementById('set-light-mode').addEventListener('change', (e) => {
      store.commit((d) => (d.settings.theme = e.target.checked ? 'light' : 'dark'), true);
    });
    document.getElementById('set-stitch-ticks').addEventListener('change', (e) => {
      store.commit((d) => (d.settings.showStitchTicks = e.target.checked), true);
    });
    document.getElementById('set-travel-lines').addEventListener('change', (e) => {
      store.commit((d) => (d.settings.showTravelLines = e.target.checked), true);
    });
    document.getElementById('set-rulers').addEventListener('change', (e) => {
      store.commit((d) => (d.settings.showRulers = e.target.checked), true);
    });
    document.getElementById('set-hoop-preset').addEventListener('change', (e) => {
      store.commit((d) => (d.settings.hoopPreset = e.target.value), true);
    });
    document.getElementById('set-hem-margin').addEventListener('change', (e) => {
      const mm = Math.max(0, Geo.unitToMm(parseFloat(e.target.value) || 0, store.doc.settings.unit));
      store.commit((d) => (d.settings.defaultHemMarginMm = mm), true);
    });
    document.getElementById('set-drc-warn').addEventListener('change', (e) => {
      store.commit((d) => (d.settings.drcWarnPct = Math.max(2, parseInt(e.target.value, 10) || 12)), true);
    });
    document.getElementById('set-drc-err').addEventListener('change', (e) => {
      store.commit((d) => (d.settings.drcErrPct = Math.max(5, parseInt(e.target.value, 10) || 25)), true);
    });
    document.getElementById('set-autosave').addEventListener('change', (e) => {
      store.commit((d) => (d.settings.autosaveEnabled = e.target.checked), true);
    });
    document.getElementById('btn-reset-workspace').addEventListener('click', () => {
      closeAllDropdowns();
      store.clearAutosave();
      store.loadDoc(Gen.createHandTowelTemplate('4x4_matrix'), true);
      renderer.fitToDocument(store.doc);
      redraw();
      showToast('Workspace reset to default 16"x28" Hand Towel template');
    });

    // SVG Import Modal
    const svgFileInput = document.getElementById('svg-file-input');
    document.getElementById('btn-tool-svg').addEventListener('click', () => openModal('modal-svg-import'));
    document.getElementById('svg-choose-btn').addEventListener('click', () => {
      svgFileInput.value = '';
      svgFileInput.click();
    });
    svgFileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const mode = document.getElementById('svg-mode').value;
        const targetW = Geo.unitToMm(parseFloat(document.getElementById('svg-target-width').value) || 16, store.doc.settings.unit);
        let imported = 0;
        store.commit((d) => {
          imported = SvgImp.importSVGIntoDoc(d, reader.result, { mode, targetWidthMm: targetW });
        });
        if (imported > 0) {
          closeModal('modal-svg-import');
          renderer.fitToDocument(store.doc);
          redraw();
          showToast(`Imported ${imported} SVG ${mode === 'outline' ? 'outline' : 'trace'}${imported > 1 ? 's' : ''} from ${file.name}`);
        } else {
          document.getElementById('svg-file-status').textContent = 'No supported vector paths found in that SVG.';
        }
      };
      reader.readAsText(file);
    });

    // Matrix Generator Modal
    const mgRows = document.getElementById('mg-rows');
    const mgCols = document.getElementById('mg-cols');
    const mgMotor = document.getElementById('mg-motor');
    const mgFit = document.getElementById('mg-fit');
    const mgSpacing = document.getElementById('mg-spacing');
    const mgSpacingWrap = document.getElementById('mg-spacing-wrap');
    const mgTopology = document.getElementById('mg-topology');
    const mgCorner = document.getElementById('mg-corner');
    const mgPasses = document.getElementById('mg-passes');
    const mgClear = document.getElementById('mg-clear');
    const mgInsulate = document.getElementById('mg-insulate');
    const mgSummary = document.getElementById('mg-preview-summary');

    function updateMatrixPreview() {
      const r = Math.max(1, parseInt(mgRows.value, 10) || 4);
      const c = Math.max(1, parseInt(mgCols.value, 10) || 4);
      const cell = mgMotor.value;
      const isAddr = cell === 'addr_led';
      const isDevKit = cell.startsWith('haptic_devkit_');
      const topo = mgTopology.value;
      const count = r * c;
      document.getElementById('mg-topo-wrap').style.opacity = isAddr ? '0.45' : '1';
      let pins = isAddr ? 3 : topo === 'matrix' ? r + c : topo === 'common_gnd' ? count + 1 : count * 2;
      if (isDevKit) pins += 3;
      const extraNote = isAddr
        ? 'Serpentine WS2812 data chain + 5V/GND rails (3 pins).'
        : isDevKit
        ? 'Includes +3 daisy-chained LED pins (5V, LED_IN, LED_GND).'
        : topo === 'matrix'
        ? 'Lowest pin count; multiplexed row/col scan.'
        : topo === 'common_gnd'
        ? 'Full simultaneous PWM + heavy shared GND bus.'
        : 'Isolated differential H-bridge pairs.';
      mgSpacingWrap.style.opacity = mgFit.value === 'fixed' ? '1' : '0.45';
      mgSummary.textContent = `${count} cells (${r}x${c}) -> ${pins}-pin washable Edge Port at ${mgCorner.value}. ${extraNote}`;
    }

    [mgRows, mgCols, mgMotor, mgFit, mgTopology, mgCorner].forEach((el) => el.addEventListener('input', updateMatrixPreview));
    document.getElementById('btn-matrix-gen').addEventListener('click', () => {
      updateMatrixPreview();
      openModal('modal-matrix');
    });
    document.getElementById('mg-generate-btn').addEventListener('click', () => {
      const spacingMm = Geo.unitToMm(parseFloat(mgSpacing.value) || 3.75, store.doc.settings.unit);
      let summary = null;
      store.commit((d) => {
        summary = Gen.generateHapticMatrix(d, {
          rows: parseInt(mgRows.value, 10) || 4,
          cols: parseInt(mgCols.value, 10) || 4,
          motorDefId: mgMotor.value,
          fitMode: mgFit.value,
          spacingMm,
          topology: mgTopology.value,
          corner: mgCorner.value,
          passes: parseInt(mgPasses.value, 10) || 4,
          clearExisting: mgClear.checked,
          insulate: mgInsulate.checked
        });
      });
      closeModal('modal-matrix');
      renderer.fitToDocument(store.doc);
      redraw();
      showToast(`Generated ${summary.motorCount} cells, ${summary.pinCount}-pin Edge Port, ${summary.traceCount} traces`);
    });

    // Custom Component Builder Modal
    document.getElementById('btn-custom-part').addEventListener('click', () => openModal('modal-custom-part'));
    document.getElementById('cp-create-btn').addEventListener('click', () => {
      const def = Comp.createCustomComponentDef({
        name: document.getElementById('cp-name').value.trim(),
        shape: document.getElementById('cp-shape').value,
        width: document.getElementById('cp-width').value,
        height: document.getElementById('cp-height').value,
        pins: document.getElementById('cp-pins').value,
        layout: document.getElementById('cp-layout').value,
        labels: document.getElementById('cp-labels').value
      });
      store.commit((d) => {
        d.customComponents = d.customComponents || [];
        d.customComponents.push(def);
      });
      ui.activeComponentDefId = def.id;
      tools.setTool('component');
      closeModal('modal-custom-part');
      showToast(`Added "${def.name}" - click canvas to place (R to rotate)`);
    });

    window.addEventListener('resize', () => { renderer.resize(); redraw(); });

    // Initial UI Sync & guaranteed clean tool state (important for offline self-bundles)
    tools.setTool('select');
    syncAllUI();
  });
})(typeof window !== 'undefined' ? window : globalThis);
