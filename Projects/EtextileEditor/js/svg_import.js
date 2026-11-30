/* js/svg_import.js - SVG Path/Shape Importer for Fabric Outlines & Conductive Traces */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  /**
   * Sample a cubic Bezier curve into polyline points.
   */
  function sampleCubic(p0, p1, p2, p3, steps) {
    const out = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      out.push({
        x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
        y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y
      });
    }
    return out;
  }

  function sampleQuad(p0, p1, p2, steps) {
    const out = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      out.push({
        x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
        y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y
      });
    }
    return out;
  }

  /**
   * Parse an SVG path `d` attribute into one or more sub-polylines: [{ points, closed }].
   */
  function parsePathD(d) {
    const tokens = (d || '').match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
    if (!tokens) return [];

    const shapes = [];
    let current = [];
    let cx = 0, cy = 0;
    let sx = 0, sy = 0;
    let cmd = null;
    let i = 0;

    function nextNum() {
      return parseFloat(tokens[i++]);
    }

    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i])) {
        cmd = tokens[i++];
      }
      if (!cmd) break;

      if (cmd === 'M' || cmd === 'm') {
        if (current.length >= 2) shapes.push({ points: current, closed: false });
        const x = nextNum();
        const y = nextNum();
        cx = cmd === 'm' ? cx + x : x;
        cy = cmd === 'm' ? cy + y : y;
        sx = cx; sy = cy;
        current = [{ x: cx, y: cy }];
        cmd = cmd === 'm' ? 'l' : 'L';
      } else if (cmd === 'L' || cmd === 'l') {
        const x = nextNum();
        const y = nextNum();
        cx = cmd === 'l' ? cx + x : x;
        cy = cmd === 'l' ? cy + y : y;
        current.push({ x: cx, y: cy });
      } else if (cmd === 'H' || cmd === 'h') {
        const x = nextNum();
        cx = cmd === 'h' ? cx + x : x;
        current.push({ x: cx, y: cy });
      } else if (cmd === 'V' || cmd === 'v') {
        const y = nextNum();
        cy = cmd === 'v' ? cy + y : y;
        current.push({ x: cx, y: cy });
      } else if (cmd === 'C' || cmd === 'c') {
        const x1 = nextNum(), y1 = nextNum();
        const x2 = nextNum(), y2 = nextNum();
        const x = nextNum(), y = nextNum();
        const p0 = { x: cx, y: cy };
        const p1 = cmd === 'c' ? { x: cx + x1, y: cy + y1 } : { x: x1, y: y1 };
        const p2 = cmd === 'c' ? { x: cx + x2, y: cy + y2 } : { x: x2, y: y2 };
        const p3 = cmd === 'c' ? { x: cx + x, y: cy + y } : { x, y };
        current.push(...sampleCubic(p0, p1, p2, p3, 8));
        cx = p3.x; cy = p3.y;
      } else if (cmd === 'Q' || cmd === 'q') {
        const x1 = nextNum(), y1 = nextNum();
        const x = nextNum(), y = nextNum();
        const p0 = { x: cx, y: cy };
        const p1 = cmd === 'q' ? { x: cx + x1, y: cy + y1 } : { x: x1, y: y1 };
        const p2 = cmd === 'q' ? { x: cx + x, y: cy + y } : { x, y };
        current.push(...sampleQuad(p0, p1, p2, 6));
        cx = p2.x; cy = p2.y;
      } else if (cmd === 'Z' || cmd === 'z') {
        if (current.length >= 2) {
          shapes.push({ points: current, closed: true });
        }
        current = [];
        cx = sx; cy = sy;
        cmd = null;
      } else {
        // Unsupported command (e.g. A/S/T): skip token safely
        i++;
      }
    }
    if (current.length >= 2) shapes.push({ points: current, closed: false });
    return shapes;
  }

  /**
   * Parse an SVG string into normalized polylines scaled to targetWidthMm.
   * Works in browser (DOMParser) and Node (lightweight regex fallback for tests).
   */
  function parseSVGString(svgText, targetWidthMm) {
    const rawShapes = [];

    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgText, 'image/svg+xml');
      const nodes = doc.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line');
      nodes.forEach((el) => {
        const tag = el.tagName.toLowerCase();
        if (tag === 'path') {
          rawShapes.push(...parsePathD(el.getAttribute('d')));
        } else if (tag === 'rect') {
          const x = parseFloat(el.getAttribute('x')) || 0;
          const y = parseFloat(el.getAttribute('y')) || 0;
          const w = parseFloat(el.getAttribute('width')) || 0;
          const h = parseFloat(el.getAttribute('height')) || 0;
          if (w > 0 && h > 0) {
            rawShapes.push({
              closed: true,
              points: [
                { x, y },
                { x: x + w, y },
                { x: x + w, y: y + h },
                { x, y: y + h }
              ]
            });
          }
        } else if (tag === 'circle' || tag === 'ellipse') {
          const cx = parseFloat(el.getAttribute('cx')) || 0;
          const cy = parseFloat(el.getAttribute('cy')) || 0;
          const rx = parseFloat(el.getAttribute(tag === 'circle' ? 'r' : 'rx')) || 0;
          const ry = parseFloat(el.getAttribute(tag === 'circle' ? 'r' : 'ry')) || 0;
          if (rx > 0 && ry > 0) {
            const pts = [];
            for (let k = 0; k < 28; k++) {
              const a = (k / 28) * Math.PI * 2;
              pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
            }
            rawShapes.push({ closed: true, points: pts });
          }
        } else if (tag === 'polygon' || tag === 'polyline') {
          const nums = (el.getAttribute('points') || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)/g);
          if (nums && nums.length >= 4) {
            const pts = [];
            for (let k = 0; k + 1 < nums.length; k += 2) {
              pts.push({ x: parseFloat(nums[k]), y: parseFloat(nums[k + 1]) });
            }
            rawShapes.push({ closed: tag === 'polygon', points: pts });
          }
        } else if (tag === 'line') {
          const x1 = parseFloat(el.getAttribute('x1')) || 0;
          const y1 = parseFloat(el.getAttribute('y1')) || 0;
          const x2 = parseFloat(el.getAttribute('x2')) || 0;
          const y2 = parseFloat(el.getAttribute('y2')) || 0;
          rawShapes.push({ closed: false, points: [{ x: x1, y: y1 }, { x: x2, y: y2 }] });
        }
      });
    } else {
      // Lightweight fallback for Node unit tests
      const pathMatches = svgText.matchAll(/<path[^>]*\bd="([^"]+)"/gi);
      for (const m of pathMatches) {
        rawShapes.push(...parsePathD(m[1]));
      }
    }

    if (!rawShapes.length) return [];

    // Compute bounding box & scale to targetWidthMm
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const sh of rawShapes) {
      for (const p of sh.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }

    const rawW = Math.max(1e-4, maxX - minX);
    const scale = targetWidthMm > 0 ? targetWidthMm / rawW : 1;

    return rawShapes.map((sh) => ({
      closed: sh.closed,
      points: sh.points.map((p) => ({
        x: (p.x - minX) * scale,
        y: (p.y - minY) * scale
      }))
    }));
  }

  /**
   * Import parsed SVG shapes into the document as Fabric Outlines or Conductive Traces.
   */
  function importSVGIntoDoc(doc, svgText, opts) {
    const State = E.State;
    const mode = opts.mode || 'outline'; // 'outline' | 'trace'
    const targetWidthMm = Number(opts.targetWidthMm) || 200;
    const offsetX = Number(opts.offsetX) || 0;
    const offsetY = Number(opts.offsetY) || 0;

    const shapes = parseSVGString(svgText, targetWidthMm);
    if (!shapes.length) return 0;

    let count = 0;
    for (const sh of shapes) {
      const pts = sh.points.map((p) => ({ x: p.x + offsetX, y: p.y + offsetY }));
      if (mode === 'outline' && pts.length >= 3) {
        doc.outlines.push({
          id: State.uid('ol'),
          type: 'polygon',
          name: `SVG Outline ${++count}`,
          points: pts,
          hemMarginMm: doc.settings.defaultHemMarginMm ?? 12.7
        });
      } else if (pts.length >= 2) {
        const finalPts = sh.closed ? pts.concat([{ x: pts[0].x, y: pts[0].y }]) : pts;
        doc.traces.push(
          State.createTrace(doc, {
            net: `SVG_${++count}`,
            points: finalPts
          })
        );
      }
    }
    return count;
  }

  E.SvgImport = {
    parsePathD,
    parseSVGString,
    importSVGIntoDoc
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = E.SvgImport;
  }
})(typeof window !== 'undefined' ? window : globalThis);
