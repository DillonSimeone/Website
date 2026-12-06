//! Continuous enemy pressure during a loop.
//!
//! Two bonus bags keep this honest: `Enemy::bonus` is persistent (boss phases, elite
//! rolls) while `Enemy::aura` is rebuilt from scratch every tick from terrain and
//! nearby leaders. Accumulating into a persistent bag would compound without bound.

use crate::cards::CardKind;
use crate::enemies::{Scaling, Trait};
use crate::stats::{Mods, StatKey};
use crate::world::{Enemy, World};

impl World {
    pub const ENEMY_CAP: usize = 70;

    pub fn spawn_tick(&mut self, dt: f32) {
        self.spawn_from_cards(dt);
        self.spawner_traits(dt);
        self.recompute_auras();
    }

    fn spawn_from_cards(&mut self, dt: f32) {
        if self.enemies.len() >= Self::ENEMY_CAP {
            return;
        }
        // 1. Road-placed enemy hubs tick their deterministic spawn countdowns.
        let n_len = self.map.nodes.len();
        for i in 0..n_len {
            let Some(kind) = self.map.nodes[i].kind() else {
                continue;
            };
            if !self.map.on_ring(i as u32) {
                continue;
            }
            let def = kind.def();
            if def.spawn.is_empty() {
                continue;
            }
            let level = self.map.nodes[i].level().max(1);
            if self.map.nodes[i].spawn_interval <= 0.0 {
                let iv = crate::map::hub_spawn_interval(kind, level);
                self.map.nodes[i].spawn_interval = iv;
                self.map.nodes[i].spawn_timer = iv * 0.6;
            }
            self.map.nodes[i].spawn_timer -= dt;
            if self.map.nodes[i].spawn_timer <= 0.0 {
                self.map.nodes[i].spawn_timer = self.map.nodes[i].spawn_interval;
                let node_id = i as u32;
                let here = self.enemies.iter().filter(|e| e.alive && !e.ally && e.node == node_id).count();
                if here < 3 && self.enemies.len() < Self::ENEMY_CAP {
                    if let Some(spec) = self.rng_spawn.pick(def.spawn) {
                        let mut scaling = Scaling::new(self.day);
                        if self.rng_spawn.prob(0.08) {
                            scaling.elite = true;
                        }
                        self.enemies.push(Enemy::new(spec.enemy, node_id, scaling, 0));
                    }
                }
            }
        }

        // 2. Outward grid terrain hubs tick their spawn countdowns and spawn onto the nearest road tile.
        let mut grid_spawns: Vec<(crate::enemies::EnemyKind, u32, bool)> = Vec::new();
        let grid_keys: Vec<(i32, i32)> = self.map.grid.keys().copied().collect();
        for pos in grid_keys {
            let mut ready_kind: Option<CardKind> = None;
            if let Some(crate::map::GridCell::Terrain {
                kind,
                level,
                spawn_timer,
                spawn_interval,
                ..
            }) = self.map.grid.get_mut(&pos)
            {
                let def = kind.def();
                if def.spawn.is_empty() {
                    continue;
                }
                if *spawn_interval <= 0.0 {
                    let iv = crate::map::hub_spawn_interval(*kind, (*level).max(1));
                    *spawn_interval = iv;
                    *spawn_timer = iv * 0.65;
                }
                *spawn_timer -= dt;
                if *spawn_timer <= 0.0 {
                    *spawn_timer = *spawn_interval;
                    ready_kind = Some(*kind);
                }
            }
            if let Some(kind) = ready_kind {
                if let Some(road_id) = self.map.nearest_road_to_grid(pos.0, pos.1) {
                    if road_id != self.map.campfire {
                        let here = self.enemies.iter().filter(|e| e.alive && !e.ally && e.node == road_id).count();
                        if here < 3 && self.enemies.len() + grid_spawns.len() < Self::ENEMY_CAP {
                            if let Some(spec) = self.rng_spawn.pick(kind.def().spawn) {
                                let elite = self.rng_spawn.prob(0.08);
                                grid_spawns.push((spec.enemy, road_id, elite));
                            }
                        }
                    }
                }
            }
        }
        for (enemy_kind, road_id, elite) in grid_spawns {
            let mut scaling = Scaling::new(self.day);
            scaling.elite = elite;
            self.enemies.push(Enemy::new(enemy_kind, road_id, scaling, 0));
        }
    }

