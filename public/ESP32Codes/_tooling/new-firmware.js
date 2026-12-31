const fs = require('node:fs');
const path = require('node:path');
const lifecycle = require('./lifecycle');

function create(name, root = lifecycle.root) {
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(name || '') ||
      /^(?:con|aux|prn|nul|com[1-9]|lpt[1-9]|shared|dist|output|node_modules|src|firmware)$/i.test(name)) {
    throw Error('Choose a portable project name starting with a letter.');
  }
  const target = path.join(root, name);
  const registry = path.join(root, 'lifecycle.json');
  const original = fs.readFileSync(registry, 'utf8');
  const entries = lifecycle.validate(JSON.parse(original));
  if (entries.some(entry => path.basename(entry.path.replace(/\/firmware$/, '')).toLowerCase() === name.toLowerCase()) ||
      fs.readdirSync(root).some(file => file.toLowerCase() === name.toLowerCase())) {
    throw Error('Project name already in use.');
  }
  const id = name.toLowerCase().replace(/[_-]+/g, '-').replace(/-$/, '');
  entries.push({ id, path: name, stage: 'experiment', native: true });
  lifecycle.validate(entries);
  const temp = fs.mkdtempSync(path.join(root, '.scaffold-'));
  const pending = path.join(root, '.lifecycle-' + path.basename(temp));
  try {
    const source = path.join(__dirname, 'templates', 'c3');
    for (const file of ['platformio.ini.tpl', 'README.md.tpl', 'src/main.cpp', 'src/Envelope.h', 'test/envelope.cpp']) {
      const output = path.join(temp, file.replace(/\.tpl$/, ''));
      fs.mkdirSync(path.dirname(output), { recursive: true });
      const text = fs.readFileSync(path.join(source, file), 'utf8').replaceAll('{{name}}', name);
      fs.writeFileSync(output, text.replace(/\r\n/g, '\n'), { flag: 'wx' });
    }
    fs.writeFileSync(pending, JSON.stringify(entries, null, 2) + '\n', { flag: 'wx' });
    if (fs.existsSync(target) || fs.readFileSync(registry, 'utf8') !== original) {
      throw Error('Project inventory changed. Retry.');
    }
    fs.renameSync(temp, target);
    try {
      fs.renameSync(pending, registry);
    } catch (error) {
      fs.renameSync(target, temp);
      throw error;
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
    fs.rmSync(pending, { force: true });
  }
  return target;
}

if (require.main === module) {
  if (process.argv.length !== 3) {
    throw Error('Usage: node _tooling/new-firmware.js ProjectName');
  }
  console.log('Created', create(process.argv[2]));
}
module.exports = { create };
