/**
 * LevelupSystem: Manages anomalous perk definitions, weighted 3-card benefit drafts,
 * and UI modal interaction bindings.
 */

export const PERK_POOL = [
  {
    id: 'cartographer', name: 'Cartographer', category: 'Exploration', rarity: 'common',
    desc: 'Chart walls 50% farther away and earn double XP for every five new rooms surveyed.',
    apply: player => { player.cartographer = true; }
  },
  {
    id: 'linked_drills', name: 'Survey Relay', category: 'Exploration', rarity: 'rare',
    desc: 'Every five new rooms boost your mining and all rover drills by 50% for 20 seconds.',
    apply: player => { player.linkedDrills = true; }
  },
  {
    id: 'heavy_strike',
    name: 'Sledgehammer Cleave',
    category: 'Structural Demolition',
    rarity: 'common',
    desc: 'Deal 50% more mining damage.',
    apply: (player) => {
      player.harvestPower *= 1.5;
    }
  },
  {
    id: 'copper_magnet',
    name: 'Electrical Salvager',
    category: 'Structural Demolition',
    rarity: 'rare',
    desc: 'Recover double copper and extra ballasts from electrical salvage.',
    apply: (player) => {
      player.doubleElectrical = true;
    }
  },
  {
    id: 'kinetic_leech',
    name: 'Kinetic Leech',
    category: 'Combat Adaptation',
    rarity: 'rare',
    desc: 'Deal 15% more damage in combat. Each kill restores 5 health.',
    apply: (player) => {
      player.lifestealOnKill = (player.lifestealOnKill || 0) + 5;
      player.weaponDamageBonus = (player.weaponDamageBonus || 1.0) * 1.15;
    }
  },
  {
    id: 'void_runner',
    name: 'Void Stalker',
    category: 'Spatial Glitching',
    rarity: 'rare',
    desc: 'Move 25% faster.',
    apply: (player) => {
      player.speedMultiplier *= 1.25;
    }
  },
  {
    id: 'phase_step',
    name: 'Noclip Phase',
    category: 'Spatial Glitching',
    rarity: 'glitched',
    desc: 'Press Q to slip 4.2 m forward through walls.',
    apply: (player) => {
      player.hasPhase = true;
    }
  },
  {
    id: 'crawlspace_climber',
    name: 'Crawlspace Climber',
    category: 'Spatial Glitching',
    rarity: 'rare',
    desc: 'Jump high enough to reach openings in the ceiling.',
    apply: (player) => {
      player.jumpSpeed = 11.5;
    }
  },
  {
    id: 'master_scrapper',
    name: 'Efficient Fabrication',
    category: 'Improvised Engineering',
    rarity: 'common',
    desc: 'Spend 30% fewer materials on crafting and upgrades, rounded up per material.',
    apply: (player, crafting) => {
      crafting.costDiscount = 0.7;
    }
  },
  {
    id: 'ballast_dynamo',
    name: 'Ballast Dynamo',
    category: 'Improvised Engineering',
    rarity: 'rare',
    desc: 'Brighten your shoulder lamp and extend its reach to 28 m.',
    apply: (player) => {
      player.lanternIntensity = 4.0;
      player.lanternRange = 28;
      if (player.lanternLight) {
        player.lanternLight.distance = 28;
        if (player.lanternOn) player.lanternLight.intensity = 4.0;
      }
    }
  },
  {
    id: 'ambient_siphon',
    name: 'Ambient Siphon',
    category: 'Improvised Engineering',
    rarity: 'rare',
    desc: 'Gain XP near working lights.',
    apply: (player) => {
      player.ambientSiphon = true;
    }
  },
  {
    id: 'vacuum_aura',
    name: 'Entropic Graviton',
    category: 'Resource Magnetism',
    rarity: 'common',
    desc: 'Collect salvage from 2.6 times farther away. Items travel 80% faster.',
    apply: (player) => {
      player.magnetRange *= 2.6;
      player.magnetSpeed *= 1.8;
    }
  },
  {
    id: 'reclamation_xp',
    name: 'Salvage Reconstitution',
    category: 'Resource Magnetism',
    rarity: 'glitched',
    desc: 'Earn 50% more XP.',
    apply: (player, crafting, prog) => {
      prog.xpMultiplier *= 1.5;
    }
  },
  {
    id: 'kinetic_shockwave',
    name: 'Kinetic Shockwave',
    category: 'Structural Demolition',
    rarity: 'glitched',
    desc: 'Breaking a structure hits nearby blocks for 35% of your mining power.',
    apply: (player) => {
      player.splashDamageRatio += 0.35;
    }
  },
  {
    id: 'shaped_blast',
    name: 'Shaped Blast Matrix',
    category: 'Structural Demolition',
    rarity: 'rare',
    desc: 'Increase charge radius and blast damage by 45%.',
    apply: (player) => {
      player.blastRadiusBonus = (player.blastRadiusBonus || 1.0) * 1.45;
    }
  },
  {
    id: 'low_gravity',
    name: 'Low-Gravity Anomaly',
    category: 'Spatial Glitching',
    rarity: 'glitched',
    desc: 'Reduce gravity by 28% for longer jumps.',
    apply: (player) => {
      player.gravityScale *= 0.72;
    }
  },
  {
    id: 'blink_echo',
    name: 'Blink Echo',
    category: 'Spatial Glitching',
    rarity: 'rare',
    desc: 'Press Q to slip 7 m forward through walls.',
    apply: (player) => {
      player.hasPhase = true;
      player.phaseDistance = Math.max(player.phaseDistance, 7.0);
    }
  },
  {
    id: 'kinetic_overdrive',
    name: 'Kinetic Overdrive',
    category: 'Spatial Glitching',
    rarity: 'common',
    desc: 'Move 20% faster and jump with 25% more lift.',
    apply: (player) => {
      player.speedMultiplier *= 1.2;
      player.jumpSpeed *= 1.25;
    }
  },
  {
    id: 'fortified_architecture',
    name: 'Fortified Architecture',
    category: 'Improvised Engineering',
    rarity: 'common',
    desc: 'Barricades last 2.5 times as long under attack. Earn 15% more XP.',
    apply: (player, crafting, prog) => {
      player.barricadeMaxHp *= 2.5;
      prog.xpMultiplier *= 1.15;
    }
  },
  {
    id: 'thermal_overclock',
    name: 'Thermal Overclock',
    category: 'Improvised Engineering',
    rarity: 'rare',
    desc: 'Deal 30% more mining damage while your lantern is on.',
    apply: (player) => {
      player.thermalOverclock = true;
    }
  },
  {
    id: 'quantum_recycler',
    name: 'Quantum Recycler',
    category: 'Resource Magnetism',
    rarity: 'glitched',
    desc: 'Each block has a 25% chance to drop double salvage.',
    apply: (player) => {
      player.quantumRecycler = true;
    }
  },
  {
    id: 'singularity_pull',
    name: 'Singularity Pull',
    category: 'Resource Magnetism',
    rarity: 'rare',
    desc: 'Double pickup range. Salvage travels 60% faster.',
    apply: (player) => {
      player.magnetRange *= 2.0;
      player.magnetSpeed *= 1.6;
    }
  },
  {
    id: 'swarm_telemetry',
    name: 'Swarm Telemetry',
    category: 'Autonomous Robotics',
    rarity: 'rare',
    desc: 'Rovers move 60% faster and drill 75% faster.',
    apply: (player) => {
      player.roverSpeedBonus *= 1.6;
      player.roverHarvestBonus *= 1.75;
    }
  },
  {
    id: 'twin_core_fabricator',
    name: 'Twin-Core Fabricator',
    category: 'Autonomous Robotics',
    rarity: 'glitched',
    desc: 'Deploy a free rover. All rovers gain 35% drilling power.',
    apply: (player) => {
      player.roverHarvestBonus *= 1.35;
      if (player.spawnRover) player.spawnRover();
    }
  }
];

