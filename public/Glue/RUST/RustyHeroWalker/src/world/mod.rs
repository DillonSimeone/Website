#![allow(dead_code)]
//! The world: state, phases, and the tick.
//!
//! Everything else in the game is a system that reads or writes a `World` once per tick.
//! The simulation is deterministic given a seed and a fixed timestep, which means a run
//! can be replayed, compared, or balanced in bulk.

pub mod combat;
pub mod loot;
pub mod spawn;
pub mod synergy;
pub mod terrain;

use crate::base::{Base, BasePerks, BuildingKey, RitualKey};
use crate::cards::Deck;
use crate::enemies::{EnemyKind, Scaling};
use crate::hero::{Boon, Hero, HeroClass, Hazard, HazardKind};
use crate::map::Map;
use crate::palette::Palette;
use crate::res::{ResourceKind, Resources};
use crate::rng::Rng;
use crate::stats::{DamageKind, Mods, StatKey, StatusKind, Statuses, Stats};

pub const TICK_RATE: f32 = 20.0;
pub const DT: f32 = 1.0 / TICK_RATE;
/// Nodes per second at 100% speed.
pub const BASE_SPEED: f32 = 1.20;

#[derive(Clone, Debug)]
pub struct Enemy {
    pub kind: EnemyKind,
    pub name: String,
    /// Stats after day scaling, before terrain/aura bonuses.
    pub scaled: Stats,
    /// Persistent bonuses: boss phases, elite rolls, ritual-like effects.
    pub bonus: Mods,
    /// Transient bonuses, rebuilt every tick from terrain and nearby leaders.
    pub aura: Mods,
    pub statuses: Statuses,
    pub shield: i32,
    pub node: u32,
    pub next: Option<u32>,
    pub t: f32,
    pub home: u32,
    pub elite: bool,
    pub champion: bool,
    pub xp: i32,
    pub atk_cd: f32,
    pub spawn_cd: f32,
    pub ally: bool,
    pub alive: bool,
    pub scaling: Scaling,
    /// Boss phase counter; increments at each 25% health.
    pub phase: u32,
    /// Generations of summons allowed, stops runaway recursion.
    pub generation: u32,
}

impl Enemy {
    pub fn new(kind: EnemyKind, node: u32, scaling: Scaling, generation: u32) -> Enemy {
        let def = kind.def();
        let mut scaled = def.base.clone();
        let m = scaling.stat_mult();
        let lm = scaling.life_mult() * 1.15;
        for k in StatKey::ALL {
            let v = scaled.get(k) as f32;
            let mult = if matches!(k, StatKey::Life | StatKey::LifeMax) {
                lm
            } else {
                m
            };
            scaled.set(k, (v * mult).round() as i32);
        }
        let hp = scaled.get(StatKey::LifeMax);
        scaled.set(StatKey::Life, hp);
        Enemy {
            kind,
            name: format!("{} {}{}", scaling.name(), def.name, if generation > 0 { format!(" (g{})", generation) } else { String::new() }),
            scaled,
            bonus: Mods::new(),
            aura: Mods::new(),
            statuses: Statuses::new(),
            shield: 0,
            node,
            next: None,
            t: 0.0,
            home: node,
            elite: scaling.elite,
            champion: scaling.champion,
            xp: (def.xp as f32 * scaling.xp_mult()).round() as i32,
            atk_cd: 0.0,
            spawn_cd: 2.0,
            ally: false,
            alive: true,
            scaling,
            phase: 0,
            generation,
        }
    }

    /// Final stats = scaled base + persistent bonus + transient aura + statuses.
    pub fn stats(&self) -> Stats {
        let mut m = self.bonus.clone();
        m.merge(&self.aura);
        let mut s = crate::stats::apply_mods(&self.scaled, &m);
        s.merge_statuses(&self.statuses);
        s.clamp_all();
        s
    }

    pub fn life_frac(&self) -> f32 {
        let s = self.stats();
        let max = s.get(StatKey::LifeMax).max(1);
        (s.get(StatKey::Life) as f32 / max as f32).clamp(0.0, 1.0)
    }
}

#[derive(Clone, Debug)]
pub struct BattleHit {
    pub text: String,
    pub palette: Palette,
    pub is_hero_target: bool,
    pub age: f32,
}

#[derive(Clone, Debug, Default)]
pub struct BattleSummary {
    pub kills: u32,
    pub xp_gained: i32,
    pub resources: Resources,
    pub items: Vec<String>,
    pub cards: Vec<String>,
    pub timer: f32,
}

#[derive(Clone, Debug, Default)]
pub struct BattleState {
    pub active: bool,
    pub node: u32,
    pub kills: u32,
    pub xp_gained: i32,
    pub resources: Resources,
    pub items: Vec<String>,
    pub cards: Vec<String>,
    pub hits: Vec<BattleHit>,
    /// Live readable combat feed shown in the center column of the Battle Overlay.
    pub feed: Vec<(String, Palette)>,
    pub summary: Option<BattleSummary>,
    /// Index of the Gambit ability that just auto-fired + remaining glow seconds.
    pub last_gambit_trigger: Option<(usize, f32)>,
    /// Decaying screen/arena micro-shake intensity (0..1) on crits and heavy hits.
    pub shake: f32,
    /// Clear explanation of what killed the hero on defeat.
    pub death_recap: Option<String>,
}

