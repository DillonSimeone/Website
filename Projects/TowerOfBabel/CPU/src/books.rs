//! Physical monster books, falling-star spawns, dart torque, collisions & ring-outs.

use std::collections::HashMap;

use crate::rng::Mulberry32;
use crate::water::WaterSystem;
use crate::world::{biome_spec, CellType, Portal, World};

pub const MAX_BOOKS: usize = 1500;
pub const MAX_STARS: usize = 96;
pub const MAX_LOOSE_PAGES: usize = 240;

/// Single Source of Truth for how many loose road pages a monster book scatters on death.
/// Wave 1 spawns 14 Crimson Grimoires (14 * 5 = 70 pages -> barely enough to bind 1 Story).
pub fn page_drop_count(id: BookTypeId) -> usize {
    match id {
        BookTypeId::Chapbook => 2,
        BookTypeId::Crimson => 5,
        BookTypeId::Emerald | BookTypeId::Violet | BookTypeId::Amber => 7,
        BookTypeId::Cobalt => 12,
        BookTypeId::Obsidian => 25,
    }
}

#[derive(Debug, Clone, Copy)]
pub struct LoosePage {
    pub id: u32,
    pub species: BookTypeId,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,
    pub vr_x: f32,
    pub vr_y: f32,
    pub vr_z: f32,
    pub sway_phase: f32,
    pub variant: u8,
    pub grounded: bool,
    pub falling_off: bool,
    pub claimed_by_needle: Option<u32>,
    pub absorbing_into_book: Option<u32>,
    pub absorb_t: f32,
    pub age: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BookTypeId {
    Crimson,
    Cobalt,
    Emerald,
    Violet,
    Amber,
    Chapbook,
    Obsidian,
}

#[derive(Debug, Clone, Copy)]
pub struct BookSpec {
    pub id: BookTypeId,
    pub name: &'static str,
    pub color: u32,
    pub hp: f32,
    pub speed: f32,
    pub mass: f32,
    pub radius: f32,
    pub scale: [f32; 3],
    pub reward: u32,
    pub damage: u32,
    pub flying: bool,
    pub amphibious: bool,
    pub splits: bool,
    pub crushes_terrain: bool,
}

pub fn book_spec(id: BookTypeId) -> BookSpec {
    match id {
        BookTypeId::Crimson => BookSpec {
            id,
            name: "Crimson Grimoire",
            color: 0xd93f38,
            hp: 42.0,
            speed: 3.4,
            mass: 0.75,
            radius: 0.42,
            scale: [0.52, 0.74, 0.24],
            reward: 9,
            damage: 1,
            flying: false,
            amphibious: false,
            splits: false,
            crushes_terrain: false,
        },
        BookTypeId::Cobalt => BookSpec {
            id,
            name: "Cobalt Tome",
            color: 0x386ec2,
            hp: 165.0,
            speed: 1.75,
            mass: 3.4,
            radius: 0.62,
            scale: [0.76, 1.02, 0.44],
            reward: 18,
            damage: 2,
            flying: false,
            amphibious: false,
            splits: false,
            crushes_terrain: false,
        },
        BookTypeId::Emerald => BookSpec {
            id,
            name: "Emerald Folio",
            color: 0x33ad6c,
            hp: 76.0,
            speed: 2.75,
            mass: 1.15,
            radius: 0.48,
            scale: [0.62, 0.82, 0.28],
            reward: 13,
            damage: 1,
            flying: false,
            amphibious: true,
            splits: false,
            crushes_terrain: false,
        },
        BookTypeId::Violet => BookSpec {
            id,
            name: "Violet Codex",
            color: 0x8c4be0,
            hp: 68.0,
            speed: 2.85,
            mass: 0.9,
            radius: 0.50,
            scale: [0.66, 0.80, 0.22],
            reward: 15,
            damage: 1,
            flying: true,
            amphibious: false,
            splits: false,
            crushes_terrain: false,
        },
        BookTypeId::Amber => BookSpec {
            id,
            name: "Amber Almanac",
            color: 0xe8982c,
            hp: 88.0,
            speed: 2.35,
            mass: 1.35,
            radius: 0.52,
            scale: [0.66, 0.84, 0.32],
            reward: 14,
            damage: 1,
            flying: false,
            amphibious: false,
            splits: true,
            crushes_terrain: false,
        },
        BookTypeId::Chapbook => BookSpec {
            id,
            name: "Mini Chapbook",
            color: 0xf7be4a,
            hp: 24.0,
            speed: 3.7,
            mass: 0.45,
            radius: 0.30,
            scale: [0.36, 0.48, 0.16],
            reward: 4,
            damage: 1,
            flying: false,
            amphibious: false,
            splits: false,
            crushes_terrain: false,
        },
        BookTypeId::Obsidian => BookSpec {
            id,
            name: "Obsidian Lexicon",
            color: 0x2c2530,
            hp: 780.0,
            speed: 1.25,
            mass: 9.0,
            radius: 0.98,
            scale: [1.18, 1.56, 0.68],
            reward: 85,
            damage: 5,
            flying: false,
            amphibious: false,
            splits: false,
            crushes_terrain: true,
        },
    }
}

#[derive(Debug, Clone, Copy)]
pub struct StuckDart {
    pub local_x: f32,
    pub local_y: f32,
    pub local_z: f32,
    pub local_yaw: f32,
    pub pitch: f32,
}

pub struct Book {
    pub id: u32,
    pub spec: BookSpec,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,
    pub spin_x: f32,
    pub spin_z: f32,
    pub dart_weight: f32,
    pub balance_pitch: f32,
    pub balance_roll: f32,
    pub hp: f32,
    pub max_hp: f32,
    pub hp_mult: f32,
    pub phase: f32,
    pub spawn_anim: f32,
    pub squash: f32,
    pub airborne: bool,
    pub falling: bool,
    pub wet_timer: f32,
    pub burn_timer: f32,
    pub burn_dps: f32,
    pub glue_timer: f32,
    pub hit_flash: f32,
    pub thrash_timer: f32,
    pub absorbed_pages: u32,
    pub mass: f32,
    pub thickness_mult: f32,
    pub step_timer: f32,
    pub stuck_darts: Vec<StuckDart>,
    pub dead: bool,
}

pub struct FallingStar {
    pub type_id: BookTypeId,
    pub portal: Portal,
    pub hp_mult: f32,
    pub t: f32,
    pub duration: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct KilledBookEvent {
    pub spec_id: BookTypeId,
    pub reward: u32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub is_ring_out: bool,
}

pub struct BookStepEvents {
    pub heart_damage: u32,
    pub killed: Vec<KilledBookEvent>,
}

impl BookStepEvents {
    pub fn new() -> Self {
        Self {
            heart_damage: 0,
            killed: Vec::new(),
        }
    }

