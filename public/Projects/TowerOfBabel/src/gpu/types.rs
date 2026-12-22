//! Single Source of Truth for GPU-compute `#[repr(C)]` struct layouts & constants.
//! Every WGSL compute shader and Rust host module binds against these exact definitions.

use bytemuck::{Pod, Zeroable};

pub const GRID_DIM: u32 = 256;
pub const GRID_ORIGIN: i32 = -128;
pub const GRID_CELLS_TOTAL: usize = (GRID_DIM * GRID_DIM) as usize;

pub const HASH_DIM: u32 = 128;
pub const HASH_CELLS_TOTAL: usize = (HASH_DIM * HASH_DIM) as usize;
pub const HASH_CELL_SIZE: f32 = 2.0;
// All books are indexed. Only the collision solver subsamples dense neighborhoods.

pub const MAX_GPU_BOOKS: u32 = 131_072;
pub const MAX_GPU_PAGES: u32 = 65_536;
pub const MAX_GPU_TOWERS: u32 = 512;
pub const MAX_GPU_PROJECTILES: u32 = 4_096;

/// Fixed-point multiplier for atomic book HP (`atomic<i32>`).
pub const HP_FIXED_SCALE: f32 = 100.0;

/// Book bitflags in `GpuBook.color_flags[1]`.
pub const BOOK_FLAG_ALIVE: u32 = 1 << 0;
pub const BOOK_FLAG_FLYING: u32 = 1 << 1;
pub const BOOK_FLAG_AIRBORNE: u32 = 1 << 2;
pub const BOOK_FLAG_FALLING: u32 = 1 << 3;
pub const BOOK_FLAG_BOSS: u32 = 1 << 4;
pub const BOOK_FLAG_SPLITS: u32 = 1 << 5;
pub const BOOK_FLAG_AMPHIBIOUS: u32 = 1 << 6;