impl BattleState {
    pub fn clear_run(&mut self) {
        self.active = false;
        self.kills = 0;
        self.xp_gained = 0;
        self.resources = Resources::new();
        self.items.clear();
        self.cards.clear();
        self.hits.clear();
        self.feed.clear();
        self.summary = None;
        self.last_gambit_trigger = None;
        self.shake = 0.0;
    }

    pub fn push_hit(&mut self, text: impl Into<String>, palette: Palette, is_hero_target: bool) {
        self.hits.push(BattleHit {
            text: text.into(),
            palette,
            is_hero_target,
            age: 0.0,
        });
        if self.hits.len() > 8 {
            self.hits.remove(0);
        }
    }

    pub fn push_feed(&mut self, text: impl Into<String>, palette: Palette) {
        self.feed.push((text.into(), palette));
        if self.feed.len() > 7 {
            self.feed.remove(0);
        }
    }
}

#[derive(Clone, Debug)]
pub struct LogEntry {
    pub day: u32,
    pub text: String,
    pub palette: Palette,
}

#[derive(Clone, Debug, Default)]
pub struct RunStats {
    pub kills: u32,
    pub bosses: u32,
    pub loops: u32,
    pub cards_placed: u32,
    pub best_day: u32,
    pub damage_dealt: i64,
    pub items_found: u32,
    pub story_stage: u32,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Phase {
    ClassSelect,
    Base,
    Expedition,
    BoonChoice,
    GameOver,
    Victory,
}

/// Which list the arrow keys drive while at camp.
///
/// The renderer reads this so the hint bar can tell the truth about what Enter will do;
/// it is presentation state, and lives here for the same reason `cursor` and `paused` do.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CampMode {
    Build,
    Place,
    Rites,
}

pub struct World {
    pub seed: u64,
    pub day: u32,
    pub phase: Phase,
    pub map: Map,
    pub hero: Hero,
    pub enemies: Vec<Enemy>,
    pub hazards: Vec<Hazard>,
    pub base: Base,
    /// Resources banked across runs.
    pub bank: Resources,
    /// Resources collected during the current expedition; lost on defeat.
    pub pool: Resources,
    pub deck: Deck,
    pub boss_meter: f32,
    pub boss_index: Option<usize>,
    pub pending_boons: Vec<Boon>,
    pub log: Vec<LogEntry>,
    pub time: f32,
    pub paused: bool,
    pub cursor: u32,
    pub selected: usize,
    pub camp: CampMode,
    /// Index into the building or rite list while at camp.
    pub camp_cursor: usize,
    pub run: RunStats,
    pub rituals: Vec<RitualKey>,
    pub terrain_clock: f32,
    pub loop_seen: Vec<bool>,
    pub rng: Rng,
    pub rng_combat: Rng,
    pub rng_loot: Rng,
    pub rng_spawn: Rng,
    pub rng_terrain: Rng,
    /// Nodes visited since the last campfire crossing, for loop detection.
    pub visited: u32,
    /// The node the hero came from, so it does not immediately double back.
    pub hero_prev: u32,
    /// Set when the player chose to leave the loop early.
    pub retreating: bool,
    pub last_message: Option<(String, Palette)>,
    pub battle: BattleState,
    /// True once this world's initial monsters have been seeded (prevents E/X reroll spam).
    pub initialized_expedition: bool,
    /// Number of times the player has shattered the world (Prestige).
    pub prestige_level: u32,
    /// Accumulated prestige shards for permanent bonuses.
    pub prestige_shards: u32,
    /// Simulation speed multiplier (1.0 or 2.0).
    pub speed_mult: f32,
}

