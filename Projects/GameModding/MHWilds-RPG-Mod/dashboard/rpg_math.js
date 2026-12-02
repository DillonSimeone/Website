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

function recomputeStats(profile, powerScale) {
  const pscale = powerScale ?? profile._power_scale ?? 1.0;
  profile._power_scale = pscale;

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

  const effStr = stats.STR * pscale;
  const effDex = stats.DEX * pscale;
  const effInt = stats.INT * pscale;
  const effVit = stats.VIT * pscale;
  const effAgi = stats.AGI * pscale;
  const effLuck = stats.LUCK * pscale;

  const stamSave = Math.min(75.0, effAgi * 0.40);
  const roarResistLv = effVit >= 50 ? 3 : effVit >= 30 ? 2 : effVit >= 15 ? 1 : 0;
  const stunResistLv = effVit >= 75 ? 3 : effVit >= 45 ? 2 : effVit >= 20 ? 1 : 0;
  const flinchFreeLv = effVit >= 60 ? 3 : effVit >= 35 ? 2 : effVit >= 15 ? 1 : 0;
  const windResistLv = effVit >= 75 ? 3 : effVit >= 45 ? 2 : effVit >= 20 ? 1 : 0;
  const statusImmuneLv = effVit >= 80 ? 3 : effVit >= 55 ? 2 : effVit >= 30 ? 1 : 0;
  const tremorResistLv = effStr >= 75 ? 3 : effStr >= 45 ? 2 : effStr >= 20 ? 1 : 0;
  const fastEatingLv = effAgi >= 60 ? 3 : effAgi >= 35 ? 2 : effAgi >= 15 ? 1 : 0;
  const sharpenSkip = effDex >= 60 ? 3 : effDex >= 35 ? 2 : effDex >= 15 ? 1 : 0;

  profile.derived = {
    true_raw_pct: round2(effStr * 0.50),
    partbreak_pct: round2(effStr * 0.30),
    ko_stun_pct: round2(effStr * 0.40),
    grab_escape_pct: round2(effStr * 0.80),
    guard_power_add: Math.floor(effStr * 0.50),
    tremor_resist_lv: tremorResistLv,
    egg_carry_pct: round2(effStr * 0.75),
    affinity_pct: round2(effDex * 0.45),
    crit_damage_pct: round2(effDex * 0.25),
    attack_speed_pct: round2(Math.min(50.0, effDex * 0.50)),
    reload_speed_pct: round2(effDex * 0.50),
    charge_speed_pct: round2(effDex * 0.45),
    morph_speed_pct: round2(effDex * 0.45),
    razor_sharp_pct: round2(Math.min(90.0, effDex * 0.40)),
    sharpen_skip: sharpenSkip,
    element_pct: round2(effInt * 0.80),
    item_duration_pct: round2(effInt * 0.80),
    gauge_duration_pct: round2(effInt * 0.80),
    mantle_duration_pct: round2(effInt * 0.70),
    mantle_cd_save_pct: round2(Math.min(85.0, effInt * 0.50)),
    wide_range_pct: round2(effInt * 1.00),
    palico_power_pct: round2((effInt + effLuck) * 0.45),
    max_hp_bonus: round2(effVit * 1.20),
    defense_bonus_pct: round2(effVit * 0.60),
    defense_flat_bonus: round2(effVit * 1.50),
    guard_chip_save_pct: round2(Math.min(90.0, effVit * 0.45)),
    heal_speed_pct: round2(effVit * 0.60),
    passive_regen: round2(effVit * 0.08),
    roar_resist_lv: roarResistLv,
    stun_resist_lv: stunResistLv,
    flinch_free_lv: flinchFreeLv,
    wind_resist_lv: windResistLv,
    status_immune_lv: statusImmuneLv,
    move_speed_pct: round2(Math.min(300.0, effAgi * 0.35)),
    sheathe_speed_pct: round2(effAgi * 0.55),
    traversal_speed_pct: round2(effAgi * 0.65),
    sneak_speed_pct: round2(effAgi * 0.75),
    fast_eating_lv: fastEatingLv,
    stamina_save_pct: round2(stamSave),
    bonus_loot_pct: round2(effLuck * 0.60),
    free_meal_pct: round2(Math.min(90.0, effLuck * 0.60)),
    spare_shot_pct: round2(Math.min(90.0, effLuck * 0.50)),
  };

  return profile;
}

function createDefaultProfile(powerScale = 1.0) {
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
    equipped_weapon: 'great_sword',
    weapons,
    skills,
    stats: {},
    derived: {},
    total_level: 1,
  }, powerScale);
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
