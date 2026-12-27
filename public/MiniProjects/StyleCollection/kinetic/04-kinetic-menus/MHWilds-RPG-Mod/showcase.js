'use strict';

// ============================================================================
// 1. REAL MOD DATA (Mirrors lua/autorun/mhw_rpg/core.lua & hooks_combat.lua)
// ============================================================================

const WEAPONS = [
  { name: 'Great Sword',    short: 'GS',  grants: 'STR +1.1, VIT +0.4, DEX +0.2, AGI +0.1, INT +0.1, LUCK +0.1' },
  { name: 'Long Sword',     short: 'LS',  grants: 'DEX +0.8, STR +0.6, AGI +0.3, VIT +0.1, INT +0.1, LUCK +0.1' },
  { name: 'Sword & Shield', short: 'SnS', grants: 'STR +0.5, DEX +0.5, VIT +0.4, INT +0.3, AGI +0.2, LUCK +0.1' },
  { name: 'Dual Blades',    short: 'DB',  grants: 'DEX +0.9, AGI +0.5, STR +0.3, INT +0.2, LUCK +0.1' },
  { name: 'Hammer',         short: 'HM',  grants: 'STR +1.2, VIT +0.5, AGI +0.2, LUCK +0.1' },
  { name: 'Hunting Horn',   short: 'HH',  grants: 'STR +0.7, INT +0.6, VIT +0.4, LUCK +0.2, AGI +0.1' },
  { name: 'Lance',          short: 'LN',  grants: 'VIT +0.9, STR +0.7, DEX +0.2, AGI +0.1, LUCK +0.1' },
  { name: 'Gunlance',       short: 'GL',  grants: 'STR +0.8, VIT +0.6, INT +0.4, DEX +0.1, LUCK +0.1' },
  { name: 'Switch Axe',     short: 'SA',  grants: 'STR +0.8, INT +0.6, DEX +0.3, AGI +0.2, VIT +0.1' },
  { name: 'Charge Blade',   short: 'CB',  grants: 'STR +0.7, INT +0.7, VIT +0.3, DEX +0.2, LUCK +0.1' },
  { name: 'Insect Glaive',  short: 'IG',  grants: 'DEX +0.6, AGI +0.6, STR +0.4, INT +0.3, LUCK +0.1' },
  { name: 'Light Bowgun',   short: 'LBG', grants: 'DEX +0.8, AGI +0.5, INT +0.3, STR +0.2, LUCK +0.2' },
  { name: 'Heavy Bowgun',   short: 'HBG', grants: 'STR +0.7, DEX +0.6, VIT +0.4, INT +0.2, LUCK +0.1' },
  { name: 'Bow',            short: 'BOW', grants: 'DEX +0.8, INT +0.5, AGI +0.4, STR +0.2, LUCK +0.1' },
];

const HOOKS = [
  // STR
  { stat: 'STR', name: 'True Raw Attack', method: 'app.cHunterAttackPower:calcOnHitAttackPower', effect: 'Uncapped +0.50% raw per STR. Turns a modest bone sword into a continent-cleaving relic.' },
  { stat: 'STR', name: 'Partbreak & Wound Shatter', method: 'app.cHunterSkill:getSkillBreakKingPartsAttackRate / ScarAttackRate', effect: '+0.30% partbreak and wound-pop damage per STR. Horns snap before the roar finishes.' },
  { stat: 'STR', name: 'KO / Stun Impact', method: 'app.cHunterSkill:getSkillKOStunRate', effect: '+0.40% KO power per STR. Bonks send Apex elders into immediate philosophical reflection.' },
  { stat: 'STR', name: 'Grab / Pin Escape', method: 'app.cHunterSkill:getSkillRestraintResistanceInputSpeedRate', effect: '+0.80% struggle speed per STR. Pry a monster jaw open like a stuck pickle jar.' },
  { stat: 'STR', name: 'Guard Power', method: 'app.cHunterSkill:getSkillGuardAbility_GuardPowerAdd', effect: '+0.50 flat guard strength per STR. Stand unmoved in front of a supernova.' },
  { stat: 'STR', name: 'Tremor Resistance', method: 'app.cHunterSkill:checkSkillResistQuake', effect: 'Lv 1 / 2 / 3 at 20 / 45 / 75 STR. The earth shakes; this Ancestor does not.' },
  { stat: 'STR', name: 'Egg Carry Sprint', method: 'app.cHunterSkill:getSkillHunterLifeEggMoveMotSpeedRate / TransRate', effect: '+0.75% egg carry speed per STR. Haul a wyvern egg uphill like a grocery bag.' },

  // DEX
  { stat: 'DEX', name: 'Affinity (Crit Chance)', method: 'app.cHunterCritical:calcOnHitCriticalRate', effect: '+0.45% affinity per DEX (capped at 100%). Every slash sparks crimson.' },
  { stat: 'DEX', name: 'Critical Damage', method: 'app.cHunterCritical:getCriticalAttackRate', effect: '+0.25% crit multiplier per DEX added directly to the base 1.25x crit.' },
  { stat: 'DEX', name: 'Attack Animation Speed', method: 'app.HunterCharacter:set_ActionMotionSpeed / set_SubActionMotionSpeed', effect: '+0.50% weapon swing speed per DEX while weapon is drawn. Great Sword becomes Long Sword.' },
  { stat: 'DEX', name: 'Whetstone Stroke Skip', method: 'app.cHunterSkill:getSkillToishiHighSpeedCount', effect: '-1 / -2 / -3 strokes at 15 / 35 / 60 DEX. One ceremonial wipe and your blade is mirror-sharp.' },
  { stat: 'DEX', name: 'Bowgun Reload Speed', method: 'app.cHunterSkill:getSkillReloadUpMotionSpeed / FirstShotReloadSpeedRate', effect: '+0.50% reload speed per DEX. Sleight-of-hand magazines faster than the eye can blink.' },
  { stat: 'DEX', name: 'Charge & Gauge Speed', method: 'app.cHunterSkill:getSkillConcentrationChargeTimeSpeedRate / GaugeUpRate', effect: '+0.45% charge speed per DEX for GS, Hammer, Bow, CB, and gauge builders.' },
  { stat: 'DEX', name: 'SA / CB Morph Speed & Power', method: 'app.cHunterSkill:getSkillWpTransformSpeedUpMotionSpeedRate / AttackRate', effect: '+0.45% morph speed and +0.225% morph attack per DEX. Mechanical origami at Mach 2.' },
  { stat: 'DEX', name: 'Razor Sharp Preservation', method: 'app.cHunterSkill:getSkillWazamonoPercent', effect: '+0.40% chance per DEX (up to 90%) to consume zero sharpness on hit.' },

  // INT
  { stat: 'INT', name: 'Element & Status Power', method: 'app.cHunterAttackPower:calcOnHitAttrPower', effect: '+0.80% elemental and status output per INT. Pure Dao of Lightning and Blast.' },
  { stat: 'INT', name: 'Item Buff Duration', method: 'app.cHunterSkill:getSkillItemUsePowerUpTimeRate', effect: '+0.80% buff duration per INT. One Demondrug lasts an entire dynasty.' },
  { stat: 'INT', name: 'Power Prolonger', method: 'app.cHunterSkill:getSkillPowerProlongeTimeRate', effect: '+0.80% weapon buff/gauge duration per INT for LS, IG, DB, SA, and CB.' },
  { stat: 'INT', name: 'Mantle Active & Cooldown', method: 'app.cHunterSkill:getActiveSkillActiveTimeRate / CoolTimeRate', effect: '+0.70% mantle duration and up to 85% shorter cooldowns from INT.' },
  { stat: 'INT', name: 'Wide-Range Aura', method: 'app.cHunterSkill:getSkillItemWideEffectiveRate / Radius', effect: 'Shares potions and buffs with nearby allies and NPCs across an expanding radius.' },
  { stat: 'INT', name: 'Palico Atk / Def Scaling', method: 'app.cHunterSkill:getSkillOtomoPowerUpAttackRate / DefensekRate', effect: '+0.45% Palico attack and defense per (INT + LUCK). Even your cat ascends.' },

  // VIT
  { stat: 'VIT', name: 'Bonus Max Health', method: 'app.cHunterHealth:set_SkillExtraMaxHealth', effect: '+1.20 extra Max HP per VIT. A health bar that stretches toward the horizon.' },
  { stat: 'VIT', name: 'Defense Scaling', method: 'app.cHunterDefencePower:get_CurrentDefencePower', effect: '+0.60% defense multiplier + 1.50 flat defense per VIT. Iron Body cultivation.' },
  { stat: 'VIT', name: 'Roar Resistance', method: 'app.cHunterSkill:checkSkillEarPlug', effect: 'Lv 1 / 2 / 3 at 15 / 30 / 50 VIT. "Junior, you dare roar at this Grandmaster?"' },
  { stat: 'VIT', name: 'Stun Resistance & Immunity', method: 'app.cHunterSkill:getSkillStunResistanceLv / checkSkillStun', effect: 'Lv 1 / 2 / 3 at 20 / 45 / 75 VIT. At Lv 3, stars above the head cease to exist.' },
  { stat: 'VIT', name: 'Flinch Free & Windproof', method: 'app.cHunterSkill:getSkillFlinchFreeLv / checkSkillWind', effect: 'Flinch Free Lv 1-3 (15/35/60 VIT) and Windproof Lv 1-3 (20/45/75 VIT).' },
  { stat: 'VIT', name: 'Tiered Status Immunity', method: 'checkSkillPoison / Bleed / Paralyze / Sleep / Blast / Frozen', effect: 'Tier 1 (30 VIT): Poison & Bleed. Tier 2 (55 VIT): +Paralyze & Sleep. Tier 3 (80 VIT): +Blast & Frozen.' },
  { stat: 'VIT', name: 'Heal Speed & Passive Regen', method: 'getSkillHealSpeedRate / HealUpRate / RedHealthSpeedRate / AutoRecover*', effect: '+0.60% green & red HP recovery speed plus passive HP regen per tick (+0.08/VIT).' },
  { stat: 'VIT', name: 'Guard Chip Reduction', method: 'app.cHunterSkill:getSkillGuardPowerDamageRate', effect: 'Reduces chip damage through blocks by 0.45% per VIT (up to 90%).' },

  // AGI
  { stat: 'AGI', name: 'Sheathed Sprint & Seikret Speed', method: 'set_ActionRootTransRate / Porter:set_StateRootTransRate', effect: '+0.35% traversal speed per AGI (sheathed only so dodges stay crisp; Seikret speed un-squared).' },
  { stat: 'AGI', name: 'Potion Drink & Eat Speed', method: 'app.cHunterSkill:getSkillFastEatingSkillLv', effect: 'Speed Eating Lv 1 / 2 / 3 at 15 / 35 / 60 AGI. Inhale a Mega Potion in a single frame.' },
  { stat: 'AGI', name: 'Sheathe & Iai Speed', method: 'app.cHunterSkill:getSkillWpOffMotionSpeedRate / WpOffIaiMotionSpeedRate', effect: '+0.55% weapon sheathe and Iai stance speed per AGI.' },
  { stat: 'AGI', name: 'Rope Traversal & Climbing', method: 'getSkillHunterLifeCableMoveMotSpeedRate / TransRate / ClimberStaminaRate', effect: '+0.65% zipline/rope traversal speed and reduced climbing stamina drain.' },
  { stat: 'AGI', name: 'Stamina & Guard Efficiency', method: 'cHunterStamina + getSkillGuardAbility_StaminaRate', effect: 'Up to 75% stamina cost reduction and faster stamina recovery across sprints, blocks, and climbs.' },
  { stat: 'AGI', name: 'Crouch Sneak Speed', method: 'app.cHunterSkill:getSkillHidingCrouchMotSpeedRate', effect: '+0.75% crouch-walk speed per AGI. Crab-walking through tall grass at highway speed.' },

  // LUCK
  { stat: 'LUCK', name: 'Bonus Carve & Gather Rolls', method: 'hooks_qol.lua:roll_luck_bonus + ItemUtil:pickupItem', effect: '+0.60% extra loot roll chance per LUCK (rolls >100% guarantee bonus stacks).' },
  { stat: 'LUCK', name: 'Free Meal Chance', method: 'app.cHunterSkill:getSkillManzokuNoUseRate', effect: '+0.60% chance per LUCK (up to 90%) to drink a potion without consuming it.' },
  { stat: 'LUCK', name: 'Spare Shot Ammo Save', method: 'app.cHunterSkill:getSkillDanganPercent', effect: '+0.50% chance per LUCK (up to 90%) to fire bowgun rounds for free.' },
];