    pub fn clear(&mut self) {
        self.heart_damage = 0;
        self.killed.clear();
    }
}

pub struct BookSwarm {
    pub books: Vec<Book>,
    pub stars: Vec<FallingStar>,
    pub loose_pages: Vec<LoosePage>,
    next_id: u32,
    next_page_id: u32,
    grid: HashMap<(i32, i32), Vec<usize>>,
    hash_size: f32,
}

impl Default for BookSwarm {
    fn default() -> Self {
        Self::new()
    }
}

impl BookSwarm {
    pub fn new() -> Self {
        Self {
            books: Vec::with_capacity(MAX_BOOKS),
            stars: Vec::with_capacity(MAX_STARS),
            loose_pages: Vec::with_capacity(MAX_LOOSE_PAGES),
            next_id: 1,
            next_page_id: 1,
            grid: HashMap::new(),
            hash_size: 1.4,
        }
    }

    pub fn find_index_by_id(&self, id: u32) -> Option<usize> {
        self.books.iter().position(|b| b.id == id)
    }

    pub fn queue_portal_spawn(
        &mut self,
        type_id: BookTypeId,
        portal: Portal,
        hp_mult: f32,
        rng: &mut Mulberry32,
    ) {
        if self.stars.len() >= MAX_STARS {
            return;
        }
        self.stars.push(FallingStar {
            type_id,
            portal,
            hp_mult,
            t: 0.0,
            duration: 0.48 + rng.next_f32() * 0.16,
        });
    }

