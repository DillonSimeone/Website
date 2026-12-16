#![allow(dead_code)]
//! Cards: the player's vocabulary for rewriting the world.
//!
//! Two ideas carry the depth here:
//!
//! * **Every card helps enemies as well as you.** Each terrain has an `enemy_aura`.
//!   Placing a Burial Ground is not "free skeletons + free loot", it is a decision
//!   about where on the loop you want undead to become strong.
//! * **Combos are graph-shaped, not grid-shaped.** Loop Hero's 3x3 Mountain Peak is a
//!   grid artifact. We use connected *clusters* and *adjacency pairs*, which work on
//!   the loop graph and on the spurs, so placement on a shortcut matters too.

use crate::enemies::EnemyKind;
use crate::palette::Palette;
use crate::res::ResourceKind;
use crate::rng::Rng;
use crate::stats::{Mods, StatKey};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum CardKind {
    // --- basics -------------------------------------------------------
    Meadow,
    Forest,
    Mountain,
    River,
    Desert,
    BurialGround,
    Mansion,
    Obelisk,
    Town,
    Farm,
    BanditCamp,
    MageTower,
    LumberMill,
    Watchtower,
    Chapel,
    Road,
    // --- combo results -------------------------------------------------
    Swamp,
    Glacier,
    Volcano,
    LavaField,
    Thorns,
    Necropolis,
    AncientGrove,
    MountainPeak,
    Oasis,
    Ruins,
}

pub const CARD_N: usize = 26;

impl CardKind {
    pub const ALL: [CardKind; CARD_N] = [
        CardKind::Meadow,
        CardKind::Forest,
        CardKind::Mountain,
        CardKind::River,
        CardKind::Desert,
        CardKind::BurialGround,
        CardKind::Mansion,
        CardKind::Obelisk,
        CardKind::Town,
        CardKind::Farm,
        CardKind::BanditCamp,
        CardKind::MageTower,
        CardKind::LumberMill,
        CardKind::Watchtower,
        CardKind::Chapel,
        CardKind::Road,
        CardKind::Swamp,
        CardKind::Glacier,
        CardKind::Volcano,
        CardKind::LavaField,
        CardKind::Thorns,
        CardKind::Necropolis,
        CardKind::AncientGrove,
        CardKind::MountainPeak,
        CardKind::Oasis,
        CardKind::Ruins,
    ];

    #[inline]
    pub fn idx(self) -> usize {
        self as usize
    }

    pub fn is_basic(self) -> bool {
        (self as usize) < 16
    }

    pub fn name(self) -> &'static str {
        defs()[self.idx()].name
    }
}

/// What a card does beyond stat auras. Handled in `world::cards`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Special {
    /// A place to catch your breath: heals on arrival.
    Rest,
    /// Heal the hero this % of max life when they step on it.
    HealPct(i32),
    /// Grant mana on step.
    GrantMana(i32),
    /// Zap enemies on adjacent nodes once per loop.
    ArcaneBurst(i32),
    /// Open a shop while the hero is standing here.
    Shop,
    /// Enemies standing here take thorns damage.
    Thorns(i32),
    /// Steal a fraction of the hero's life when they pass (Mansion).
    BloodTithe(i32),
    /// Extra spawn chance this loop.
    SpawnSurge,
    /// Converts neighbouring tiles' resources into this resource.
    Convert(ResourceKind),
    /// Adds corruption to neighbours each loop.
    CorruptNeighbours(i32),
    /// Cleanses corruption from neighbours each loop.
    Purge(i32),
    /// Douses fire on this tile and neighbours.
    Douse,
    /// Sets neighbours on fire.
    Ignite,
    /// Free card drawn at the start of each loop.
    CardDraw,
    /// Raises the boss meter faster (trap cards).
    BossBait,
    /// Nothing yet - reserved.
    None,
}

