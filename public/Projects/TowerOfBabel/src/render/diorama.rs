//! Lightweight Diorama Geometry Builder for Static Decor, Towers, Great Book, Portals, & Previews.
//! Books, Loose Pages, Water, Waterfalls, and Projectiles are simulated & rendered directly on GPU!

use bytemuck::{Pod, Zeroable};
use crate::sim::rng::Mulberry32;
use crate::sim::stories::StoryFragment;
use crate::sim::towers::{compute_height_boost, tower_spec, Tower, TowerTypeId};
use crate::sim::world::{
    chunk_template, rotate_local, BiomeId, CellType, DraftChoice, FrontierSlot, World, CELL_SIZE,
    CHUNK_CELLS, CHUNK_SIZE, DIRS,
};

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct BoxInstance {
    pub pos_pad: [f32; 4],
    pub scale_yaw: [f32; 4],
    pub rot_xz: [f32; 4],
    pub color: [f32; 4],
}

pub struct SceneBuckets {
    pub boxes: Vec<BoxInstance>,
    pub cyls: Vec<BoxInstance>,
    pub cones: Vec<BoxInstance>,
    pub spheres: Vec<BoxInstance>,
    pub rocks: Vec<BoxInstance>,
    pub rings: Vec<BoxInstance>,
}

impl SceneBuckets {
    pub fn with_capacity(cap: usize) -> Self {
        Self {
            boxes: Vec::with_capacity(cap),
            cyls: Vec::with_capacity(cap / 4),
            cones: Vec::with_capacity(cap / 8),
            spheres: Vec::with_capacity(cap / 4),
            rocks: Vec::with_capacity(cap / 4),
            rings: Vec::with_capacity(128),
        }
    }

    pub fn clear(&mut self) {
        self.boxes.clear();
        self.cyls.clear();
        self.cones.clear();
        self.spheres.clear();
        self.rocks.clear();
        self.rings.clear();
    }
}

pub struct RingVfx {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub radius: f32,
    pub color: [f32; 4],
    pub life: f32,
    pub max_life: f32,
}

pub struct WorldPopup {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub text: String,
    pub color: [u8; 3],
    pub life: f32,
}

pub struct SparkParticle {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vy: f32,
    pub life: f32,
}

pub struct ScreenRipple {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub life: f32,
    pub max_life: f32,
    pub strength: f32,
}

pub struct VfxSystem {
    pub sparks: Vec<SparkParticle>,
    pub rings: Vec<RingVfx>,
    pub screen_ripples: Vec<ScreenRipple>,
    pub popups: Vec<WorldPopup>,
    pub shake_trauma: f32,
    rng: Mulberry32,
}

impl VfxSystem {
    pub fn new(seed: u32) -> Self {
        Self {
            sparks: Vec::with_capacity(180),
            rings: Vec::with_capacity(64),
            screen_ripples: Vec::with_capacity(8),
            popups: Vec::with_capacity(32),
            shake_trauma: 0.0,
            rng: Mulberry32::new(seed ^ 0x517c_c1b7),
        }
    }

    pub fn emit_sparks(&mut self, x: f32, y: f32, z: f32, count: usize) {
        for _ in 0..count {
            if self.sparks.len() >= 180 {
                self.sparks.remove(0);
            }
            self.sparks.push(SparkParticle {
                x: x + (self.rng.next_f32() - 0.5) * 0.3,
                y: y + (self.rng.next_f32() - 0.5) * 0.3,
                z: z + (self.rng.next_f32() - 0.5) * 0.3,
                vy: 0.4 + self.rng.next_f32() * 0.9,
                life: 0.42 + self.rng.next_f32() * 0.25,
            });
        }
    }

    pub fn add_shake(&mut self, amount: f32) {
        self.shake_trauma = (self.shake_trauma + amount).min(1.0);
    }

    pub fn next_shake_offset(&mut self) -> (f32, f32) {
        if self.shake_trauma <= 0.005 {
            return (0.0, 0.0);
        }
        let mag = self.shake_trauma * self.shake_trauma * 0.65;
        (
            (self.rng.next_f32() - 0.5) * mag,
            (self.rng.next_f32() - 0.5) * mag,
        )
    }

    pub fn spawn_ring(&mut self, x: f32, y: f32, z: f32, radius: f32, color: [f32; 4], duration: f32) {
        if self.rings.len() < 64 {
            self.rings.push(RingVfx {
                x,
                y,
                z,
                radius,
                color,
                life: duration,
                max_life: duration,
            });
        }
    }

    pub fn spawn_popup(&mut self, x: f32, y: f32, z: f32, text: String, color: [u8; 3]) {
        if self.popups.len() >= 26 {
            self.popups.remove(0);
        }
        self.popups.push(WorldPopup {
            x,
            y,
            z,
            text,
            color,
            life: 1.05,
        });
    }