impl World {
    pub fn new(seed: u64, class: HeroClass) -> World {
        let mut rng = Rng::new(seed);
        let map = Map::generate(14, 0, &mut rng);
        let mut world = World {
            seed,
            day: 1,
            phase: Phase::Base,
            map,
            hero: Hero::new(class),
            enemies: Vec::new(),
            hazards: Vec::new(),
            base: Base::default(),
            bank: Resources::new(),
            pool: Resources::new(),
            deck: Deck::new(),
            boss_meter: 0.0,
            boss_index: None,
            pending_boons: Vec::new(),
            log: Vec::new(),
            time: 0.0,
            paused: false,
            cursor: 0,
            selected: 0,
            camp: CampMode::Build,
            camp_cursor: 0,
            run: RunStats::default(),
            rituals: Vec::new(),
            terrain_clock: 0.0,
            loop_seen: vec![false; 64],
            rng: rng.fork(1),
            rng_combat: rng.fork(2),
            rng_loot: rng.fork(3),
            rng_spawn: rng.fork(4),
            rng_terrain: rng.fork(5),
            visited: 0,
            hero_prev: 0,
            retreating: false,
            last_message: None,
            battle: BattleState::default(),
            initialized_expedition: false,
            prestige_level: 0,
            prestige_shards: 0,
            speed_mult: 1.0,
        };
        world.hero.node = world.map.campfire;
        world.loop_seen.resize(world.map.nodes.len(), false);
        world.base.levels[BuildingKey::Campfire.idx()] = 1;
        // Starter materials and 4 curated Day 1 cards so the player can shape the loop right away.
        world.bank.add(ResourceKind::Earth, 20);
        world.bank.add(ResourceKind::Wood, 20);
        world.deck.hand.push(crate::cards::CardKind::Meadow);
        world.deck.hand.push(crate::cards::CardKind::Forest);
        world.deck.hand.push(crate::cards::CardKind::Mountain);
        world.deck.hand.push(crate::cards::CardKind::Road);
        world.sync_base_perks();
        world.log(
            format!("The {} wakes at the campfire. Day 1.", world.hero.class.name()),
            Palette::Yellow,
        );
        world
    }

    /// Sync Camp building stat perks and Prestige combat bonuses into `hero.base_mods`.
    pub fn sync_base_perks(&mut self) {
        let mut m = self.perks().mods;
        if self.prestige_level > 0 {
            let bonus = 0.05 * self.prestige_level as f32;
            m.mul(StatKey::Attack, bonus);
            m.mul(StatKey::LifeMax, bonus);
        }
        self.hero.base_mods = m;
    }

    pub fn perks(&self) -> BasePerks {
        self.base.perks()
    }

    pub fn log(&mut self, text: impl Into<String>, palette: Palette) {
        let text = text.into();
        self.last_message = Some((text.clone(), palette));
        self.log.push(LogEntry { day: self.day, text, palette });
        if self.log.len() > 400 {
            let drain = self.log.len() - 200;
            self.log.drain(..drain);
        }
    }

    /// BFS distances from a node. -1 means unreachable.
    pub fn dist_from(&self, from: u32) -> Vec<i32> {
        let n = self.map.nodes.len();
        let mut d = vec![-1i32; n];
        let mut queue = vec![from];
        d[from as usize] = 0;
        let mut head = 0;
        while head < queue.len() {
            let cur = queue[head];
            head += 1;
            for nb in self.map.neighbors(cur) {
                if d[nb as usize] < 0 {
                    d[nb as usize] = d[cur as usize] + 1;
                    queue.push(nb);
                }
            }
        }
        d
    }

    pub fn hero_dist(&self) -> Vec<i32> {
        self.dist_from(self.hero.node)
    }

    pub fn tick(&mut self, dt: f32) {
        if self.paused || self.phase != Phase::Expedition {
            return;
        }
        self.time += dt;
        // Age floating battle hits and auto-dismiss victory summary banner after 2.2s.
        for h in &mut self.battle.hits {
            h.age += dt;
        }
        self.battle.hits.retain(|h| h.age < 1.2);
        if let Some(ref mut sum) = self.battle.summary {
            sum.timer -= dt;
            if sum.timer <= 0.0 {
                self.battle.summary = None;
            }
        }
        if let Some((idx, t)) = self.battle.last_gambit_trigger {
            if t - dt <= 0.0 {
                self.battle.last_gambit_trigger = None;
            } else {
                self.battle.last_gambit_trigger = Some((idx, t - dt));
            }
        }
        self.battle.shake = (self.battle.shake - dt * 3.8).max(0.0);
        self.tick_ability_cooldowns(dt);
        self.terrain_tick(dt);
        self.spawn_tick(dt);
        self.move_hero(dt);
        self.move_enemies(dt);
        self.combat_tick(dt);
        self.hazards_tick(dt);
        self.check_loop();
        self.check_death();
    }

    pub fn in_battle(&self) -> bool {
        self.enemies
            .iter()
            .any(|e| e.alive && !e.ally && self.node_dist(e.node, self.hero.node) == 0)
    }

    // ---------------------------------------------------------------- lifecycle

    pub fn start_expedition(&mut self) {
        self.phase = Phase::Expedition;
        self.retreating = false;
        self.hero.next = None;
        self.hero.t = 0.0;
        let perks = self.perks();
        self.hero.potions = (1 + perks.start_potions.max(0)).max(self.hero.potions);
        self.hero.potion_max = 3 + perks.start_potions.max(0);
        self.hero.inventory_cap = 10 + perks.inventory_cap.max(0) as usize;
        self.hero.node = self.map.campfire;
        self.hero_prev = self.map.campfire;
        self.hero.atk_cd = 0.0;
        self.battle.clear_run();
        if self.loop_seen.len() < self.map.nodes.len() {
            self.loop_seen.resize(self.map.nodes.len(), false);
        }
        if !self.initialized_expedition {
            self.initialized_expedition = true;
            self.time = 0.0;
            self.pool = Resources::new();
            self.visited = 0;
            self.loop_seen.iter_mut().for_each(|v| *v = false);
            self.hero.temporary = crate::stats::Mods::new();
            self.hero.statuses.clear();
            self.hero.shield = 0;
            // Draw initial hand only once when this world begins.
            let want = self.deck.max_hand
                + perks.card_draw.max(0) as usize
                + self.hero.boon_count(Boon::NightOwl) as usize;
            self.deck.draw_to(want, &mut self.rng_loot);
            self.spawn_initial_enemies();
            self.log("You step onto the loop.", Palette::White);
        } else {
            self.log("You resume walking the loop.", Palette::White);
        }
    }

