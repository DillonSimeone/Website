//! The base: buildings, their per-level perks, and rituals.
//!
//! Buildings are the other half of the economy. They convert the resources the loop
//! produces into permanent changes to the hero, and a few of them change the rules
//! (card draw, inventory size, resource interest) rather than just adding numbers.

use crate::res::{ResourceKind, Resources};
use crate::stats::{Mods, StatKey};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum BuildingKey {
    Campfire,
    Kitchen,
    Blacksmith,
    Forge,
    Library,
    Garden,
    Workshop,
    Sanctum,
    Vault,
    Watchtower,
    Brewery,
    Altar,
}

pub const BUILDING_N: usize = 12;

impl BuildingKey {
    pub const ALL: [BuildingKey; BUILDING_N] = [
        BuildingKey::Campfire,
        BuildingKey::Kitchen,
        BuildingKey::Blacksmith,
        BuildingKey::Forge,
        BuildingKey::Library,
        BuildingKey::Garden,
        BuildingKey::Workshop,
        BuildingKey::Sanctum,
        BuildingKey::Vault,
        BuildingKey::Watchtower,
        BuildingKey::Brewery,
        BuildingKey::Altar,
    ];

    pub fn idx(self) -> usize {
        self as usize
    }

    pub fn def(self) -> &'static BuildingDef {
        &defs()[self.idx()]
    }
}

/// What a building level grants. Kept as data so the world can aggregate them without
/// matching on every building.
#[derive(Clone, Copy, Debug)]
pub enum Perk {
    Mods(Mods),
    /// Healing when passing the campfire, percent of max life.
    RestHeal(i32),
    /// Extra cards drawn per loop.
    CardDraw(i32),
    /// Extra inventory slots.
    InventoryCap(i32),
    /// Fraction of banked resources earned as interest each day.
    Interest(f32),
    /// Potion power multiplier, percent.
    PotionPower(i32),
    /// Starting potions each expedition.
    StartPotions(i32),
    /// XP multiplier, percent.
    XpBonus(i32),
    /// Reduces the penalty for abandoning an expedition, percent.
    RetreatMercy(i32),
    /// Unlocks a ritual.
    Ritual(RitualKey),
    /// Boss meter fills slower, percent.
    BossDamp(i32),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum RitualKey {
    RiteOfMight,
    RiteOfAegis,
    RiteOfPlenty,
    RiteOfTheHunt,
    RiteOfEmbers,
}

impl RitualKey {
    pub const ALL: [RitualKey; 5] = [
        RitualKey::RiteOfMight,
        RitualKey::RiteOfAegis,
        RitualKey::RiteOfPlenty,
        RitualKey::RiteOfTheHunt,
        RitualKey::RiteOfEmbers,
    ];

    pub fn name(self) -> &'static str {
        match self {
            RitualKey::RiteOfMight => "Rite of Might",
            RitualKey::RiteOfAegis => "Rite of Aegis",
            RitualKey::RiteOfPlenty => "Rite of Plenty",
            RitualKey::RiteOfTheHunt => "Rite of the Hunt",
            RitualKey::RiteOfEmbers => "Rite of Embers",
        }
    }

    #[allow(dead_code)]
    pub fn desc(self) -> &'static str {
        match self {
            RitualKey::RiteOfMight => "+20% attack for the rest of the run",
            RitualKey::RiteOfAegis => "+20% defence and +10% damage reduction",
            RitualKey::RiteOfPlenty => "+35% resources from every source",
            RitualKey::RiteOfTheHunt => "+15% crit chance and +25% crit damage",
            RitualKey::RiteOfEmbers => "Enemies you kill explode for fire damage",
        }
    }

    /// Cost scales with the day, so rituals are a real decision rather than a tax.
    pub fn cost(self, day: u32) -> Resources {
        let n = 20 + day as i32 * 6;
        let mut r = Resources::new();
        match self {
            RitualKey::RiteOfMight => r.add(ResourceKind::Blood, n),
            RitualKey::RiteOfAegis => r.add(ResourceKind::Earth, n + 10),
            RitualKey::RiteOfPlenty => r.add(ResourceKind::Wood, n),
            RitualKey::RiteOfTheHunt => r.add(ResourceKind::Fire, n),
            RitualKey::RiteOfEmbers => {
                r.add(ResourceKind::Fire, n);
                r.add(ResourceKind::Mana, n / 2 + 5);
            }
        }
        r
    }

    pub fn mods(self) -> Mods {
        let mut m = Mods::new();
        match self {
            RitualKey::RiteOfMight => m.mul(StatKey::Attack, 0.20),
            RitualKey::RiteOfAegis => {
                m.mul(StatKey::Defense, 0.20);
                m.add(StatKey::Reduction, 10);
            }
            RitualKey::RiteOfTheHunt => {
                m.add(StatKey::Crit, 15);
                m.add(StatKey::CritMult, 25);
            }
            _ => {}
        }
        m
    }
}

