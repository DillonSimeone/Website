const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { resolveTarget } = require('./benchmark-route');

function install(app, { metadata, active, busy, broadcast, rememberCandidate }, start = spawn) {
  app.post('/api/promotion', async (req, res) => {
    if (!req.is('application/json') || req.get('Sec-Fetch-Site') === 'cross-site') {
      return res.sendStatus(403);
    }
    if (busy()) {
      return res.status(409).json({ error: 'Wait for the current test, build or board scan.' });
    }
    let target;
    try {
      target = resolveTarget(req.body, metadata);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    let worker;
    try {
      worker = start(process.execPath, [path.resolve(__dirname, '../promotion.js'), target.env], {
        cwd: target.dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
      });
      active.build = worker;
      active.benchmark = worker;
      active.promotion = worker;
      broadcast({ type: 'benchmark', active: true });
      let output = '';
      worker.stdout.setEncoding('utf8');
      worker.stdout.on('data', chunk => { output += chunk; });
      worker.stderr.setEncoding('utf8');
      worker.stderr.on('data', text => broadcast({ type: 'log', stream: 'build', text }));
      const [code] = await once(worker, 'close');
      if (active.build !== worker || (code !== 0 && code !== 2)) {
        throw Error('Check stopped or failed. Inspect the build log.');
      }
      const report = JSON.parse(output);
      if (report.version !== 1 || report.env !== target.env ||
          report.automated !== (code === 0 ? 'pass' : 'blocked')) {
        throw Error('Inconsistent promotion report');
      }
      rememberCandidate?.(target, report);
      res.json(report);
    } catch (error) {
      res.status(500).json({ error: error.message });
    } finally {
      if (worker && active.promotion === worker) {
        active.promotion = null;
        if (active.build === worker) {
          active.build = null;
        }
        if (active.benchmark === worker) {
          active.benchmark = null;
          broadcast({ type: 'benchmark', active: false });
        }
      }
    }
  });
}

module.exports = { install };
