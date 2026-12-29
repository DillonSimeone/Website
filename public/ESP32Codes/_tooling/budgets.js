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

function evaluate(dir, env, sizes, rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'budgets.json'), 'utf8'))) {
  const key = path.relative(path.resolve(__dirname, '../PlatformIO'), dir).split(path.sep).join('/');
  const percent = rules.defaultPercent;
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
    throw Error('Invalid defaultPercent in budgets.json');
  }
  const overrides = rules.environments[key];
  const caps = overrides && Object.hasOwn(overrides, env) ? overrides[env] : undefined;
  const budget = { source: caps === undefined ? percent + '% of hardware limits' : 'Project budget', passed: true };
  for (const name of ['Flash', 'RAM']) {
    const { usedBytes, limitBytes } = sizes[name];
    const cap = caps === undefined ? Math.floor(limitBytes * percent / 100) : caps?.[name];
    if (!Number.isSafeInteger(cap) || cap <= 0 || !Number.isSafeInteger(limitBytes) || limitBytes <= 0 ||
        !Number.isSafeInteger(usedBytes) || usedBytes < 0) {
      throw Error('Invalid ' + name + ' budget or measurement for ' + key + ' / ' + env);
    }
    const budgetBytes = Math.min(cap, limitBytes);
    const remainingBytes = budgetBytes - usedBytes;
    budget[name] = { budgetBytes, remainingBytes };
    if (remainingBytes < 0) {
      budget.passed = false;
    }
  }
  return budget;
}

function summary(budget) {
  const parts = ['Flash', 'RAM'].map(name => {
    const { budgetBytes, remainingBytes } = budget[name];
    return name + ' ' + Math.abs(remainingBytes) + (remainingBytes < 0 ? ' over ' : ' left of ') + budgetBytes + ' bytes';
  });
  return '[Budget ' + (budget.passed ? 'PASS' : 'OVER') + '] ' + parts.join(', ') + '\n';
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

module.exports = { measure, evaluate, summary, monitor };
