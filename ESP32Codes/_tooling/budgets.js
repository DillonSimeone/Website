const fs = require('node:fs');
const path = require('node:path');

function measure(output) {
  const sizes = {};
  for (const label of ['RAM', 'Flash']) {
    const line = output.split(/\r?\n/).find(row => row.startsWith(label) && row.includes('used '));
    const match = line?.match(/used (\d+) bytes from (\d+) bytes/);
    if (!match) {
      throw Error('Missing PlatformIO size report for ' + label);
    }
    sizes[label] = { usedBytes: Number(match[1]), limitBytes: Number(match[2]) };
  }
  return sizes;
}

function applicationImage(buildDir, reportedLimit) {
  const usedBytes = fs.statSync(path.join(buildDir, 'firmware.bin')).size;
  if (!usedBytes) {
    throw Error('Empty firmware image');
  }
  const table = fs.readFileSync(path.join(buildDir, 'partitions.bin'));
  const ota = [];
  let factory;
  for (let i = 0; i + 32 <= table.length && table.readUInt16LE(i) === 0x50aa; i += 32) {
    if (table[i + 2] !== 0) {
      continue;
    }
    const subtype = table[i + 3];
    const size = table.readUInt32LE(i + 8);
    if (subtype === 0) {
      factory = size;
    } else if (subtype >= 16 && subtype <= 31) {
      ota.push(size);
    }
  }
  const limitBytes = Math.min(reportedLimit, ota.length ? Math.min(...ota) : factory);
  if (!Number.isSafeInteger(limitBytes) || limitBytes <= 0) {
    throw Error('No usable application partition');
  }
  return { usedBytes, limitBytes, remainingBytes: limitBytes - usedBytes, otaSlots: ota.length };
}

function evaluate(dir, env, sizes, rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'budgets.json'), 'utf8'))) {
  const key = path.relative(path.resolve(__dirname, '../PlatformIO'), dir).split(path.sep).join('/');
  const percent = rules.defaultPercent;
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
    throw Error('Invalid defaultPercent in budgets.json');
  }
  const overrides = rules.environments[key];
  const caps = overrides && Object.hasOwn(overrides, env) ? overrides[env] : undefined;
  const budget = { source: caps === undefined ? percent + '% advisory' : 'Project advisory', passed: true };
  for (const name of ['Flash', 'RAM']) {
    const { usedBytes, limitBytes } = sizes[name];
    const cap = caps === undefined ? Math.floor(limitBytes * percent / 100) : caps?.[name];
    if (!Number.isSafeInteger(cap) || cap <= 0 || !Number.isSafeInteger(limitBytes) || limitBytes <= 0 ||
        !Number.isSafeInteger(usedBytes) || usedBytes < 0) {
      throw Error('Invalid ' + name + ' budget or measurement for ' + key + ' / ' + env);
    }
    const budgetBytes = Math.min(cap, limitBytes);
    const remainingBytes = budgetBytes - usedBytes;
    budget[name] = { budgetBytes, remainingBytes, limitBytes, freeBytes: limitBytes - usedBytes };
    if (usedBytes > limitBytes) {
      budget.passed = false;
    }
  }
  if (sizes.image) {
    budget.image = sizes.image;
    if (sizes.image.usedBytes > sizes.image.limitBytes) {
      budget.passed = false;
    }
  }
  return budget;
}

function summary(budget) {
  const parts = ['Flash', 'RAM'].map(name => {
    const { remainingBytes, freeBytes } = budget[name];
    return name + ' ' + freeBytes + ' bytes free' +
      (remainingBytes < 0 ? ' (' + -remainingBytes + ' above advisory)' : '');
  });
  if (budget.image) {
    parts.push('app slot ' + budget.image.remainingBytes + ' bytes free after firmware.bin');
  }
  return '[Capacity ' + (budget.passed ? 'PASS' : 'OVER') + '] ' + parts.join(', ') + '\n';
}

// The serial uploader receives partial lines and may print a long upload log after size reporting.
function monitor(dir, env, log) {
  let tail = '';
  let reported = false;
  return chunk => {
    if (reported) {
      return;
    }
    tail = (tail + chunk).slice(-16384);
    if (!/^RAM:.*bytes\)/m.test(tail) || !/^Flash:.*bytes\)/m.test(tail)) {
      return;
    }
    reported = true;
    try {
      log(summary(evaluate(dir, env, measure(tail))));
    } catch (error) {
      log('[Budget unavailable] ' + error.message + '\n');
    }
  };
}

module.exports = { measure, evaluate, summary, monitor, applicationImage };