#[derive(Clone, Debug)]
pub struct BuildingDef {
    pub name: &'static str,
    pub desc: &'static str,
    pub max_level: u8,
    /// Cost of level 1; each subsequent level multiplies this.
    pub cost: &'static [(ResourceKind, i32)],
    pub cost_growth: f32,
    /// Perks granted at each level (index 0 = level 1).
    pub perks: Vec<Perk>,
}

fn mods(pairs: &[(StatKey, i32)]) -> Mods {
    let mut m = Mods::new();
    for (k, v) in pairs {
        m.add(*k, *v);
    }
    m
}

// Built lazily rather than as a `static`: `Perk::Mods` holds a `Mods` bag, and
// building one needs a loop, so this cannot be a const-evaluatable initializer.
fn build() -> Vec<BuildingDef> {
    vec![
    BuildingDef {
        name: "Campfire",
        desc: "The heart of the base. Healing, and the place the boss comes to die.",
        max_level: 9,
        cost: & [(ResourceKind::Wood, 20), (ResourceKind::Earth, 10)],
        cost_growth: 1.7,
        perks: vec![
            Perk::RestHeal(10),
            Perk::Mods(mods(&[(StatKey::LifeMax, 10)])),
            Perk::RestHeal(10),
            Perk::Mods(mods(&[(StatKey::LifeMax, 10), (StatKey::Defense, 2)])),
            Perk::RestHeal(15),
            Perk::Mods(mods(&[(StatKey::LifeMax, 15)])),
            Perk::RestHeal(15),
            Perk::Mods(mods(&[(StatKey::LifeMax, 15), (StatKey::Regen, 2)])),
            Perk::RestHeal(25),
        ],
    },
    BuildingDef {
        name: "Kitchen",
        desc: "Cooking makes potions work better and keeps the hero fed.",
        max_level: 5,
        cost: & [(ResourceKind::Wood, 15), (ResourceKind::Water, 10)],
        cost_growth: 1.8,
        perks: vec![
            Perk::PotionPower(25),
            Perk::StartPotions(1),
            Perk::PotionPower(25),
            Perk::StartPotions(1),
            Perk::PotionPower(50),
        ],
    },
    BuildingDef {
        name: "Blacksmith",
        desc: "Armour, and the ability to upgrade dropped gear instead of discarding it.",
        max_level: 5,
        cost: & [(ResourceKind::Earth, 20), (ResourceKind::Gold, 10)],
        cost_growth: 1.8,
        perks: vec![
            Perk::Mods(mods(&[(StatKey::Armor, 4)])),
            Perk::Mods(mods(&[(StatKey::Defense, 3)])),
            Perk::InventoryCap(2),
            Perk::Mods(mods(&[(StatKey::Armor, 6)])),
            Perk::InventoryCap(3),
        ],
    },
    BuildingDef {
        name: "Forge",
        desc: "Reforge equipment: salvage unwanted items into upgrades.",
        max_level: 4,
        cost: & [(ResourceKind::Earth, 25), (ResourceKind::Fire, 15)],
        cost_growth: 1.9,
        perks: vec![
            Perk::Mods(mods(&[(StatKey::Attack, 2)])),
            Perk::Mods(mods(&[(StatKey::Str, 4)])),
            Perk::Mods(mods(&[(StatKey::Attack, 4)])),
            Perk::Mods(mods(&[(StatKey::Str, 6), (StatKey::Crit, 5)])),
        ],
    },
    BuildingDef {
        name: "Library",
        desc: "Study the loop. More cards in hand, more knowledge of what comes next.",
        max_level: 5,
        cost: & [(ResourceKind::Wood, 20), (ResourceKind::Mana, 15)],
        cost_growth: 1.8,
        perks: vec![
            Perk::CardDraw(1),
            Perk::Mods(mods(&[(StatKey::Int, 4), (StatKey::ManaMax, 10)])),
            Perk::CardDraw(1),
            Perk::Mods(mods(&[(StatKey::Int, 6), (StatKey::ManaRegen, 1)])),
            Perk::CardDraw(1),
        ],
    },
    BuildingDef {
        name: "Garden",
        desc: "Grow the world you walk. Terrain spreads further and faster.",
        max_level: 4,
        cost: & [(ResourceKind::Wood, 15), (ResourceKind::Water, 15)],
        cost_growth: 1.8,
        perks: vec![
            Perk::Mods(mods(&[(StatKey::Regen, 1)])),
            Perk::RestHeal(5),
            Perk::Mods(mods(&[(StatKey::Regen, 2)])),
            Perk::RestHeal(10),
        ],
    },
    BuildingDef {
        name: "Workshop",
        desc: "Machinery for moving faster and hitting harder.",
        max_level: 4,
        cost: & [(ResourceKind::Wood, 20), (ResourceKind::Earth, 15)],
        cost_growth: 1.8,
        perks: vec![
            Perk::Mods(mods(&[(StatKey::Speed, 8)])),
            Perk::Mods(mods(&[(StatKey::Haste, 8)])),
            Perk::Mods(mods(&[(StatKey::Speed, 10), (StatKey::Haste, 8)])),
            Perk::Mods(mods(&[(StatKey::Haste, 12)])),
        ],
    },
    BuildingDef {
        name: "Sanctum",
        desc: "Ward the loop against corruption and the things it makes.",
        max_level: 4,
        cost: & [(ResourceKind::Water, 20), (ResourceKind::Mana, 20)],
        cost_growth: 1.9,
        perks: vec![
            Perk::Mods(mods(&[(StatKey::MagicRes, 10)])),
            Perk::Mods(mods(&[(StatKey::PoisonRes, 15), (StatKey::MagicRes, 10)])),
            Perk::BossDamp(15),
            Perk::Mods(mods(&[(StatKey::MagicRes, 20), (StatKey::LifeMax, 10)])),
        ],
    },
    BuildingDef {
        name: "Vault",
        desc: "Banked resources earn interest. The economy starts working for you.",
        max_level: 4,
        cost: & [(ResourceKind::Gold, 30), (ResourceKind::Earth, 20)],
        cost_growth: 2.0,
        perks: vec![
            Perk::Interest(0.05),
            Perk::InventoryCap(2),
            Perk::Interest(0.05),
            Perk::Interest(0.10),
        ],
    },
    BuildingDef {
        name: "Watchtower",
        desc: "See the loop further ahead, and choose when to be found.",
        max_level: 3,
        cost: & [(ResourceKind::Wood, 25), (ResourceKind::Gold, 15)],
        cost_growth: 1.9,
        perks: vec![
            Perk::RetreatMercy(10),
            Perk::XpBonus(15),
            Perk::RetreatMercy(15),
        ],
    },
    BuildingDef {
        name: "Brewery",
        desc: "Potions in volume, and better ones.",
        max_level: 3,
        cost: & [(ResourceKind::Water, 20), (ResourceKind::Wood, 15)],
        cost_growth: 1.8,
        perks: vec![
            Perk::StartPotions(1),
            Perk::PotionPower(30),
            Perk::StartPotions(2),
        ],
    },
    BuildingDef {
        name: "Altar",
        desc: "Trade with things that should not be traded with. Unlocks rituals.",
        max_level: 3,
        cost: & [(ResourceKind::Blood, 25), (ResourceKind::Mana, 25)],
        cost_growth: 2.0,
        perks: vec![
            Perk::Ritual(RitualKey::RiteOfMight),
            Perk::Ritual(RitualKey::RiteOfPlenty),
            Perk::Ritual(RitualKey::RiteOfAegis),
        ],
    },
    ]
}

