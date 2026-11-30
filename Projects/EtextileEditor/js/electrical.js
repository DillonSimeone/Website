/* js/electrical.js - Conductive Thread Resistance (Ohm), Voltage Drop & DRC Analyzer */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  const THREAD_PRESETS = [
    {
      id: 'silver_2ply',
      name: 'Silver-Plated Nylon (Shieldex 117/17 2-ply)',
      ohmPerMeter: 50,
      note: 'Recommended for haptics: low resistance, washable'
    },
    {
      id: 'silver_4ply',
      name: 'Silver-Plated Nylon Heavy (235/34 4-ply)',
      ohmPerMeter: 18,
      note: 'Very low resistance: ideal for power/GND buses'
    },
    {
      id: 'stainless_2ply',
      name: 'Stainless Steel Thread (2-ply)',
      ohmPerMeter: 55,
      note: 'Durable & corrosion-proof, stiffer to embroider'
    },
    {
      id: 'stainless_3ply',
      name: 'Stainless Steel Heavy (3-ply)',
      ohmPerMeter: 28,
      note: 'Heavy duty stainless bus'
    },
    {
      id: 'custom',
      name: 'Custom Thread (Ω/m)',
      ohmPerMeter: 50,
      note: 'Enter custom thread resistivity'
    }
  ];

  function getThreadOhmPerMeter(settings) {
    if (!settings) return 50;
    if (settings.threadPresetId === 'custom') {
      return Math.max(0.1, Number(settings.customOhmPerMeter) || 50);
    }
    const preset = THREAD_PRESETS.find((t) => t.id === settings.threadPresetId);
    return preset ? preset.ohmPerMeter : 50;
  }

  /**
   * Compute resistance and voltage drop for a single trace.
   */
  function analyzeTrace(trace, settings) {
    const Geo = E.Geometry;
    const lengthMm = Geo.traceLengthMm(trace);
    const lengthM = lengthMm / 1000;
    const passes = Math.max(1, Number(trace.passes) || 2);
    const rho = getThreadOhmPerMeter(settings);
    // Parallel conductive passes divide resistance proportionally
    const resistanceOhm = (lengthM * rho) / passes;
    const currentA = Math.max(0, Number(settings.motorCurrentMa ?? 70)) / 1000;
    const supplyV = Math.max(0.1, Number(settings.supplyVoltage ?? 3.3));
    const voltageDropV = resistanceOhm * currentA;
    const dropPct = (voltageDropV / supplyV) * 100;
    const deliveredV = Math.max(0, supplyV - voltageDropV);
    const stitchLen = Math.max(0.5, Number(trace.stitchLengthMm) || 2.5);
    const estStitches = Math.ceil((lengthMm / stitchLen) * passes) + 6; // +6 for tie-in/out

    const warnPct = Number(settings.drcWarnPct) > 0 ? Number(settings.drcWarnPct) : 12;
    const errPct = Number(settings.drcErrPct) > 0 ? Number(settings.drcErrPct) : 25;

    let status = 'ok';
    if (dropPct >= errPct) status = 'err';
    else if (dropPct >= warnPct) status = 'warn';

    // Minimum even passes needed to bring dropPct below warnPct
    const neededRaw = (lengthM * rho * currentA) / (supplyV * (warnPct / 100));
    const recommendedPasses = Math.min(16, Math.max(passes + 2, Math.ceil(neededRaw / 2) * 2));

    return {
      id: trace.id,
      net: trace.net || '',
      needle: trace.needle || 1,
      passes,
      recommendedPasses,
      lengthMm,
      threadUsedMm: lengthMm * passes,
      resistanceOhm,
      voltageDropV,
      dropPct,
      deliveredV,
      estStitches,
      status
    };
  }

  /**
   * Run full electrical + DRC analysis on the document.
   */
  function analyzeDocument(doc) {
    const Geo = E.Geometry;
    const settings = doc.settings || {};
    const traceReports = (doc.traces || []).map((t) => analyzeTrace(t, settings));
    const crossings = Geo.findTraceCrossings(doc.traces || [], doc.insulations || []);
    const uninsulated = crossings.filter((c) => !c.insulated);

    let totalThreadMm = 0;
    let totalStitches = 0;
    let maxOhm = 0;
    let maxDropPct = 0;
    const highDropTraces = [];

    for (const r of traceReports) {
      totalThreadMm += r.threadUsedMm;
      totalStitches += r.estStitches;
      if (r.resistanceOhm > maxOhm) maxOhm = r.resistanceOhm;
      if (r.dropPct > maxDropPct) maxDropPct = r.dropPct;
      if (r.status !== 'ok') highDropTraces.push(r);
    }

    const drcIssues = [];
    if (uninsulated.length > 0) {
      drcIssues.push({
        severity: 'err',
        code: 'UNINSULATED_CROSSING',
        message: `${uninsulated.length} uninsulated trace crossing${uninsulated.length > 1 ? 's' : ''} (short-circuit risk). Click "Auto-Insulate" or FIX to add bridges.`
      });
    }
    for (const r of highDropTraces) {
      const canBump = r.recommendedPasses > r.passes;
      drcIssues.push({
        severity: r.status === 'err' ? 'err' : 'warn',
        code: 'HIGH_VDROP',
        traceId: r.id,
        recommendedPasses: r.recommendedPasses,
        canFix: canBump,
        message: canBump
          ? `Trace ${r.net || r.id.slice(-5)}: ${r.resistanceOhm.toFixed(1)} Ohm (${r.dropPct.toFixed(0)}% drop @ ${settings.motorCurrentMa}mA). Bump passes ${r.passes} -> ${r.recommendedPasses}.`
          : `Trace ${r.net || r.id.slice(-5)}: ${r.resistanceOhm.toFixed(1)} Ohm (${r.dropPct.toFixed(0)}% drop @ ${settings.motorCurrentMa}mA). At max 16 passes; use heavier silver thread.`
      });
    }

    const overallStatus = drcIssues.some((i) => i.severity === 'err')
      ? 'err'
      : drcIssues.some((i) => i.severity === 'warn')
      ? 'warn'
      : 'ok';

    return {
      threadOhmPerMeter: getThreadOhmPerMeter(settings),
      traceReports,
      crossings,
      uninsulatedCount: uninsulated.length,
      totalThreadM: totalThreadMm / 1000,
      totalStitches,
      maxOhm,
      maxDropPct,
      drcIssues,
      overallStatus
    };
  }

  E.Electrical = {
    THREAD_PRESETS,
    getThreadOhmPerMeter,
    analyzeTrace,
    analyzeDocument
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = E.Electrical;
  }
})(typeof window !== 'undefined' ? window : globalThis);