    fn spawn_initial_enemies(&mut self) {
        let mut rng = self.rng.fork(100 + self.day as u64);
        let mut spawned = 0;
        for n in self.map.nodes.iter() {
            if !self.map.on_ring(n.id) {
                continue;
            }
            if let Some(kind) = n.kind() {
                let def = kind.def();
                for spec in def.spawn {
                    if rng.prob(spec.rate * 0.5) {
                        let scaling = Scaling::new(self.day);
                        let e = Enemy::new(spec.enemy, n.id, scaling, 0);
                        self.enemies.push(e);
                        spawned += 1;
                    }
                }
            }
        }
        // Also spawn from void-slot terrain onto adjacent road nodes.
        for vs in self.map.void_slots.iter() {
            if let Some((kind, _)) = vs.card() {
                if let Some(&road_node) = vs.near_roads.iter().find(|&&r| self.map.on_ring(r) && r != self.map.campfire) {
                    let def = kind.def();
                    for spec in def.spawn {
                        if rng.prob(spec.rate * 0.65) {
                            let scaling = Scaling::new(self.day);
                            let e = Enemy::new(spec.enemy, road_node, scaling, 0);
                            self.enemies.push(e);
                            spawned += 1;
                        }
                    }
                }
            }
        }
        // Ensure the loop always starts with at least a few roadside encounters.
        let ring = self.map.ring;
        let mut guard = 0;
        while spawned < 4 && ring > 4 && guard < 32 {
            guard += 1;
            let node = rng.urange(3, ring) as u32;
            let kind = if rng.chance(55) { EnemyKind::Slime } else { EnemyKind::Wolf };
            let e = Enemy::new(kind, node, Scaling::new(self.day), 0);
            self.enemies.push(e);
            spawned += 1;
        }
    }

    /// End the current expedition. `defeated` applies the 70% loss; `abandoned` applies
    /// the 40% loss when the hero is far from the campfire.
    pub fn end_expedition(&mut self, defeated: bool, abandoned: bool) {
        let mut keep = self.pool.clone();
        let mut note: Option<String> = None;
        if defeated {
            keep.scale(0.30);
            note = Some("Defeated. Most of what you carried is lost.".to_string());
            self.hero.deaths += 1;
        } else if abandoned {
            let d = self.map.dist(self.hero.node, self.map.campfire);
            let mercy = self.perks().retreat_mercy;
            let threshold = if d <= 3 { 0 } else { 40 - mercy };
            if threshold > 0 {
                keep.scale((100 - threshold) as f32 / 100.0);
                note = Some(format!("You left the loop early and dropped {}% of your haul.", threshold));
            } else {
                note = Some("You slipped away from the campfire with your haul intact.".to_string());
            }
        }
        self.bank.merge(&keep);
        self.pool = Resources::new();
        // Persistent world: retreating to camp returns the hero cleanly to the Campfire,
        // clears active battle/minions, heals at camp, and keeps loop monsters intact.
        if defeated {
            self.enemies.clear();
            self.hazards.clear();
        } else {
            self.enemies.retain(|e| !e.ally);
        }
        self.hero.node = self.map.campfire;
        self.hero.next = None;
        self.hero.t = 0.0;
        self.hero_prev = self.map.campfire;
        self.battle.clear_run();
        if self.hero.alive() {
            let max_hp = self.hero.stats().get(StatKey::LifeMax);
            self.hero.core.set(StatKey::Life, max_hp);
            let max_mp = self.hero.stats().get(StatKey::ManaMax);
            if max_mp > 0 {
                self.hero.core.set(StatKey::Mana, max_mp);
            }
        }
        self.phase = if self.hero.alive() { Phase::Base } else { Phase::GameOver };
        if let Some(n) = note {
            self.log(n, Palette::Red);
        }
        self.log(
            format!("Banked {}.", self.bank.summary()),
            Palette::LightGreen,
        );
    }

