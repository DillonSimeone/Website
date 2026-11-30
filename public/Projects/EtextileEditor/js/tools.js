/* js/tools.js - Canvas Pointer Events, Hit-Testing, Vertex Dragging, Marquee Multi-Select, Dimension Input & Shortcuts */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  const TOOL_HINTS = {
    select: 'Click to select, Shift+Click or drag box for multi-select, drag vertex squares to reshape. Press <strong>Del</strong> to remove.',
    rect: '<strong>Fabric Rect:</strong> Click start corner & drag, or type <code>16, 28</code> (or <code>40cm, 70cm</code>) + <strong>Enter</strong>.',
    circle: '<strong>Fabric Circle:</strong> Click center & drag, or type diameter (e.g. <code>10cm</code>) + <strong>Enter</strong>.',
    polygon: '<strong>Fabric Polygon:</strong> Click vertices. Right-click or press <strong>Enter</strong> to close outline.',
    trace: '<strong>Conductive Trace:</strong> Click points to route. Aim & type length (e.g. <code>3.5"</code>) + <strong>Enter</strong>. Right-click to finish.',
    ledstrip: '<strong>LED Strip Maker:</strong> Click points along the strip path. Right-click or press <strong>Enter</strong> to generate WS2812 strip + 5V/GND rails.',
    insulate: '<strong>Insulation Bridge:</strong> Click any trace crossing to place a satin-stitch insulation patch.',
    component: '<strong>Place Component:</strong> Click canvas to drop. Press <strong>R</strong> to rotate 90 deg. Pick parts in the <strong>Parts</strong> tab.',
    measure: '<strong>Tape Measure:</strong> Click two points to measure distance & estimated conductive thread resistance.',
    pan: '<strong>Pan:</strong> Drag canvas to pan. Scroll wheel to zoom.'
  };

  class ToolController {
    constructor(ctx) {
      this.ctx = ctx; // { canvas, store, renderer, ui, inspector, redraw, showToast, openModal, toggleModal, zoomBy, actions }
      this.vcbBox = document.getElementById('vcb-box');
      this.vcbLabel = document.getElementById('vcb-label');
      this.vcbInput = document.getElementById('vcb-input');
      this.toolHint = document.getElementById('tool-hint');
      this.stripBar = document.getElementById('strip-bar');

      this._bindToolButtons();
      this._bindCanvasEvents();
      this._bindVcbEvents();
      this._bindKeyboardEvents();
    }

    _getDefaultCursor() {
      const tool = this.ctx.ui.tool;
      return tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
    }

    _clearDraft() {
      const { ui } = this.ctx;
      ui.draftStart = null;
      ui.draftPoints = [];
      ui.marquee = null;
      this.vcbInput.value = '';
      this.vcbBox.classList.remove('active');
    }

    _finishActiveDraft() {
      const { ui } = this.ctx;
      if (ui.tool === 'trace' && ui.draftPoints.length >= 2) { this.finishTraceDraft(); return true; }
      if (ui.tool === 'ledstrip' && ui.draftPoints.length >= 2) { this.finishLedStripDraft(); return true; }
      if (ui.tool === 'polygon' && ui.draftPoints.length >= 3) { this.finishPolygonDraft(); return true; }
      return false;
    }

    setTool(tool) {
      if (!tool) return;
      const { ui, canvas, redraw } = this.ctx;
      ui.tool = tool;
      this._clearDraft();
      document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tool === tool);
      });
      this.toolHint.innerHTML = TOOL_HINTS[tool] || '';
      this.stripBar.classList.toggle('hidden', tool !== 'ledstrip');
      canvas.style.cursor = this._getDefaultCursor();

      if (tool === 'rect') {
        this.vcbLabel.textContent = 'W, H';
        this.vcbInput.placeholder = '16, 28 or 40cm, 70cm';
      } else if (tool === 'circle') {
        this.vcbLabel.textContent = 'Diameter';
        this.vcbInput.placeholder = 'e.g. 4" or 10cm';
      } else if (tool === 'trace') {
        this.vcbLabel.textContent = 'Leg Length';
        this.vcbInput.placeholder = 'e.g. 3.5" or 90mm';
      } else {
        this.vcbLabel.textContent = 'Dimensions';
        this.vcbInput.placeholder = 'e.g. 16, 28';
      }
      redraw();
    }

    _bindToolButtons() {
      // Only bind buttons that actually have data-tool (excludes #btn-tool-svg!)
      document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
        btn.addEventListener('click', () => this.setTool(btn.dataset.tool));
      });
    }

    _getCanvasMouse(e) {
      const rect = this.ctx.canvas.getBoundingClientRect();
      return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
    }

    _computeSnappedPoint(worldPt) {
      const { store, renderer, ui } = this.ctx;
      const Geo = E.Geometry;
      const Comp = E.Components;
      let pt = worldPt;
      const angleLock = store.doc.settings.snaps.angle45 !== ui.shiftDown;
      if (angleLock && (ui.tool === 'trace' || ui.tool === 'polygon' || ui.tool === 'ledstrip') && ui.draftPoints.length > 0) {
        pt = Geo.constrainAngle45(ui.draftPoints[ui.draftPoints.length - 1], worldPt);
      }
      // Exclude dragged objects / vertex from snap targets so dragging never snaps onto itself!
      let exclude = null;
      if (ui.dragItems && ui.dragItems.length) {
        exclude = { ids: new Set(ui.dragItems.map((it) => it.ref.id)) };
      } else if (ui.dragVertex) {
        exclude = { vertex: ui.dragVertex };
      }
      return Geo.findSnapPoint(pt, store.doc, renderer.view.zoom, (id) => Comp.getDefById(id, store.doc), exclude);
    }

    _hitTestVertex(worldPt) {
      const { store, renderer } = this.ctx;
      const Geo = E.Geometry;
      if (store.selections.length !== 1) return null;
      const ref = store.selections[0];
      const layer = ref.kind === 'trace' ? store.doc.layers.traces : store.doc.layers.outline;
      if (!layer || !layer.visible || layer.locked) return null;
      const pts = Geo.getEditablePoints(store.doc, ref);
      if (!pts) return null;
      const tolMm = Math.max(3.5, 9 / renderer.view.zoom);
      for (let i = 0; i < pts.length; i++) {
        if (Geo.dist(worldPt, pts[i]) <= tolMm) {
          return { ref, index: i };
        }
      }
      return null;
    }

    _hitTest(worldPt) {
      const { store, renderer } = this.ctx;
      const Geo = E.Geometry;
      const Comp = E.Components;
      const tolMm = Math.max(4, 10 / renderer.view.zoom);
      const doc = store.doc;

      if (doc.layers.insulation.visible && !doc.layers.insulation.locked) {
        for (let i = doc.insulations.length - 1; i >= 0; i--) {
          const ins = doc.insulations[i];
          if (Geo.dist(worldPt, ins) <= Math.max(tolMm, (ins.size || 7.5) * 0.6)) {
            return { kind: 'insulation', id: ins.id };
          }
        }
      }
      if (doc.layers.components.visible && !doc.layers.components.locked) {
        for (let i = doc.components.length - 1; i >= 0; i--) {
          const comp = doc.components[i];
          const def = Comp.getDefById(comp.defId, doc);
          const local = Geo.rotatePoint(worldPt.x - comp.x, worldPt.y - comp.y, -(comp.rotation || 0));
          if (Math.abs(local.x) <= def.width / 2 + 2 && Math.abs(local.y) <= def.height / 2 + 2) {
            return { kind: 'component', id: comp.id };
          }
        }
      }
      if (doc.layers.traces.visible && !doc.layers.traces.locked) {
        for (let i = doc.traces.length - 1; i >= 0; i--) {
          const tr = doc.traces[i];
          for (let s = 0; s < tr.points.length - 1; s++) {
            if (Geo.distToSegment(worldPt, tr.points[s], tr.points[s + 1]) <= tolMm) {
              return { kind: 'trace', id: tr.id };
            }
          }
        }
      }
      if (doc.layers.outline.visible && !doc.layers.outline.locked) {
        for (let i = doc.outlines.length - 1; i >= 0; i--) {
          const ol = doc.outlines[i];
          if (ol.type === 'circle') {
            if (Math.abs(Geo.dist(worldPt, { x: ol.x, y: ol.y }) - ol.r) <= tolMm) {
              return { kind: 'outline', id: ol.id };
            }
          } else {
            for (const [a, b] of Geo.getOutlineSegments(ol)) {
              if (Geo.distToSegment(worldPt, a, b) <= tolMm) {
                return { kind: 'outline', id: ol.id };
              }
            }
          }
        }
      }
      return null;
    }

    _selectInMarquee(start, end, additive) {
      const { store } = this.ctx;
      const minX = Math.min(start.x, end.x);
      const maxX = Math.max(start.x, end.x);
      const minY = Math.min(start.y, end.y);
      const maxY = Math.max(start.y, end.y);
      const inBox = (x, y) => x >= minX && x <= maxX && y >= minY && y <= maxY;
      const hits = additive ? store.selections.slice() : [];
      const addHit = (kind, id) => {
        if (!hits.some((h) => h.kind === kind && h.id === id)) hits.push({ kind, id });
      };
      const doc = store.doc;

      if (doc.layers.components.visible && !doc.layers.components.locked) {
        for (const c of doc.components) {
          if (inBox(c.x, c.y)) addHit('component', c.id);
        }
      }
      if (doc.layers.traces.visible && !doc.layers.traces.locked) {
        for (const t of doc.traces) {
          if (t.points.some((p) => inBox(p.x, p.y))) addHit('trace', t.id);
        }
        for (const sp of doc.splicePads || []) {
          if (inBox(sp.x, sp.y)) addHit('splicePad', sp.id);
        }
      }
      if (doc.layers.insulation.visible && !doc.layers.insulation.locked) {
        for (const ins of doc.insulations) {
          if (inBox(ins.x, ins.y)) addHit('insulation', ins.id);
        }
      }
      store.setSelections(hits);
    }

    _bindCanvasEvents() {
      const { canvas, store, renderer, ui, inspector, redraw, zoomBy } = this.ctx;
      const Geo = E.Geometry;
      const State = E.State;
      const Comp = E.Components;

      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const { sx, sy } = this._getCanvasMouse(e);
        zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, sx, sy);
      }, { passive: false });

      canvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!this._finishActiveDraft()) {
          this._clearDraft();
          redraw();
        }
      });

      canvas.addEventListener('mousedown', (e) => {
        const { sx, sy } = this._getCanvasMouse(e);
        if (e.button === 1 || ui.tool === 'pan' || ui.spaceDown) {
          ui.isPanning = true;
          ui.panStart = { sx, sy, ox: renderer.view.offsetX, oy: renderer.view.offsetY };
          canvas.style.cursor = 'grabbing';
          return;
        }
        if (e.button !== 0) return;

        const world = renderer.screenToWorld(sx, sy);
        const snapped = this._computeSnappedPoint(world);
        ui.cursorWorld = world;
        ui.cursorSnap = snapped;

        if (ui.tool === 'select') {
          // 1. Check vertex handle drag first
          const vHit = this._hitTestVertex(world);
          if (vHit) {
            ui.dragVertex = vHit;
            ui.dragMoved = false;
            return;
          }

          // 2. Hit test objects
          const hit = this._hitTest(world);
          if (hit) {
            if (e.shiftKey) {
              store.toggleSelection(hit);
            } else if (!store.isSelected(hit.kind, hit.id)) {
              store.selection = hit;
            }
            // Capture pre-drag snapshots of all selected objects (history pushed lazily on first move!)
            ui.dragItems = store.getSelectedObjects().map(({ ref, obj }) => ({
              ref,
              orig: JSON.parse(JSON.stringify(obj))
            }));
            ui.dragStartWorld = snapped;
            ui.dragMoved = false;
            inspector.renderProps();
          } else {
            if (!e.shiftKey) store.setSelections([]);
            ui.marquee = { start: world, end: world, additive: e.shiftKey };
            inspector.renderProps();
          }
          redraw();
        } else if (ui.tool === 'rect') {
          if (!ui.draftStart) {
            ui.draftStart = { x: snapped.x, y: snapped.y };
            this.vcbBox.classList.add('active');
          } else {
            this.commitRect(ui.draftStart, snapped);
          }
          redraw();
        } else if (ui.tool === 'circle') {
          if (!ui.draftStart) {
            ui.draftStart = { x: snapped.x, y: snapped.y };
            this.vcbBox.classList.add('active');
          } else {
            const r = Geo.dist(ui.draftStart, snapped);
            if (r > 1) this.commitCircle(ui.draftStart, r);
          }
          redraw();
        } else if (ui.tool === 'polygon') {
          if (ui.draftPoints.length >= 3 && Geo.dist(snapped, ui.draftPoints[0]) < Math.max(4, 12 / renderer.view.zoom)) {
            this.finishPolygonDraft();
          } else {
            ui.draftPoints.push({ x: snapped.x, y: snapped.y });
          }
          redraw();
        } else if (ui.tool === 'trace' || ui.tool === 'ledstrip') {
          ui.draftPoints.push({ x: snapped.x, y: snapped.y });
          if (ui.tool === 'trace') this.vcbBox.classList.add('active');
          redraw();
        } else if (ui.tool === 'insulate') {
          store.commit((d) => {
            const ins = { id: State.uid('ins'), x: snapped.x, y: snapped.y, size: 7.5, label: 'Bridge' };
            d.insulations.push(ins);
            store.selection = { kind: 'insulation', id: ins.id };
          });
        } else if (ui.tool === 'component') {
          const def = Comp.getDefById(ui.activeComponentDefId, store.doc);
          store.commit((d) => {
            const count = d.components.length + 1;
            const inst = {
              id: State.uid('part'),
              defId: def.id,
              label: def.isMotor ? `M${count}` : `U${count}`,
              x: snapped.x,
              y: snapped.y,
              rotation: ui.hoverRotation || 0
            };
            d.components.push(inst);
            store.selection = { kind: 'component', id: inst.id };
          });
        } else if (ui.tool === 'measure') {
          ui.draftStart = ui.draftStart ? null : { x: snapped.x, y: snapped.y };
          redraw();
        }
      });

      canvas.addEventListener('mousemove', (e) => {
        const { sx, sy } = this._getCanvasMouse(e);
        if (ui.isPanning && ui.panStart) {
          renderer.view.offsetX = ui.panStart.ox + (sx - ui.panStart.sx);
          renderer.view.offsetY = ui.panStart.oy + (sy - ui.panStart.sy);
          redraw();
          return;
        }

        const world = renderer.screenToWorld(sx, sy);
        const snapped = this._computeSnappedPoint(world);
        ui.cursorWorld = world;
        ui.cursorSnap = snapped;
        ui.snapPoint = snapped;

        // Marquee selection box
        if (ui.marquee) {
          ui.marquee.end = world;
          redraw();
          return;
        }

        // Vertex handle dragging (push pre-mutation history ONCE on first move)
        if (ui.dragVertex) {
          if (!ui.dragMoved) {
            store.pushHistory();
            ui.dragMoved = true;
          }
          const target = store.getObjectByRef(ui.dragVertex.ref);
          if (target && target.points && target.points[ui.dragVertex.index]) {
            target.points[ui.dragVertex.index] = { x: snapped.x, y: snapped.y };
            store._docVersion++;
            redraw();
          }
          return;
        }

        // Object dragging (push pre-mutation history ONCE on first actual movement!)
        if (ui.dragItems && ui.dragStartWorld) {
          const dx = snapped.x - ui.dragStartWorld.x;
          const dy = snapped.y - ui.dragStartWorld.y;
          if (!ui.dragMoved && Math.hypot(dx, dy) < 0.05) return;
          if (!ui.dragMoved) {
            store.pushHistory();
            ui.dragMoved = true;
          }
          for (const { ref, orig } of ui.dragItems) {
            const target = store.getObjectByRef(ref);
            State.translateObject(ref.kind, target, orig, dx, dy);
          }
          store._docVersion++;
          redraw();
          return;
        }

        // Live VCB readout while drawing
        if (document.activeElement !== this.vcbInput) {
          const unit = store.doc.settings.unit;
          if (ui.tool === 'rect' && ui.draftStart) {
            this.vcbInput.value = `${Geo.mmToUnit(Math.abs(snapped.x - ui.draftStart.x), unit).toFixed(2)}, ${Geo.mmToUnit(Math.abs(snapped.y - ui.draftStart.y), unit).toFixed(2)}`;
          } else if (ui.tool === 'circle' && ui.draftStart) {
            this.vcbInput.value = Geo.mmToUnit(Geo.dist(ui.draftStart, snapped) * 2, unit).toFixed(2);
          } else if (ui.tool === 'trace' && ui.draftPoints.length > 0) {
            this.vcbInput.value = Geo.mmToUnit(Geo.dist(ui.draftPoints[ui.draftPoints.length - 1], snapped), unit).toFixed(2);
          }
        }

        redraw();
      });

      window.addEventListener('mouseup', () => {
        if (ui.isPanning) {
          ui.isPanning = false;
          ui.panStart = null;
          canvas.style.cursor = this._getDefaultCursor();
        }
        if (ui.marquee) {
          const m = ui.marquee;
          ui.marquee = null;
          const screenDist = Geo.dist(m.start, m.end) * renderer.view.zoom;
          if (screenDist > 5) {
            this._selectInMarquee(m.start, m.end, !!m.additive);
            inspector.renderProps();
          }
          redraw();
        }
        if (ui.dragVertex || ui.dragItems) {
          const moved = ui.dragMoved;
          ui.dragVertex = null;
          ui.dragItems = null;
          ui.dragStartWorld = null;
          ui.dragMoved = false;
          if (moved) {
            store.scheduleAutosave();
            store.notify();
          }
        }
      });
    }

    commitRect(a, b) {
      const { store, ui } = this.ctx;
      const Geo = E.Geometry;
      const State = E.State;
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const w = Math.abs(b.x - a.x);
      const h = Math.abs(b.y - a.y);
      if (w < 1 || h < 1) return;
      const unit = store.doc.settings.unit;
      store.commit((d) => {
        const ol = {
          id: State.uid('ol'),
          type: 'rect',
          name: `Outline ${Geo.formatUnit(w, unit, true)}x${Geo.formatUnit(h, unit, true)}`,
          x, y, w, h,
          hemMarginMm: d.settings.defaultHemMarginMm ?? 12.7
        };
        d.outlines.push(ol);
        store.selection = { kind: 'outline', id: ol.id };
      });
      ui.draftStart = null;
      this.vcbInput.value = '';
      this.vcbBox.classList.remove('active');
    }

    commitCircle(center, r) {
      const { store, ui } = this.ctx;
      const Geo = E.Geometry;
      const State = E.State;
      const unit = store.doc.settings.unit;
      store.commit((d) => {
        const ol = {
          id: State.uid('ol'),
          type: 'circle',
          name: `Circle Dia ${Geo.formatUnit(r * 2, unit, true)}`,
          x: center.x, y: center.y, r,
          hemMarginMm: d.settings.defaultHemMarginMm ?? 12.7
        };
        d.outlines.push(ol);
        store.selection = { kind: 'outline', id: ol.id };
      });
      ui.draftStart = null;
      this.vcbInput.value = '';
      this.vcbBox.classList.remove('active');
    }

    finishPolygonDraft() {
      const { store, ui } = this.ctx;
      const State = E.State;
      if (ui.draftPoints.length < 3) return;
      const pts = ui.draftPoints.map((p) => ({ x: p.x, y: p.y }));
      store.commit((d) => {
        const ol = {
          id: State.uid('ol'),
          type: 'polygon',
          name: `Polygon (${pts.length} pts)`,
          points: pts,
          hemMarginMm: d.settings.defaultHemMarginMm ?? 12.7
        };
        d.outlines.push(ol);
        store.selection = { kind: 'outline', id: ol.id };
      });
      ui.draftPoints = [];
    }

    finishTraceDraft() {
      const { store, ui } = this.ctx;
      const State = E.State;
      if (ui.draftPoints.length < 2) return;
      const pts = ui.draftPoints.map((p) => ({ x: p.x, y: p.y }));
      store.commit((d) => {
        const tr = State.createTrace(d, { points: pts });
        d.traces.push(tr);
        store.selection = { kind: 'trace', id: tr.id };
      });
      ui.draftPoints = [];
      this.vcbInput.value = '';
      this.vcbBox.classList.remove('active');
    }

    finishLedStripDraft() {
      const { store, ui, showToast } = this.ctx;
      const Gen = E.Generator;
      if (ui.draftPoints.length < 2) return;
      const pts = ui.draftPoints.map((p) => ({ x: p.x, y: p.y }));
      let res = { ledCount: 0, traceCount: 0 };
      store.commit((d) => {
        res = Gen.generateLedStrip(d, pts, {
          spacingMm: parseFloat(document.getElementById('st-spacing').value) || 30,
          railWidthMm: parseFloat(document.getElementById('st-width').value) || 30,
          passes: parseInt(document.getElementById('st-passes').value, 10) || 2,
          splice: document.getElementById('st-splice').value || 'start'
        });
      });
      ui.draftPoints = [];
      this.vcbInput.value = '';
      this.vcbBox.classList.remove('active');
      showToast(`Generated LED Strip: ${res.ledCount} WS2812 LEDs, ${res.traceCount} traces`);
    }

    _bindVcbEvents() {
      const { store, renderer, ui, redraw, showToast } = this.ctx;
      const Geo = E.Geometry;

      this.vcbInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          this.vcbInput.blur();
          this.vcbInput.value = '';
          ui.draftStart = null;
          ui.draftPoints = [];
          this.vcbBox.classList.remove('active');
          redraw();
          return;
        }
        if (e.key !== 'Enter') return;
        e.preventDefault();

        const raw = this.vcbInput.value.trim();
        const unit = store.doc.settings.unit;

        if (ui.tool === 'rect') {
          const pair = Geo.parseDimensionPair(raw, unit);
          if (!pair || pair.w <= 0 || pair.h <= 0) {
            showToast('Type dimensions like "16, 28", "40cm, 70cm", or "400mm, 700mm"');
            return;
          }
          const hadDraftStart = !!ui.draftStart;
          const origin = ui.draftStart || { x: 0, y: 0 };
          const dirX = hadDraftStart && ui.cursorSnap.x < ui.draftStart.x ? -1 : 1;
          const dirY = hadDraftStart && ui.cursorSnap.y < ui.draftStart.y ? -1 : 1;
          this.commitRect(origin, { x: origin.x + pair.w * dirX, y: origin.y + pair.h * dirY });
          if (!hadDraftStart) renderer.fitToDocument(store.doc);
          this.vcbInput.blur();
          redraw();
          showToast(`Created ${Geo.formatUnit(pair.w, unit)} x ${Geo.formatUnit(pair.h, unit)} outline`);
        } else if (ui.tool === 'circle') {
          const dia = Geo.parseDimension(raw, unit);
          if (!dia || dia <= 0) {
            showToast('Type diameter like "4\\"" or "10cm"');
            return;
          }
          const hadDraftStart = !!ui.draftStart;
          this.commitCircle(ui.draftStart || { x: 0, y: 0 }, dia / 2);
          if (!hadDraftStart) renderer.fitToDocument(store.doc);
          this.vcbInput.blur();
          redraw();
          showToast(`Created Dia ${Geo.formatUnit(dia, unit)} circle outline`);
        } else if (ui.tool === 'trace' && ui.draftPoints.length > 0) {
          if (!raw) {
            this.finishTraceDraft();
            this.vcbInput.blur();
            return;
          }
          const lenMm = Geo.parseDimension(raw, unit);
          if (!lenMm || lenMm <= 0) return;
          const last = ui.draftPoints[ui.draftPoints.length - 1];
          const dx = ui.cursorSnap.x - last.x;
          const dy = ui.cursorSnap.y - last.y;
          const mag = Math.hypot(dx, dy);
          const ux = mag > 1e-4 ? dx / mag : 1;
          const uy = mag > 1e-4 ? dy / mag : 0;
          ui.draftPoints.push({ x: last.x + ux * lenMm, y: last.y + uy * lenMm });
          this.vcbInput.value = '';
          this.vcbInput.blur();
          redraw();
          showToast(`Added ${Geo.formatUnit(lenMm, unit)} trace leg`);
        } else if (ui.tool === 'select' && store.selection?.kind === 'outline') {
          const obj = store.getSelectedObject();
          if (obj && obj.type === 'rect') {
            const pair = Geo.parseDimensionPair(raw, unit);
            if (pair && pair.w > 0 && pair.h > 0) {
              store.commit((d) => {
                const target = d.outlines.find((o) => o.id === obj.id);
                if (target) { target.w = pair.w; target.h = pair.h; }
              });
              this.vcbInput.value = '';
              this.vcbInput.blur();
              showToast(`Resized outline to ${Geo.formatUnit(pair.w, unit)} x ${Geo.formatUnit(pair.h, unit)}`);
            }
          }
        }
      });
    }

    _bindKeyboardEvents() {
      const { store, renderer, ui, redraw, showToast, openModal, toggleModal, zoomBy, actions } = this.ctx;

      window.addEventListener('keydown', (e) => {
        if (e.key === 'Shift') ui.shiftDown = true;
        if (e.key === ' ') ui.spaceDown = true;

        if (e.key === 'F1') {
          e.preventDefault();
          toggleModal('modal-manual');
          return;
        }

        // If any modal is open, Escape closes it and all canvas shortcuts are blocked
        const openModalEl = document.querySelector('.modal-backdrop:not(.hidden)');
        if (openModalEl) {
          if (e.key === 'Escape') {
            e.preventDefault();
            openModalEl.classList.add('hidden');
          }
          return;
        }

        const tag = document.activeElement?.tagName;
        const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
        const mod = e.ctrlKey || e.metaKey;

        if (mod && e.key.toLowerCase() === 's') {
          e.preventDefault();
          actions.saveJson();
          return;
        }

        if (inInput) return;

        if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
          e.preventDefault();
          ui.dragItems = null;
          ui.dragVertex = null;
          store.undo();
          return;
        }
        if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
          e.preventDefault();
          ui.dragItems = null;
          ui.dragVertex = null;
          store.redo();
          return;
        }
        if (mod && e.key.toLowerCase() === 'n') {
          e.preventDefault();
          actions.newBlank();
          return;
        }
        if (mod && e.key.toLowerCase() === 'd') {
          e.preventDefault();
          const n = store.duplicateSelected();
          if (n) showToast(`Duplicated ${n} item${n > 1 ? 's' : ''}`);
          return;
        }

        // Automatic numeric capture into Dimension Box
        if (/^[0-9.]$/.test(e.key) && ['rect', 'circle', 'trace', 'select'].includes(ui.tool)) {
          this.vcbInput.focus();
          this.vcbInput.value = '';
          this.vcbBox.classList.add('active');
          return;
        }

        const k = e.key.toLowerCase();
        if (k === 'escape') {
          if (ui.draftStart || ui.draftPoints.length > 0) {
            this._clearDraft();
            redraw();
          } else {
            this.setTool('select');
          }
        } else if (k === 'enter') {
          this._finishActiveDraft();
        } else if (k === 'delete' || k === 'backspace') {
          if (store.deleteSelected()) showToast('Deleted selection');
        } else if (e.key === '+' || e.key === '=') {
          zoomBy(1.25);
        } else if (e.key === '-') {
          zoomBy(0.8);
        } else if (k === 'v') {
          this.setTool('select');
        } else if (k === 'r') {
          if (ui.tool === 'component') {
            ui.hoverRotation = (ui.hoverRotation + 90) % 360;
            redraw();
          } else if (ui.tool === 'select' && store.selection?.kind === 'component') {
            store.commit((d) => {
              const c = d.components.find((x) => x.id === store.selection.id);
              if (c) c.rotation = ((c.rotation || 0) + 90) % 360;
            });
          } else {
            this.setTool('rect');
          }
        } else if (k === 'c') {
          this.setTool('circle');
        } else if (k === 'p') {
          this.setTool('polygon');
        } else if (k === 's') {
          openModal('modal-svg-import');
        } else if (k === 'l') {
          this.setTool('trace');
        } else if (k === 'k') {
          this.setTool('ledstrip');
        } else if (k === 'i') {
          this.setTool('insulate');
        } else if (k === 'a') {
          this.setTool('component');
        } else if (k === 'm') {
          this.setTool('measure');
        } else if (k === 'h') {
          this.setTool('pan');
        } else if (k === 'f') {
          renderer.fitToDocument(store.doc);
          redraw();
        }
      });

      window.addEventListener('keyup', (e) => {
        if (e.key === 'Shift') ui.shiftDown = false;
        if (e.key === ' ') ui.spaceDown = false;
      });

      window.addEventListener('blur', () => {
        ui.shiftDown = false;
        ui.spaceDown = false;
      });
    }
  }

  E.Tools = { ToolController };
})(typeof window !== 'undefined' ? window : globalThis);
