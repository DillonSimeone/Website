// Compare samples taken at the same idle point after each workload cycle.
const fs = require('node:fs');

function analyze(log, tolerance = 1024) {
  if (!Number.isSafeInteger(tolerance) || tolerance < 0) {
    throw Error('Expected a nonnegative byte tolerance');
  }
  const rows = [];
  for (const line of log.split(/\r?\n/)) {
    if (!line.startsWith('SOAK ')) {
      continue;
    }
    const match = line.match(/^SOAK (\d+) (\d+) (\d+) (\d+)$/);
    if (!match) {
      throw Error('Malformed heap sample');
    }
    const [ms, free, largest, minimum] = match.slice(1).map(Number);
    const previous = rows.at(-1);
    if (![ms, free, largest, minimum].every(Number.isSafeInteger) || largest > free || minimum > free ||
        (previous && (ms <= previous.ms || minimum > previous.minimum))) {
      throw Error('Invalid heap sample or device restarted');
    }
    rows.push({ ms, free, largest, minimum });
  }
  if (rows.length < 12) {
    throw Error('Need at least 12 comparable post-warmup samples');
  }
  const width = Math.floor(rows.length / 3);
  const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const drop = key => median(rows.slice(0, width).map(row => row[key])) -
    median(rows.slice(-width).map(row => row[key]));
  const freeLoss = drop('free');
  const blockLoss = drop('largest');
  const warnings = [];
  if (freeLoss > tolerance) {
    warnings.push('Possible retained allocations');
  }
  if (blockLoss - Math.max(0, freeLoss) > tolerance) {
    warnings.push('Possible fragmentation');
  }
  return {
    samples: rows.length,
    elapsedMs: rows.at(-1).ms - rows[0].ms,
    minimumFreeBytes: rows.at(-1).minimum,
    freeLossBytes: freeLoss,
    largestBlockLossBytes: blockLoss,
    warnings
  };
}

module.exports = { analyze };
if (require.main === module) {
  const result = analyze(fs.readFileSync(process.argv[2], 'utf8'), Number(process.argv[3] ?? 1024));
  console.log(JSON.stringify(result, null, 2));
  if (result.warnings.length) {
    process.exitCode = 1;
  }
}