    pub fn on_loop_complete(&mut self) {
        self.day += 1;
        self.run.loops += 1;
        self.run.best_day = self.run.best_day.max(self.day);
        self.hero.loops_survived += 1;
        self.visited = 0;
        self.loop_seen.iter_mut().for_each(|v| *v = false);

        // Terrain pays out, plus a baseline campfire-crossing haul so empty loops still pay.
        let mut gained = Resources::new();
        gained.add(ResourceKind::Earth, 3 + self.day as i32);
        gained.add(ResourceKind::Wood, 2 + self.day as i32);
        let mut spawn_events = 0;
        for n in self.map.nodes.iter() {
            if let Some(kind) = n.kind() {
                let def = kind.def();
                if let Some((res, amount)) = def.yield_res {
                    let lvl = n.level() as f32;
                    let amt = (amount as f32 * (0.6 + 0.4 * lvl)).round() as i32;
                    if amt > 0 {
                        gained.add(res, amt);
                    }
                }
                // Spawns scale with the level of the card and the day  Ebut only on the
                // ring, where the hero can actually meet them.
                if !self.map.on_ring(n.id) {
                    continue;
                }
                let rate = def.spawn.iter().map(|s| s.rate).sum::<f32>() * n.level() as f32;
                let mut rng = self.rng.fork(500 + n.id as u64 * 31 + self.day as u64);
                let mut spawns = rate;
                while spawns > 0.0 {
                    let take = spawns.min(1.0);
                    if rng.prob(take) {
                        if let Some(spec) = rng.pick(def.spawn) {
                            let mut scaling = Scaling::new(self.day);
                            if rng.prob(0.08) {
                                scaling.elite = true;
                            }
                            let e = Enemy::new(spec.enemy, n.id, scaling, 0);
                            self.enemies.push(e);
                            spawn_events += 1;
                        }
                    }
                    spawns -= 1.0;
                }
            }
        }
        // Grid terrain tiles pay out daily resources.
        for cell in self.map.grid.values() {
            if let Some((kind, lvl)) = cell.card() {
                let def = kind.def();
                if let Some((res, amount)) = def.yield_res {
                    let amt = (amount as f32 * (0.6 + 0.4 * lvl as f32)).round() as i32;
                    if amt > 0 {
                        gained.add(res, amt);
                    }
                }
            }
        }
        // Ritual of Plenty, Hoarder boon, and Prestige shards multiply yield.
        let mut mult = 1.0 + 0.05 * self.prestige_level as f32;
        if self.rituals.contains(&RitualKey::RiteOfPlenty) {
            mult += 0.35;
        }
        mult += 0.20 * self.hero.boon_count(Boon::Hoarder) as f32;
        gained.scale(mult);
        self.pool.merge(&gained);

        // Vault interest.
        let interest = self.perks().interest;
        if interest > 0.0 {
            let mut interest_res = Resources::new();
            for (k, v) in self.bank.items() {
                interest_res.add(k, (v as f32 * interest).round() as i32);
            }
            self.bank.merge(&interest_res);
        }

        // Terrain growth and decay.
        self.grow_day();

        // Cards.
        let draw = self.deck.max_hand
            + self.perks().card_draw.max(0) as usize
            + self.hero.boon_count(Boon::NightOwl) as usize;
        self.deck.draw_to(draw, &mut self.rng_loot);

        // Campfire rest.
        let perks = self.perks();
        let heal = (self.hero.stats().get(StatKey::LifeMax) as f32 * (perks.rest_heal as f32 / 100.0)).round() as i32;
        if heal > 0 {
            self.heal_hero(heal);
        }

        // Boss meter.
        let placed = self.map.nodes.iter().filter(|n| n.kind().is_some()).count() as f32;
        let damp = 1.0 - (perks.boss_damp as f32 / 100.0).min(0.6);
        let meter_gain = (4.0 + placed * 0.35 + self.run.kills as f32 * 0.05) * damp;
        self.boss_meter = (self.boss_meter + meter_gain).min(100.0);

        if self.boss_meter >= 100.0 && self.boss_index.is_none() {
            self.spawn_boss();
        }

        self.log(
            format!(
                "Day {}. +{}{}",
                self.day,
                gained.summary(),
                if spawn_events > 0 { format!(", {} stirred", spawn_events) } else { String::new() }
            ),
            Palette::White,
        );
    }

    fn spawn_boss(&mut self) {
        let kind = crate::enemies::boss_for(&self.map);
        let node = self.map.campfire;
        let scaling = Scaling {
            day: self.day,
            elite: false,
            champion: true,
        };
        let mut e = Enemy::new(kind, node, scaling, 0);
        e.name = kind.def().name.to_string();
        let idx = self.enemies.len();
        self.enemies.push(e);
        self.boss_index = Some(idx);
        self.log(
            format!("The ground splits. {} rises at the campfire!", kind.def().name),
            Palette::Red,
        );
    }

    fn check_loop(&mut self) {
        let at_campfire = self.hero.node == self.map.campfire;
        if !at_campfire {
            if !self.loop_seen[self.hero.node as usize] {
                self.loop_seen[self.hero.node as usize] = true;
                self.visited += 1;
            }
            return;
        }
        // A loop is the ring; spurs the hero never steps on cannot hold it back.
        let total = self.map.ring.max(1) as f32;
        if self.visited as f32 >= total * 0.5 {
            self.on_loop_complete();
        }
        // If the player toggled "Stop at Campfire", dock smoothly now that the hero arrived.
        if self.retreating && self.boss_index.is_none() {
            self.retreating = false;
            self.end_expedition(false, true);
            return;
        }
        // Bosses wait for the hero to come to them.
        if self.boss_index.is_some() && self.hero.node == self.map.campfire {
            self.log("The boss holds the campfire.", Palette::Red);
        }
    }

