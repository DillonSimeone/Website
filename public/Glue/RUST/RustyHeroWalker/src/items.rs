#![allow(dead_code)]
//! Equipment generation.
//!
//! Items are affix bags over the same `StatKey` space as everything else, which means an
//! item, a card aura, a building perk and a status effect all compose without special
//! Special-casing. Rarity controls affix count; level scales affix value.

use crate::palette::Palette;
use crate::rng::Rng;
use crate::stats::{Mods, StatKey};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Slot {
    Weapon,
    Offhand,
    Helm,
    Armor,
    Boots,
    Ring,
    Amulet,
    Relic,
}

impl Slot {
    pub const ALL: [Slot; 8] = [
        Slot::Weapon,
        Slot::Offhand,
        Slot::Helm,
        Slot::Armor,
        Slot::Boots,
        Slot::Ring,
        Slot::Amulet,
        Slot::Relic,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Slot::Weapon => "weapon",
            Slot::Offhand => "off-hand",
            Slot::Helm => "helm",
            Slot::Armor => "armour",
            Slot::Boots => "boots",
            Slot::Ring => "ring",
            Slot::Amulet => "amulet",
            Slot::Relic => "relic",
        }
    }

    /// Rough share of an item's value that comes from its slot, used when comparing.
    pub fn weight(self) -> i32 {
        match self {
            Slot::Weapon => 10,
            Slot::Armor => 9,
            Slot::Offhand => 6,
            Slot::Relic => 8,
            Slot::Amulet => 7,
            Slot::Ring => 6,
            Slot::Helm => 5,
            Slot::Boots => 5,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, PartialOrd, Ord)]
pub enum Rarity {
    Common,
    Fine,
    Rare,
    Epic,
    Legendary,
    Mythic,
}

impl Rarity {
    pub const ALL: [Rarity; 6] = [
        Rarity::Common,
        Rarity::Fine,
        Rarity::Rare,
        Rarity::Epic,
        Rarity::Legendary,
        Rarity::Mythic,
    ];

    pub fn affixes(self) -> usize {
        match self {
            Rarity::Common => 1,
            Rarity::Fine => 2,
            Rarity::Rare => 3,
            Rarity::Epic => 4,
            Rarity::Legendary => 5,
            Rarity::Mythic => 6,
        }
    }

    pub fn value_mult(self) -> f32 {
        match self {
            Rarity::Common => 1.0,
            Rarity::Fine => 1.3,
            Rarity::Rare => 1.7,
            Rarity::Epic => 2.2,
            Rarity::Legendary => 3.0,
            Rarity::Mythic => 4.0,
        }
    }

    pub fn palette(self) -> Palette {
        match self {
            Rarity::Common => Palette::Grey,
            Rarity::Fine => Palette::White,
            Rarity::Rare => Palette::LightBlue,
            Rarity::Epic => Palette::Magenta,
            Rarity::Legendary => Palette::Orange,
            Rarity::Mythic => Palette::Yellow,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Rarity::Common => "Common",
            Rarity::Fine => "Fine",
            Rarity::Rare => "Rare",
            Rarity::Epic => "Epic",
            Rarity::Legendary => "Legendary",
            Rarity::Mythic => "Mythic",
        }
    }
}

/// One possible affix. `per_level` is added per item level, `base` is the floor.
pub struct Affix {
    pub key: StatKey,
    pub base: i32,
    pub per_level: f32,
    pub weight: i32,
    pub min_rarity: Rarity,
}

