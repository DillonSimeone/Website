#![allow(dead_code)]
//! Placement and the synergy engine.
//!
//! Two engines run here. Clusters (flood-filled connected groups) promote at the end of
//! every loop, so a 3-mountain peak assembles itself while you walk. Adjacency fires the
//! moment a card lands, so placement feels responsive instead of deferred.

use crate::cards::{self, AdjEffect, CardKind};
use crate::map::{NodeId, Site};
use crate::palette::Palette;
use crate::res::ResourceKind;
use crate::world::World;

/// Cards cap at level 3; levels multiply yield and aura strength.
pub const MAX_LEVEL: u8 = 3;

impl World {
    /// Place the card at `hand_index` onto `node`. Returns an error string the UI shows.
    pub fn place_card(&mut self, hand_index: usize, node: NodeId) -> Result<(), String> {
        if self.phase != crate::world::Phase::Expedition && self.phase != crate::world::Phase::Base {
            return Err("Not now.".into());
        }
        if node as usize >= self.map.len() {
            return Err("Nowhere to put that.".into());
        }
        let n = self.map.node(node);
        if n.is_campfire() {
            return Err("The campfire is sacred.".into());
        }
        if n.card().is_some() {
            return Err("That tile is already taken.".into());
        }
        let kind = match self.deck.take(hand_index) {
            Some(k) => k,
            None => return Err("No card selected.".into()),
        };

        // Road cards push the clockwise road segment outward onto the infinite 2D grid!
        if kind == CardKind::Road {
            match self.map.expand_road_outward(node) {
                Ok((a, b)) => {
                    self.loop_seen.resize(self.map.nodes.len(), false);
                    self.run.cards_placed += 1;
                    self.boss_meter += 1.0;
                    self.log(
                        format!("Road expands outward (+tiles {}, {})!", a, b),
                        Palette::Yellow,
                    );
                    return Ok(());
                }
                Err(msg) => {
                    // Return the card to hand if expansion failed.
                    self.deck.hand.insert(hand_index.min(self.deck.hand.len()), kind);
                    return Err(msg);
                }
            }
        }

        let iv = crate::map::hub_spawn_interval(kind, 1);
        {
            let nm = self.map.node_mut(node);
            nm.site = Site::Card { kind, level: 1, day: self.day };
            nm.spawn_interval = iv;
            nm.spawn_timer = if iv > 0.0 { iv * 0.55 } else { 0.0 };
        }
        self.run.cards_placed += 1;
        // Every placement winds the boss clock. That is the central tension: the world
        // you build is also the world that kills you.
        self.boss_meter += 1.5;

        self.log(
            format!("Placed {} on tile {}.", kind.name(), node),
            kind.def().palette,
        );

        self.apply_placement_combos(node);
        Ok(())
    }

    /// Place a terrain or hub card onto an empty outward `(gx, gy)` cell on the 2D grid.
    pub fn place_card_on_grid(&mut self, hand_index: usize, gx: i32, gy: i32) -> Result<(), String> {
        if self.phase != crate::world::Phase::Expedition && self.phase != crate::world::Phase::Base {
            return Err("Not now.".into());
        }
        if !self.map.valid_terrain_cells().contains(&(gx, gy)) {
            return Err("Place adjacent to existing road or terrain.".into());
        }
        let kind = match self.deck.take(hand_index) {
            Some(k) => k,
            None => return Err("No card selected.".into()),
        };
        if kind == CardKind::Road {
            self.deck.hand.insert(hand_index.min(self.deck.hand.len()), kind);
            return Err("Place Road cards on an existing road tile to expand outward.".into());
        }
        let iv = crate::map::hub_spawn_interval(kind, 1);
        self.map.grid.insert(
            (gx, gy),
            crate::map::GridCell::Terrain {
                kind,
                level: 1,
                day: self.day,
                env: crate::map::Env::new(),
                spawn_timer: if iv > 0.0 { iv * 0.65 } else { 0.0 },
                spawn_interval: iv,
            },
        );
        self.run.cards_placed += 1;
        self.boss_meter += 1.5;
        self.log(
            format!("Placed {} at ({}, {}).", kind.name(), gx, gy),
            kind.def().palette,
        );
        self.apply_grid_combos(gx, gy, kind);
        Ok(())
    }

