//! Single Source of Truth for Monster Book archetypes & GPU book construction.

use crate::gpu::types::{
    GpuBook, BOOK_FLAG_ALIVE, BOOK_FLAG_AMPHIBIOUS, BOOK_FLAG_BOSS, BOOK_FLAG_FLYING,
    BOOK_FLAG_SPLITS,
};
use crate::sim::rng::Mulberry32;
use crate::sim::world::{Portal, World};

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

pub fn page_drop_count(id: BookTypeId) -> usize {
    match id {
        BookTypeId::Chapbook => 2,
        BookTypeId::Crimson => 5,
        BookTypeId::Emerald | BookTypeId::Violet | BookTypeId::Amber => 7,
        BookTypeId::Cobalt => 12,
        BookTypeId::Obsidian => 25,
    }
}

pub fn species_id_u32(id: BookTypeId) -> u32 {
    match id {
        BookTypeId::Crimson => 0,
        BookTypeId::Emerald => 1,
        BookTypeId::Cobalt => 2,
        BookTypeId::Violet => 3,
        BookTypeId::Amber | BookTypeId::Chapbook => 4,
        BookTypeId::Obsidian => 5,
    }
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

pub fn make_gpu_book(
    id: BookTypeId,
    portal: Portal,
    hp_mult: f32,
    world: &World,
    rng: &mut Mulberry32,
) -> GpuBook {
    let spec = book_spec(id);
    let ox = portal.spawn_x + (rng.next_f32() - 0.5) * 1.4;
    let oz = portal.spawn_z + (rng.next_f32() - 0.5) * 1.4;
    let gy = world.get_height_at(ox, oz);
    let y = if spec.flying { gy + 2.4 } else { gy + 0.55 };
    let yaw = (world.heart_x - ox).atan2(world.heart_z - oz);
    let mut flags = BOOK_FLAG_ALIVE;
    if spec.flying {
        flags |= BOOK_FLAG_FLYING;
    }
    if spec.amphibious {
        flags |= BOOK_FLAG_AMPHIBIOUS;
    }
    if spec.splits {
        flags |= BOOK_FLAG_SPLITS;
    }
    if id == BookTypeId::Obsidian {
        flags |= BOOK_FLAG_BOSS;
    }
    let max_hp = spec.hp * hp_mult;
    GpuBook {
        pos_yaw: [ox, y, oz, yaw],
        vel_phase: [0.0, 0.0, 0.0, rng.next_f32() * std::f32::consts::TAU],
        scale_mass: [spec.scale[0], spec.scale[1], spec.scale[2], spec.mass],
        rot_status: [0.0, 0.0, 0.0, 0.0],
        wet_flash_hp: [0.0, 0.0, max_hp, spec.speed],
        color_flags: [
            spec.color,
            flags,
            (spec.damage << 16) | (spec.reward & 0xffff),
            species_id_u32(id),
        ],
    }
}
