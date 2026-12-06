//! Terrain as a living system: fire, water, corruption, and daily growth driven by the
//! combo tables in `cards.rs`.

use crate::cards::{self, CardKind, GROWTH};
use crate::enemies::{EnemyKind, Scaling};
use crate::map::Site;
use crate::palette::Palette;
use crate::world::{Enemy, World};

impl World {
    /// Slow, continuous terrain reactions. Fires spread, water douses, corruption creeps.
    pub fn terrain_tick(&mut self, dt: f32) {
        self.terrain_clock += dt;
        if self.terrain_clock < 1.0 {
            return;
        }
        self.terrain_clock -= 1.0;
        let mut rng = self.rng.fork(9000 + self.day as u64);
        let nodes = self.map.nodes.len();
        for i in 0..nodes {
            let env = self.map.nodes[i].env;
            let card = self.map.nodes[i].kind();

            // Fire grows on flammable terrain and dies on wet terrain.
            if card.map(|k| k.def().flammable).unwrap_or(false) && env.fire > 0.0 {
                if rng.prob(0.04 + env.fire * 0.06) {
                    self.map.nodes[i].env.fire = (env.fire + 0.2).min(1.0);
                }
            }
            if env.fire > 0.0 {
                // Spread to flammable neighbours.
                let neighbours = self.map.neighbors(i as u32);
                for nb in neighbours {
                    let nb_card = self.map.nodes[nb as usize].kind();
                    let flammable = nb_card.map(|k| k.def().flammable).unwrap_or(false);
                    let wet = self.map.nodes[nb as usize].env.water;
                    if flammable && wet < 0.4 && rng.prob(0.05 * env.fire) {
                        self.map.nodes[nb as usize].env.fire =
                            (self.map.nodes[nb as usize].env.fire + 0.25).min(1.0);
                    }
                }
                self.map.nodes[i].env.fire = (env.fire - 0.05).max(0.0);
            }
            // Water slowly dries unless the tile is a water source.
            if env.water > 0.0 && !matches!(card, Some(CardKind::River) | Some(CardKind::Oasis) | Some(CardKind::Glacier)) {
                self.map.nodes[i].env.water = (env.water - 0.03).max(0.0);
            }
            // Corruption creeps from undead terrain.
            if matches!(card, Some(CardKind::BurialGround) | Some(CardKind::Necropolis)) {
                for nb in self.map.neighbors(i as u32) {
                    let c = self.map.nodes[nb as usize].env.corruption;
                    if c < 60 && rng.prob(0.06) {
                        self.map.nodes[nb as usize].env.corruption = c + 3;
                    }
                }
            }
            if matches!(card, Some(CardKind::Chapel)) {
                for nb in self.map.neighbors(i as u32) {
                    let c = self.map.nodes[nb as usize].env.corruption;
                    if c > 0 && rng.prob(0.15) {
                        self.map.nodes[nb as usize].env.corruption = (c - 5).max(0);
                    }
                }
            }
        }
        // Propagate elemental fields across orthogonal 2D grid neighbors and trigger phase transitions.
        let mut fire_delta: std::collections::HashMap<(i32, i32), f32> = std::collections::HashMap::new();
        let mut water_delta: std::collections::HashMap<(i32, i32), f32> = std::collections::HashMap::new();
        let mut corr_delta: std::collections::HashMap<(i32, i32), i32> = std::collections::HashMap::new();

        for (&pos, cell) in &self.map.grid {
            match cell {
                crate::map::GridCell::Building { key: crate::base::BuildingKey::Forge, level, .. } => {
                    let heat = 0.25 * (*level as f32);
                    *fire_delta.entry(pos).or_default() += heat;
                    for nb in crate::map::Map::ortho_neighbors(pos.0, pos.1) {
                        *fire_delta.entry(nb).or_default() += heat * 0.75;
                    }
                }
                crate::map::GridCell::Terrain { kind: CardKind::Volcano | CardKind::LavaField, level, .. } => {
                    let heat = 0.22 * (*level as f32);
                    *fire_delta.entry(pos).or_default() += heat;
                    for nb in crate::map::Map::ortho_neighbors(pos.0, pos.1) {
                        *fire_delta.entry(nb).or_default() += heat * 0.65;
                    }
                }
                crate::map::GridCell::Terrain { kind: CardKind::River | CardKind::Oasis, level, .. } => {
                    let wet = 0.22 * (*level as f32);
                    *water_delta.entry(pos).or_default() += wet;
                    for nb in crate::map::Map::ortho_neighbors(pos.0, pos.1) {
                        *water_delta.entry(nb).or_default() += wet * 0.65;
                    }
                }
                crate::map::GridCell::Terrain { kind: CardKind::BurialGround | CardKind::Necropolis, level, .. } => {
                    for nb in crate::map::Map::ortho_neighbors(pos.0, pos.1) {
                        *corr_delta.entry(nb).or_default() += 4 * (*level as i32);
                    }
                }
                _ => {}
            }
        }

        let mut logs: Vec<(&'static str, Palette)> = Vec::new();
        for (&pos, cell) in self.map.grid.iter_mut() {
            let fd = fire_delta.get(&pos).copied().unwrap_or(0.0);
            let wd = water_delta.get(&pos).copied().unwrap_or(0.0);
            let cd = corr_delta.get(&pos).copied().unwrap_or(0);
            match cell {
                crate::map::GridCell::Terrain { kind, level, env, spawn_interval, .. } => {
                    env.fire = (env.fire + fd - 0.04).clamp(0.0, 1.0);
                    env.water = (env.water + wd - 0.03).clamp(0.0, 1.0);
                    if env.fire > 0.2 && env.water > 0.2 {
                        let cancel = env.fire.min(env.water) * 0.5;
                        env.fire -= cancel;
                        env.water -= cancel;
                    }
                    env.corruption = (env.corruption + cd).clamp(0, 100);

                    let next_kind = match *kind {
                        CardKind::Mountain | CardKind::MountainPeak if env.fire >= 0.80 => {
                            Some((CardKind::Volcano, "Intense heat melts a Mountain into a Volcano!"))
                        }
                        CardKind::River | CardKind::Oasis if env.fire >= 0.80 => {
                            Some((CardKind::Desert, "Scorching heat boils a River into a Desert!"))
                        }
                        CardKind::Meadow if env.fire >= 0.70 => {
                            Some((CardKind::LavaField, "Wildfire turns a Meadow into a Lava Field!"))
                        }
                        CardKind::Forest if env.water >= 0.70 => {
                            Some((CardKind::Swamp, "Floodwaters turn a Forest into a Swamp!"))
                        }
                        CardKind::Desert if env.water >= 0.60 => {
                            Some((CardKind::Oasis, "Water transforms a Desert into an Oasis!"))
                        }
                        CardKind::Forest if env.corruption >= 40 => {
                            Some((CardKind::Ruins, "Corruption withers a Forest into Ruins!"))
                        }
                        CardKind::Meadow if env.corruption >= 50 => {
                            Some((CardKind::Thorns, "Corruption twists a Meadow into Thorns!"))
                        }
                        _ => None,
                    };
                    if let Some((new_kind, msg)) = next_kind {
                        *kind = new_kind;
                        *spawn_interval = crate::map::hub_spawn_interval(new_kind, *level);
                        logs.push((msg, new_kind.def().palette));
                    }
                }
                crate::map::GridCell::Building { env, .. } => {
                    env.fire = (env.fire + fd - 0.04).clamp(0.0, 1.0);
                    env.water = (env.water + wd - 0.03).clamp(0.0, 1.0);
                    env.corruption = (env.corruption + cd).clamp(0, 100);
                }
                crate::map::GridCell::Road(_) => {}
            }
        }
        for (msg, pal) in logs {
            self.log(msg, pal);
        }
    }

    /// Once per loop: growth, promotion, and the consequences of a day passing.
    pub fn grow_day(&mut self) {
        let mut rng = self.rng.fork(7000 + self.day as u64);
        let mut events: Vec<(u32, CardKind)> = Vec::new();

        // 1. Growth: a card may sprout a compatible neighbour into an empty tile.
        let n = self.map.nodes.len();
        for i in 0..n {
            let Some(kind) = self.map.nodes[i].kind() else {
                continue;
            };
            let Some(entry) = GROWTH.iter().find(|g| g.from == kind) else {
                continue;
            };
            for rule in entry.rules {
                if !rng.prob(rule.chance) {
                    continue;
                }
                let neighbours = self.map.neighbors(i as u32);
                let mut candidates: Vec<u32> = Vec::new();
                for nb in neighbours {
                    if self.map.nodes[nb as usize].kind().is_some() {
                        continue;
                    }
                    // The seedling has to take root beside its parent kind, not merely
                    // share a neighbourhood with it.
                    let ok = match rule.needs_neighbor {
                        Some(need) => self
                            .map
                            .neighbors(nb)
                            .iter()
                            .any(|n| self.map.nodes[*n as usize].kind() == Some(need)),
                        None => true,
                    };
                    if ok {
                        candidates.push(nb);
                    }
                }
                if let Some(target) = rng.pick(&candidates) {
                    events.push((*target, rule.to));
                }
            }
        }

        // 2. Promotion: clusters of a base kind merge into their upgraded form.
        let mut seen = vec![false; n];
        for i in 0..n {
            if seen[i] {
                continue;
            }
            let Some(kind) = self.map.nodes[i].kind() else {
                continue;
            };
            let Some(combo) = cards::cluster_combo(kind) else {
                continue;
            };
            // Flood fill the connected component of this kind.
            let mut cluster = vec![i as u32];
            let mut head = 0;
            seen[i] = true;
            while head < cluster.len() {
                let cur = cluster[head];
                head += 1;
                for nb in self.map.neighbors(cur) {
                    if !seen[nb as usize] && self.map.nodes[nb as usize].kind() == Some(kind) {
                        seen[nb as usize] = true;
                        cluster.push(nb);
                    }
                }
            }
            if cluster.len() >= combo.size {
                if let Some(result) = combo.result {
                    let anchor = cluster[0];
                    for c in cluster {
                        self.map.nodes[c as usize].clear_card();
                        self.map.nodes[c as usize].set_level(0);
                    }
                    events.push((anchor, result));
                    self.log(
                        format!("{} becomes {}!", kind.def().name, result.def().name),
                        Palette::Yellow,
                    );
                }
            }
        }

        // 3. Apply pending placements.
        for (node, kind) in events {
            if self.map.nodes[node as usize].kind().is_none() {
                self.map.nodes[node as usize].set_card(kind, 1, 0);
                self.map.nodes[node as usize].set_level(1);
            }
        }

        // 4. Corruption consequences: enough corruption on a tile raises the dead.
        for i in 0..self.map.nodes.len() {
            let corruption = self.map.nodes[i].env.corruption;
            if corruption >= 40 && rng.prob(0.25) {
                let kind = if corruption >= 70 { EnemyKind::IceWraith } else { EnemyKind::Skeleton };
                let e = Enemy::new(kind, i as u32, Scaling::new(self.day), 0);
                self.enemies.push(e);
            }
        }

        // 5. Burnt tiles lose their card.
        for i in 0..self.map.nodes.len() {
            let env = self.map.nodes[i].env;
            if env.fire >= 1.0 {
                if let Some(kind) = self.map.nodes[i].kind() {
                    self.log(format!("{} burns away.", kind.def().name), Palette::Orange);
                    self.map.nodes[i].clear_card();
                    self.map.nodes[i].set_level(0);
                }
                self.map.nodes[i].env.fire = 0.0;
            }
        }

        // 6. Card levels tick down slowly when isolated.
        for i in 0..self.map.nodes.len() {
            let node = &self.map.nodes[i];
            if node.kind().is_some() && node.level() > 1 {
                let friends = self
                    .map
                    .neighbors(i as u32)
                    .iter()
                    .filter(|nb| self.map.nodes[**nb as usize].kind().is_some())
                    .count();
                if friends == 0 && rng.prob(0.2) {
                    self.map.nodes[i].bump_level(-1);
                }
            }
        }

        // 7. Campfire site is never overwritten.
        let cf = self.map.campfire;
        if self.map.nodes[cf as usize].site != Site::Campfire {
            self.map.nodes[cf as usize].site = Site::Campfire;
        }
    }
}