    /// Check orthogonal 2D grid adjacency and 3-tile cluster promotions when a card lands.
    fn apply_grid_combos(&mut self, gx: i32, gy: i32, kind: CardKind) {
        let nbs = crate::map::Map::ortho_neighbors(gx, gy);
        let mut same_nbs: Vec<(i32, i32)> = Vec::new();
        let mut transform_to: Option<(CardKind, &'static str)> = None;

        for nb in nbs {
            if let Some(crate::map::GridCell::Terrain { kind: nk, .. }) = self.map.grid.get(&nb).copied() {
                if nk == kind {
                    same_nbs.push(nb);
                }
                match (kind, nk) {
                    (CardKind::Meadow, CardKind::River) | (CardKind::River, CardKind::Meadow) => {
                        transform_to = Some((CardKind::Swamp, "COMBO: Meadow + River -> Swamp!"));
                    }
                    (CardKind::Desert, CardKind::River) | (CardKind::River, CardKind::Desert) => {
                        transform_to = Some((CardKind::Oasis, "COMBO: Desert + River -> Oasis!"));
                    }
                    (CardKind::Mountain, CardKind::Volcano) | (CardKind::Mountain, CardKind::LavaField) => {
                        transform_to = Some((CardKind::Volcano, "COMBO: Mountain ignites into Volcano!"));
                    }
                    _ => {}
                }
            }
        }

        if let Some((new_kind, msg)) = transform_to {
            if let Some(crate::map::GridCell::Terrain { kind: k, spawn_interval, spawn_timer, .. }) =
                self.map.grid.get_mut(&(gx, gy))
            {
                *k = new_kind;
                let iv = crate::map::hub_spawn_interval(new_kind, 1);
                *spawn_interval = iv;
                *spawn_timer = if iv > 0.0 { iv * 0.6 } else { 0.0 };
            }
            self.log(msg, new_kind.def().palette);
            return;
        }

        // Same-kind orthogonal pairs level up; 3+ connected Mountains/Forests/BurialGrounds promote!
        if !same_nbs.is_empty() {
            if let Some(crate::map::GridCell::Terrain { level, .. }) = self.map.grid.get_mut(&(gx, gy)) {
                *level = (*level + 1).min(MAX_LEVEL);
            }
            if let Some(crate::map::GridCell::Terrain { level, .. }) = self.map.grid.get_mut(&same_nbs[0]) {
                *level = (*level + 1).min(MAX_LEVEL);
            }
            if same_nbs.len() >= 2 {
                let promo = match kind {
                    CardKind::Mountain => Some((CardKind::MountainPeak, "CLUSTER: Mountain Peak formed!")),
                    CardKind::Forest => Some((CardKind::AncientGrove, "CLUSTER: Ancient Grove formed!")),
                    CardKind::BurialGround => Some((CardKind::Necropolis, "CLUSTER: Necropolis rises!")),
                    _ => None,
                };
                if let Some((pk, msg)) = promo {
                    if let Some(crate::map::GridCell::Terrain { kind: k, level, spawn_interval, .. }) =
                        self.map.grid.get_mut(&(gx, gy))
                    {
                        *k = pk;
                        *spawn_interval = crate::map::hub_spawn_interval(pk, *level);
                    }
                    self.log(msg, pk.def().palette);
                }
            }
        }
    }

    /// Place a terrain or structure card into a void slot outside the road.
    pub fn place_card_on_void(&mut self, hand_index: usize, void_id: u32) -> Result<(), String> {
        if self.phase != crate::world::Phase::Expedition && self.phase != crate::world::Phase::Base {
            return Err("Not now.".into());
        }
        let Some(slot) = self.map.void_slots.get(void_id as usize) else {
            return Err("Nowhere to put that.".into());
        };
        if !slot.is_empty() {
            return Err("That void slot is already occupied.".into());
        }
        let kind = match self.deck.take(hand_index) {
            Some(k) => k,
            None => return Err("No card selected.".into()),
        };
        self.map.void_slots[void_id as usize].occupant = crate::map::VoidOccupant::Card {
            kind,
            level: 1,
            day: self.day,
        };
        self.run.cards_placed += 1;
        self.boss_meter += 1.5;
        self.log(
            format!("Placed {} in the void.", kind.name()),
            kind.def().palette,
        );
        Ok(())
    }

    /// Adjacency effects involving `node`, applied once at placement time.
    pub fn apply_placement_combos(&mut self, node: NodeId) {
        let mut fired: Vec<String> = Vec::new();
        let placed_kind = self.map.node(node).kind();

        // Same-kind neighbours level things up. Owned neighbour lists throughout: the
        // effects below mutate the map while reading it.
        if let Some(k) = placed_kind {
            for m in self.map.neighbors(node) {
                if self.map.node(m).kind() == Some(k) {
                    self.bump_level(m);
                    self.bump_level(node);
                    fired.push(format!("{} pair levels up", k.name()));
                }
            }
        }

        for (a, b, rule) in cards::find_adjacency(&self.map) {
            if a != node && b != node {
                continue;
            }
            match rule.effect {
                AdjEffect::LevelBoth => {
                    self.bump_level(a);
                    self.bump_level(b);
                    fired.push(rule.desc.to_string());
                }
                AdjEffect::Grow(kind) => {
                    // Grow onto a random empty neighbour of the pair, if any.
                    let mut candidates: Vec<NodeId> = Vec::new();
                    for n in self.map.neighbors(a).into_iter().chain(self.map.neighbors(b)) {
                        if self.map.node(n).is_empty() && !self.map.node(n).is_campfire() {
                            candidates.push(n);
                        }
                    }
                    if !candidates.is_empty() {
                        let idx = self.rng_terrain.urange(0, candidates.len());
                        let target = candidates[idx.min(candidates.len() - 1)];
                        self.map.node_mut(target).site = Site::Card { kind, level: 1, day: self.day };
                        fired.push(format!("{} grows!", kind.name()));
                    }
                }
                AdjEffect::Boost(_) => fired.push(rule.desc.to_string()),
                AdjEffect::IgniteNeighbours => {
                    for n in self.map.neighbors(a).into_iter().chain(self.map.neighbors(b)) {
                        self.map.node_mut(n).env.fire = 1.0;
                    }
                    fired.push("Fire catches!".to_string());
                }
                AdjEffect::DouseNeighbours => {
                    for n in self.map.neighbors(a).into_iter().chain(self.map.neighbors(b)) {
                        let node_mut = self.map.node_mut(n);
                        node_mut.env.fire = 0.0;
                        node_mut.env.water = 1.0;
                    }
                    fired.push("The flames go out.".to_string());
                }
                AdjEffect::Corrupt(amount) => {
                    for n in self.map.neighbors(a).into_iter().chain(self.map.neighbors(b)) {
                        let e = &mut self.map.nodes[n as usize].env;
                        e.corruption = (e.corruption + amount).min(100);
                    }
                    fired.push(format!("Corruption spreads (+{})", amount));
                }
                AdjEffect::Gift(res, amount) => {
                    self.pool.add(res, amount);
                    fired.push(format!("+{} {}", amount, res.name()));
                }
            }
        }

        for f in fired {
            self.log(f, Palette::Magenta);
        }
    }

    /// Cluster promotion, run at the end of every loop.
    pub fn resolve_clusters(&mut self) {
        for (comp, combo) in cards::find_clusters(&self.map) {
            match combo.result {
                Some(result) => {
                    // Promote the highest-level member; the rest collapse into it.
                    let mut best = comp[0];
                    for &n in &comp {
                        if self.map.node(n).level() > self.map.node(best).level() {
                            best = n;
                        }
                    }
                    for &n in &comp {
                        if n != best {
                            self.map.node_mut(n).site = Site::Empty;
                        }
                    }
                    let level = (self.map.node(best).level() + 1).min(MAX_LEVEL);
                    self.map.node_mut(best).site = Site::Card { kind: result, level, day: self.day };
                    self.log(
                        format!("{} becomes {}!", combo.base.name(), result.name()),
                        result.def().palette,
                    );
                }
                None => {
                    // No upgraded form: the cluster simply gets stronger.
                    for &n in &comp {
                        self.bump_level(n);
                    }
                    self.log(format!("{} grows stronger.", combo.base.name()), Palette::Green);
                }
            }
        }
    }

    fn bump_level(&mut self, node: NodeId) {
        let level = self.map.node(node).level();
        if level > 0 && level < MAX_LEVEL {
            self.map.node_mut(node).bump_level(1);
        }
    }

    /// Combo text for the placement preview panel.
    pub fn preview(&self, node: NodeId, kind: CardKind) -> Vec<String> {
        cards::preview(&self.map, node, kind)
    }

    /// Which resource this tile is currently producing per loop.
    pub fn tile_yield(&self, node: NodeId) -> Option<(ResourceKind, i32)> {
        let (kind, level) = self.map.node(node).card()?;
        let d = kind.def();
        let (res, amount) = d.yield_res?;
        Some((res, amount * level as i32))
    }
}