fn defs() -> &'static [BuildingDef] {
    use std::sync::OnceLock;
    static DEFS: OnceLock<Vec<BuildingDef>> = OnceLock::new();
    DEFS.get_or_init(build)
}

#[derive(Clone, Debug, Default)]
pub struct Base {
    pub levels: [u32; BUILDING_N],
}

impl Base {
    pub fn level(&self, k: BuildingKey) -> u32 {
        self.levels[k.idx()]
    }

    pub fn can_build(&self, k: BuildingKey, bank: &Resources) -> bool {
        let lvl = self.level(k);
        let def = k.def();
        lvl < def.max_level as u32 && bank.can_afford_all(&self.cost(k, lvl))
    }

    pub fn cost(&self, k: BuildingKey, level: u32) -> Resources {
        let def = k.def();
        let mult = def.cost_growth.powi(level as i32);
        let mut r = Resources::new();
        for &(res, amount) in def.cost {
            r.add(res, (amount as f32 * mult).round() as i32);
        }
        r
    }

    /// Aggregate every perk from every building at its current level.
    pub fn perks(&self) -> BasePerks {
        let mut p = BasePerks::default();
        for k in BuildingKey::ALL {
            let lvl = self.level(k) as usize;
            let def = k.def();
            for perk in def.perks.iter().take(lvl) {
                p.apply(*perk);
            }
        }
        p
    }
}

