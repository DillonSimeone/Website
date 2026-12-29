const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const source = /\.(?:h|hh|hpp|hxx|c|cpp|cxx|cc|ino|inc|ipp|tpp|s|asm)$/i;

function files(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', '.pio', 'node_modules'].includes(entry.name)) {
      continue;
    }
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw Error('Unsupported link');
    }
    if (entry.isDirectory()) {
      result.push(...files(file));
    } else if (!entry.name.endsWith('.md')) {
      result.push(file);
    }
  }
  return result.sort();
}

// Only honor simple exclusions that can be resolved exactly. Otherwise
// scan every source, including both sides of preprocessor conditionals.
function exclusions(content, env) {
  if (!env) {
    return [];
  }
  const sections = new Map();
  let section;
  for (const line of content.split(/\r?\n/)) {
    const header = line.trim().match(/^\[([^\]]+)\]/);
    if (header) {
      section = [];
      sections.set(header[1], section);
    } else if (section) {
      section.push(line);
    }
  }
  function readFilter(name) {
    const body = (sections.get(name) || []).join('\n');
    return body.match(/^[ \t]*build_src_filter[ \t]*=[ \t]*([^\n]*(?:\n[ \t]+[+-]<[^>]+>)*)/m)?.[1].trim();
  }
  let filter = readFilter('env:' + env);
  const ref = filter?.match(/^\$\{([\w:.-]+)\.build_src_filter\}$/);
  if (ref) {
    filter = readFilter(ref[1]);
  }
  if (!filter || !/^\+<\*>(?:\s+-<[\w./-]+>)+$/.test(filter)) {
    return [];
  }
  return [...filter.matchAll(/-<([^>]+)>/g)].map(match => match[1]);
}

function resolveInputs(projectDir, ini, env) {
  const roots = new Set();
  const content = ini.replace(/[;#].*/g, '');
  for (const match of content.matchAll(/(?:^|[\s=]|-I)["']?((?:\.\.[\\/])+(?:00_SharedCode|shared))(?=["'\s\\/]|$)/gmi)) {
    const root = path.resolve(projectDir, match[1]);
    const family = path.basename(root).toLowerCase() === 'shared';
    if (family ? path.dirname(root) !== path.dirname(projectDir)
      : path.basename(path.dirname(root)).toLowerCase() !== 'platformio') {
      throw Error('Unexpected shared folder');
    }
    if (fs.lstatSync(root).isSymbolicLink()) {
      throw Error('Unsupported root');
    }
    roots.add(root);
  }
  if (!roots.size) {
    if (/^\s*lib_extra_dirs\s*=/m.test(content)) {
      throw Error('Unknown library pool');
    }
    return { digest: '', modules: [] };
  }

  const selected = new Set();
  const modules = new Map();
  const headers = new Map();
  const queue = [];
  for (const root of roots) {
    const family = path.basename(root).toLowerCase() === 'shared';
    for (const file of files(root)) {
      const parts = path.relative(root, file).split(path.sep);
      if (family || parts.length === 1) {
        selected.add(file);
        queue.push(file);
        continue;
      }
      const name = parts[0];
      if (!modules.has(name)) {
        modules.set(name, []);
      }
      modules.get(name).push(file);
      if (source.test(file)) {
        const key = path.basename(file).toLowerCase();
        if (!headers.has(key)) {
          headers.set(key, new Set());
        }
        headers.get(key).add(name);
      }
    }
  }

  const used = new Set();
  function include(name) {
    if (!used.has(name)) {
      used.add(name);
      for (const file of modules.get(name)) {
        selected.add(file);
        queue.push(file);
      }
    }
  }
  // Scan both branches of conditional includes. Follow transitive dependencies
  // once even if two libraries reference one another.
  if (modules.size) {
    const ignored = exclusions(content, env);
    const declarations = content.replace(/-I\S+|[+-]<[^>]+>/g, '');
    for (const name of modules.keys()) {
      if (declarations.includes(name)) {
        include(name);
      }
    }
    for (const name of ['src', 'include', 'lib']) {
      const dir = path.join(projectDir, name);
      if (fs.existsSync(dir)) {
        for (const file of files(dir)) {
          const relative = path.relative(dir, file).split(path.sep).join('/');
          if (name === 'src' && /\.(c|cpp|cc|cxx)$/i.test(file) &&
              ignored.some(rule => rule.endsWith('/') ? relative.startsWith(rule) : relative === rule)) {
            continue;
          }
          queue.push(file);
        }
      }
    }
    for (const file of queue) {
      if (!source.test(file)) {
        continue;
      }
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/^[ \t]*#[ \t]*include[ \t]*([^\r\n]+)/gm)) {
        const literal = match[1].match(/^[<"]([^>"]+)[>"]/);
        if (!literal) {
          for (const name of modules.keys()) {
            include(name);
          }
          continue;
        }
        const key = literal[1].split(/[\\/]/).pop().toLowerCase();
        for (const name of headers.get(key) || []) {
          include(name);
        }
      }
    }
  }
  const hash = createHash('sha256');
  for (const file of [...selected].sort()) {
    const data = fs.readFileSync(file);
    hash.update(JSON.stringify([path.relative(projectDir, file), data.length]));
    hash.update(data);
  }
  for (const root of roots) {
    if (path.basename(root).toLowerCase() === 'shared') {
      used.add(path.basename(path.dirname(root)) + '/shared');
    }
  }
  return { digest: hash.digest('hex'), modules: [...used].sort() };
}

function dependencies(projectDir, env) {
  try {
    const ini = path.join(projectDir, 'platformio.ini');
    return resolveInputs(projectDir, fs.existsSync(ini) ? fs.readFileSync(ini, 'utf8') : '', env);
  } catch {
    return { digest: null, modules: [] };
  }
}

module.exports = { dependencies };