    pub fn spawn(
        &mut self,
        type_id: BookTypeId,
        wx: f32,
        wz: f32,
        hp_mult: f32,
        world: &World,
        rng: &mut Mulberry32,
    ) -> Option<u32> {
        if self.books.len() >= MAX_BOOKS {
            return None;
        }
        let spec = book_spec(type_id);
        let ground_y = world.get_height_at(wx, wz);
        let y = if spec.flying {
            ground_y + 2.45
        } else {
            ground_y + spec.scale[1] * 0.5 + 0.12
        };
        let id = self.next_id;
        self.next_id += 1;

        self.books.push(Book {
            id,
            spec,
            x: wx + (rng.next_f32() - 0.5) * 0.45,
            y,
            z: wz + (rng.next_f32() - 0.5) * 0.45,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            yaw: rng.next_f32() * std::f32::consts::TAU,
            pitch: 0.0,
            roll: 0.0,
            spin_x: 0.0,
            spin_z: 0.0,
            dart_weight: 0.0,
            balance_pitch: 0.0,
            balance_roll: 0.0,
            hp: spec.hp * hp_mult,
            max_hp: spec.hp * hp_mult,
            hp_mult,
            phase: rng.next_f32() * std::f32::consts::TAU,
            spawn_anim: 1.0,
            squash: 0.0,
            airborne: false,
            falling: false,
            wet_timer: 0.0,
            burn_timer: 0.0,
            burn_dps: 0.0,
            glue_timer: 0.0,
            hit_flash: 0.0,
            thrash_timer: 0.0,
            absorbed_pages: 0,
            mass: spec.mass,
            thickness_mult: 1.0,
            step_timer: 0.0,
            stuck_darts: Vec::new(),
            dead: false,
        });
        Some(id)
    }

    pub fn attach_dart(
        &mut self,
        idx: usize,
        hit_x: f32,
        hit_y: f32,
        hit_z: f32,
        dir_x: f32,
        dir_y: f32,
        dir_z: f32,
        weight_mult: f32,
    ) {
        let Some(book) = self.books.get_mut(idx) else {
            return;
        };
        if book.dead {
            return;
        }
        let [sx, sy, sz] = book.spec.scale;
        let dx = hit_x - book.x;
        let dy = hit_y - book.y;
        let dz = hit_z - book.z;
        let cy = book.yaw.cos();
        let sy_a = book.yaw.sin();
        // Transform exact world hit point into book-local coordinates
        let hx = sz * 0.44 * book.thickness_mult;
        let hy = sy * 0.48;
        let hz = sx * 0.48;
        let raw_lx = dx * cy - dz * sy_a;
        let raw_lz = dx * sy_a + dz * cy;
        let local_x = raw_lx.clamp(-hx, hx);
        let local_y = dy.clamp(-hy, hy);
        let local_z = raw_lz.clamp(-hz, hz);

        let world_yaw = dir_x.atan2(dir_z);
        let local_yaw = world_yaw - book.yaw;
        let pitch = (-dir_y.atan2(dir_x.hypot(dir_z).max(0.01))).clamp(-0.95, 0.95);

        if book.stuck_darts.len() < 10 {
            book.stuck_darts.push(StuckDart {
                local_x,
                local_y,
                local_z,
                local_yaw,
                pitch,
            });
        }

        let side = if local_x >= 0.0 { 1.0 } else { -1.0 };
        let front = if local_z >= 0.0 { 1.0 } else { -1.0 };
        let torque = (0.34 * weight_mult) / book.mass.max(0.6);
        book.dart_weight += 0.35 * weight_mult;
        book.balance_roll = (book.balance_roll + side * torque).clamp(-1.25, 1.25);
        book.balance_pitch = (book.balance_pitch + front * torque * 0.75).clamp(-1.1, 1.1);
    }

    pub fn launch_from_crater(&mut self, wx: f32, wz: f32, radius: f32, rng: &mut Mulberry32) {
        for b in &mut self.books {
            if b.dead || b.falling || b.spec.flying {
                continue;
            }
            let dx = b.x - wx;
            let dz = b.z - wz;
            let dist = dx.hypot(dz);
            if dist > radius + 0.8 {
                continue;
            }
            let inv_mass = 1.0 / b.mass;
            let (dir_x, dir_z) = if dist > 0.05 {
                (dx / dist, dz / dist)
            } else {
                (rng.next_f32() - 0.5, rng.next_f32() - 0.5)
            };
            b.vx += dir_x * 5.2 * inv_mass;
            b.vy += 8.2 * inv_mass;
            b.vz += dir_z * 5.2 * inv_mass;
            b.airborne = true;
            b.spin_x = (rng.next_f32() - 0.5) * 12.0;
            b.spin_z = (rng.next_f32() - 0.5) * 12.0;
        }
    }

