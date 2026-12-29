const fs = require('node:fs');
const path = require('node:path');
const runner = require('../benchmark');

function resolveTarget(payload, metadata) {
  const { projectDir, env } = payload || {};
  if (typeof projectDir !== 'string' || typeof env !== 'string' || !/^[\w.-]+$/.test(env)) {
    throw Error('Choose a PlatformIO project and environment.');
  }
  const root = fs.realpathSync(path.resolve(__dirname, '../../PlatformIO'));
  const dir = fs.realpathSync(projectDir);
  const relative = path.relative(root, dir);
  if (!relative || path.isAbsolute(relative) || relative.split(path.sep).some(part => part.startsWith('.'))) {
    throw Error('Choose a project inside PlatformIO.');
  }
  const ini = path.join(dir, 'platformio.ini');
  if (!fs.lstatSync(ini).isFile()) {
    throw Error('Missing platformio.ini.');
  }
  const target = metadata(dir, env);
  if (target?.chip !== 'esp32c3' || !target.flashable) {
    throw Error('Benchmarks require an ESP32-C3 environment.');
  }
  return { dir, env, target };
}

function install(app, { metadata, busy, executable, options, active, broadcast }) {
  app.post('/api/benchmark', async (req, res) => {
    if (!req.is('application/json') || req.get('Sec-Fetch-Site') === 'cross-site') {
      return res.sendStatus(403);
    }
    if (busy()) {
      return res.status(409).json({ error: 'Wait for the current build or board scan.' });
    }
    let job;
    try {
      job = resolveTarget(req.body, metadata);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    let child;
    try {
      const report = await runner.benchmark({
        ...job,
        executable,
        options: {
          ...options(job.dir, job.env),
          PLATFORMIO_BUILD_DIR: path.join(job.dir, '.pio', 'measure')
        },
        onStart(process) {
          child = process;
          active.build = process;
          active.benchmark = process;
          broadcast({ type: 'benchmark', active: true });
        },
        log(text) {
          broadcast({ type: 'log', stream: 'build', text });
        }
      });
      res.json(report);
    } catch (error) {
      res.status(500).json({ error: error.message });
    } finally {
      if (child && active.build === child) {
        active.build = null;
      }
      if (child && active.benchmark === child) {
        active.benchmark = null;
        broadcast({ type: 'benchmark', active: false });
      }
    }
  });
}

module.exports = { install, resolveTarget };
