/* js/exporters.js - Tajima .DST Binary Encoder (with Trim Jumps), Spec Sheet & Offline App Downloader */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  // Keep in sync with index.html (see GEMINI.md)
  const APP_BUNDLE_MANIFEST = {
    css: ['style.css'],
    js: [
      'js/components.js',
      'js/geometry.js',
      'js/state.js',
      'js/electrical.js',
      'js/generator.js',
      'js/svg_import.js',
      'js/exporters.js',
      'js/renderer.js',
      'js/inspector.js',
      'js/tools.js',
      'js/app.js'
    ]
  };

  /**
   * Encode a single Tajima DST 3-byte record for dx, dy in [-121, 121] (0.1mm units).
   * type: 'normal' | 'jump' | 'color' | 'end'
   */
  function encodeDstRecord(dx, dy, type) {
    if (type === 'end') return [0x00, 0x00, 0xf3];
    if (type === 'color') return [0x00, 0x00, 0xc3];

    let x = Math.max(-121, Math.min(121, Math.round(dx)));
    let y = Math.max(-121, Math.min(121, Math.round(dy)));

    let b0 = 0;
    let b1 = 0;
    let b2 = type === 'jump' ? 0x83 : 0x03;

    if (x >= 41) { b2 |= 0x04; x -= 81; }
    if (x <= -41) { b2 |= 0x08; x += 81; }
    if (x >= 14) { b1 |= 0x04; x -= 27; }
    if (x <= -14) { b1 |= 0x08; x += 27; }
    if (x >= 5) { b0 |= 0x04; x -= 9; }
    if (x <= -5) { b0 |= 0x08; x += 9; }
    if (x >= 2) { b1 |= 0x01; x -= 3; }
    if (x <= -2) { b1 |= 0x02; x += 3; }
    if (x >= 1) { b0 |= 0x01; x -= 1; }
    if (x <= -1) { b0 |= 0x02; x += 1; }

    if (y >= 41) { b2 |= 0x20; y -= 81; }
    if (y <= -41) { b2 |= 0x10; y += 81; }
    if (y >= 14) { b1 |= 0x20; y -= 27; }
    if (y <= -14) { b1 |= 0x10; y += 27; }
    if (y >= 5) { b0 |= 0x20; y -= 9; }
    if (y <= -5) { b0 |= 0x10; y += 9; }
    if (y >= 2) { b1 |= 0x80; y -= 3; }
    if (y <= -2) { b1 |= 0x40; y += 3; }
    if (y >= 1) { b0 |= 0x80; y -= 1; }
    if (y <= -1) { b0 |= 0x40; y += 1; }

    return [b0, b1, b2];
  }

  /**
   * Decode a Tajima DST Uint8Array back into stitch records (used for verification).
   */
  function decodeDST(bytes) {
    if (!bytes || bytes.length < 515) throw new Error('Invalid DST buffer');
    const headerStr = Array.from(bytes.slice(0, 512))
      .map((c) => String.fromCharCode(c))
      .join('');
    const stitches = [];
    let x = 0, y = 0;

    for (let i = 512; i + 2 < bytes.length; i += 3) {
      const b0 = bytes[i];
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];

      if (b0 === 0x00 && b1 === 0x00 && b2 === 0xf3) {
        stitches.push({ type: 'end', x, y });
        break;
      }

      let dx = 0;
      let dy = 0;
      if (b0 & 0x01) dx += 1;
      if (b0 & 0x02) dx -= 1;
      if (b0 & 0x04) dx += 9;
      if (b0 & 0x08) dx -= 9;
      if (b0 & 0x80) dy += 1;
      if (b0 & 0x40) dy -= 1;
      if (b0 & 0x20) dy += 9;
      if (b0 & 0x10) dy -= 9;

      if (b1 & 0x01) dx += 3;
      if (b1 & 0x02) dx -= 3;
      if (b1 & 0x04) dx += 27;
      if (b1 & 0x08) dx -= 27;
      if (b1 & 0x80) dy += 3;
      if (b1 & 0x40) dy -= 3;
      if (b1 & 0x20) dy += 27;
      if (b1 & 0x10) dy -= 27;

      if (b2 & 0x04) dx += 81;
      if (b2 & 0x08) dx -= 81;
      if (b2 & 0x20) dy += 81;
      if (b2 & 0x10) dy -= 81;

      x += dx;
      y += dy;

      const isColor = (b2 & 0xc0) === 0xc0;
      const isJump = !isColor && (b2 & 0x80) === 0x80;
      stitches.push({
        type: isColor ? 'color' : isJump ? 'jump' : 'normal',
        dx,
        dy,
        x,
        y
      });
    }
    return { headerStr, stitches };
  }

  /**
   * Generate a spec-compliant Tajima .DST Uint8Array from the document.
   * Coordinates: canvas mm -> centered 0.1mm DST units (+Y up).
   */
  function exportDST(doc) {
    const Geo = E.Geometry;

    const bounds = Geo.getDocumentBounds(doc, { outlines: false, components: false, traces: true, insulations: true }) || {
      minX: 0, minY: 0, maxX: 10, maxY: 10
    };
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;

    // Convert mm to DST 0.1mm integer (flip Y for Cartesian +Y up)
    function toDst(pt) {
      return {
        x: Math.round((pt.x - cx) * 10),
        y: Math.round(-(pt.y - cy) * 10)
      };
    }

    const records = [];
    let curX = 0;
    let curY = 0;
    let extPosX = 0, extNegX = 0, extPosY = 0, extNegY = 0;
    let stitchCount = 0;
    let colorChanges = 0;

    function pushStep(targetX, targetY, type) {
      let remX = targetX - curX;
      let remY = targetY - curY;
      if (type === 'normal' && remX === 0 && remY === 0) return;

      while (Math.abs(remX) > 121 || Math.abs(remY) > 121) {
        const sx = Math.max(-121, Math.min(121, remX));
        const sy = Math.max(-121, Math.min(121, remY));
        records.push(...encodeDstRecord(sx, sy, 'jump'));
        curX += sx;
        curY += sy;
        remX -= sx;
        remY -= sy;
        stitchCount++;
        updateExtents();
      }
      records.push(...encodeDstRecord(remX, remY, type));
      curX += remX;
      curY += remY;
      stitchCount++;
      updateExtents();
    }

    function updateExtents() {
      if (curX > extPosX) extPosX = curX;
      if (curX < -extNegX) extNegX = -curX;
      if (curY > extPosY) extPosY = curY;
      if (curY < -extNegY) extNegY = -curY;
    }

    function emitTrim() {
      // Standard Tajima DST trim sequence (matches Digital Fiber Studio's RobotHead.DST)
      records.push(...encodeDstRecord(0, 0, 'jump'));
      records.push(...encodeDstRecord(0, 0, 'jump'));
      stitchCount += 2;
    }

    function orderNearestNeighbor(items, getPos) {
      if (items.length <= 1) return items.slice();
      const remaining = items.slice();
      const ordered = [remaining.shift()];
      while (remaining.length > 0) {
        const lastPos = getPos(ordered[ordered.length - 1]);
        let bestIdx = 0;
        let bestD = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const d = Geo.dist(lastPos, getPos(remaining[i]));
          if (d < bestD) {
            bestD = d;
            bestIdx = i;
          }
        }
        ordered.push(remaining.splice(bestIdx, 1)[0]);
      }
      return ordered;
    }

    function emitLockStitch(dstPt) {
      // 3-step micro lock stitch (0.5mm triangle)
      pushStep(dstPt.x + 5, dstPt.y, 'normal');
      pushStep(dstPt.x, dstPt.y + 5, 'normal');
      pushStep(dstPt.x, dstPt.y, 'normal');
    }

    function emitPolylineSegment(a, b, stitchLenMm) {
      const len = Geo.dist(a, b);
      const steps = Math.max(1, Math.ceil(len / Math.max(0.5, stitchLenMm || 2.5)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const p = toDst({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t
        });
        pushStep(p.x, p.y, 'normal');
      }
    }

    function emitSatinPatch(cxMm, cyMm, sizeMm, needsTrim) {
      const half = (sizeMm || 7.5) / 2;
      const rows = 5;
      const startPt = toDst({ x: cxMm - half, y: cyMm - half });
      if (needsTrim) emitTrim();
      pushStep(startPt.x, startPt.y, 'jump');
      for (let r = 0; r < rows; r++) {
        const yMm = cyMm - half + (r / (rows - 1)) * (half * 2);
        const pLeft = toDst({ x: cxMm - half, y: yMm });
        const pRight = toDst({ x: cxMm + half, y: yMm });
        if (r % 2 === 0) {
          pushStep(pLeft.x, pLeft.y, 'normal');
          pushStep(pRight.x, pRight.y, 'normal');
        } else {
          pushStep(pRight.x, pRight.y, 'normal');
          pushStep(pLeft.x, pLeft.y, 'normal');
        }
      }
    }

    // Group traces and conductive splice pads by needle channel
    const byNeedle = new Map();
    for (const tr of doc.traces || []) {
      const n = tr.needle || 1;
      if (!byNeedle.has(n)) byNeedle.set(n, { traces: [], splices: [] });
      byNeedle.get(n).traces.push(tr);
    }
    for (const sp of doc.splicePads || []) {
      const n = sp.needle || 1;
      if (!byNeedle.has(n)) byNeedle.set(n, { traces: [], splices: [] });
      byNeedle.get(n).splices.push(sp);
    }

    const sortedNeedles = Array.from(byNeedle.keys()).sort((a, b) => a - b);
    const hasInsulations = doc.insulations && doc.insulations.length > 0;
    let insulationsEmitted = false;
    let colorBlockCount = 0;

    function emitColorChangeIfNeeded() {
      if (colorBlockCount > 0) {
        records.push(...encodeDstRecord(0, 0, 'color'));
        colorChanges++;
        stitchCount++;
      }
      colorBlockCount++;
    }

    function emitInsulationBlock() {
      if (!hasInsulations || insulationsEmitted) return;
      emitColorChangeIfNeeded();
      const orderedIns = orderNearestNeighbor(doc.insulations, (ins) => ins);
      orderedIns.forEach((ins, idx) => {
        emitSatinPatch(ins.x, ins.y, ins.size || 7.5, idx > 0);
      });
      insulationsEmitted = true;
    }

    // Stitch order: First conductive needle -> Insulation bridges -> Remaining conductive needles
    sortedNeedles.forEach((needleId, nIdx) => {
      emitColorChangeIfNeeded();

      const group = byNeedle.get(needleId);
      const orderedTraces = orderNearestNeighbor(
        group.traces.filter((t) => t.points && t.points.length >= 2),
        (t) => t.points[0]
      );
      let stitchedInNeedle = false;

      orderedTraces.forEach((tr) => {
        const passes = Math.max(1, Math.round(tr.passes || 2));
        const stitchLen = tr.stitchLengthMm || 2.5;

        const firstDst = toDst(tr.points[0]);
        if (stitchedInNeedle) emitTrim();
        pushStep(firstDst.x, firstDst.y, 'jump');
        if (tr.tieIn) emitLockStitch(firstDst);

        for (let p = 0; p < passes; p++) {
          const forward = p % 2 === 0;
          if (forward) {
            for (let i = 0; i < tr.points.length - 1; i++) {
              emitPolylineSegment(tr.points[i], tr.points[i + 1], stitchLen);
            }
          } else {
            for (let i = tr.points.length - 1; i > 0; i--) {
              emitPolylineSegment(tr.points[i], tr.points[i - 1], stitchLen);
            }
          }
        }

        if (tr.tieOut) {
          const endPt = passes % 2 === 0 ? tr.points[0] : tr.points[tr.points.length - 1];
          emitLockStitch(toDst(endPt));
        }
        stitchedInNeedle = true;
      });

      for (const sp of group.splices) {
        emitSatinPatch(sp.x, sp.y, sp.size || 5.5, stitchedInNeedle);
        stitchedInNeedle = true;
      }

      // Stitch insulation bridges right after the first conductive needle so they separate layer 1 from layer 2+
      if (nIdx === 0 && sortedNeedles.length > 1) {
        emitInsulationBlock();
      }
    });

    // If there was only 0 or 1 conductive needle, still emit any placed insulation patches at the end
    emitInsulationBlock();

    // EOF record
    records.push(...encodeDstRecord(0, 0, 'end'));

    // Build 512-byte Tajima ASCII header (matches Digital Fiber Studio's RobotHead.DST layout)
    const label = (doc.meta?.name || 'ETEXTILE')
      .replace(/[^A-Za-z0-9 _-]/g, '')
      .slice(0, 16)
      .padEnd(16, ' ');

    function padNum(val, width) {
      return String(Math.min(Math.pow(10, width) - 1, Math.max(0, Math.round(val)))).padStart(width, ' ');
    }

    const headerLines =
      [
        `LA:${label}`,
        `ST:${padNum(stitchCount, 7)}`,
        `CO:${padNum(colorChanges, 3)}`,
        `+X:${padNum(extPosX, 5)}`,
        `-X:${padNum(extNegX, 5)}`,
        `+Y:${padNum(extPosY, 5)}`,
        `-Y:${padNum(extNegY, 5)}`,
        `AX:+    0`,
        `AY:+    0`,
        `MX:+    0`,
        `MY:+    0`,
        `PD:******`
      ].join('\r') + '\r\x1a';

    const out = new Uint8Array(512 + records.length);
    out.fill(0x20, 0, 512);
    for (let i = 0; i < Math.min(headerLines.length, 512); i++) {
      out[i] = headerLines.charCodeAt(i) & 0x7f;
    }
    out.set(records, 512);

    return {
      bytes: out,
      stitchCount,
      colorChanges
    };
  }

  /**
   * Generate an annotated SVG spec sheet (scaled layout + dimensions + electrical BOM + legend).
   */
  function exportSpecSVG(doc, elecReport) {
    const Geo = E.Geometry;
    const State = E.State;
    const Comp = E.Components;
    const unit = doc.settings.unit;

    const bounds = Geo.getDocumentBounds(doc) || { minX: 0, minY: 0, maxX: 400, maxY: 700 };
    const { minX, minY, maxX, maxY } = bounds;

    const pad = 45;
    const worldW = Math.max(100, maxX - minX);
    const worldH = Math.max(100, maxY - minY);
    const sidebarW = 290;
    const scale = Math.min(680 / worldW, 760 / worldH);
    const drawW = worldW * scale;
    const drawH = worldH * scale;
    const svgW = Math.ceil(drawW + pad * 2 + sidebarW);
    const svgH = Math.ceil(Math.max(drawH + pad * 2 + 40, 560));

    const sx = (wx) => (pad + (wx - minX) * scale).toFixed(2);
    const sy = (wy) => (pad + 36 + (wy - minY) * scale).toFixed(2);
    const esc = State.escapeHtml;

    const parts = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">`);
    parts.push(`<rect width="100%" height="100%" fill="#0d1117"/>`);

    // Title Header
    parts.push(`<text x="${pad}" y="28" fill="#e6edf3" font-family="Segoe UI, sans-serif" font-size="18" font-weight="700">${esc(doc.meta?.name || 'Etextile Spec Sheet')}</text>`);
    parts.push(`<text x="${pad}" y="46" fill="#8b949e" font-family="Consolas, monospace" font-size="11">Generated by Etextile Editor · Units: ${unit} · Thread: ${elecReport.threadOhmPerMeter} Ω/m · Supply: ${doc.settings.supplyVoltage}V @ ${doc.settings.motorCurrentMa}mA</text>`);

    // Outlines + Hem Keepout
    for (const ol of doc.outlines || []) {
      if (ol.type === 'rect') {
        parts.push(`<rect x="${sx(ol.x)}" y="${sy(ol.y)}" width="${(ol.w * scale).toFixed(2)}" height="${(ol.h * scale).toFixed(2)}" fill="#161d29" stroke="#8b949e" stroke-width="1.8"/>`);
        if (ol.hemMarginMm > 0) {
          const hm = ol.hemMarginMm;
          parts.push(`<rect x="${sx(ol.x + hm)}" y="${sy(ol.y + hm)}" width="${((ol.w - hm * 2) * scale).toFixed(2)}" height="${((ol.h - hm * 2) * scale).toFixed(2)}" fill="none" stroke="#6e7681" stroke-dasharray="5 4" stroke-width="1"/>`);
        }
        parts.push(`<text x="${sx(ol.x + ol.w / 2)}" y="${(parseFloat(sy(ol.y)) - 8).toFixed(2)}" fill="#9aa7b8" text-anchor="middle" font-family="Consolas, monospace" font-size="11">${esc(Geo.formatUnit(ol.w, unit))}</text>`);
        parts.push(`<text x="${(parseFloat(sx(ol.x)) - 10).toFixed(2)}" y="${sy(ol.y + ol.h / 2)}" fill="#9aa7b8" text-anchor="middle" font-family="Consolas, monospace" font-size="11" transform="rotate(-90 ${(parseFloat(sx(ol.x)) - 10).toFixed(2)} ${sy(ol.y + ol.h / 2)})">${esc(Geo.formatUnit(ol.h, unit))}</text>`);
      } else if (ol.type === 'circle') {
        parts.push(`<circle cx="${sx(ol.x)}" cy="${sy(ol.y)}" r="${(ol.r * scale).toFixed(2)}" fill="#161d29" stroke="#8b949e" stroke-width="1.8"/>`);
        if (ol.hemMarginMm > 0 && ol.r > ol.hemMarginMm) {
          parts.push(`<circle cx="${sx(ol.x)}" cy="${sy(ol.y)}" r="${((ol.r - ol.hemMarginMm) * scale).toFixed(2)}" fill="none" stroke="#6e7681" stroke-dasharray="5 4" stroke-width="1"/>`);
        }
      } else if (ol.type === 'polygon' && ol.points) {
        const ptsStr = ol.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ');
        parts.push(`<polygon points="${ptsStr}" fill="#161d29" stroke="#8b949e" stroke-width="1.8"/>`);
      }
    }

    // Traces
    for (const tr of doc.traces || []) {
      if (!tr.points || tr.points.length < 2) continue;
      const needle = State.getNeedle(tr.needle);
      const ptsStr = tr.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ');
      const sw = Math.max(1.5, Math.min(4.5, 0.8 + (tr.passes || 2) * 0.4));
      parts.push(`<polyline points="${ptsStr}" fill="none" stroke="${needle.color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }

    // Conductive Splice Pads
    for (const spPad of doc.splicePads || []) {
      const r = Math.max(4, ((spPad.size || 5.5) * scale) / 2);
      const cx = parseFloat(sx(spPad.x));
      const cy = parseFloat(sy(spPad.y));
      const needle = State.getNeedle(spPad.needle || 1);
      parts.push(`<rect x="${(cx - r).toFixed(2)}" y="${(cy - r * 0.65).toFixed(2)}" width="${(r * 2).toFixed(2)}" height="${(r * 1.3).toFixed(2)}" fill="${needle.color}" opacity="0.85"/>`);
    }

    // Insulations
    for (const ins of doc.insulations || []) {
      const r = Math.max(4, ((ins.size || 7.5) * scale) / 2);
      const cx = parseFloat(sx(ins.x));
      const cy = parseFloat(sy(ins.y));
      parts.push(`<rect x="${(cx - r).toFixed(2)}" y="${(cy - r).toFixed(2)}" width="${(r * 2).toFixed(2)}" height="${(r * 2).toFixed(2)}" fill="rgba(240,136,62,0.3)" stroke="#f0883e" stroke-width="1.2"/>`);
    }

    // Components
    for (const comp of doc.components || []) {
      const def = Comp.getDefById(comp.defId, doc);
      const cx = sx(comp.x);
      const cy = sy(comp.y);
      const poly = def.outline.map((p) => `${(p.x * scale).toFixed(2)},${(p.y * scale).toFixed(2)}`).join(' ');
      parts.push(`<g transform="translate(${cx},${cy}) rotate(${comp.rotation || 0})">`);
      parts.push(`<polygon points="${poly}" fill="${def.bodyColor || '#141920'}" stroke="${def.accentColor || '#58a6ff'}" stroke-width="1.3"/>`);
      for (const pin of def.pins || []) {
        const pr = Math.max(2, ((pin.diameter || 2.6) / 2) * scale);
        parts.push(`<circle cx="${(pin.x * scale).toFixed(2)}" cy="${(pin.y * scale).toFixed(2)}" r="${pr.toFixed(2)}" fill="#d2996e"/>`);
        parts.push(`<circle cx="${(pin.x * scale).toFixed(2)}" cy="${(pin.y * scale).toFixed(2)}" r="${(pr * 0.45).toFixed(2)}" fill="#0d1117"/>`);
      }
      parts.push(`<text x="0" y="3" fill="#e6edf3" text-anchor="middle" font-family="Consolas, monospace" font-size="9" font-weight="700">${esc(comp.label || def.name)}</text>`);
      parts.push(`</g>`);
    }

    // Right Spec Sidebar
    const sbX = Math.ceil(drawW + pad * 2);
    parts.push(`<rect x="${sbX}" y="16" width="${sidebarW - 16}" height="${svgH - 32}" rx="8" fill="#151b23" stroke="#2b3444"/>`);
    let y = 42;
    const tx = sbX + 14;
    parts.push(`<text x="${tx}" y="${y}" fill="#58a6ff" font-family="Segoe UI, sans-serif" font-size="13" font-weight="700">SPECIFICATION SUMMARY</text>`);
    y += 22;
    const summaryLines = [
      `Components: ${(doc.components || []).length}`,
      `Conductive Traces: ${(doc.traces || []).length}`,
      `Insulation Bridges: ${(doc.insulations || []).length}`,
      `Uninsulated Crossings: ${elecReport.uninsulatedCount}`,
      `Total Thread: ${elecReport.totalThreadM.toFixed(2)} m`,
      `Est. Stitches: ${elecReport.totalStitches.toLocaleString()}`,
      `Max Trace R: ${elecReport.maxOhm.toFixed(2)} Ω`,
      `Max V-Drop: ${elecReport.maxDropPct.toFixed(1)}%`
    ];
    for (const line of summaryLines) {
      parts.push(`<text x="${tx}" y="${y}" fill="#e6edf3" font-family="Consolas, monospace" font-size="11">${esc(line)}</text>`);
      y += 17;
    }

    y += 10;
    parts.push(`<text x="${tx}" y="${y}" fill="#58a6ff" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700">NEEDLE CHANNELS</text>`);
    y += 18;
    const usedNeedles = [...new Set((doc.traces || []).map((t) => t.needle || 1))].sort((a, b) => a - b);
    for (const nId of usedNeedles) {
      const n = State.getNeedle(nId);
      parts.push(`<rect x="${tx}" y="${y - 9}" width="10" height="10" rx="2" fill="${n.color}"/>`);
      parts.push(`<text x="${tx + 16}" y="${y}" fill="#c9d1d9" font-family="Consolas, monospace" font-size="10.5">${esc(n.name)}</text>`);
      y += 16;
    }

    // Top longest/highest-R traces
    y += 10;
    parts.push(`<text x="${tx}" y="${y}" fill="#58a6ff" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700">TRACE RESISTANCE (TOP 12)</text>`);
    y += 18;
    const sorted = [...elecReport.traceReports].sort((a, b) => b.resistanceOhm - a.resistanceOhm).slice(0, 12);
    for (const r of sorted) {
      const label = (r.net || r.id.slice(-5)).slice(0, 11).padEnd(11, ' ');
      const line = `${label} ${Geo.formatUnit(r.lengthMm, unit, true).padStart(7, ' ')} ${r.resistanceOhm.toFixed(1).padStart(5, ' ')}Ω`;
      parts.push(`<text x="${tx}" y="${y}" fill="#9aa7b8" font-family="Consolas, monospace" font-size="10">${esc(line)}</text>`);
      y += 15;
    }

    parts.push(`</svg>`);
    return { svg: parts.join('\n'), width: svgW, height: svgH };
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  function exportSpecPNG(doc, elecReport, filename) {
    const { svg, width, height } = exportSpecSVG(doc, elecReport);
    const img = new Image();
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const scale = 2; // 2x retina PNG
      const c = document.createElement('canvas');
      c.width = width * scale;
      c.height = height * scale;
      const ctx = c.getContext('2d');
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      c.toBlob((pngBlob) => {
        if (pngBlob) downloadBlob(pngBlob, filename);
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  /**
   * Build and download a single self-contained offline HTML file (EtextileEditor_Offline.html)
   * by inlining CSS and all JS files listed in APP_BUNDLE_MANIFEST.
   */
  async function fetchTextChecked(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch ${url} (HTTP ${res.status})`);
    return res.text();
  }

  async function downloadOfflineApp() {
    if (document.querySelector('style[data-bundled="true"]')) {
      const clone = document.documentElement.cloneNode(true);
      clone.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
      clone.querySelectorAll('.dropdown-menu').forEach((m) => m.classList.remove('open'));
      const toast = clone.querySelector('#toast');
      if (toast) toast.classList.add('hidden');
      const html = '<!DOCTYPE html>\n' + clone.outerHTML;
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), 'EtextileEditor_Offline.html');
      return { ok: true, mode: 'self' };
    }

    if (window.location.protocol === 'file:') {
      return {
        ok: false,
        error: 'Open via a web server (localhost or GitHub Pages) to bundle local files into a single offline HTML.'
      };
    }

    const [htmlRes, cssTexts, jsTexts] = await Promise.all([
      fetchTextChecked('index.html'),
      Promise.all(APP_BUNDLE_MANIFEST.css.map(fetchTextChecked)),
      Promise.all(APP_BUNDLE_MANIFEST.js.map(fetchTextChecked))
    ]);

    const combinedCss = cssTexts.join('\n\n');
    const combinedJs = jsTexts
      .map((code, i) => `/* === ${APP_BUNDLE_MANIFEST.js[i]} === */\n${code}`)
      .join('\n\n')
      .replace(/<\/script>/gi, '<\\/script>');

    let bundled = htmlRes.replace(
      /<link\s+rel="stylesheet"\s+href="style\.css"\s*\/?>/i,
      () => `<style data-bundled="true">\n${combinedCss}\n</style>`
    );

    bundled = bundled.replace(/<script\s+defer\s+src="js\/[^"]+"><\/script>\s*/gi, '');
    bundled = bundled.replace(
      /<\/body>/i,
      () => `<script data-bundled="true">\n${combinedJs}\n</script>\n</body>`
    );

    downloadBlob(new Blob([bundled], { type: 'text/html;charset=utf-8' }), 'EtextileEditor_Offline.html');
    return { ok: true, mode: 'bundled', fileCount: APP_BUNDLE_MANIFEST.css.length + APP_BUNDLE_MANIFEST.js.length };
  }

  E.Exporters = {
    APP_BUNDLE_MANIFEST,
    encodeDstRecord,
    decodeDST,
    exportDST,
    exportSpecSVG,
    exportSpecPNG,
    downloadBlob,
    downloadOfflineApp
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = E.Exporters;
  }
})(typeof window !== 'undefined' ? window : globalThis);