    pub fn apply_damage(
        &mut self,
        idx: usize,
        dmg: f32,
        impulse_x: f32,
        impulse_y: f32,
        impulse_z: f32,
        rng: &mut Mulberry32,
        events: &mut BookStepEvents,
        world: &World,
    ) {
        let Some(b) = self.books.get_mut(idx) else {
            return;
        };
        if b.dead {
            return;
        }
        b.hp -= dmg;
        b.hit_flash = 0.14;
        b.squash = (b.squash + 0.65).min(1.0);

        let inv_mass = 1.0 / b.mass;
        if impulse_x != 0.0 || impulse_y != 0.0 || impulse_z != 0.0 {
            b.vx += impulse_x * inv_mass;
            b.vy += impulse_y * inv_mass;
            b.vz += impulse_z * inv_mass;
            if impulse_y * inv_mass > 1.3 && !b.spec.flying {
                b.airborne = true;
                b.spin_x = (rng.next_f32() - 0.5) * 10.0;
                b.spin_z = (rng.next_f32() - 0.5) * 10.0;
            }
        }

        if b.hp <= 0.0 {
            self.kill_book(idx, false, world, rng, events);
        }
    }

    fn kill_book(
        &mut self,
        idx: usize,
        is_ring_out: bool,
        world: &World,
        rng: &mut Mulberry32,
        events: &mut BookStepEvents,
    ) {
        let b = &mut self.books[idx];
        if b.dead {
            return;
        }
        b.dead = true;
        let spec_id = b.spec.id;
        let reward = b.spec.reward;
        let bx = b.x;
        let by = b.y;
        let bz = b.z;
        let splits = b.spec.splits;
        let hp_mult = b.hp_mult;

        events.killed.push(KilledBookEvent {
            spec_id,
            reward,
            x: bx,
            y: by,
            z: bz,
            is_ring_out,
        });

        if !is_ring_out {
            let drop_n = page_drop_count(spec_id);
            for _ in 0..drop_n {
                if self.loose_pages.len() >= MAX_LOOSE_PAGES {
                    break;
                }
                let ang = rng.next_f32() * std::f32::consts::TAU;
                let spd = 1.4 + rng.next_f32() * 3.2;
                let pid = self.next_page_id;
                self.next_page_id += 1;
                self.loose_pages.push(LoosePage {
                    id: pid,
                    species: spec_id,
                    x: bx + (rng.next_f32() - 0.5) * 0.35,
                    y: by + 0.35 + rng.next_f32() * 0.45,
                    z: bz + (rng.next_f32() - 0.5) * 0.35,
                    vx: ang.cos() * spd,
                    vy: 2.6 + rng.next_f32() * 3.4,
                    vz: ang.sin() * spd,
                    yaw: rng.next_f32() * std::f32::consts::TAU,
                    pitch: rng.next_f32() * std::f32::consts::TAU,
                    roll: rng.next_f32() * std::f32::consts::TAU,
                    vr_x: (rng.next_f32() - 0.5) * 7.5,
                    vr_y: (rng.next_f32() - 0.5) * 6.5,
                    vr_z: (rng.next_f32() - 0.5) * 7.5,
                    sway_phase: rng.next_f32() * std::f32::consts::TAU,
                    variant: ((rng.next_f32() * 4.0) as u8) & 3,
                    grounded: false,
                    falling_off: false,
                    claimed_by_needle: None,
                    absorbing_into_book: None,
                    absorb_t: 0.0,
                    age: 0.0,
                });
            }
        }

        if !is_ring_out && splits {
            for k in 0..3 {
                let ang = (k as f32 / 3.0) * std::f32::consts::TAU + rng.next_f32() * 0.5;
                if let Some(child_id) = self.spawn(
                    BookTypeId::Chapbook,
                    bx + ang.cos() * 0.35,
                    bz + ang.sin() * 0.35,
                    hp_mult,
                    world,
                    rng,
                ) {
                    if let Some(ci) = self.find_index_by_id(child_id) {
                        let child = &mut self.books[ci];
                        child.vx = ang.cos() * 3.6;
                        child.vy = 3.4;
                        child.vz = ang.sin() * 3.6;
                        child.airborne = true;
                    }
                }
            }
        }
    }

