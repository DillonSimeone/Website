// Shared RPG balance definitions & math (mirrors lua/autorun/mhw_rpg/core.lua)

const WEAPONS = [
  { id: 'great_sword',   name: 'Great Sword',   short: 'GS',  grants: { STR: 1.1, VIT: 0.4, DEX: 0.2, AGI: 0.1, INT: 0.1, LUCK: 0.1 } },
  { id: 'long_sword',    name: 'Long Sword',    short: 'LS',  grants: { STR: 0.6, DEX: 0.8, AGI: 0.3, VIT: 0.1, INT: 0.1, LUCK: 0.1 } },
  { id: 'sword_shield',  name: 'Sword & Shield',short: 'SnS', grants: { STR: 0.5, DEX: 0.5, VIT: 0.4, INT: 0.3, AGI: 0.2, LUCK: 0.1 } },
  { id: 'dual_blades',   name: 'Dual Blades',   short: 'DB',  grants: { STR: 0.3, DEX: 0.9, AGI: 0.5, INT: 0.2, LUCK: 0.1, VIT: 0.0 } },
  { id: 'hammer',        name: 'Hammer',        short: 'HM',  grants: { STR: 1.2, VIT: 0.5, AGI: 0.2, LUCK: 0.1, DEX: 0.0, INT: 0.0 } },
  { id: 'hunting_horn',  name: 'Hunting Horn',  short: 'HH',  grants: { STR: 0.7, INT: 0.6, VIT: 0.4, LUCK: 0.2, AGI: 0.1, DEX: 0.0 } },
  { id: 'lance',         name: 'Lance',         short: 'LN',  grants: { STR: 0.7, VIT: 0.9, DEX: 0.2, AGI: 0.1, LUCK: 0.1, INT: 0.0 } },
  { id: 'gunlance',      name: 'Gunlance',      short: 'GL',  grants: { STR: 0.8, VIT: 0.6, INT: 0.4, DEX: 0.1, LUCK: 0.1, AGI: 0.0 } },
  { id: 'switch_axe',    name: 'Switch Axe',    short: 'SA',  grants: { STR: 0.8, INT: 0.6, DEX: 0.3, AGI: 0.2, VIT: 0.1, LUCK: 0.0 } },
  { id: 'charge_blade',  name: 'Charge Blade',  short: 'CB',  grants: { STR: 0.7, INT: 0.7, VIT: 0.3, DEX: 0.2, LUCK: 0.1, AGI: 0.0 } },
  { id: 'insect_glaive', name: 'Insect Glaive', short: 'IG',  grants: { STR: 0.4, DEX: 0.6, AGI: 0.6, INT: 0.3, LUCK: 0.1, VIT: 0.0 } },
  { id: 'light_bowgun',  name: 'Light Bowgun',  short: 'LBG', grants: { STR: 0.2, DEX: 0.8, AGI: 0.5, INT: 0.3, LUCK: 0.2, VIT: 0.0 } },
  { id: 'heavy_bowgun',  name: 'Heavy Bowgun',  short: 'HBG', grants: { STR: 0.7, DEX: 0.6, VIT: 0.4, INT: 0.2, LUCK: 0.1, AGI: 0.0 } },
  { id: 'bow',           name: 'Bow',           short: 'BOW', grants: { STR: 0.2, DEX: 0.8, INT: 0.5, AGI: 0.4, LUCK: 0.1, VIT: 0.0 } },
];

const UTILITY_SKILLS = [
  { id: 'botany',         name: 'Botany',         grants: { INT: 0.25, LUCK: 0.25 }, desc: 'Auto-gather plants/herbs/berries & bonus yield chance' },
  { id: 'mining',         name: 'Mining',         grants: { STR: 0.25, LUCK: 0.25 }, desc: 'Auto-mine outcrops & bonus ore chance' },
  { id: 'bone_gathering', name: 'Bone Gathering', grants: { VIT: 0.25, LUCK: 0.25 }, desc: 'Auto-collect bonepiles & rare bone chance' },
  { id: 'carving',        name: 'Carving',        grants: { DEX: 0.25, LUCK: 0.40 }, desc: 'Instant monster carve & bonus carve rolls' },
  { id: 'fishing',        name: 'Fishing',        grants: { AGI: 0.20, LUCK: 0.35 }, desc: 'Skip fishing minigame & bonus catch chance' },
  { id: 'athletics',      name: 'Athletics',      grants: { AGI: 0.40, VIT: 0.20 },  desc: 'Sprinting/traversal speed & stamina efficiency' },
];