#[derive(Clone, Copy, Debug)]
pub struct SpawnSpec {
    pub enemy: EnemyKind,
    pub weight: u32,
    /// Expected spawns per loop pass at level 1.
    pub rate: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct CardDef {
    pub name: &'static str,
    pub glyph: char,
    pub palette: Palette,
    pub tier: u8,
    pub desc: &'static str,
    /// Resource produced per loop pass, per level.
    pub yield_res: Option<(ResourceKind, i32)>,
    pub spawn: &'static [SpawnSpec],
    /// Modifiers applied to the hero while standing on this tile.
    pub hero_aura: Mods,
    /// Modifiers applied to enemies standing on this tile - the price of the card.
    pub enemy_aura: Mods,
    /// Modifiers applied to *all* enemies within one node (global-ish pressure).
    pub aura_radius: u32,
    pub special: Special,
    /// Corruption added to this tile and neighbours per loop.
    pub corrupt: i32,
    pub flammable: bool,
    pub wet: bool,
}

impl CardDef {
    pub fn empty() -> CardDef {
        CardDef {
            name: "Empty",
            glyph: '.',
            palette: Palette::Grey,
            tier: 0,
            desc: "",
            yield_res: None,
            spawn: &[],
            hero_aura: Mods::new(),
            enemy_aura: Mods::new(),
            aura_radius: 0,
            special: Special::None,
            corrupt: 0,
            flammable: false,
            wet: false,
        }
    }
}

/// Build a `Mods` bag inline. `Key => value` adds flat points, `Key = value`
/// multiplies by a factor (0.15 == +15%). The two may be freely mixed in one
/// invocation: the rule munches pairs recursively rather than matching a whole
/// homogeneous list, so `mods! { LifeMax = 0.15, Regen => 2 }` works.
macro_rules! mods {
    () => { Mods::new() };
    ($k:ident => $v:expr $(, $($rest:tt)*)?) => {{
        let mut m = Mods::new();
        m.add(StatKey::$k, $v);
        m.merge(&mods!($($($rest)*)?));
        m
    }};
    ($k:ident = $v:expr $(, $($rest:tt)*)?) => {{
        let mut m = Mods::new();
        m.mul(StatKey::$k, $v);
        m.merge(&mods!($($($rest)*)?));
        m
    }};
}

fn build() -> Vec<CardDef> {
    let mut d = vec![CardDef::empty(); CARD_N];

    d[CardKind::Meadow.idx()] = CardDef {
        name: "Meadow",
        glyph: ',',
        palette: Palette::LightGreen,
        tier: 1,
        desc: "Soft grass. Small game, mild regeneration.",
        yield_res: Some((ResourceKind::Wood, 1)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Slime, weight: 6, rate: 0.55 },
            SpawnSpec { enemy: EnemyKind::Rat, weight: 4, rate: 0.35 },
        ],
        hero_aura: mods! { Regen => 1 },
        enemy_aura: Mods::new(),
        aura_radius: 0,
        special: Special::Rest,
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::Forest.idx()] = CardDef {
        name: "Forest",
        glyph: 't',
        palette: Palette::Green,
        tier: 1,
        desc: "Wood and beasts. Burns easily; four in a cluster become an Ancient Grove.",
        yield_res: Some((ResourceKind::Wood, 3)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Wolf, weight: 5, rate: 0.30 },
            SpawnSpec { enemy: EnemyKind::Spider, weight: 3, rate: 0.20 },
            SpawnSpec { enemy: EnemyKind::Boar, weight: 3, rate: 0.18 },
        ],
        hero_aura: Mods::new(),
        enemy_aura: mods! { Dodge => 5, Speed => 8 },
        aura_radius: 0,
        special: Special::Ignite,
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::Mountain.idx()] = CardDef {
        name: "Mountain",
        glyph: '^',
        palette: Palette::Grey,
        tier: 1,
        desc: "Stone and stubbornness. Three in a cluster become a Mountain Peak.",
        yield_res: Some((ResourceKind::Earth, 3)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Golem, weight: 2, rate: 0.10 },
            SpawnSpec { enemy: EnemyKind::Bat, weight: 4, rate: 0.22 },
        ],
        hero_aura: mods! { Defense => 1 },
        enemy_aura: mods! { Defense => 3 },
        aura_radius: 0,
        special: Special::None,
        corrupt: 0,
        flammable: false,
        wet: false,
    };

    d[CardKind::River.idx()] = CardDef {
        name: "River",
        glyph: '~',
        palette: Palette::LightBlue,
        tier: 1,
        desc: "Water. Douses fire nearby; feeds swamps and glaciers.",
        yield_res: Some((ResourceKind::Water, 3)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::WaterSpirit, weight: 3, rate: 0.15 },
        ],
        hero_aura: mods! { FireRes => 10, ManaRegen => 1 },
        enemy_aura: mods! { FireRes => -15 },
        aura_radius: 0,
        special: Special::Douse,
        corrupt: 0,
        flammable: false,
        wet: true,
    };

    d[CardKind::Desert.idx()] = CardDef {
        name: "Desert",
        glyph: '.',
        palette: Palette::Yellow,
        tier: 1,
        desc: "Sand. Dries out neighbours; a river beside it makes an Oasis.",
        yield_res: Some((ResourceKind::Earth, 2)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Scorpion, weight: 4, rate: 0.25 },
            SpawnSpec { enemy: EnemyKind::Mummy, weight: 2, rate: 0.10 },
        ],
        hero_aura: mods! { ColdRes => 15 },
        enemy_aura: mods! { ColdRes => -10, Dodge => -4 },
        aura_radius: 0,
        special: Special::None,
        corrupt: 0,
        flammable: false,
        wet: false,
    };

    d[CardKind::BurialGround.idx()] = CardDef {
        name: "Burial Ground",
        glyph: '\"',
        palette: Palette::Purple,
        tier: 1,
        desc: "Corruption spreads. Skeletons rise, and they get stronger in the dark.",
        yield_res: Some((ResourceKind::Blood, 2)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Skeleton, weight: 8, rate: 0.60 },
            SpawnSpec { enemy: EnemyKind::Ghost, weight: 3, rate: 0.18 },
        ],
        hero_aura: mods! { MagicRes => 10 },
        enemy_aura: mods! { LifeMax = 0.15, Regen => 2 },
        aura_radius: 1,
        special: Special::CorruptNeighbours(4),
        corrupt: 8,
        flammable: false,
        wet: false,
    };

    d[CardKind::Mansion.idx()] = CardDef {
        name: "Vampire Mansion",
        glyph: 'n',
        palette: Palette::Magenta,
        tier: 2,
        desc: "Blood in, blood out. Vampires patrol; they will drain you as you pass.",
        yield_res: Some((ResourceKind::Blood, 5)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Vampire, weight: 5, rate: 0.30 },
            SpawnSpec { enemy: EnemyKind::Bat, weight: 4, rate: 0.25 },
        ],
        hero_aura: mods! { Lifesteal => 5 },
        enemy_aura: mods! { Speed => 15, Haste => 20 },
        aura_radius: 1,
        special: Special::BloodTithe(6),
        corrupt: 3,
        flammable: true,
        wet: false,
    };

    d[CardKind::Obelisk.idx()] = CardDef {
        name: "Obelisk",
        glyph: 'I',
        palette: Palette::Cyan,
        tier: 2,
        desc: "A hum of raw mana. Casters here hit harder; you get mana back.",
        yield_res: Some((ResourceKind::Mana, 3)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Acolyte, weight: 4, rate: 0.20 },
        ],
        hero_aura: mods! { ManaRegen => 3, Int => 4 },
        enemy_aura: mods! { Int => 8, MagicRes => 20 },
        aura_radius: 1,
        special: Special::GrantMana(4),
        corrupt: 0,
        flammable: false,
        wet: false,
    };

    d[CardKind::Town.idx()] = CardDef {
        name: "Town",
        glyph: 'H',
        palette: Palette::White,
        tier: 2,
        desc: "Survivors. Gold and a shop, but bandits love the outskirts.",
        yield_res: Some((ResourceKind::Gold, 6)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Bandit, weight: 5, rate: 0.28 },
            SpawnSpec { enemy: EnemyKind::Dog, weight: 3, rate: 0.20 },
        ],
        hero_aura: mods! { Healing => 10 },
        enemy_aura: mods! { Attack => 3 },
        aura_radius: 1,
        special: Special::Shop,
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::Farm.idx()] = CardDef {
        name: "Farm",
        glyph: 'f',
        palette: Palette::Yellow,
        tier: 1,
        desc: "Food stores. Resting near a farm heals more.",
        yield_res: Some((ResourceKind::Wood, 2)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Rat, weight: 6, rate: 0.40 },
            SpawnSpec { enemy: EnemyKind::Boar, weight: 3, rate: 0.18 },
        ],
        hero_aura: mods! { Regen => 2, LifeMax => 5 },
        enemy_aura: Mods::new(),
        aura_radius: 0,
        special: Special::HealPct(8),
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::BanditCamp.idx()] = CardDef {
        name: "Bandit Camp",
        glyph: 'X',
        palette: Palette::Orange,
        tier: 2,
        desc: "Loot and violence in equal measure. Elites spawn here more often.",
        yield_res: Some((ResourceKind::Gold, 4)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Bandit, weight: 6, rate: 0.45 },
            SpawnSpec { enemy: EnemyKind::BanditChief, weight: 1, rate: 0.08 },
        ],
        hero_aura: mods! { Crit => 4 },
        enemy_aura: mods! { Attack => 6, Crit => 8 },
        aura_radius: 1,
        special: Special::SpawnSurge,
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::MageTower.idx()] = CardDef {
        name: "Mage Tower",
        glyph: 'T',
        palette: Palette::Purple,
        tier: 2,
        desc: "Arcane batteries. Zaps anything adjacent once per loop.",
        yield_res: Some((ResourceKind::Mana, 4)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Acolyte, weight: 5, rate: 0.30 },
            SpawnSpec { enemy: EnemyKind::WaterSpirit, weight: 2, rate: 0.10 },
        ],
        hero_aura: mods! { Int => 6, ManaMax => 10 },
        enemy_aura: mods! { Int => 10, MagicRes => 25 },
        aura_radius: 1,
        special: Special::ArcaneBurst(9),
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::LumberMill.idx()] = CardDef {
        name: "Lumber Mill",
        glyph: 'M',
        palette: Palette::Brown,
        tier: 2,
        desc: "Doubles wood output of adjacent forests. Workers are soft targets.",
        yield_res: Some((ResourceKind::Wood, 2)),
        spawn: &[],
        hero_aura: mods! { Str => 2 },
        enemy_aura: Mods::new(),
        aura_radius: 0,
        special: Special::Convert(ResourceKind::Wood),
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::Watchtower.idx()] = CardDef {
        name: "Watchtower",
        glyph: '!',
        palette: Palette::Cyan,
        tier: 2,
        desc: "Arrows from above. Pulls enemy attention toward itself.",
        yield_res: None,
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Bandit, weight: 2, rate: 0.10 },
        ],
        hero_aura: mods! { Accuracy => 10, Range => 1 },
        enemy_aura: mods! { Dodge => -8 },
        aura_radius: 2,
        special: Special::BossBait,
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::Chapel.idx()] = CardDef {
        name: "Chapel",
        glyph: '+',
        palette: Palette::White,
        tier: 2,
        desc: "Cleanses corruption from neighbours and heals the wounded.",
        yield_res: None,
        spawn: &[],
        hero_aura: mods! { MagicRes => 15, Regen => 3 },
        enemy_aura: mods! { LifeMax = -0.10 },
        aura_radius: 1,
        special: Special::Purge(10),
        corrupt: -10,
        flammable: true,
        wet: false,
    };

    d[CardKind::Road.idx()] = CardDef {
        name: "Road",
        glyph: '=',
        palette: Palette::DarkGrey,
        tier: 1,
        desc: "Travel faster along the loop. Nothing else grows here.",
        yield_res: None,
        spawn: &[],
        hero_aura: mods! { Speed => 35 },
        enemy_aura: mods! { Speed => 10 },
        aura_radius: 0,
        special: Special::None,
        corrupt: 0,
        flammable: false,
        wet: false,
    };

    // --- combo results -------------------------------------------------

    d[CardKind::Swamp.idx()] = CardDef {
        name: "Swamp",
        glyph: '%',
        palette: Palette::Green,
        tier: 2,
        desc: "Meadow drowned by a river. Poison and mire.",
        yield_res: Some((ResourceKind::Water, 3)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Slime, weight: 6, rate: 0.50 },
            SpawnSpec { enemy: EnemyKind::Spider, weight: 4, rate: 0.30 },
            SpawnSpec { enemy: EnemyKind::WaterSpirit, weight: 2, rate: 0.12 },
        ],
        hero_aura: mods! { PoisonRes => 30, Speed => -15 },
        enemy_aura: mods! { PoisonRes => 40, Speed => -20, LifeMax = 0.10 },
        aura_radius: 1,
        special: Special::CorruptNeighbours(2),
        corrupt: 2,
        flammable: false,
        wet: true,
    };

    d[CardKind::Glacier.idx()] = CardDef {
        name: "Glacier",
        glyph: '*',
        palette: Palette::LightBlue,
        tier: 2,
        desc: "River frozen against stone. Everything here chills.",
        yield_res: Some((ResourceKind::Water, 4)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::IceWraith, weight: 4, rate: 0.25 },
            SpawnSpec { enemy: EnemyKind::Golem, weight: 2, rate: 0.08 },
        ],
        hero_aura: mods! { ColdRes => 40, Haste => -10 },
        enemy_aura: mods! { ColdRes => 30, Haste => -15, Defense => 6 },
        aura_radius: 1,
        special: Special::None,
        corrupt: 0,
        flammable: false,
        wet: true,
    };

    d[CardKind::Volcano.idx()] = CardDef {
        name: "Volcano",
        glyph: 'v',
        palette: Palette::Red,
        tier: 3,
        desc: "Mountain that learned to hate. Sets adjacent tiles alight.",
        yield_res: Some((ResourceKind::Fire, 5)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::FireImp, weight: 5, rate: 0.35 },
            SpawnSpec { enemy: EnemyKind::Golem, weight: 2, rate: 0.10 },
        ],
        hero_aura: mods! { FireRes => 30, Attack => 4 },
        enemy_aura: mods! { FireRes => 60, Attack => 5 },
        aura_radius: 1,
        special: Special::Ignite,
        corrupt: 0,
        flammable: false,
        wet: false,
    };

    d[CardKind::LavaField.idx()] = CardDef {
        name: "Lava Field",
        glyph: 'V',
        palette: Palette::Orange,
        tier: 3,
        desc: "Where fire met water and won. Constant burn damage.",
        yield_res: Some((ResourceKind::Fire, 6)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::FireImp, weight: 6, rate: 0.40 },
            SpawnSpec { enemy: EnemyKind::MagmaWorm, weight: 3, rate: 0.18 },
        ],
        hero_aura: mods! { FireRes => 60, Regen => -2 },
        enemy_aura: mods! { FireRes => 80, Attack => 8 },
        aura_radius: 1,
        special: Special::Ignite,
        corrupt: 0,
        flammable: false,
        wet: false,
    };

    d[CardKind::Thorns.idx()] = CardDef {
        name: "Thorn Grove",
        glyph: 'Y',
        palette: Palette::Green,
        tier: 2,
        desc: "Forest strangled by meadow. Attackers bleed.",
        yield_res: Some((ResourceKind::Wood, 4)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Spider, weight: 5, rate: 0.30 },
            SpawnSpec { enemy: EnemyKind::Wolf, weight: 3, rate: 0.18 },
        ],
        hero_aura: mods! { Thorns => 4 },
        enemy_aura: mods! { Dodge => -5 },
        aura_radius: 1,
        special: Special::Thorns(6),
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::Necropolis.idx()] = CardDef {
        name: "Necropolis",
        glyph: 'N',
        palette: Palette::Purple,
        tier: 3,
        desc: "Three burial grounds fused. The dead do not stay dead here.",
        yield_res: Some((ResourceKind::Blood, 6)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Skeleton, weight: 8, rate: 0.80 },
            SpawnSpec { enemy: EnemyKind::Ghost, weight: 4, rate: 0.30 },
            SpawnSpec { enemy: EnemyKind::Necromancer, weight: 1, rate: 0.10 },
        ],
        hero_aura: mods! { Int => 8, ManaRegen => 2 },
        enemy_aura: mods! { LifeMax = 0.35, Attack => 6, Regen => 4, MagicRes => 40 },
        aura_radius: 2,
        special: Special::CorruptNeighbours(8),
        corrupt: 14,
        flammable: false,
        wet: false,
    };

    d[CardKind::AncientGrove.idx()] = CardDef {
        name: "Ancient Grove",
        glyph: 'T',
        palette: Palette::LightGreen,
        tier: 3,
        desc: "Four forests grown into one. Enormous wood, ancient guardians.",
        yield_res: Some((ResourceKind::Wood, 10)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Treant, weight: 3, rate: 0.20 },
            SpawnSpec { enemy: EnemyKind::Wolf, weight: 4, rate: 0.25 },
        ],
        hero_aura: mods! { LifeMax => 15, Regen => 3 },
        enemy_aura: mods! { LifeMax = 0.25, Defense => 8 },
        aura_radius: 1,
        special: Special::CardDraw,
        corrupt: 0,
        flammable: true,
        wet: false,
    };

    d[CardKind::MountainPeak.idx()] = CardDef {
        name: "Mountain Peak",
        glyph: 'A',
        palette: Palette::White,
        tier: 3,
        desc: "Three mountains as one. The sky bites; giants walk.",
        yield_res: Some((ResourceKind::Earth, 8)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::MountainGiant, weight: 2, rate: 0.14 },
            SpawnSpec { enemy: EnemyKind::Golem, weight: 3, rate: 0.18 },
        ],
        hero_aura: mods! { LifeMax => 25, Defense => 4 },
        enemy_aura: mods! { Defense => 12, LifeMax = 0.20 },
        aura_radius: 2,
        special: Special::None,
        corrupt: 0,
        flammable: false,
        wet: false,
    };

    d[CardKind::Oasis.idx()] = CardDef {
        name: "Oasis",
        glyph: 'o',
        palette: Palette::Cyan,
        tier: 2,
        desc: "Water in the sand. Life returns, and so do things that like life.",
        yield_res: Some((ResourceKind::Water, 5)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Scorpion, weight: 4, rate: 0.25 },
            SpawnSpec { enemy: EnemyKind::WaterSpirit, weight: 3, rate: 0.18 },
        ],
        hero_aura: mods! { Regen => 4, ManaRegen => 2 },
        enemy_aura: mods! { Regen => 4 },
        aura_radius: 1,
        special: Special::HealPct(12),
        corrupt: 0,
        flammable: false,
        wet: true,
    };

    d[CardKind::Ruins.idx()] = CardDef {
        name: "Ruins",
        glyph: '#',
        palette: Palette::DarkGrey,
        tier: 2,
        desc: "What is left after fire. Gold in the ash, wraiths in the dark.",
        yield_res: Some((ResourceKind::Gold, 5)),
        spawn: &[
            SpawnSpec { enemy: EnemyKind::Ghost, weight: 5, rate: 0.30 },
            SpawnSpec { enemy: EnemyKind::Bandit, weight: 3, rate: 0.18 },
        ],
        hero_aura: mods! { Attack => 3 },
        enemy_aura: mods! { Attack => 4, Dodge => 8 },
        aura_radius: 1,
        special: Special::SpawnSurge,
        corrupt: 4,
        flammable: false,
        wet: false,
    };

    d
}

