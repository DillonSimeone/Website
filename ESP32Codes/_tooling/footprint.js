// Measure Git-visible files under ESP32Codes, including current untracked sources.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const cwd = path.resolve(__dirname, '..');
const git = (args, input) => execFileSync('git', args, { cwd, input, windowsHide: true, maxBuffer: 128 * 1024 * 1024 });
const list = args => git(args).toString().split('\0').filter(Boolean);
const imageHeaders = new Set(['background.h', 'World_Time_Zones.h', 'Germany.h', 'img_logo.h']);
const code = /\.(?:c|cc|cpp|ino|h|hpp|hxx)$/i;

function sourceText(file) {
  return /\.(?:c|cc|cpp|ino|h|hpp|hxx|js|html|css|py|md|json|ini|svg|txt|tpl|bat|wfl|csv|ps1|yml|yaml)$/i.test(file);
}

function historic(ref) {
  const sizes = [];
  const items = [];
  const ids = [];
  for (const record of list(['ls-tree', '-rlz', ref, '--', '.'])) {
    const [details, name] = record.split('\t');
    const [, , id, size] = details.split(/\s+/);
    if (sourceText(name)) {
      items.push(name);
      ids.push(id);
    } else {
      sizes.push([name, { length: Number(size) }]);
    }
  }
  const blobs = git(['cat-file', '--batch'], ids.join('\n') + '\n');
  let offset = 0;
  return sizes.concat(items.map((name, i) => {
    const end = blobs.indexOf(10, offset);
    const [id, type, length] = blobs.toString('utf8', offset, end).split(' ');
    if (id !== ids[i] || type !== 'blob') {
      throw Error('Unexpected Git entry ' + name);
    }
    offset = end + 1 + Number(length) + 1;
    return [name, blobs.subarray(end + 1, offset - 1)];
  }));
}

function current() {
  return list(['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.'])
    .filter(name => fs.existsSync(path.join(cwd, name)) && fs.lstatSync(path.join(cwd, name)).isFile())
    .map(name => [name, sourceText(name) ? fs.readFileSync(path.join(cwd, name)) : { length: fs.statSync(path.join(cwd, name)).size }]);
}

function measure(items, onMatch) {
  const totals = { tree: 0, firmware: 0, local: 0, shared: 0, tooling: 0, tests: 0, copies: 0, repeated: 0,
    entries: 0, libraries: 0, consumers: 0, docs: 0, projects: 0 };
  const fingerprints = new Map();
  const blocks = new Map();
  const libraries = new Set();
  const callers = new Set();
  const roots = items.filter(([f]) => /^PlatformIO\/.*\/platformio\.ini$/.test(f)).map(([f]) => path.posix.dirname(f) + '/');
  totals.projects = roots.length;
  const external = [];
  for (const [file, data] of items) {
    if (!roots.includes(path.posix.dirname(file) + '/') || !file.endsWith('/platformio.ini')) {
      continue;
    }
    const source = data.toString().match(/^\s*src_dir\s*=\s*([^\s;]+)/m);
    if (source) {
      external.push([path.posix.join(path.posix.dirname(file), source[1]) + '/', path.posix.dirname(file) + '/']);
    }
  }
  const headers = items.filter(([name]) => /^PlatformIO\/00_SharedCode\/[^/]+\/src\/.*\.h(pp)?$/i.test(name))
    .map(([name]) => path.posix.basename(name));
  for (const [file, data] of items.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    if (file === 'apotheosis/snapshot.js') {
      continue;
    }
    const text = !Buffer.isBuffer(data) || data.subarray(0, 8192).includes(0) ? null : data.toString('utf8').replace(/\r\n/g, '\n');
    const bytes = text === null ? data.length : Buffer.byteLength(text);
    totals.tree += bytes;
    if (file.startsWith('_tooling/') && (code.test(file) || /\.(py|js|html|css)$/.test(file))) {
      totals.tooling += bytes;
      if (file.endsWith('.test.js')) {
        totals.tests++;
      }
    }
    if (file.endsWith('/README.md') && roots.includes(path.posix.dirname(file) + '/')) {
      totals.docs++;
    }
    if (!file.startsWith('PlatformIO/') || !code.test(file) || text === null ||
        imageHeaders.has(path.posix.basename(file)) || /\/tests?\//.test(file)) {
      continue;
    }
    const common = file.startsWith('PlatformIO/00_SharedCode/');
    if (common) {
      libraries.add(file.split('/')[2]);
    }
    const owner = roots.find(prefix => file.startsWith(prefix));
    if ([...text.matchAll(/^\s*#\s*include\s*[<"]([^">]+)/gm)].some(m => headers.includes(m[1]))) {
      if (owner) {
        callers.add(owner);
      }
      for (const [prefix, project] of external) {
        if (file.startsWith(prefix)) {
          callers.add(project);
        }
      }
    }
    totals.firmware += bytes;
    totals[common || file.includes('/shared/') ? 'shared' : 'local'] += bytes;
    if (file.endsWith('/src/main.cpp')) {
      totals.entries += bytes;
    }
    if (file.includes('/src/') && bytes >= 500) {
      const key = createHash('sha256').update(text).digest('hex');
      if (fingerprints.has(key)) {
        totals.copies++;
      }
      fingerprints.set(key, file);
    }
    const lines = text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('//'));
    const positions = new Set();
    const seen = new Set();
    for (let i = 0; i + 10 <= lines.length; i++) {
      const block = lines.slice(i, i + 10).join('\n');
      if (blocks.has(block)) {
        for (let j = i; j < i + 10; j++) {
          if (onMatch && !positions.has(j)) {
            onMatch(blocks.get(block), file, j + 1);
          }
          positions.add(j);
        }
      }
      seen.add(block);
    }
    totals.repeated += positions.size;
    for (const block of seen) {
      if (!blocks.has(block)) {
        blocks.set(block, file);
      }
    }
  }
  totals.consumers = callers.size;
  totals.libraries = libraries.size;
  return totals;
}

module.exports = { historic, current, measure };