/// Story modifier bitflags in `GpuTower.flags[2]` and `GpuProjectile.meta[2]`.
pub const STORY_FLAG_ANTI_AIR: u32 = 1 << 0;
pub const STORY_FLAG_IGNITE: u32 = 1 << 1;
pub const STORY_FLAG_GLUE: u32 = 1 << 2;
pub const STORY_FLAG_WATER: u32 = 1 << 3;
pub const STORY_FLAG_EXPLODE: u32 = 1 << 4;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct SimParams {
    pub dt: f32,
    pub time: f32,
    pub wind_dir_x: f32,
    pub wind_dir_z: f32,
    pub wind_speed: f32,
    pub heart_x: f32,
    pub heart_z: f32,
    pub grid_dim: u32,
    pub grid_origin: i32,
    pub hash_dim: u32,
    pub max_books: u32,
    pub tower_count: u32,
    pub max_projectiles: u32,
    pub max_pages: u32,
    pub frame_seed: u32,
    pub active_combat: u32,
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct WorldCellGpu {
    pub height: f32,
    pub flow_dx: f32,
    pub flow_dz: f32,
    pub flow_dist: f32,
    pub cell_type: u32, // 0=Empty, 1=Grass, 2=Path, 3=Water, 4=Heart, 5=Lava
    pub spring_rate: f32,
    pub deform: f32,
    pub pad: f32,
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct WaterCellGpu {
    pub depth: f32,
    pub vx: f32,
    pub vz: f32,
    pub waterfall: f32,
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct GpuBook {
    pub pos_yaw: [f32; 4],      // x, y, z, yaw
    pub vel_phase: [f32; 4],    // vx, vy, vz, phase
    pub scale_mass: [f32; 4],   // sx, sy, sz, mass
    pub rot_status: [f32; 4],   // pitch, roll, burn_timer, glue_timer
    pub wet_flash_hp: [f32; 4], // wet_timer, hit_flash, max_hp, base_speed
    pub color_flags: [u32; 4],  // color_hex, flags, (heart_dmg << 16) | reward, (eaten_pages << 8) | species_id
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct GpuPage {
    pub pos_scale: [f32; 4], // x, y, z, sheet count (0 = free)
    pub vel_life: [f32; 4],  // vx, vy, vz, life
    pub rot_meta: [f32; 4],  // rx, ry, rz, species_variant
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug, Default)]
pub struct PressNeedleState {
    pub bends: [[f32; 4]; 12],
    pub route: [u32; 4],
    pub pos_state: [f32; 4],   // x, y, z, state (0=idle, 1=flying, 2=sewing, 3=reeling)
    pub dir_timer: [f32; 4],   // dx, dy, dz, sew_timer
    pub target_info: [u32; 4], // target_page_idx, stack_count, press_tower_idx, active
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct GpuTower {
    pub pos_range: [f32; 4], // wx, wy, wz, range
    pub stats: [f32; 4],     // damage, fire_rate, knockback, cooldown
    pub ammo_aim: [f32; 4],  // ammo, max_ammo, aim_yaw, aoe_radius
    pub flags: [u32; 4],     // tower_type, target_mode, story_flags, (id << 8) | extra_shots
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct GpuProjectile {
    pub pos_life: [f32; 4], // x, y, z, life
    pub vel_dmg: [f32; 4],  // vx, vy, vz, damage
    pub meta: [u32; 4],     // kind (0=dead,1=dart,2=water,3=glue), target_idx, story_flags, kb_x100
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct GpuTelemetry {
    pub alive_books: u32,
    pub kills_delta: u32,
    pub gold_delta: u32,
    pub heart_damage_delta: u32,
    pub ring_outs_delta: u32,
    pub pages_active: u32,
    pub projectiles_active: u32,
    pub waterfalls_active: u32,
    pub pages_harvested_delta: u32,
    pub peak_bin: u32,
    pub crowded: u32,
    pub pending: u32,
    pub consumed: u32,
    pub snared: u32,
    pub reserved: [u32; 2],
    pub harvest: [[u32; 2]; 512],
    pub regions: [[u32; 2]; 256],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct DrawIndirectArgs {
    pub vertex_count: u32,
    pub instance_count: u32,
    pub first_vertex: u32,
    pub first_instance: u32,
}

impl Default for GpuTelemetry {
    fn default() -> Self {
        Self::zeroed()
    }
}
impl GpuTelemetry {
    // GPU totals are never cleared between frames. Skipping a busy staging buffer is safe.
    pub fn since(mut self, prev: Self) -> Self {
        self.kills_delta = self.kills_delta.wrapping_sub(prev.kills_delta);
        self.gold_delta = self.gold_delta.wrapping_sub(prev.gold_delta);
        self.heart_damage_delta = self.heart_damage_delta.wrapping_sub(prev.heart_damage_delta);
        self.ring_outs_delta = self.ring_outs_delta.wrapping_sub(prev.ring_outs_delta);
        self.pages_harvested_delta = self.pages_harvested_delta.wrapping_sub(prev.pages_harvested_delta);
        for (now, old) in self.regions.iter_mut().zip(prev.regions) {
            now[1] = now[1].wrapping_sub(old[1]);
        }
        for (now, old) in self.harvest.iter_mut().zip(prev.harvest) {
            if now[0] == old[0] {
                now[1] = now[1].wrapping_sub(old[1]);
            }
        }
        self
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn skipped_frames_and_reused_slots() {
        let mut a = GpuTelemetry::default();
        a.gold_delta = u32::MAX;
        a.harvest[3] = [7, 12];
        let mut b = a;
        b.gold_delta = 4;
        b.harvest[3][1] += 16;
        let d = b.since(a);
        assert_eq!((d.gold_delta, d.harvest[3]), (5, [7, 16]));
        assert_eq!(b.since(b).harvest[3][1], 0);
        b.harvest[3] = [8, 2];
        assert_eq!(b.since(a).harvest[3], [8, 2]);
    }
}