fn defs() -> &'static [CardDef] {
    use std::sync::OnceLock;
    static DEFS: OnceLock<Vec<CardDef>> = OnceLock::new();
    DEFS.get_or_init(build)
}

impl CardKind {
    pub fn def(self) -> &'static CardDef {
        &defs()[self.idx()]
    }
}

// ---------------------------------------------------------------------------
// Combos
// ---------------------------------------------------------------------------

/// A connected cluster of `size` cards of `base` becomes `result` (or grants a bonus
/// if there is no upgraded form).
#[derive(Clone, Copy, Debug)]
pub struct ClusterCombo {
    pub id: &'static str,
    pub base: CardKind,
    pub size: usize,
    pub result: Option<CardKind>,
    pub desc: &'static str,
}

pub const CLUSTER_COMBOS: &[ClusterCombo] = &[
    ClusterCombo { id: "peak", base: CardKind::Mountain, size: 3, result: Some(CardKind::MountainPeak), desc: "3 Mountains -> Mountain Peak" },
    ClusterCombo { id: "grove", base: CardKind::Forest, size: 4, result: Some(CardKind::AncientGrove), desc: "4 Forests -> Ancient Grove" },
    ClusterCombo { id: "necro", base: CardKind::BurialGround, size: 3, result: Some(CardKind::Necropolis), desc: "3 Burial Grounds -> Necropolis" },
    ClusterCombo { id: "mills", base: CardKind::LumberMill, size: 2, result: None, desc: "2 Mills: +50% wood from adjacent forests" },
];