    fn check_death(&mut self) {
        if self.hero.stats().get(StatKey::Life) <= 0 && self.phase == Phase::Expedition {
            self.log("You fall. The loop resets.", Palette::Red);
            self.phase = Phase::GameOver;
        }
    }

    // ---------------------------------------------------------------- helpers

    pub fn heal_hero(&mut self, amount: i32) {
        let max = self.hero.stats().get(StatKey::LifeMax);
        let cur = self.hero.stats().get(StatKey::Life);
        let healed = (amount).min(max - cur);
        if healed > 0 {
            self.hero.core.set(StatKey::Life, cur + healed);
        }
    }

    pub fn hero_power(&self) -> f32 {
        let s = self.hero.stats();
        s.get(StatKey::Attack) as f32 * (1.0 + s.get(StatKey::Str) as f32 / 100.0)
    }

    pub fn enemy_power(&self, e: &Enemy) -> f32 {
        let s = e.stats();
        s.get(StatKey::Attack) as f32 * (1.0 + s.get(StatKey::Str) as f32 / 100.0)
    }

    /// Distance between two nodes, or a large number if unreachable.
    pub fn node_dist(&self, a: u32, b: u32) -> i32 {
        let d = self.map.dist(a, b);
        if d == u32::MAX {
            99
        } else {
            d as i32
        }
    }

    pub fn available_buildings(&self) -> Vec<(BuildingKey, u32, Resources)> {
        BuildingKey::ALL
            .iter()
            .map(|k| (*k, self.base.level(*k), self.base.cost(*k, self.base.level(*k))))
            .collect()
    }

    pub fn build(&mut self, key: BuildingKey) -> bool {
        let lvl = self.base.level(key);
        if lvl >= key.def().max_level as u32 {
            return false;
        }
        let cost = self.base.cost(key, lvl);
        if !self.bank.can_afford_all(&cost) {
            self.log(format!("Not enough for {}.", key.def().name), Palette::Red);
            return false;
        }
        let _ = self.bank.pay_all(&cost);
        self.base.levels[key.idx()] += 1;
        let new_lvl = self.base.levels[key.idx()] as u8;
        if key != BuildingKey::Campfire {
            // Upgrade existing grid building if present, else place in a valid camp grid cell.
            let mut placed = false;
            for cell in self.map.grid.values_mut() {
                if let crate::map::GridCell::Building { key: k, level, .. } = cell {
                    if *k == key {
                        *level = new_lvl;
                        placed = true;
                        break;
                    }
                }
            }
            if !placed {
                if let Some(pos) = self.map.valid_building_cells().first().copied() {
                    self.map.grid.insert(
                        pos,
                        crate::map::GridCell::Building {
                            key,
                            level: new_lvl,
                            env: crate::map::Env::new(),
                        },
                    );
                }
            }
        }
        self.sync_base_perks();
        self.log(
            format!("{} -> level {}", key.def().name, new_lvl),
            Palette::LightGreen,
        );
        true
    }

    /// Build or upgrade a camp building onto a specific `(gx, gy)` grid cell.
    pub fn build_at_grid(&mut self, key: BuildingKey, gx: i32, gy: i32) -> bool {
        if key == BuildingKey::Campfire {
            return self.build(key);
        }
        let lvl = self.base.level(key);
        if lvl >= key.def().max_level as u32 {
            return false;
        }
        // If already placed on the grid, clicking upgrades it in place.
        let existing_pos = self.map.grid.iter().find_map(|(&pos, cell)| match cell {
            crate::map::GridCell::Building { key: k, .. } if *k == key => Some(pos),
            _ => None,
        });
        let target = existing_pos.unwrap_or((gx, gy));
        if existing_pos.is_none() && !self.map.valid_building_cells().contains(&target) {
            return false;
        }
        let cost = self.base.cost(key, lvl);
        if !self.bank.can_afford_all(&cost) {
            self.log(format!("Not enough for {}.", key.def().name), Palette::Red);
            return false;
        }
        let _ = self.bank.pay_all(&cost);
        self.base.levels[key.idx()] += 1;
        let new_lvl = self.base.levels[key.idx()] as u8;
        self.map.grid.insert(
            target,
            crate::map::GridCell::Building {
                key,
                level: new_lvl,
                env: crate::map::Env::new(),
            },
        );
        self.sync_base_perks();
        self.log(
            format!("{} -> level {} at ({}, {}).", key.def().name, new_lvl, target.0, target.1),
            Palette::LightGreen,
        );
        true
    }