#[derive(Clone, Debug, Default)]
pub struct BasePerks {
    pub mods: Mods,
    pub rest_heal: i32,
    pub card_draw: i32,
    pub inventory_cap: i32,
    pub interest: f32,
    pub potion_power: i32,
    pub start_potions: i32,
    pub xp_bonus: i32,
    pub retreat_mercy: i32,
    pub boss_damp: i32,
    pub rituals: Vec<RitualKey>,
}

impl BasePerks {
    fn apply(&mut self, perk: Perk) {
        match perk {
            Perk::Mods(m) => self.mods.merge(&m),
            Perk::RestHeal(v) => self.rest_heal += v,
            Perk::CardDraw(v) => self.card_draw += v,
            Perk::InventoryCap(v) => self.inventory_cap += v,
            Perk::Interest(v) => self.interest += v,
            Perk::PotionPower(v) => self.potion_power += v,
            Perk::StartPotions(v) => self.start_potions += v,
            Perk::XpBonus(v) => self.xp_bonus += v,
            Perk::RetreatMercy(v) => self.retreat_mercy += v,
            Perk::BossDamp(v) => self.boss_damp += v,
            Perk::Ritual(r) => {
                if !self.rituals.contains(&r) {
                    self.rituals.push(r);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn costs_escalate() {
        let b = Base::default();
        let c0 = b.cost(BuildingKey::Campfire, 0);
        let c3 = b.cost(BuildingKey::Campfire, 3);
        assert!(c3.total() > c0.total() * 3);
    }

    #[test]
    fn perks_accumulate() {
        // Every building table carries exactly one perk per level (Kitchen has 5
        // perks for max_level 5, Blacksmith 5 for 5), and `perks()` does
        // `perks.iter().take(level)`. Campfire alternates RestHeal / Mods, so
        // level 3 is RestHeal(10) + Mods(LifeMax 10) + RestHeal(10): 20 healing but
        // only 10 LifeMax. The old assertion wanted 20 of both, which would only
        // hold if each level granted a *pair* of perks -- a different convention
        // from the one the tables actually use.
        let mut b = Base::default();
        b.levels[BuildingKey::Campfire.idx()] = 3;
        let p = b.perks();
        assert_eq!(p.rest_heal, 20);
        assert_eq!(p.mods.add[StatKey::LifeMax.idx()], 10);

        // ...and two more levels keep accumulating, on both axes.
        b.levels[BuildingKey::Campfire.idx()] = 5;
        let p5 = b.perks();
        assert_eq!(p5.rest_heal, 35);
        assert_eq!(p5.mods.add[StatKey::LifeMax.idx()], 20);
    }

    #[test]
    fn rituals_unlocked_by_altar() {
        let mut b = Base::default();
        b.levels[BuildingKey::Altar.idx()] = 2;
        let p = b.perks();
        assert_eq!(p.rituals.len(), 2);
    }
}
