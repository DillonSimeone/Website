/* js/renderer.js - HiDPI Dark/Light PCB/E-Textile Canvas Renderer & Part Previewer */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  const RULER_SIZE = 22;

  /**
   * Shared component body drawing used by both main canvas and Parts panel thumbnails.
   */
  function drawComponentBody(ctx, def, scale, opts) {
    const isSel = !!(opts && opts.isSel);
    const showPinLabels = !!(opts && opts.showPinLabels);
    const isLight = !!(opts && opts.isLight);

    ctx.fillStyle = def.bodyColor || '#141920';
    ctx.strokeStyle = isSel ? '#58a6ff' : def.accentColor || '#58a6ff';
    ctx.lineWidth = isSel ? 2.4 : 1.35;
    ctx.beginPath();
    def.outline.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x * scale, pt.y * scale);
      else ctx.lineTo(pt.x * scale, pt.y * scale);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (def.isMotor && def.motorDia) {
      const r = (def.motorDia / 2) * scale;
      ctx.fillStyle = '#2b3340';
      ctx.strokeStyle = '#9aa7b8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(240, 180, 41, 0.55)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (def.ledPositions && def.ledPositions.length > 0) {
      for (const lp of def.ledPositions) {
        const lx = lp.x * scale;
        const ly = lp.y * scale;
        const lr = Math.max(1.8, 1.45 * scale);
        ctx.fillStyle = '#39c5cf';
        ctx.beginPath();
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
        ctx.fill();
        if (scale >= 0.8) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(lx, ly, lr * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    for (const pin of def.pins || []) {
      const px = pin.x * scale;
      const py = pin.y * scale;
      const pr = Math.max(2.0, ((pin.diameter || 2.8) / 2) * scale);
      ctx.fillStyle = '#d2996e';
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0d1117';
      ctx.beginPath();
      ctx.arc(px, py, pr * 0.46, 0, Math.PI * 2);
      ctx.fill();

      if (showPinLabels && scale >= 1.2 && pin.label) {
        const outsideTop = pin.y - (pin.diameter || 2.8) / 2 < -(def.height || 12) * 0.35;
        ctx.fillStyle = isLight && outsideTop ? '#1f2328' : '#e6edf3';
        ctx.font = `${Math.max(8, Math.min(11, 2.3 * scale))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pin.label, px, py - pr - 5);
      }
    }
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.view = { offsetX: 60, offsetY: 50, zoom: 1.0 };
      this.dpr = window.devicePixelRatio || 1;
      this.width = 800;
      this.height = 600;
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.max(1, Math.floor(rect.width * this.dpr));
      this.canvas.height = Math.max(1, Math.floor(rect.height * this.dpr));
      this.width = rect.width;
      this.height = rect.height;
    }

    worldToScreen(wx, wy) {
      return {
        x: wx * this.view.zoom + this.view.offsetX,
        y: wy * this.view.zoom + this.view.offsetY
      };
    }

    screenToWorld(sx, sy) {
      return {
        x: (sx - this.view.offsetX) / this.view.zoom,
        y: (sy - this.view.offsetY) / this.view.zoom
      };
    }

    panToPoint(wx, wy, minZoom) {
      if (minZoom && this.view.zoom < minZoom) {
        this.view.zoom = Math.min(25, minZoom);
      }
      this.view.offsetX = this.width / 2 - wx * this.view.zoom;
      this.view.offsetY = this.height / 2 - wy * this.view.zoom;
    }

    fitToDocument(doc) {
      const Geo = E.Geometry;
      const b = Geo.getDocumentBounds(doc) || { minX: -20, minY: -20, maxX: 420, maxY: 720 };
      const padPx = 56;
      const availW = Math.max(100, this.width - RULER_SIZE - padPx * 2);
      const availH = Math.max(100, this.height - RULER_SIZE - padPx * 2);
      const worldW = Math.max(20, b.maxX - b.minX);
      const worldH = Math.max(20, b.maxY - b.minY);
      this.view.zoom = Math.max(0.15, Math.min(25, Math.min(availW / worldW, availH / worldH)));
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      this.view.offsetX = RULER_SIZE + (this.width - RULER_SIZE) / 2 - cx * this.view.zoom;
      this.view.offsetY = RULER_SIZE + (this.height - RULER_SIZE) / 2 - cy * this.view.zoom;
    }

    render(doc, uiState, elecReport) {
      const ctx = this.ctx;
      const Comp = E.Components;
      const isLight = doc.settings.theme === 'light';
      const showRulers = doc.settings.showRulers !== false;
      const rSize = showRulers ? RULER_SIZE : 0;

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      ctx.fillStyle = isLight ? '#f3f5f8' : '#0d1117';
      ctx.fillRect(0, 0, this.width, this.height);

      ctx.save();
      ctx.beginPath();
      ctx.rect(rSize, rSize, this.width - rSize, this.height - rSize);
      ctx.clip();

      this._drawGrid(ctx, doc, isLight, rSize);
      if (doc.layers.outline.visible) this._drawOutlines(ctx, doc, uiState, isLight);
      this._drawHoopOverlay(ctx, doc, isLight);
      if (doc.layers.traces.visible) this._drawTraces(ctx, doc, uiState, isLight);
      if (doc.layers.traces.visible) this._drawSplicePads(ctx, doc);
      if (doc.settings.showTravelLines !== false) this._drawTravelLines(ctx, doc);
      if (doc.layers.insulation.visible) this._drawInsulationsAndCrossings(ctx, doc, uiState, elecReport);
      if (doc.layers.components.visible) this._drawComponents(ctx, doc, uiState, isLight);
      if (doc.layers.dimensions.visible) this._drawOutlineDimensions(ctx, doc, isLight);
      this._drawVertexHandles(ctx, doc, uiState);
      this._drawToolPreview(ctx, doc, uiState, Comp, isLight);

      if (uiState.marquee) {
        this._drawMarquee(ctx, uiState.marquee);
      }
      if (uiState.snapPoint && uiState.snapPoint.type !== 'none') {
        this._drawSnapReticle(ctx, uiState.snapPoint);
      }

      ctx.restore();

      if (showRulers) this._drawRulers(ctx, doc, uiState.cursorWorld, isLight);

      ctx.restore();
    }

    /**
     * Batched grid rendering: only 3 stroke calls total (minor, major, origin).
     */
    _drawGrid(ctx, doc, isLight, rSize) {
      const gMm = doc.settings.gridSizeMm || 6.35;
      const z = this.view.zoom;
      let stepMm = gMm;
      while (stepMm * z < 8) stepMm *= 2;
      const majorEvery = doc.settings.unit === 'in' ? 4 : 5;

      const topLeft = this.screenToWorld(rSize, rSize);
      const botRight = this.screenToWorld(this.width, this.height);

      const startX = Math.floor(topLeft.x / stepMm) * stepMm;
      const endX = Math.ceil(botRight.x / stepMm) * stepMm;
      const startY = Math.floor(topLeft.y / stepMm) * stepMm;
      const endY = Math.ceil(botRight.y / stepMm) * stepMm;

      const minor = new Path2D();
      const major = new Path2D();
      const origin = new Path2D();

      for (let x = startX; x <= endX + 1e-6; x += stepMm) {
        const sx = Math.round(x * z + this.view.offsetX) + 0.5;
        const idx = Math.round(x / stepMm);
        const path = idx === 0 ? origin : idx % majorEvery === 0 ? major : minor;
        path.moveTo(sx, rSize);
        path.lineTo(sx, this.height);
      }
      for (let y = startY; y <= endY + 1e-6; y += stepMm) {
        const sy = Math.round(y * z + this.view.offsetY) + 0.5;
        const idx = Math.round(y / stepMm);
        const path = idx === 0 ? origin : idx % majorEvery === 0 ? major : minor;
        path.moveTo(rSize, sy);
        path.lineTo(this.width, sy);
      }

      ctx.lineWidth = 1;
      ctx.strokeStyle = isLight ? 'rgba(31, 35, 40, 0.05)' : 'rgba(139, 148, 158, 0.055)';
      ctx.stroke(minor);
      ctx.strokeStyle = isLight ? 'rgba(31, 35, 40, 0.14)' : 'rgba(139, 148, 158, 0.14)';
      ctx.stroke(major);
      ctx.strokeStyle = isLight ? 'rgba(9, 105, 218, 0.35)' : 'rgba(88, 166, 255, 0.35)';
      ctx.stroke(origin);
    }

    _drawHoopOverlay(ctx, doc, isLight) {
      const State = E.State;
      const Geo = E.Geometry;
      const presetKey = doc.settings.hoopPreset;
      const preset = State.HOOP_PRESETS[presetKey];
      if (!preset || !preset.wMm || !preset.hMm) return;

      const b = Geo.getDocumentBounds(doc) || { minX: 0, minY: 0, maxX: preset.wMm, maxY: preset.hMm };
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      const topLeft = this.worldToScreen(cx - preset.wMm / 2, cy - preset.hMm / 2);
      const sw = preset.wMm * this.view.zoom;
      const sh = preset.hMm * this.view.zoom;

      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(154, 103, 0, 0.7)' : 'rgba(240, 180, 41, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(topLeft.x, topLeft.y, sw, sh);
      ctx.setLineDash([]);
      ctx.fillStyle = isLight ? '#9a6700' : '#f0b429';
      ctx.font = '600 10.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`HOOP: ${preset.label}`, topLeft.x + 4, topLeft.y - 4);
      ctx.restore();
    }

    _drawOutlines(ctx, doc, uiState, isLight) {
      const z = this.view.zoom;
      for (const ol of doc.outlines) {
        const isSel = uiState.isSelected('outline', ol.id);
        ctx.save();
        ctx.fillStyle = isLight ? 'rgba(210, 220, 232, 0.5)' : 'rgba(30, 40, 56, 0.42)';
        ctx.strokeStyle = isSel ? '#58a6ff' : isLight ? '#57606a' : '#8b949e';
        ctx.lineWidth = isSel ? 2.4 : 1.6;

        if (ol.type === 'rect') {
          const p = this.worldToScreen(ol.x, ol.y);
          ctx.fillRect(p.x, p.y, ol.w * z, ol.h * z);
          ctx.strokeRect(p.x, p.y, ol.w * z, ol.h * z);
          const hem = ol.hemMarginMm || 0;
          if (doc.layers.keepout.visible && hem > 0 && ol.w > hem * 2 && ol.h > hem * 2) {
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = isLight ? 'rgba(87, 96, 106, 0.45)' : 'rgba(139, 148, 158, 0.45)';
            ctx.lineWidth = 1;
            ctx.strokeRect(p.x + hem * z, p.y + hem * z, (ol.w - hem * 2) * z, (ol.h - hem * 2) * z);
            ctx.setLineDash([]);
          }
        } else if (ol.type === 'circle') {
          const p = this.worldToScreen(ol.x, ol.y);
          ctx.beginPath();
          ctx.arc(p.x, p.y, ol.r * z, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          const hem = ol.hemMarginMm || 0;
          if (doc.layers.keepout.visible && hem > 0 && ol.r > hem) {
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = isLight ? 'rgba(87, 96, 106, 0.45)' : 'rgba(139, 148, 158, 0.45)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(p.x, p.y, (ol.r - hem) * z, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        } else if (ol.type === 'polygon' && ol.points && ol.points.length >= 3) {
          ctx.beginPath();
          ol.points.forEach((pt, idx) => {
            const sp = this.worldToScreen(pt.x, pt.y);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    _drawOutlineDimensions(ctx, doc, isLight) {
      const Geo = E.Geometry;
      const unit = doc.settings.unit;
      ctx.save();
      ctx.font = '11px "JetBrains Mono", Consolas, monospace';
      const txtColor = isLight ? '#57606a' : '#9aa7b8';
      ctx.fillStyle = txtColor;
      ctx.strokeStyle = isLight ? 'rgba(87, 96, 106, 0.35)' : 'rgba(154, 167, 184, 0.35)';
      ctx.lineWidth = 1;

      for (const ol of doc.outlines) {
        const b = Geo.getOutlineBounds(ol);
        const topLeft = this.worldToScreen(b.minX, b.minY);
        const botRight = this.worldToScreen(b.maxX, b.maxY);

        const topY = topLeft.y - 12;
        ctx.beginPath();
        ctx.moveTo(topLeft.x, topY);
        ctx.lineTo(botRight.x, topY);
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(Geo.formatUnit(b.maxX - b.minX, unit), (topLeft.x + botRight.x) / 2, topY - 3);

        const leftX = topLeft.x - 12;
        ctx.beginPath();
        ctx.moveTo(leftX, topLeft.y);
        ctx.lineTo(leftX, botRight.y);
        ctx.stroke();
        ctx.save();
        ctx.translate(leftX - 4, (topLeft.y + botRight.y) / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(Geo.formatUnit(b.maxY - b.minY, unit), 0, 0);
        ctx.restore();

        if (ol.name) {
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillStyle = isLight ? 'rgba(87, 96, 106, 0.75)' : 'rgba(154, 167, 184, 0.65)';
          ctx.fillText(ol.name, topLeft.x + 8, topLeft.y + 6);
          ctx.fillStyle = txtColor;
        }
      }
      ctx.restore();
    }

    _drawTraces(ctx, doc, uiState, isLight) {
      const State = E.State;
      const Geo = E.Geometry;
      const z = this.view.zoom;
      const hlNet = uiState.highlightedNet;

      for (const tr of doc.traces) {
        if (!tr.points || tr.points.length < 2) continue;
        const isSel = uiState.isSelected('trace', tr.id);
        const isNetHl = !isSel && hlNet && tr.net && tr.net === hlNet;
        const needle = State.getNeedle(tr.needle);
        const passes = tr.passes || 2;
        const baseWidth = Math.max(1.6, Math.min(6, (0.6 + passes * 0.35) * Math.min(z, 2.2)));

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const tracePath = new Path2D();
        tr.points.forEach((pt, i) => {
          const sp = this.worldToScreen(pt.x, pt.y);
          if (i === 0) tracePath.moveTo(sp.x, sp.y);
          else tracePath.lineTo(sp.x, sp.y);
        });

        if (isSel || isNetHl) {
          ctx.strokeStyle = isSel ? 'rgba(88, 166, 255, 0.55)' : 'rgba(240, 180, 41, 0.42)';
          ctx.lineWidth = baseWidth + 6;
          ctx.stroke(tracePath);
        }

        ctx.strokeStyle = needle.color;
        ctx.lineWidth = baseWidth;
        ctx.stroke(tracePath);

        // Batched stitch ticks (single stroke per trace!)
        const stitchMm = tr.stitchLengthMm || 2.5;
        if (doc.settings.showStitchTicks !== false && stitchMm * z >= 5) {
          const tickPath = new Path2D();
          for (let i = 0; i < tr.points.length - 1; i++) {
            const a = tr.points[i];
            const b = tr.points[i + 1];
            const segLen = Geo.dist(a, b);
            const steps = Math.floor(segLen / stitchMm);
            if (steps < 2) continue;
            const nx = -(b.y - a.y) / segLen;
            const ny = (b.x - a.x) / segLen;
            for (let s = 1; s < steps; s++) {
              const t = (s * stitchMm) / segLen;
              const sp = this.worldToScreen(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
              tickPath.moveTo(sp.x - nx * (baseWidth * 0.45), sp.y - ny * (baseWidth * 0.45));
              tickPath.lineTo(sp.x + nx * (baseWidth * 0.45), sp.y + ny * (baseWidth * 0.45));
            }
          }
          ctx.strokeStyle = isLight ? 'rgba(255, 255, 255, 0.7)' : 'rgba(13, 17, 23, 0.65)';
          ctx.lineWidth = 1;
          ctx.stroke(tickPath);
        }

        const first = this.worldToScreen(tr.points[0].x, tr.points[0].y);
        const last = this.worldToScreen(tr.points[tr.points.length - 1].x, tr.points[tr.points.length - 1].y);
        ctx.fillStyle = needle.color;
        if (tr.tieIn) {
          ctx.beginPath();
          ctx.arc(first.x, first.y, Math.max(2.5, baseWidth * 0.7), 0, Math.PI * 2);
          ctx.fill();
        }
        if (tr.tieOut) {
          ctx.beginPath();
          ctx.arc(last.x, last.y, Math.max(2.5, baseWidth * 0.7), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    _drawSplicePads(ctx, doc) {
      const State = E.State;
      const z = this.view.zoom;
      for (const spPad of doc.splicePads || []) {
        const sp = this.worldToScreen(spPad.x, spPad.y);
        const r = Math.max(4, ((spPad.size || 5.5) * z) / 2);
        const needle = State.getNeedle(spPad.needle || 1);
        ctx.save();
        ctx.fillStyle = needle.color;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(sp.x - r, sp.y - r * 0.65, r * 2, r * 1.3);
        ctx.restore();
      }
    }

    /**
     * Draw thin machine jump/travel lines (matching nearest-neighbor DST stitch order per needle & insulation).
     */
    _drawTravelLines(ctx, doc) {
      const Geo = E.Geometry;
      const State = E.State;

      function sortNN(items, getPos) {
        if (items.length <= 1) return items.slice();
        const rem = items.slice();
        const out = [rem.shift()];
        while (rem.length > 0) {
          const lp = getPos(out[out.length - 1]);
          let bi = 0, bd = Infinity;
          for (let i = 0; i < rem.length; i++) {
            const d = Geo.dist(lp, getPos(rem[i]));
            if (d < bd) { bd = d; bi = i; }
          }
          out.push(rem.splice(bi, 1)[0]);
        }
        return out;
      }

      ctx.save();
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.globalAlpha = 0.45;

      if (doc.layers.traces.visible) {
        const byNeedle = new Map();
        for (const tr of doc.traces || []) {
          if (!tr.points || tr.points.length < 2) continue;
          const n = tr.needle || 1;
          if (!byNeedle.has(n)) byNeedle.set(n, []);
          byNeedle.get(n).push(tr);
        }
        for (const [needleId, list] of byNeedle.entries()) {
          const ordered = sortNN(list, (t) => t.points[0]);
          if (ordered.length < 2) continue;
          const path = new Path2D();
          for (let i = 0; i < ordered.length - 1; i++) {
            const a = ordered[i];
            const b = ordered[i + 1];
            const endPt = (a.passes || 2) % 2 === 0 ? a.points[0] : a.points[a.points.length - 1];
            const startPt = b.points[0];
            if (Geo.dist(endPt, startPt) < 0.5) continue;
            const sA = this.worldToScreen(endPt.x, endPt.y);
            const sB = this.worldToScreen(startPt.x, startPt.y);
            path.moveTo(sA.x, sA.y);
            path.lineTo(sB.x, sB.y);
          }
          ctx.strokeStyle = State.getNeedle(needleId).color;
          ctx.stroke(path);
        }
      }

      if (doc.layers.insulation.visible && doc.insulations && doc.insulations.length > 1) {
        const orderedIns = sortNN(doc.insulations, (ins) => ins);
        const path = new Path2D();
        for (let i = 0; i < orderedIns.length - 1; i++) {
          const sA = this.worldToScreen(orderedIns[i].x, orderedIns[i].y);
          const sB = this.worldToScreen(orderedIns[i + 1].x, orderedIns[i + 1].y);
          path.moveTo(sA.x, sA.y);
          path.lineTo(sB.x, sB.y);
        }
        ctx.strokeStyle = '#f0883e';
        ctx.stroke(path);
      }

      ctx.setLineDash([]);
      ctx.restore();
    }

    _drawInsulationsAndCrossings(ctx, doc, uiState, elecReport) {
      const z = this.view.zoom;
      for (const ins of doc.insulations || []) {
        const isSel = uiState.isSelected('insulation', ins.id);
        const sp = this.worldToScreen(ins.x, ins.y);
        const r = Math.max(5, ((ins.size || 7.5) * z) / 2);
        ctx.save();
        ctx.fillStyle = 'rgba(240, 136, 62, 0.28)';
        ctx.strokeStyle = isSel ? '#58a6ff' : '#f0883e';
        ctx.lineWidth = isSel ? 2.2 : 1.4;
        ctx.fillRect(sp.x - r, sp.y - r, r * 2, r * 2);
        ctx.strokeRect(sp.x - r, sp.y - r, r * 2, r * 2);
        ctx.strokeStyle = 'rgba(240, 136, 62, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sp.x - r + 2, sp.y + r - 2);
        ctx.lineTo(sp.x + r - 2, sp.y - r + 2);
        ctx.stroke();
        ctx.restore();
      }

      if (elecReport && elecReport.crossings) {
        for (const c of elecReport.crossings) {
          if (c.insulated) continue;
          const sp = this.worldToScreen(c.x, c.y);
          ctx.save();
          ctx.fillStyle = 'rgba(248, 81, 73, 0.25)';
          ctx.strokeStyle = '#f85149';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(sp.x - 4, sp.y - 4);
          ctx.lineTo(sp.x + 4, sp.y + 4);
          ctx.moveTo(sp.x + 4, sp.y - 4);
          ctx.lineTo(sp.x - 4, sp.y + 4);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    _drawComponents(ctx, doc, uiState, isLight) {
      const Comp = E.Components;
      for (const comp of doc.components) {
        const def = Comp.getDefById(comp.defId, doc);
        const isSel = uiState.isSelected('component', comp.id);
        this.drawComponentInstance(ctx, comp, def, isSel, 1.0, isLight);
      }
    }

    drawComponentInstance(ctx, comp, def, isSel, alpha, isLight) {
      const z = this.view.zoom;
      const sp = this.worldToScreen(comp.x, comp.y);
      ctx.save();
      ctx.globalAlpha = alpha != null ? alpha : 1.0;
      ctx.translate(sp.x, sp.y);
      ctx.rotate(((comp.rotation || 0) * Math.PI) / 180);

      drawComponentBody(ctx, def, z, { isSel, showPinLabels: true, isLight });

      if (z >= 0.45 && (comp.label || def.name)) {
        const labelOutside = !def.isMotor;
        ctx.fillStyle = isSel ? (isLight ? '#0969da' : '#58a6ff') : (isLight && labelOutside ? '#1f2328' : '#e6edf3');
        ctx.font = `600 ${Math.max(9, Math.min(12, 3.2 * z))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(comp.label || def.name, 0, def.isMotor ? 0 : (def.height * z) / 2 + 9);
      }
      ctx.restore();
    }

    _drawVertexHandles(ctx, doc, uiState) {
      if (uiState.selections.length !== 1) return;
      const pts = E.Geometry.getEditablePoints(doc, uiState.selections[0]);
      if (!pts) return;

      ctx.save();
      for (const pt of pts) {
        const sp = this.worldToScreen(pt.x, pt.y);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2f81f7';
        ctx.lineWidth = 1.8;
        ctx.fillRect(sp.x - 4, sp.y - 4, 8, 8);
        ctx.strokeRect(sp.x - 4, sp.y - 4, 8, 8);
      }
      ctx.restore();
    }

    _drawMarquee(ctx, m) {
      const a = this.worldToScreen(m.start.x, m.start.y);
      const b = this.worldToScreen(m.end.x, m.end.y);
      ctx.save();
      ctx.fillStyle = 'rgba(88, 166, 255, 0.14)';
      ctx.strokeStyle = '#58a6ff';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.setLineDash([]);
      ctx.restore();
    }

    _drawToolPreview(ctx, doc, uiState, Comp, isLight) {
      const Geo = E.Geometry;
      const State = E.State;
      const z = this.view.zoom;
      const unit = doc.settings.unit;

      if (uiState.tool === 'rect' && uiState.draftStart && uiState.cursorSnap) {
        const a = this.worldToScreen(uiState.draftStart.x, uiState.draftStart.y);
        const b = this.worldToScreen(uiState.cursorSnap.x, uiState.cursorSnap.y);
        ctx.save();
        ctx.fillStyle = 'rgba(88, 166, 255, 0.14)';
        ctx.strokeStyle = '#58a6ff';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.6;
        ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        ctx.setLineDash([]);
        this._drawFloatingTag(
          ctx,
          (a.x + b.x) / 2,
          Math.min(a.y, b.y) - 10,
          `${Geo.formatUnit(Math.abs(uiState.cursorSnap.x - uiState.draftStart.x), unit)} x ${Geo.formatUnit(Math.abs(uiState.cursorSnap.y - uiState.draftStart.y), unit)}`,
          isLight
        );
        ctx.restore();
      }

      if (uiState.tool === 'circle' && uiState.draftStart && uiState.cursorSnap) {
        const c = this.worldToScreen(uiState.draftStart.x, uiState.draftStart.y);
        const rMm = Geo.dist(uiState.draftStart, uiState.cursorSnap);
        ctx.save();
        ctx.fillStyle = 'rgba(88, 166, 255, 0.14)';
        ctx.strokeStyle = '#58a6ff';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(c.x, c.y, rMm * z, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        this._drawFloatingTag(ctx, c.x, c.y - rMm * z - 12, `Dia ${Geo.formatUnit(rMm * 2, unit)}`, isLight);
        ctx.restore();
      }

      if (uiState.tool === 'polygon' && uiState.draftPoints && uiState.draftPoints.length > 0) {
        ctx.save();
        ctx.strokeStyle = '#58a6ff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        uiState.draftPoints.forEach((p, i) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (i === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        if (uiState.cursorSnap) {
          const sp = this.worldToScreen(uiState.cursorSnap.x, uiState.cursorSnap.y);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.stroke();
        ctx.restore();
      }

      if ((uiState.tool === 'trace' || uiState.tool === 'ledstrip') && uiState.draftPoints && uiState.draftPoints.length > 0) {
        const pts = uiState.draftPoints;
        const needle = uiState.tool === 'ledstrip' ? { color: '#3fb950' } : State.getNeedle(doc.settings.activeNeedle);
        ctx.save();
        ctx.strokeStyle = needle.color;
        ctx.lineWidth = uiState.tool === 'ledstrip' ? 3.0 : 2.6;
        if (uiState.tool === 'ledstrip') ctx.setLineDash([8, 4]);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach((p, i) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (i === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        if (uiState.cursorSnap) {
          const last = pts[pts.length - 1];
          const sp = this.worldToScreen(uiState.cursorSnap.x, uiState.cursorSnap.y);
          ctx.lineTo(sp.x, sp.y);
          const legMm = Geo.dist(last, uiState.cursorSnap);
          const mid = this.worldToScreen((last.x + uiState.cursorSnap.x) / 2, (last.y + uiState.cursorSnap.y) / 2);
          this._drawFloatingTag(ctx, mid.x, mid.y - 12, Geo.formatUnit(legMm, unit), isLight);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (uiState.tool === 'component' && uiState.activeComponentDefId && uiState.cursorSnap) {
        const def = Comp.getDefById(uiState.activeComponentDefId, doc);
        this.drawComponentInstance(
          ctx,
          { defId: def.id, label: def.name, x: uiState.cursorSnap.x, y: uiState.cursorSnap.y, rotation: uiState.hoverRotation || 0 },
          def,
          true,
          0.72
        );
      }

      if (uiState.tool === 'measure' && uiState.draftStart && uiState.cursorSnap) {
        const a = this.worldToScreen(uiState.draftStart.x, uiState.draftStart.y);
        const b = this.worldToScreen(uiState.cursorSnap.x, uiState.cursorSnap.y);
        const dMm = Geo.dist(uiState.draftStart, uiState.cursorSnap);
        const rho = E.Electrical.getThreadOhmPerMeter(doc.settings);
        const estOhm = ((dMm / 1000) * rho) / (doc.settings.defaultPasses || 4);
        ctx.save();
        ctx.strokeStyle = '#f0b429';
        ctx.setLineDash([5, 3]);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        this._drawFloatingTag(
          ctx,
          (a.x + b.x) / 2,
          (a.y + b.y) / 2 - 14,
          `${Geo.formatUnit(dMm, unit)} | ~${estOhm.toFixed(1)} Ohm (${doc.settings.defaultPasses}p)`,
          isLight
        );
        ctx.restore();
      }
    }

    _drawFloatingTag(ctx, x, y, text, isLight) {
      ctx.save();
      ctx.font = '600 11px "JetBrains Mono", Consolas, monospace';
      const w = ctx.measureText(text).width + 12;
      const h = 20;
      ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(21, 27, 35, 0.92)';
      ctx.strokeStyle = isLight ? '#0969da' : '#58a6ff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - h / 2, w, h, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isLight ? '#1f2328' : '#e6edf3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y);
      ctx.restore();
    }

    _drawSnapReticle(ctx, snap) {
      const sp = this.worldToScreen(snap.x, snap.y);
      ctx.save();
      ctx.lineWidth = 1.6;
      if (snap.type === 'pad') {
        ctx.strokeStyle = '#39c5cf';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
        ctx.stroke();
      } else if (snap.type === 'endpoint') {
        ctx.strokeStyle = '#3fb950';
        ctx.strokeRect(sp.x - 5, sp.y - 5, 10, 10);
      } else if (snap.type === 'midpoint') {
        ctx.strokeStyle = '#f0b429';
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 6);
        ctx.lineTo(sp.x + 6, sp.y + 5);
        ctx.lineTo(sp.x - 6, sp.y + 5);
        ctx.closePath();
        ctx.stroke();
      } else if (snap.type === 'edge') {
        ctx.strokeStyle = '#bc8cff';
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 6);
        ctx.lineTo(sp.x + 6, sp.y);
        ctx.lineTo(sp.x, sp.y + 6);
        ctx.lineTo(sp.x - 6, sp.y);
        ctx.closePath();
        ctx.stroke();
      } else if (snap.type === 'grid') {
        ctx.strokeStyle = 'rgba(154, 167, 184, 0.7)';
        ctx.beginPath();
        ctx.moveTo(sp.x - 5, sp.y);
        ctx.lineTo(sp.x + 5, sp.y);
        ctx.moveTo(sp.x, sp.y - 5);
        ctx.lineTo(sp.x, sp.y + 5);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawRulers(ctx, doc, cursorWorld, isLight) {
      const Geo = E.Geometry;
      const unit = doc.settings.unit;
      const meta = Geo.UNIT_META[unit];
      const z = this.view.zoom;

      ctx.fillStyle = isLight ? '#ffffff' : '#151b23';
      ctx.fillRect(0, 0, this.width, RULER_SIZE);
      ctx.fillRect(0, 0, RULER_SIZE, this.height);
      ctx.strokeStyle = isLight ? '#d0d7de' : '#2b3444';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, RULER_SIZE + 0.5);
      ctx.lineTo(this.width, RULER_SIZE + 0.5);
      ctx.moveTo(RULER_SIZE + 0.5, 0);
      ctx.lineTo(RULER_SIZE + 0.5, this.height);
      ctx.stroke();

      const candidates = unit === 'in' ? [0.25, 0.5, 1, 2, 4, 8, 12] : [0.5, 1, 2, 5, 10, 25, 50, 100];
      let stepUnit = candidates[candidates.length - 1];
      for (const c of candidates) {
        if (c * meta.factor * z >= 46) {
          stepUnit = c;
          break;
        }
      }
      const stepMm = stepUnit * meta.factor;

      const topLeft = this.screenToWorld(RULER_SIZE, RULER_SIZE);
      const botRight = this.screenToWorld(this.width, this.height);

      ctx.font = '10px "JetBrains Mono", Consolas, monospace';
      ctx.fillStyle = isLight ? '#57606a' : '#8b949e';
      ctx.strokeStyle = isLight ? '#afb8c1' : '#3d4a60';

      const startX = Math.floor(topLeft.x / stepMm) * stepMm;
      for (let x = startX; x <= botRight.x + stepMm; x += stepMm) {
        const sx = x * z + this.view.offsetX;
        if (sx < RULER_SIZE) continue;
        ctx.beginPath();
        ctx.moveTo(sx + 0.5, RULER_SIZE - 7);
        ctx.lineTo(sx + 0.5, RULER_SIZE);
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(Number((x / meta.factor).toFixed(2)).toString(), sx + 3, 4);
      }

      const startY = Math.floor(topLeft.y / stepMm) * stepMm;
      for (let y = startY; y <= botRight.y + stepMm; y += stepMm) {
        const sy = y * z + this.view.offsetY;
        if (sy < RULER_SIZE) continue;
        ctx.beginPath();
        ctx.moveTo(RULER_SIZE - 7, sy + 0.5);
        ctx.lineTo(RULER_SIZE, sy + 0.5);
        ctx.stroke();
        ctx.save();
        ctx.translate(4, sy + 3);
        ctx.rotate(Math.PI / 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(Number((y / meta.factor).toFixed(2)).toString(), 0, 0);
        ctx.restore();
      }

      if (cursorWorld) {
        const sc = this.worldToScreen(cursorWorld.x, cursorWorld.y);
        ctx.strokeStyle = isLight ? '#0969da' : '#58a6ff';
        ctx.lineWidth = 1.5;
        if (sc.x >= RULER_SIZE) {
          ctx.beginPath();
          ctx.moveTo(sc.x, 0);
          ctx.lineTo(sc.x, RULER_SIZE);
          ctx.stroke();
        }
        if (sc.y >= RULER_SIZE) {
          ctx.beginPath();
          ctx.moveTo(0, sc.y);
          ctx.lineTo(RULER_SIZE, sc.y);
          ctx.stroke();
        }
      }

      ctx.fillStyle = isLight ? '#f0f3f7' : '#1d2430';
      ctx.fillRect(0, 0, RULER_SIZE, RULER_SIZE);
      ctx.fillStyle = isLight ? '#0969da' : '#58a6ff';
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(unit, RULER_SIZE / 2, RULER_SIZE / 2);
    }
  }

  function renderPartThumbnail(canvas, def) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const scale = Math.min((w - 18) / Math.max(10, def.width), (h - 14) / Math.max(10, def.height));
    ctx.save();
    ctx.translate(w / 2, h / 2);
    drawComponentBody(ctx, def, scale, { isSel: false, showPinLabels: false });
    ctx.restore();
  }

  E.Renderer = {
    Renderer,
    renderPartThumbnail,
    drawComponentBody,
    RULER_SIZE
  };
})(typeof window !== 'undefined' ? window : globalThis);