    /// World Shatter (Prestige) requires real run progress: Day 5+ or a Boss kill.
    pub fn can_shatter(&self) -> bool {
        self.day >= 5 || self.run.bosses > 0
    }

    /// Shatter the current world (Prestige): keep Camp buildings, bank, and hero,
    /// award Prestige shards, and generate a brand-new small clockwise loop.
    pub fn shatter_world(&mut self) -> bool {
        if !self.can_shatter() {
            self.log(
                "Reach Day 5 or defeat a World Boss before shattering the world.",
                Palette::Red,
            );
            return false;
        }
        let earned = 1 + (self.day / 4) + self.run.bosses * 3;
        self.prestige_level += 1;
        self.prestige_shards += earned;
        let new_seed = self.seed.wrapping_add(7919 * self.prestige_level as u64);
        self.seed = new_seed;
        let mut rng = Rng::new(new_seed);
        self.map = Map::generate(14, 0, &mut rng);
        self.rng = rng.fork(1);
        self.rng_combat = rng.fork(2);
        self.rng_loot = rng.fork(3);
        self.rng_spawn = rng.fork(4);
        self.rng_terrain = rng.fork(5);
        self.enemies.clear();
        self.hazards.clear();
        self.boss_meter = 0.0;
        self.boss_index = None;
        self.day = 1;
        self.visited = 0;
        self.loop_seen = vec![false; self.map.nodes.len()];
        self.initialized_expedition = false;
        self.phase = Phase::Base;
        self.hero.node = self.map.campfire;
        self.hero.next = None;
        self.hero.t = 0.0;
        self.hero_prev = self.map.campfire;
        self.battle.clear_run();
        self.sync_base_perks();
        // Heal hero to full on new world and re-seat existing permanent Camp buildings.
        let max_hp = self.hero.stats().get(StatKey::LifeMax);
        self.hero.core.set(StatKey::Life, max_hp);
        for key in BuildingKey::ALL {
            if key == BuildingKey::Campfire {
                continue;
            }
            let lvl = self.base.level(key) as u8;
            if lvl > 0 {
                if let Some(pos) = self.map.valid_building_cells().first().copied() {
                    self.map.grid.insert(
                        pos,
                        crate::map::GridCell::Building {
                            key,
                            level: lvl,
                            env: crate::map::Env::new(),
                        },
                    );
                }
            }
        }
        self.log(
            format!(
                "World Shattered! Prestige {} (+{} shards, +{}% yield/power).",
                self.prestige_level,
                earned,
                self.prestige_level * 5
            ),
            Palette::Purple,
        );
        true
    }

    /// Build or stack a camp building directly onto a specific void slot.
    pub fn build_at_void(&mut self, key: BuildingKey, void_id: u32) -> bool {
        if key == BuildingKey::Campfire {
            return self.build(key);
        }
        let Some(slot) = self.map.void_slots.get(void_id as usize) else {
            return false;
        };
        if !slot.is_empty() && slot.building().map(|(k, _)| k != key).unwrap_or(true) {
            return false;
        }
        let lvl = self.base.level(key);
        if lvl >= key.def().max_level as u32 {
            return false;
        }
        let cost = self.base.cost(key, lvl);
        if !self.bank.can_afford_all(&cost) {
            self.log(format!("Not enough for {}.", key.def().name), Palette::Red);
            return false;
        }
        let _ = self.bank.pay_all(&cost);
        self.base.levels[key.idx()] += 1;
        let cur_slot_lvl = self.map.void_slots[void_id as usize]
            .building()
            .map(|(_, l)| l)
            .unwrap_or(0);
        self.map.void_slots[void_id as usize].occupant = crate::map::VoidOccupant::Building {
            key,
            level: cur_slot_lvl + 1,
        };
        self.log(
            format!("Placed {} (lv {}) in void.", key.def().name, cur_slot_lvl + 1),
            Palette::LightGreen,
        );
        true
    }

    pub fn do_ritual(&mut self, key: RitualKey) -> bool {
        if !self.perks().rituals.contains(&key) || self.rituals.contains(&key) {
            return false;
        }
        let cost = key.cost(self.day);
        if !self.bank.can_afford_all(&cost) {
            return false;
        }
        let _ = self.bank.pay_all(&cost);
        self.hero.temporary.merge(&key.mods());
        self.rituals.push(key);
        self.log(format!("{} performed.", key.name()), Palette::Purple);
        true
    }

    pub fn use_potion(&mut self) -> bool {
        if self.hero.potions <= 0 {
            return false;
        }
        self.hero.potions -= 1;
        let power = 1.0 + self.perks().potion_power as f32 / 100.0 + 0.30 * self.hero.boon_count(Boon::Gluttony) as f32;
        let heal = (self.hero.stats().get(StatKey::LifeMax) as f32 * 0.35 * power).round() as i32;
        self.heal_hero(heal);
        self.hero.statuses.remove(StatusKind::Poison);
        self.hero.statuses.remove(StatusKind::Burn);
        self.log(format!("Potion: +{} life.", heal), Palette::LightGreen);
        true
    }