function getRealm(totalLevel) {
  if (totalLevel < 15)  return { tier: 0, name: 'Mortal Hunter', sub: 'Still flexes after drinking a potion' };
  if (totalLevel < 45)  return { tier: 1, name: 'Qi Condensation', sub: 'Monster roars feel like a light breeze' };
  if (totalLevel < 100) return { tier: 2, name: 'Foundation Steak', sub: 'One-stroke whetstone enlightenment' };
  if (totalLevel < 200) return { tier: 3, name: 'Core Formation', sub: 'Chugs Mega Potions at Mach 3' };
  if (totalLevel < 350) return { tier: 4, name: 'Nascent Roast', sub: 'Immune to poison, paralysis, and doubt' };
  return { tier: 5, name: 'Immortal Well-Done Ancestor', sub: 'The Guild calls you when elders misbehave' };
}

// Compute balanced simulated stats from a Total Level + Power Scale
function simulateProfile(totalLevel, powerScale) {
  const bonus = Math.max(0, totalLevel - 1);
  // Representative balanced profile across weapons + utility skills
  const rawStats = {
    STR:  bonus * 0.65,
    DEX:  bonus * 0.55,
    INT:  bonus * 0.35,
    VIT:  bonus * 0.42,
    AGI:  bonus * 0.45,
    LUCK: bonus * 0.28,
  };
  const eff = {};
  for (const [k, v] of Object.entries(rawStats)) eff[k] = v * powerScale;
  const r1 = (n) => Math.round(n * 10) / 10;

  return {
    stats: rawStats,
    derived: {
      true_raw_pct: r1(eff.STR * 0.50),
      partbreak_pct: r1(eff.STR * 0.30),
      ko_stun_pct: r1(eff.STR * 0.40),
      grab_escape_pct: r1(eff.STR * 0.80),
      affinity_pct: r1(eff.DEX * 0.45),
      crit_damage_pct: r1(eff.DEX * 0.25),
      attack_speed_pct: r1(Math.min(50, eff.DEX * 0.50)),
      reload_speed_pct: r1(eff.DEX * 0.50),
      charge_speed_pct: r1(eff.DEX * 0.45),
      sharpen_skip: eff.DEX >= 60 ? 3 : eff.DEX >= 35 ? 2 : eff.DEX >= 15 ? 1 : 0,
      element_pct: r1(eff.INT * 0.80),
      item_duration_pct: r1(eff.INT * 0.80),
      max_hp_bonus: r1(eff.VIT * 1.20),
      defense_bonus_pct: r1(eff.VIT * 0.60),
      defense_flat: r1(eff.VIT * 1.50),
      roar_lv: eff.VIT >= 50 ? 3 : eff.VIT >= 30 ? 2 : eff.VIT >= 15 ? 1 : 0,
      stun_lv: eff.VIT >= 75 ? 3 : eff.VIT >= 45 ? 2 : eff.VIT >= 20 ? 1 : 0,
      status_tier: eff.VIT >= 80 ? 3 : eff.VIT >= 55 ? 2 : eff.VIT >= 30 ? 1 : 0,
      move_speed_pct: r1(Math.min(300, eff.AGI * 0.35)),
      sheathe_speed_pct: r1(eff.AGI * 0.55),
      fast_eating_lv: eff.AGI >= 60 ? 3 : eff.AGI >= 35 ? 2 : eff.AGI >= 15 ? 1 : 0,
      stamina_save_pct: r1(Math.min(75, eff.AGI * 0.40)),
      bonus_loot_pct: r1(eff.LUCK * 0.60),
      free_meal_pct: r1(Math.min(90, eff.LUCK * 0.60)),
    },
  };
}

