//! Thin CPU Control Plane for Towers: SSOT stat math, placement, story inscription & GpuTower export.

use crate::gpu::types::{
    GpuTower, STORY_FLAG_ANTI_AIR, STORY_FLAG_EXPLODE, STORY_FLAG_GLUE, STORY_FLAG_IGNITE,
    STORY_FLAG_WATER,
};
use crate::sim::stories::{compile_tower_stories, StoryFragment, StoryMods};
use crate::sim::world::{BiomeSpec, World};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TowerTypeId {
    Catalog,
    Bookshelf,
    Press,
    Inkwell,
    Lamp,
    Glue,
    Relay,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetMode {
    First,
    Strongest,
    Closest,
    Clumped,
}

pub const TOWER_ORDER: [TowerTypeId; 7] = [
    TowerTypeId::Catalog,
    TowerTypeId::Bookshelf,
    TowerTypeId::Press,
    TowerTypeId::Inkwell,
    TowerTypeId::Lamp,
    TowerTypeId::Glue,
    TowerTypeId::Relay,
];

#[derive(Debug, Clone, Copy)]
pub struct TowerSpec {
    pub id: TowerTypeId,
    pub name: &'static str,
    pub role: &'static str,
    pub cost: u32,
    pub range: f32,
    pub damage: f32,
    pub fire_rate: f32,
    pub knockback: f32,
    pub max_ammo: u32,
    pub anti_air: bool,
    pub is_relay: bool,
    pub unlock_tier: u32,
}

pub fn tower_spec(id: TowerTypeId) -> TowerSpec {
    match id {
        TowerTypeId::Catalog => TowerSpec {
            id,
            name: "Bookmark Tower",
            role: "Spin Bookmarks",
            cost: 60,
            range: 10.2,
            damage: 26.0,
            fire_rate: 1.25,
            knockback: 2.6,
            max_ammo: 28,
            anti_air: true,
            is_relay: false,
            unlock_tier: 1,
        },
        TowerTypeId::Bookshelf => TowerSpec {
            id,
            name: "Oak Bookshelf",
            role: "Knockback Ram",
            cost: 80,
            range: 5.8,
            damage: 22.0,
            fire_rate: 0.42,
            knockback: 13.0,
            max_ammo: 6,
            anti_air: false,
            is_relay: false,
            unlock_tier: 1,
        },
        TowerTypeId::Press => TowerSpec {
            id,
            name: "Bookbinder Press",
            role: "Bind & Slam",
            cost: 115,
            range: 5.2,
            damage: 34.0,
            fire_rate: 0.46,
            knockback: 8.0,
            max_ammo: 5,
            anti_air: false,
            is_relay: false,
            unlock_tier: 1,
        },
        TowerTypeId::Inkwell => TowerSpec {
            id,
            name: "Inkwell Siphon",
            role: "Water Torrent",
            cost: 90,
            range: 6.8,
            damage: 14.0,
            fire_rate: 1.18,
            knockback: 6.0,
            max_ammo: 8,
            anti_air: false,
            is_relay: false,
            unlock_tier: 1,
        },
        TowerTypeId::Lamp => TowerSpec {
            id,
            name: "Brass Lamp",
            role: "Focus Beam",
            cost: 105,
            range: 7.8,
            damage: 36.0,
            fire_rate: 1.0,
            knockback: 0.4,
            max_ammo: 10,
            anti_air: true,
            is_relay: false,
            unlock_tier: 1,
        },
        TowerTypeId::Glue => TowerSpec {
            id,
            name: "Glue Vat",
            role: "Binding AoE",
            cost: 85,
            range: 7.4,
            damage: 16.0,
            fire_rate: 0.66,
            knockback: 1.5,
            max_ammo: 6,
            anti_air: false,
            is_relay: false,
            unlock_tier: 1,
        },
        TowerTypeId::Relay => TowerSpec {
            id,
            name: "Relay Portal",
            role: "Courier Warp",
            cost: 130,
            range: 9.0,
            damage: 0.0,
            fire_rate: 0.0,
            knockback: 0.0,
            max_ammo: 0,
            anti_air: false,
            is_relay: true,
            unlock_tier: 2,
        },
    }
}

#[derive(Debug, Clone, Copy)]
pub struct HeightBoost {
    pub tier: u8,
    pub range_mult: f32,
    pub dmg_mult: f32,
    pub kb_mult: f32,
}

pub fn compute_height_boost(tier: u8) -> HeightBoost {
    let t = tier as f32;
    HeightBoost {
        tier,
        range_mult: 1.0 + t * 0.12,
        dmg_mult: 1.0 + t * 0.15,
        kb_mult: 1.0 + t * 0.10,
    }
}

#[derive(Debug, Clone, Copy)]
pub struct ComputedTowerStats {
    pub boost: HeightBoost,
    pub compiled: StoryMods,
    pub damage: f32,
    pub range: f32,
    pub fire_rate: f32,
    pub knockback: f32,
    pub max_ammo: u32,
    pub anti_air: bool,
}

pub fn compute_tower_stats(
    spec: TowerSpec,
    tier: u8,
    biome: BiomeSpec,
    story_slots: &crate::sim::stories::Verses,
) -> ComputedTowerStats {
    let boost = compute_height_boost(tier);
    let compiled = compile_tower_stories(story_slots);
    let is_fireish = spec.id == TowerTypeId::Lamp || compiled.ignite || compiled.swell_explode;
    let biome_dmg = if is_fireish { biome.fire_dmg_mult } else { 1.0 };

    let max_ammo = if spec.is_relay {
        0
    } else if let Some(fm) = compiled.force_mag {
        fm.max(1)
    } else {
        (spec.max_ammo as i32 + compiled.ammo_delta).max(1) as u32
    };

    ComputedTowerStats {
        boost,
        compiled,
        damage: spec.damage * boost.dmg_mult * compiled.dmg_mult * biome_dmg,
        range: spec.range * boost.range_mult * compiled.range_mult,
        fire_rate: (spec.fire_rate * compiled.rate_mult * biome.tower_rate_mult).max(0.18),
        knockback: spec.knockback * boost.kb_mult * compiled.kb_mult,
        max_ammo,
        anti_air: spec.anti_air || compiled.grant_anti_air,
    }
}

pub const PAGES_PER_BOUND_STORY: u32 = 70;

pub struct Tower {
    pub gpu_slot: usize,
    pub id: u32,
    pub type_id: TowerTypeId,
    pub spec: TowerSpec,
    pub biome: BiomeSpec,
    pub gx: i32,
    pub gz: i32,
    pub wx: f32,
    pub wy: f32,
    pub wz: f32,
    pub tier: u8,
    pub spent: u32,
    pub sell_value: u32,
    pub story_slots: crate::sim::stories::Verses,
    pub stats: ComputedTowerStats,
    pub target_mode: TargetMode,
    pub aim_yaw: f32,
    pub bind_progress: u32,
    pub hold_harvest: bool,
    pub rise_anim: f32,
    pub sold: bool,
}

impl Tower {
    pub fn to_gpu_tower(&self) -> GpuTower {
        let mut sflags = if self.hold_harvest {64u32} else {0u32};
        if self.stats.anti_air {
            sflags |= STORY_FLAG_ANTI_AIR;
        }
        if self.stats.compiled.ignite {
            sflags |= STORY_FLAG_IGNITE;
        }
        if self.stats.compiled.apply_glue {
            sflags |= STORY_FLAG_GLUE;
        }
        if self.stats.compiled.splash_water {
            sflags |= STORY_FLAG_WATER;
        }
        if self.stats.compiled.swell_explode {
            sflags |= STORY_FLAG_EXPLODE;
        }
        let type_u32 = match self.type_id {
            TowerTypeId::Catalog => 0,
            TowerTypeId::Bookshelf => 1,
            TowerTypeId::Press => 2,
            TowerTypeId::Inkwell => 3,
            TowerTypeId::Lamp => 4,
            TowerTypeId::Glue => 5,
            TowerTypeId::Relay => 6,
        };
        let mode_u32 = match self.target_mode {
            TargetMode::First => 0,
            TargetMode::Strongest => 1,
            TargetMode::Closest => 2,
            TargetMode::Clumped => 3,
        };
        GpuTower {
            pos_range: [self.wx, self.wy, self.wz, self.stats.range],
            stats: [
                self.stats.damage,
                self.stats.fire_rate,
                self.stats.knockback,
                0.0,
            ],
            ammo_aim: [
                self.stats.max_ammo as f32,
                self.stats.max_ammo as f32,
                self.aim_yaw,
                self.stats.compiled.aoe_radius,
            ],
            flags: [
                type_u32,
                mode_u32,
                sflags,
                (self.id << 8) | self.stats.compiled.extra_shots.min(255),
            ],
        }
    }
}

pub struct TowerManager {
    pub towers: Vec<Tower>,
    pub dirty: bool,
    next_id: u32,
}

impl Default for TowerManager {
    fn default() -> Self {
        Self::new()
    }
}

impl TowerManager {
    pub fn new() -> Self {
        Self {
            towers: Vec::new(),
            dirty: true,
            next_id: 1,
        }
    }

    pub fn effective_build_cost(world: &World, type_id: TowerTypeId, gx: i32, gz: i32) -> u32 {
        let spec = tower_spec(type_id);
        let biome = world.get_biome_at_cell(gx, gz);
        (spec.cost as f32 * biome.build_cost_mult).round() as u32
    }

    pub fn place_tower(
        &mut self,
        world: &mut World,
        type_id: TowerTypeId,
        gx: i32,
        gz: i32,
        actual_cost: Option<u32>,
    ) -> Option<u32> {
        if !world.can_build_at_cell(gx, gz) || world.great_book.tier < tower_spec(type_id).unlock_tier {
            return None;
        }
        let gpu_slot = (0..crate::gpu::types::MAX_GPU_TOWERS as usize)
            .find(|slot| self.towers.iter().all(|t| t.gpu_slot != *slot))?;
        let spec = tower_spec(type_id);
        let (wx, wz) = World::cell_to_world(gx, gz);
        let wy = world.get_height_at(wx, wz);
        let tier = world.get_elevation_tier_at_cell(gx, gz);
        let biome = world.get_biome_at_cell(gx, gz);
        let is_nexus = world.get_cell(gx, gz).is_some_and(|c| c.is_nexus);
        let story_slots = [None;5];
        let mut stats = compute_tower_stats(spec, tier, biome, &story_slots);
        if is_nexus {
            stats.range *= 1.15;
            stats.fire_rate *= 1.15;
        }
        let spent = actual_cost.unwrap_or(spec.cost);
        let id = self.next_id;
        self.next_id += 1;

        world.set_occupied(gx, gz, true);
        self.towers.push(Tower {
            gpu_slot,
            id,
            type_id,
            spec,
            biome,
            gx,
            gz,
            wx,
            wy,
            wz,
            tier,
            spent,
            sell_value: (spent as f32 * 0.72).round() as u32,
            story_slots,
            stats,
            target_mode: TargetMode::First,
            aim_yaw: 0.0,
            bind_progress: 0,
            hold_harvest: false,
            rise_anim: 1.0,
            sold: false,
        });
        self.dirty = true;
        Some(id)
    }

    pub fn preview_tower_stats(
        &self,
        world: &World,
        tower_idx: usize,
        slot_idx: usize,
        candidate: Option<StoryFragment>,
    ) -> Option<ComputedTowerStats> {
        let t = self.towers.get(tower_idx)?;
        let mut simulated = t.story_slots;
        if slot_idx < simulated.len() {
            simulated[slot_idx] = candidate;
        }
        let mut after = compute_tower_stats(t.spec, t.tier, t.biome, &simulated);
        if world.get_cell(t.gx, t.gz).is_some_and(|c| c.is_nexus) {
            after.range *= 1.15;
            after.fire_rate *= 1.15;
        }
        Some(after)
    }

    pub fn inscribe_story(
        &mut self,
        world: &World,
        tower_idx: usize,
        slot_idx: usize,
        story: StoryFragment,
    ) -> Option<StoryFragment> {
        let t = self.towers.get_mut(tower_idx)?;
        if !crate::sim::stories::is_story_compatible(story.arch_id, t.type_id)
            || !crate::sim::stories::fits(&t.story_slots, slot_idx, story)
        {
            return None;
        }
        let replaced = t.story_slots[slot_idx];
        if let Some(old) = replaced {
            t.spent = t.spent.saturating_sub(old.cost);
        }
        t.story_slots[slot_idx] = Some(story);
        t.spent += story.cost;
        Self::refresh_stats(t, world);
        self.dirty = true;
        replaced
    }

    pub fn move_verse(&mut self, world: &World, index: usize, slot: usize) {
        let Some(t) = self.towers.get_mut(index) else { return };
        if slot == 0 || slot >= t.story_slots.len() {
            return;
        }
        t.story_slots.swap(slot, slot - 1);
        Self::refresh_stats(t, world);
        self.dirty = true;
    }

    pub fn erase_story(&mut self, world: &World, tower_idx: usize, slot_idx: usize) -> Option<StoryFragment> {
        let t = self.towers.get_mut(tower_idx)?;
        if slot_idx >= t.story_slots.len() {
            return None;
        }
        let removed = t.story_slots[slot_idx].take()?;
        t.story_slots[slot_idx..].rotate_left(1);
        t.spent = t.spent.saturating_sub(removed.cost);
        Self::refresh_stats(t, world);
        self.dirty = true;
        Some(removed)
    }

    pub fn sell_tower(&mut self, world: &mut World, tower_idx: usize) -> u32 {
        if tower_idx >= self.towers.len() {
            return 0;
        }
        let mut t = self.towers.swap_remove(tower_idx);
        t.sold = true;
        world.set_occupied(t.gx, t.gz, false);
        self.dirty = true;
        t.sell_value
    }

    fn refresh_stats(t: &mut Tower, world: &World) {
        t.tier = world.get_elevation_tier_at_cell(t.gx, t.gz);
        t.biome = world.get_biome_at_cell(t.gx, t.gz);
        t.stats = compute_tower_stats(t.spec, t.tier, t.biome, &t.story_slots);
        if world.get_cell(t.gx, t.gz).is_some_and(|c| c.is_nexus) {
            t.stats.range *= 1.15;
            t.stats.fire_rate *= 1.15;
        }
        t.sell_value = (t.spent as f32 * 0.72).round() as u32;
    }

    pub fn step_animations(&mut self, dt: f32) {
        for t in &mut self.towers {
            if t.rise_anim > 0.0 {
                t.rise_anim = (t.rise_anim - dt / 0.45).max(0.0);
            }
        }
    }

    pub fn collect_gpu_towers(&self, out: &mut Vec<GpuTower>) {
        out.clear();
        for t in &self.towers {
            if !t.sold {
                while out.len() <= t.gpu_slot {
                    let mut empty = t.to_gpu_tower();
                    empty.flags = [255, 0, 0, 0];
                    out.push(empty);
                }
                let mut config = t.to_gpu_tower();
                if self.towers.iter().any(|r| r.spec.is_relay && (r.wx-t.wx).hypot(r.wz-t.wz)<=r.stats.range) {
                    config.flags[2] |= 32;
                }
                out[t.gpu_slot] = config;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::rng::Mulberry32;

    #[test]
    fn selling_another_tower_preserves_press_slot_and_generation() {
        let mut world = World::new(1337, &mut Mulberry32::new(1));
        let mut manager = TowerManager::new();
        let sites: Vec<_> = world
            .cells
            .keys()
            .copied()
            .filter(|&(x, z)| world.can_build_at_cell(x, z))
            .take(2)
            .collect();
        for &(x, z) in &sites {
            manager.place_tower(&mut world, TowerTypeId::Press, x, z, None).unwrap();
        }
        let original = manager.towers[0].id;
        let keep = manager.towers[1].id;
        manager.sell_tower(&mut world, 0);
        let mut gpu = Vec::new();
        manager.collect_gpu_towers(&mut gpu);
        assert_eq!(gpu[0].flags[0], 255);
        assert_eq!(gpu[1].flags[3] >> 8, keep);
        manager
            .place_tower(&mut world, TowerTypeId::Press, sites[0].0, sites[0].1, None)
            .unwrap();
        manager.collect_gpu_towers(&mut gpu);
        assert_ne!(gpu[0].flags[3] >> 8, original);
        assert_eq!(gpu[1].flags[3] >> 8, keep);
    }
}
