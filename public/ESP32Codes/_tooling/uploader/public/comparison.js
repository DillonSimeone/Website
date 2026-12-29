// Some pioarduino builds also print a dash-prefixed merged image layout.
function resolvedPackages(lines) {
  return lines.filter(line => !/^-\s+0x[0-9a-f]+\s+\|\s+.+\.bin$/i.test(line));
}

// Same compatibility checks in the browser and command-line runner.
function compareBuilds(current, reference) {
  for (const key of ['project', 'env', 'board', 'platform']) {
    if (current[key] !== reference[key]) {
      throw Error('Reference differs in ' + key + '.');
    }
  }
  // PlatformIO lists dependencies in source discovery order.
  if (!Array.isArray(current.packages) || !Array.isArray(reference.packages) ||
      JSON.stringify(resolvedPackages(current.packages).sort()) !== JSON.stringify(resolvedPackages(reference.packages).sort())) {
    throw Error('Resolved packages differ. Review versions before replacing the reference.');
  }
  const sizes = {};
  for (const key of ['RAM', 'Flash']) {
    const size = current.sizes[key];
    const prior = reference.sizes[key];
    if (!Number.isInteger(prior.usedBytes) || size.limitBytes !== prior.limitBytes) {
      throw Error('Incompatible reference for ' + key);
    }
    sizes[key] = { ...size, deltaBytes: size.usedBytes - prior.usedBytes };
  }
  return { ...current, sizes };
}

if (typeof module !== 'undefined') {
  module.exports = { compareBuilds, resolvedPackages };
}