// ============================================================================
// 2. SIX ROTATING STEAK MENUS + PERSONA-5 CAMERA POSES
// ============================================================================

const MENUS = [
  {
    id: 'overview',
    short: '01 DAO',
    plaqueTitle: '01. THE DAO',
    plaqueSub: 'UNCAPPED CULTIVATION',
    title: 'THE DAO OF THE WELL-DONE STEAK',
    speaker: 'GUILD GRANDMASTER // WELL-DONE SECT',
    quote: '"So tasty... and after 10,000 hunts, my spine is officially harder than Dragonite."',
    pose: { camX: 3.1, camY: 1.55, camZ: 5.1, lookX: 1.1, lookY: 0.55, lookZ: 0.0, fov: 42 },
  },
  {
    id: 'simulator',
    short: '02 BEFORE/AFTER',
    plaqueTitle: '02. ASCEND',
    plaqueSub: 'MORTAL -> IMMORTAL',
    title: 'MORTAL VS IMMORTAL SIMULATOR',
    speaker: 'SMITHY APPRENTICE // STILL SHAKING',
    quote: '"He wiped his Great Sword ONCE with a whetstone and the blade started humming."',
    pose: { camX: 1.2, camY: 0.95, camZ: 4.0, lookX: 0.85, lookY: 0.62, lookZ: 0.0, fov: 36 },
  },
  {
    id: 'weapons',
    short: '03 WEAPONS',
    plaqueTitle: '03. ARSENAL',
    plaqueSub: '14 WEAPONS + XP',
    title: '14-WEAPON MASTERY & XP SOURCES',
    speaker: 'VETERAN LANCE MAIN // UNMOVED',
    quote: '"I mastered all 14 weapons so even my fishing rod hits like a Dragonator."',
    pose: { camX: 4.5, camY: 2.15, camZ: 3.6, lookX: 0.95, lookY: 0.55, lookZ: 0.0, fov: 40 },
  },
  {
    id: 'hooks',
    short: '04 HOOKS',
    plaqueTitle: '04. BODY HOOKS',
    plaqueSub: '45+ ENGINE HOOKS',
    title: 'SUPERHUMAN BODY HOOK COMPENDIUM',
    speaker: 'FIELD RESEARCHER // CONFUSED',
    quote: '"Rathalos roared directly into his ear and he just casually drank a Mega Potion in 0.2 seconds."',
    pose: { camX: -0.9, camY: 1.25, camZ: 4.3, lookX: 0.8, lookY: 0.65, lookZ: 0.0, fov: 35 },
  },
  {
    id: 'qol',
    short: '05 QOL',
    plaqueTitle: '05. HARVEST',
    plaqueSub: 'INSTANT CARVE & LOOT',
    title: 'AUTO-HARVESTING & QOL SECT ARTS',
    speaker: 'PROVISIONS QUARTERMASTER',
    quote: '"He sprinted past an entire forest and somehow emptied every herb, ore vein, and bonepile without stopping."',
    pose: { camX: 2.4, camY: 3.7, camZ: 4.2, lookX: 0.9, lookY: 0.45, lookZ: 0.0, fov: 44 },
  },
  {
    id: 'arch',
    short: '06 SETUP',
    plaqueTitle: '06. SECT RIG',
    plaqueSub: 'LUA + IPC + DASHBOARD',
    title: 'ARCHITECTURE & SECOND-MONITOR RIG',
    speaker: 'PALICO DISCIPLE // SECOND MONITOR',
    quote: '"Meowster put the cultivation ledger on the vertical monitor so I can watch my own stats ascend too, nya!"',
    pose: { camX: 5.0, camY: 1.3, camZ: 4.7, lookX: 1.15, lookY: 0.58, lookZ: 0.0, fov: 45 },
  },
];

// ============================================================================
// 3. THREE.JS SCENE: CAMPFIRE + BBQ SPIT + ROTATING 4-FACE WELL-DONE STEAK
// ============================================================================

const mount = document.getElementById('scene-mount');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x140b07);
scene.fog = new THREE.FogExp2(0x140b07, 0.068);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 80);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
mount.appendChild(renderer.domElement);

// Warm tavern & campfire lighting
scene.add(new THREE.AmbientLight(0x5c361e, 0.9));

const keyLight = new THREE.DirectionalLight(0xffcf8b, 1.85);
keyLight.position.set(4.5, 6.5, 5.0);
scene.add(keyLight);

const rimLight = new THREE.PointLight(0xd9480f, 18, 16);
rimLight.position.set(-4.0, 2.8, -3.0);
scene.add(rimLight);

const fireLight = new THREE.PointLight(0xff7b1a, 24, 14);
fireLight.position.set(0, -0.45, 0.15);
scene.add(fireLight);

const qiLight = new THREE.PointLight(0xffd166, 4, 12);
qiLight.position.set(0, 0.9, 0.4);
scene.add(qiLight);

// Tavern hearth stone floor
const floorGeo = new THREE.CircleGeometry(18, 48);
const floorMat = new THREE.MeshStandardMaterial({
  color: 0x1c100a,
  roughness: 0.92,
  metalness: 0.08,
});
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -1.15;
scene.add(floor);

// Ring of hearth stones around fire
const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3b2c23, roughness: 0.95, metalness: 0.05 });
for (let i = 0; i < 14; i++) {
  const angle = (i / 14) * Math.PI * 2;
  const r = 1.45 + (i % 2) * 0.12;
  const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 + (i % 3) * 0.04, 0), stoneMat);
  stone.position.set(Math.cos(angle) * r, -1.03, Math.sin(angle) * r);
  stone.scale.set(1.2, 0.65, 1.0);
  stone.rotation.set(i * 0.7, angle, i * 0.4);
  scene.add(stone);
}

// Campfire logs & glowing coal bed
const coalBed = new THREE.Mesh(
  new THREE.CylinderGeometry(1.15, 1.28, 0.14, 24),
  new THREE.MeshStandardMaterial({
    color: 0x2b0b04,
    emissive: 0xd9480f,
    emissiveIntensity: 1.4,
    roughness: 0.85,
  })
);
coalBed.position.set(0, -1.08, 0);
scene.add(coalBed);

const logMat = new THREE.MeshStandardMaterial({ color: 0x2e180c, roughness: 0.9 });
for (let i = 0; i < 5; i++) {
  const a = (i / 5) * Math.PI * 2 + 0.25;
  const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.75, 10), logMat);
  log.position.set(Math.cos(a) * 0.42, -0.92, Math.sin(a) * 0.42);
  log.rotation.z = Math.PI / 2 - 0.24;
  log.rotation.y = a;
  scene.add(log);
}

// Stylized flame cones
const flameGroup = new THREE.Group();
flameGroup.position.set(0, -0.88, 0);
scene.add(flameGroup);
const flames = [];
for (let i = 0; i < 7; i++) {
  const isCore = i < 2;
  const fMat = new THREE.MeshBasicMaterial({
    color: isCore ? 0xffd166 : (i % 2 === 0 ? 0xff7b1a : 0xe8590c),
    transparent: true,
    opacity: isCore ? 0.85 : 0.72,
  });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(isCore ? 0.28 : 0.22, isCore ? 0.78 : 0.62, 7), fMat);
  const a = (i / 7) * Math.PI * 2;
  const dist = isCore ? 0.08 : 0.34;
  cone.position.set(Math.cos(a) * dist, 0.22, Math.sin(a) * dist);
  flameGroup.add(cone);
  flames.push({ mesh: cone, baseH: isCore ? 0.78 : 0.62, phase: i * 1.3 });
}