#[derive(Clone, Copy, Debug)]
pub enum AdjEffect {
    /// Both tiles gain a level.
    LevelBoth,
    /// Grow a new card on a random empty neighbour.
    Grow(CardKind),
    /// Both tiles gain these modifiers permanently (stored as extra levels' worth).
    Boost(Mods),
    /// Set fire to neighbours.
    IgniteNeighbours,
    /// Put out fire on neighbours.
    DouseNeighbours,
    /// Spread corruption.
    Corrupt(i32),
    /// Gift a resource once per loop.
    Gift(ResourceKind, i32),
}

#[derive(Clone, Copy, Debug)]
pub struct AdjacencyCombo {
    pub a: CardKind,
    pub b: CardKind,
    pub effect: AdjEffect,
    pub desc: &'static str,
}

pub const ADJACENCY: &[AdjacencyCombo] = &[
    AdjacencyCombo { a: CardKind::Meadow, b: CardKind::River, effect: AdjEffect::Grow(CardKind::Swamp), desc: "Meadow + River -> Swamp may grow nearby" },
    AdjacencyCombo { a: CardKind::River, b: CardKind::Mountain, effect: AdjEffect::Grow(CardKind::Glacier), desc: "River + Mountain -> Glacier may grow nearby" },
    AdjacencyCombo { a: CardKind::Mountain, b: CardKind::Mountain, effect: AdjEffect::LevelBoth, desc: "Mountain + Mountain -> both level up" },
    AdjacencyCombo { a: CardKind::Forest, b: CardKind::Meadow, effect: AdjEffect::Grow(CardKind::Thorns), desc: "Forest + Meadow -> Thorn Grove may grow" },
    AdjacencyCombo { a: CardKind::Desert, b: CardKind::River, effect: AdjEffect::Grow(CardKind::Oasis), desc: "Desert + River -> Oasis may grow" },
    AdjacencyCombo { a: CardKind::Volcano, b: CardKind::Mountain, effect: AdjEffect::LevelBoth, desc: "Volcano + Mountain -> both level up" },
    AdjacencyCombo { a: CardKind::Volcano, b: CardKind::River, effect: AdjEffect::Grow(CardKind::LavaField), desc: "Volcano + River -> Lava Field may grow" },
    AdjacencyCombo { a: CardKind::LavaField, b: CardKind::Mountain, effect: AdjEffect::Grow(CardKind::Ruins), desc: "Lava + Mountain -> Ruins may form" },
    AdjacencyCombo { a: CardKind::BurialGround, b: CardKind::BurialGround, effect: AdjEffect::Corrupt(10), desc: "Burial Ground pair spreads corruption" },
    AdjacencyCombo { a: CardKind::Chapel, b: CardKind::BurialGround, effect: AdjEffect::LevelBoth, desc: "Chapel vs Burial Ground: holy tension, both strengthen" },
    AdjacencyCombo { a: CardKind::Farm, b: CardKind::Forest, effect: AdjEffect::Gift(ResourceKind::Wood, 4), desc: "Farm + Forest: surplus wood" },
    AdjacencyCombo { a: CardKind::Town, b: CardKind::BanditCamp, effect: AdjEffect::Gift(ResourceKind::Gold, 8), desc: "Town + Bandit Camp: ransomer's toll" },
    AdjacencyCombo { a: CardKind::Obelisk, b: CardKind::MageTower, effect: AdjEffect::Gift(ResourceKind::Mana, 6), desc: "Obelisk + Tower: mana surge" },
    AdjacencyCombo { a: CardKind::Forest, b: CardKind::Forest, effect: AdjEffect::LevelBoth, desc: "Forest + Forest -> both level up" },
    AdjacencyCombo { a: CardKind::Mansion, b: CardKind::Ruins, effect: AdjEffect::Gift(ResourceKind::Blood, 5), desc: "Mansion + Ruins: blood-soaked treasure" },
];

