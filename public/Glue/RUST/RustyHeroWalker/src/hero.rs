#![allow(dead_code)]
//! The hero: class, abilities, levels, boons, equipment and inventory.

use crate::items::{Item, Slot};
use crate::rng::Rng;
use crate::stats::{apply_mods, Mods, StatKey, Statuses, Stats};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum HeroClass {
    Warrior,
    Necromancer,
    Rogue,
}

impl HeroClass {
    pub const ALL: [HeroClass; 3] = [HeroClass::Warrior, HeroClass::Necromancer, HeroClass::Rogue];

    pub fn name(self) -> &'static str {
        match self {
            HeroClass::Warrior => "Warrior",
            HeroClass::Necromancer => "Necromancer",
            HeroClass::Rogue => "Rogue",
        }
    }

    pub fn glyph(self) -> char {
        match self {
            HeroClass::Warrior => '@',
            HeroClass::Necromancer => '@',
            HeroClass::Rogue => '@',
        }
    }

    pub fn desc(self) -> &'static str {
        match self {
            HeroClass::Warrior => "Block, armour and stubbornness. Forgiving of bad placement.",
            HeroClass::Necromancer => "Spends mana to raise minions. Fragile, but never fights alone.",
            HeroClass::Rogue => "Trades equipment for trophies; better trophies mean better gear at the campfire.",
        }
    }

    fn base_stats(self) -> Stats {
        let mut s = Stats::new();
        match self {
            HeroClass::Warrior => {
                s.set(StatKey::Attack, 11);
                s.set(StatKey::Defense, 6);
                s.set(StatKey::Armor, 3);
                s.set(StatKey::Block, 12);
                s.set(StatKey::LifeMax, 70);
                s.set(StatKey::Life, 70);
                s.set(StatKey::Regen, 1);
                s.set(StatKey::Str, 6);
                s.set(StatKey::Speed, 100);
            }
            HeroClass::Necromancer => {
                s.set(StatKey::Attack, 7);
                s.set(StatKey::Int, 14);
                s.set(StatKey::Mana, 60);
                s.set(StatKey::ManaMax, 60);
                s.set(StatKey::ManaRegen, 2);
                s.set(StatKey::LifeMax, 48);
                s.set(StatKey::Life, 48);
                s.set(StatKey::Dodge, 8);
                s.set(StatKey::MagicRes, 20);
                s.set(StatKey::Speed, 100);
            }
            HeroClass::Rogue => {
                s.set(StatKey::Attack, 9);
                s.set(StatKey::Crit, 20);
                s.set(StatKey::CritMult, 40);
                s.set(StatKey::Dodge, 18);
                s.set(StatKey::Haste, 15);
                s.set(StatKey::LifeMax, 55);
                s.set(StatKey::Life, 55);
                s.set(StatKey::Speed, 125);
                s.set(StatKey::Agi, 8);
            }
        }
        s
    }

    fn abilities(self) -> Vec<AbilityDef> {
        let a = |name: &'static str, glyph: char, cd: f32, cost: i32, desc: &'static str, effect: AbilityEffect| AbilityDef {
            name,
            glyph,
            cd,
            cost,
            desc,
            effect,
        };
        match self {
            HeroClass::Warrior => vec![
                a("Shield Bash", '!', 6.0, 8, "Stun the target for 1.5s and deal 120% damage.", AbilityEffect::ShieldBash { dmg: 1.2, stun: 1.5 }),
                a("Whirlwind", '*', 9.0, 14, "Hit every enemy within one node for 90% damage.", AbilityEffect::Whirlwind { dmg: 0.9 }),
                a("Second Wind", '+', 20.0, 10, "Heal 25% and gain a shield for 20% max life.", AbilityEffect::SecondWind { heal: 0.25, shield: 0.2 }),
                a("War Banner", '^', 12.0, 6, "Raise a banner: +6 attack, +4 defence and +20% haste for 6s.", AbilityEffect::Banner { attack: 6, defense: 4, haste: 20, dur: 6.0 }),
            ],
            HeroClass::Necromancer => vec![
                a("Raise Dead", '&', 10.0, 18, "Summon two skeletons to fight for you.", AbilityEffect::SummonSkeletons { count: 2, life: 1.0 }),
                a("Bone Spear", '^', 4.0, 10, "Hurl a spear for 180% magic damage at range.", AbilityEffect::BoneSpear { dmg: 1.8 }),
                a("Life Drain", '%', 8.0, 16, "Deal 140% magic damage and heal for half.", AbilityEffect::LifeDrain { dmg: 1.4, heal: 0.5 }),
                a("Corpse Blast", '#', 14.0, 20, "Detonate nearby corpses and burning ground for heavy area damage.", AbilityEffect::CorpseBlast { dmg: 2.2 }),
            ],
            HeroClass::Rogue => vec![
                a("Smoke Bomb", ';', 14.0, 10, "Gain 60% dodge for 3s and slip out of enemy focus.", AbilityEffect::SmokeBomb { dodge: 60, dur: 3.0 }),
                a("Poison Blade", '~', 6.0, 8, "Coat your blade: your next 3 hits stack Poison.", AbilityEffect::PoisonBlade { stacks: 3 }),
                a("Backstab", '/', 8.0, 12, "Circle for an opening: +100 crit for 5s.", AbilityEffect::Backstab { crit: 100, dur: 5.0 }),
                a("Caltrops", ',', 10.0, 10, "Drop a trap on your tile: roots and poisons whatever walks over it.", AbilityEffect::Trap { dmg: 1.0, root: 1.5 }),
            ],
        }
    }

    /// XP curve: gently exponential, so late loops still matter.
    pub fn xp_curve(self, level: u32) -> i32 {
        let base = match self {
            HeroClass::Warrior => 22,
            HeroClass::Necromancer => 20,
            HeroClass::Rogue => 20,
        };
        (base as f32 * (level as f32).powf(1.28)).round() as i32
    }
}