// BBQ Spit Iron Stands (left & right A-frames)
const ironMat = new THREE.MeshStandardMaterial({ color: 0x2a2422, metalness: 0.82, roughness: 0.38 });
const brassMat = new THREE.MeshStandardMaterial({ color: 0xd49b38, metalness: 0.85, roughness: 0.25 });
const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b3e1e, roughness: 0.78 });

function buildSpitStand(xPos) {
  const g = new THREE.Group();
  g.position.set(xPos, 0, 0);
  const legGeo = new THREE.CylinderGeometry(0.055, 0.07, 2.25, 10);
  const legA = new THREE.Mesh(legGeo, ironMat);
  legA.position.set(0, -0.15, 0.38);
  legA.rotation.x = -0.34;
  g.add(legA);

  const legB = new THREE.Mesh(legGeo, ironMat);
  legB.position.set(0, -0.15, -0.38);
  legB.rotation.x = 0.34;
  g.add(legB);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 10, 20), brassMat);
  collar.position.set(0, 0.72, 0);
  collar.rotation.y = Math.PI / 2;
  g.add(collar);

  scene.add(g);
}
buildSpitStand(-1.95);
buildSpitStand(1.95);

// Rotating Spit Assembly (rotates around X axis as you cycle menus!)
const spitPivot = new THREE.Group();
spitPivot.position.set(0, 0.72, 0);
scene.add(spitPivot);

// Iron skewer rod
const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 4.65, 14), ironMat);
rod.rotation.z = Math.PI / 2;
spitPivot.add(rod);

// Crank handle on right end
const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.08), ironMat);
crankArm.position.set(2.3, 0.25, 0);
spitPivot.add(crankArm);

const crankGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 12), woodMat);
crankGrip.rotation.z = Math.PI / 2;
crankGrip.position.set(2.52, 0.5, 0);
spitPivot.add(crankGrip);

// Procedural Well-Done Steak Texture (seared crust + grill marks)
function createSteakTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#8f4719');
  grad.addColorStop(0.45, '#b86223');
  grad.addColorStop(0.75, '#7a3512');
  grad.addColorStop(1, '#59230b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Marbling highlights
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(244, 196, 90, 0.14)' : 'rgba(42, 14, 4, 0.22)';
    ctx.beginPath();
    ctx.ellipse(
      Math.random() * 512,
      Math.random() * 512,
      10 + Math.random() * 32,
      4 + Math.random() * 14,
      Math.random() * Math.PI,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Diagonal char grill marks
  ctx.strokeStyle = 'rgba(28, 10, 4, 0.58)';
  ctx.lineWidth = 18;
  for (let x = -256; x < 768; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 220, 512);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const steakMat = new THREE.MeshStandardMaterial({
  map: createSteakTexture(),
  roughness: 0.42,
  metalness: 0.08,
  emissive: 0x3d1404,
  emissiveIntensity: 0.28,
});

// Seamless single-mesh Well-Done Roast via LatheGeometry (eliminates all end-cap / band clipping!)
const roastProfile = [
  new THREE.Vector2(0.14, -1.36),
  new THREE.Vector2(0.42, -1.32),
  new THREE.Vector2(0.64, -1.22),
  new THREE.Vector2(0.74, -1.08),
  new THREE.Vector2(0.77, -0.88),
  new THREE.Vector2(0.78,  0.00),
  new THREE.Vector2(0.77,  0.88),
  new THREE.Vector2(0.74,  1.08),
  new THREE.Vector2(0.64,  1.22),
  new THREE.Vector2(0.42,  1.32),
  new THREE.Vector2(0.14,  1.36),
];
const steakBody = new THREE.Mesh(new THREE.LatheGeometry(roastProfile, 40), steakMat);
steakBody.rotation.z = Math.PI / 2;
spitPivot.add(steakBody);

// Iconic protruding Monster Hunter bones on both ends!
const boneMat = new THREE.MeshStandardMaterial({ color: 0xf0e4cd, roughness: 0.52, metalness: 0.04 });
[-1.52, 1.52].forEach((x) => {
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.52, 12), boneMat);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(x, 0, 0);
  spitPivot.add(shaft);

  const dir = x < 0 ? -1 : 1;
  [0.11, -0.11].forEach((yOff) => {
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 12), boneMat);
    knuckle.position.set(x + dir * 0.25, yOff, 0.03 * dir);
    spitPivot.add(knuckle);
  });
});

// ============================================================================
// 4. FOUR DIEGETIC MENU PLAQUES MOUNTED ON THE 4 SIDES OF THE STEAK
//    As the steak rotates, off-screen faces quietly swap to upcoming menus!
// ============================================================================

function drawPlaqueCanvas(canvas, menu, faceIdx, isActive) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);

  // Parchment slab
  ctx.fillStyle = isActive ? '#f4e6cb' : '#c9b38d';
  ctx.fillRect(8, 8, w - 16, h - 16);

  // Heavy ink & brass border
  ctx.strokeStyle = '#1a0f08';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.strokeStyle = isActive ? '#d49b38' : '#7d5215';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  // Persona-style crimson header slash
  ctx.fillStyle = isActive ? '#a61e1e' : '#4a1b12';
  ctx.fillRect(24, 24, w - 48, 46);

  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 24px Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`FACE ${faceIdx + 1} // ${menu.plaqueSub}`, 36, 56);

  // Big menu title branded onto the steak side
  ctx.fillStyle = '#1e120a';
  ctx.font = '900 56px Impact, Arial Narrow, sans-serif';
  ctx.fillText(menu.plaqueTitle, 36, 134);

  ctx.fillStyle = '#5a3c24';
  ctx.font = 'bold 22px Segoe UI, sans-serif';
  ctx.fillText(menu.title.slice(0, 34), 36, 174);
}

const steakFaces = [];
const FACE_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

for (let i = 0; i < 4; i++) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 208;
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;

  const plaqueMat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.55,
    metalness: 0.12,
    emissive: 0x2b1406,
    emissiveIntensity: 0.25,
  });

  // Brass mounting frame + parchment plaque hovering cleanly outside the rounded roast
  const faceGroup = new THREE.Group();
  const angle = FACE_ANGLES[i];
  const radius = 0.87;
  faceGroup.position.set(0, Math.sin(angle) * radius, Math.cos(angle) * radius);
  faceGroup.rotation.x = -angle;

  const plaqueMesh = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.72, 0.05), plaqueMat);
  faceGroup.add(plaqueMesh);

  // Corner brass rivets
  const rivetGeo = new THREE.SphereGeometry(0.032, 8, 8);
  [[-0.82, 0.3], [0.82, 0.3], [-0.82, -0.3], [0.82, -0.3]].forEach(([rx, ry]) => {
    const r = new THREE.Mesh(rivetGeo, brassMat);
    r.position.set(rx, ry, 0.035);
    faceGroup.add(r);
  });

  spitPivot.add(faceGroup);
  steakFaces.push({ index: i, canvas, texture, mat: plaqueMat, assignedMenuIdx: -1 });
}

// Multi-Realm Cultivation Qi Array (complexity & colors escalate per realm!)
const REALM_QI_THEMES = [
  // 0: Mortal Hunter (subtle muted ash-brass)
  { primary: 0x9c866d, secondary: 0x6b5845, accent: 0x8c7a6b, light: 0x9c866d, lightInt: 1.2, speed: 0.35, rings: 1, orbs: 0 },
  // 1: Qi Condensation (jade-cyan spirit rings)
  { primary: 0x2ec4b6, secondary: 0x80ffdb, accent: 0x48bfe3, light: 0x2ec4b6, lightInt: 4.5, speed: 0.65, rings: 2, orbs: 0 },
  // 2: Foundation Steak (molten gold & amber + octagon rune ring)
  { primary: 0xffd166, secondary: 0xf77f00, accent: 0xffb703, light: 0xffb703, lightInt: 7.5, speed: 0.95, rings: 3, orbs: 4 },
  // 3: Core Formation (blazing crimson & solar gold + 4 rings + 6 orbs)
  { primary: 0xff4d4d, secondary: 0xffb703, accent: 0xff7b1a, light: 0xff5400, lightInt: 11.0, speed: 1.35, rings: 4, orbs: 6 },
  // 4: Nascent Roast (imperial violet & astral gold + 5 rings + 9 orbs)
  { primary: 0xc77dff, secondary: 0xff9e00, accent: 0xe0aaff, light: 0xc77dff, lightInt: 14.5, speed: 1.75, rings: 5, orbs: 9 },
  // 5: Immortal Well-Done Ancestor (celestial white-gold, crimson & jade mandala + 6 rings + 12 orbs)
  { primary: 0xfff3b0, secondary: 0xff5400, accent: 0x72efdd, light: 0xffe066, lightInt: 20.0, speed: 2.25, rings: 6, orbs: 12 },
];