    fn spawner_traits(&mut self, dt: f32) {
        let mut i = 0;
        while i < self.enemies.len() {
            if !self.enemies[i].alive {
                i += 1;
                continue;
            }
            let def = self.enemies[i].kind.def();
            let mut fired = false;
            for t in def.traits {
                if let Trait::Spawner(every) = t {
                    if self.enemies[i].ally {
                        continue;
                    }
                    let cd = self.enemies[i].spawn_cd - dt;
                    if cd <= 0.0 {
                        self.enemies[i].spawn_cd = (*every) as f32;
                        fired = true;
                        // Copy out before pushing: the spawn list grows inside this loop.
                        let parent_kind = self.enemies[i].kind;
                        let parent_node = self.enemies[i].node;
                        let parent_scaling = self.enemies[i].scaling;
                        let parent_gen = self.enemies[i].generation;
                        if self.enemies.len() < Self::ENEMY_CAP && parent_gen < 3 {
                            let node = self
                                .map
                                .neighbors(parent_node)
                                .first()
                                .copied()
                                .unwrap_or(parent_node);
                            let mut child = Enemy::new(parent_kind, node, parent_scaling, parent_gen + 1);
                            child.home = parent_node;
                            self.enemies.push(child);
                        }
                    } else {
                        self.enemies[i].spawn_cd = cd;
                    }
                }
            }
            if fired {
                // Enemies pushed during this pass may need auras too; the recompute at
                // the end of the tick covers them.
            }
            i += 1;
        }
    }

    /// Rebuild every enemy's transient aura from terrain and nearby leaders.
    fn recompute_auras(&mut self) {
        let n = self.enemies.len();
        for i in 0..n {
            let mut m = Mods::new();
            let node = self.enemies[i].node;
            let env = self.map.nodes[node as usize].env;
            if env.fire > 0.4 {
                m.add(StatKey::FireRes, 40);
                m.add(StatKey::Haste, 10);
            }
            if env.water > 0.4 {
                m.add(StatKey::ColdRes, 25);
            }
            if env.corruption > 40 {
                m.add(StatKey::LifeMax, 10);
                m.add(StatKey::Attack, 5);
            }
            // Apply CardDef::enemy_aura from current road tile and orthogonally adjacent 2D grid terrain.
            if let Some(k) = self.map.nodes[node as usize].kind() {
                m.merge(&k.def().enemy_aura);
                match k {
                    CardKind::Mountain | CardKind::MountainPeak => m.add(StatKey::Defense, 8),
                    CardKind::Glacier => m.add(StatKey::ColdRes, 40),
                    CardKind::Swamp => m.add(StatKey::PoisonRes, 40),
                    CardKind::Volcano | CardKind::LavaField => m.add(StatKey::FireRes, 40),
                    _ => {}
                }
            }
            let (gx, gy) = (self.map.nodes[node as usize].gx, self.map.nodes[node as usize].gy);
            for nb in crate::map::Map::ortho_neighbors(gx, gy) {
                if let Some(crate::map::GridCell::Terrain { kind, .. }) = self.map.grid.get(&nb) {
                    m.merge(&kind.def().enemy_aura);
                }
            }
            // Pack trait: +15% Attack per other live ally-of-enemy on the same node.
            if !self.enemies[i].ally && self.enemies[i].kind.def().traits.iter().any(|t| matches!(t, Trait::Pack)) {
                let pack_allies = self
                    .enemies
                    .iter()
                    .enumerate()
                    .filter(|&(j, e)| j != i && e.alive && !e.ally && e.node == node)
                    .count();
                if pack_allies > 0 {
                    m.mul(StatKey::Attack, 0.15 * pack_allies as f32);
                }
            }
            // Leadership: allies within one node grant a percentage bonus.
            let leader = self.enemies[i].ally;
            for j in 0..n {
                if j == i || self.enemies[j].ally != leader || !self.enemies[j].alive {
                    continue;
                }
                for t in self.enemies[j].kind.def().traits {
                    if let Trait::Leadership(amount) = t {
                        if self.map.dist(node, self.enemies[j].node) <= 1 {
                            m.mul(StatKey::Attack, (*amount) as f32 / 100.0);
                            m.mul(StatKey::Defense, (*amount) as f32 / 100.0);
                        }
                    }
                }
            }
            self.enemies[i].aura = m;
        }
    }
}
