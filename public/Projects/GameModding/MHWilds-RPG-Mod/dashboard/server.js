const express = require('express');
const fs = require('fs');
const path = require('path');
const rpgMath = require('./rpg_math');

function findDefaultDataDir() {
  const drives = ['E', 'X', 'D', 'C', 'F', 'G', 'H'];
  const subPaths = [
    'SteamLibrary\\steamapps\\common\\MonsterHunterWilds',
    'Program Files (x86)\\Steam\\steamapps\\common\\MonsterHunterWilds',
  ];
  for (const drv of drives) {
    for (const sub of subPaths) {
      const gameDir = `${drv}:\\${sub}`;
      if (fs.existsSync(gameDir)) {
        return path.join(gameDir, 'reframework', 'data', 'rpg_mod');
      }
    }
  }
  return 'E:\\SteamLibrary\\steamapps\\common\\MonsterHunterWilds\\reframework\\data\\rpg_mod';
}

const DEFAULT_DATA_DIR = findDefaultDataDir();

const ALLOWED_CONFIG_KEYS = new Set([
  'run_speed_mult',
  'xp_rate_mult',
  'power_scale_mult',
  'gather_radius_m',
  'instant_carve',
  'auto_gather',
  'skip_fishing',
  'dev_logging',
]);

function createApp(dataDir = process.env.RPG_DATA_DIR || DEFAULT_DATA_DIR) {
  fs.mkdirSync(dataDir, { recursive: true });

  const configPath = path.join(dataDir, 'config.json');
  const statePath = path.join(dataDir, 'state.json');
  const commandPath = path.join(dataDir, 'commands.json');

  const defaultConfig = {
    version: 1,
    run_speed_mult: 1.0,
    xp_rate_mult: 1.0,
    power_scale_mult: 1.0,
    gather_radius_m: 12.0,
    instant_carve: true,
    auto_gather: true,
    skip_fishing: true,
    dev_logging: false,
  };

  let lastValidState = null;
  let lastConnected = false;

  function atomicWriteJson(filePath, obj) {
    const json = JSON.stringify(obj, null, 2);
    const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, json, 'utf8');
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.renameSync(tmp, filePath);
        return;
      } catch (err) {
        if ((err.code === 'EPERM' || err.code === 'EBUSY') && attempt < 4) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
          continue;
        }
        // Fallback: direct overwrite and clean up tmp
        try { fs.writeFileSync(filePath, json, 'utf8'); } finally {
          try { fs.unlinkSync(tmp); } catch {}
        }
        return;
      }
    }
  }

  function safeReadJson(filePath, fallback) {
    try {
      if (!fs.existsSync(filePath)) return fallback;
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return fallback;
    }
  }

  if (!fs.existsSync(configPath)) {
    atomicWriteJson(configPath, defaultConfig);
  }

  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  const sseClients = new Set();

  function buildCurrentPayload() {
    const cfg = safeReadJson(configPath, defaultConfig);
    const liveState = safeReadJson(statePath, null);
    if (liveState && liveState.profile) {
      lastValidState = liveState;
    }
    const state = liveState && liveState.profile ? liveState : lastValidState;
    const profile = state && state.profile ? state.profile : rpgMath.createDefaultProfile();
    const connected = Boolean(state && state.heartbeat_ms && Date.now() - state.heartbeat_ms < 5000);
    lastConnected = connected;

    return {
      connected,
      heartbeat_ms: state ? state.heartbeat_ms : null,
      profile,
      config: cfg,
      telemetry: state && Array.isArray(state.telemetry) ? state.telemetry : [],
      loot_log: state && Array.isArray(state.loot_log) ? state.loot_log : [],
      loot_totals: state && state.loot_totals ? state.loot_totals : {},
      definitions: {
        weapons: rpgMath.WEAPONS,
        skills: rpgMath.UTILITY_SKILLS,
      },
    };
  }

  function broadcast() {
    const payload = `data: ${JSON.stringify(buildCurrentPayload())}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  let watcher = null;
  try {
    let debounce = null;
    watcher = fs.watch(dataDir, (_eventType, filename) => {
      if (!filename || filename.includes('.tmp.')) return;
      if (filename === 'state.json' || filename === 'config.json') {
        clearTimeout(debounce);
        debounce = setTimeout(broadcast, 40);
      }
    });
  } catch {
    // Fallback if fs.watch is unavailable
  }

  // Periodic check so UI flips LIVE IN-GAME -> STANDBY when game closes
  const heartbeatTimer = setInterval(() => {
    if (sseClients.size === 0) return;
    const nowConnected = Boolean(lastValidState && lastValidState.heartbeat_ms && Date.now() - lastValidState.heartbeat_ms < 5000);
    if (nowConnected !== lastConnected) {
      broadcast();
    }
  }, 2000);
  heartbeatTimer.unref();

  app.get('/api/state', (_req, res) => {
    res.json(buildCurrentPayload());
  });

  app.get('/api/config', (_req, res) => {
    res.json(safeReadJson(configPath, defaultConfig));
  });

  app.post('/api/config', (req, res) => {
    const current = safeReadJson(configPath, defaultConfig);
    const sanitized = {};
    for (const [k, v] of Object.entries(req.body || {})) {
      if (ALLOWED_CONFIG_KEYS.has(k)) sanitized[k] = v;
    }
    const updated = {
      ...current,
      ...sanitized,
      version: (current.version || 1) + 1,
    };
    atomicWriteJson(configPath, updated);
    broadcast();
    res.json(updated);
  });

  app.post('/api/action', (req, res) => {
    const { type, payload } = req.body || {};
    if (!type || typeof type !== 'string') return res.status(400).json({ error: 'Missing action type' });

    const rawQueue = safeReadJson(commandPath, []);
    const queue = Array.isArray(rawQueue) ? rawQueue : [];
    queue.push({ id: Date.now(), type, payload: payload || {} });
    atomicWriteJson(commandPath, queue);
    res.json({ ok: true, queued: queue.length });
  });

  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`data: ${JSON.stringify(buildCurrentPayload())}\n\n`);
    sseClients.add(res);

    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  app.closeWatcher = () => {
    clearInterval(heartbeatTimer);
    if (watcher) watcher.close();
  };

  return app;
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 3777);
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`MHWilds RPG Dashboard running at http://localhost:${PORT}`);
  });
}

module.exports = { createApp };