const RANK_MULTIPLIERS = { low: 1.0, high: 1.6, tempered: 2.2, apex: 2.6 };

const round2 = (n) => Math.round(n * 100) / 100;

function xpToNext(level) {
  const l = Math.max(1, Math.floor(level || 1));
  return Math.floor(75 * Math.pow(l, 1.32));
}

function utilityXpToNext(level) {
  const l = Math.max(1, Math.floor(level || 1));
  return Math.floor(80 * Math.pow(l, 1.28));
}

function calcMonsterXp(maxHp, rank = 'low', partBreaks = 0) {
  const hp = Math.max(100, maxHp || 5000);
  const mult = RANK_MULTIPLIERS[rank] || 1.0;
  return Math.floor((hp / 10) * mult * (1 + Math.max(0, partBreaks) * 0.08));
}

function recomputeStats(profile) {
  const stats = { STR: 0, DEX: 0, INT: 0, VIT: 0, AGI: 0, LUCK: 0 };
  let totalLevel = 1;

  for (const wDef of WEAPONS) {
    const w = profile.weapons[wDef.id];
    if (!w) continue;
    const bonus = Math.max(0, w.level - 1);
    totalLevel += bonus;
    for (const [stat, perLvl] of Object.entries(wDef.grants)) {
      stats[stat] += bonus * perLvl;
    }
  }

  for (const sDef of UTILITY_SKILLS) {
    const s = profile.skills[sDef.id];
    if (!s) continue;
    const bonus = Math.max(0, s.level - 1);
    for (const [stat, perLvl] of Object.entries(sDef.grants)) {
      stats[stat] += bonus * perLvl;
    }
  }

  for (const k of Object.keys(stats)) stats[k] = round2(stats[k]);
  profile.stats = stats;
  profile.total_level = totalLevel;

  const vitDr = (stats.VIT / (stats.VIT + 250)) * 0.50;
  const stamRed = (stats.AGI / (stats.AGI + 200)) * 0.45;
  const roarResistLv = stats.VIT >= 50 ? 3 : stats.VIT >= 30 ? 2 : stats.VIT >= 15 ? 1 : 0;

  profile.derived = {
    true_raw_pct: round2(stats.STR * 0.50),
    partbreak_pct: round2(stats.STR * 0.30),
    affinity_pct: round2(stats.DEX * 0.45),
    crit_damage_pct: round2(stats.DEX * 0.25),
    attack_speed_pct: round2(stats.DEX * 0.50),
    element_pct: round2(stats.INT * 0.80),
    max_hp_bonus: round2(stats.VIT * 1.20),
    damage_reduction_pct: round2(vitDr * 100),
    roar_resist_lv: roarResistLv,
    move_speed_pct: round2(stats.AGI * 0.35),
    stamina_save_pct: round2(stamRed * 100),
    bonus_loot_pct: round2(stats.LUCK * 0.60),
  };

  return profile;
}

function createDefaultProfile() {
  const weapons = {};
  for (const w of WEAPONS) {
    weapons[w.id] = { level: 1, xp: 0, xp_next: xpToNext(1), kills: 0, total_xp: 0 };
  }
  const skills = {};
  for (const s of UTILITY_SKILLS) {
    skills[s.id] = { level: 1, xp: 0, xp_next: utilityXpToNext(1), actions: 0, total_xp: 0 };
  }
  return recomputeStats({
    version: 1,
    equipped_weapon: 'dual_blades',
    weapons,
    skills,
    stats: {},
    derived: {},
    total_level: WEAPONS.length,
  });
}

function addWeaponXp(profile, weaponId, amount, xpRate = 1.0) {
  const w = profile.weapons[weaponId];
  if (!w) return { leveledUp: 0, gained: 0 };
  const gained = Math.max(1, Math.floor(amount * xpRate));
  w.xp += gained;
  w.total_xp = (w.total_xp || 0) + gained;
  let leveledUp = 0;
  while (w.xp >= w.xp_next) {
    w.xp -= w.xp_next;
    w.level += 1;
    w.xp_next = xpToNext(w.level);
    leveledUp += 1;
  }
  recomputeStats(profile);
  return { leveledUp, gained };
}

module.exports = {
  WEAPONS,
  UTILITY_SKILLS,
  RANK_MULTIPLIERS,
  xpToNext,
  utilityXpToNext,
  calcMonsterXp,
  recomputeStats,
  createDefaultProfile,
  addWeaponXp,
};