const qiGroup = new THREE.Group();
qiGroup.position.set(0, 0.72, 0);
scene.add(qiGroup);

const qiMats = [
  new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.45, wireframe: true }),
  new THREE.MeshBasicMaterial({ color: 0xff922b, transparent: true, opacity: 0.38, wireframe: true }),
  new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.48, wireframe: true }),
  new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.42, wireframe: true }),
  new THREE.MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.45, wireframe: true }),
  new THREE.MeshBasicMaterial({ color: 0x72efdd, transparent: true, opacity: 0.55, wireframe: true }),
];

const qiRings = [
  new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.022, 8, 48), qiMats[0]),
  new THREE.Mesh(new THREE.TorusGeometry(1.64, 0.020, 8, 48), qiMats[1]),
  new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.028, 4, 8),  qiMats[2]), // Octagon rune ring
  new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.018, 6, 36), qiMats[3]),
  new THREE.Mesh(new THREE.TorusGeometry(2.36, 0.026, 4, 12), qiMats[4]), // Dodecagon mandala
  new THREE.Mesh(new THREE.TorusGeometry(2.60, 0.030, 3, 6),  qiMats[5]), // Celestial hexagon halo
];
qiRings[1].rotation.x = Math.PI / 3;
qiRings[2].rotation.y = Math.PI / 4;
qiRings[3].rotation.x = -Math.PI / 4;
qiRings[4].rotation.z = Math.PI / 6;
qiRings[5].rotation.y = Math.PI / 2;
qiRings.forEach((r) => qiGroup.add(r));

// Orbiting Qi diamond orbs for higher realms
const qiOrbGroup = new THREE.Group();
qiGroup.add(qiOrbGroup);
const qiOrbMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9 });
const qiOrbs = [];
for (let i = 0; i < 12; i++) {
  const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), qiOrbMat);
  const a = (i / 12) * Math.PI * 2;
  orb.position.set(Math.cos(a) * 2.02, Math.sin(a) * 0.48, Math.sin(a) * 2.02);
  qiOrbGroup.add(orb);
  qiOrbs.push(orb);
}