    fn resolve_collisions(&mut self) {
        for bucket in self.grid.values_mut() {
            bucket.clear();
        }
        let hs = self.hash_size;

        for (i, b) in self.books.iter().enumerate() {
            if b.dead || b.falling {
                continue;
            }
            let key = ((b.x / hs).floor() as i32, (b.z / hs).floor() as i32);
            self.grid.entry(key).or_default().push(i);
        }

        let len = self.books.len();
        for i in 0..len {
            if self.books[i].dead || self.books[i].falling {
                continue;
            }
            let cx = (self.books[i].x / hs).floor() as i32;
            let cz = (self.books[i].z / hs).floor() as i32;

            for oz in -1..=1 {
                for ox in -1..=1 {
                    let Some(bucket) = self.grid.get(&(cx + ox, cz + oz)) else {
                        continue;
                    };
                    for &j in bucket {
                        if j <= i {
                            continue;
                        }
                        let (a, b) = if i < j {
                            let (left, right) = self.books.split_at_mut(j);
                            (&mut left[i], &mut right[0])
                        } else {
                            continue;
                        };
                        if b.dead || b.falling || a.spec.flying != b.spec.flying {
                            continue;
                        }

                        let dx = b.x - a.x;
                        let dz = b.z - a.z;
                        let min_dist = a.spec.radius + b.spec.radius;
                        let d2 = dx * dx + dz * dz;
                        if d2 >= min_dist * min_dist || d2 < 1e-6 {
                            continue;
                        }

                        let dist = d2.sqrt();
                        let overlap = min_dist - dist;
                        let nx = dx / dist;
                        let nz = dz / dist;
                        let total_mass = a.mass + b.mass;
                        let ratio_a = b.mass / total_mass;
                        let ratio_b = a.mass / total_mass;

                        let push = overlap * 0.72;
                        a.x -= nx * push * ratio_a;
                        a.z -= nz * push * ratio_a;
                        b.x += nx * push * ratio_b;
                        b.z += nz * push * ratio_b;

                        let rvx = b.vx - a.vx;
                        let rvz = b.vz - a.vz;
                        let vel_along = rvx * nx + rvz * nz;
                        if vel_along < 0.0 {
                            let imp = -1.35 * vel_along;
                            a.vx -= nx * imp * ratio_a;
                            a.vz -= nz * imp * ratio_a;
                            b.vx += nx * imp * ratio_b;
                            b.vz += nz * imp * ratio_b;
                        }

                        if a.glue_timer > 0.0 && b.glue_timer <= 0.0 {
                            b.glue_timer = b.glue_timer.max(0.45);
                        }
                        if b.glue_timer > 0.0 && a.glue_timer <= 0.0 {
                            a.glue_timer = a.glue_timer.max(0.45);
                        }
                    }
                }
            }
        }
    }