#[derive(Clone, Copy, Debug)]
pub struct AbilityDef {
    pub name: &'static str,
    pub glyph: char,
    pub cd: f32,
    pub cost: i32,
    pub desc: &'static str,
    pub effect: AbilityEffect,
}

#[derive(Clone, Copy, Debug)]
pub enum AbilityEffect {
    ShieldBash { dmg: f32, stun: f32 },
    Whirlwind { dmg: f32 },
    SecondWind { heal: f32, shield: f32 },
    /// A war banner: flat attack/defence/haste burst for a few seconds.
    Banner { attack: i32, defense: i32, haste: i32, dur: f32 },
    /// Raise minions that fight for you.
    SummonSkeletons { count: i32, life: f32 },
    BoneSpear { dmg: f32 },
    LifeDrain { dmg: f32, heal: f32 },
    CorpseBlast { dmg: f32 },
    SmokeBomb { dodge: i32, dur: f32 },
    PoisonBlade { stacks: i32 },
    Backstab { crit: i32, dur: f32 },
    Trap { dmg: f32, root: f32 },
}

/// Permanent upgrades offered on level up. Each is a small bag of stats plus, for a few,
/// a counter the world reads (card draw, potion generation, resource yield).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Boon {
    Might,
    Stoneskin,
    Vitality,
    Swiftness,
    Precision,
    Arcane,
    Bloodletting,
    ThickBlood,
    Gluttony,
    Hoarder,
    TrophyHunter,
    NightOwl,
}