    fn hazards_tick(&mut self, dt: f32) {
        for h in self.hazards.iter_mut() {
            h.life -= dt;
        }
        let mut remove = Vec::new();
        // Snapshot the active hazards first. Stepping on a trap can change the hero, the
        // world and the hazard list at once, and an iterator held across that is a lie.
        let here = self.hero.node;
        let active: Vec<(HazardKind, f32)> = self
            .hazards
            .iter()
            .filter(|h| h.life > 0.0 && h.node == here)
            .map(|h| (h.kind, h.power))
            .collect();
        for (i, h) in self.hazards.iter().enumerate() {
            if h.life <= 0.0 {
                remove.push(i);
            }
        }
        for (kind, power) in active {
            match kind {
                HazardKind::Trap => {
                    self.damage_hero((self.hero_power() * power) as i32, DamageKind::Physical);
                    self.hero.statuses.apply(StatusKind::Root, 1, 1.0);
                }
                HazardKind::Fire => {
                    self.damage_hero(4 + self.day as i32, DamageKind::Fire);
                }
                HazardKind::Web => {
                    self.hero.statuses.apply(StatusKind::Slow, 1, 2.0);
                }
                HazardKind::Corpse => {}
            }
        }
        for i in remove.into_iter().rev() {
            self.hazards.remove(i);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cards::CardKind;

    #[test]
    fn hero_uses_attack_cooldown_and_pauses_in_battle() {
        let mut w = World::new(20_261_204, HeroClass::Warrior);
        w.start_expedition();
        // Place a tough enemy right on the hero's node.
        let mut e = Enemy::new(EnemyKind::Wolf, w.hero.node, Scaling::new(5), 0);
        e.scaled.set(StatKey::LifeMax, 500);
        e.scaled.set(StatKey::Life, 500);
        w.enemies.push(e);

        assert!(w.in_battle());
        let start_node = w.hero.node;
        w.tick(DT);
        // Hero should not walk away mid-battle.
        assert_eq!(w.hero.node, start_node);
        // Hero attacked once and is now on cooldown > 0.
        assert!(w.hero.atk_cd > 0.0);
    }

    #[test]
    fn forge_heat_melts_adjacent_mountain_into_volcano() {
        let mut w = World::new(20_261_204, HeroClass::Warrior);
        w.start_expedition();
        let a = (10, 10);
        let b = (11, 10);
        w.map.grid.insert(
            a,
            crate::map::GridCell::Building {
                key: BuildingKey::Forge,
                level: 3,
                env: crate::map::Env::new(),
            },
        );
        w.map.grid.insert(
            b,
            crate::map::GridCell::Terrain {
                kind: CardKind::Mountain,
                level: 1,
                day: 1,
                env: crate::map::Env::new(),
                spawn_timer: 0.0,
                spawn_interval: 0.0,
            },
        );

        for _ in 0..4 {
            w.terrain_tick(1.0);
        }

        assert_eq!(
            w.map.grid.get(&b).and_then(|c| c.card()),
            Some((CardKind::Volcano, 1)),
            "Mountain heated by Forge should melt into Volcano"
        );
    }

    #[test]
    fn no_expedition_reroll_spam_and_shatter_world_prestiges() {
        let mut w = World::new(20_261_204, HeroClass::Warrior);
        w.start_expedition();
        let initial_enemies = w.enemies.len();
        assert!(initial_enemies > 0);
        w.end_expedition(false, true);
        w.start_expedition();
        assert_eq!(
            w.enemies.len(),
            initial_enemies,
            "E/X spam must not respawn extra enemies"
        );
        w.end_expedition(false, true);
        // Day 1 shatter must be blocked (no infinite prestige spam).
        assert!(!w.shatter_world(), "Day 1 shatter must be locked");
        assert_eq!(w.prestige_level, 0);
        // Shattering unlocks at Day 5+.
        w.day = 5;
        assert!(w.shatter_world(), "Day 5 shatter should succeed");
        assert_eq!(w.prestige_level, 1);
        assert!(w.prestige_shards >= 1);
        assert!(!w.initialized_expedition);
    }

    #[test]
    fn gambit_auto_casts_ability_in_battle() {
        let mut w = World::new(20_261_204, HeroClass::Warrior);
        w.start_expedition();
        // Give hero enough mana and ensure first ability is Always.
        w.hero.core.set(StatKey::ManaMax, 50);
        w.hero.core.set(StatKey::Mana, 50);
        w.hero.abilities[0].gambit = crate::hero::GambitCond::Always;
        let mut e = Enemy::new(EnemyKind::Wolf, w.hero.node, Scaling::new(3), 0);
        e.scaled.set(StatKey::LifeMax, 400);
        e.scaled.set(StatKey::Life, 400);
        w.enemies.push(e);

        w.tick(DT);
        assert!(
            w.hero.abilities[0].cd > 0.0,
            "Gambit should auto-cast ready ability during battle"
        );
    }
}
