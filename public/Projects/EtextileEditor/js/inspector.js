/* js/inspector.js - Right Inspector Panels (Props, Multi-Select Batch, Cached Parts, Layers, DRC) with Event Delegation */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  const BASE_PASS_OPTIONS = [2, 4, 6, 8, 10, 12, 14, 16];

  function renderNeedleSwatches(activeId, dataAttr) {
    return E.State.NEEDLES.map(
      (n) =>
        `<button class="needle-swatch ${activeId === n.id ? 'active' : ''}" ${dataAttr}="${n.id}" style="background:${n.color}" title="${E.State.escapeHtml(n.name)}">${n.id}</button>`
    ).join('');
  }

  function renderPassesOptions(currentPasses) {
    const opts = BASE_PASS_OPTIONS.includes(currentPasses)
      ? BASE_PASS_OPTIONS
      : BASE_PASS_OPTIONS.concat([currentPasses]).sort((a, b) => a - b);
    return opts
      .map((p) => `<option value="${p}" ${currentPasses === p ? 'selected' : ''}>${p} passes</option>`)
      .join('');
  }

  class Inspector {
    constructor(ctx) {
      this.ctx = ctx; // { store, renderer, ui, getElecReport, setTool, redraw, showToast, openModal }
      this.propsEl = document.getElementById('props-content');
      this.partsEl = document.getElementById('parts-grid');
      this.partsSearchEl = document.getElementById('parts-search');
      this.layersEl = document.getElementById('layers-content');
      this.elecEl = document.getElementById('elec-content');
      this._lastPartsKey = '';

      this._bindDelegatedEvents();
    }

    _mutateSelectedTraces(fn) {
      const { store } = this.ctx;
      store.commit((d) => {
        for (const s of store.selections) {
          if (s.kind === 'trace') {
            const t = d.traces.find((x) => x.id === s.id);
            if (t) fn(t);
          }
        }
      });
    }

    _bindDelegatedEvents() {
      const { store, renderer, ui, getElecReport, setTool, redraw, showToast, openModal } = this.ctx;
      const Geo = E.Geometry;
      const Gen = E.Generator;

      // Parts filter
      this.partsSearchEl.addEventListener('input', () => this.renderParts(true));

      // Delegated Props click events
      this.propsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const sel = store.selection;

        if (btn.id === 'btn-del-sel') {
          if (store.deleteSelected()) showToast('Deleted selection');
        } else if (btn.id === 'btn-dup-sel') {
          const n = store.duplicateSelected();
          if (n) showToast(`Duplicated ${n} item${n > 1 ? 's' : ''}`);
        } else if (btn.dataset.defNeedle) {
          store.commit((d) => (d.settings.activeNeedle = parseInt(btn.dataset.defNeedle, 10)), true);
        } else if (btn.dataset.trNeedle && sel?.kind === 'trace') {
          store.commit((d) => {
            const t = d.traces.find((x) => x.id === sel.id);
            if (t) t.needle = parseInt(btn.dataset.trNeedle, 10);
          });
        } else if (btn.dataset.batchNeedle) {
          const nId = parseInt(btn.dataset.batchNeedle, 10);
          this._mutateSelectedTraces((t) => { t.needle = nId; });
        } else if (btn.id === 'btn-rot90' && sel?.kind === 'component') {
          store.commit((d) => {
            const c = d.components.find((x) => x.id === sel.id);
            if (c) c.rotation = ((c.rotation || 0) + 90) % 360;
          });
        }
      });

      // Delegated Props change events
      this.propsEl.addEventListener('change', (e) => {
        const el = e.target;
        const unit = store.doc.settings.unit;
        const sel = store.selection;

        if (el.id === 'def-passes') {
          store.commit((d) => (d.settings.defaultPasses = parseInt(el.value, 10) || 4), true);
        } else if (el.id === 'def-stitch') {
          store.commit((d) => (d.settings.defaultStitchLengthMm = Math.max(0.5, parseFloat(el.value) || 2.5)), true);
        } else if (el.id === 'batch-passes') {
          const p = parseInt(el.value, 10);
          if (p > 0) this._mutateSelectedTraces((t) => { t.passes = p; });
        } else if (sel?.kind === 'outline') {
          store.commit((d) => {
            const o = d.outlines.find((x) => x.id === sel.id);
            if (!o) return;
            if (el.id === 'p-name') o.name = el.value;
            else if (el.id === 'p-w') { const v = Geo.unitToMm(parseFloat(el.value) || 1, unit); if (v > 0) o.w = v; }
            else if (el.id === 'p-h') { const v = Geo.unitToMm(parseFloat(el.value) || 1, unit); if (v > 0) o.h = v; }
            else if (el.id === 'p-dia') { const v = Geo.unitToMm(parseFloat(el.value) || 1, unit); if (v > 0) o.r = v / 2; }
            else if (el.id === 'p-hem') o.hemMarginMm = Math.max(0, Geo.unitToMm(parseFloat(el.value) || 0, unit));
          });
        } else if (sel?.kind === 'component') {
          store.commit((d) => {
            const c = d.components.find((x) => x.id === sel.id);
            if (!c) return;
            if (el.id === 'p-label') c.label = el.value;
            else if (el.id === 'p-x') c.x = Geo.unitToMm(parseFloat(el.value) || 0, unit);
            else if (el.id === 'p-y') c.y = Geo.unitToMm(parseFloat(el.value) || 0, unit);
            else if (el.id === 'p-rot') c.rotation = parseFloat(el.value) || 0;
          });
        } else if (sel?.kind === 'trace') {
          store.commit((d) => {
            const t = d.traces.find((x) => x.id === sel.id);
            if (!t) return;
            if (el.id === 'p-net') t.net = el.value;
            else if (el.id === 'p-passes') t.passes = parseInt(el.value, 10) || 2;
            else if (el.id === 'p-stitch') t.stitchLengthMm = Math.max(0.5, parseFloat(el.value) || 2.5);
          });
        } else if (sel?.kind === 'insulation' && el.id === 'p-size') {
          store.commit((d) => {
            const ins = d.insulations.find((x) => x.id === sel.id);
            if (ins) ins.size = Math.max(3, parseFloat(el.value) || 7.5);
          });
        }
      });

      // Delegated Layers events
      this.layersEl.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.vis) {
          store.commit((d) => (d.layers[btn.dataset.vis].visible = !d.layers[btn.dataset.vis].visible), true);
        } else if (btn.dataset.lock) {
          store.commit((d) => (d.layers[btn.dataset.lock].locked = !d.layers[btn.dataset.lock].locked), true);
        }
      });

      // Delegated Electrical / DRC events
      this.elecEl.addEventListener('change', (e) => {
        const el = e.target;
        if (el.id === 'e-thread') store.commit((d) => (d.settings.threadPresetId = el.value), true);
        else if (el.id === 'e-custom-ohm') store.commit((d) => (d.settings.customOhmPerMeter = parseFloat(el.value) || 50), true);
        else if (el.id === 'e-volt') store.commit((d) => (d.settings.supplyVoltage = parseFloat(el.value) || 3.3), true);
        else if (el.id === 'e-curr') store.commit((d) => (d.settings.motorCurrentMa = parseFloat(el.value) || 70), true);
      });

      this.elecEl.addEventListener('click', (e) => {
        const fixBtn = e.target.closest('[data-fix-idx]');
        if (fixBtn) {
          e.stopPropagation();
          const rpt = getElecReport();
          const iss = rpt.drcIssues[parseInt(fixBtn.dataset.fixIdx, 10)];
          if (!iss) return;
          if (iss.code === 'UNINSULATED_CROSSING') {
            let added = 0;
            store.commit((d) => (added = Gen.autoInsulateCrossings(d)));
            showToast(`Fixed: added ${added} insulation bridge${added > 1 ? 's' : ''}`);
          } else if (iss.code === 'HIGH_VDROP' && iss.traceId) {
            store.commit((d) => {
              const tr = d.traces.find((t) => t.id === iss.traceId);
              if (tr) tr.passes = iss.recommendedPasses || (tr.passes || 4) + 2;
            });
            showToast(`Fixed: bumped trace to ${iss.recommendedPasses} passes`);
          }
          return;
        }

        if (e.target.closest('#btn-about-drc')) {
          openModal('modal-about-drc');
          return;
        }

        // Click DRC issue card to jump canvas to crossing or high-R trace
        const drcCard = e.target.closest('[data-drc-idx]');
        if (drcCard) {
          const rpt = getElecReport();
          const iss = rpt.drcIssues[parseInt(drcCard.dataset.drcIdx, 10)];
          if (!iss) return;
          if (iss.code === 'UNINSULATED_CROSSING') {
            const c = rpt.crossings.find((x) => !x.insulated);
            if (c) {
              renderer.panToPoint(c.x, c.y, 1.8);
              redraw();
            }
          } else if (iss.traceId) {
            this._jumpToTrace(iss.traceId);
          }
          return;
        }

        // Click trace row to select, highlight net, and jump
        const trRow = e.target.closest('[data-sel-tr]');
        if (trRow) {
          this._jumpToTrace(trRow.dataset.selTr);
        }
      });

      // Delegated Parts click
      this.partsEl.addEventListener('click', (e) => {
        const card = e.target.closest('[data-def-id]');
        if (!card) return;
        const defId = card.dataset.defId;
        const def = E.Components.getDefById(defId, store.doc);
        ui.activeComponentDefId = defId;
        setTool('component');
        this.renderParts(true);
        showToast(`Selected ${def.name} - click canvas to place (R to rotate)`);
      });
    }

    _jumpToTrace(traceId) {
      const { store, renderer, redraw } = this.ctx;
      const tr = store.doc.traces.find((t) => t.id === traceId);
      if (!tr || !tr.points || !tr.points.length) return;
      store.selection = { kind: 'trace', id: tr.id };
      const mid = tr.points[Math.floor(tr.points.length / 2)];
      renderer.panToPoint(mid.x, mid.y, Math.max(renderer.view.zoom, 1.1));
      this.renderProps();
      redraw();
    }

    renderAll() {
      this.renderProps();
      this.renderParts(false);
      this.renderLayers();
      this.renderElec();
    }

    renderProps() {
      const { store } = this.ctx;
      const Geo = E.Geometry;
      const Comp = E.Components;
      const Elec = E.Electrical;
      const esc = E.State.escapeHtml;
      const doc = store.doc;
      const unit = doc.settings.unit;

      // Multi-select batch inspector
      if (store.selections.length > 1) {
        const traceCount = store.selections.filter((s) => s.kind === 'trace').length;
        this.propsEl.innerHTML = `
          <div class="prop-section">
            <div class="prop-title">
              <span>${store.selections.length} Objects Selected</span>
              <button id="btn-del-sel" class="small-btn danger">Delete All</button>
            </div>
            <div style="display:flex;gap:6px;margin-bottom:8px;">
              <button id="btn-dup-sel" class="small-btn" style="flex:1;">Duplicate (Ctrl+D)</button>
            </div>
            ${
              traceCount > 0
                ? `
              <div class="prop-field full" style="margin-bottom:8px;">
                <label>Batch Needle (${traceCount} traces)</label>
                <div class="needle-swatches">${renderNeedleSwatches(-1, 'data-batch-needle')}</div>
              </div>
              <div class="prop-field full">
                <label>Batch Passes (${traceCount} traces)</label>
                <select id="batch-passes">
                  <option value="" selected disabled>-- Choose passes --</option>
                  ${renderPassesOptions(-1)}
                </select>
              </div>`
                : ''
            }
          </div>
        `;
        return;
      }

      const sel = store.selection;
      const obj = store.getSelectedObject();

      if (!sel || !obj) {
        this.propsEl.innerHTML = `
          <div class="prop-section">
            <div class="prop-title">Active Trace Defaults</div>
            <div class="prop-field full" style="margin-bottom:8px;">
              <label>Needle Channel (Color)</label>
              <div class="needle-swatches">${renderNeedleSwatches(doc.settings.activeNeedle, 'data-def-needle')}</div>
            </div>
            <div class="prop-grid">
              <div class="prop-field">
                <label>Passes (even)</label>
                <select id="def-passes">${renderPassesOptions(doc.settings.defaultPasses)}</select>
              </div>
              <div class="prop-field">
                <label>Stitch Len (mm)</label>
                <input id="def-stitch" type="number" step="0.5" min="1" max="8" value="${doc.settings.defaultStitchLengthMm}" />
              </div>
            </div>
          </div>
          <div class="prop-section">
            <div class="prop-title">Quick Dimension Tip</div>
            <p style="color:var(--text-secondary);line-height:1.45;font-size:11.5px;">
              Press <strong>R</strong> (Rect), click canvas (or start typing directly), enter <code>16, 28</code> or <code>40cm, 70cm</code> and hit <strong>Enter</strong> to generate an exact fabric outline.
            </p>
          </div>
        `;
        return;
      }

      if (sel.kind === 'outline') {
        const isRect = obj.type === 'rect';
        const isCirc = obj.type === 'circle';
        this.propsEl.innerHTML = `
          <div class="prop-section">
            <div class="prop-title">
              <span>Fabric Outline (${esc(obj.type)})</span>
              <button id="btn-del-sel" class="small-btn danger">Delete</button>
            </div>
            <div class="prop-grid">
              <div class="prop-field full">
                <label>Name</label>
                <input id="p-name" type="text" value="${esc(obj.name || '')}" />
              </div>
              ${
                isRect
                  ? `
                <div class="prop-field">
                  <label>Width (${esc(unit)})</label>
                  <input id="p-w" type="number" step="0.1" value="${Geo.mmToUnit(obj.w, unit).toFixed(2)}" />
                </div>
                <div class="prop-field">
                  <label>Height (${esc(unit)})</label>
                  <input id="p-h" type="number" step="0.1" value="${Geo.mmToUnit(obj.h, unit).toFixed(2)}" />
                </div>`
                  : ''
              }
              ${
                isCirc
                  ? `
                <div class="prop-field full">
                  <label>Diameter (${esc(unit)})</label>
                  <input id="p-dia" type="number" step="0.1" value="${Geo.mmToUnit(obj.r * 2, unit).toFixed(2)}" />
                </div>`
                  : ''
              }
              <div class="prop-field full">
                <label>Hem Keepout Margin (${esc(unit)})</label>
                <input id="p-hem" type="number" step="0.05" min="0" value="${Geo.mmToUnit(obj.hemMarginMm || 0, unit).toFixed(2)}" />
              </div>
            </div>
          </div>
        `;
      } else if (sel.kind === 'component') {
        const def = Comp.getDefById(obj.defId, doc);
        this.propsEl.innerHTML = `
          <div class="prop-section">
            <div class="prop-title">
              <span>${esc(def.name)}</span>
              <button id="btn-del-sel" class="small-btn danger">Delete</button>
            </div>
            <div class="prop-grid">
              <div class="prop-field full">
                <label>Reference Label</label>
                <input id="p-label" type="text" value="${esc(obj.label || '')}" />
              </div>
              <div class="prop-field">
                <label>Pos X (${esc(unit)})</label>
                <input id="p-x" type="number" step="0.1" value="${Geo.mmToUnit(obj.x, unit).toFixed(2)}" />
              </div>
              <div class="prop-field">
                <label>Pos Y (${esc(unit)})</label>
                <input id="p-y" type="number" step="0.1" value="${Geo.mmToUnit(obj.y, unit).toFixed(2)}" />
              </div>
              <div class="prop-field">
                <label>Rotation (deg)</label>
                <input id="p-rot" type="number" step="15" value="${obj.rotation || 0}" />
              </div>
              <div class="prop-field">
                <label>Quick Rotate</label>
                <button id="btn-rot90" class="small-btn">+90 deg (R)</button>
              </div>
            </div>
          </div>
          <div class="prop-section">
            <div class="prop-title">Pinout (${def.pins.length} pads)</div>
            <div class="mono" style="font-size:11px;color:var(--text-secondary);line-height:1.5;">
              ${def.pins.map((p, idx) => `${idx + 1}: <strong>${esc(p.label)}</strong>`).join(' | ')}
            </div>
          </div>
        `;
      } else if (sel.kind === 'trace') {
        const rpt = Elec.analyzeTrace(obj, doc.settings);
        this.propsEl.innerHTML = `
          <div class="prop-section">
            <div class="prop-title">
              <span>Conductive Trace</span>
              <button id="btn-del-sel" class="small-btn danger">Delete</button>
            </div>
            <div class="prop-grid">
              <div class="prop-field full">
                <label>Net Name</label>
                <input id="p-net" type="text" value="${esc(obj.net || '')}" />
              </div>
              <div class="prop-field full">
                <label>Needle Channel</label>
                <div class="needle-swatches">${renderNeedleSwatches(obj.needle, 'data-tr-needle')}</div>
              </div>
              <div class="prop-field">
                <label>Passes</label>
                <select id="p-passes">${renderPassesOptions(obj.passes || 2)}</select>
              </div>
              <div class="prop-field">
                <label>Stitch Len (mm)</label>
                <input id="p-stitch" type="number" step="0.5" min="1" max="8" value="${obj.stitchLengthMm || 2.5}" />
              </div>
            </div>
          </div>
          <div class="prop-section">
            <div class="prop-title">Trace Electrical Metrics</div>
            <div class="elec-summary-grid">
              <div class="stat-card">
                <div class="stat-label">Length</div>
                <div class="stat-value">${esc(Geo.formatUnit(rpt.lengthMm, unit, true))}</div>
              </div>
              <div class="stat-card">
                <div class="stat-label">Resistance</div>
                <div class="stat-value ${rpt.status}">${rpt.resistanceOhm.toFixed(2)} Ohm</div>
              </div>
              <div class="stat-card">
                <div class="stat-label">V-Drop (${doc.settings.motorCurrentMa}mA)</div>
                <div class="stat-value ${rpt.status}">${rpt.voltageDropV.toFixed(2)} V (${rpt.dropPct.toFixed(0)}%)</div>
              </div>
              <div class="stat-card">
                <div class="stat-label">Est. Stitches</div>
                <div class="stat-value">${rpt.estStitches}</div>
              </div>
            </div>
          </div>
        `;
      } else if (sel.kind === 'insulation') {
        this.propsEl.innerHTML = `
          <div class="prop-section">
            <div class="prop-title">
              <span>Insulation Bridge</span>
              <button id="btn-del-sel" class="small-btn danger">Delete</button>
            </div>
            <div class="prop-field">
              <label>Patch Size (mm)</label>
              <input id="p-size" type="number" step="0.5" min="3" max="25" value="${obj.size || 7.5}" />
            </div>
          </div>
        `;
      }
    }

    renderParts(force) {
      const { store, ui } = this.ctx;
      const Comp = E.Components;
      const Rend = E.Renderer;
      const query = this.partsSearchEl.value.trim().toLowerCase();
      const customCount = (store.doc.customComponents || []).length;
      const cacheKey = `${query}|${customCount}|${ui.activeComponentDefId}`;
      if (!force && cacheKey === this._lastPartsKey) return;
      this._lastPartsKey = cacheKey;

      const defs = Comp.getAllDefs(store.doc).filter(
        (d) =>
          !query ||
          d.name.toLowerCase().includes(query) ||
          (d.category || '').toLowerCase().includes(query)
      );

      this.partsEl.innerHTML = '';
      for (const def of defs) {
        const card = document.createElement('div');
        card.className = `part-card ${ui.activeComponentDefId === def.id ? 'selected' : ''}`;
        card.dataset.defId = def.id;
        card.title = def.description || def.name;

        const thumb = document.createElement('canvas');
        thumb.width = 168;
        thumb.height = 120;
        Rend.renderPartThumbnail(thumb, def);

        const nameEl = document.createElement('div');
        nameEl.className = 'part-card-name';
        nameEl.textContent = def.name;

        const metaEl = document.createElement('div');
        metaEl.className = 'part-card-meta';
        metaEl.textContent = `${def.pins.length}p | ${Math.round(def.width)}x${Math.round(def.height)}mm`;

        card.appendChild(thumb);
        card.appendChild(nameEl);
        card.appendChild(metaEl);
        this.partsEl.appendChild(card);
      }
    }

    renderLayers() {
      const { store } = this.ctx;
      const esc = E.State.escapeHtml;
      this.layersEl.innerHTML = Object.entries(store.doc.layers)
        .map(
          ([key, layer]) => `
          <div class="layer-row">
            <span class="layer-color" style="background:${esc(layer.color)}"></span>
            <span class="layer-name">${esc(layer.name)}</span>
            <button class="layer-toggle ${layer.visible ? 'on' : 'off'}" data-vis="${esc(key)}">${layer.visible ? 'Show' : 'Hide'}</button>
            <button class="layer-toggle ${layer.locked ? 'on' : 'off'}" data-lock="${esc(key)}">${layer.locked ? 'Lock' : 'Open'}</button>
          </div>`
        )
        .join('');
    }

    renderElec() {
      const { store, getElecReport } = this.ctx;
      const Geo = E.Geometry;
      const Elec = E.Electrical;
      const State = E.State;
      const esc = State.escapeHtml;
      const s = store.doc.settings;
      const rpt = getElecReport();
      const unit = s.unit;

      this.elecEl.innerHTML = `
        <div class="prop-section">
          <div class="prop-title">Conductive Thread &amp; Load</div>
          <div class="prop-grid">
            <div class="prop-field full">
              <label>Thread Material</label>
              <select id="e-thread">
                ${Elec.THREAD_PRESETS.map(
                  (t) => `<option value="${esc(t.id)}" ${s.threadPresetId === t.id ? 'selected' : ''}>${esc(t.name)} (${t.ohmPerMeter} Ohm/m)</option>`
                ).join('')}
              </select>
            </div>
            ${
              s.threadPresetId === 'custom'
                ? `<div class="prop-field full"><label>Custom Ohm/m</label><input id="e-custom-ohm" type="number" step="1" min="1" value="${s.customOhmPerMeter}" /></div>`
                : ''
            }
            <div class="prop-field">
              <label>Supply (V)</label>
              <input id="e-volt" type="number" step="0.1" min="1" value="${s.supplyVoltage}" />
            </div>
            <div class="prop-field">
              <label>Motor Load (mA)</label>
              <input id="e-curr" type="number" step="5" min="5" value="${s.motorCurrentMa}" />
            </div>
          </div>
        </div>

        <div class="elec-summary-grid">
          <div class="stat-card">
            <div class="stat-label">Total Thread</div>
            <div class="stat-value">${rpt.totalThreadM.toFixed(2)} m</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Est. Stitches</div>
            <div class="stat-value">${rpt.totalStitches.toLocaleString()}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Worst Trace R</div>
            <div class="stat-value ${rpt.overallStatus}">${rpt.maxOhm.toFixed(2)} Ohm</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Max V-Drop</div>
            <div class="stat-value ${rpt.overallStatus}">${rpt.maxDropPct.toFixed(1)}%</div>
          </div>
        </div>

        <div class="prop-section">
          <div class="prop-title">Design Rule Check (DRC)</div>
          ${
            rpt.drcIssues.length === 0
              ? `<div class="drc-item"><span class="drc-item-text">No electrical or crossing issues detected.</span></div>`
              : rpt.drcIssues
                  .map(
                    (iss, idx) => `<div class="drc-item" data-drc-idx="${idx}" style="cursor:pointer" title="Click to jump to issue">
                      <span class="drc-item-text">${esc(iss.message)}</span>
                      ${iss.canFix !== false ? `<button class="drc-fix-btn" data-fix-idx="${idx}">FIX</button>` : ''}
                    </div>`
                  )
                  .join('')
          }
          <div class="drc-about-row">
            <button id="btn-about-drc" class="small-btn">About Formulas</button>
          </div>
        </div>

        <div class="prop-section">
          <div class="prop-title">Traces (${rpt.traceReports.length})</div>
          <div>
            ${rpt.traceReports
              .slice()
              .sort((a, b) => b.resistanceOhm - a.resistanceOhm)
              .map((tr) => {
                const n = State.getNeedle(tr.needle);
                return `<div class="trace-list-row" data-sel-tr="${esc(tr.id)}">
                  <span><span class="trace-dot" style="background:${esc(n.color)}"></span>${esc(tr.net || tr.id.slice(-5))} (${tr.passes}p)</span>
                  <span class="mono">${esc(Geo.formatUnit(tr.lengthMm, unit, true))} | <strong>${tr.resistanceOhm.toFixed(1)} Ohm</strong></span>
                </div>`;
              })
              .join('')}
          </div>
        </div>
      `;
    }
  }

  E.Inspector = {
    Inspector,
    renderNeedleSwatches,
    renderPassesOptions
  };
})(typeof window !== 'undefined' ? window : globalThis);