impl Boon {
    pub const ALL: [Boon; 12] = [
        Boon::Might,
        Boon::Stoneskin,
        Boon::Vitality,
        Boon::Swiftness,
        Boon::Precision,
        Boon::Arcane,
        Boon::Bloodletting,
        Boon::ThickBlood,
        Boon::Gluttony,
        Boon::Hoarder,
        Boon::TrophyHunter,
        Boon::NightOwl,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Boon::Might => "Might",
            Boon::Stoneskin => "Stoneskin",
            Boon::Vitality => "Vitality",
            Boon::Swiftness => "Swiftness",
            Boon::Precision => "Precision",
            Boon::Arcane => "Arcane Study",
            Boon::Bloodletting => "Bloodletting",
            Boon::ThickBlood => "Thick Blood",
            Boon::Gluttony => "Gluttony",
            Boon::Hoarder => "Hoarder",
            Boon::TrophyHunter => "Trophy Hunter",
            Boon::NightOwl => "Night Owl",
        }
    }

    pub fn desc(self) -> &'static str {
        match self {
            Boon::Might => "+12% attack, +4 strength",
            Boon::Stoneskin => "+4 defence, +3 armour, +5% block",
            Boon::Vitality => "+18 max life, +1 regen",
            Boon::Swiftness => "+8% haste, +10% speed",
            Boon::Precision => "+8% crit, +6% accuracy",
            Boon::Arcane => "+15 mana, +1 mana regen, +10% magic damage",
            Boon::Bloodletting => "+6% lifesteal",
            Boon::ThickBlood => "+20% fire, cold and poison resistance",
            Boon::Gluttony => "Potions heal 30% more and are brewed twice as fast",
            Boon::Hoarder => "+20% resources from every source",
            Boon::TrophyHunter => "Trophies are worth 50% more (Rogue)",
            Boon::NightOwl => "+1 card drawn each loop, +10% card drop chance",
        }
    }

    pub fn mods(self) -> Mods {
        let mut m = Mods::new();
        match self {
            Boon::Might => {
                m.mul(StatKey::Attack, 0.12);
                m.add(StatKey::Str, 4);
            }
            Boon::Stoneskin => {
                m.add(StatKey::Defense, 4);
                m.add(StatKey::Armor, 3);
                m.add(StatKey::Block, 5);
            }
            Boon::Vitality => {
                m.add(StatKey::LifeMax, 18);
                m.add(StatKey::Regen, 1);
            }
            Boon::Swiftness => {
                m.mul(StatKey::Haste, 0.08);
                m.mul(StatKey::Speed, 0.10);
            }
            Boon::Precision => {
                m.add(StatKey::Crit, 8);
                m.add(StatKey::Accuracy, 6);
            }
            Boon::Arcane => {
                m.add(StatKey::Mana, 15);
                m.add(StatKey::ManaMax, 15);
                m.add(StatKey::ManaRegen, 1);
                m.mul(StatKey::Int, 0.10);
            }
            Boon::Bloodletting => m.add(StatKey::Lifesteal, 6),
            Boon::ThickBlood => {
                m.add(StatKey::FireRes, 20);
                m.add(StatKey::ColdRes, 20);
                m.add(StatKey::PoisonRes, 20);
            }
            Boon::Gluttony | Boon::Hoarder | Boon::TrophyHunter | Boon::NightOwl => {}
        }
        m
    }
}

/// Final Fantasy XII-style Gambit trigger condition for auto-cast abilities and potions.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum GambitCond {
    Always,
    HpBelow70,
    HpBelow45,
    EnemiesAtLeast2,
    VsEliteOrBoss,
    EnemyHpBelow40,
    ManaAbove50,
    Disabled,
}

impl GambitCond {
    pub const ALL: [GambitCond; 8] = [
        GambitCond::Always,
        GambitCond::HpBelow70,
        GambitCond::HpBelow45,
        GambitCond::EnemiesAtLeast2,
        GambitCond::VsEliteOrBoss,
        GambitCond::EnemyHpBelow40,
        GambitCond::ManaAbove50,
        GambitCond::Disabled,
    ];

