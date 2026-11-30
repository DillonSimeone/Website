/* js/geometry.js - Units (in/cm/mm), Dimension Parser, Multi-Snap & Crossing Detection */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  const MM_PER_IN = 25.4;
  const MM_PER_CM = 10.0;

  const UNIT_META = {
    in: { factor: MM_PER_IN, suffix: '"', label: 'in', decimals: 2 },
    cm: { factor: MM_PER_CM, suffix: ' cm', label: 'cm', decimals: 2 },
    mm: { factor: 1.0, suffix: ' mm', label: 'mm', decimals: 1 }
  };

  const GRID_PRESETS = {
    in: [
      { label: '1/8"', mm: 25.4 / 8 },
      { label: '1/4"', mm: 25.4 / 4 },
      { label: '1/2"', mm: 25.4 / 2 },
      { label: '1"', mm: 25.4 },
      { label: '2"', mm: 50.8 }
    ],
    cm: [
      { label: '0.25cm', mm: 2.5 },
      { label: '0.5cm', mm: 5 },
      { label: '1cm', mm: 10 },
      { label: '2cm', mm: 20 },
      { label: '5cm', mm: 50 }
    ],
    mm: [
      { label: '1mm', mm: 1 },
      { label: '2.5mm', mm: 2.5 },
      { label: '5mm', mm: 5 },
      { label: '10mm', mm: 10 },
      { label: '25mm', mm: 25 }
    ]
  };

  function mmToUnit(mm, unit) {
    const m = UNIT_META[unit] || UNIT_META.mm;
    return mm / m.factor;
  }

  function unitToMm(val, unit) {
    const m = UNIT_META[unit] || UNIT_META.mm;
    return val * m.factor;
  }

  function formatUnit(mm, unit, compact) {
    const m = UNIT_META[unit] || UNIT_META.mm;
    const v = mm / m.factor;
    const str = Number(v.toFixed(m.decimals)).toString();
    return compact ? str + (unit === 'in' ? '"' : m.label) : v.toFixed(m.decimals) + m.suffix;
  }

  /**
   * Parse a single SketchUp-style dimension string into mm.
   * Supports: "16", "16\"", "16in", "40cm", "400mm", "3 1/2\"", "1/4"
   */
  function parseDimension(raw, defaultUnit) {
    if (raw == null) return null;
    const s = String(raw).trim().toLowerCase();
    if (!s) return null;

    let unit = defaultUnit || 'mm';
    let body = s;

    if (body.endsWith('mm')) {
      unit = 'mm';
      body = body.slice(0, -2).trim();
    } else if (body.endsWith('cm')) {
      unit = 'cm';
      body = body.slice(0, -2).trim();
    } else if (body.endsWith('in')) {
      unit = 'in';
      body = body.slice(0, -2).trim();
    } else if (body.endsWith('"')) {
      unit = 'in';
      body = body.slice(0, -1).trim();
    }

    // Handle mixed fractions like "3 1/2" or simple fractions "1/4"
    let num = NaN;
    const mixed = body.match(/^(-?\d+)\s+(\d+)\s*\/\s*(\d+)$/);
    const frac = body.match(/^(-?\d+)\s*\/\s*(\d+)$/);
    if (mixed) {
      const whole = parseFloat(mixed[1]);
      const n = parseFloat(mixed[2]);
      const d = parseFloat(mixed[3]);
      if (d !== 0) num = whole + (whole < 0 ? -1 : 1) * (n / d);
    } else if (frac) {
      const n = parseFloat(frac[1]);
      const d = parseFloat(frac[2]);
      if (d !== 0) num = n / d;
    } else {
      num = parseFloat(body);
    }

    if (!Number.isFinite(num)) return null;
    return unitToMm(num, unit);
  }

  /**
   * Parse a SketchUp-style 2D pair into { w, h } in mm.
   * Supports: "16, 28", "16x28", "16in, 28in", "40cm x 70cm", "400mm; 700mm"
   */
  function parseDimensionPair(raw, defaultUnit) {
    if (raw == null) return null;
    const s = String(raw).trim();
    if (!s) return null;

    let parts = s.split(/[,;xX×]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length === 1) {
      // Allow whitespace-separated pair if not a mixed fraction (e.g. "16 28")
      if (!s.includes('/')) {
        const ws = s.split(/\s+/).filter(Boolean);
        if (ws.length === 2) parts = ws;
      }
    }
    if (parts.length === 1) {
      const v = parseDimension(parts[0], defaultUnit);
      return v != null ? { w: v, h: v } : null;
    }
    if (parts.length >= 2) {
      const w = parseDimension(parts[0], defaultUnit);
      const h = parseDimension(parts[1], defaultUnit);
      if (w != null && h != null) return { w, h };
    }
    return null;
  }

  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function rotatePoint(x, y, deg) {
    if (!deg) return { x, y };
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return { x: x * c - y * s, y: x * s + y * c };
  }

  /**
   * Compute world-space pad positions for a placed component instance.
   */
  function getComponentWorldPads(comp, def) {
    if (!def || !def.pins) return [];
    return def.pins.map((pin, idx) => {
      const rp = rotatePoint(pin.x, pin.y, comp.rotation || 0);
      return {
        index: idx,
        label: pin.label || String(idx + 1),
        x: comp.x + rp.x,
        y: comp.y + rp.y,
        diameter: pin.diameter || 2.8
      };
    });
  }

  /**
   * Get vertices of an outline shape in world mm.
   */
  function getOutlineVertices(outline) {
    if (outline.type === 'rect') {
      const { x, y, w, h } = outline;
      return [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h }
      ];
    }
    if (outline.type === 'polygon' && Array.isArray(outline.points)) {
      return outline.points;
    }
    if (outline.type === 'circle') {
      const pts = [];
      const steps = 32;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        pts.push({
          x: outline.x + Math.cos(a) * outline.r,
          y: outline.y + Math.sin(a) * outline.r
        });
      }
      return pts;
    }
    return [];
  }

  function getOutlineBounds(outline) {
    if (outline.type === 'rect') {
      return {
        minX: Math.min(outline.x, outline.x + outline.w),
        minY: Math.min(outline.y, outline.y + outline.h),
        maxX: Math.max(outline.x, outline.x + outline.w),
        maxY: Math.max(outline.y, outline.y + outline.h)
      };
    }
    if (outline.type === 'circle') {
      return {
        minX: outline.x - outline.r,
        minY: outline.y - outline.r,
        maxX: outline.x + outline.r,
        maxY: outline.y + outline.r
      };
    }
    const pts = getOutlineVertices(outline);
    if (!pts.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }

  function getOutlineSegments(outline) {
    if (!outline || outline.type === 'circle') return [];
    const verts = getOutlineVertices(outline);
    const segs = [];
    for (let i = 0; i < verts.length; i++) {
      segs.push([verts[i], verts[(i + 1) % verts.length]]);
    }
    return segs;
  }

  function getEditablePoints(doc, ref) {
    if (!doc || !ref) return null;
    if (ref.kind === 'trace') {
      const tr = (doc.traces || []).find((t) => t.id === ref.id);
      return tr ? tr.points : null;
    }
    if (ref.kind === 'outline') {
      const ol = (doc.outlines || []).find((o) => o.id === ref.id);
      return ol && ol.type === 'polygon' ? ol.points : null;
    }
    return null;
  }

  function getDocumentBounds(doc, opts) {
    const includeOutlines = !opts || opts.outlines !== false;
    const includeComponents = !opts || opts.components !== false;
    const includeTraces = !opts || opts.traces !== false;
    const includeInsulations = !opts || opts.insulations !== false;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    function expand(x, y) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }

    if (includeOutlines) {
      for (const ol of doc.outlines || []) {
        const b = getOutlineBounds(ol);
        expand(b.minX, b.minY);
        expand(b.maxX, b.maxY);
      }
    }
    if (includeComponents) {
      for (const comp of doc.components || []) {
        expand(comp.x - 20, comp.y - 20);
        expand(comp.x + 20, comp.y + 20);
      }
    }
    if (includeTraces) {
      for (const tr of doc.traces || []) {
        for (const p of tr.points || []) expand(p.x, p.y);
      }
    }
    if (includeInsulations) {
      for (const ins of doc.insulations || []) {
        const r = (ins.size || 7.5) / 2;
        expand(ins.x - r, ins.y - r);
        expand(ins.x + r, ins.y + r);
      }
      for (const sp of doc.splicePads || []) {
        const r = (sp.size || 5.5) / 2;
        expand(sp.x - r, sp.y - r);
        expand(sp.x + r, sp.y + r);
      }
    }

    if (!Number.isFinite(minX)) return null;
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  }

  function closestPointOnSegment(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) return { x: a.x, y: a.y, t: 0 };
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return { x: a.x + t * dx, y: a.y + t * dy, t };
  }

  function distToSegment(p, a, b) {
    const c = closestPointOnSegment(p, a, b);
    return dist(p, c);
  }

  function constrainAngle45(anchor, pt) {
    const dx = pt.x - anchor.x;
    const dy = pt.y - anchor.y;
    const r = Math.hypot(dx, dy);
    if (r < 1e-6) return { x: pt.x, y: pt.y };
    const angle = Math.atan2(dy, dx);
    const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    return {
      x: anchor.x + Math.cos(snapped) * r,
      y: anchor.y + Math.sin(snapped) * r
    };
  }

  /**
   * Priority-ranked multi-mode snap engine:
   * Pad Center > Endpoint > Midpoint > Outline Edge > Grid
   */
  function findSnapPoint(worldPt, doc, zoom, getDefFn, exclude) {
    const snaps = doc.settings.snaps;
    const radiusMm = Math.max(1.5, 13 / (zoom || 1));
    const exIds = (exclude && exclude.ids) || null;
    const exVert = (exclude && exclude.vertex) || null;

    let best = null;

    // 1. Pad Centers
    if (snaps.pad && doc.layers.components.visible) {
      let bestD = radiusMm;
      for (const comp of doc.components) {
        if (exIds && exIds.has(comp.id)) continue;
        const def = getDefFn(comp.defId);
        const pads = getComponentWorldPads(comp, def);
        for (const pad of pads) {
          const d = dist(worldPt, pad);
          if (d < bestD) {
            bestD = d;
            best = { x: pad.x, y: pad.y, type: 'pad', label: `${comp.label || comp.defId}:${pad.label}` };
          }
        }
      }
      if (best) return best;
    }

    // 2. Trace & Outline Endpoints
    if (snaps.endpoint) {
      let bestD = radiusMm;
      if (doc.layers.traces.visible) {
        for (const tr of doc.traces) {
          if (exIds && exIds.has(tr.id)) continue;
          for (let pi = 0; pi < tr.points.length; pi++) {
            if (exVert && exVert.ref.kind === 'trace' && exVert.ref.id === tr.id && exVert.index === pi) continue;
            const p = tr.points[pi];
            const d = dist(worldPt, p);
            if (d < bestD) {
              bestD = d;
              best = { x: p.x, y: p.y, type: 'endpoint', label: 'Endpoint' };
            }
          }
        }
      }
      if (doc.layers.outline.visible) {
        for (const ol of doc.outlines) {
          if (exIds && exIds.has(ol.id)) continue;
          if (ol.type === 'circle') {
            const d = dist(worldPt, { x: ol.x, y: ol.y });
            if (d < bestD) {
              bestD = d;
              best = { x: ol.x, y: ol.y, type: 'endpoint', label: 'Center' };
            }
          } else {
            const verts = getOutlineVertices(ol);
            for (let vi = 0; vi < verts.length; vi++) {
              if (exVert && exVert.ref.kind === 'outline' && exVert.ref.id === ol.id && exVert.index === vi) continue;
              const v = verts[vi];
              const d = dist(worldPt, v);
              if (d < bestD) {
                bestD = d;
                best = { x: v.x, y: v.y, type: 'endpoint', label: 'Corner' };
              }
            }
          }
        }
      }
      if (best) return best;
    }

    // 3. Midpoints
    if (snaps.midpoint) {
      let bestD = radiusMm;
      if (doc.layers.traces.visible) {
        for (const tr of doc.traces) {
          if (exIds && exIds.has(tr.id)) continue;
          if (exVert && exVert.ref.kind === 'trace' && exVert.ref.id === tr.id) continue;
          for (let i = 0; i < tr.points.length - 1; i++) {
            const mid = {
              x: (tr.points[i].x + tr.points[i + 1].x) / 2,
              y: (tr.points[i].y + tr.points[i + 1].y) / 2
            };
            const d = dist(worldPt, mid);
            if (d < bestD) {
              bestD = d;
              best = { x: mid.x, y: mid.y, type: 'midpoint', label: 'Midpoint' };
            }
          }
        }
      }
      if (doc.layers.outline.visible) {
        for (const ol of doc.outlines) {
          if (exIds && exIds.has(ol.id)) continue;
          if (exVert && exVert.ref.kind === 'outline' && exVert.ref.id === ol.id) continue;
          for (const [a, b] of getOutlineSegments(ol)) {
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            const d = dist(worldPt, mid);
            if (d < bestD) {
              bestD = d;
              best = { x: mid.x, y: mid.y, type: 'midpoint', label: 'Edge Mid' };
            }
          }
        }
      }
      if (best) return best;
    }

    // 4. Outline Edges
    if (snaps.edge && doc.layers.outline.visible) {
      let bestD = radiusMm * 0.85;
      for (const ol of doc.outlines) {
        if (exIds && exIds.has(ol.id)) continue;
        if (exVert && exVert.ref.kind === 'outline' && exVert.ref.id === ol.id) continue;
        if (ol.type === 'circle') {
          const dCenter = dist(worldPt, { x: ol.x, y: ol.y });
          const dEdge = Math.abs(dCenter - ol.r);
          if (dEdge < bestD && dCenter > 1e-4) {
            bestD = dEdge;
            const ux = (worldPt.x - ol.x) / dCenter;
            const uy = (worldPt.y - ol.y) / dCenter;
            best = { x: ol.x + ux * ol.r, y: ol.y + uy * ol.r, type: 'edge', label: 'Circle Edge' };
          }
        } else {
          for (const [a, b] of getOutlineSegments(ol)) {
            const c = closestPointOnSegment(worldPt, a, b);
            const d = dist(worldPt, c);
            if (d < bestD) {
              bestD = d;
              best = { x: c.x, y: c.y, type: 'edge', label: 'Outline Edge' };
            }
          }
        }
      }
      if (best) return best;
    }

    // 5. Grid
    if (snaps.grid) {
      const g = doc.settings.gridSizeMm || 6.35;
      return {
        x: Math.round(worldPt.x / g) * g,
        y: Math.round(worldPt.y / g) * g,
        type: 'grid',
        label: 'Grid'
      };
    }

    return { x: worldPt.x, y: worldPt.y, type: 'none', label: 'Free' };
  }

  /**
   * Proper segment-segment intersection (excluding shared endpoints).
   */
  function segmentIntersection(a1, a2, b1, b2) {
    const dax = a2.x - a1.x;
    const day = a2.y - a1.y;
    const dbx = b2.x - b1.x;
    const dby = b2.y - b1.y;
    const denom = dax * dby - day * dbx;
    if (Math.abs(denom) < 1e-9) return null; // parallel / collinear

    const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
    const u = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / denom;

    // Exclude touching endpoints (margin 0.01)
    if (t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99) {
      return { x: a1.x + t * dax, y: a1.y + t * day };
    }
    return null;
  }

  /**
   * Find all crossings between different traces and check if covered by an insulation bridge.
   */
  function findTraceCrossings(traces, insulations) {
    const crossings = [];
    const seen = [];

    for (let i = 0; i < traces.length; i++) {
      const ta = traces[i];
      if (!ta.points || ta.points.length < 2) continue;
      for (let j = i + 1; j < traces.length; j++) {
        const tb = traces[j];
        if (!tb.points || tb.points.length < 2) continue;
        // Same named net doesn't short-circuit
        if (ta.net && tb.net && ta.net === tb.net) continue;

        for (let sa = 0; sa < ta.points.length - 1; sa++) {
          const a1 = ta.points[sa], a2 = ta.points[sa + 1];
          const aMinX = Math.min(a1.x, a2.x), aMaxX = Math.max(a1.x, a2.x);
          const aMinY = Math.min(a1.y, a2.y), aMaxY = Math.max(a1.y, a2.y);
          for (let sb = 0; sb < tb.points.length - 1; sb++) {
            const b1 = tb.points[sb], b2 = tb.points[sb + 1];
            // Fast AABB rejection before exact segment intersection
            if (
              aMaxX < Math.min(b1.x, b2.x) ||
              aMinX > Math.max(b1.x, b2.x) ||
              aMaxY < Math.min(b1.y, b2.y) ||
              aMinY > Math.max(b1.y, b2.y)
            ) {
              continue;
            }
            const pt = segmentIntersection(a1, a2, b1, b2);
            if (!pt) continue;
            // Deduplicate close crossings
            if (seen.some((p) => dist(p, pt) < 1.0)) continue;
            seen.push(pt);

            const insulated = (insulations || []).some(
              (ins) => dist(ins, pt) <= Math.max(ins.size || 6, 4) * 0.75
            );
            crossings.push({
              x: pt.x,
              y: pt.y,
              traceA: ta.id,
              traceB: tb.id,
              insulated
            });
          }
        }
      }
    }
    return crossings;
  }

  function traceLengthMm(trace) {
    if (!trace || !trace.points || trace.points.length < 2) return 0;
    let total = 0;
    for (let i = 0; i < trace.points.length - 1; i++) {
      total += dist(trace.points[i], trace.points[i + 1]);
    }
    return total;
  }

  function pointInPolygon(pt, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y;
      const xj = poly[j].x, yj = poly[j].y;
      const intersect =
        yi > pt.y !== yj > pt.y &&
        pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  E.Geometry = {
    MM_PER_IN,
    MM_PER_CM,
    UNIT_META,
    GRID_PRESETS,
    mmToUnit,
    unitToMm,
    formatUnit,
    parseDimension,
    parseDimensionPair,
    dist,
    rotatePoint,
    getComponentWorldPads,
    getOutlineVertices,
    getOutlineBounds,
    getOutlineSegments,
    getEditablePoints,
    getDocumentBounds,
    closestPointOnSegment,
    distToSegment,
    constrainAngle45,
    findSnapPoint,
    segmentIntersection,
    findTraceCrossings,
    traceLengthMm,
    pointInPolygon
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = E.Geometry;
  }
})(typeof window !== 'undefined' ? window : globalThis);