// Rising campfire ember particles
const EMBER_COUNT = 90;
const emberPos = new Float32Array(EMBER_COUNT * 3);
const emberSpeed = new Float32Array(EMBER_COUNT);
for (let i = 0; i < EMBER_COUNT; i++) {
  emberPos[i * 3 + 0] = (Math.random() - 0.5) * 3.2;
  emberPos[i * 3 + 1] = -1.0 + Math.random() * 4.5;
  emberPos[i * 3 + 2] = (Math.random() - 0.5) * 2.8;
  emberSpeed[i] = 0.45 + Math.random() * 0.95;
}
const emberGeo = new THREE.BufferGeometry();
emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
const emberMat = new THREE.PointsMaterial({
  color: 0xffb74d,
  size: 0.075,
  transparent: true,
  opacity: 0.85,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
const embers = new THREE.Points(emberGeo, emberMat);
scene.add(embers);

// ============================================================================
// 5. STATE, SPRING-DAMPED POSE DIRECTOR & SEAMLESS 4-FACE <-> 6-MENU SWAPPER
// ============================================================================

let stepCounter = 0;      // Unbounded integer so the spit always rotates smoothly in the clicked direction
let activeMenuIdx = 0;    // 0..5
let simLevel = 125;       // Starts in Core Formation
let simPowerScale = 1.0;  // 1x, 2x, or 3x
let hookFilter = 'ALL';

const springState = {
  camX: MENUS[0].pose.camX, vCamX: 0,
  camY: MENUS[0].pose.camY, vCamY: 0,
  camZ: MENUS[0].pose.camZ, vCamZ: 0,
  lookX: MENUS[0].pose.lookX, vLookX: 0,
  lookY: MENUS[0].pose.lookY, vLookY: 0,
  lookZ: MENUS[0].pose.lookZ, vLookZ: 0,
  fov: MENUS[0].pose.fov, vFov: 0,
  spitRot: 0, vSpitRot: 0,
};

function stepSpring(val, vel, target, stiffness, damping, dt) {
  const force = (target - val) * stiffness;
  const nextVel = (vel + force * dt) * Math.exp(-damping * dt);
  return [val + nextVel * dt, nextVel];
}

function updateSteakFaces() {
  const activeFace = ((stepCounter % 4) + 4) % 4;
  const nextFace   = (activeFace + 1) % 4;
  const hiddenFace = (activeFace + 2) % 4;
  const prevFace   = (activeFace + 3) % 4;

  const assignments = {
    [activeFace]: activeMenuIdx,
    [nextFace]:   (activeMenuIdx + 1) % MENUS.length,
    [hiddenFace]: (activeMenuIdx + 2) % MENUS.length, // Quietly swapped while facing away!
    [prevFace]:   (activeMenuIdx - 1 + MENUS.length) % MENUS.length,
  };

  for (const face of steakFaces) {
    const mIdx = assignments[face.index];
    const isAct = face.index === activeFace;
    drawPlaqueCanvas(face.canvas, MENUS[mIdx], face.index, isAct);
    face.texture.needsUpdate = true;
    face.mat.emissiveIntensity = isAct ? 0.35 : 0.12;
    face.assignedMenuIdx = mIdx;
  }

  const activeMenu = MENUS[activeMenuIdx];
  document.getElementById('spit-face-meta').textContent = activeMenu.speaker;
  document.getElementById('spit-pose-caption').textContent = activeMenu.quote;
  document.getElementById('slab-tag').textContent =
    `STEAK FACE ${activeFace + 1} // MENU ${activeMenuIdx + 1} OF ${MENUS.length}`;
}

function updateTopRealm() {
  const realm = getRealm(simLevel);
  document.getElementById('top-realm-name').textContent = `${realm.name} (Lv. ${simLevel})`;
}

// ============================================================================
// 6. MENU CONTENT RENDERERS (ALL 6 MENUS)
// ============================================================================

const slabEl = document.getElementById('menu-slab');
const slabTitleEl = document.getElementById('slab-title');
const slabBodyEl = document.getElementById('slab-body');
const poseCaptionEl = document.getElementById('spit-pose-caption');

function renderStatBadges(stats) {
  return `<span class="ba-badges">${stats.map((s) => `<span class="stat-chip stat-${s}">${s}</span>`).join('')}</span>`;
}

function renderMenuBody(menuId) {
  if (menuId === 'overview') {
    return `
      <div class="quote-slash">"Junior, you dare roar at this Grandmaster? I have refined 10,000 Well-Done Steaks and whetted my Great Sword in a single stroke."</div>
      <p class="lead-copy">
        <strong>ChadCultivationHunter</strong> (MH Wilds Uncapped RPG Mod) turns <a class="inline-link" href="https://store.steampowered.com/app/2246340/Monster_Hunter_Wilds/" target="_blank" rel="noopener">Monster Hunter Wilds</a> into an offline, uncapped MMORPG. Every hunt, wound pop, mount, carve, and sprint permanently levels your 14 weapon classes and 6 utility skills, feeding 6 core attributes (STR, DEX, INT, VIT, AGI, LUCK) with <strong>zero softcaps</strong>.
      </p>
      <p class="lead-copy">
        Normal humans do not swing a 400-pound slab of wyvern bone, shrug off Elder Dragon roars, and inhale a Mega Potion in 0.2 seconds. Now the game's actual engine hooks agree.
      </p>
      <h3 class="section-sub">Cultivation Realm Ladder</h3>
      <div class="realm-ladder">
        <div class="realm-card"><strong>Lv 1-14: Mortal Hunter</strong><span>Still takes 4 strokes to sharpen a stick.</span></div>
        <div class="realm-card"><strong>Lv 15-44: Qi Condensation</strong><span>Roars tickle; potions go down smooth.</span></div>
        <div class="realm-card"><strong>Lv 45-99: Foundation Steak</strong><span>1-stroke whetstone, fast reloads & morphs.</span></div>
        <div class="realm-card"><strong>Lv 100-199: Core Formation</strong><span>Status immunities unlock; defense skyrockets.</span></div>
        <div class="realm-card"><strong>Lv 200-349: Nascent Roast</strong><span>90% Free Meal, Spare Shot & Razor Sharp.</span></div>
        <div class="realm-card"><strong>Lv 350+: Immortal Ancestor</strong><span>The Guild begs you not to sneeze near camp.</span></div>
      </div>
      <a class="back-link" href="../index.html">Back to Kinetic Menus</a>
    `;
  }

  if (menuId === 'simulator') {
    const sim = simulateProfile(simLevel, simPowerScale);
    const d = sim.derived;
    const realm = getRealm(simLevel);
    const baseRaw = 210;
    const afterRaw = Math.round(baseRaw * (1 + d.true_raw_pct / 100));
    const afterHp = Math.round(150 + d.max_hp_bonus);
    const afterDef = Math.round(320 * (1 + d.defense_bonus_pct / 100) + d.defense_flat);
    const strokes = Math.max(1, 4 - d.sharpen_skip);
    const statusText = d.status_tier === 3 ? 'All 6 Immune' : d.status_tier === 2 ? 'Pois/Bld/Para/Slp' : d.status_tier === 1 ? 'Poison & Bleed' : 'Mortal';

    return `
      <div class="sim-controls">
        <div class="sim-row">
          <label for="sim-level-slider">Simulated Total Level (${realm.name})</label>
          <span class="sim-val" id="sim-level-readout">Lv. ${simLevel}</span>
        </div>
        <input class="sim-slider" id="sim-level-slider" type="range" min="1" max="500" step="1" value="${simLevel}" />
        <div class="sim-presets">
          <button type="button" class="preset-btn preset-lvl-1 ${simLevel === 1 ? 'is-active' : ''}" data-lvl="1">Lv 1 Mortal</button>
          <button type="button" class="preset-btn preset-lvl-30 ${simLevel === 30 ? 'is-active' : ''}" data-lvl="30">Lv 30 Story</button>
          <button type="button" class="preset-btn preset-lvl-125 ${simLevel === 125 ? 'is-active' : ''}" data-lvl="125">Lv 125 Core</button>
          <button type="button" class="preset-btn preset-lvl-250 ${simLevel === 250 ? 'is-active' : ''}" data-lvl="250">Lv 250 Nascent</button>
          <button type="button" class="preset-btn preset-lvl-500 ${simLevel === 500 ? 'is-active' : ''}" data-lvl="500">Lv 500 Immortal</button>
        </div>
        <div class="sim-scale-row">
          <button type="button" class="preset-btn scale-flame-btn ${simPowerScale === 1 ? 'is-active' : ''}" data-pscale="1">Scale 1x</button>
          <button type="button" class="preset-btn scale-flame-btn ${simPowerScale === 2 ? 'is-active' : ''}" data-pscale="2">Scale 2x</button>
          <button type="button" class="preset-btn scale-flame-btn ${simPowerScale === 3 ? 'is-active' : ''}" data-pscale="3">Scale 3x</button>
        </div>
      </div>

      <div class="ba-grid">
        <div class="ba-card">
          <div class="ba-head"><span class="ba-title">Weapon True Raw</span>${renderStatBadges(['STR'])}</div>
          <div class="ba-nums"><span class="ba-before">${baseRaw}</span><span class="ba-arrow">-></span><span class="ba-after">${afterRaw}</span></div>
          <div class="ba-note">+${d.true_raw_pct}% raw & +${d.partbreak_pct}% partbreak</div>
        </div>
        <div class="ba-card">
          <div class="ba-head"><span class="ba-title">Affinity & Crit Mult</span>${renderStatBadges(['DEX'])}</div>
          <div class="ba-nums"><span class="ba-before">0% / 1.25x</span><span class="ba-arrow">-></span><span class="ba-after">${Math.min(100, d.affinity_pct)}% / ${(1.25 + d.crit_damage_pct / 100).toFixed(2)}x</span></div>
          <div class="ba-note">Attack speed +${d.attack_speed_pct}% while drawn</div>
        </div>
        <div class="ba-card">
          <div class="ba-head"><span class="ba-title">Whetstone Sharpen</span>${renderStatBadges(['DEX'])}</div>
          <div class="ba-nums"><span class="ba-before">4 strokes</span><span class="ba-arrow">-></span><span class="ba-after">${strokes} stroke${strokes > 1 ? 's' : ''}</span></div>
          <div class="ba-note">Reload +${d.reload_speed_pct}%, Charge +${d.charge_speed_pct}%</div>
        </div>
        <div class="ba-card">
          <div class="ba-head"><span class="ba-title">Potion Drink Speed</span>${renderStatBadges(['AGI', 'INT', 'LUCK'])}</div>
          <div class="ba-nums"><span class="ba-before">Lv 0</span><span class="ba-arrow">-></span><span class="ba-after">Speed Eat Lv ${d.fast_eating_lv}</span></div>
          <div class="ba-note">Free Meal ${d.free_meal_pct}%, Buff Dur +${d.item_duration_pct}%</div>
        </div>
        <div class="ba-card">
          <div class="ba-head"><span class="ba-title">Hunter Max HP</span>${renderStatBadges(['VIT'])}</div>
          <div class="ba-nums"><span class="ba-before">150 HP</span><span class="ba-arrow">-></span><span class="ba-after">${afterHp} HP</span></div>
          <div class="ba-note">Defense 320 -> ${afterDef} (+${d.defense_bonus_pct}%)</div>
        </div>
        <div class="ba-card">
          <div class="ba-head"><span class="ba-title">Crowd Control & Status</span>${renderStatBadges(['VIT', 'STR'])}</div>
          <div class="ba-nums"><span class="ba-before">Staggered</span><span class="ba-arrow">-></span><span class="ba-after">Roar ${d.roar_lv} / Stun ${d.stun_lv}</span></div>
          <div class="ba-note">Status: ${statusText}</div>
        </div>
        <div class="ba-card">
          <div class="ba-head"><span class="ba-title">Sprint & Sheathe</span>${renderStatBadges(['AGI'])}</div>
          <div class="ba-nums"><span class="ba-before">1.00x</span><span class="ba-arrow">-></span><span class="ba-after">+${d.move_speed_pct}% / +${d.sheathe_speed_pct}%</span></div>
          <div class="ba-note">Stamina saved ${d.stamina_save_pct}% (sheathed sprint only)</div>
        </div>
        <div class="ba-card">
          <div class="ba-head"><span class="ba-title">Bonus Loot & Drops</span>${renderStatBadges(['LUCK'])}</div>
          <div class="ba-nums"><span class="ba-before">1x roll</span><span class="ba-arrow">-></span><span class="ba-after">+${d.bonus_loot_pct}% extra</span></div>
          <div class="ba-note">Rolls above 100% guarantee extra drops</div>
        </div>
      </div>
    `;
  }

  if (menuId === 'weapons') {
    return `
      <p class="lead-copy">
        Every weapon class levels independently with an uncapped curve (<code>75 * Level^1.32</code>). All 14 weapon classes contribute their stat grants into your permanent hunter pool, rewarding weapon mastery across the entire arsenal.
      </p>
      <h3 class="section-sub">All 14 Weapons & Per-Level Grants</h3>
      <div class="weapon-grid">
        ${WEAPONS.map((w) => `
          <div class="weapon-item">
            <strong>${w.name} (${w.short})</strong>
            <span class="weapon-grants">${w.grants}</span>
          </div>
        `).join('')}
      </div>
      <h3 class="section-sub">All Active XP Sources</h3>
      <ul class="xp-list">
        <li><strong>Player Combat Hits:</strong> 15% of damage dealt (attributed strictly to your own hit window, ignoring Palico or turf-war chip damage).</li>
        <li><strong>Monster Slays:</strong> <code>(MaxHP / 10) * RankMult</code> (Low 1.0x, High 1.6x, Tempered 2.2x, Apex 2.6x).</li>
        <li><strong>Monster Captures:</strong> Full slay XP plus a <strong>+15% capture bonus</strong>.</li>
        <li><strong>Part Breaks & Wound Pops:</strong> +250 weapon XP on partbreak drops and +100 weapon XP on wound/monster drops.</li>
        <li><strong>Monster Mounts:</strong> +180 weapon XP and +40 Athletics XP whenever you mount a monster.</li>
        <li><strong>Utility Skills:</strong> Botany, Mining, Bone Gathering, Carving (instant or manual), and on-foot Athletics traversal.</li>
      </ul>
    `;
  }

  if (menuId === 'hooks') {
    const stats = ['ALL', 'STR', 'DEX', 'INT', 'VIT', 'AGI', 'LUCK'];
    const filtered = hookFilter === 'ALL' ? HOOKS : HOOKS.filter((h) => h.stat === hookFilter);
    return `
      <p class="lead-copy">
        Instead of janky global speed hacks, the mod hooks Monster Hunter Wilds' native <code>app.cHunterSkill</code>, <code>app.cHunterAttackPower</code>, <code>app.cHunterCritical</code>, and <code>app.cHunterDefencePower</code> getters directly so animations, hitstop, and game states stay crisp.
      </p>
      <div class="filter-bar" id="hook-filter-bar">
        ${stats.map((s) => `<button type="button" class="filter-btn ${hookFilter === s ? 'is-active' : ''}" data-stat="${s}">${s} (${s === 'ALL' ? HOOKS.length : HOOKS.filter((h) => h.stat === s).length})</button>`).join('')}
      </div>
      <div class="hook-list">
        ${filtered.map((h) => `
          <div class="hook-card">
            <div class="hook-top">
              <span class="hook-name">${h.name}</span>
              <span class="hook-stat-badge">${h.stat}</span>
            </div>
            <div class="hook-method">${h.method}</div>
            <div class="hook-effect">${h.effect}</div>
          </div>
        `).join('')}
      </div>
    `;
  }

  if (menuId === 'qol') {
    return `
      <div class="quote-slash">"Why bend down to pick herbs like a mortal peasant when your Qi aura can vacuum an entire forest?"</div>
      <ul class="xp-list">
        <li><strong>Instant Monster Carve (Hagitori):</strong> Automatically rolls <code>RewardController:pickReward_Enemy</code> on slain monsters with native right-side item popups, Carving XP, and Luck bonus rolls.</li>
        <li><strong>Proximity Auto-Gather:</strong> Sweeps herbs, mushrooms, mining outcrops, and bonepiles within your configurable radius via <code>InteractManager</code>, auto-classifying into Botany, Mining, or Bone Gathering XP.</li>
        <li><strong>Regrow-Aware Display Hook:</strong> Hides depleted gather prompts via integer-keyed <code>InteractController:getEnableDisp</code> and automatically restores them when nodes regrow.</li>
        <li><strong>Endemic Life Auto-Collect:</strong> Collects nearby endemic critters via <code>cEmModuleCollect</code> without breaking your stride.</li>
        <li><strong>On-Foot Athletics:</strong> Tracks actual on-foot running distance (excluding Seikret riding and fast travel) to level Athletics for AGI and VIT.</li>
        <li><strong>Anti-Wipe Save Protection:</strong> Debounced 5-second saves with automatic <code>rpg_save.bak1.json</code> / <code>.bak2.json</code> rotation and write-lock fallback so a crash never resets your progress.</li>
      </ul>
    `;
  }

  // arch
  const repoBase = 'https://github.com/DillonSimeone/Website/tree/main/public/Projects/GameModding/MHWilds-RPG-Mod';
  return `
    <p class="lead-copy">
      Everything you need to run <strong>ChadCultivationHunter</strong> and its second-monitor vertical dashboard is open-source below.
    </p>

    <h3 class="section-sub">1. Downloads & Prerequisites</h3>
    <div class="download-grid">
      <a class="download-card" href="./MHWilds-RPG-Mod.zip" download>
        <strong>Download Mod + Dashboard (ZIP)</strong>
        <span>Lua scripts, sync.ps1, dashboard, tests and setup guide. Extract before installing.</span>
      </a>
      <a class="download-card" href="${repoBase}" target="_blank" rel="noopener">
        <strong>Mod Source (GitHub)</strong>
        <span>Lua scripts, sync.ps1, and Express dashboard in one folder.</span>
      </a>
      <a class="download-card" href="https://github.com/praydog/REFramework-nightly/releases" target="_blank" rel="noopener">
        <strong>REFramework (Nightly)</strong>
        <span>Download MHWILDS.zip and extract dinput8.dll into your game folder.</span>
      </a>
      <a class="download-card" href="https://nodejs.org/" target="_blank" rel="noopener">
        <strong>Node.js (LTS)</strong>
        <span>Required to run the live second-monitor vertical dashboard.</span>
      </a>
      <a class="download-card" href="https://store.steampowered.com/app/2246340/Monster_Hunter_Wilds/" target="_blank" rel="noopener">
        <strong>Monster Hunter Wilds</strong>
        <span>Steam PC edition (offline / single-player recommended).</span>
      </a>
    </div>

    <h3 class="section-sub">2. Install & Launch</h3>
    <ol class="step-list">
      <li><strong>Install REFramework:</strong> Drop <code>dinput8.dll</code> into your Monster Hunter Wilds install directory.</li>
      <li><strong>Sync the Lua Mod:</strong> Run <code>.\\sync.ps1 -GameDir "YOUR_MHWILDS_PATH"</code> to copy <a class="inline-link" href="${repoBase}/lua/autorun" target="_blank" rel="noopener">lua/autorun/</a> into <code>reframework/autorun/</code> and queue an auto-reload.</li>
      <li><strong>Start the Dashboard:</strong> Open a terminal in <a class="inline-link" href="${repoBase}/dashboard" target="_blank" rel="noopener">dashboard/</a>, run <code>npm install</code> then <code>npm start</code>, and open <code>http://localhost:3777</code> on your vertical monitor.</li>
    </ol>

    <h3 class="section-sub">3. Thread-Safe Execution Pipeline</h3>
    <div class="code-block">UpdateBehavior Thread (Safe RE Engine Mutations)
  |- hooks_combat.lua  (Damage, 45+ cHunterSkill hooks, Mount/Capture XP)
  |- hooks_qol.lua     (Instant Carve, Auto-Gather, Endemic, Loot Tracker)

on_frame IPC Loop (0.75s)
  |- Atomic JSON IPC   (reframework/data/rpg_mod/*.json + .bak1/.bak2)
  |- Express.js + SSE  (http://localhost:3777 live sliders & telemetry)</div>

    <a class="back-link" href="../index.html">Back to Kinetic Menus</a>
  `;
}

function wireDynamicMenuEvents(menuId) {
  if (menuId === 'simulator') {
    const slider = document.getElementById('sim-level-slider');
    if (slider) {
      slider.addEventListener('input', (e) => {
        simLevel = Number(e.target.value);
        updateTopRealm();
        slabBodyEl.innerHTML = renderMenuBody('simulator');
        wireDynamicMenuEvents('simulator');
      });
    }
    slabBodyEl.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.lvl) simLevel = Number(btn.dataset.lvl);
        if (btn.dataset.pscale) simPowerScale = Number(btn.dataset.pscale);
        updateTopRealm();
        slabBodyEl.innerHTML = renderMenuBody('simulator');
        wireDynamicMenuEvents('simulator');
      });
    });
  }

  if (menuId === 'hooks') {
    slabBodyEl.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        hookFilter = btn.dataset.stat;
        slabBodyEl.innerHTML = renderMenuBody('hooks');
        wireDynamicMenuEvents('hooks');
      });
    });
  }
}

