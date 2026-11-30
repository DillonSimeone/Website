/* js/generator.js - Matrix Generator (Row/Col, Common-GND, Individual, DevKit, LED), LED Strip & Starter Templates */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  function autoInsulateCrossings(doc) {
    const Geo = E.Geometry;
    const State = E.State;
    const crossings = Geo.findTraceCrossings(doc.traces || [], doc.insulations || []);
    let added = 0;
    for (const c of crossings) {
      if (!c.insulated) {
        doc.insulations.push({
          id: State.uid('ins'),
          x: c.x,
          y: c.y,
          size: 7.5,
          label: 'Bridge'
        });
        added++;
      }
    }
    return added;
  }

  /**
   * Shared helper: route 5V, GND, and serpentine Data bus for both Addr LED Matrix & DevKit combo modules.
   */
  function routeLedBus(ctx) {
    const {
      motors, rows, cols, bounds, hem, isBottom, portApproachY, portYDir,
      pad5V, padDin, padGnd, passes, padIdx, rail5VX, railGndX, approachOffset, addTrace
    } = ctx;
    const powerPasses = passes + 2;
    const farRow = isBottom ? 0 : rows - 1;
    const y5Far = motors[farRow][0].pads[padIdx.v5].y;
    const yGndFar = motors[farRow][0].pads[padIdx.gnd].y + (padIdx.gndOffsetY || 0);

    // 5V vertical trunk (Needle 4 Amber)
    const y5Lane = portApproachY + portYDir * approachOffset;
    addTrace(
      [{ x: rail5VX, y: y5Far }, { x: rail5VX, y: y5Lane }, { x: pad5V.x, y: y5Lane }, pad5V],
      4,
      'LED_5V',
      powerPasses
    );

    // GND vertical trunk (Needle 3 Green)
    const yGndLane = portApproachY + portYDir * (approachOffset + 4);
    addTrace(
      [{ x: railGndX, y: yGndFar }, { x: railGndX, y: yGndLane }, { x: padGnd.x, y: yGndLane }, padGnd],
      3,
      'LED_GND',
      powerPasses
    );

    // Horizontal 5V & GND row rails
    for (let r = 0; r < rows; r++) {
      const y5 = motors[r][0].pads[padIdx.v5].y;
      const yG = motors[r][0].pads[padIdx.gnd].y + (padIdx.gndOffsetY || 0);
      const end5X = rail5VX < motors[r][0].inst.x ? motors[r][cols - 1].pads[padIdx.v5].x : motors[r][0].pads[padIdx.v5].x;
      const endGX = railGndX < motors[r][0].inst.x ? motors[r][cols - 1].pads[padIdx.gnd].x : motors[r][0].pads[padIdx.gnd].x;
      addTrace([{ x: rail5VX, y: y5 }, { x: end5X, y: y5 }], 4, 'LED_5V', passes);
      addTrace([{ x: railGndX, y: yG }, { x: endGX, y: yG }], 3, 'LED_GND', passes);
      if (padIdx.gndOffsetY) {
        for (let c = 0; c < cols; c++) {
          const gp = motors[r][c].pads[padIdx.gnd];
          addTrace([gp, { x: gp.x, y: yG }], 3, 'LED_GND', passes);
        }
      }
    }

    // Serpentine Data chain (Needle 5 Violet)
    const chain = [];
    for (let r = 0; r < rows; r++) {
      const seq = r % 2 === 0 ? [...Array(cols).keys()] : [...Array(cols).keys()].reverse();
      for (const c of seq) chain.push(motors[r][c]);
    }
    const firstDin = chain[0].pads[padIdx.din];
    const yDinLane = portApproachY + portYDir * (approachOffset + 8);
    addTrace(
      [padDin, { x: padDin.x, y: yDinLane }, { x: firstDin.x - 5, y: yDinLane }, { x: firstDin.x - 5, y: firstDin.y }, firstDin],
      5,
      'LED_DATA',
      passes
    );
    for (let i = 0; i < chain.length - 1; i++) {
      const aOut = chain[i].pads[padIdx.dout];
      const bIn = chain[i + 1].pads[padIdx.din];
      if (Math.abs(aOut.y - bIn.y) < 1) {
        addTrace([aOut, bIn], 5, 'LED_DATA', passes);
      } else {
        const midY = (aOut.y + bIn.y) / 2;
        addTrace([aOut, { x: aOut.x, y: midY }, { x: bIn.x, y: midY }, bIn], 5, 'LED_DATA', passes);
      }
    }
  }

  function createDefaultTowelOutline() {
    const Geo = E.Geometry;
    const State = E.State;
    return {
      id: State.uid('ol'),
      type: 'rect',
      name: 'Hand Towel 16"x28"',
      x: 0,
      y: 0,
      w: 16 * Geo.MM_PER_IN,
      h: 28 * Geo.MM_PER_IN,
      hemMarginMm: 0.75 * Geo.MM_PER_IN
    };
  }

  function generateHapticMatrix(doc, opts) {
    const Geo = E.Geometry;
    const State = E.State;
    const Comp = E.Components;

    const rows = Math.max(1, Math.min(12, Math.round(opts.rows || 4)));
    const cols = Math.max(1, Math.min(12, Math.round(opts.cols || 4)));
    const motorDefId = opts.motorDefId || 'haptic_coin_10mm';
    const isAddrLedMatrix = motorDefId === 'addr_led';
    const isDevKit = motorDefId.startsWith('haptic_devkit_');
    const topology = isAddrLedMatrix ? 'addr_serpentine' : (opts.topology || 'matrix');
    const corner = opts.corner || 'bottom-right';
    const passes = Math.max(2, Math.round(opts.passes || 4));
    const stitchLen = doc.settings.defaultStitchLengthMm || 2.5;
    const fitMode = opts.fitMode || 'autofit';
    const fixedSpacingMm = opts.spacingMm || 95.25;

    let outline = doc.outlines[0];
    if (!outline) {
      outline = createDefaultTowelOutline();
      doc.outlines.push(outline);
    }

    const bounds = Geo.getOutlineBounds(outline);
    const hem = outline.hemMarginMm != null ? outline.hemMarginMm : 19.05;

    if (opts.clearExisting !== false) {
      doc.components = [];
      doc.traces = [];
      doc.insulations = [];
      doc.splicePads = [];
    }

    const isBottom = corner.startsWith('bottom');
    const isRight = corner.endsWith('right');
    const estPins =
      topology === 'addr_serpentine' ? 3 : topology === 'matrix' ? rows + cols : topology === 'common_gnd' ? rows * cols + 1 : rows * cols * 2;
    const portReserveY = Math.min(110, 34 + Math.min(estPins, 20) * 2.2 + (isDevKit ? 18 : 0));
    const busReserveX = 28;

    const innerMinX = bounds.minX + hem + (isRight ? 18 : busReserveX);
    const innerMaxX = bounds.maxX - hem - (isRight ? busReserveX : 18);
    const innerMinY = bounds.minY + hem + (isBottom ? 22 : portReserveY);
    const innerMaxY = bounds.maxY - hem - (isBottom ? portReserveY : 22);

    const usableW = Math.max(40, innerMaxX - innerMinX);
    const usableH = Math.max(40, innerMaxY - innerMinY);

    let stepX = cols > 1 ? usableW / (cols - 1) : 0;
    let stepY = rows > 1 ? usableH / (rows - 1) : 0;
    if (fitMode === 'fixed') {
      stepX = fixedSpacingMm;
      stepY = fixedSpacingMm;
    }

    const gridW = (cols - 1) * stepX;
    const gridH = (rows - 1) * stepY;
    const startX = innerMinX + (usableW - gridW) / 2;
    const startY = innerMinY + (usableH - gridH) / 2;

    const motorDef = Comp.getDefById(motorDefId, doc);
    const labelPrefix = isAddrLedMatrix || motorDefId === 'basic_led' ? 'D' : 'M';
    const motors = [];
    let mNum = 1;
    for (let r = 0; r < rows; r++) {
      const rowArr = [];
      for (let c = 0; c < cols; c++) {
        const mx = startX + c * stepX;
        const my = startY + r * stepY;
        const inst = {
          id: State.uid('part'),
          defId: motorDefId,
          label: `${labelPrefix}${mNum++}`,
          x: mx,
          y: my,
          rotation: 0
        };
        doc.components.push(inst);
        const pads = Geo.getComponentWorldPads(inst, motorDef);
        rowArr.push({ inst, pads, r, c });
      }
      motors.push(rowArr);
    }

    let pinLabels = [];
    if (topology === 'addr_serpentine') {
      pinLabels = ['5V', 'DIN', 'GND'];
    } else if (topology === 'matrix') {
      for (let r = 0; r < rows; r++) pinLabels.push(`R${r + 1}`);
      for (let c = 0; c < cols; c++) pinLabels.push(`C${c + 1}`);
    } else if (topology === 'common_gnd') {
      pinLabels.push('GND');
      for (let i = 1; i <= rows * cols; i++) pinLabels.push(`${labelPrefix}${i}`);
    } else {
      for (let i = 1; i <= rows * cols; i++) {
        pinLabels.push(`${i}+`);
        pinLabels.push(`${i}-`);
      }
    }
    if (isDevKit) {
      pinLabels.push('5V', 'LED_IN', 'LED_GND');
    }

    const pinCount = pinLabels.length;
    const pitchMm = pinCount > 18 ? 3.8 : pinCount > 10 ? 4.5 : 5.5;
    const portDefId = `gen_edge_port_${pinCount}p`;
    const portDef = Comp.createEdgePortDef(
      pinCount,
      pitchMm,
      pinLabels,
      portDefId,
      `Edge Port ${pinCount}-Pin (${topology === 'matrix' ? 'Matrix' : topology === 'common_gnd' ? 'Common-GND' : 'Direct'})`
    );

    doc.customComponents = (doc.customComponents || []).filter((d) => d.id !== portDefId);
    doc.customComponents.push(portDef);

    const portMarginX = Math.max(hem + portDef.width / 2 + 4, 24);
    const portX = isRight
      ? Math.max(bounds.minX + portMarginX, bounds.maxX - portMarginX)
      : Math.min(bounds.maxX - portMarginX, bounds.minX + portMarginX);
    const portY = isBottom
      ? bounds.maxY - hem - portDef.height / 2 - 2
      : bounds.minY + hem + portDef.height / 2 + 2;
    const portRot = isBottom ? 0 : 180;

    const portInst = {
      id: State.uid('port'),
      defId: portDefId,
      label: 'J1_PORT',
      x: portX,
      y: portY,
      rotation: portRot
    };
    doc.components.push(portInst);
    const portPads = Geo.getComponentWorldPads(portInst, portDef);

    const sideBusBaseX = isRight ? bounds.maxX - hem - 6 : bounds.minX + hem + 6;
    const sideDir = isRight ? -1 : 1;
    const portApproachY = isBottom ? portY - portDef.height / 2 - 8 : portY + portDef.height / 2 + 8;
    const portYDir = isBottom ? -1 : 1;

    function addTrace(points, needle, net, tracePasses) {
      const clean = [];
      for (const p of points) {
        const prev = clean[clean.length - 1];
        if (!prev || Geo.dist(prev, p) > 0.25) clean.push({ x: p.x, y: p.y });
      }
      if (clean.length < 2) return;
      doc.traces.push(
        State.createTrace(doc, {
          net,
          needle,
          passes: tracePasses || passes,
          stitchLengthMm: stitchLen,
          points: clean
        })
      );
    }

    if (topology === 'addr_serpentine') {
      routeLedBus({
        motors, rows, cols, bounds, hem, isBottom, portApproachY, portYDir,
        pad5V: portPads[0],
        padDin: portPads[1],
        padGnd: portPads[2],
        passes,
        padIdx: { din: 0, dout: 1, v5: 2, gnd: 3, gndOffsetY: 0 },
        rail5VX: bounds.minX + hem + 8,
        railGndX: bounds.maxX - hem - 8,
        approachOffset: 2,
        addTrace
      });
    } else if (topology === 'matrix') {
      for (let r = 0; r < rows; r++) {
        const orderedCols = isRight ? [...Array(cols).keys()] : [...Array(cols).keys()].reverse();
        const busY = motors[r][0].inst.y - 10;
        for (const c of orderedCols) {
          const pPlus = motors[r][c].pads[0];
          addTrace([pPlus, { x: pPlus.x, y: busY }], 1, `ROW_${r + 1}`, passes);
        }
        const firstPlus = motors[r][orderedCols[0]].pads[0];
        const laneX = sideBusBaseX + sideDir * (r * 4.2);
        const portPad = portPads[r];
        const laneY = portApproachY + portYDir * (r * 3.8);
        addTrace(
          [
            { x: firstPlus.x, y: busY },
            { x: laneX, y: busY },
            { x: laneX, y: laneY },
            { x: portPad.x, y: laneY },
            { x: portPad.x, y: portPad.y }
          ],
          1,
          `ROW_${r + 1}`,
          passes
        );
      }

      for (let c = 0; c < cols; c++) {
        const busX = motors[0][c].pads[1].x + 3;
        for (let r = 0; r < rows; r++) {
          const pMinus = motors[r][c].pads[1];
          addTrace([pMinus, { x: busX, y: pMinus.y }], 2, `COL_${c + 1}`, passes);
        }
        const topY = motors[0][c].pads[1].y;
        const botY = motors[rows - 1][c].pads[1].y;
        const portPad = portPads[rows + c];
        const laneY = portApproachY + portYDir * ((rows + c) * 3.8);
        const colPts = isBottom
          ? [{ x: busX, y: topY }, { x: busX, y: botY }, { x: busX, y: laneY }, { x: portPad.x, y: laneY }, portPad]
          : [{ x: busX, y: botY }, { x: busX, y: topY }, { x: busX, y: laneY }, { x: portPad.x, y: laneY }, portPad];
        addTrace(colPts, 2, `COL_${c + 1}`, passes);
      }
    } else if (topology === 'common_gnd') {
      const gndPasses = passes + 2;
      const gndPad = portPads[0];
      const gndTrunkX = isRight ? bounds.minX + hem + 8 : bounds.maxX - hem - 8;
      const farRow = isBottom ? 0 : rows - 1;

      addTrace(
        [
          { x: gndTrunkX, y: motors[farRow][0].inst.y + 10 },
          { x: gndTrunkX, y: portApproachY + portYDir * 2 },
          { x: gndPad.x, y: portApproachY + portYDir * 2 },
          gndPad
        ],
        3,
        'GND',
        gndPasses
      );

      for (let r = 0; r < rows; r++) {
        const gndY = motors[r][0].inst.y + 10;
        const farthestX = isRight ? motors[r][cols - 1].pads[1].x : motors[r][0].pads[1].x;
        addTrace([{ x: gndTrunkX, y: gndY }, { x: farthestX, y: gndY }], 3, 'GND', gndPasses);
        for (let c = 0; c < cols; c++) {
          const pMinus = motors[r][c].pads[1];
          addTrace([pMinus, { x: pMinus.x, y: gndY }], 3, 'GND', passes);
        }
      }

      let idx = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const pPlus = motors[r][c].pads[0];
          const portPad = portPads[1 + idx];
          const needle = r % 2 === 0 ? 1 : 2;
          const channelX = pPlus.x - 4 - r * 3.2;
          const laneY = portApproachY + portYDir * (6 + idx * 2.6);
          addTrace(
            [pPlus, { x: channelX, y: pPlus.y }, { x: channelX, y: laneY }, { x: portPad.x, y: laneY }, portPad],
            needle,
            `M${idx + 1}_SIG`,
            passes
          );
          idx++;
        }
      }
    } else {
      let idx = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const m = motors[r][c];
          const padPos = portPads[idx * 2];
          const padNeg = portPads[idx * 2 + 1];
          const chPosX = m.pads[0].x - 3 - r * 3.0;
          const chNegX = m.pads[1].x + 3 + r * 3.0;
          const lanePosY = portApproachY + portYDir * (4 + idx * 4.4);
          const laneNegY = portApproachY + portYDir * (6 + idx * 4.4);

          addTrace(
            [m.pads[0], { x: chPosX, y: m.pads[0].y }, { x: chPosX, y: lanePosY }, { x: padPos.x, y: lanePosY }, padPos],
            1,
            `M${idx + 1}+`,
            passes
          );
          addTrace(
            [m.pads[1], { x: chNegX, y: m.pads[1].y }, { x: chNegX, y: laneNegY }, { x: padNeg.x, y: laneNegY }, padNeg],
            2,
            `M${idx + 1}-`,
            passes
          );
          idx++;
        }
      }
    }

    if (isDevKit) {
      const nBase = portPads.length - 3;
      // Place LED power trunks on the side opposite to sideBusBaseX so they never overlap row buses
      const ledRailBaseX = isRight ? bounds.minX + hem + 6 : bounds.maxX - hem - 6;
      const ledRailStep = isRight ? 5 : -5;
      routeLedBus({
        motors, rows, cols, bounds, hem, isBottom, portApproachY, portYDir,
        pad5V: portPads[nBase],
        padDin: portPads[nBase + 1],
        padGnd: portPads[nBase + 2],
        passes,
        padIdx: { din: 2, dout: 3, v5: 4, gnd: 5, gndOffsetY: 3 },
        rail5VX: ledRailBaseX,
        railGndX: ledRailBaseX + ledRailStep,
        approachOffset: 18,
        addTrace
      });
    }

    if (opts.insulate !== false) {
      autoInsulateCrossings(doc);
    }

    return {
      motorCount: rows * cols,
      pinCount,
      traceCount: doc.traces.length,
      insulationCount: doc.insulations.length
    };
  }

  /**
   * 00Legendary's Addressable LED Strip Maker.
   * Note: For addr_led, 5V pad is at local (0, -6.5) and GND pad is at local (0, +6.5).
   * Normal (nx = -uy, ny = ux) points along local +Y (GND side), so 5V sits at -normal and GND sits at +normal.
   */
  function generateLedStrip(doc, pathPoints, opts) {
    const Geo = E.Geometry;
    const State = E.State;
    const Comp = E.Components;

    if (!pathPoints || pathPoints.length < 2) return { ledCount: 0, traceCount: 0 };

    const spacingMm = Math.max(18, Number(opts.spacingMm) || 30);
    const halfWidth = Math.max(10, (Number(opts.railWidthMm) || 30) / 2);
    const passes = Math.max(2, Math.round(opts.passes || 2));
    const splice = opts.splice || 'start';
    const stitchLen = doc.settings.defaultStitchLengthMm || 2.5;

    const rail5VPts = [];
    const railGndPts = [];
    const placedLeds = [];
    const ledDef = Comp.getDefById('addr_led', doc);

    let accum = spacingMm * 0.5;
    let ledIdx = doc.components.length + 1;

    for (let i = 0; i < pathPoints.length - 1; i++) {
      const a = pathPoints[i];
      const b = pathPoints[i + 1];
      const segLen = Geo.dist(a, b);
      if (segLen < 1) continue;
      const ux = (b.x - a.x) / segLen;
      const uy = (b.y - a.y) / segLen;
      const nx = -uy; // local +Y (GND side)
      const ny = ux;
      const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;

      if (i === 0) {
        rail5VPts.push({ x: a.x - nx * halfWidth, y: a.y - ny * halfWidth });
        railGndPts.push({ x: a.x + nx * halfWidth, y: a.y + ny * halfWidth });
      }
      rail5VPts.push({ x: b.x - nx * halfWidth, y: b.y - ny * halfWidth });
      railGndPts.push({ x: b.x + nx * halfWidth, y: b.y + ny * halfWidth });

      let pos = accum;
      while (pos <= segLen) {
        const lx = a.x + ux * pos;
        const ly = a.y + uy * pos;
        const inst = {
          id: State.uid('led'),
          defId: 'addr_led',
          label: `LED${ledIdx++}`,
          x: lx,
          y: ly,
          rotation: Math.round(angleDeg)
        };
        doc.components.push(inst);
        const pads = Geo.getComponentWorldPads(inst, ledDef);
        placedLeds.push({
          inst,
          pads,
          segIndex: i,
          rail5V: { x: lx - nx * halfWidth, y: ly - ny * halfWidth },
          railGnd: { x: lx + nx * halfWidth, y: ly + ny * halfWidth }
        });
        pos += spacingMm;
      }
      accum = pos - segLen;
    }

    let addedTraces = 0;
    function pushTr(pts, needle, net) {
      if (pts.length < 2) return;
      doc.traces.push(State.createTrace(doc, { net, needle, passes, stitchLengthMm: stitchLen, points: pts }));
      addedTraces++;
    }

    // Parallel 5V (Green = Needle 3) and GND (Blue = Needle 7) rails
    pushTr(rail5VPts, 3, 'STRIP_5V');
    pushTr(railGndPts, 7, 'STRIP_GND');

    // Data line (Red = Needle 1) routed through path corners + non-crossing power taps per LED
    if (placedLeds.length > 0) {
      const startLeg = [pathPoints[0]];
      for (let s = 1; s <= placedLeds[0].segIndex; s++) startLeg.push(pathPoints[s]);
      startLeg.push(placedLeds[0].pads[0]);
      pushTr(startLeg, 1, 'STRIP_DATA');

      for (let i = 0; i < placedLeds.length; i++) {
        const cur = placedLeds[i];
        pushTr([cur.pads[2], cur.rail5V], 3, 'STRIP_5V');
        pushTr([cur.pads[3], cur.railGnd], 7, 'STRIP_GND');
        if (i < placedLeds.length - 1) {
          const next = placedLeds[i + 1];
          const dataLeg = [cur.pads[1]];
          for (let s = cur.segIndex + 1; s <= next.segIndex; s++) dataLeg.push(pathPoints[s]);
          dataLeg.push(next.pads[0]);
          pushTr(dataLeg, 1, 'STRIP_DATA');
        }
      }
      const lastLed = placedLeds[placedLeds.length - 1];
      const endLeg = [lastLed.pads[1]];
      for (let s = lastLed.segIndex + 1; s < pathPoints.length; s++) endLeg.push(pathPoints[s]);
      pushTr(endLeg, 1, 'STRIP_DATA');
    } else {
      pushTr(pathPoints, 1, 'STRIP_DATA');
    }

    // Store conductive splice pads in doc.splicePads (NOT doc.insulations!)
    if (!Array.isArray(doc.splicePads)) doc.splicePads = [];
    function addSplicePads(ptData, pt5V, ptGnd) {
      doc.splicePads.push(
        { id: State.uid('spl'), x: pt5V.x, y: pt5V.y, needle: 3, size: 5.5, label: '5V' },
        { id: State.uid('spl'), x: ptData.x, y: ptData.y, needle: 1, size: 5.5, label: 'DIN' },
        { id: State.uid('spl'), x: ptGnd.x, y: ptGnd.y, needle: 7, size: 5.5, label: 'GND' }
      );
    }
    if (splice === 'start' || splice === 'both') {
      addSplicePads(pathPoints[0], rail5VPts[0], railGndPts[0]);
    }
    if (splice === 'end' || splice === 'both') {
      addSplicePads(
        pathPoints[pathPoints.length - 1],
        rail5VPts[rail5VPts.length - 1],
        railGndPts[railGndPts.length - 1]
      );
    }

    return { ledCount: placedLeds.length, traceCount: addedTraces };
  }

  function autoSizeTracePasses(doc) {
    const Elec = E.Electrical;
    if (!Elec) return;
    const rpt = Elec.analyzeDocument(doc);
    for (const iss of rpt.drcIssues) {
      if (iss.code === 'HIGH_VDROP' && iss.traceId) {
        const tr = doc.traces.find((t) => t.id === iss.traceId);
        if (tr && iss.recommendedPasses > (tr.passes || 2)) {
          tr.passes = iss.recommendedPasses;
        }
      }
    }
  }

  function createHandTowelTemplate(variant) {
    const State = E.State;
    const Geo = E.Geometry;
    const isDirect3x4 = variant === '3x4_direct';
    const isDevKit6 = variant === 'devkit_6led';
    const title = isDirect3x4
      ? '16x28 Hand Towel (3x4 Direct)'
      : isDevKit6
      ? '16x28 DevKit (4x4 + 6-LED Rings)'
      : '16x28 Hand Towel (4x4 Haptic)';
    const doc = State.createEmptyDoc(title);
    doc.settings.unit = 'in';
    doc.settings.gridSizeMm = 6.35;
    doc.settings.threadPresetId = 'silver_2ply';
    doc.settings.defaultPasses = 4;
    doc.settings.supplyVoltage = 3.3;
    doc.settings.motorCurrentMa = 70;

    doc.outlines.push(createDefaultTowelOutline());

    generateHapticMatrix(doc, {
      rows: 4,
      cols: isDirect3x4 ? 3 : 4,
      motorDefId: isDevKit6 ? 'haptic_devkit_6led' : 'haptic_coin_10mm',
      topology: isDirect3x4 ? 'common_gnd' : 'matrix',
      corner: 'bottom-right',
      passes: 4,
      fitMode: 'autofit',
      clearExisting: true,
      insulate: true
    });

    autoSizeTracePasses(doc);
    return doc;
  }

  E.Generator = {
    autoInsulateCrossings,
    autoSizeTracePasses,
    generateHapticMatrix,
    generateLedStrip,
    createHandTowelTemplate
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = E.Generator;
  }
})(typeof window !== 'undefined' ? window : globalThis);