    pub fn update(&mut self, dt: f32) {
        let mut s = self.sparks.len();
        while s > 0 {
            s -= 1;
            self.sparks[s].life -= dt;
            if self.sparks[s].life <= 0.0 {
                self.sparks.swap_remove(s);
            } else {
                self.sparks[s].y += self.sparks[s].vy * dt;
            }
        }
        let mut r = self.rings.len();
        while r > 0 {
            r -= 1;
            self.rings[r].life -= dt;
            if self.rings[r].life <= 0.0 {
                self.rings.swap_remove(r);
            }
        }
        let mut sr = self.screen_ripples.len();
        while sr > 0 {
            sr -= 1;
            self.screen_ripples[sr].life -= dt;
            if self.screen_ripples[sr].life <= 0.0 {
                self.screen_ripples.swap_remove(sr);
            }
        }
        let mut u = self.popups.len();
        while u > 0 {
            u -= 1;
            self.popups[u].life -= dt;
            self.popups[u].y += dt * 1.9;
            if self.popups[u].life <= 0.0 {
                self.popups.swap_remove(u);
            }
        }
        self.shake_trauma = (self.shake_trauma - dt * 2.8).max(0.0);
    }
}

pub fn hex_rgba(hex: u32, a: f32) -> [f32; 4] {
    let r = (((hex >> 16) & 0xff) as f32 / 255.0).powf(2.2);
    let g = (((hex >> 8) & 0xff) as f32 / 255.0).powf(2.2);
    let b = ((hex & 0xff) as f32 / 255.0).powf(2.2);
    [r, g, b, a]
}

fn lerp4(a: [f32; 4], b: [f32; 4], t: f32) -> [f32; 4] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        a[3] + (b[3] - a[3]) * t,
    ]
}

pub fn push_styled_inst(
    out: &mut Vec<BoxInstance>,
    max: usize,
    pos: [f32; 3],
    scale: [f32; 3],
    yaw: f32,
    pitch: f32,
    roll: f32,
    emissive: f32,
    style: f32,
    color: [f32; 4],
) {
    if out.len() >= max {
        return;
    }
    out.push(BoxInstance {
        pos_pad: [pos[0], pos[1], pos[2], 1.0],
        scale_yaw: [scale[0], scale[1], scale[2], yaw],
        rot_xz: [pitch, roll, emissive, style],
        color,
    });
}

pub fn push_inst(
    out: &mut Vec<BoxInstance>,
    max: usize,
    pos: [f32; 3],
    scale: [f32; 3],
    yaw: f32,
    pitch: f32,
    roll: f32,
    emissive: f32,
    color: [f32; 4],
) {
    push_styled_inst(out, max, pos, scale, yaw, pitch, roll, emissive, 0.0, color);
}