/// Find every combo that would trigger right now, without applying anything.
/// Used both to resolve at loop end and to preview placement for the player.
pub fn find_clusters(map: &crate::map::Map) -> Vec<(Vec<crate::map::NodeId>, &'static ClusterCombo)> {
    let mut seen = vec![false; map.len()];
    let mut out = Vec::new();
    for start in 0..map.len() {
        if seen[start] || map.node(start as u32).card().is_none() {
            continue;
        }
        let kind = map.node(start as u32).kind().unwrap();
        // Flood fill the connected component of this kind.
        let mut comp = vec![start as u32];
        let mut stack = vec![start as u32];
        seen[start] = true;
        while let Some(cur) = stack.pop() {
            for &n in map.neighbors_of(cur) {
                if !seen[n as usize] && map.node(n).kind() == Some(kind) {
                    seen[n as usize] = true;
                    comp.push(n);
                    stack.push(n);
                }
            }
        }
        for c in CLUSTER_COMBOS {
            if c.base == kind && comp.len() >= c.size {
                out.push((comp.clone(), c));
            }
        }
    }
    out
}

/// One way a tile can sprout somewhere else over time.
#[derive(Clone, Copy, Debug)]
pub struct GrowthRule {
    /// What appears.
    pub to: CardKind,
    /// Chance per loop, evaluated per tile holding `from`.
    pub chance: f32,
    /// If set, the new tile must touch a tile of this kind - swamp needs a river, not
    /// just any damp ground.
    pub needs_neighbor: Option<CardKind>,
}

