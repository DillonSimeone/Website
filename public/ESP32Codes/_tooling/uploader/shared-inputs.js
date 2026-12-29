const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const { dependencies } = require('./dependencies');

function sharedInputs(projectDir, env) {
  return dependencies(projectDir, env).digest;
}

function stampPath(binary) {
  return path.join(path.dirname(binary), 'shared-inputs.json');
}

function fingerprint(binary, inputs) {
  const image = createHash('sha256').update(fs.readFileSync(binary)).digest('hex');
  return JSON.stringify({ inputs, image });
}

function matches(binary, inputs) {
  if (inputs === '') {
    return true;
  }
  try {
    return !!inputs && fs.readFileSync(stampPath(binary), 'utf8') === fingerprint(binary, inputs);
  } catch {
    return false;
  }
}

function record(binary, inputs) {
  if (inputs) {
    fs.writeFileSync(stampPath(binary), fingerprint(binary, inputs));
  }
}

module.exports = { sharedInputs, matches, record };