pub fn build_static_decor(world: &World, out: &mut SceneBuckets, max: usize) {
    out.clear();

    for ch in world.chunks.values() {
        let seed = ((ch.cx as u32).wrapping_mul(73_856_093))
            ^ ((ch.cz as u32).wrapping_mul(19_349_663))
            ^ world.seed;
        let mut rng = Mulberry32::new(seed);

        for lz in 0..CHUNK_CELLS {
            for lx in 0..CHUNK_CELLS {
                let r = rng.next_f32();
                let sx = if rng.next_f32() > 0.5 { 0.62 } else { -0.62 };
                let sz = if rng.next_f32() > 0.5 { 0.62 } else { -0.62 };
                let h_roll = rng.next_f32();

                let gx = ch.base_gx + lx;
                let gz = ch.base_gz + lz;
                let Some(c) = world.get_cell(gx, gz) else {
                    continue;
                };
                if c.cell_type != CellType::Grass || c.occupied || r > 0.28 {
                    continue;
                }
                let (wx, wz) = World::cell_to_world(gx, gz);
                let px = wx + sx;
                let pz = wz + sz;
                let py = world.get_height_at(px, pz);

                if ch.biome == BiomeId::Ruins && r < 0.13 {
                    let marble = hex_rgba(0xd6cfc2, 1.0);
                    let aged = hex_rgba(0xb5aea0, 1.0);
                    let moss = hex_rgba(0x4b6e3c, 1.0);
                    let ry = ((gx * 17 + gz * 31) as f32 * 0.7).sin() * std::f32::consts::PI;
                    let cy_r = ry.cos();
                    let sy_r = ry.sin();
                    let variant = ((gx.unsigned_abs() * 7 + gz.unsigned_abs() * 13) % 3) as u8;
                    match variant {
                        0 => {
                            let h = 1.15 + h_roll * 1.15;
                            push_inst(&mut out.boxes, max, [px, py + 0.14, pz], [0.76, 0.28, 0.76], ry, 0.0, 0.0, 0.0, aged);
                            push_inst(&mut out.boxes, max, [px, py + 0.30, pz], [0.58, 0.10, 0.58], ry, 0.0, 0.0, 0.0, marble);
                            push_inst(&mut out.cyls, max, [px, py + 0.32 + h * 0.5, pz], [0.40, h, 0.40], ry, 0.0, 0.0, 0.0, marble);
                            if h_roll > 0.45 {
                                push_inst(&mut out.boxes, max, [px, py + 0.32 + h, pz], [0.60, 0.16, 0.60], ry, 0.0, 0.0, 0.0, aged);
                                push_inst(&mut out.boxes, max, [px, py + 0.43 + h, pz], [0.48, 0.07, 0.48], ry, 0.0, 0.0, 0.0, moss);
                            }
                            let fx = px + cy_r * 0.68;
                            let fz = pz + sy_r * 0.68;
                            let fy = world.get_height_at(fx, fz);
                            push_inst(&mut out.cyls, max, [fx, fy + 0.18, fz], [0.36, 0.62, 0.36], ry + 0.4, std::f32::consts::FRAC_PI_2, 0.0, 0.0, aged);
                            push_inst(&mut out.rocks, max, [px - cy_r * 0.48, py + 0.12, pz - sy_r * 0.48], [0.34, 0.24, 0.30], ry, 0.2, 0.0, 0.0, aged);
                        }
                        1 => {
                            let h = 1.35 + h_roll * 0.65;
                            let span = 0.56_f32;
                            for side in [-1.0_f32, 1.0_f32] {
                                let bx = px + cy_r * (side * span);
                                let bz = pz + sy_r * (side * span);
                                let by = world.get_height_at(bx, bz);
                                push_inst(&mut out.boxes, max, [bx, by + 0.14, bz], [0.44, 0.28, 0.44], ry, 0.0, 0.0, 0.0, aged);
                                push_inst(&mut out.boxes, max, [bx, by + 0.26 + h * 0.5, bz], [0.30, h, 0.30], ry, 0.0, 0.0, 0.0, marble);
                            }
                            push_inst(&mut out.boxes, max, [px, py + 0.30 + h, pz], [span * 2.0 + 0.52, 0.24, 0.38], ry, 0.0, 0.04, 0.0, aged);
                            push_inst(&mut out.boxes, max, [px + cy_r * 0.12, py + 0.44 + h, pz + sy_r * 0.12], [0.78, 0.08, 0.32], ry, 0.0, 0.04, 0.0, moss);
                        }
                        _ => {
                            let w1 = 1.05;
                            let h1 = 0.72 + h_roll * 0.45;
                            push_inst(&mut out.boxes, max, [px, py + h1 * 0.5, pz], [w1, h1, 0.28], ry, 0.0, 0.0, 0.0, aged);
                            push_inst(&mut out.boxes, max, [px - cy_r * 0.22, py + h1 + 0.12, pz - sy_r * 0.22], [0.54, 0.24, 0.26], ry, 0.0, 0.0, 0.0, marble);
                            push_inst(&mut out.boxes, max, [px - cy_r * 0.22, py + h1 + 0.26, pz - sy_r * 0.22], [0.46, 0.07, 0.24], ry, 0.0, 0.0, 0.0, moss);
                            let wx2 = px + cy_r * 0.42 - sy_r * 0.38;
                            let wz2 = pz + sy_r * 0.42 + cy_r * 0.38;
                            let wy2 = world.get_height_at(wx2, wz2);
                            push_inst(&mut out.boxes, max, [wx2, wy2 + h1 * 0.36, wz2], [0.28, h1 * 0.72, 0.84], ry, 0.0, 0.0, 0.0, marble);
                            push_inst(&mut out.rocks, max, [px + sy_r * 0.55, py + 0.14, pz - cy_r * 0.55], [0.38, 0.26, 0.32], ry + 0.8, 0.15, 0.0, 0.0, aged);
                        }
                    }
                } else if ch.biome == BiomeId::Lava && r < 0.16 {
                    let h = 0.8 + h_roll * 0.9;
                    push_inst(&mut out.cyls, max, [px, py + h * 0.45, pz], [0.36, h, 0.36], 0.4, 0.0, 0.0, 0.7, hex_rgba(0xff6b2b, 1.0));
                } else if r >= 0.16 {
                    let s = 0.30 + h_roll * 0.32;
                    let rock_col = match ch.biome {
                        BiomeId::Mountains => hex_rgba(0x6d7075, 1.0),
                        BiomeId::Lava => hex_rgba(0x3a3234, 1.0),
                        BiomeId::Ocean => hex_rgba(0x88847a, 1.0),
                        _ => hex_rgba(0x7c7870, 1.0),
                    };
                    let rock_dark = match ch.biome {
                        BiomeId::Lava => hex_rgba(0x282124, 1.0),
                        _ => hex_rgba(0x625f59, 1.0),
                    };
                    let ry = r * 29.0;
                    push_inst(&mut out.rocks, max, [px, py + s * 0.32, pz], [s * 1.65, s * 1.15, s * 1.45], ry, (h_roll - 0.5) * 0.35, (r - 0.22) * 0.4, 0.0, rock_col);
                    let ox = ry.cos() * s * 0.72;
                    let oz = ry.sin() * s * 0.72;
                    push_inst(&mut out.rocks, max, [px + ox, py + s * 0.20, pz + oz], [s * 0.92, s * 0.72, s * 0.84], ry + 1.4, 0.22, -0.18, 0.0, rock_dark);
                }
            }
        }
    }

    for &(gx, gz, phase) in &world.lava_cells {
        let (wx, wz) = World::cell_to_world(gx, gz);
        let gy_l = world.get_height_at(wx, wz);
        let t = (phase.sin() * 0.5 + 0.5).clamp(0.0, 1.0);
        let col = lerp4(hex_rgba(0xd93814, 0.96), hex_rgba(0xffaa2b, 0.98), t);
        push_inst(&mut out.boxes, max, [wx, gy_l + 0.14, wz], [CELL_SIZE * 0.96, 0.22, CELL_SIZE * 0.96], 0.0, 0.0, 0.0, 0.95, col);
    }
}

pub struct RisingChunkAnim {
    pub cx: i32,
    pub cz: i32,
    pub timer: f32,
    pub duration: f32,
}

pub struct PendingTilePreview<'a> {
    pub choice: Option<DraftChoice>,
    pub rot_offset: u8,
    pub slots: &'a [FrontierSlot],
    pub hovered_slot: Option<FrontierSlot>,
}