function selectMenu(targetIdx, forcedDelta = null) {
  const count = MENUS.length;
  const nextIdx = ((targetIdx % count) + count) % count;

  if (forcedDelta !== null) {
    stepCounter += forcedDelta;
  } else {
    // Shortest rotation step around the 6-menu ring
    let diff = nextIdx - activeMenuIdx;
    if (diff > count / 2) diff -= count;
    if (diff < -count / 2) diff += count;
    stepCounter += diff;
  }

  activeMenuIdx = nextIdx;
  const menu = MENUS[activeMenuIdx];

  updateSteakFaces();

  document.querySelectorAll('.menu-pill').forEach((pill, i) => {
    pill.classList.toggle('is-active', i === activeMenuIdx);
  });

  // Persona-5 kinetic slab snap transition
  slabEl.classList.add('is-swapping');
  setTimeout(() => {
    slabTitleEl.textContent = menu.title;
    slabBodyEl.innerHTML = renderMenuBody(menu.id);
    slabBodyEl.scrollTop = 0;
    wireDynamicMenuEvents(menu.id);
    slabEl.classList.remove('is-swapping');
  }, 130);
}

// Build bottom menu pills
const pillsWrap = document.getElementById('menu-pills');
MENUS.forEach((m, idx) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'menu-pill' + (idx === 0 ? ' is-active' : '');
  btn.textContent = m.short;
  btn.addEventListener('click', () => selectMenu(idx));
  pillsWrap.appendChild(btn);
});

