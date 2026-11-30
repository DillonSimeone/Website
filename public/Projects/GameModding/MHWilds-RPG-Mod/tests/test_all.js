const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const rpgMath = require('../dashboard/rpg_math');
const { createApp } = require('../dashboard/server');

function testStoryPacingAndUncappedMath() {
  const profile = rpgMath.createDefaultProfile();
  assert.strictEqual(profile.total_level, 1, '14 weapons at Lv 1 should start at Total Lv 1');

  // Simulate ~30 main storyline hunts without grinding
  const storyHunts = [
    ...Array(10).fill({ hp: 6000, rank: 'low', breaks: 2 }),
    ...Array(12).fill({ hp: 11000, rank: 'low', breaks: 2 }),
    ...Array(8).fill({ hp: 18000, rank: 'high', breaks: 3 }),
  ];

  for (const h of storyHunts) {
    const xp = rpgMath.calcMonsterXp(h.hp, h.rank, h.breaks);
    rpgMath.addWeaponXp(profile, 'dual_blades', xp, 1.0);
  }

  const dbLevel = profile.weapons.dual_blades.level;
  console.log(`[Story Pacing] Dual Blades level after 30 story hunts: Lv. ${dbLevel}`);
  console.log(`[Story Pacing] Stats:`, profile.stats, 'Derived:', profile.derived);
  assert(dbLevel >= 22 && dbLevel <= 32, `Expected Lv 22-32 after story, got ${dbLevel}`);
  assert.strictEqual(profile.total_level, dbLevel, 'Total level must equal 1 + bonus weapon levels');

  // Verify uncapped progression past Lv 100+
  rpgMath.addWeaponXp(profile, 'great_sword', 5_000_000, 1.0);
  const gsLevel = profile.weapons.great_sword.level;
  console.log(`[Uncapped Test] Great Sword after 5M XP: Lv. ${gsLevel}`);
  assert(gsLevel > 100, 'Weapon level must scale uncapped past 100');
  assert(profile.derived.damage_reduction_pct < 50, 'Asymptotic DR must stay < 50%');
  assert(Number.isFinite(profile.derived.true_raw_pct), 'Derived stats must remain finite');
}

async function testExpressServerAndIpc() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhw-rpg-test-'));
  const app = createApp(tmpDir);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const stateRes = await fetch(`${baseUrl}/api/state`);
    assert.strictEqual(stateRes.status, 200);
    const stateData = await stateRes.json();
    assert.strictEqual(stateData.profile.total_level, 1);
    assert.strictEqual(stateData.definitions.weapons.length, 14);

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run_speed_mult: 2.25, instant_carve: true }),
    });
    assert.strictEqual(cfgRes.status, 200);
    const cfgData = await cfgRes.json();
    assert.strictEqual(cfgData.run_speed_mult, 2.25);
    assert.strictEqual(cfgData.version, 2);

    const diskCfg = JSON.parse(fs.readFileSync(path.join(tmpDir, 'config.json'), 'utf8'));
    assert.strictEqual(diskCfg.run_speed_mult, 2.25);

    const actRes = await fetch(`${baseUrl}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'dump_types' }),
    });
    assert.strictEqual(actRes.status, 200);
    const cmds = JSON.parse(fs.readFileSync(path.join(tmpDir, 'commands.json'), 'utf8'));
    assert.strictEqual(cmds.length, 1);
    assert.strictEqual(cmds[0].type, 'dump_types');
    console.log('[Express/IPC Test] All API & atomic JSON IPC assertions passed.');
  } finally {
    app.closeWatcher();
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

(async () => {
  testStoryPacingAndUncappedMath();
  await testExpressServerAndIpc();
  console.log('ALL TESTS PASSED');
})();