pub fn gather_dynamic_instances(
    world: &World,
    towers: &[Tower],
    stories: &[StoryFragment],
    vfx: &VfxSystem,
    time: f32,
    hover_build: Option<(i32, i32, TowerTypeId, bool)>,
    selected_tower_idx: Option<usize>,
    preview_range: Option<f32>,
    pending_preview: Option<PendingTilePreview<'_>>,
    out: &mut SceneBuckets,
    max: usize,
) {
    out.clear();

    // 1. The Great Book Citadel (embedded cleanly into circular concentric terraced mound!)
    let hx = world.heart_x;
    let hz = world.heart_z;
    let gy = world.get_height_at(hx, hz);
    let stone = hex_rgba(0x7c766d, 1.0);
    let dark_stone = hex_rgba(0x56514b, 1.0);
    let oak = hex_rgba(0x704528, 1.0);
    let dark_oak = hex_rgba(0x452817, 1.0);
    let brass = hex_rgba(0xedb95e, 1.0);
    let crimson = hex_rgba(0xa82828, 1.0);
    let page_col = hex_rgba(0xfbf2dc, 1.0);
    let glow_col = hex_rgba(0xffe48c, 1.0);

    // 4-Tier Concentric Circular Stone Pedestal flush with the terrain & roads (zero overhanging steps!)
    let base_anchor = -7.5_f32;
    let terrace_tiers = [
        (8.60_f32, gy - 0.55_f32, dark_stone),
        (7.70_f32, gy - 0.15_f32, stone),
        (6.90_f32, gy + 0.25_f32, dark_stone),
        (6.25_f32, gy + 0.68_f32, stone),
    ];
    for (diam, top_t, scol) in terrace_tiers {
        let h = (top_t - base_anchor).max(0.4);
        push_inst(&mut out.cyls, max, [hx, base_anchor + h * 0.5, hz], [diam, h, diam], 0.39, 0.0, 0.0, 0.0, scol);
    }
    push_styled_inst(
        &mut out.cyls,
        max,
        [hx, gy + 0.90, hz],
        [5.95, 0.36, 5.95],
        0.39,
        0.0,
        0.0,
        world.great_book.shelf_pulse_timer,
        3.0,
        stone,
    );
    push_styled_inst(&mut out.cyls, max, [hx, gy + 1.18, hz], [5.65, 0.20, 5.65], 0.39, 0.0, 0.0, 0.15, 5.0, brass);

    let story_h = 2.15_f32;
    let gb_rise = world.great_book.rise_anim;
    let gb_ease = gb_rise * gb_rise * (3.0 - 2.0 * gb_rise);
    let gb_y_off = -gb_ease * story_h;
    let gb_rumble_x = if gb_rise > 0.0 { (time * 58.0).sin() * 0.09 * gb_rise } else { 0.0 };
    let gb_rumble_z = if gb_rise > 0.0 { (time * 51.0 + 1.3).cos() * 0.09 * gb_rise } else { 0.0 };
    let ghx = hx + gb_rumble_x;
    let ghz = hz + gb_rumble_z;

    for s_idx in 1..=world.great_book.tier {
        let y_base = gy + 1.28 + (s_idx - 1) as f32 * story_h + gb_y_off;
        let radius = (2.22 - ((s_idx - 1).min(8) as f32) * 0.05).max(1.55);
        push_inst(&mut out.cyls, max, [ghx, y_base + story_h * 0.5, ghz], [(radius - 0.24) * 2.0, story_h, (radius - 0.24) * 2.0], 0.39, 0.0, 0.0, 0.0, dark_oak);
        for &ly in &[0.12, 0.94, 1.76] {
            push_inst(&mut out.cyls, max, [ghx, y_base + ly, ghz], [(radius + 0.34) * 2.0, 0.10, (radius + 0.34) * 2.0], 0.39, 0.0, 0.0, 0.0, oak);
        }
        for corner in 0..8 {
            let ang = (corner as f32 / 8.0) * std::f32::consts::TAU + std::f32::consts::FRAC_PI_8;
            let px = ghx + ang.cos() * (radius + 0.16);
            let pz = ghz + ang.sin() * (radius + 0.16);
            push_inst(&mut out.boxes, max, [px, y_base + story_h * 0.5, pz], [0.18, story_h, 0.26], ang.cos().atan2(ang.sin()), 0.0, 0.0, 0.0, dark_oak);
        }
        push_inst(&mut out.cyls, max, [ghx, y_base + story_h, ghz], [(radius + 0.26) * 2.0, 0.12, (radius + 0.26) * 2.0], 0.39, 0.0, 0.0, 0.15, brass);
    }

    for sb in &world.great_book.shelf_books {
        if sb.borrowed || (sb.is_story_slot && !sb.story_arrived) {
            continue;
        }
        let col = if let Some(uid) = sb.story_uid {
            stories.iter().find(|s| s.uid == uid).map_or(sb.default_color, |s| s.color_hex)
        } else {
            sb.default_color
        };
        let em = if sb.story_uid.is_some() { 0.32 } else { 0.0 };
        let yaw = (sb.world_x - hx).atan2(sb.world_z - hz);
        push_styled_inst(
            &mut out.boxes,
            max,
            [sb.world_x + gb_rumble_x, sb.world_y + gb_y_off, sb.world_z + gb_rumble_z],
            [0.17, sb.height, 0.34],
            yaw,
            0.0,
            0.0,
            em,
            1.0,
            hex_rgba(col, 1.0),
        );
    }

    let top_y = gy + 1.28 + world.great_book.tier as f32 * story_h + gb_y_off;
    let sum_yaw = (time * 0.45).sin() * 0.22;
    let flap = 0.26 + (time * 1.6).sin() * 0.04;
    let spine_y = top_y + 1.02;
    let cy_s = sum_yaw.cos();
    let sy_s = sum_yaw.sin();
    push_inst(&mut out.cyls, max, [ghx, top_y + 0.44, ghz], [1.18, 0.82, 1.18], sum_yaw, 0.0, 0.0, 0.18, brass);
    push_styled_inst(&mut out.boxes, max, [ghx, spine_y, ghz], [0.28, 0.18, 1.68], sum_yaw, 0.0, 0.0, 0.10, 1.0, hex_rgba(0x781818, 1.0));
    push_inst(&mut out.boxes, max, [ghx, spine_y + 0.02, ghz], [0.32, 0.05, 0.34], sum_yaw, 0.0, 0.0, 0.25, brass);
    for side in [-1.0_f32, 1.0_f32] {
        let half_w = 0.60_f32;
        let lx = side * (0.09 + half_w * flap.cos());
        let ly = spine_y + half_w * flap.sin();
        let wx_c = ghx + cy_s * lx;
        let wz_c = ghz - sy_s * lx;
        push_styled_inst(&mut out.boxes, max, [wx_c, ly, wz_c], [1.22, 0.12, 1.64], sum_yaw, 0.0, side * flap, 0.08, 1.0, crimson);
        let plx = side * (0.07 + 0.56 * flap.cos());
        let ply = spine_y + 0.11 + 0.56 * flap.sin();
        let pwx = ghx + cy_s * plx;
        let pwz = ghz - sy_s * plx;
        push_styled_inst(&mut out.boxes, max, [pwx, ply, pwz], [1.10, 0.14, 1.52], sum_yaw, 0.0, side * flap, 0.15, 2.0, page_col);
    }
    let halo_y = top_y + 2.75 + (time * 2.5).sin() * 0.1;
    push_inst(&mut out.rings, max, [ghx, halo_y, ghz], [1.05, 0.12, 1.05], time * 1.2, 0.0, 0.0, 0.95, glow_col);

    // 2. Frontier Spawn Portals
    let p_frame = hex_rgba(0x4a345c, 1.0);
    let p_vortex = hex_rgba(0xc27aff, 0.96);
    for (i, p) in world.portals.iter().enumerate() {
        let rot = if p.dir == 1 || p.dir == 3 { std::f32::consts::FRAC_PI_2 } else { 0.0 };
        let (dx, dz) = if p.dir == 1 || p.dir == 3 { (0.0, 1.25) } else { (1.25, 0.0) };
        push_styled_inst(&mut out.boxes, max, [p.wx - dx, p.wy + 1.3, p.wz - dz], [0.40, 2.65, 0.44], rot, 0.0, 0.0, 0.0, 5.0, p_frame);
        push_styled_inst(&mut out.boxes, max, [p.wx + dx, p.wy + 1.3, p.wz + dz], [0.40, 2.65, 0.44], rot, 0.0, 0.0, 0.0, 5.0, p_frame);
        push_styled_inst(&mut out.boxes, max, [p.wx, p.wy + 2.68, p.wz], [3.05, 0.42, 0.56], rot, 0.0, 0.0, 0.0, 5.0, p_frame);
        push_styled_inst(&mut out.spheres, max, [p.wx, p.wy + 3.08, p.wz], [0.46, 0.46, 0.46], time + i as f32, 0.0, 0.0, 0.45, 5.0, brass);
        push_styled_inst(&mut out.boxes, max, [p.wx, p.wy + 1.3, p.wz], [2.15, 2.32, 0.28], rot, 0.0, 0.0, 0.45, 4.0, p_vortex);
    }

    // 3. Towers
    let dark_oak_t = hex_rgba(0x4a2c18, 1.0);
    let oak_t = hex_rgba(0x7a4a2a, 1.0);
    let iron = hex_rgba(0x4a4d56, 1.0);
    let copper = hex_rgba(0xb86b3a, 1.0);
    let dark_bronze = hex_rgba(0x5c4224, 1.0);
    let leather_t = hex_rgba(0x5e2b1d, 1.0);
    let pier_stone = hex_rgba(0x7c766d, 1.0);

    for t in towers {
        let bottom_y = -6.2_f32;
        let pier_h = (t.wy - bottom_y + 0.12).max(1.5);
        push_inst(&mut out.boxes, max, [t.wx, bottom_y + pier_h * 0.5, t.wz], [CELL_SIZE * 0.94, pier_h, CELL_SIZE * 0.94], 0.0, 0.0, 0.0, 0.0, pier_stone);

        let b0 = out.boxes.len();
        let c0 = out.cyls.len();
        let cn0 = out.cones.len();
        let s0 = out.spheres.len();
        let r0 = out.rings.len();

        push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 0.17, t.wz], [1.60, 0.34, 1.60], 0.0, 0.0, 0.0, 0.0, 1.0, dark_oak_t);
        push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 0.36, t.wz], [1.64, 0.08, 1.64], 0.0, 0.0, 0.0, 0.05, 5.0, brass);

        let sin_a = t.aim_yaw.sin();
        let cos_a = t.aim_yaw.cos();

        match t.type_id {
            TowerTypeId::Catalog => {
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 0.98, t.wz], [1.14, 1.24, 1.14], 0.0, 0.0, 0.0, 0.0, 1.0, leather_t);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 1.56, t.wz], [1.22, 0.10, 1.22], 0.0, 0.0, 0.0, 0.05, 5.0, brass);
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 1.80, t.wz], [0.88, 0.38, 0.88], t.aim_yaw, 0.0, 0.0, 0.05, 5.0, brass);
                push_styled_inst(&mut out.boxes, max, [t.wx + sin_a * 0.50, t.wy + 1.84, t.wz + cos_a * 0.50], [0.22, 0.16, 1.18], t.aim_yaw, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 2.04, t.wz], [0.36, 0.24, 0.36], t.aim_yaw, 0.0, 0.0, 0.08, 5.0, brass);
                let ammo_vis = t.stats.max_ammo.min(16) as usize;
                for ai in 0..ammo_vis {
                    let ang = time * 1.35 + (ai as f32 / ammo_vis as f32) * std::f32::consts::TAU + t.id as f32 * 0.7;
                    let ox = t.wx + ang.cos() * 0.86;
                    let oz = t.wz + ang.sin() * 0.86;
                    let bob = (time * 2.8 + ai as f32 * 0.9).sin() * 0.065;
                    let bm_yaw = (-ang.sin()).atan2(ang.cos());
                    push_styled_inst(&mut out.boxes, max, [ox, t.wy + 2.38 + bob, oz], [0.14, 0.045, 0.44], bm_yaw, 0.12, 0.18, 0.45, 5.0, brass);
                }
            }
            TowerTypeId::Bookshelf => {
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 1.08, t.wz], [1.38, 1.48, 0.86], t.aim_yaw, 0.0, 0.0, 0.0, 1.0, oak_t);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 1.78, t.wz], [1.46, 0.12, 0.94], t.aim_yaw, 0.0, 0.0, 0.04, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx + sin_a * 0.56, t.wy + 0.90, t.wz + cos_a * 0.56], [1.48, 0.26, 0.26], t.aim_yaw, 0.0, 0.0, 0.08, 5.0, brass);
            }
            TowerTypeId::Press => {
                push_styled_inst(&mut out.boxes, max, [t.wx - 0.56, t.wy + 1.20, t.wz], [0.24, 1.88, 0.28], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx + 0.56, t.wy + 1.20, t.wz], [0.24, 1.88, 0.28], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 2.10, t.wz], [1.48, 0.28, 0.44], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 1.50, t.wz], [1.14, 0.26, 1.14], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 1.36, t.wz], [1.06, 0.08, 1.06], 0.0, 0.0, 0.0, 0.0, 1.0, leather_t);
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 2.04, t.wz], [0.18, 1.18, 0.18], 0.0, 0.0, 0.0, 0.05, 5.0, brass);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 2.58, t.wz], [1.60, 0.12, 0.12], 0.0, 0.0, 0.0, 0.10, 5.0, brass);
                for end in [-0.80_f32, 0.80_f32] {
                    push_styled_inst(&mut out.spheres, max, [t.wx + end, t.wy + 2.58, t.wz], [0.24, 0.24, 0.24], 0.0, 0.0, 0.0, 0.12, 5.0, brass);
                }
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 2.34, t.wz], [0.24, 0.18, 0.24], 0.0, 0.0, 0.0, 0.45, 1.0, hex_rgba(0xe82828, 1.0));
            }
            TowerTypeId::Inkwell => {
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 0.52, t.wz], [1.26, 0.26, 1.26], 0.0, 0.0, 0.0, 0.0, 5.0, copper);
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 1.04, t.wz], [1.08, 0.82, 1.08], 0.0, 0.0, 0.0, 0.12, 6.0, hex_rgba(0x46b8e8, 1.0));
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 1.04, t.wz], [0.58, 0.58, 0.58], 0.0, 0.0, 0.0, 0.04, 5.0, brass);
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 1.54, t.wz], [1.22, 0.24, 1.22], 0.0, 0.0, 0.0, 0.05, 5.0, copper);
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 1.72, t.wz], [0.82, 0.42, 0.82], 0.0, 0.0, 0.0, 0.05, 5.0, brass);
                push_styled_inst(&mut out.cones, max, [t.wx + sin_a * 0.56, t.wy + 1.66, t.wz + cos_a * 0.56], [0.46, 0.68, 0.46], t.aim_yaw, -std::f32::consts::FRAC_PI_2, 0.0, 0.05, 5.0, brass);
            }
            TowerTypeId::Lamp => {
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 0.54, t.wz], [0.76, 0.30, 0.76], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.cyls, max, [t.wx - sin_a * 0.14, t.wy + 1.18, t.wz - cos_a * 0.14], [0.22, 1.10, 0.22], t.aim_yaw, -0.22, 0.0, 0.05, 5.0, dark_bronze);
                push_styled_inst(&mut out.spheres, max, [t.wx - sin_a * 0.24, t.wy + 1.74, t.wz - cos_a * 0.24], [0.34, 0.34, 0.34], 0.0, 0.0, 0.0, 0.08, 5.0, brass);
                push_styled_inst(&mut out.cyls, max, [t.wx - sin_a * 0.04, t.wy + 1.98, t.wz - cos_a * 0.04], [0.18, 0.58, 0.18], t.aim_yaw, 0.55, 0.0, 0.06, 5.0, brass);
                push_styled_inst(&mut out.cones, max, [t.wx + sin_a * 0.24, t.wy + 2.02, t.wz + cos_a * 0.24], [0.96, 0.78, 0.96], t.aim_yaw, -1.28, 0.0, 0.05, 5.0, dark_bronze);
                push_styled_inst(&mut out.spheres, max, [t.wx + sin_a * 0.44, t.wy + 1.94, t.wz + cos_a * 0.44], [0.44, 0.44, 0.44], t.aim_yaw, 0.0, 0.0, 1.25, 6.0, glow_col);
            }
            TowerTypeId::Glue => {
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 0.88, t.wz], [1.26, 0.98, 1.26], 0.0, 0.0, 0.0, 0.0, 1.0, oak_t);
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 0.62, t.wz], [0.66, 0.66, 0.66], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 1.18, t.wz], [0.66, 0.66, 0.66], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                let bubble = 0.04 * (time * 4.5 + t.id as f32).sin();
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 1.32 + bubble, t.wz], [1.06, 0.34, 1.06], 0.0, 0.0, 0.0, 0.22, 6.0, hex_rgba(0xe8c954, 1.0));
                push_styled_inst(&mut out.boxes, max, [t.wx + sin_a * 0.42, t.wy + 1.60, t.wz + cos_a * 0.42], [0.16, 0.14, 0.96], t.aim_yaw, -0.25, 0.0, 0.06, 5.0, brass);
            }
            TowerTypeId::Relay => {
                push_styled_inst(&mut out.boxes, max, [t.wx - 0.62, t.wy + 1.18, t.wz], [0.20, 1.56, 0.24], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx + 0.62, t.wy + 1.18, t.wz], [0.20, 1.56, 0.24], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 1.58, t.wz], [0.82, 0.82, 0.82], time * 0.8, std::f32::consts::FRAC_PI_2, 0.0, 0.12, 5.0, brass);
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 1.58, t.wz], [0.64, 0.64, 0.64], -time * 1.4, std::f32::consts::FRAC_PI_2, 0.45, 0.35, 5.0, hex_rgba(0xc882ff, 1.0));
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 1.58, t.wz], [0.52, 0.52, 0.52], time * 2.0, 0.0, 0.0, 0.65, 4.0, hex_rgba(0xc27aff, 0.95));
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 2.60, t.wz], [0.34, 0.34, 0.34], time * 2.0, 0.0, 0.0, 0.75, 5.0, glow_col);
            }
        }

        for (idx, st) in t.story_slots.iter().enumerate() {
            if let Some(story) = st {
                push_inst(&mut out.spheres, max, [t.wx + (idx as f32 - 1.0) * 0.42, t.wy + 0.48, t.wz + 0.76], [0.24, 0.24, 0.24], time * 2.0, 0.0, 0.0, 0.85, hex_rgba(story.color_hex, 1.0));
            }
        }

        if t.rise_anim > 0.0 {
            let ease = t.rise_anim * t.rise_anim * (3.0 - 2.0 * t.rise_anim);
            let dy = -ease * 2.35;
            let rx = (time * 66.0 + t.id as f32).sin() * 0.055 * t.rise_anim;
            let rz = (time * 59.0 + t.id as f32 * 1.7).cos() * 0.055 * t.rise_anim;
            for inst in &mut out.boxes[b0..] {
                inst.pos_pad[0] += rx;
                inst.pos_pad[1] += dy;
                inst.pos_pad[2] += rz;
            }
            for inst in &mut out.cyls[c0..] {
                inst.pos_pad[0] += rx;
                inst.pos_pad[1] += dy;
                inst.pos_pad[2] += rz;
            }
            for inst in &mut out.cones[cn0..] {
                inst.pos_pad[0] += rx;
                inst.pos_pad[1] += dy;
                inst.pos_pad[2] += rz;
            }
            for inst in &mut out.spheres[s0..] {
                inst.pos_pad[0] += rx;
                inst.pos_pad[1] += dy;
                inst.pos_pad[2] += rz;
            }
            for inst in &mut out.rings[r0..] {
                inst.pos_pad[0] += rx;
                inst.pos_pad[1] += dy;
                inst.pos_pad[2] += rz;
            }
        }
    }

    // 4. VFX Sparks & Rings
    let spark_col = hex_rgba(0xffe999, 1.0);
    for sp in &vfx.sparks {
        let sc = (sp.life * 2.4).min(1.0) * 0.22;
        push_inst(&mut out.spheres, max, [sp.x, sp.y, sp.z], [sc, sc, sc], 0.0, 0.0, 0.0, 1.0, spark_col);
    }
    for rv in &vfx.rings {
        let t = 1.0 - (rv.life / rv.max_life).clamp(0.0, 1.0);
        let rad = rv.radius * (0.45 + t * 0.65);
        let mut c = rv.color;
        c[3] *= 1.0 - t;
        push_inst(&mut out.rings, max, [rv.x, rv.y, rv.z], [rad, 0.10, rad], 0.0, 0.0, 0.0, 0.8, c);
    }

    // 5. Frontier Slot Pads & 3D Chunk Ghost Preview
    if let Some(prev) = pending_preview {
        for (i, slot) in prev.slots.iter().enumerate() {
            let is_hov = prev.hovered_slot.is_some_and(|h| h.cx == slot.cx && h.cz == slot.cz);
            let bob = 0.28 + (time * 5.0 + i as f32).sin() * 0.10;
            let alpha = if is_hov { 0.62 } else { 0.36 };
            push_inst(&mut out.boxes, max, [slot.wx, bob, slot.wz], [CHUNK_SIZE - 0.35, 0.34, CHUNK_SIZE - 0.35], 0.0, 0.0, 0.0, 0.72, hex_rgba(0xf2cf83, alpha));
            let pulse = 1.0 + (time * 4.5 + i as f32).sin() * 0.08;
            push_inst(
                &mut out.rings,
                max,
                [slot.wx, bob + 0.32, slot.wz],
                [CHUNK_SIZE * 0.42 * pulse, 0.14, CHUNK_SIZE * 0.42 * pulse],
                0.0,
                0.0,
                0.0,
                0.95,
                hex_rgba(if is_hov { 0x6ff2d1 } else { 0xf2cf83 }, if is_hov { 0.92 } else { 0.70 }),
            );
        }

        if let (Some(choice), Some(slot)) = (prev.choice, prev.hovered_slot) {
            let tpl = chunk_template(choice.template_idx);
            let base_rot = ((slot.entry_dir as i32 - 2 + 4) & 3) as u8;
            let rot = (base_rot + prev.rot_offset) & 3;
            let valid = world.validate_tile_placement(&slot, tpl, rot).is_ok();

            for lz in 0..CHUNK_CELLS {
                for lx in 0..CHUNK_CELLS {
                    let (rx, rz) = rotate_local(lx, lz, rot);
                    let is_road = tpl.path.contains(&(lx, lz));
                    let is_water = tpl.water.contains(&(lx, lz));
                    let tier = (tpl.tiers[lz as usize][lx as usize] + choice.tier_boost).min(4);
                    let h = if is_road { 0.32 } else if is_water { 0.16 } else { 0.48 + tier as f32 * 0.9 };
                    let wx = slot.wx + (rx as f32 - (CHUNK_CELLS - 1) as f32 * 0.5) * CELL_SIZE;
                    let wz = slot.wz + (rz as f32 - (CHUNK_CELLS - 1) as f32 * 0.5) * CELL_SIZE;
                    let col = if !valid {
                        hex_rgba(0xe04848, 0.78)
                    } else if is_road {
                        hex_rgba(0xa89272, 0.80)
                    } else if is_water {
                        hex_rgba(0x5cc4ff, 0.82)
                    } else {
                        hex_rgba(0x5ac489, 0.72)
                    };
                    push_inst(&mut out.boxes, max, [wx, 0.15 + h * 0.5, wz], [CELL_SIZE - 0.12, h, CELL_SIZE - 0.12], 0.0, 0.0, 0.0, 0.35, col);
                }
            }

            if !tpl.path.is_empty() {
                let mut road_dirs = [false; 4];
                road_dirs[((2 + rot) & 3) as usize] = true;
                for &ex in tpl.exits {
                    road_dirs[((ex + rot) & 3) as usize] = true;
                }
                for dir_idx in 0..4usize {
                    if !road_dirs[dir_idx] {
                        continue;
                    }
                    let d = DIRS[dir_idx];
                    if world.chunks.contains_key(&(slot.cx + d.dx, slot.cz + d.dz)) {
                        continue;
                    }
                    let ax = slot.wx + d.dx as f32 * (CHUNK_SIZE * 0.46);
                    let az = slot.wz + d.dz as f32 * (CHUNK_SIZE * 0.46);
                    let col = if valid { hex_rgba(0xd68cff, 0.95) } else { hex_rgba(0xff5c5c, 0.95) };
                    push_inst(&mut out.boxes, max, [ax, 1.45, az], [0.7, 0.7, 1.3], (d.dx as f32).atan2(d.dz as f32), 0.0, 0.0, 0.8, col);
                }
            }
        }
    }

    // 6. Build Placement Ghost + 3D Range Ring
    if let Some((gx, gz, tid, can_build)) = hover_build {
        let (wx, wz) = World::cell_to_world(gx, gz);
        let wy = world.get_height_at(wx, wz);
        let col = if can_build { hex_rgba(0x5ac489, 0.80) } else { hex_rgba(0xe0524c, 0.80) };
        push_inst(&mut out.boxes, max, [wx, wy + 0.14, wz], [1.75, 0.22, 1.75], 0.0, 0.0, 0.0, 0.45, col);
        let spec = tower_spec(tid);
        let boost = compute_height_boost(world.get_elevation_tier_at_cell(gx, gz));
        let r = spec.range * boost.range_mult;
        let ring_col = if can_build { hex_rgba(0xf2cf83, 0.75) } else { hex_rgba(0xe0524c, 0.75) };
        push_inst(&mut out.rings, max, [wx, wy + 0.18, wz], [r, 0.12, r], 0.0, 0.0, 0.0, 0.7, ring_col);
    } else if let Some(t_idx) = selected_tower_idx {
        if let Some(t) = towers.get(t_idx) {
            let r = preview_range.unwrap_or(t.stats.range);
            let ring_col = if r >= t.stats.range - 0.01 {
                hex_rgba(0xf2cf83, 0.85)
            } else {
                hex_rgba(0xe0524c, 0.85)
            };
            push_inst(&mut out.rings, max, [t.wx, t.wy + 0.18, t.wz], [r, 0.12, r], 0.0, 0.0, 0.0, 0.7, ring_col);
        }
    }
}