    pub fn label(self) -> &'static str {
        match self {
            GambitCond::Always => "Always (on CD)",
            GambitCond::HpBelow70 => "Hero HP < 70%",
            GambitCond::HpBelow45 => "Hero HP < 45%",
            GambitCond::EnemiesAtLeast2 => "Enemies >= 2",
            GambitCond::VsEliteOrBoss => "Vs Elite / Boss",
            GambitCond::EnemyHpBelow40 => "Enemy HP < 40%",
            GambitCond::ManaAbove50 => "Mana >= 50%",
            GambitCond::Disabled => "Disabled",
        }
    }

    pub fn next(self) -> Self {
        let idx = Self::ALL.iter().position(|&c| c == self).unwrap_or(0);
        Self::ALL[(idx + 1) % Self::ALL.len()]
    }

    pub fn default_for(effect: AbilityEffect) -> Self {
        match effect {
            AbilityEffect::SecondWind { .. } | AbilityEffect::LifeDrain { .. } => GambitCond::HpBelow45,
            AbilityEffect::Whirlwind { .. } | AbilityEffect::CorpseBlast { .. } | AbilityEffect::Trap { .. } => {
                GambitCond::EnemiesAtLeast2
            }
            AbilityEffect::SmokeBomb { .. } => GambitCond::HpBelow70,
            AbilityEffect::Backstab { .. } => GambitCond::EnemyHpBelow40,
            AbilityEffect::Banner { .. } => GambitCond::VsEliteOrBoss,
            _ => GambitCond::Always,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Hero {
    pub class: HeroClass,
    pub level: u32,
    pub xp: i32,
    /// Class base + level growth + boons. Everything else is layered on top at read time.
    pub core: Stats,
    pub permanent: Mods,
    /// Permanent camp building and prestige stat modifiers synced by `World`.
    pub base_mods: Mods,
    /// Short-lived buffs (banners, smoke bombs). Cleared wholesale when `temp_timer` runs out.
    pub temporary: Mods,
    /// Seconds left on `temporary`; 0.0 means nothing is ticking down.
    pub temp_timer: f32,
    pub statuses: Statuses,
    pub shield: i32,
    pub equipment: [Option<Item>; 8],
    pub inventory: Vec<Item>,
    pub inventory_cap: usize,
    pub potions: i32,
    pub potion_max: i32,
    pub potion_gambit: GambitCond,
    pub trophies: i32,
    pub abilities: Vec<AbilityState>,
    pub boon_counts: [u32; 12],
    // Movement along the map graph.
    pub node: u32,
    pub next: Option<u32>,
    pub t: f32,
    pub atk_cd: f32,
    /// Preferred direction around the loop at junctions: +1 or -1.
    pub dir_pref: i32,
    pub kills: u32,
    pub loops_survived: u32,
    pub deaths: u32,
}

#[derive(Clone, Debug)]
pub struct AbilityState {
    pub def: AbilityDef,
    /// Seconds of cooldown left; 0.0 means ready.
    pub cd: f32,
    /// Charges for abilities like Poison Blade that stack uses rather than timing.
    pub charges: i32,
    /// Configurable Gambit auto-cast condition.
    pub gambit: GambitCond,
}

impl Hero {
    pub fn new(class: HeroClass) -> Hero {
        Hero {
            class,
            level: 1,
            xp: 0,
            core: class.base_stats(),
            permanent: Mods::new(),
            base_mods: Mods::new(),
            temporary: Mods::new(),
            temp_timer: 0.0,
            statuses: Statuses::default(),
            shield: 0,
            // `Item` holds a `String`, so it is not `Copy` and `[None; 8]` is out.
            equipment: std::array::from_fn(|_| None),
            inventory: Vec::new(),
            inventory_cap: 10,
            potions: 2,
            potion_max: 3,
            potion_gambit: GambitCond::HpBelow45,
            trophies: 0,
            abilities: class
                .abilities()
                .into_iter()
                .map(|d| AbilityState {
                    gambit: GambitCond::default_for(d.effect),
                    def: d,
                    cd: 0.0,
                    charges: 0,
                })
                .collect(),
            boon_counts: [0; 12],
            node: 0,
            next: None,
            t: 0.0,
            atk_cd: 0.0,
            dir_pref: 1,
            kills: 0,
            loops_survived: 0,
            deaths: 0,
            }
    }

    pub fn xp_next(&self) -> i32 {
        self.class.xp_curve(self.level)
    }

    pub fn cycle_gambit(&mut self, idx: usize) {
        if let Some(ab) = self.abilities.get_mut(idx) {
            ab.gambit = ab.gambit.next();
        }
    }

    pub fn move_gambit(&mut self, idx: usize, up: bool) {
        if up && idx > 0 && idx < self.abilities.len() {
            self.abilities.swap(idx, idx - 1);
        } else if !up && idx + 1 < self.abilities.len() {
            self.abilities.swap(idx, idx + 1);
        }
    }

    pub fn cycle_potion_gambit(&mut self) {
        self.potion_gambit = self.potion_gambit.next();
    }

    /// Returns the number of levels gained.
    pub fn add_xp(&mut self, amount: i32) -> u32 {
        self.xp += amount.max(0);
        let mut gained = 0;
        while self.xp >= self.xp_next() && gained < 50 {
            self.xp -= self.xp_next();
            self.level += 1;
            gained += 1;
            // Class growth.
            match self.class {
                HeroClass::Warrior => {
                    self.core.add(StatKey::Attack, 1);
                    self.core.add(StatKey::Defense, 1);
                    self.core.add(StatKey::LifeMax, 6);
                    if self.level % 3 == 0 {
                        self.core.add(StatKey::Str, 1);
                    }
                }
                HeroClass::Necromancer => {
                    self.core.add(StatKey::Int, 1);
                    self.core.add(StatKey::ManaMax, 6);
                    self.core.add(StatKey::LifeMax, 4);
                    if self.level % 3 == 0 {
                        self.core.add(StatKey::Attack, 1);
                    }
                }
                HeroClass::Rogue => {
                    self.core.add(StatKey::Attack, 1);
                    self.core.add(StatKey::Agi, 1);
                    self.core.add(StatKey::LifeMax, 4);
                    if self.level % 3 == 0 {
                        self.core.add(StatKey::Crit, 2);
                    }
                }
            }
            self.core.set(StatKey::Life, self.core.get(StatKey::LifeMax));
        }
        gained
    }

    pub fn take_boon(&mut self, b: Boon) {
        let i = b as usize;
        self.boon_counts[i] += 1;
        self.permanent.merge(&b.mods());
        match b {
            Boon::Gluttony => self.potion_max += 1,
            _ => {}
        }
    }

    /// Every boon taken, repeats included - what the boon roller excludes.
    pub fn boons_taken(&self) -> Vec<Boon> {
        let mut out = Vec::new();
        for (i, &c) in self.boon_counts.iter().enumerate() {
            for _ in 0..c {
                if let Some(b) = Boon::ALL.get(i) {
                    out.push(*b);
                }
            }
        }
        out
    }

    /// Merge a short-lived buff bag and start (or extend) its timer.
    pub fn grant_temporary(&mut self, m: &Mods, dur: f32) {
        self.temporary.merge(m);
        self.temp_timer = self.temp_timer.max(dur);
    }

    /// Count down the temporary buff bag; when it empties, so does everything in it.
    pub fn tick_temporary(&mut self, dt: f32) {
        if self.temp_timer <= 0.0 {
            return;
        }
        self.temp_timer -= dt;
        if self.temp_timer <= 0.0 {
            self.temp_timer = 0.0;
            self.temporary = Mods::new();
        }
    }

    pub fn boon_count(&self, b: Boon) -> u32 {
        self.boon_counts[b as usize]
    }

    /// Full stat block: core + permanent + base/prestige + temporary + equipment + statuses.
    pub fn stats(&self) -> Stats {
        let mut m = self.permanent.clone();
        m.merge(&self.base_mods);
        m.merge(&self.temporary);
        for slot in self.equipment.iter().flatten() {
            m.merge(&slot.mods);
        }
        m.merge(&self.statuses.mods());
        let mut s = apply_mods(&self.core, &m);
        s.clamp_all();
        s
    }

    /// Equipment bonus alone - used for UI and for building effects that scale with gear.
    pub fn equipment_mods(&self) -> Mods {
        let mut m = Mods::new();
        for slot in self.equipment.iter().flatten() {
            m.merge(&slot.mods);
        }
        m
    }

    pub fn item_in(&self, slot: Slot) -> Option<&Item> {
        self.equipment[slot as usize].as_ref()
    }

    /// Equip an item, returning whatever it replaced (if anything).
    pub fn equip(&mut self, item: Item) -> Option<Item> {
        let i = item.slot as usize;
        let old = self.equipment[i].take();
        self.equipment[i] = Some(item);
        old
    }

    /// Add to the inventory, evicting the weakest item when full.
    /// Returns the item that was discarded, if any.
    pub fn stash(&mut self, item: Item) -> Option<Item> {
        if self.inventory.len() < self.inventory_cap {
            self.inventory.push(item);
            return None;
        }
        // Evict the worst thing we are carrying, or the incoming item if it is worse.
        let worst = self
            .inventory
            .iter()
            .enumerate()
            .min_by_key(|(_, it)| it.score())
            .map(|(i, _)| i);
        match worst {
            Some(i) if self.inventory[i].score() < item.score() => {
                let dropped = self.inventory.remove(i);
                self.inventory.push(item);
                Some(dropped)
            }
            _ => Some(item),
        }
    }

    pub fn best_equipped_score(&self) -> i32 {
        self.equipment.iter().flatten().map(|i| i.score()).sum()
    }

    pub fn alive(&self) -> bool {
        self.stats().get(StatKey::Life) > 0
    }

    /// Life left as a fraction. Anything that has to decide *now is the time to go home*
    /// asks this rather than reading a raw stat and guessing at the maximum.
    pub fn life_frac(&self) -> f32 {
        self.stats().life_frac()
    }
}

/// A trap laid by the Rogue's Caltrops, or a corpse the Necromancer can detonate.
#[derive(Clone, Debug)]
pub struct Hazard {
    pub node: u32,
    pub kind: HazardKind,
    pub life: f32,
    pub power: f32,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum HazardKind {
    Trap,
    Corpse,
    Fire,
    Web,
}

impl HazardKind {
    pub fn glyph(self) -> char {
        match self {
            HazardKind::Trap => 'v',
            HazardKind::Corpse => 'c',
            HazardKind::Fire => '~',
            HazardKind::Web => 'x',
        }
    }
}

/// Roll three level-up boons, weighted so the hero's class stays coherent.
pub fn roll_boons(rng: &mut Rng, class: HeroClass, taken: &[Boon]) -> Vec<Boon> {
    let mut pool: Vec<(Boon, i32)> = Vec::new();
    for b in Boon::ALL {
        let mut w = 10;
        // Class affinity.
        w += match (class, b) {
            (HeroClass::Warrior, Boon::Stoneskin) | (HeroClass::Warrior, Boon::Might) => 8,
            (HeroClass::Warrior, Boon::Vitality) => 4,
            (HeroClass::Necromancer, Boon::Arcane) => 10,
            (HeroClass::Necromancer, Boon::Bloodletting) => 4,
            (HeroClass::Rogue, Boon::Precision) | (HeroClass::Rogue, Boon::Swiftness) => 8,
            (HeroClass::Rogue, Boon::TrophyHunter) => 6,
            _ => 0,
        };
        // Already-taken boons stack but get less likely.
        if taken.contains(&b) {
            w = (w / 3).max(1);
        }
        pool.push((b, w));
    }
    let mut out = Vec::new();
    for _ in 0..3 {
        if pool.is_empty() {
            break;
        }
        let weights: Vec<i32> = pool.iter().map(|(_, w)| *w).collect();
        let i = rng.weighted_index(&weights);
        out.push(pool.remove(i).0);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classes_have_distinct_stats() {
        let w = HeroClass::Warrior.base_stats();
        let n = HeroClass::Necromancer.base_stats();
        let r = HeroClass::Rogue.base_stats();
        assert!(w.get(StatKey::Defense) > n.get(StatKey::Defense));
        assert!(n.get(StatKey::Mana) > 0);
        assert!(r.get(StatKey::Crit) > w.get(StatKey::Crit));
    }

    #[test]
    fn leveling_works() {
        let mut h = Hero::new(HeroClass::Warrior);
        assert_eq!(h.add_xp(1000), h.level - 1);
        assert!(h.stats().get(StatKey::LifeMax) > 70);
    }

    #[test]
    fn inventory_evicts_weakest() {
        let mut h = Hero::new(HeroClass::Warrior);
        h.inventory_cap = 2;
        let a = Item {
            name: "a".into(),
            slot: Slot::Ring,
            rarity: crate::items::Rarity::Common,
            level: 1,
            mods: Mods::new(),
            score: 1,
            crafted: false,
        };
        let b = a.clone();
        let c = Item {
            score: 50,
            ..a.clone()
        };
        assert!(h.stash(a).is_none());
        assert!(h.stash(b).is_none());
        let dropped = h.stash(c);
        assert!(dropped.is_some());
        assert_eq!(h.inventory.len(), 2);
    }

    #[test]
    fn boons_roll_three() {
        let mut rng = Rng::new(3);
        let b = roll_boons(&mut rng, HeroClass::Rogue, &[]);
        assert_eq!(b.len(), 3);
    }
}
