const groups = require('./tags.json');

function describe(relativePath, envMeta, registry = require('../lifecycle').load()) {
  const entry = registry.find(item => 'PlatformIO/' + item.path === relativePath);
  const parts = relativePath.split('/');
  if (parts.at(-1) === 'firmware') {
    parts.pop();
  }
  const tags = new Set([parts[0].toUpperCase()]);
  for (const [tag, names] of Object.entries(groups)) {
    if (names.split(' ').some(name => parts.includes(name))) {
      tags.add(tag);
    }
  }
  for (const { chip } of Object.values(envMeta)) {
    if (chip) {
      tags.add(chip.toUpperCase());
    }
  }
  const names = parts.slice(1).filter(name => !/^\d+_|^src$/.test(name));
  const lifecycle = entry ? { id: entry.id, stage: entry.stage, related: entry.related, reason: entry.reason } : null;
  return { lifecycle, title: names.join(' / ') || parts.at(-1), tags: [...tags].sort() };
}

module.exports = { describe };