const AFFIXES: &[Affix] = &[
    Affix { key: StatKey::Attack, base: 2, per_level: 0.9, weight: 12, min_rarity: Rarity::Common },
    Affix { key: StatKey::Defense, base: 1, per_level: 0.6, weight: 10, min_rarity: Rarity::Common },
    Affix { key: StatKey::LifeMax, base: 6, per_level: 3.0, weight: 11, min_rarity: Rarity::Common },
    Affix { key: StatKey::Str, base: 2, per_level: 0.5, weight: 7, min_rarity: Rarity::Common },
    Affix { key: StatKey::Agi, base: 2, per_level: 0.5, weight: 7, min_rarity: Rarity::Common },
    Affix { key: StatKey::Int, base: 2, per_level: 0.5, weight: 6, min_rarity: Rarity::Fine },
    Affix { key: StatKey::Crit, base: 3, per_level: 0.4, weight: 6, min_rarity: Rarity::Fine },
    Affix { key: StatKey::CritMult, base: 8, per_level: 1.5, weight: 4, min_rarity: Rarity::Rare },
    Affix { key: StatKey::Haste, base: 4, per_level: 0.6, weight: 6, min_rarity: Rarity::Fine },
    Affix { key: StatKey::Dodge, base: 3, per_level: 0.4, weight: 5, min_rarity: Rarity::Fine },
    Affix { key: StatKey::Block, base: 4, per_level: 0.5, weight: 5, min_rarity: Rarity::Fine },
    Affix { key: StatKey::Armor, base: 2, per_level: 0.5, weight: 5, min_rarity: Rarity::Fine },
    Affix { key: StatKey::Regen, base: 1, per_level: 0.25, weight: 5, min_rarity: Rarity::Fine },
    Affix { key: StatKey::Speed, base: 4, per_level: 0.4, weight: 4, min_rarity: Rarity::Fine },
    Affix { key: StatKey::Reduction, base: 3, per_level: 0.35, weight: 4, min_rarity: Rarity::Rare },
    Affix { key: StatKey::Lifesteal, base: 3, per_level: 0.3, weight: 3, min_rarity: Rarity::Rare },
    Affix { key: StatKey::Thorns, base: 2, per_level: 0.4, weight: 3, min_rarity: Rarity::Rare },
    Affix { key: StatKey::Healing, base: 5, per_level: 0.5, weight: 3, min_rarity: Rarity::Rare },
    Affix { key: StatKey::Mana, base: 8, per_level: 2.0, weight: 4, min_rarity: Rarity::Fine },
    Affix { key: StatKey::ManaRegen, base: 1, per_level: 0.15, weight: 3, min_rarity: Rarity::Fine },
    Affix { key: StatKey::FireRes, base: 6, per_level: 0.8, weight: 3, min_rarity: Rarity::Fine },
    Affix { key: StatKey::ColdRes, base: 6, per_level: 0.8, weight: 3, min_rarity: Rarity::Fine },
    Affix { key: StatKey::PoisonRes, base: 6, per_level: 0.8, weight: 3, min_rarity: Rarity::Fine },
    Affix { key: StatKey::MagicRes, base: 6, per_level: 0.8, weight: 3, min_rarity: Rarity::Fine },
    Affix { key: StatKey::Accuracy, base: 4, per_level: 0.4, weight: 2, min_rarity: Rarity::Rare },
];

const PREFIXES: &[(Rarity, &str)] = &[
    (Rarity::Common, "Worn"),
    (Rarity::Fine, "Iron"),
    (Rarity::Rare, "Steel"),
    (Rarity::Epic, "Runed"),
    (Rarity::Legendary, "Godsworn"),
    (Rarity::Mythic, "Worldbreaking"),
];

const BASES: &[(Slot, &str)] = &[
    (Slot::Weapon, "Sword"),
    (Slot::Weapon, "Axe"),
    (Slot::Weapon, "Mace"),
    (Slot::Weapon, "Dagger"),
    (Slot::Weapon, "Staff"),
    (Slot::Offhand, "Shield"),
    (Slot::Offhand, "Tome"),
    (Slot::Offhand, "Lantern"),
    (Slot::Helm, "Helm"),
    (Slot::Helm, "Crown"),
    (Slot::Armor, "Mail"),
    (Slot::Armor, "Plate"),
    (Slot::Armor, "Cloak"),
    (Slot::Boots, "Boots"),
    (Slot::Boots, "Greaves"),
    (Slot::Ring, "Ring"),
    (Slot::Amulet, "Amulet"),
    (Slot::Relic, "Idol"),
    (Slot::Relic, "Sigil"),
];

const SUFFIXES: &[(Rarity, &str)] = &[
    (Rarity::Fine, "of the Loop"),
    (Rarity::Rare, "of Embers"),
    (Rarity::Rare, "of the Wolf"),
    (Rarity::Epic, "of the Long Night"),
    (Rarity::Epic, "of Returning"),
    (Rarity::Legendary, "of the First Loop"),
    (Rarity::Legendary, "of Stone and Starlight"),
    (Rarity::Mythic, "of the Endless Road"),
];

#[derive(Clone, Debug)]
pub struct Item {
    pub name: String,
    pub slot: Slot,
    pub rarity: Rarity,
    pub level: u32,
    pub mods: Mods,
    pub score: i32,
    /// Set for items forged at the blacksmith rather than dropped.
    pub crafted: bool,
}

impl Item {
    pub fn score(&self) -> i32 {
        self.score + self.slot.weight()
    }

    pub fn display(&self) -> String {
        format!("{} {} [{}]", self.rarity.name(), self.name, self.slot.name())
    }
}

fn roll_rarity(rng: &mut Rng, level: u32, luck: f32) -> Rarity {
    // Deeper runs shift the curve upward; luck flattens it.
    let boost = (level as f32) * 0.02 + luck;
    let r = rng.f32() - boost.min(0.45);
    if r < 0.02 {
        Rarity::Mythic
    } else if r < 0.07 {
        Rarity::Legendary
    } else if r < 0.18 {
        Rarity::Epic
    } else if r < 0.38 {
        Rarity::Rare
    } else if r < 0.66 {
        Rarity::Fine
    } else {
        Rarity::Common
    }
}