    pub fn update(
        &mut self,
        dt: f32,
        world: &mut World,
        water: &WaterSystem,
        active_combat: bool,
        rng: &mut Mulberry32,
        events: &mut BookStepEvents,
    ) {
        let mut s_idx = self.stars.len();
        while s_idx > 0 {
            s_idx -= 1;
            self.stars[s_idx].t += dt / self.stars[s_idx].duration;
            if self.stars[s_idx].t >= 1.0 {
                let st = self.stars.swap_remove(s_idx);
                self.spawn(
                    st.type_id,
                    st.portal.spawn_x,
                    st.portal.spawn_z,
                    st.hp_mult,
                    world,
                    rng,
                );
            }
        }

        const GRAVITY: f32 = 20.0;
        let len = self.books.len();
        for i in 0..len {
            if self.books[i].dead {
                continue;
            }
            {
                let b = &mut self.books[i];
                b.phase += dt * if b.spec.flying { 9.2 } else { 7.6 };
                b.spawn_anim = (b.spawn_anim - dt * 4.5).max(0.0);
                b.squash = (b.squash - dt * 5.8).max(0.0);
                b.hit_flash = (b.hit_flash - dt).max(0.0);
                b.thrash_timer = (b.thrash_timer - dt).max(0.0);
                b.wet_timer = (b.wet_timer - dt).max(0.0);
                b.glue_timer = (b.glue_timer - dt).max(0.0);
                if b.thrash_timer > 0.0 && !b.falling {
                    b.pitch = (b.phase * 5.2).sin() * 0.42;
                    b.roll = (b.phase * 6.7).cos() * 0.48;
                }

                if b.falling {
                    b.vy -= GRAVITY * 1.15 * dt;
                    b.x += b.vx * dt;
                    b.y += b.vy * dt;
                    b.z += b.vz * dt;
                    b.pitch += b.spin_x * dt;
                    b.roll += b.spin_z * dt;
                    if b.y < -12.5 {
                        self.kill_book(i, true, world, rng, events);
                    }
                    continue;
                }
            }

            if self.books[i].burn_timer > 0.0 {
                if self.books[i].wet_timer > 0.0 {
                    self.books[i].burn_timer = 0.0;
                } else {
                    self.books[i].burn_timer -= dt;
                    let burn_dmg = self.books[i].burn_dps * dt;
                    self.apply_damage(i, burn_dmg, 0.0, 0.0, 0.0, rng, events, world);
                    if self.books[i].dead {
                        continue;
                    }
                }
            }

            let b = &mut self.books[i];
            let cell = world.get_cell_at_world(b.x, b.z);
            let biome = cell.map_or_else(
                || biome_spec(crate::world::BiomeId::Plains),
                |c| biome_spec(c.biome),
            );
            if !b.spec.flying && matches!(cell, Some(c) if c.cell_type == CellType::Lava) {
                b.burn_timer = b.burn_timer.max(2.2);
                b.burn_dps = b.burn_dps.max(12.0);
            }

            let (steer_x, steer_z) = if b.spec.flying {
                let dx = world.heart_x - b.x;
                let dz = world.heart_z - b.z;
                let d = dx.hypot(dz).max(1.0);
                (dx / d, dz / d)
            } else {
                let f = world.sample_flow(b.x, b.z);
                (f.dx, f.dz)
            };

            let dart_drag = (1.0 - b.dart_weight * 0.22).max(0.32);
            let mut speed_mult = biome.book_speed_mult * dart_drag;
            if b.glue_timer > 0.0 {
                speed_mult *= 0.36;
            }
            if b.burn_timer > 0.0 {
                speed_mult *= 1.16;
            }

            let w_sample = water.sample_water(b.x, b.z);
            if !b.spec.flying && w_sample.depth > 0.04 {
                b.wet_timer = b.wet_timer.max(1.5);
                if b.spec.amphibious {
                    speed_mult *= 1.28;
                } else {
                    speed_mult *= 0.62;
                    let water_force = (1.6 / b.mass) * (w_sample.depth * 2.5).min(1.2);
                    b.vx += w_sample.vx * water_force * dt;
                    b.vz += w_sample.vz * water_force * dt;
                }
            }

            if b.balance_roll.abs() > 0.35 && !b.spec.flying {
                b.vx += b.yaw.cos() * b.balance_roll * 0.9 * dt;
                b.vz -= b.yaw.sin() * b.balance_roll * 0.9 * dt;
            }

            let target_speed = b.spec.speed * speed_mult;
            let accel = if b.airborne { 1.6 } else { 7.5 };
            let blend = (accel * dt).min(1.0);
            b.vx += (steer_x * target_speed - b.vx) * blend;
            b.vz += (steer_z * target_speed - b.vz) * blend;

            if !b.spec.flying && !b.airborne {
                let (sx, sz) = world.get_slope_at(b.x, b.z);
                b.vx -= sx * 3.8 * dt;
                b.vz -= sz * 3.8 * dt;
            }

            b.x += b.vx * dt;
            b.z += b.vz * dt;

            if !b.spec.flying && !world.is_point_on_island(b.x, b.z) {
                b.falling = true;
                b.spin_x = (rng.next_f32() - 0.5) * 14.0;
                b.spin_z = (rng.next_f32() - 0.5) * 14.0;
                continue;
            }

            let ground_y = world.get_height_at(b.x, b.z);
            let half_h = b.spec.scale[1] * 0.5;
            if b.spec.flying {
                let desired_y = ground_y + 2.45 + (b.phase * 0.6).sin() * 0.25;
                b.y += (desired_y - b.y) * (5.0 * dt).min(1.0);
                b.vy *= 0.85;
            } else {
                b.vy -= GRAVITY * dt;
                b.y += b.vy * dt;
                if b.y <= ground_y + half_h {
                    if b.vy < -5.5 {
                        b.vy = -b.vy * 0.28;
                        b.y = ground_y + half_h;
                        b.squash = 0.7;
                    } else {
                        b.y = ground_y + half_h;
                        b.vy = 0.0;
                        b.airborne = false;
                    }
                    b.pitch *= 0.72;
                    b.roll *= 0.72;
                    b.spin_x *= 0.7;
                    b.spin_z *= 0.7;
                } else {
                    b.pitch += b.spin_x * dt;
                    b.roll += b.spin_z * dt;
                }
            }

            if b.spec.crushes_terrain && !b.airborne {
                b.step_timer += dt;
                if b.step_timer > 0.85 {
                    b.step_timer = 0.0;
                    world.deform_terrain(b.x, b.z, 1.8, -0.14, 0.25, true);
                }
            }

            let horiz_spd = b.vx.hypot(b.vz);
            if horiz_spd > 0.25 {
                let target_yaw = b.vx.atan2(b.vz);
                let mut diff = target_yaw - b.yaw;
                while diff > std::f32::consts::PI {
                    diff -= std::f32::consts::TAU;
                }
                while diff < -std::f32::consts::PI {
                    diff += std::f32::consts::TAU;
                }
                b.yaw += diff * (8.0 * dt).min(1.0);
            }

            let dist_to_heart = (b.x - world.heart_x).hypot(b.z - world.heart_z);
            if dist_to_heart < 5.0 && !b.spec.flying {
                // Smoothly climb the citadel ramps toward The Great Book so books never wedge on the plinth corner
                let inv_d = 1.0 / dist_to_heart.max(0.1);
                b.vx += ((world.heart_x - b.x) * inv_d * b.spec.speed - b.vx) * (6.0 * dt).min(1.0);
                b.vz += ((world.heart_z - b.z) * inv_d * b.spec.speed - b.vz) * (6.0 * dt).min(1.0);
            }
            if dist_to_heart < 3.85 {
                b.dead = true;
                events.heart_damage += b.spec.damage;
            }
        }

        // Update unified physical loose pages: wind-driven flight -> landing -> absorption flight into books!
        let mut pi = self.loose_pages.len();
        while pi > 0 {
            pi -= 1;
            if let Some(target_book_id) = self.loose_pages[pi].absorbing_into_book {
                if let Some(bi) = self.books.iter().position(|b| b.id == target_book_id && !b.dead && !b.falling) {
                    let (bx, by, bz) = (self.books[bi].x, self.books[bi].y, self.books[bi].z);
                    let p = &mut self.loose_pages[pi];
                    p.absorb_t += dt / 0.36;
                    let u = p.absorb_t.min(1.0);
                    let arc = (u * std::f32::consts::PI).sin() * 0.65;
                    let pull = (10.5 * dt).min(1.0);
                    p.x += (bx - p.x) * pull;
                    p.z += (bz - p.z) * pull;
                    p.y += (by + arc - p.y) * pull;
                    p.yaw += 9.0 * dt;
                    p.pitch += 6.5 * dt;
                    if p.absorb_t >= 1.0 {
                        self.loose_pages.swap_remove(pi);
                        let b = &mut self.books[bi];
                        b.absorbed_pages += 1;
                        b.max_hp += 14.0;
                        b.hp += 14.0;
                        b.mass += 0.35;
                        b.thickness_mult = (b.thickness_mult + 0.11).min(2.6);
                        b.squash = 0.65;
                        b.hit_flash = 0.09;
                    }
                } else {
                    // Target book died mid-flight; release page back into the air
                    let p = &mut self.loose_pages[pi];
                    p.absorbing_into_book = None;
                    p.absorb_t = 0.0;
                    p.grounded = false;
                    p.vy = 1.2;
                }
                continue;
            }

            let p = &mut self.loose_pages[pi];
            p.age += dt;
            p.sway_phase += dt * 4.2;

            let (grav, wind_catch, term_vy) = match p.species {
                BookTypeId::Amber | BookTypeId::Chapbook => (2.5, 1.45, -1.15),
                BookTypeId::Emerald => (3.1, 1.25, -1.35),
                BookTypeId::Violet => (2.8, 1.15, -1.25),
                BookTypeId::Cobalt => (5.4, 0.65, -2.4),
                BookTypeId::Obsidian => (5.0, 0.85, -2.2),
                BookTypeId::Crimson => (3.8, 1.05, -1.65),
            };
            let (wind_x, wind_z) = if active_combat {
                world.sample_wind(p.x, p.z)
            } else {
                (0.0, 0.0)
            };

            if p.falling_off {
                p.vy -= 9.5 * dt;
                p.vx += (wind_x * wind_catch - p.vx) * (1.2 * dt).min(1.0);
                p.vz += (wind_z * wind_catch - p.vz) * (1.2 * dt).min(1.0);
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.z += p.vz * dt;
                p.pitch += p.vr_x * dt;
                p.yaw += p.vr_y * dt;
                p.roll += p.vr_z * dt;
                if p.y < -15.0 {
                    self.loose_pages.swap_remove(pi);
                }
                continue;
            }

            if !p.grounded {
                p.vy = (p.vy - grav * dt).max(term_vy);
                let sway_x = p.sway_phase.sin() * 1.1;
                let sway_z = (p.sway_phase * 0.82).cos() * 1.1;
                let target_vx = wind_x * wind_catch + sway_x;
                let target_vz = wind_z * wind_catch + sway_z;
                p.vx += (target_vx - p.vx) * (1.7 * dt).min(1.0);
                p.vz += (target_vz - p.vz) * (1.7 * dt).min(1.0);
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.z += p.vz * dt;
                p.pitch += p.vr_x * dt;
                p.yaw += p.vr_y * dt;
                p.roll += p.vr_z * dt;

                if world.is_point_on_island(p.x, p.z) {
                    let gy = world.get_height_at(p.x, p.z);
                    if p.y <= gy + 0.08 && p.vy <= 0.0 {
                        p.y = gy + 0.07;
                        p.vx *= 0.2;
                        p.vy = 0.0;
                        p.vz *= 0.2;
                        p.pitch = (p.pitch.sin()) * 0.14;
                        p.roll = (p.roll.sin()) * 0.14;
                        p.grounded = true;
                    }
                } else if p.y < -0.35 {
                    p.falling_off = true;
                    p.claimed_by_needle = None;
                }
            } else if active_combat && p.claimed_by_needle.is_none() {
                // Only skitter grounded pages when books/waves are active on the field!
                let gust_mag = wind_x.hypot(wind_z) * wind_catch;
                if gust_mag > 1.35 {
                    let slide = (gust_mag - 1.35) * 0.42;
                    p.x += (wind_x / gust_mag.max(0.1)) * slide * dt;
                    p.z += (wind_z / gust_mag.max(0.1)) * slide * dt;
                    p.yaw += slide * 0.6 * dt;
                }
                if world.is_point_on_island(p.x, p.z) {
                    p.y = world.get_height_at(p.x, p.z) + 0.07;
                } else {
                    p.grounded = false;
                    p.falling_off = true;
                    p.vy = -0.8;
                }
            }
        }

        // Grounded monster books pull nearby unclaimed grounded pages into their spines
        for b in &self.books {
            if b.dead || b.falling || b.airborne || b.spec.flying {
                continue;
            }
            let grab_r2 = (b.spec.radius + 1.85).powi(2);
            for p in &mut self.loose_pages {
                if !p.grounded
                    || p.falling_off
                    || p.claimed_by_needle.is_some()
                    || p.absorbing_into_book.is_some()
                    || p.age < 0.35
                {
                    continue;
                }
                let d2 = (p.x - b.x).powi(2) + (p.z - b.z).powi(2);
                if d2 <= grab_r2 {
                    p.absorbing_into_book = Some(b.id);
                    p.absorb_t = 0.0;
                    p.grounded = false;
                }
            }
        }

        self.resolve_collisions();
        self.books.retain(|b| !b.dead);
    }
}