export const REPEATABLE_PERKS = [
  {
    id: 'overclock_power',
    name: 'Structural Resonance',
    category: 'Infinite Overclock',
    rarity: 'rare',
    repeatable: true,
    desc: 'Gain 18% mining power.',
    apply: (player) => {
      player.harvestPower *= 1.18;
    }
  },
  {
    id: 'overclock_speed',
    name: 'Momentum Capacitor',
    category: 'Infinite Overclock',
    rarity: 'common',
    repeatable: true,
    desc: 'Move 12% faster.',
    apply: (player) => {
      player.speedMultiplier *= 1.12;
    }
  },
  {
    id: 'overclock_xp',
    name: 'Entropic Sync',
    category: 'Infinite Overclock',
    rarity: 'glitched',
    repeatable: true,
    desc: 'Earn 20% more XP.',
    apply: (player, crafting, prog) => {
      prog.xpMultiplier *= 1.20;
    }
  }
];

export class LevelupSystem {
  constructor(onPerkDrafted) {
    this.onPerkDrafted = onPerkDrafted || (() => {});
    this.unlockedPerks = new Set();
    this.modalEl = document.getElementById('levelup-modal');
    this.deckEl = document.getElementById('card-deck-el');
    this.currentChoices = [];
    this.isOpen = false;
  }

  presentDraft() {
    let available = PERK_POOL.filter(p => !this.unlockedPerks.has(p.id));
    if (available.length < 3) {
      available = [...available, ...REPEATABLE_PERKS];
    }
    if (available.length === 0) return false;

    const shuffled = [...available];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const field = shuffled.find(p => p.category === 'Exploration' || p.category === 'Structural Demolition');
    const choices = field ? [field, ...shuffled.filter(p => p !== field).slice(0, 2)] : shuffled.slice(0, 3);
    this.currentChoices = choices;
    this.isOpen = true;

    this.deckEl.innerHTML = '';
    choices.forEach((perk, idx) => {
      const card = document.createElement('div');
      card.className = `draft-card ${perk.rarity}`;
      card.innerHTML = `
        <div class="card-cat">${perk.category} [${idx + 1}]</div>
        <div class="card-name">${perk.name}</div>
        <div class="card-description">${perk.desc}</div>
        <div class="card-rarity">${perk.rarity.toUpperCase()}</div>
      `;

      card.onclick = () => {
        this.selectPerk(perk);
      };

      this.deckEl.appendChild(card);
    });

    this.modalEl.classList.add('visible');
    return true;
  }

  selectByIndex(index) {
    if (!this.isOpen || index < 0 || index >= this.currentChoices.length) return false;
    this.selectPerk(this.currentChoices[index]);
    return true;
  }

  selectPerk(perk) {
    this.isOpen = false;
    this.currentChoices = [];
    if (!perk.repeatable) {
      this.unlockedPerks.add(perk.id);
    }
    this.modalEl.classList.remove('visible');

    this.onPerkDrafted(perk);
  }
}