pub fn generate(rng: &mut Rng, level: u32, luck: f32, slot_hint: Option<Slot>) -> Item {
    let slot = match slot_hint {
        Some(s) => s,
        None => {
            let i = rng.urange(0, BASES.len());
            BASES[i].0
        }
    };
    let rarity = roll_rarity(rng, level, luck);

    // Pick affixes, biased toward the slot's identity so weapons feel like weapons.
    let mut pool: Vec<(usize, i32)> = Vec::new();
    for (i, a) in AFFIXES.iter().enumerate() {
        if rarity >= a.min_rarity {
            let mut w = a.weight;
            // Slot affinity.
            let affinity = match (slot, a.key) {
                (Slot::Weapon, StatKey::Attack) | (Slot::Weapon, StatKey::Str) | (Slot::Weapon, StatKey::Crit) => 3,
                (Slot::Weapon, StatKey::CritMult) | (Slot::Weapon, StatKey::Haste) => 2,
                (Slot::Offhand, StatKey::Block) | (Slot::Offhand, StatKey::Defense) | (Slot::Offhand, StatKey::Armor) => 3,
                (Slot::Offhand, StatKey::Int) | (Slot::Offhand, StatKey::Mana) => 2,
                (Slot::Helm, StatKey::LifeMax) | (Slot::Helm, StatKey::MagicRes) => 2,
                (Slot::Armor, StatKey::Defense) | (Slot::Armor, StatKey::Armor) | (Slot::Armor, StatKey::LifeMax) => 3,
                (Slot::Armor, StatKey::Reduction) => 2,
                (Slot::Boots, StatKey::Speed) | (Slot::Boots, StatKey::Dodge) => 3,
                (Slot::Ring, StatKey::Crit) | (Slot::Ring, StatKey::Lifesteal) | (Slot::Ring, StatKey::Accuracy) => 2,
                (Slot::Amulet, StatKey::Int) | (Slot::Amulet, StatKey::ManaRegen) | (Slot::Amulet, StatKey::Healing) => 2,
                (Slot::Relic, _) => 2,
                _ => 1,
            };
            w *= affinity;
            pool.push((i, w));
        }
    }

    let mut mods = Mods::new();
    let mut score = 0;
    let n = rarity.affixes().min(pool.len());
    for _ in 0..n {
        if pool.is_empty() {
            break;
        }
        let idx = rng.weighted_index(&pool.iter().map(|(_, w)| *w).collect::<Vec<i32>>());
        let (ai, _) = pool.remove(idx);
        let a = &AFFIXES[ai];
        let v = (a.base as f32 + a.per_level * level as f32 * rng.range_f(0.75, 1.25)) * rarity.value_mult();
        let iv = (v.round() as i32).max(1);
        mods.add(a.key, iv);
        score += (iv as f32 * value_weight(a.key)).round() as i32;
    }

    let prefix = PREFIXES.iter().find(|(r, _)| *r == rarity).map(|p| p.1).unwrap_or("Worn");
    let base = BASES.iter().find(|(s, _)| *s == slot).map(|b| b.1).unwrap_or("Thing");
    let suffix = SUFFIXES
        .iter()
        .filter(|(r, _)| rarity >= *r)
        .nth(rng.urange(0, SUFFIXES.iter().filter(|(r, _)| rarity >= *r).count().max(1)))
        .map(|s| s.1);

    let name = match suffix {
        Some(s) => format!("{} {} {}", prefix, base, s),
        None => format!("{} {}", prefix, base),
    };

    Item {
        name,
        slot,
        rarity,
        level,
        mods,
        score,
        crafted: false,
    }
}

/// How much one point of a stat is worth when comparing items. Keeps the auto-comparer
/// from preferring +20% speed over +40 attack.
fn value_weight(k: StatKey) -> f32 {
    match k {
        StatKey::Attack => 2.2,
        StatKey::Defense => 1.4,
        StatKey::LifeMax => 0.35,
        StatKey::Str => 1.2,
        StatKey::Agi => 1.0,
        StatKey::Int => 1.0,
        StatKey::Crit => 1.3,
        StatKey::CritMult => 0.8,
        StatKey::Haste => 1.1,
        StatKey::Dodge => 1.2,
        StatKey::Block => 1.0,
        StatKey::Armor => 0.9,
        StatKey::Regen => 1.0,
        StatKey::Speed => 0.9,
        StatKey::Reduction => 1.5,
        StatKey::Lifesteal => 1.2,
        StatKey::Thorns => 0.7,
        StatKey::Healing => 0.8,
        StatKey::Mana => 0.15,
        StatKey::ManaRegen => 1.0,
        StatKey::FireRes | StatKey::ColdRes | StatKey::PoisonRes | StatKey::MagicRes => 0.5,
        StatKey::Accuracy => 0.8,
        StatKey::Life => 0.0,
        StatKey::ManaMax => 0.15,
        StatKey::Range => 1.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_sane_items() {
        let mut rng = Rng::new(7);
        for lvl in [1, 5, 20] {
            let it = generate(&mut rng, lvl, 0.0, None);
            assert!(it.score >= 0, "{}", it.name);
            assert!(it.mods.add[StatKey::idx(StatKey::Attack)] >= 0);
        }
    }

    #[test]
    fn higher_level_is_better() {
        let mut rng = Rng::new(99);
        let mut lo = 0;
        let mut hi = 0;
        for _ in 0..200 {
            lo += generate(&mut rng, 1, 0.0, Some(Slot::Weapon)).score;
            hi += generate(&mut rng, 30, 0.0, Some(Slot::Weapon)).score;
        }
        assert!(hi > lo);
    }
}
