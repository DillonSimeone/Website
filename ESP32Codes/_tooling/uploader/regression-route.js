const { execFile } = require('node:child_process');
const path = require('node:path');

function install(app, run = execFile, active = {}) {
  let running = false;
  app.post('/api/regression', (req, res) => {
    if (!req.is('application/json') || req.get('Sec-Fetch-Site') === 'cross-site') {
      return res.sendStatus(403);
    }
    if (running || active.promotion) {
      return res.status(409).json({ error: 'Regression tests are already running. Try again shortly.' });
    }
    running = true;
    active.regression = true;
    const args = req.body?.mode === 'changed' ? ['regression.js', '--changed'] : ['regression.js'];
    run(process.execPath, args, {
      cwd: path.resolve(__dirname, '..'),
      windowsHide: true,
      timeout: 180000,
      maxBuffer: 2 * 1024 * 1024
    }, (error, stdout, stderr) => {
      running = false;
      active.regression = false;
      res.status(error ? 500 : 200).json({
        error: error ? 'Regression failed. Check the output below.' : null,
        output: [stdout, stderr, error && !stderr && error.message].filter(Boolean).join('\n')
      });
    });
  });
}

module.exports = { install };
