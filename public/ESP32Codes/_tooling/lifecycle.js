const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../PlatformIO');
const stages = ['maintained', 'diagnostic', 'experiment', 'reference', 'archived'];

function validate(entries, projects) {
  const ids = new Set();
  const paths = new Set();
  for (const entry of entries) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.id || '') || !stages.includes(entry.stage) ||
        !/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(entry.path) ||
        paths.has(entry.path.toLowerCase()) || ids.has(entry.id)) {
      throw Error('Invalid or duplicate lifecycle entry: ' + entry.path);
    }
    ids.add(entry.id);
    paths.add(entry.path.toLowerCase());
  }
  for (const entry of entries) {
    if (entry.stage === 'archived' && (!entry.reason?.trim() ||
        !entries.some(other => other.id === entry.related && other.stage !== 'archived'))) {
      throw Error('Missing archive rationale or related project: ' + entry.id);
    }
  }
  if (projects) {
    const missing = projects.filter(p => !entries.some(e => 'PlatformIO/' + e.path === p.path));
    if (missing.length || entries.length !== projects.length) {
      throw Error('Lifecycle inventory drift. Check removed paths and register ' + missing.map(p => p.path).join(', '));
    }
  }
  return entries;
}

function load(dir = root) {
  return validate(JSON.parse(fs.readFileSync(path.join(dir, 'lifecycle.json'), 'utf8')));
}

module.exports = { root, load, validate, stages };
