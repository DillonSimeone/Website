const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { environments } = require('./environments');
const { describe } = require('./uploader/catalog');
const { dependencies } = require('./uploader/dependencies');

const root = path.resolve(__dirname, '..');
const projects = [];
const lifecycle = require('./lifecycle');
const registry = lifecycle.load();
const sources = new Map();
const consumers = Object.create(null);
const relative = file => path.relative(root, file).split(path.sep).join('/');

function scan(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.name.startsWith('.') || ['node_modules', 'output', 'dist'].includes(entry.name)) {
      continue;
    }
    if (entry.isDirectory()) {
      scan(file);
    } else if (entry.name === 'platformio.ini') {
      const envs = environments(fs.readFileSync(file, 'utf8'));
      const targets = Object.entries(envs).map(([name, env]) => [name, env.options]);
      const shared = dependencies(dir);
      for (const [env] of targets) {
        const inputs = shared.modules.length ? dependencies(dir, env) : shared;
        for (const name of inputs.modules) {
          consumers[name] ??= [];
          consumers[name].push({ project: relative(dir), env });
        }
      }
      projects.push({
        path: relative(dir),
        ...describe(relative(dir), Object.fromEntries(targets), registry),
        c3: targets.filter(([, target]) => target.chip === 'esp32c3').map(([name]) => name),
        sharedInputs: shared.digest,
        modules: shared.modules,
        readme: fs.existsSync(path.join(dir, 'README.md'))
      });
    } else if (entry.isFile() && /\.(cpp|h|hpp|c|ino)$/.test(entry.name) && relative(file).includes('/src/')) {
      const data = fs.readFileSync(file);
      if (data.length < 500) {
        continue;
      }
      const hash = createHash('sha256').update(data).digest('hex');
      if (!sources.has(hash)) {
        sources.set(hash, []);
      }
      sources.get(hash).push(relative(file));
    }
  }
}

scan(path.join(root, 'PlatformIO'));
if (process.argv.includes('--check')) {
  lifecycle.validate(registry, projects);
  if (projects.some(p => p.sharedInputs === null || !p.readme)) {
    throw Error('Missing project README or unresolved dependency');
  }
}
const duplicates = [...sources.values()].filter(group => group.length > 1);
console.log(JSON.stringify({ projects, duplicates, consumers }, null, 2));