document.getElementById('btn-next').addEventListener('click', () => selectMenu(activeMenuIdx + 1, 1));
document.getElementById('btn-prev').addEventListener('click', () => selectMenu(activeMenuIdx - 1, -1));

window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (e.key === 'Escape') location.href = '../index.html';
  if (e.key === 'ArrowRight') selectMenu(activeMenuIdx + 1, 1);
  if (e.key === 'ArrowLeft') selectMenu(activeMenuIdx - 1, -1);
  if (e.key >= '1' && e.key <= '6') selectMenu(Number(e.key) - 1);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Initial render
updateTopRealm();
updateSteakFaces();
slabTitleEl.textContent = MENUS[0].title;
slabBodyEl.innerHTML = renderMenuBody(MENUS[0].id);
wireDynamicMenuEvents(MENUS[0].id);

// ============================================================================
// 7. ANIMATION LOOP (SPRING POSE DIRECTOR + SPIT ROTATION + CAMPFIRE + QI)
// ============================================================================

let prevTime = performance.now();
let elapsed = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - prevTime) / 1000);
  prevTime = now;
  elapsed += dt;

  const targetPose = MENUS[activeMenuIdx].pose;
  const targetSpitRot = -stepCounter * (Math.PI / 2);

  // Spring-damped camera & spit rotation
  [springState.camX, springState.vCamX] = stepSpring(springState.camX, springState.vCamX, targetPose.camX, 115, 16, dt);
  [springState.camY, springState.vCamY] = stepSpring(springState.camY, springState.vCamY, targetPose.camY, 115, 16, dt);
  [springState.camZ, springState.vCamZ] = stepSpring(springState.camZ, springState.vCamZ, targetPose.camZ, 115, 16, dt);
  [springState.lookX, springState.vLookX] = stepSpring(springState.lookX, springState.vLookX, targetPose.lookX, 120, 17, dt);
  [springState.lookY, springState.vLookY] = stepSpring(springState.lookY, springState.vLookY, targetPose.lookY, 120, 17, dt);
  [springState.lookZ, springState.vLookZ] = stepSpring(springState.lookZ, springState.vLookZ, targetPose.lookZ, 120, 17, dt);
  [springState.fov, springState.vFov] = stepSpring(springState.fov, springState.vFov, targetPose.fov, 100, 15, dt);
  [springState.spitRot, springState.vSpitRot] = stepSpring(springState.spitRot, springState.vSpitRot, targetSpitRot, 140, 15, dt);

  // Subtle campfire breathing
  const breathX = Math.sin(elapsed * 1.1) * 0.11;
  const breathY = Math.cos(elapsed * 0.85) * 0.08;

  camera.position.set(springState.camX + breathX, springState.camY + breathY, springState.camZ);
  camera.fov = springState.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(springState.lookX, springState.lookY, springState.lookZ);

  // Apply spit rotation
  spitPivot.rotation.x = springState.spitRot;

  // Campfire flicker
  fireLight.intensity = 22 + Math.sin(elapsed * 13.0) * 3.5 + Math.cos(elapsed * 21.0) * 2.0;
  flames.forEach((f) => {
    const flicker = 0.85 + Math.sin(elapsed * 11.0 + f.phase) * 0.22;
    f.mesh.scale.set(1.0, flicker, 1.0);
    f.mesh.rotation.y = elapsed * 1.5 + f.phase;
  });

  // Multi-realm Cultivation Qi rings (escalates ring count, geometry complexity, color & orbs!)
  const realmTier = getRealm(simLevel).tier;
  const theme = REALM_QI_THEMES[realmTier];
  const scaleBoost = 1.0 + (simPowerScale - 1.0) * 0.25;
  const spin = theme.speed * scaleBoost;

  qiLight.color.setHex(theme.light);
  qiLight.intensity = theme.lightInt * scaleBoost;

  const ringColors = [theme.primary, theme.secondary, theme.accent, theme.primary, theme.secondary, theme.accent];
  qiRings.forEach((ring, i) => {
    const active = i < theme.rings;
    ring.visible = active;
    if (!active) return;
    qiMats[i].color.setHex(ringColors[i]);
    qiMats[i].opacity = (realmTier === 0 ? 0.22 : 0.34 + realmTier * 0.08) * (i % 2 === 0 ? 1.0 : 0.85);
    const dir = i % 2 === 0 ? 1 : -1;
    ring.rotation.y = elapsed * spin * (0.45 + i * 0.14) * dir;
    ring.rotation.z = elapsed * spin * (0.22 + i * 0.08) * -dir;
    ring.rotation.x = (i * Math.PI) / 6 + Math.sin(elapsed * 0.7 + i) * 0.22;
  });

  qiOrbMat.color.setHex(theme.primary);
  qiOrbGroup.rotation.y = -elapsed * spin * 0.85;
  qiOrbGroup.rotation.x = Math.sin(elapsed * 0.6) * 0.35;
  qiOrbs.forEach((orb, i) => {
    orb.visible = i < theme.orbs;
    if (orb.visible) {
      orb.rotation.y = elapsed * 2.5 + i;
      orb.rotation.x = elapsed * 1.8 + i;
      const pulse = 0.85 + Math.sin(elapsed * 5.0 + i) * 0.25;
      orb.scale.setScalar(pulse * (realmTier >= 5 ? 1.25 : 1.0));
    }
  });

  // Rising campfire embers
  const posAttr = emberGeo.attributes.position;
  for (let i = 0; i < EMBER_COUNT; i++) {
    let y = posAttr.getY(i) + emberSpeed[i] * dt;
    let x = posAttr.getX(i) + Math.sin(elapsed * 2.0 + i) * 0.14 * dt;
    if (y > 3.6) {
      y = -1.0;
      x = (Math.random() - 0.5) * 2.6;
    }
    posAttr.setXYZ(i, x, y, posAttr.getZ(i));
  }
  posAttr.needsUpdate = true;

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