/// All growth available from one kind, tried in order.
#[derive(Clone, Copy, Debug)]
pub struct GrowthEntry {
    pub from: CardKind,
    pub rules: &'static [GrowthRule],
}

/// The slow half of world-building: clusters are what the player *asks* for, growth is
/// what happens to the map whether they ask or not. Both directions matter, because a
/// map that only ever improves is a map that has stopped being a place.
///
/// The table is deliberately asymmetric - wilderness creeps into civilisation faster
/// than civilisation pushes back into wilderness.
pub const GROWTH: &[GrowthEntry] = &[
    // --- wilderness -----------------------------------------------------
    GrowthEntry { from: CardKind::Forest, rules: &[
        GrowthRule { to: CardKind::Meadow, chance: 0.06, needs_neighbor: None },
        GrowthRule { to: CardKind::Thorns, chance: 0.04, needs_neighbor: Some(CardKind::Meadow) },
    ] },
    GrowthEntry { from: CardKind::Meadow, rules: &[
        GrowthRule { to: CardKind::Forest, chance: 0.05, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Mountain, rules: &[
        GrowthRule { to: CardKind::Desert, chance: 0.03, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Desert, rules: &[
        GrowthRule { to: CardKind::Meadow, chance: 0.02, needs_neighbor: Some(CardKind::River) },
        GrowthRule { to: CardKind::Mountain, chance: 0.02, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::River, rules: &[
        GrowthRule { to: CardKind::Swamp, chance: 0.04, needs_neighbor: Some(CardKind::Forest) },
        GrowthRule { to: CardKind::Oasis, chance: 0.03, needs_neighbor: Some(CardKind::Desert) },
    ] },
    GrowthEntry { from: CardKind::Glacier, rules: &[
        GrowthRule { to: CardKind::River, chance: 0.04, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Thorns, rules: &[
        GrowthRule { to: CardKind::AncientGrove, chance: 0.03, needs_neighbor: Some(CardKind::Forest) },
    ] },
    GrowthEntry { from: CardKind::AncientGrove, rules: &[
        GrowthRule { to: CardKind::Forest, chance: 0.05, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Swamp, rules: &[
        GrowthRule { to: CardKind::BurialGround, chance: 0.05, needs_neighbor: None },
    ] },
    // --- fire and ruin --------------------------------------------------
    GrowthEntry { from: CardKind::Volcano, rules: &[
        GrowthRule { to: CardKind::LavaField, chance: 0.06, needs_neighbor: Some(CardKind::River) },
        GrowthRule { to: CardKind::Mountain, chance: 0.04, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::LavaField, rules: &[
        GrowthRule { to: CardKind::Ruins, chance: 0.05, needs_neighbor: None },
        GrowthRule { to: CardKind::Mountain, chance: 0.04, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Ruins, rules: &[
        GrowthRule { to: CardKind::Obelisk, chance: 0.05, needs_neighbor: None },
        GrowthRule { to: CardKind::Meadow, chance: 0.05, needs_neighbor: None },
    ] },
    // --- the dead -------------------------------------------------------
    GrowthEntry { from: CardKind::BurialGround, rules: &[
        GrowthRule { to: CardKind::Ruins, chance: 0.04, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Necropolis, rules: &[
        GrowthRule { to: CardKind::BurialGround, chance: 0.04, needs_neighbor: None },
    ] },
    // --- civilisation ---------------------------------------------------
    GrowthEntry { from: CardKind::Town, rules: &[
        GrowthRule { to: CardKind::Farm, chance: 0.06, needs_neighbor: Some(CardKind::Meadow) },
        GrowthRule { to: CardKind::BanditCamp, chance: 0.03, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Farm, rules: &[
        GrowthRule { to: CardKind::Town, chance: 0.05, needs_neighbor: None },
        GrowthRule { to: CardKind::Meadow, chance: 0.05, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Road, rules: &[
        GrowthRule { to: CardKind::Town, chance: 0.04, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::LumberMill, rules: &[
        GrowthRule { to: CardKind::Forest, chance: 0.03, needs_neighbor: Some(CardKind::Forest) },
    ] },
    GrowthEntry { from: CardKind::Watchtower, rules: &[
        GrowthRule { to: CardKind::Town, chance: 0.03, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Chapel, rules: &[
        GrowthRule { to: CardKind::Town, chance: 0.04, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::MageTower, rules: &[
        GrowthRule { to: CardKind::Obelisk, chance: 0.04, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Obelisk, rules: &[
        GrowthRule { to: CardKind::MageTower, chance: 0.03, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::Mansion, rules: &[
        GrowthRule { to: CardKind::Ruins, chance: 0.03, needs_neighbor: None },
    ] },
    GrowthEntry { from: CardKind::BanditCamp, rules: &[
        GrowthRule { to: CardKind::Ruins, chance: 0.03, needs_neighbor: None },
    ] },
];

/// The cluster promotion this kind participates in, if any. Returns `None` for kinds
/// with no upgraded form, which is most of them - and that is fine.
pub fn cluster_combo(kind: CardKind) -> Option<&'static ClusterCombo> {
    CLUSTER_COMBOS.iter().find(|c| c.base == kind)
}

pub fn find_adjacency(map: &crate::map::Map) -> Vec<(crate::map::NodeId, crate::map::NodeId, &'static AdjacencyCombo)> {
    let mut out = Vec::new();
    for n in 0..map.len() {
        let ka = match map.node(n as u32).kind() {
            Some(k) => k,
            None => continue,
        };
        for &m in map.neighbors_of(n as u32) {
            if m <= n as u32 {
                continue;
            }
            let kb = match map.node(m).kind() {
                Some(k) => k,
                None => continue,
            };
            for rule in ADJACENCY {
                if (rule.a == ka && rule.b == kb) || (rule.a == kb && rule.b == ka) {
                    out.push((n as u32, m, rule));
                }
            }
        }
    }
    out
}

/// Which combos *would* fire if `kind` were placed on `node`? Powers the placement
/// preview, which is the difference between a guessing game and a strategy game.
pub fn preview(map: &crate::map::Map, node: crate::map::NodeId, kind: CardKind) -> Vec<String> {
    let mut tmp = map.clone();
    tmp.node_mut(node).site = crate::map::Site::Card { kind, level: 1, day: 0 };
    let mut out = Vec::new();
    for (_, c) in find_clusters(&tmp) {
        out.push(c.desc.to_string());
    }
    for (a, b, r) in find_adjacency(&tmp) {
        if a == node || b == node {
            out.push(r.desc.to_string());
        }
    }
    // Same-kind adjacency levels things up.
    for &n in tmp.neighbors_of(node) {
        if tmp.node(n).kind() == Some(kind) {
            out.push(format!("Levels up next to {}", kind.name()));
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Deck and hand
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
pub struct Deck {
    pub hand: Vec<CardKind>,
    pub draw: Vec<CardKind>,
    pub discard: Vec<CardKind>,
    pub max_hand: usize,
    pub seen: Vec<(CardKind, u32)>,
}

impl Deck {
    pub fn new() -> Self {
        Deck {
            hand: Vec::new(),
            draw: Vec::new(),
            discard: Vec::new(),
            max_hand: 5,
            seen: Vec::new(),
        }
    }

    pub fn gain(&mut self, k: CardKind) {
        if let Some(e) = self.seen.iter_mut().find(|(c, _)| *c == k) {
            e.1 += 1;
        } else {
            self.seen.push((k, 1));
        }
        self.draw.push(k);
    }

    pub fn gain_many(&mut self, ks: &[CardKind]) {
        for k in ks {
            self.gain(*k);
        }
    }

    /// Draw until the hand holds `limit` cards. Returns how many were drawn.
    pub fn draw_to(&mut self, limit: usize, rng: &mut Rng) -> usize {
        let saved = self.max_hand;
        self.max_hand = limit;
        let n = self.refill(rng);
        self.max_hand = saved;
        n
    }

    /// Draw up to the hand limit at the start of a loop.
    pub fn refill(&mut self, rng: &mut Rng) -> usize {
        let mut drawn = 0;
        while self.hand.len() < self.max_hand {
            if self.draw.is_empty() {
                if self.discard.is_empty() {
                    break;
                }
                let mut d = std::mem::take(&mut self.discard);
                rng.shuffle(&mut d);
                self.draw = d;
            }
            match self.draw.pop() {
                Some(k) => {
                    self.hand.push(k);
                    drawn += 1;
                }
                None => break,
            }
        }
        drawn
    }

    pub fn take(&mut self, i: usize) -> Option<CardKind> {
        if i < self.hand.len() {
            Some(self.hand.remove(i))
        } else {
            None
        }
    }

    pub fn discard_all(&mut self) {
        self.discard.append(&mut self.hand);
    }

    pub fn is_empty(&self) -> bool {
        self.hand.is_empty()
    }
}

impl Default for Deck {
    fn default() -> Self {
        Deck::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn def_table_matches_enum() {
        for (i, k) in CardKind::ALL.iter().enumerate() {
            assert_eq!(k.idx(), i, "CardKind::ALL must be in declaration order");
            assert!(!k.def().name.is_empty());
        }
    }

    #[test]
    fn deck_refills_and_recycles() {
        let mut r = Rng::new(5);
        let mut d = Deck::new();
        d.gain_many(&[CardKind::Meadow, CardKind::Forest, CardKind::Mountain]);
        let n = d.refill(&mut r);
        assert_eq!(n, 3);
        d.discard_all();
        assert_eq!(d.refill(&mut r), 3);
    }

    #[test]
    fn clusters_detect_on_graph() {
        let mut r = Rng::new(2);
        let mut m = crate::map::Map::generate(12, 0, &mut r);
        // Force three adjacent mountains on the ring.
        for i in 1..=3 {
            m.node_mut(i).site = crate::map::Site::Card { kind: CardKind::Mountain, level: 1, day: 0 };
        }
        let c = find_clusters(&m);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].1.id, "peak");
    }
}
