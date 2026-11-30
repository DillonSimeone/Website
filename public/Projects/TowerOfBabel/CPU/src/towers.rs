//! Towers, unified stat computation, targeting modes & projectile simulation.

use crate::books::{BookStepEvents, BookSwarm, BookTypeId};
use crate::couriers::CourierSystem;
use crate::rng::Mulberry32;
use crate::stories::{compile_tower_stories, StoryFragment, StoryMods};
use crate::water::WaterSystem;
use crate::world::{BiomeSpec, World};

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
            fire_rate: 1.55,
            knockback: 2.6,
            max_ammo: 10,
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
            fire_rate: 0.78,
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

/// Single Source of Truth for tower stat calculation (used by both live refresh and UI hover preview).
pub fn compute_tower_stats(
    spec: TowerSpec,
    tier: u8,
    biome: BiomeSpec,
    story_slots: &[Option<StoryFragment>; 3],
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

/// Number of stitched loose pages a Bookbinder Press needs to bind one new StoryFragment.
pub const PAGES_PER_BOUND_STORY: u32 = 70;

#[derive(Debug, Clone, Copy)]
pub struct PressRippleEvent {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub is_story_birth: bool,
}

pub struct Tower {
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
    pub story_slots: [Option<StoryFragment>; 3],
    pub stats: ComputedTowerStats,
    pub target_mode: TargetMode,
    pub cooldown: f32,
    pub ammo: f32,
    pub aim_yaw: f32,
    pub anim_phase: f32,
    pub bind_progress: u32,
    pub press_bind_timer: f32,
    pub press_ripple_fired: bool,
    pub press_stack_pages: Vec<(BookTypeId, u8)>,
    pub lamp_target: Option<[f32; 3]>,
    pub reload_in_flight: bool,
    pub total_damage: f32,
    pub rise_anim: f32,
    pub sold: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum NeedleState {
    Outbound,
    Stitching {
        timer: f32,
        duration: f32,
        page_pos: [f32; 3],
    },
    Returning,
}

pub const ROPE_NODES: usize = 10;

pub struct SewingNeedle {
    pub id: u32,
    pub tower_id: u32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f32,
    pub state: NeedleState,
    pub target_page_id: Option<u32>,
    pub stitched_pages: Vec<(BookTypeId, u8)>,
    pub max_stitch: usize,
    pub rope_nodes: [[f32; 3]; ROPE_NODES],
    pub rope_prev: [[f32; 3]; ROPE_NODES],
}

#[derive(Debug, Clone, Copy)]
pub enum ProjectileKind {
    Dart {
        target_id: u32,
        speed: f32,
        knockback: f32,
        upward: f32,
        weight_mult: f32,
        src_x: f32,
        src_z: f32,
    },
    Water {
        vx: f32,
        vy: f32,
        vz: f32,
        knockback: f32,
        upward: f32,
    },
    Glue {
        vx: f32,
        vy: f32,
        vz: f32,
    },
}

pub struct Projectile {
    pub tower_id: u32,
    pub compiled: StoryMods,
    pub damage: f32,
    pub knockback: f32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub life: f32,
    pub kind: ProjectileKind,
}

pub struct TowerManager {
    pub towers: Vec<Tower>,
    pub projectiles: Vec<Projectile>,
    pub needles: Vec<SewingNeedle>,
    pub bound_bookmarks_earned: u32,
    pub bound_story_positions: Vec<[f32; 3]>,
    pub press_ripples: Vec<PressRippleEvent>,
    next_id: u32,
    next_needle_id: u32,
    scratch_targets: Vec<(usize, f32)>,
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
            projectiles: Vec::new(),
            needles: Vec::new(),
            bound_bookmarks_earned: 0,
            bound_story_positions: Vec::new(),
            press_ripples: Vec::new(),
            next_id: 1,
            next_needle_id: 1,
            scratch_targets: Vec::with_capacity(64),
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
        if !world.can_build_at_cell(gx, gz) {
            return None;
        }
        let spec = tower_spec(type_id);
        let (wx, wz) = World::cell_to_world(gx, gz);
        let wy = world.get_height_at(wx, wz);
        let tier = world.get_elevation_tier_at_cell(gx, gz);
        let biome = world.get_biome_at_cell(gx, gz);
        let is_nexus = world.get_cell(gx, gz).is_some_and(|c| c.is_nexus);
        let story_slots = [None, None, None];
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
            cooldown: 0.0,
            ammo: stats.max_ammo as f32,
            aim_yaw: 0.0,
            anim_phase: 0.0,
            bind_progress: 0,
            press_bind_timer: 0.0,
            press_ripple_fired: false,
            press_stack_pages: Vec::new(),
            lamp_target: None,
            reload_in_flight: false,
            total_damage: 0.0,
            rise_anim: 1.0,
            sold: false,
        });
        Some(id)
    }

    pub fn preview_tower_stats(
        &self,
        tower_idx: usize,
        slot_idx: usize,
        candidate: Option<StoryFragment>,
    ) -> Option<ComputedTowerStats> {
        let t = self.towers.get(tower_idx)?;
        let mut simulated = t.story_slots;
        if slot_idx < 3 {
            simulated[slot_idx] = candidate;
        }
        Some(compute_tower_stats(t.spec, t.tier, t.biome, &simulated))
    }

    pub fn inscribe_story_by_id(
        &mut self,
        world: &World,
        tower_id: u32,
        slot_idx: usize,
        story: StoryFragment,
    ) -> Option<StoryFragment> {
        let idx = self.towers.iter().position(|t| t.id == tower_id)?;
        let t = &mut self.towers[idx];
        if t.spec.is_relay || slot_idx >= 3 {
            return None;
        }
        let replaced = t.story_slots[slot_idx];
        if let Some(old) = replaced {
            t.spent = t.spent.saturating_sub(old.cost).max(t.spec.cost);
        }
        t.story_slots[slot_idx] = Some(story);
        t.spent += story.cost;
        Self::refresh_stats(t, world);
        replaced
    }

    pub fn erase_story(&mut self, world: &World, tower_idx: usize, slot_idx: usize) -> Option<StoryFragment> {
        let t = self.towers.get_mut(tower_idx)?;
        if slot_idx >= 3 {
            return None;
        }
        let removed = t.story_slots[slot_idx].take()?;
        t.spent = t.spent.saturating_sub(removed.cost).max(t.spec.cost);
        Self::refresh_stats(t, world);
        Some(removed)
    }

    pub fn sell_tower(&mut self, world: &mut World, tower_idx: usize) -> u32 {
        if tower_idx >= self.towers.len() {
            return 0;
        }
        let mut t = self.towers.swap_remove(tower_idx);
        t.sold = true;
        world.set_occupied(t.gx, t.gz, false);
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
        t.ammo = if t.ammo > 0.0 {
            t.ammo.min(t.stats.max_ammo as f32)
        } else {
            t.stats.max_ammo as f32
        };
        t.sell_value = (t.spent as f32 * 0.72).round() as u32;
    }

    fn pick_targets(&mut self, tower_idx: usize, swarm: &BookSwarm, count: usize) {
        self.scratch_targets.clear();
        let t = &self.towers[tower_idx];
        let r2 = t.stats.range * t.stats.range;
        let wx = t.wx;
        let wz = t.wz;
        let anti_air = t.stats.anti_air;
        let mode = t.target_mode;

        for (i, b) in swarm.books.iter().enumerate() {
            if b.dead || b.falling || (b.spec.flying && !anti_air) {
                continue;
            }
            let d2 = (b.x - wx).powi(2) + (b.z - wz).powi(2);
            if d2 > r2 {
                continue;
            }
            let score = match mode {
                TargetMode::First => -b.x.hypot(b.z),
                TargetMode::Strongest => b.hp * 10.0 - b.x.hypot(b.z),
                TargetMode::Closest => -d2,
                TargetMode::Clumped => {
                    let n = swarm
                        .books
                        .iter()
                        .filter(|o| !o.dead && !o.falling && (o.x - b.x).powi(2) + (o.z - b.z).powi(2) < 5.0)
                        .count();
                    n as f32 * 10.0 - b.x.hypot(b.z)
                }
            };
            self.scratch_targets.push((i, score));
        }
        self.scratch_targets
            .sort_by(|a, b| b.1.total_cmp(&a.1));
        if self.scratch_targets.len() > count {
            self.scratch_targets.truncate(count);
        }
    }

    fn apply_story_on_hit(
        compiled: &StoryMods,
        book_idx: usize,
        hit_x: f32,
        hit_z: f32,
        swarm: &mut BookSwarm,
        water: &mut WaterSystem,
        world: &World,
    ) {
        let Some(b) = swarm.books.get_mut(book_idx) else {
            return;
        };
        if compiled.ignite && b.wet_timer <= 0.0 {
            b.burn_timer = b.burn_timer.max(3.0);
            b.burn_dps = b.burn_dps.max(12.0);
        }
        if compiled.apply_glue {
            b.glue_timer = b.glue_timer.max(3.6);
        }
        if compiled.splash_water {
            water.add_water(world, hit_x, hit_z, 0.35, 1.8);
            b.wet_timer = b.wet_timer.max(3.2);
        }
    }

    fn trigger_flame_explosion(
        compiled: &StoryMods,
        damage: f32,
        knockback: f32,
        wx: f32,
        wz: f32,
        swarm: &mut BookSwarm,
        world: &World,
        rng: &mut Mulberry32,
        events: &mut BookStepEvents,
    ) {
        let r = if compiled.aoe_radius > 0.0 {
            compiled.aoe_radius
        } else {
            2.8
        };
        for idx in 0..swarm.books.len() {
            let (dead, falling, dx, dz) = {
                let b = &swarm.books[idx];
                (b.dead, b.falling, b.x - wx, b.z - wz)
            };
            if dead || falling {
                continue;
            }
            let dist = dx.hypot(dz);
            if dist > r {
                continue;
            }
            let falloff = 1.0 - (dist / r) * 0.45;
            let (nx, nz) = if dist > 0.05 {
                (dx / dist, dz / dist)
            } else {
                (rng.next_f32() - 0.5, rng.next_f32() - 0.5)
            };
            swarm.apply_damage(
                idx,
                damage * 0.85 * falloff,
                nx * knockback * 1.4 * falloff,
                (4.2 + compiled.upward_boost) * falloff,
                nz * knockback * 1.4 * falloff,
                rng,
                events,
                world,
            );
            if let Some(b) = swarm.books.get_mut(idx) {
                if !b.dead && b.wet_timer <= 0.0 {
                    b.burn_timer = b.burn_timer.max(3.4);
                    b.burn_dps = b.burn_dps.max(15.0);
                }
            }
        }
    }

    pub fn update(
        &mut self,
        dt: f32,
        world: &mut World,
        water: &mut WaterSystem,
        swarm: &mut BookSwarm,
        couriers: &mut CourierSystem,
        active_combat: bool,
        rng: &mut Mulberry32,
        book_events: &mut BookStepEvents,
    ) {
        // Collect relay indices once without cloning Tower structs
        let mut relay_indices = Vec::new();
        for (idx, t) in self.towers.iter().enumerate() {
            if t.spec.is_relay {
                relay_indices.push(idx);
            }
        }

        for t_idx in 0..self.towers.len() {
            let cur_y = world.get_height_at(self.towers[t_idx].wx, self.towers[t_idx].wz);
            self.towers[t_idx].wy = cur_y;
            if self.towers[t_idx].rise_anim > 0.0 {
                self.towers[t_idx].rise_anim = (self.towers[t_idx].rise_anim - dt / 0.45).max(0.0);
            }
            if self.towers[t_idx].spec.is_relay || self.towers[t_idx].type_id == TowerTypeId::Press {
                self.towers[t_idx].anim_phase = (self.towers[t_idx].anim_phase - dt * 3.8).max(0.0);
                continue;
            }

            if self.towers[t_idx].ammo <= (self.towers[t_idx].stats.max_ammo as f32 * 0.35).max(0.0)
                && !self.towers[t_idx].reload_in_flight
            {
                // Temporarily borrow relays via split_at_mut or collect coordinates
                let relay_coords: Vec<(f32, f32, f32)> = relay_indices
                    .iter()
                    .map(|&ri| (self.towers[ri].wx, self.towers[ri].wy, self.towers[ri].wz))
                    .collect();
                let t = &mut self.towers[t_idx];
                if !t.reload_in_flight
                    && couriers.couriers.len() < crate::couriers::MAX_COURIERS.min(world.great_book.max_couriers)
                {
                    let borrowed = world.great_book.borrow_shelf_book(rng);
                    let (shelf_slot, ox, oy, oz, color_hex) = match borrowed {
                        Some((idx, sb)) => (Some(idx), sb.world_x, sb.world_y, sb.world_z, sb.default_color),
                        None => (None, world.heart_x, world.great_book.summit_y, world.heart_z, 0xffd778),
                    };
                    let mut start_x = ox;
                    let mut start_y = oy;
                    let mut start_z = oz;
                    let mut best_dist = (t.wx - ox).hypot(t.wz - oz);
                    for (rx, ry, rz) in relay_coords {
                        let d = (t.wx - rx).hypot(t.wz - rz);
                        if d + 2.5 < best_dist {
                            best_dist = d;
                            start_x = rx;
                            start_y = ry + 2.1;
                            start_z = rz;
                        }
                    }
                    let base_speed = 10.2 * world.great_book.courier_speed_mult;
                    let duration = (best_dist / base_speed).max(0.30);
                    t.reload_in_flight = true;
                    couriers.couriers.push(crate::couriers::Courier {
                        kind: crate::couriers::CourierKind::Reload {
                            tower_id: t.id,
                            shelf_slot,
                            returning: false,
                        },
                        color_hex,
                        sx: start_x,
                        sy: start_y,
                        sz: start_z,
                        tx: t.wx,
                        ty: t.wy + 2.0,
                        tz: t.wz,
                        x: start_x,
                        y: start_y,
                        z: start_z,
                        prev_x: start_x,
                        prev_y: start_y,
                        prev_z: start_z,
                        t: 0.0,
                        duration,
                    });
                }
            }

            self.towers[t_idx].anim_phase = (self.towers[t_idx].anim_phase - dt * 3.8).max(0.0);
            self.towers[t_idx].lamp_target = None;

            let shots = 1 + self.towers[t_idx].stats.compiled.extra_shots as usize;
            self.pick_targets(t_idx, swarm, shots);
            if self.scratch_targets.is_empty() {
                self.towers[t_idx].cooldown -= dt;
                continue;
            }

            {
                let trg = &swarm.books[self.scratch_targets[0].0];
                if self.towers[t_idx].type_id != TowerTypeId::Press {
                    self.towers[t_idx].aim_yaw = (trg.x - self.towers[t_idx].wx).atan2(trg.z - self.towers[t_idx].wz);
                }
            }

            if self.towers[t_idx].type_id == TowerTypeId::Lamp {
                if self.towers[t_idx].ammo > 0.05 {
                    self.towers[t_idx].ammo = (self.towers[t_idx].ammo - dt * 1.1).max(0.0);
                    let target_idx = self.scratch_targets[0].0;
                    let (tx, ty, tz) = (swarm.books[target_idx].x, swarm.books[target_idx].y, swarm.books[target_idx].z);
                    self.towers[t_idx].lamp_target = Some([tx, ty, tz]);
                    let wet_mod = if swarm.books[target_idx].wet_timer > 0.0 { 0.45 } else { 1.15 };
                    let dmg = self.towers[t_idx].stats.damage * wet_mod * dt;
                    self.towers[t_idx].total_damage += dmg;
                    let compiled = self.towers[t_idx].stats.compiled;
                    let rx = (rng.next_f32() - 0.5) * 3.2;
                    let rz = (rng.next_f32() - 0.5) * 3.2;
                    swarm.apply_damage(target_idx, dmg, rx, 0.0, rz, rng, book_events, world);
                    if let Some(b) = swarm.books.get_mut(target_idx) {
                        if !b.dead {
                            b.thrash_timer = 0.38;
                            if b.wet_timer <= 0.0 {
                                b.burn_timer = 2.4;
                                b.burn_dps = 12.0;
                            }
                        }
                    }
                    let (hx, hz) = (swarm.books[target_idx].x, swarm.books[target_idx].z);
                    Self::apply_story_on_hit(&compiled, target_idx, hx, hz, swarm, water, world);
                }
                continue;
            }

            self.towers[t_idx].cooldown -= dt;
            if self.towers[t_idx].cooldown <= 0.0 && self.towers[t_idx].ammo >= 1.0 {
                let fire_rate = self.towers[t_idx].stats.fire_rate;
                self.towers[t_idx].cooldown = 1.0 / fire_rate;
                self.towers[t_idx].ammo = (self.towers[t_idx].ammo - 1.0).max(0.0);
                self.towers[t_idx].anim_phase = 1.0;

                let t_id = self.towers[t_idx].id;
                let t_type = self.towers[t_idx].type_id;
                let t_wx = self.towers[t_idx].wx;
                let t_wy = self.towers[t_idx].wy;
                let t_wz = self.towers[t_idx].wz;
                let stats = self.towers[t_idx].stats;
                let primary_idx = self.scratch_targets[0].0;
                let (prim_x, prim_z) = (swarm.books[primary_idx].x, swarm.books[primary_idx].z);

                match t_type {
                    TowerTypeId::Catalog => {
                        for s in 0..shots {
                            let trg_idx = self.scratch_targets[s % self.scratch_targets.len()].0;
                            let trg_id = swarm.books[trg_idx].id;
                            self.projectiles.push(Projectile {
                                tower_id: t_id,
                                compiled: stats.compiled,
                                damage: stats.damage,
                                knockback: stats.knockback,
                                x: t_wx,
                                y: t_wy + 1.84,
                                z: t_wz,
                                life: 1.8,
                                kind: ProjectileKind::Dart {
                                    target_id: trg_id,
                                    speed: if stats.compiled.swell_explode { 17.0 } else { 26.0 },
                                    knockback: stats.knockback,
                                    upward: 1.2 + stats.compiled.upward_boost,
                                    weight_mult: stats.compiled.dart_weight_mult,
                                    src_x: t_wx,
                                    src_z: t_wz,
                                },
                            });
                        }
                    }
                    TowerTypeId::Bookshelf => {
                        let aim_len = (prim_x - t_wx).hypot(prim_z - t_wz).max(1.0);
                        let nx = (prim_x - t_wx) / aim_len;
                        let nz = (prim_z - t_wz) / aim_len;
                        for b_idx in 0..swarm.books.len() {
                            let (skip, bx, bz) = {
                                let b = &swarm.books[b_idx];
                                (b.dead || b.falling || (b.spec.flying && !stats.anti_air), b.x, b.z)
                            };
                            if skip {
                                continue;
                            }
                            let dx = bx - t_wx;
                            let dz = bz - t_wz;
                            let dist = dx.hypot(dz);
                            if dist > stats.range * 1.1 || (dx * nx + dz * nz) / dist.max(1.0) < 0.28 {
                                continue;
                            }
                            let away_len = bx.hypot(bz).max(1.0);
                            let imp_x = (nx * 0.68 + (bx / away_len) * 0.32) * stats.knockback;
                            let imp_z = (nz * 0.68 + (bz / away_len) * 0.32) * stats.knockback;
                            swarm.apply_damage(
                                b_idx,
                                stats.damage,
                                imp_x,
                                stats.knockback * 0.44 + stats.compiled.upward_boost,
                                imp_z,
                                rng,
                                book_events,
                                world,
                            );
                            self.towers[t_idx].total_damage += stats.damage;
                            Self::apply_story_on_hit(&stats.compiled, b_idx, bx, bz, swarm, water, world);
                        }
                        if stats.compiled.swell_explode {
                            Self::trigger_flame_explosion(
                                &stats.compiled,
                                stats.damage,
                                stats.knockback,
                                prim_x,
                                prim_z,
                                swarm,
                                world,
                                rng,
                                book_events,
                            );
                        }
                    }
                    TowerTypeId::Press => {
                        let slam_r = 2.7 + if stats.compiled.aoe_radius > 0.0 { 0.8 } else { 0.0 };
                        world.deform_terrain(prim_x, prim_z, slam_r, -0.38, 0.42, true);
                        for b_idx in 0..swarm.books.len() {
                            let (skip, bx, bz) = {
                                let b = &swarm.books[b_idx];
                                (b.dead || b.falling || (b.spec.flying && !stats.anti_air), b.x, b.z)
                            };
                            if skip {
                                continue;
                            }
                            let dx = bx - prim_x;
                            let dz = bz - prim_z;
                            let dist = dx.hypot(dz);
                            if dist > slam_r {
                                continue;
                            }
                            let falloff = 1.0 - (dist / slam_r) * 0.45;
                            let (dir_x, dir_z) = if dist > 0.05 {
                                (dx / dist, dz / dist)
                            } else {
                                (rng.next_f32() - 0.5, rng.next_f32() - 0.5)
                            };
                            swarm.apply_damage(
                                b_idx,
                                stats.damage * falloff,
                                dir_x * stats.knockback * falloff,
                                (5.6 + stats.compiled.upward_boost) * falloff,
                                dir_z * stats.knockback * falloff,
                                rng,
                                book_events,
                                world,
                            );
                            self.towers[t_idx].total_damage += stats.damage * falloff;
                            Self::apply_story_on_hit(&stats.compiled, b_idx, prim_x, prim_z, swarm, water, world);
                        }
                    }
                    TowerTypeId::Inkwell | TowerTypeId::Glue => {
                        let is_water = t_type == TowerTypeId::Inkwell;
                        for s in 0..shots {
                            let trg_idx = self.scratch_targets[s % self.scratch_targets.len()].0;
                            let trg = &swarm.books[trg_idx];
                            let dist = (trg.x - t_wx).hypot(trg.z - t_wz);
                            let flight_t = if is_water {
                                (dist / 12.0).clamp(0.28, 0.72)
                            } else {
                                (dist / 11.5).clamp(0.32, 0.78)
                            };
                            let lead = if is_water { 0.65 } else { 0.78 };
                            let pred_x = trg.x + trg.vx * flight_t * lead;
                            let pred_z = trg.z + trg.vz * flight_t * lead;
                            let start_y = t_wy + if is_water { 1.68 } else { 1.52 };
                            let end_y = world.get_height_at(pred_x, pred_z) + 0.15;
                            let g = 14.0;
                            let vx = (pred_x - t_wx) / flight_t;
                            let vy = (end_y - start_y + 0.5 * g * flight_t * flight_t) / flight_t;
                            let vz = (pred_z - t_wz) / flight_t;

                            self.projectiles.push(Projectile {
                                tower_id: t_id,
                                compiled: stats.compiled,
                                damage: stats.damage,
                                knockback: stats.knockback,
                                x: t_wx,
                                y: start_y,
                                z: t_wz,
                                life: flight_t + 0.35,
                                kind: if is_water {
                                    ProjectileKind::Water {
                                        vx,
                                        vy,
                                        vz,
                                        knockback: stats.knockback,
                                        upward: 1.6 + stats.compiled.upward_boost,
                                    }
                                } else {
                                    ProjectileKind::Glue { vx, vy, vz }
                                },
                            });
                        }
                    }
                    TowerTypeId::Lamp | TowerTypeId::Relay => {}
                }
            }
        }

        // Update projectiles
        let mut i = self.projectiles.len();
        while i > 0 {
            i -= 1;
            self.projectiles[i].life -= dt;
            let mut hit = false;

            match self.projectiles[i].kind {
                ProjectileKind::Dart {
                    target_id,
                    speed,
                    knockback,
                    upward,
                    weight_mult,
                    src_x,
                    src_z,
                } => {
                    if self.projectiles[i].life <= 0.0 {
                        hit = true;
                    } else if let Some(t_idx) = swarm.find_index_by_id(target_id) {
                        if swarm.books[t_idx].dead {
                            hit = true;
                        } else {
                            let (tx, ty, tz) = (swarm.books[t_idx].x, swarm.books[t_idx].y, swarm.books[t_idx].z);
                            let dx = tx - self.projectiles[i].x;
                            let dy = ty - self.projectiles[i].y;
                            let dz = tz - self.projectiles[i].z;
                            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                            if dist < 0.72 {
                                let d2 = (tx - src_x).hypot(tz - src_z).max(1.0);
                                let ix = (tx - src_x) / d2;
                                let iz = (tz - src_z) / d2;
                                let compiled = self.projectiles[i].compiled;
                                let dmg = self.projectiles[i].damage;
                                let p_tid = self.projectiles[i].tower_id;
                                let (hit_x, hit_y, hit_z) = (self.projectiles[i].x, self.projectiles[i].y, self.projectiles[i].z);
                                if let Some(t) = self.towers.iter_mut().find(|t| t.id == p_tid) {
                                    t.total_damage += dmg;
                                }
                                swarm.attach_dart(t_idx, hit_x, hit_y, hit_z, dx, dy, dz, weight_mult);
                                swarm.apply_damage(
                                    t_idx,
                                    dmg,
                                    ix * knockback,
                                    upward,
                                    iz * knockback,
                                    rng,
                                    book_events,
                                    world,
                                );
                                Self::apply_story_on_hit(&compiled, t_idx, tx, tz, swarm, water, world);
                                if compiled.swell_explode {
                                    Self::trigger_flame_explosion(
                                        &compiled,
                                        dmg,
                                        knockback,
                                        tx,
                                        tz,
                                        swarm,
                                        world,
                                        rng,
                                        book_events,
                                    );
                                }
                                hit = true;
                            } else {
                                let step = speed * dt;
                                self.projectiles[i].x += (dx / dist) * step;
                                self.projectiles[i].y += (dy / dist) * step;
                                self.projectiles[i].z += (dz / dist) * step;
                            }
                        }
                    } else {
                        hit = true;
                    }
                }
                ProjectileKind::Water {
                    vx,
                    ref mut vy,
                    vz,
                    knockback,
                    upward,
                } => {
                    *vy -= 14.0 * dt;
                    let vy_val = *vy;
                    let p = &mut self.projectiles[i];
                    p.x += vx * dt;
                    p.y += vy_val * dt;
                    p.z += vz * dt;
                    let gy = world.get_height_at(p.x, p.z);
                    if p.y <= gy + 0.15 || p.life <= 0.0 {
                        hit = true;
                        let px = p.x;
                        let pz = p.z;
                        let dmg = p.damage;
                        let p_tid = p.tower_id;
                        let compiled = p.compiled;
                        let mut hit_count = 0u32;
                        water.add_water(world, px, pz, 0.58, 2.2);
                        for b_idx in 0..swarm.books.len() {
                            let (skip, bx, bz) = {
                                let b = &swarm.books[b_idx];
                                (b.dead || b.falling || b.spec.flying, b.x, b.z)
                            };
                            if skip {
                                continue;
                            }
                            let dx = bx - px;
                            let dz = bz - pz;
                            let dist = dx.hypot(dz);
                            if dist < 2.35 {
                                hit_count += 1;
                                swarm.books[b_idx].wet_timer = 4.0;
                                let (nx, nz) = if dist > 0.05 { (dx / dist, dz / dist) } else { (0.0, 0.0) };
                                swarm.apply_damage(
                                    b_idx,
                                    dmg,
                                    nx * knockback,
                                    upward,
                                    nz * knockback,
                                    rng,
                                    book_events,
                                    world,
                                );
                                Self::apply_story_on_hit(&compiled, b_idx, px, pz, swarm, water, world);
                            }
                        }
                        if hit_count > 0 {
                            if let Some(t) = self.towers.iter_mut().find(|t| t.id == p_tid) {
                                t.total_damage += dmg * hit_count as f32;
                            }
                        }
                        if compiled.swell_explode {
                            Self::trigger_flame_explosion(
                                &compiled,
                                dmg,
                                knockback,
                                px,
                                pz,
                                swarm,
                                world,
                                rng,
                                book_events,
                            );
                        }
                    }
                }
                ProjectileKind::Glue { vx, ref mut vy, vz } => {
                    *vy -= 14.0 * dt;
                    let vy_val = *vy;
                    let p = &mut self.projectiles[i];
                    p.x += vx * dt;
                    p.y += vy_val * dt;
                    p.z += vz * dt;
                    let gy = world.get_height_at(p.x, p.z);
                    if p.y <= gy + 0.15 || p.life <= 0.0 {
                        hit = true;
                        let px = p.x;
                        let pz = p.z;
                        let dmg = p.damage;
                        let p_tid = p.tower_id;
                        let kb = p.knockback;
                        let compiled = p.compiled;
                        let mut hit_count = 0u32;
                        for b_idx in 0..swarm.books.len() {
                            let (skip, bx, bz) = {
                                let b = &swarm.books[b_idx];
                                (b.dead || b.falling || b.spec.flying, b.x, b.z)
                            };
                            if skip {
                                continue;
                            }
                            if (bx - px).hypot(bz - pz) < 2.6 {
                                hit_count += 1;
                                swarm.books[b_idx].glue_timer = 4.5;
                                swarm.apply_damage(b_idx, dmg, 0.0, 0.0, 0.0, rng, book_events, world);
                                Self::apply_story_on_hit(&compiled, b_idx, px, pz, swarm, water, world);
                            }
                        }
                        if hit_count > 0 {
                            if let Some(t) = self.towers.iter_mut().find(|t| t.id == p_tid) {
                                t.total_damage += dmg * hit_count as f32;
                            }
                        }
                        if compiled.swell_explode {
                            Self::trigger_flame_explosion(
                                &compiled,
                                dmg,
                                kb,
                                px,
                                pz,
                                swarm,
                                world,
                                rng,
                                book_events,
                            );
                        }
                    }
                }
            }

            if hit {
                self.projectiles.swap_remove(i);
            }
        }

        self.update_sewing_needles(dt, world, water, swarm, active_combat, rng, book_events);
    }

    fn update_sewing_needles(
        &mut self,
        dt: f32,
        world: &mut World,
        water: &mut WaterSystem,
        swarm: &mut BookSwarm,
        active_combat: bool,
        rng: &mut Mulberry32,
        book_events: &mut BookStepEvents,
    ) {
        // 1. Only dispatch new Clockwork Sewing Needles during active waves!
        if active_combat {
            for t in &self.towers {
                if t.sold || t.type_id != TowerTypeId::Press {
                    continue;
                }
                let active_for_tower = self.needles.iter().filter(|n| n.tower_id == t.id).count();
                if active_for_tower >= 2 {
                    continue;
                }
                let search_r2 = (t.stats.range * 2.25).powi(2);
                let mut best_page: Option<(usize, f32)> = None;
                for (pi, p) in swarm.loose_pages.iter().enumerate() {
                    if !p.grounded
                        || p.falling_off
                        || p.claimed_by_needle.is_some()
                        || p.absorbing_into_book.is_some()
                    {
                        continue;
                    }
                    let d2 = (p.x - t.wx).powi(2) + (p.z - t.wz).powi(2);
                    if d2 <= search_r2 && best_page.map_or(true, |(_, bd)| d2 < bd) {
                        best_page = Some((pi, d2));
                    }
                }
                if let Some((pi, _)) = best_page {
                    let nid = self.next_needle_id;
                    self.next_needle_id += 1;
                    let pid = swarm.loose_pages[pi].id;
                    swarm.loose_pages[pi].claimed_by_needle = Some(nid);
                    let spool = [t.wx, t.wy + 2.34, t.wz];
                    self.needles.push(SewingNeedle {
                        id: nid,
                        tower_id: t.id,
                        x: t.wx,
                        y: t.wy + 2.15,
                        z: t.wz,
                        yaw: 0.0,
                        state: NeedleState::Outbound,
                        target_page_id: Some(pid),
                        stitched_pages: Vec::with_capacity(4),
                        max_stitch: 4,
                        rope_nodes: [spool; ROPE_NODES],
                        rope_prev: [spool; ROPE_NODES],
                    });
                }
            }
        }

        // 2. Advance active needles (if wave ended, recall outbound needles smoothly back to Press)
        let mut ni = self.needles.len();
        while ni > 0 {
            ni -= 1;
            let tower_pos = self
                .towers
                .iter()
                .position(|t| t.id == self.needles[ni].tower_id && !t.sold);
            let Some(t_idx) = tower_pos else {
                let nid = self.needles[ni].id;
                for p in &mut swarm.loose_pages {
                    if p.claimed_by_needle == Some(nid) {
                        p.claimed_by_needle = None;
                    }
                }
                self.needles.swap_remove(ni);
                continue;
            };
            let (twx, _twy, twz, search_r2, fire_rate) = {
                let t = &self.towers[t_idx];
                (t.wx, t.wy + 1.15, t.wz, (t.stats.range * 2.25).powi(2), t.stats.fire_rate)
            };

            let n = &mut self.needles[ni];
            if !active_combat && matches!(n.state, NeedleState::Outbound) {
                if let Some(pid) = n.target_page_id.take() {
                    if let Some(p) = swarm.loose_pages.iter_mut().find(|p| p.id == pid) {
                        p.claimed_by_needle = None;
                    }
                }
                n.state = NeedleState::Returning;
            }

            match n.state {
                NeedleState::Outbound => {
                    let target_idx = n
                        .target_page_id
                        .and_then(|pid| {
                            swarm.loose_pages.iter().position(|p| {
                                p.id == pid && p.grounded && !p.falling_off && p.absorbing_into_book.is_none()
                            })
                        });
                    let Some(pi) = target_idx else {
                        let mut next_p: Option<(usize, f32)> = None;
                        if active_combat {
                            for (idx, p) in swarm.loose_pages.iter().enumerate() {
                                if !p.grounded
                                    || p.falling_off
                                    || p.claimed_by_needle.is_some()
                                    || p.absorbing_into_book.is_some()
                                {
                                    continue;
                                }
                                let d2 = (p.x - twx).powi(2) + (p.z - twz).powi(2);
                                if d2 <= search_r2 && next_p.map_or(true, |(_, bd)| d2 < bd) {
                                    next_p = Some((idx, d2));
                                }
                            }
                        }
                        if let Some((idx, _)) = next_p {
                            swarm.loose_pages[idx].claimed_by_needle = Some(n.id);
                            n.target_page_id = Some(swarm.loose_pages[idx].id);
                        } else {
                            n.state = NeedleState::Returning;
                            n.target_page_id = None;
                        }
                        continue;
                    };

                    let (px, py, pz) = (
                        swarm.loose_pages[pi].x,
                        swarm.loose_pages[pi].y + 0.12,
                        swarm.loose_pages[pi].z,
                    );
                    let dx = px - n.x;
                    let dz = pz - n.z;
                    let dist = dx.hypot(dz);
                    if dist > 0.02 {
                        n.yaw = dx.atan2(dz);
                    }
                    let step = (7.2 + fire_rate * 2.6) * dt;
                    if dist <= step + 0.30 {
                        let stitch_dur = (0.52 / fire_rate.max(0.25)).clamp(0.14, 0.72);
                        n.x = px;
                        n.y = py;
                        n.z = pz;
                        n.state = NeedleState::Stitching {
                            timer: 0.0,
                            duration: stitch_dur,
                            page_pos: [px, py, pz],
                        };
                    } else {
                        n.x += (dx / dist) * step;
                        n.z += (dz / dist) * step;
                        n.y = world.get_height_at(n.x, n.z) + 0.34;
                    }
                }
                NeedleState::Stitching {
                    ref mut timer,
                    duration,
                    page_pos,
                } => {
                    *timer += dt;
                    let u = (*timer / duration).clamp(0.0, 1.0);
                    // Pierce vertically up and down through the edge of the page like real hand-stitching!
                    let plunge = (u * std::f32::consts::TAU * 2.5).sin();
                    let along = (u - 0.5) * 0.42;
                    n.x = page_pos[0] + n.yaw.cos() * 0.22 + n.yaw.sin() * along;
                    n.z = page_pos[2] - n.yaw.sin() * 0.22 + n.yaw.cos() * along;
                    n.y = page_pos[1] + 0.16 + plunge * 0.34;

                    if *timer >= duration {
                        if let Some(pid) = n.target_page_id {
                            if let Some(pi) = swarm.loose_pages.iter().position(|p| p.id == pid) {
                                let removed = swarm.loose_pages.swap_remove(pi);
                                n.stitched_pages.push((removed.species, removed.variant));
                            }
                        }
                        n.target_page_id = None;

                        if active_combat && n.stitched_pages.len() < n.max_stitch {
                            let mut next_p: Option<(usize, f32)> = None;
                            for (idx, p) in swarm.loose_pages.iter().enumerate() {
                                if !p.grounded
                                    || p.falling_off
                                    || p.claimed_by_needle.is_some()
                                    || p.absorbing_into_book.is_some()
                                {
                                    continue;
                                }
                                let d2_tower = (p.x - twx).powi(2) + (p.z - twz).powi(2);
                                if d2_tower > search_r2 {
                                    continue;
                                }
                                let d2 = (p.x - n.x).powi(2) + (p.z - n.z).powi(2);
                                if next_p.map_or(true, |(_, bd)| d2 < bd) {
                                    next_p = Some((idx, d2));
                                }
                            }
                            if let Some((idx, _)) = next_p {
                                swarm.loose_pages[idx].claimed_by_needle = Some(n.id);
                                n.target_page_id = Some(swarm.loose_pages[idx].id);
                                n.state = NeedleState::Outbound;
                            } else {
                                n.state = NeedleState::Returning;
                            }
                        } else {
                            n.state = NeedleState::Returning;
                        }
                    }
                }
                NeedleState::Returning => {
                    let dx = twx - n.x;
                    let dz = twz - n.z;
                    let dist = dx.hypot(dz);
                    if dist > 0.02 {
                        n.yaw = dx.atan2(dz);
                    }
                    let step = (6.6 + fire_rate * 2.0) * dt;
                    if dist <= step + 0.45 {
                        let stitched = n.stitched_pages.len() as u32;
                        let t = &mut self.towers[t_idx];
                        if stitched > 0 {
                            // Stack the needle's stitched pages visibly inside the Press platen
                            t.press_stack_pages.extend(n.stitched_pages.drain(..));
                            if t.press_stack_pages.len() > 12 {
                                let excess = t.press_stack_pages.len() - 12;
                                t.press_stack_pages.drain(0..excess);
                            }
                            self.bound_bookmarks_earned += stitched * 2;
                            t.bind_progress += stitched;
                            // Only press down once the Press has collected the full 70 pages for a bound tome!
                            if t.bind_progress >= PAGES_PER_BOUND_STORY && t.press_bind_timer <= 0.0 {
                                t.press_bind_timer = 1.50;
                                t.press_ripple_fired = false;
                                t.anim_phase = 1.0;
                            }
                        }
                        self.needles.swap_remove(ni);
                    } else {
                        n.x += (dx / dist) * step;
                        n.z += (dz / dist) * step;
                        n.y = world.get_height_at(n.x, n.z) + 0.38;
                    }
                }
            }
        }

        // 2b. Simulate real Verlet string physics with terrain, Great Book, and tower collision!
        let dt_clamped = dt.min(0.033);
        let grav = -9.2 * dt_clamped * dt_clamped;
        let wind_x = world.wind_dir[0] * world.wind_speed * 0.45 * dt_clamped * dt_clamped;
        let wind_z = world.wind_dir[1] * world.wind_speed * 0.45 * dt_clamped * dt_clamped;
        for ni in 0..self.needles.len() {
            let tid = self.needles[ni].tower_id;
            let Some(t) = self.towers.iter().find(|t| t.id == tid && !t.sold) else {
                continue;
            };
            let anchor_a = [t.wx, t.wy + 2.34, t.wz];
            let n = &mut self.needles[ni];
            let is_stitching = matches!(n.state, NeedleState::Stitching { .. });
            let n_pitch = if is_stitching {
                std::f32::consts::FRAC_PI_2 - 0.15
            } else {
                0.18
            };
            let fwd_x = n.yaw.sin() * n_pitch.cos();
            let fwd_y = -n_pitch.sin();
            let fwd_z = n.yaw.cos() * n_pitch.cos();
            // Exact needle-eye tail anchor matching scene_geom.rs!
            let anchor_b = [
                n.x - fwd_x * 0.34,
                n.y - fwd_y * 0.34,
                n.z - fwd_z * 0.34,
            ];
            let span = (anchor_b[0] - anchor_a[0])
                .hypot(anchor_b[2] - anchor_a[2])
                .hypot(anchor_b[1] - anchor_a[1])
                .max(0.2);
            let is_ret = matches!(n.state, NeedleState::Returning);
            let seg_len = (span / (ROPE_NODES - 1) as f32) * if is_ret { 1.01 } else { 1.08 };

            n.rope_nodes[0] = anchor_a;
            n.rope_prev[0] = anchor_a;
            n.rope_nodes[ROPE_NODES - 1] = anchor_b;
            n.rope_prev[ROPE_NODES - 1] = anchor_b;

            for k in 1..(ROPE_NODES - 1) {
                let cur = n.rope_nodes[k];
                let prev = n.rope_prev[k];
                let vx = (cur[0] - prev[0]) * 0.90;
                let vy = (cur[1] - prev[1]) * 0.90;
                let vz = (cur[2] - prev[2]) * 0.90;
                n.rope_prev[k] = cur;
                n.rope_nodes[k] = [
                    cur[0] + vx + wind_x,
                    cur[1] + vy + grav,
                    cur[2] + vz + wind_z,
                ];
            }

            // 5 constraint relaxation passes + real terrain & obstacle collision
            for _ in 0..5 {
                for k in 0..(ROPE_NODES - 1) {
                    let a = n.rope_nodes[k];
                    let b = n.rope_nodes[k + 1];
                    let dx = b[0] - a[0];
                    let dy = b[1] - a[1];
                    let dz = b[2] - a[2];
                    let d = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-4);
                    let diff = (d - seg_len) / d;
                    let w_a = if k == 0 { 0.0 } else { 0.5 };
                    let w_b = if k + 1 == ROPE_NODES - 1 { 0.0 } else { 0.5 };
                    let w_sum = w_a + w_b;
                    if w_sum > 0.0 {
                        let ca = diff * (w_a / w_sum);
                        let cb = diff * (w_b / w_sum);
                        if w_a > 0.0 {
                            n.rope_nodes[k][0] += dx * ca;
                            n.rope_nodes[k][1] += dy * ca;
                            n.rope_nodes[k][2] += dz * ca;
                        }
                        if w_b > 0.0 {
                            n.rope_nodes[k + 1][0] -= dx * cb;
                            n.rope_nodes[k + 1][1] -= dy * cb;
                            n.rope_nodes[k + 1][2] -= dz * cb;
                        }
                    }
                }
                for k in 1..(ROPE_NODES - 1) {
                    let p = &mut n.rope_nodes[k];
                    // Terrain heightfield collision (drapes naturally over ridges & slopes!)
                    let gy = world.get_height_at(p[0], p[2]) + 0.08;
                    if p[1] < gy {
                        p[1] = gy;
                    }
                    // Great Book tower cylindrical collision
                    if p[1] < world.great_book.summit_y {
                        let rx = p[0] - world.heart_x;
                        let rz = p[2] - world.heart_z;
                        let d = rx.hypot(rz);
                        let min_r = 3.25;
                        if d < min_r && d > 1e-4 {
                            p[0] = world.heart_x + (rx / d) * min_r;
                            p[2] = world.heart_z + (rz / d) * min_r;
                        }
                    }
                    // Other tower plinth/column collision
                    for ot in &self.towers {
                        if ot.sold || ot.id == tid {
                            continue;
                        }
                        if p[1] < ot.wy + 2.2 {
                            let rx = p[0] - ot.wx;
                            let rz = p[2] - ot.wz;
                            let d = rx.hypot(rz);
                            let min_r = 1.08;
                            if d < min_r && d > 1e-4 {
                                p[0] = ot.wx + (rx / d) * min_r;
                                p[2] = ot.wz + (rz / d) * min_r;
                            }
                        }
                    }
                }
            }
        }

        // 3. Advance Press binding ceremony (only runs at 70/70 pages -> Tome birth + AoE shockwave!)
        for t_idx in 0..self.towers.len() {
            if self.towers[t_idx].sold
                || self.towers[t_idx].type_id != TowerTypeId::Press
                || self.towers[t_idx].press_bind_timer <= 0.0
            {
                continue;
            }
            self.towers[t_idx].press_bind_timer = (self.towers[t_idx].press_bind_timer - dt).max(0.0);
            if !self.towers[t_idx].press_ripple_fired && self.towers[t_idx].press_bind_timer <= 0.52 {
                self.towers[t_idx].press_ripple_fired = true;
                let (twx, twy, twz, stats) = {
                    let t = &self.towers[t_idx];
                    (t.wx, t.wy, t.wz, t.stats)
                };
                let mut is_story_birth = false;
                while self.towers[t_idx].bind_progress >= PAGES_PER_BOUND_STORY {
                    self.towers[t_idx].bind_progress -= PAGES_PER_BOUND_STORY;
                    self.bound_story_positions.push([twx, twy + 1.85, twz]);
                    is_story_birth = true;
                }
                if is_story_birth {
                    // Tome-birth AoE shockwave blasts nearby enemies + creates elastic crater!
                    let slam_r = (stats.range * 0.92).max(4.4)
                        + if stats.compiled.aoe_radius > 0.0 { 1.0 } else { 0.0 };
                    world.deform_terrain(twx, twz, slam_r * 0.72, -0.34, 0.42, true);
                    for b_idx in 0..swarm.books.len() {
                        let (skip, bx, bz) = {
                            let b = &swarm.books[b_idx];
                            (b.dead || b.falling || (b.spec.flying && !stats.anti_air), b.x, b.z)
                        };
                        if skip {
                            continue;
                        }
                        let dx = bx - twx;
                        let dz = bz - twz;
                        let dist = dx.hypot(dz);
                        if dist > slam_r {
                            continue;
                        }
                        let falloff = 1.0 - (dist / slam_r) * 0.40;
                        let (dir_x, dir_z) = if dist > 0.05 {
                            (dx / dist, dz / dist)
                        } else {
                            (rng.next_f32() - 0.5, rng.next_f32() - 0.5)
                        };
                        let dmg = stats.damage * 1.65 * falloff;
                        swarm.apply_damage(
                            b_idx,
                            dmg,
                            dir_x * stats.knockback * 1.25 * falloff,
                            (6.2 + stats.compiled.upward_boost) * falloff,
                            dir_z * stats.knockback * 1.25 * falloff,
                            rng,
                            book_events,
                            world,
                        );
                        self.towers[t_idx].total_damage += dmg;
                        Self::apply_story_on_hit(&stats.compiled, b_idx, twx, twz, swarm, water, world);
                    }
                }
                self.press_ripples.push(PressRippleEvent {
                    x: twx,
                    y: twy + 1.05,
                    z: twz,
                    is_story_birth,
                });
                self.towers[t_idx].press_stack_pages.clear();
            }
        }
    }
}
