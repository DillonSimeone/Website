// Keep the saved reference and manual evidence tied to this particular run.
function assessReadiness(report, stored, confirmations, evidence, physicalEvidence) {
  const compare = typeof module === 'undefined' ? compareBuilds : require('./comparison').compareBuilds;
  const gates = report.gates.map(gate => ({ ...gate }));
  let reference = null;
  let comparison;
  if (!stored || !report.measurement) {
    gates.push({ name: 'Reference', status: 'pending', detail: 'Save a measured reference before checking a candidate.' });
  } else {
    try {
      const prior = JSON.parse(stored);
      comparison = compare(report.measurement, prior);
      if (Object.values(comparison.sizes).some(size => size.usedBytes - size.deltaBytes < 0 ||
          size.usedBytes - size.deltaBytes > size.limitBytes)) {
        throw Error('Invalid prior resource usage');
      }
      if (!prior.measuredAt || !(Date.parse(prior.measuredAt) < Date.parse(report.measurement.measuredAt))) {
        throw Error('Choose an earlier reference.');
      }
      reference = { measuredAt: prior.measuredAt, sizes: comparison.sizes };
      gates.push({ name: 'Reference', status: 'pass', detail: 'Compared with ' + prior.measuredAt });
    } catch {
      gates.push({ name: 'Reference', status: 'fail', detail: 'Reference unreadable or incompatible. Review environments and packages.' });
    }
  }
  let serialAcceptance;
  if (evidence && evidence.project === report.project && evidence.env === report.env && evidence.mode === 'reset') {
    const elf = report.firmware?.elfSha256;
    const matches = elf && evidence.chip === 'esp32c3' && evidence.cycles.length &&
      evidence.cycles.every(cycle => cycle.elf === elf);
    if (matches) {
      serialAcceptance = evidence;
      gates.push({ name: 'Serial boot', status: evidence.status === 'pass' ? 'pass' : 'fail',
        detail: evidence.port + ' · ' + evidence.cycles.length + '/' + evidence.requestedCycles +
          ' boots · ' + evidence.detail });
    } else {
      gates.push({ name: 'Serial boot', status: 'pending', detail: 'No matching device ELF. Evidence excluded.' });
    }
  }
  const assessPhysical = typeof module === 'undefined' ? physicalGates : require('./physical').physicalGates;
  const physical = assessPhysical(report, physicalEvidence, gates);
  const bench = report.bench.map((label, index) => ({ label, confirmedAt: confirmations[index] || null }));
  const blocked = report.automated !== 'pass' || !report.measurement?.budget?.passed ||
    gates.some(gate => gate.status === 'fail' || gate.status === 'blocked');
  const confirmed = !blocked && !physical.awaiting && !!reference && bench.length > 0 && bench.every(item => item.confirmedAt);
  const decision = blocked ? 'Blocked' : !reference ? 'Reference required' :
    confirmed ? 'Ready for promotion' : 'Hardware checks pending';
  return { ...report, physical, serialAcceptance, gates, reference, bench, decision, hardware: confirmed ? 'operator confirmed' : 'pending' };
}

if (typeof module !== 'undefined') {
  module.exports = { assessReadiness };
}
