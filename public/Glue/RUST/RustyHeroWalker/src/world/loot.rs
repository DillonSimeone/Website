//! What a corpse leaves behind.
//!
//! Drops are deliberately boring to look at and interesting to tune: every number here
//! is a dial, and the rogue's trophy economy is the one place the game stops handing out
//! gear and starts making the player spend.

use crate::cards::CardKind;
use crate::enemies::{EnemyKind, Trait};
use crate::hero::HeroClass;
use crate::items::Item;
use crate::palette::Palette;
use crate::res::ResourceKind;
use crate::world::World;

impl World {
    /// Called by combat once an enemy is confirmed dead.
    pub fn loot_from_kill(&mut self, kind: EnemyKind, elite: bool, node: u32) {
        let def = kind.def();
        let scale = 1.0 + self.day as f32 * 0.10;

        // Every enemy drops at least a scrap of base material so kills always feed camp growth.
        let base_res = if self.rng_loot.chance(50) {
            ResourceKind::Earth
        } else {
            ResourceKind::Wood
        };
        let base_amt = ((1.0 + self.day as f32 * 0.25) * if elite { 2.0 } else { 1.0 }).round() as i32;
        self.pool.add(base_res, base_amt);
        self.battle.resources.add(base_res, base_amt);

        // Flat resource bonus, scaled by how deep into the run we are.
        if let Some((res, amount)) = def.bonus {
            let mut amt = (amount as f32 * scale).max(1.0) as i32;
            if elite {
                amt *= 2;
            }
            self.pool.add(res, amt);
            self.battle.resources.add(res, amt);
        }

        // The rogue does not pick up gear; it picks up parts.
        if self.hero.class == HeroClass::Rogue {
            let t = if elite { 3 } else { 1 };
            self.hero.trophies += t;
            self.battle.resources.add(ResourceKind::Trophies, t);
        }

        // Equipment.
        let mut item_chance = def.item_chance;
        if elite {
            item_chance += 30;
        }
        // Killing things makes you luckier at finding things, up to a cap.
        let luck = 1.0 + (self.run.kills as f32 * 0.002).min(1.5) + if elite { 1.0 } else { 0.0 };
        if item_chance > 0 && self.rng_loot.chance(item_chance.min(90)) {
            let item = crate::items::generate(&mut self.rng_loot, self.day.max(1), luck, None);
            self.take_item(item);
        }

        // Cards. Elite and card-dropping enemies are the main source.
        let dropper = def.traits.contains(&Trait::CardDropper);
        let mut card_chance = if dropper { 55 } else { 7 };
        if elite {
            card_chance += 30;
        }
        if self.rng_loot.chance(card_chance.min(95)) {
            let k = self.roll_card_drop();
            self.deck.gain(k);
            self.battle.cards.push(k.name().to_string());
            self.log(
                format!("{} drops a {} card.", def.name, k.name()),
                Palette::Cyan,
            );
        }

        let _ = node;
    }

    /// Weighted card drop. Upgraded forms (Mountain Peak and friends) never drop; they
    /// have to be earned through placement.
    pub fn roll_card_drop(&mut self) -> CardKind {
        let mut weights: Vec<(CardKind, i32)> = Vec::new();
        for k in CardKind::ALL {
            let d = k.def();
            if d.tier == 0 || d.tier >= 4 {
                continue;
            }
            let w = match d.tier {
                1 => 100,
                2 => 45,
                _ => 14,
            };
            weights.push((k, w));
        }
        let total: i32 = weights.iter().map(|(_, w)| w).sum();
        let mut roll = self.rng_loot.urange(0, total.max(1) as usize) as i32;
        for (k, w) in weights {
            roll -= w;
            if roll <= 0 {
                return k;
            }
        }
        CardKind::Meadow
    }

    /// Auto-equip into empty slots; otherwise place into the visible Loot Bag so the
    /// player can compare stats, equip, or salvage intentionally.
    pub fn take_item(&mut self, item: Item) {
        self.run.items_found += 1;
        let name = item.display();
        if self.hero.item_in(item.slot).is_none() {
            let _ = self.hero.equip(item);
            self.battle.items.push(name.clone());
            self.log(format!("Equipped {}.", name), Palette::Green);
        } else if let Some(dropped) = self.hero.stash(item) {
            self.battle.items.push(name);
            self.log(
                format!("Bag full - dropped {}.", dropped.display()),
                Palette::DarkGrey,
            );
        } else {
            self.battle.items.push(name.clone());
            self.log(format!("Looted {} into bag.", name), Palette::Cyan);
        }
    }

    /// Manually equip an item from carried inventory, swapping the old item back into the bag.
    pub fn equip_carried(&mut self, inv_idx: usize) -> bool {
        if inv_idx >= self.hero.inventory.len() {
            return false;
        }
        let item = self.hero.inventory.remove(inv_idx);
        let name = item.display();
        if let Some(old) = self.hero.equip(item) {
            self.hero.inventory.insert(inv_idx.min(self.hero.inventory.len()), old);
        }
        self.log(format!("Equipped {}.", name), Palette::LightGreen);
        true
    }

    /// Salvage a carried item into Earth, Gold, and Mana scaled by rarity and level.
    pub fn salvage_carried(&mut self, inv_idx: usize) -> bool {
        if inv_idx >= self.hero.inventory.len() {
            return false;
        }
        let item = self.hero.inventory.remove(inv_idx);
        let r_mult = (item.rarity as i32 + 1) * 2;
        let earth = (2 + item.level as i32) * r_mult;
        let gold = (1 + item.level as i32 / 2) * r_mult;
        self.bank.add(ResourceKind::Earth, earth);
        self.bank.add(ResourceKind::Gold, gold);
        if r_mult >= 4 {
            self.bank.add(ResourceKind::Mana, r_mult);
        }
        self.log(
            format!("Salvaged {} (+{}E +{}G).", item.name, earth, gold),
            Palette::Yellow,
        );
        true
    }
}
