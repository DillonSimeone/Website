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

  // Verify uncapped progression past Lv 100+ and new superhuman derived stats
  rpgMath.addWeaponXp(profile, 'great_sword', 5_000_000, 1.0);
  const gsLevel = profile.weapons.great_sword.level;
  console.log(`[Uncapped Test] Great Sword after 5M XP: Lv. ${gsLevel}`);
  assert(gsLevel > 100, 'Weapon level must scale uncapped past 100');
  assert(profile.derived.defense_bonus_pct > 0, 'Defense bonus must scale linearly with VIT');
  assert(profile.derived.reload_speed_pct > 0, 'Reload speed must scale with DEX');
  assert(profile.derived.charge_speed_pct > 0, 'Charge speed must scale with DEX');
  assert(profile.derived.sheathe_speed_pct > 0, 'Sheathe speed must scale with AGI');
  assert(profile.derived.traversal_speed_pct > 0, 'Traversal speed must scale with AGI');
  assert(profile.derived.grab_escape_pct > 0, 'Grab escape speed must scale with STR');
  assert(profile.derived.item_duration_pct > 0, 'Item buff duration must scale with INT');
  assert(profile.derived.fast_eating_lv >= 1, 'AGI should grant Fast Eating');
  assert(profile.derived.sharpen_skip >= 2, 'DEX should grant Whetstone stroke skip');
  assert(profile.derived.stun_resist_lv >= 2, 'VIT should grant Stun Resist');
  assert(Number.isFinite(profile.derived.true_raw_pct), 'Derived stats must remain finite');

  // Verify power_scale_mult applies consistently inside recomputeStats
  const baseRaw = profile.derived.true_raw_pct;
  rpgMath.recomputeStats(profile, 2.5);
  assert.strictEqual(profile.derived.true_raw_pct, Math.round(baseRaw * 2.5 * 100) / 100, 'power_scale_mult must scale derived stats 1:1');
  assert.strictEqual(profile.derived.fast_eating_lv, 3, 'Scaled AGI should reach Fast Eating Lv 3');
  assert.strictEqual(profile.derived.sharpen_skip, 3, 'Scaled DEX should reach Whetstone -3 strokes');
  assert.strictEqual(profile.derived.stun_resist_lv, 3, 'Scaled VIT should reach Stun Resist Lv 3');
  assert.strictEqual(profile.derived.flinch_free_lv, 3, 'Scaled VIT should reach Flinch Free Lv 3');
  assert.strictEqual(profile.derived.wind_resist_lv, 3, 'Scaled VIT should reach Windproof Lv 3');
  assert.strictEqual(profile.derived.status_immune_lv, 3, 'Scaled VIT should reach Status Immunity Tier 3');
  assert.strictEqual(profile.derived.tremor_resist_lv, 3, 'Scaled STR should reach Tremor Resist Lv 3');
  assert(profile.derived.morph_speed_pct > 0, 'Morph speed must scale with DEX');
  assert(profile.derived.razor_sharp_pct > 0, 'Razor Sharp must scale with DEX');
  assert(profile.derived.spare_shot_pct > 0, 'Spare Shot must scale with LUCK');
  assert(profile.derived.free_meal_pct > 0, 'Free Meal must scale with LUCK');
  assert(profile.derived.guard_power_add > 0, 'Guard Power must scale with STR');
  assert(profile.derived.guard_chip_save_pct > 0, 'Guard Chip reduction must scale with VIT');
  assert(profile.derived.gauge_duration_pct > 0, 'Power Prolonger must scale with INT');
  assert(profile.derived.mantle_duration_pct > 0, 'Mantle duration must scale with INT');
  assert(profile.derived.mantle_cd_save_pct > 0, 'Mantle CD reduction must scale with INT');
  assert(profile.derived.wide_range_pct > 0, 'Wide-Range must scale with INT');
  assert(profile.derived.palico_power_pct > 0, 'Palico power must scale with INT+LUCK');
  assert(profile.derived.egg_carry_pct > 0, 'Egg carry speed must scale with STR');
  assert(profile.derived.sneak_speed_pct > 0, 'Sneak speed must scale with AGI');
  assert(profile.derived.passive_regen > 0, 'Passive regen must scale with VIT');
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
