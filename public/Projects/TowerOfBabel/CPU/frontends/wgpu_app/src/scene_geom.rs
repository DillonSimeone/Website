//! Builds detailed instanced 3D diorama geometry across 4 procedural mesh buckets:
//! boxes, octagonal cylinders, low-poly spheres, and rings.

use bytemuck::{Pod, Zeroable};
use tower_of_babel::books::{BookTypeId, KilledBookEvent};
use tower_of_babel::rng::Mulberry32;
use tower_of_babel::towers::{compute_height_boost, tower_spec, ProjectileKind, TowerTypeId};
use tower_of_babel::world::{
    chunk_template, rotate_local, BiomeId, CellType, DraftChoice, FrontierSlot, World, CELL_SIZE,
    CHUNK_CELLS, CHUNK_SIZE, DIRS,
};
use tower_of_babel::GameSim;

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

pub struct PageParticle {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub rx: f32,
    pub ry: f32,
    pub rz: f32,
    pub vr_x: f32,
    pub vr_y: f32,
    pub vr_z: f32,
    pub variant: u8,
    pub sway_phase: f32,
    pub life: f32,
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
    pub pages: Vec<PageParticle>,
    pub sparks: Vec<SparkParticle>,
    pub rings: Vec<RingVfx>,
    pub screen_ripples: Vec<ScreenRipple>,
    pub popups: Vec<WorldPopup>,
    pub shake_trauma: f32,
    spark_timer: f32,
    rng: Mulberry32,
}

impl VfxSystem {
    pub fn new(seed: u32) -> Self {
        Self {
            pages: Vec::with_capacity(260),
            sparks: Vec::with_capacity(180),
            rings: Vec::with_capacity(64),
            screen_ripples: Vec::with_capacity(8),
            popups: Vec::with_capacity(32),
            shake_trauma: 0.0,
            spark_timer: 0.0,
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

    pub fn spawn_page_burst(&mut self, wx: f32, wy: f32, wz: f32, count: usize) {
        for _ in 0..count {
            if self.pages.len() >= 260 {
                self.pages.remove(0);
            }
            let ang = self.rng.next_f32() * std::f32::consts::TAU;
            let spd = 1.4 + self.rng.next_f32() * 4.4;
            self.pages.push(PageParticle {
                x: wx + (self.rng.next_f32() - 0.5) * 0.35,
                y: wy + 0.3 + self.rng.next_f32() * 0.35,
                z: wz + (self.rng.next_f32() - 0.5) * 0.35,
                vx: ang.cos() * spd,
                vy: 2.6 + self.rng.next_f32() * 4.2,
                vz: ang.sin() * spd,
                rx: self.rng.next_f32() * std::f32::consts::TAU,
                ry: self.rng.next_f32() * std::f32::consts::TAU,
                rz: self.rng.next_f32() * std::f32::consts::TAU,
                vr_x: (self.rng.next_f32() - 0.5) * 9.0,
                vr_y: (self.rng.next_f32() - 0.5) * 8.0,
                vr_z: (self.rng.next_f32() - 0.5) * 9.0,
                variant: ((self.rng.next_f32() * 4.0) as u8) & 3,
                sway_phase: self.rng.next_f32() * std::f32::consts::TAU,
                life: 1.15 + self.rng.next_f32() * 0.95,
            });
        }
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

    pub fn ingest_sim_events(
        &mut self,
        killed: &[KilledBookEvent],
        craters: &[(f32, f32, f32)],
        press_ripples: &[tower_of_babel::towers::PressRippleEvent],
        tome_arrivals: &[[f32; 3]],
        heart_damage: u32,
        world: &World,
    ) {
        for k in killed {
            if k.is_ring_out {
                self.spawn_popup(k.x, (k.y + 4.0).max(-2.0), k.z, format!("RING OUT! +{}", k.reward), [126, 232, 255]);
            } else {
                // Physical LoosePages in BookSwarm ARE the exact flying & landing death pages!
                if k.spec_id == BookTypeId::Obsidian {
                    self.add_shake(0.50);
                    self.emit_sparks(k.x, k.y + 0.8, k.z, 24);
                    self.spawn_ring(k.x, k.y + 0.2, k.z, 4.2, hex_rgba(0xff7b29, 0.92), 0.55);
                }
                self.spawn_popup(k.x, k.y + 0.8, k.z, format!("+{}", k.reward), [242, 207, 131]);
            }
        }
        for rp in press_ripples {
            let dur = if rp.is_story_birth { 0.85 } else { 0.55 };
            let str_v = if rp.is_story_birth { 1.15 } else { 0.72 };
            if self.screen_ripples.len() >= 4 {
                self.screen_ripples.remove(0);
            }
            self.screen_ripples.push(ScreenRipple {
                x: rp.x,
                y: rp.y,
                z: rp.z,
                life: dur,
                max_life: dur,
                strength: str_v,
            });
            // 3D dark-void event ring + bright golden accretion halo
            let r_rad = if rp.is_story_birth { 5.4 } else { 3.2 };
            self.spawn_ring(rp.x, rp.y, rp.z, r_rad, hex_rgba(0x160a24, 0.92), dur);
            self.spawn_ring(rp.x, rp.y + 0.06, rp.z, r_rad * 1.12, hex_rgba(0xffd269, 0.95), dur * 0.9);
            self.emit_sparks(rp.x, rp.y + 0.5, rp.z, if rp.is_story_birth { 22 } else { 8 });
            self.add_shake(if rp.is_story_birth { 0.36 } else { 0.14 });
            if rp.is_story_birth {
                self.spawn_popup(rp.x, rp.y + 1.5, rp.z, "+1 Tome Bound!".to_string(), [255, 226, 133]);
            }
        }
        for arr in tome_arrivals {
            self.spawn_ring(arr[0], arr[1], arr[2], 2.4, hex_rgba(0xffd269, 0.95), 0.72);
            self.emit_sparks(arr[0], arr[1] + 0.3, arr[2], 14);
            self.spawn_popup(
                arr[0],
                arr[1] + 1.1,
                arr[2],
                "+1 Tome · +1 Page".to_string(),
                [126, 240, 172],
            );
        }
        for &(wx, wz, radius) in craters {
            let gy = world.get_height_at(wx, wz);
            self.spawn_ring(wx, gy + 0.18, wz, radius, hex_rgba(0xff944d, 0.85), 0.42);
            self.add_shake(0.22);
        }
        if heart_damage > 0 {
            self.add_shake(0.45);
            self.spawn_page_burst(world.heart_x, world.great_book.summit_y, world.heart_z, 14);
            self.spawn_popup(
                world.heart_x,
                world.great_book.summit_y + 1.2,
                world.heart_z,
                format!("-{} PAGE{}", heart_damage, if heart_damage > 1 { "S" } else { "" }),
                [255, 107, 107],
            );
        }
    }

    pub fn update(
        &mut self,
        dt: f32,
        couriers: &[tower_of_babel::couriers::Courier],
        towers: &[tower_of_babel::towers::Tower],
    ) {
        self.spark_timer += dt;
        if self.spark_timer >= 0.055 {
            self.spark_timer = 0.0;
            for c in couriers {
                let is_tome = matches!(
                    c.kind,
                    tower_of_babel::couriers::CourierKind::StoryDrop { from_press: true, .. }
                );
                self.emit_sparks(c.x, c.y, c.z, if is_tome { 3 } else { 1 });
            }
            for t in towers {
                if let Some([lx, ly, lz]) = t.lamp_target {
                    self.emit_sparks(lx, ly + 0.25, lz, 2);
                }
            }
        }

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
        let mut i = self.pages.len();
        while i > 0 {
            i -= 1;
            let p = &mut self.pages[i];
            p.life -= dt;
            if p.life <= 0.0 {
                self.pages.swap_remove(i);
                continue;
            }
            p.sway_phase += dt * 4.5;
            // Aerodynamic falling-leaf flutter & gentle gravity
            p.vy = (p.vy - 4.4 * dt).max(-1.6);
            p.vx = p.vx * (1.0 - 1.8 * dt) + p.sway_phase.sin() * 1.4 * dt;
            p.vz = p.vz * (1.0 - 1.8 * dt) + (p.sway_phase * 0.85).cos() * 1.4 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            p.rx += p.vr_x * dt;
            p.ry += p.vr_y * dt;
            p.rz += p.vr_z * dt;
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

pub fn srgb_rgba(r: f32, g: f32, b: f32, a: f32) -> [f32; 4] {
    [r.powf(2.2), g.powf(2.2), b.powf(2.2), a]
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

/// Deterministic per-chunk decor: RNG is seeded per (cx, cz) and always advances identically per cell
/// BEFORE checking `occupied`, so placing towers never teleports trees or rocks!
pub fn build_static_decor(world: &World, skip_chunks: &[(i32, i32)], out: &mut SceneBuckets, max: usize) {
    out.clear();

    for ch in world.chunks.values() {
        if skip_chunks.iter().any(|&(sx, sz)| sx == ch.cx && sz == ch.cz) {
            continue;
        }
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
                    // Ancient Library Ruins: broken marble colonnades, crumbling archways, and mossy stone wall corners!
                    let marble = hex_rgba(0xd6cfc2, 1.0);
                    let aged = hex_rgba(0xb5aea0, 1.0);
                    let moss = hex_rgba(0x4b6e3c, 1.0);
                    let ry = ((gx * 17 + gz * 31) as f32 * 0.7).sin() * std::f32::consts::PI;
                    let cy_r = ry.cos();
                    let sy_r = ry.sin();
                    let variant = ((gx.unsigned_abs() * 7 + gz.unsigned_abs() * 13) % 3) as u8;
                    match variant {
                        0 => {
                            // Broken Marble Colonnade: stepped plinth + fluted column + snapped capital + fallen drum nearby
                            let h = 1.15 + h_roll * 1.15;
                            push_inst(&mut out.boxes, max, [px, py + 0.14, pz], [0.76, 0.28, 0.76], ry, 0.0, 0.0, 0.0, aged);
                            push_inst(&mut out.boxes, max, [px, py + 0.30, pz], [0.58, 0.10, 0.58], ry, 0.0, 0.0, 0.0, marble);
                            push_inst(&mut out.cyls, max, [px, py + 0.32 + h * 0.5, pz], [0.40, h, 0.40], ry, 0.0, 0.0, 0.0, marble);
                            if h_roll > 0.45 {
                                push_inst(&mut out.boxes, max, [px, py + 0.32 + h, pz], [0.60, 0.16, 0.60], ry, 0.0, 0.0, 0.0, aged);
                                push_inst(&mut out.boxes, max, [px, py + 0.43 + h, pz], [0.48, 0.07, 0.48], ry, 0.0, 0.0, 0.0, moss);
                            }
                            // Fallen column drum resting on the grass beside the base
                            let fx = px + cy_r * 0.68;
                            let fz = pz + sy_r * 0.68;
                            let fy = world.get_height_at(fx, fz);
                            push_inst(&mut out.cyls, max, [fx, fy + 0.18, fz], [0.36, 0.62, 0.36], ry + 0.4, std::f32::consts::FRAC_PI_2, 0.0, 0.0, aged);
                            push_inst(&mut out.rocks, max, [px - cy_r * 0.48, py + 0.12, pz - sy_r * 0.48], [0.34, 0.24, 0.30], ry, 0.2, 0.0, 0.0, aged);
                        }
                        1 => {
                            // Crumbling Stone Archway: twin square piers + cracked overhanging stone lintel + moss cap
                            let h = 1.35 + h_roll * 0.65;
                            let span = 0.56_f32;
                            for side in [-1.0_f32, 1.0_f32] {
                                let bx = px + cy_r * (side * span);
                                let bz = pz + sy_r * (side * span);
                                let by = world.get_height_at(bx, bz);
                                push_inst(&mut out.boxes, max, [bx, by + 0.14, bz], [0.44, 0.28, 0.44], ry, 0.0, 0.0, 0.0, aged);
                                push_inst(&mut out.boxes, max, [bx, by + 0.26 + h * 0.5, bz], [0.30, h, 0.30], ry, 0.0, 0.0, 0.0, marble);
                            }
                            // Cracked lintel spanning both piers
                            push_inst(&mut out.boxes, max, [px, py + 0.30 + h, pz], [span * 2.0 + 0.52, 0.24, 0.38], ry, 0.0, 0.04, 0.0, aged);
                            push_inst(&mut out.boxes, max, [px + cy_r * 0.12, py + 0.44 + h, pz + sy_r * 0.12], [0.78, 0.08, 0.32], ry, 0.0, 0.04, 0.0, moss);
                        }
                        _ => {
                            // Ruined Masonry L-Wall Corner: staggered weathered ashlar blocks + mossy cap + scattered rubble
                            let w1 = 1.05;
                            let h1 = 0.72 + h_roll * 0.45;
                            push_inst(&mut out.boxes, max, [px, py + h1 * 0.5, pz], [w1, h1, 0.28], ry, 0.0, 0.0, 0.0, aged);
                            push_inst(&mut out.boxes, max, [px - cy_r * 0.22, py + h1 + 0.12, pz - sy_r * 0.22], [0.54, 0.24, 0.26], ry, 0.0, 0.0, 0.0, marble);
                            push_inst(&mut out.boxes, max, [px - cy_r * 0.22, py + h1 + 0.26, pz - sy_r * 0.22], [0.46, 0.07, 0.24], ry, 0.0, 0.0, 0.0, moss);
                            // Perpendicular broken corner wing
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
                } else if r < 0.16 && ch.biome != BiomeId::Lava {
                    // Procedural branching trees & swaying leaf clusters are rendered by TreeRenderer (trees.rs)!
                } else {
                    // Faceted angular low-poly boulder cluster (uses custom rock mesh, never smooth sphere blobs!)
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
                    push_inst(
                        &mut out.rocks,
                        max,
                        [px, py + s * 0.32, pz],
                        [s * 1.65, s * 1.15, s * 1.45],
                        ry,
                        (h_roll - 0.5) * 0.35,
                        (r - 0.22) * 0.4,
                        0.0,
                        rock_col,
                    );
                    // Companion angular stone nestled beside the main boulder
                    let ox = ry.cos() * s * 0.72;
                    let oz = ry.sin() * s * 0.72;
                    push_inst(
                        &mut out.rocks,
                        max,
                        [px + ox, py + s * 0.20, pz + oz],
                        [s * 0.92, s * 0.72, s * 0.84],
                        ry + 1.4,
                        0.22,
                        -0.18,
                        0.0,
                        rock_dark,
                    );
                }
            }
        }
    }

    // Static molten lava pool slabs (baked once per world rebuild instead of per-frame dynamic boxes!)
    for &(gx, gz, phase) in &world.lava_cells {
        let (wx, wz) = World::cell_to_world(gx, gz);
        let gy_l = world.get_height_at(wx, wz);
        let t = (phase.sin() * 0.5 + 0.5).clamp(0.0, 1.0);
        let col = lerp4(hex_rgba(0xd93814, 0.96), hex_rgba(0xffaa2b, 0.98), t);
        push_inst(
            &mut out.boxes,
            max,
            [wx, gy_l + 0.14, wz],
            [CELL_SIZE * 0.96, 0.22, CELL_SIZE * 0.96],
            0.0,
            0.0,
            0.0,
            0.95,
            col,
        );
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

/// Gathers all dynamic frame instances into the 4 shape buckets.
pub fn gather_dynamic_instances(
    sim: &GameSim,
    vfx: &VfxSystem,
    time: f32,
    hover_build: Option<(i32, i32, TowerTypeId, bool)>,
    selected_tower_idx: Option<usize>,
    preview_range: Option<f32>,
    pending_preview: Option<PendingTilePreview<'_>>,
    rising_chunks: &[RisingChunkAnim],
    out: &mut SceneBuckets,
    max: usize,
) {
    out.clear();

    // (Procedural branching trees & leaves are rendered by TreeRenderer in trees.rs)

    // 1. The Great Book Citadel
    let hx = sim.world.heart_x;
    let hz = sim.world.heart_z;
    let gy = sim.world.get_height_at(hx, hz);
    let stone = hex_rgba(0x7c766d, 1.0);
    let dark_stone = hex_rgba(0x56514b, 1.0);
    let oak = hex_rgba(0x704528, 1.0);
    let dark_oak = hex_rgba(0x452817, 1.0);
    let brass = hex_rgba(0xedb95e, 1.0);
    let crimson = hex_rgba(0xa82828, 1.0);
    let page_col = hex_rgba(0xfbf2dc, 1.0);
    let glow_col = hex_rgba(0xffe48c, 1.0);

    // Clean 4-Tier Concentric Circular Stone Pedestal centered directly under The Great Book
    // (steps smoothly all the way down into the roads on every side — zero awkward corners or overhangs!)
    let road_y = sim.world.get_height_at(hx + 3.8, hz - 3.8).min(0.18);
    let base_anchor = -7.5_f32;
    let terrace_tiers = [
        (8.90_f32, road_y + 0.14_f32, dark_stone),
        (8.05_f32, road_y + 0.42_f32, stone),
        (7.25_f32, gy + 0.34_f32, dark_stone),
        (6.50_f32, gy + 0.72_f32, stone),
    ];
    for (diam, top_t, scol) in terrace_tiers {
        let h = (top_t - base_anchor).max(0.4);
        push_inst(
            &mut out.cyls,
            max,
            [hx, base_anchor + h * 0.5, hz],
            [diam, h, diam],
            0.39,
            0.0,
            0.0,
            0.0,
            scol,
        );
    }
    // Glowing rune-inscribed circular stone crown + brushed brass collar beneath the oak shelves!
    push_styled_inst(
        &mut out.cyls,
        max,
        [hx, gy + 0.92, hz],
        [6.15, 0.36, 6.15],
        0.39,
        0.0,
        0.0,
        sim.world.great_book.shelf_pulse_timer,
        3.0,
        stone,
    );
    push_styled_inst(&mut out.cyls, max, [hx, gy + 1.18, hz], [5.65, 0.20, 5.65], 0.39, 0.0, 0.0, 0.15, 5.0, brass);

    let story_h = 2.15_f32;
    let gb_rise = sim.world.great_book.rise_anim;
    let gb_ease = gb_rise * gb_rise * (3.0 - 2.0 * gb_rise);
    let gb_y_off = -gb_ease * story_h;
    let gb_rumble_x = if gb_rise > 0.0 { (time * 58.0).sin() * 0.09 * gb_rise } else { 0.0 };
    let gb_rumble_z = if gb_rise > 0.0 { (time * 51.0 + 1.3).cos() * 0.09 * gb_rise } else { 0.0 };
    let ghx = hx + gb_rumble_x;
    let ghz = hz + gb_rumble_z;

    for s_idx in 1..=sim.world.great_book.tier {
        let y_base = gy + 1.28 + (s_idx - 1) as f32 * story_h + gb_y_off;
        let radius = (2.22 - ((s_idx - 1).min(8) as f32) * 0.05).max(1.55);
        // Recessed dark-oak core drum
        push_inst(&mut out.cyls, max, [ghx, y_base + story_h * 0.5, ghz], [(radius - 0.24) * 2.0, story_h, (radius - 0.24) * 2.0], 0.39, 0.0, 0.0, 0.0, dark_oak);
        // Deep protruding oak shelves directly beneath each of the 2 book rows + top cornice
        for &ly in &[0.12, 0.94, 1.76] {
            push_inst(&mut out.cyls, max, [ghx, y_base + ly, ghz], [(radius + 0.34) * 2.0, 0.10, (radius + 0.34) * 2.0], 0.39, 0.0, 0.0, 0.0, oak);
        }
        // 8 vertical oak corner pilasters framing the recessed bookshelf alcoves
        for corner in 0..8 {
            let ang = (corner as f32 / 8.0) * std::f32::consts::TAU + std::f32::consts::FRAC_PI_8;
            let px = ghx + ang.cos() * (radius + 0.16);
            let pz = ghz + ang.sin() * (radius + 0.16);
            push_inst(&mut out.boxes, max, [px, y_base + story_h * 0.5, pz], [0.18, story_h, 0.26], ang.cos().atan2(ang.sin()), 0.0, 0.0, 0.0, dark_oak);
        }
        push_inst(&mut out.cyls, max, [ghx, y_base + story_h, ghz], [(radius + 0.26) * 2.0, 0.12, (radius + 0.26) * 2.0], 0.39, 0.0, 0.0, 0.15, brass);
    }

    for sb in &sim.world.great_book.shelf_books {
        if sb.borrowed || (sb.is_story_slot && !sb.story_arrived) {
            continue;
        }
        let col = if let Some(uid) = sb.story_uid {
            sim.stories
                .iter()
                .find(|s| s.uid == uid)
                .map_or(sb.default_color, |s| s.color_hex)
        } else {
            sb.default_color
        };
        let em = if sb.story_uid.is_some() { 0.32 } else { 0.0 };
        // Spines face radially outward from the Great Book center!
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

    let top_y = gy + 1.28 + sim.world.great_book.tier as f32 * story_h + gb_y_off;
    let sum_yaw = (time * 0.45).sin() * 0.22;
    let flap = 0.26 + (time * 1.6).sin() * 0.04;
    let spine_y = top_y + 1.02;
    let cy_s = sum_yaw.cos();
    let sy_s = sum_yaw.sin();
    // Brass lectern pedestal + solid central spine joining both halves seamlessly!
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

    // 2. Frontier Spawn Portals (Double-Sided Swirling Vortex + Hammered Bronze Frame!)
    let p_frame = hex_rgba(0x4a345c, 1.0);
    let p_vortex = hex_rgba(0xc27aff, 0.96);
    for (i, p) in sim.world.portals.iter().enumerate() {
        let rot = if p.dir == 1 || p.dir == 3 { std::f32::consts::FRAC_PI_2 } else { 0.0 };
        let (dx, dz) = if p.dir == 1 || p.dir == 3 { (0.0, 1.25) } else { (1.25, 0.0) };
        push_styled_inst(&mut out.boxes, max, [p.wx - dx, p.wy + 1.3, p.wz - dz], [0.40, 2.65, 0.44], rot, 0.0, 0.0, 0.0, 5.0, p_frame);
        push_styled_inst(&mut out.boxes, max, [p.wx + dx, p.wy + 1.3, p.wz + dz], [0.40, 2.65, 0.44], rot, 0.0, 0.0, 0.0, 5.0, p_frame);
        push_styled_inst(&mut out.boxes, max, [p.wx, p.wy + 2.68, p.wz], [3.05, 0.42, 0.56], rot, 0.0, 0.0, 0.0, 5.0, p_frame);
        push_styled_inst(&mut out.spheres, max, [p.wx, p.wy + 3.08, p.wz], [0.46, 0.46, 0.46], time + i as f32, 0.0, 0.0, 0.45, 5.0, brass);
        // Thick 3D vortex slab so BOTH front and back faces render the swirling arcane spiral!
        push_styled_inst(&mut out.boxes, max, [p.wx, p.wy + 1.3, p.wz], [2.15, 2.32, 0.28], rot, 0.0, 0.0, 0.45, 4.0, p_vortex);
    }

    // 3. Shallow Water Tiles & Cascading Waterfalls
    for c in sim.water.cells.values() {
        if c.depth < 0.03 {
            continue;
        }
        let ground = sim.world.get_vert(c.hx, c.hz).map_or(0.0, |v| v.base + v.deform);
        let ripple = (time * 4.5 + c.hx as f32 * 0.9 + c.hz as f32 * 0.7).sin() * 0.03;
        let h = (c.depth * 0.85).min(0.85);
        let spd = c.vx.hypot(c.vz) * 0.14;
        let foam = (spd * 0.55).max(if c.depth < 0.09 { 0.32 } else { 0.0 }).min(1.0);
        push_inst(
            &mut out.boxes,
            max,
            [c.hx as f32, ground + h * 0.5 + 0.05 + ripple, c.hz as f32],
            [1.06, (h * 0.5).max(0.12), 1.06],
            0.0,
            0.0,
            0.0,
            0.18,
            srgb_rgba(0.16 + foam * 0.68, 0.52 + foam * 0.38, 0.78 + foam * 0.20, 0.85),
        );
    }
    for (i, wf) in sim.water.waterfalls.iter().enumerate() {
        let shimmer = (time * 9.0 + i as f32 * 1.7).sin() * 0.12;
        let yaw = if wf.dir_x != 0 { std::f32::consts::FRAC_PI_2 } else { 0.0 };
        push_inst(
            &mut out.boxes,
            max,
            [wf.x, wf.y - 5.6 + shimmer, wf.z],
            [0.95 * (0.65 + wf.strength * 0.45), 11.5, 0.28],
            yaw,
            0.0,
            0.0,
            0.45,
            hex_rgba(0x7fd6ff, 0.78),
        );
    }

    // (Molten lava pools are baked into static_decor_box_buf for maximum FPS!)

    // 4. Towers (Rich Metal, Stitched Leather, Carved Oak & Blown Glass Silhouettes!)
    let dark_oak_t = hex_rgba(0x4a2c18, 1.0);
    let oak_t = hex_rgba(0x7a4a2a, 1.0);
    let leather_t = hex_rgba(0x5e2b1d, 1.0);
    let iron = hex_rgba(0x4a4d56, 1.0);
    let copper = hex_rgba(0xb86b3a, 1.0);
    let dark_bronze = hex_rgba(0x5c4224, 1.0);
    let pier_stone = hex_rgba(0x7c766d, 1.0);
    for t in &sim.towers.towers {
        // Stone masonry pier underneath tower
        let bottom_y = -6.2_f32;
        let pier_h = (t.wy - bottom_y + 0.12).max(1.5);
        push_inst(&mut out.boxes, max, [t.wx, bottom_y + pier_h * 0.5, t.wz], [CELL_SIZE * 0.94, pier_h, CELL_SIZE * 0.94], 0.0, 0.0, 0.0, 0.0, pier_stone);

        let b0 = out.boxes.len();
        let c0 = out.cyls.len();
        let cn0 = out.cones.len();
        let s0 = out.spheres.len();
        let r0 = out.rings.len();

        // Dark-oak plinth + brushed-brass beveled trim plate
        push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 0.17, t.wz], [1.60, 0.34, 1.60], 0.0, 0.0, 0.0, 0.0, 1.0, dark_oak_t);
        push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 0.36, t.wz], [1.64, 0.08, 1.64], 0.0, 0.0, 0.0, 0.05, 5.0, brass);

        let sin_a = t.aim_yaw.sin();
        let cos_a = t.aim_yaw.cos();
        let slam_kick = (t.anim_phase * std::f32::consts::PI).sin();

        match t.type_id {
            TowerTypeId::Catalog => {
                // Stitched-leather & oak archive tower + brushed-brass rotary drum + iron launch rails
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 0.98, t.wz], [1.14, 1.24, 1.14], 0.0, 0.0, 0.0, 0.0, 1.0, leather_t);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 1.56, t.wz], [1.22, 0.10, 1.22], 0.0, 0.0, 0.0, 0.05, 5.0, brass);
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 1.80, t.wz], [0.88, 0.38, 0.88], t.aim_yaw, 0.0, 0.0, 0.05, 5.0, brass);
                let bx = t.wx + sin_a * (0.50 - slam_kick * 0.18);
                let bz = t.wz + cos_a * (0.50 - slam_kick * 0.18);
                push_styled_inst(&mut out.boxes, max, [bx, t.wy + 1.84, bz], [0.22, 0.16, 1.18], t.aim_yaw, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 2.04, t.wz], [0.36, 0.24, 0.36], t.aim_yaw, 0.0, 0.0, 0.08, 5.0, brass);
                // Diegetic ammo halo: remaining bookmarks gently orbit in a floating circle above the tower!
                let ammo_vis = (t.ammo.floor() as usize).min(24);
                if ammo_vis > 0 {
                    let orbit_r = 0.86_f32;
                    for ai in 0..ammo_vis {
                        let ang = time * 1.35 + (ai as f32 / ammo_vis as f32) * std::f32::consts::TAU + t.id as f32 * 0.7;
                        let ox = t.wx + ang.cos() * orbit_r;
                        let oz = t.wz + ang.sin() * orbit_r;
                        let bob = (time * 2.8 + ai as f32 * 0.9).sin() * 0.065;
                        // Oriented tangentially along the gentle orbit
                        let bm_yaw = (-ang.sin()).atan2(ang.cos());
                        push_styled_inst(
                            &mut out.boxes,
                            max,
                            [ox, t.wy + 2.38 + bob, oz],
                            [0.14, 0.045, 0.44],
                            bm_yaw,
                            0.12,
                            0.18,
                            0.45,
                            5.0,
                            brass,
                        );
                    }
                }
            }
            TowerTypeId::Bookshelf => {
                // Leather-bound oak cabinet + iron bands + heavy brushed-brass battering ram
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 1.08, t.wz], [1.38, 1.48, 0.86], t.aim_yaw, 0.0, 0.0, 0.0, 1.0, oak_t);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 1.78, t.wz], [1.46, 0.12, 0.94], t.aim_yaw, 0.0, 0.0, 0.04, 5.0, iron);
                let ram_dist = 0.56 + slam_kick * 0.62;
                push_styled_inst(&mut out.boxes, max, [t.wx + sin_a * ram_dist, t.wy + 0.90, t.wz + cos_a * ram_dist], [1.48, 0.26, 0.26], t.aim_yaw, 0.0, 0.0, 0.08, 5.0, brass);
            }
            TowerTypeId::Press => {
                // Heavy wrought-iron H-frame + stitched-leather platen cushion + deliberate spinning brass turn-handle
                push_styled_inst(&mut out.boxes, max, [t.wx - 0.56, t.wy + 1.20, t.wz], [0.24, 1.88, 0.28], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx + 0.56, t.wy + 1.20, t.wz], [0.24, 1.88, 0.28], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + 2.10, t.wz], [1.48, 0.28, 0.44], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                let bind_kick = if t.press_bind_timer > 0.0 {
                    // Slow deliberate cranking stroke over 1.5s — ONLY when binding a 70/70 tome!
                    let u = (1.0 - t.press_bind_timer / 1.50).clamp(0.0, 1.0);
                    (u * std::f32::consts::PI).sin()
                } else {
                    0.0
                };
                let stroke = bind_kick;
                let plate_y = 1.50 - stroke * 0.84;
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + plate_y, t.wz], [1.14, 0.26, 1.14], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx, t.wy + plate_y - 0.14, t.wz], [1.06, 0.08, 1.06], 0.0, 0.0, 0.0, 0.0, 1.0, leather_t);
                let handle_yaw = if t.press_bind_timer > 0.0 {
                    (1.50 - t.press_bind_timer) * 2.2 * std::f32::consts::TAU
                } else {
                    0.0
                };
                let handle_y = t.wy + 2.58 - stroke * 0.58;
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + (plate_y + 2.58 - stroke * 0.58) * 0.5, t.wz], [0.18, 1.18, 0.18], handle_yaw, 0.0, 0.0, 0.05, 5.0, brass);
                push_styled_inst(&mut out.boxes, max, [t.wx, handle_y, t.wz], [1.60, 0.12, 0.12], handle_yaw, 0.0, 0.0, 0.10, 5.0, brass);
                for end in [-0.80_f32, 0.80_f32] {
                    push_styled_inst(&mut out.spheres, max, [t.wx + handle_yaw.cos() * end, handle_y, t.wz - handle_yaw.sin() * end], [0.24, 0.24, 0.24], 0.0, 0.0, 0.0, 0.12, 5.0, brass);
                }
                // Crimson silk thread spool mounted cleanly atop the Press crossbeam (string anchor — zero clipping!)
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 2.34, t.wz], [0.24, 0.18, 0.24], 0.0, 0.0, 0.0, 0.45, 1.0, hex_rgba(0xe82828, 1.0));
            }
            TowerTypeId::Inkwell => {
                // Pressurized copper/brass boiler tank + glossy blown-glass sight cylinder (opaque style 6, zero depth-clip!) + flared brass siphon nozzle
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 0.52, t.wz], [1.26, 0.26, 1.26], 0.0, 0.0, 0.0, 0.0, 5.0, copper);
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 1.04, t.wz], [1.08, 0.82, 1.08], 0.0, 0.0, 0.0, 0.12, 6.0, hex_rgba(0x46b8e8, 1.0));
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 1.04, t.wz], [0.58, 0.58, 0.58], 0.0, 0.0, 0.0, 0.04, 5.0, brass);
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 1.54, t.wz], [1.22, 0.24, 1.22], 0.0, 0.0, 0.0, 0.05, 5.0, copper);
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 1.72, t.wz], [0.82, 0.42, 0.82], 0.0, 0.0, 0.0, 0.05, 5.0, brass);
                // Aimed flared brass water-torrent nozzle
                let nx = t.wx + sin_a * 0.56;
                let nz = t.wz + cos_a * 0.56;
                push_styled_inst(&mut out.cones, max, [nx, t.wy + 1.66, nz], [0.46, 0.68, 0.46], t.aim_yaw, -std::f32::consts::FRAC_PI_2, 0.0, 0.05, 5.0, brass);
            }
            TowerTypeId::Lamp => {
                // Articulated Victorian Brass Searchlight: cast-iron base, angled brass gooseneck arm, flared brass cone hood + warm glowing Fresnel lens!
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 0.54, t.wz], [0.76, 0.30, 0.76], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.cyls, max, [t.wx - sin_a * 0.14, t.wy + 1.18, t.wz - cos_a * 0.14], [0.22, 1.10, 0.22], t.aim_yaw, -0.22, 0.0, 0.05, 5.0, dark_bronze);
                push_styled_inst(&mut out.spheres, max, [t.wx - sin_a * 0.24, t.wy + 1.74, t.wz - cos_a * 0.24], [0.34, 0.34, 0.34], 0.0, 0.0, 0.0, 0.08, 5.0, brass);
                push_styled_inst(&mut out.cyls, max, [t.wx - sin_a * 0.04, t.wy + 1.98, t.wz - cos_a * 0.04], [0.18, 0.58, 0.18], t.aim_yaw, 0.55, 0.0, 0.06, 5.0, brass);
                // Flared brushed-brass conical searchlight hood aimed forward & slightly down
                let hood_x = t.wx + sin_a * 0.24;
                let hood_z = t.wz + cos_a * 0.24;
                push_styled_inst(&mut out.cones, max, [hood_x, t.wy + 2.02, hood_z], [0.96, 0.78, 0.96], t.aim_yaw, -1.28, 0.0, 0.05, 5.0, dark_bronze);
                // Bright amber Fresnel lens bulb seated neatly inside the open flare
                let bulb_x = t.wx + sin_a * 0.44;
                let bulb_z = t.wz + cos_a * 0.44;
                push_styled_inst(&mut out.spheres, max, [bulb_x, t.wy + 1.94, bulb_z], [0.44, 0.44, 0.44], t.aim_yaw, 0.0, 0.0, 1.25, 6.0, glow_col);
                if let Some([lx, ly, lz]) = t.lamp_target {
                    let sx = t.wx + sin_a * 0.56;
                    let sy = t.wy + 1.90;
                    let sz = t.wz + cos_a * 0.56;
                    let dx = lx - sx;
                    let dy = ly - sy;
                    let dz = lz - sz;
                    let len = (dx * dx + dy * dy + dz * dz).sqrt().max(0.1);
                    let yaw = dx.atan2(dz);
                    let pitch = -dy.atan2(dx.hypot(dz));
                    let flicker = 0.85 + (time * 38.0).sin() * 0.20;
                    push_inst(&mut out.boxes, max, [(sx + lx) * 0.5, (sy + ly) * 0.5, (sz + lz) * 0.5], [0.22 * flicker, 0.22 * flicker, len], yaw, pitch, 0.0, 1.25, hex_rgba(0xffa438, 0.55));
                    push_inst(&mut out.boxes, max, [(sx + lx) * 0.5, (sy + ly) * 0.5, (sz + lz) * 0.5], [0.09, 0.09, len], yaw, pitch, 0.0, 1.75, hex_rgba(0xfff1b0, 0.95));
                }
            }
            TowerTypeId::Glue => {
                // Iron-hooped oak cauldron + bubbling amber resin dome + brass ladle spout!
                push_styled_inst(&mut out.cyls, max, [t.wx, t.wy + 0.88, t.wz], [1.26, 0.98, 1.26], 0.0, 0.0, 0.0, 0.0, 1.0, oak_t);
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 0.62, t.wz], [0.66, 0.66, 0.66], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 1.18, t.wz], [0.66, 0.66, 0.66], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                let bubble = 0.04 * (time * 4.5 + t.id as f32).sin();
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 1.32 + bubble, t.wz], [1.06, 0.34, 1.06], 0.0, 0.0, 0.0, 0.22, 6.0, hex_rgba(0xe8c954, 1.0));
                push_styled_inst(&mut out.boxes, max, [t.wx + sin_a * 0.42, t.wy + 1.60, t.wz + cos_a * 0.42], [0.16, 0.14, 0.96], t.aim_yaw, -0.25, 0.0, 0.06, 5.0, brass);
            }
            TowerTypeId::Relay => {
                // Double-sided 3D brushed-brass astrolabe torus + twin iron obelisk stanchions + swirling arcane vortex core!
                push_styled_inst(&mut out.boxes, max, [t.wx - 0.62, t.wy + 1.18, t.wz], [0.20, 1.56, 0.24], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.boxes, max, [t.wx + 0.62, t.wy + 1.18, t.wz], [0.20, 1.56, 0.24], 0.0, 0.0, 0.0, 0.0, 5.0, iron);
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 1.58, t.wz], [0.82, 0.82, 0.82], time * 0.8, std::f32::consts::FRAC_PI_2, 0.0, 0.12, 5.0, brass);
                push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 1.58, t.wz], [0.64, 0.64, 0.64], -time * 1.4, std::f32::consts::FRAC_PI_2, 0.45, 0.35, 5.0, hex_rgba(0xc882ff, 1.0));
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 1.58, t.wz], [0.52, 0.52, 0.52], time * 2.0, 0.0, 0.0, 0.65, 4.0, hex_rgba(0xc27aff, 0.95));
                push_styled_inst(&mut out.spheres, max, [t.wx, t.wy + 2.60, t.wz], [0.34, 0.34, 0.34], time * 2.0, 0.0, 0.0, 0.75, 5.0, glow_col);
            }
        }

        // Ammo bar above tower when < full or reloading
        if !t.spec.is_relay && t.stats.max_ammo > 0 {
            let ratio = (t.ammo / t.stats.max_ammo as f32).clamp(0.0, 1.0);
            if ratio < 0.99 || t.reload_in_flight {
                push_inst(&mut out.boxes, max, [t.wx, t.wy + 2.75, t.wz], [1.06, 0.13, 0.08], 0.0, 0.0, 0.0, 0.0, hex_rgba(0x1c140e, 1.0));
                let fill_col = if ratio <= 0.25 { hex_rgba(0xff6b5c, 1.0) } else { hex_rgba(0xffd76e, 1.0) };
                let fw = ratio.max(0.04);
                push_inst(&mut out.boxes, max, [t.wx - (1.0 - fw) * 0.5, t.wy + 2.75, t.wz], [fw, 0.10, 0.10], 0.0, 0.0, 0.0, 0.6, fill_col);
            }
        }

        for (idx, st) in t.story_slots.iter().enumerate() {
            if let Some(story) = st {
                push_inst(&mut out.spheres, max, [t.wx + (idx as f32 - 1.0) * 0.42, t.wy + 0.48, t.wz + 0.76], [0.24, 0.24, 0.24], time * 2.0, 0.0, 0.0, 0.85, hex_rgba(story.color_hex, 1.0));
            }
        }

        // Emerge smoothly up through the ground when newly built!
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

    // 5. Embedded Stuck Darts on Monster Books (Books themselves are rendered by GPU BookRenderer!)
    for b in &sim.swarm.books {
        if b.stuck_darts.is_empty() {
            continue;
        }
        let hop = if !b.airborne && !b.falling && !b.spec.flying {
            b.phase.sin().abs() * 0.15
        } else {
            0.0
        };
        let thrash_yaw = if b.thrash_timer > 0.0 {
            (time * 42.0 + b.phase).sin() * 0.32
        } else {
            0.0
        };
        let cy = b.y + hop;
        let yaw = b.yaw + thrash_yaw;
        for sd in &b.stuck_darts {
            // Stick bookmark right into the exact impact point & incoming trajectory like a thrown dart!
            let wx_hit = b.x + yaw.cos() * sd.local_x + yaw.sin() * sd.local_z;
            let wz_hit = b.z - yaw.sin() * sd.local_x + yaw.cos() * sd.local_z;
            let dart_yaw = yaw + sd.local_yaw;
            let back = 0.22_f32;
            let wx_d = wx_hit - dart_yaw.sin() * sd.pitch.cos() * back;
            let wy_d = cy + sd.local_y + sd.pitch.sin() * back;
            let wz_d = wz_hit - dart_yaw.cos() * sd.pitch.cos() * back;
            push_inst(&mut out.boxes, max, [wx_d, wy_d, wz_d], [0.13, 0.045, 0.68], dart_yaw, sd.pitch, 0.0, 0.22, brass);
        }
    }

    // 6. Falling-Star Spawn Streaks
    for s in &sim.swarm.stars {
        let u = s.t * s.t;
        let y = (s.portal.wy + 20.0) * (1.0 - u) + (s.portal.wy + 1.3) * u;
        let x = s.portal.wx + (1.0 - u) * 6.0;
        let z = s.portal.wz + (1.0 - u) * 6.0;
        push_inst(&mut out.boxes, max, [x, y, z], [0.38, 1.8, 0.38], time * 9.0, 0.4, 0.0, 1.1, hex_rgba(0xffe89e, 1.0));
    }

    // 7. Courier & Ember Sparks + Expanding Ground Ring VFX (Curved pages are rendered by PagesRenderer!)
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

    // 7b. Clockwork Sewing Needles & Real Catenary Red Threads of Fate (only 2 anchors: Press & Needle!)
    let steel = hex_rgba(0xd9dee6, 1.0);
    let thread_col = hex_rgba(0xe82828, 0.96);
    for n in &sim.towers.needles {
        let is_stitching = matches!(n.state, tower_of_babel::towers::NeedleState::Stitching { .. });
        let bob = if is_stitching { 0.0 } else { (time * 14.0 + n.id as f32).sin() * 0.07 };
        let ny = n.y + bob;
        // Steep vertical plunge when piercing through page edges; sleek horizontal dart when flying
        let needle_pitch = if is_stitching {
            std::f32::consts::FRAC_PI_2 - 0.15
        } else {
            0.18
        };
        let fwd_x = n.yaw.sin() * needle_pitch.cos();
        let fwd_y = -needle_pitch.sin();
        let fwd_z = n.yaw.cos() * needle_pitch.cos();
        // Exact tail eye coordinates matching rope_nodes[ROPE_NODES - 1] (zero gap!)
        let eye_x = n.x - fwd_x * 0.34;
        let eye_y = ny - fwd_y * 0.34;
        let eye_z = n.z - fwd_z * 0.34;
        // Shiny thin metallic sewing needle shaft + sharp pointed tip + tiny gilded eye ring!
        push_styled_inst(
            &mut out.cyls,
            max,
            [n.x, ny, n.z],
            [0.044, 0.66, 0.044],
            n.yaw,
            needle_pitch + std::f32::consts::FRAC_PI_2,
            0.0,
            0.35,
            5.0,
            steel,
        );
        // Pointed metallic needle tip
        push_styled_inst(
            &mut out.cones,
            max,
            [n.x + fwd_x * 0.42, ny + fwd_y * 0.42, n.z + fwd_z * 0.42],
            [0.046, 0.24, 0.046],
            n.yaw,
            needle_pitch + std::f32::consts::FRAC_PI_2,
            0.0,
            0.48,
            5.0,
            hex_rgba(0xf2f6ff, 1.0),
        );
        // Delicate brass needle eye ring at the exact tail
        push_styled_inst(
            &mut out.rings,
            max,
            [eye_x, eye_y, eye_z],
            [0.065, 0.065, 0.065],
            n.yaw,
            needle_pitch,
            std::f32::consts::FRAC_PI_2,
            0.55,
            5.0,
            brass,
        );

        // Red binding ribbon across top of the growing textured page stack (pages themselves rendered by PagesRenderer!)
        if !n.stitched_pages.is_empty() {
            let bx = n.x - n.yaw.sin() * 0.60;
            let bz = n.z - n.yaw.cos() * 0.60;
            let top_y = n.y - 0.12 + n.stitched_pages.len() as f32 * 0.055 + 0.04;
            push_inst(&mut out.boxes, max, [bx, top_y, bz], [0.42, 0.035, 0.055], n.yaw, 0.0, 0.0, 0.75, thread_col);
        }

        // Real Verlet-simulated red silk string with terrain, Great Book, and tower collision!
        for seg in 0..(n.rope_nodes.len() - 1) {
            let p0 = n.rope_nodes[seg];
            let p1 = n.rope_nodes[seg + 1];
            let sdx = p1[0] - p0[0];
            let sdy = p1[1] - p0[1];
            let sdz = p1[2] - p0[2];
            let len = (sdx * sdx + sdy * sdy + sdz * sdz).sqrt().max(0.02);
            push_inst(
                &mut out.boxes,
                max,
                [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5],
                [0.04, 0.04, len * 1.08],
                sdx.atan2(sdz),
                -sdy.atan2(sdx.hypot(sdz)),
                0.0,
                0.95,
                thread_col,
            );
        }
    }

    // 8. Projectiles & Couriers
    for p in &sim.towers.projectiles {
        let (scale, col) = match p.kind {
            ProjectileKind::Dart { .. } => ([0.20, 0.06, 0.85], if p.compiled.swell_explode { hex_rgba(0xff7b29, 1.0) } else { brass }),
            ProjectileKind::Water { .. } => ([0.36, 0.36, 0.36], hex_rgba(0x78ceff, 0.9)),
            ProjectileKind::Glue { .. } => ([0.42, 0.42, 0.42], hex_rgba(0xebde7c, 1.0)),
        };
        push_inst(&mut out.boxes, max, [p.x, p.y, p.z], scale, time * 14.0, 0.0, 0.0, 0.45, col);
    }
    for (ci, c) in sim.couriers.couriers.iter().enumerate() {
        if let tower_of_babel::couriers::CourierKind::SkyBook { delay, .. } = c.kind {
            if delay > 0.0 {
                continue;
            }
        }
        let is_press_tome = matches!(
            c.kind,
            tower_of_babel::couriers::CourierKind::StoryDrop { from_press: true, .. }
        );
        let is_hovering = matches!(
            c.kind,
            tower_of_babel::couriers::CourierKind::StoryDrop { hover_timer, .. } if hover_timer > 0.0
        );
        let arc_h = match c.kind {
            tower_of_babel::couriers::CourierKind::StoryDrop { from_press: true, .. } => 4.6 + (c.duration * 1.5).min(4.2),
            tower_of_babel::couriers::CourierKind::StoryDrop { .. } => 3.2 + (c.duration * 1.4).min(3.8),
            tower_of_babel::couriers::CourierKind::SkyBook { .. } => 2.4,
            _ => 1.8 + (c.duration * 1.1).min(3.2),
        };
        // True 3D flight velocity tangent (tracks curved obstacle avoidance around The Great Book!)
        let mut vx = c.x - c.prev_x;
        let mut vy = c.y - c.prev_y;
        let mut vz = c.z - c.prev_z;
        if vx.hypot(vz) < 1e-4 {
            vx = c.tx - c.sx;
            vz = c.tz - c.sz;
            vy = c.ty - c.sy;
        }
        let horiz = vx.hypot(vz).max(0.01);
        let flight_yaw = if is_hovering {
            time * 3.8 + ci as f32
        } else {
            vx.atan2(vz)
        };
        let flight_pitch = if is_hovering {
            0.0
        } else {
            (-vy.atan2(horiz) * 0.55).clamp(-0.68, 0.68)
        };
        let ccol = hex_rgba(c.color_hex, 1.0);
        let sc = if is_press_tome { 1.42 } else { 1.05 };
        // Bird-like cover flapping: covers hinge outward from the spine and beat up/down rhythmically!
        let beat_phase = time * if is_press_tome { 17.0 } else { 15.5 } + ci as f32 * 1.9;
        let flap_ang = if is_hovering {
            0.20 + (beat_phase * 0.5).sin() * 0.25
        } else {
            0.12 + beat_phase.sin() * 0.68
        };
        let wing_bob = if is_hovering { 0.0 } else { -beat_phase.sin() * 0.07 * sc };
        let cy = c.y + wing_bob;

        // Central spine & parchment page core
        push_styled_inst(
            &mut out.boxes,
            max,
            [c.x, cy, c.z],
            [0.14 * sc, 0.10 * sc, 0.48 * sc],
            flight_yaw,
            flight_pitch,
            0.0,
            if is_press_tome { 0.45 } else { 0.22 },
            2.0,
            page_col,
        );
        // Left & right hardcover wings flapping like a bird!
        let half_span = 0.21 * sc;
        let cos_y = flight_yaw.cos();
        let sin_y = flight_yaw.sin();
        for side in [-1.0_f32, 1.0_f32] {
            let local_x = side * (0.05 * sc + half_span * flap_ang.cos());
            let local_y = half_span * flap_ang.sin();
            let wx = c.x + cos_y * local_x;
            let wz = c.z - sin_y * local_x;
            push_styled_inst(
                &mut out.boxes,
                max,
                [wx, cy + local_y, wz],
                [0.40 * sc, 0.06 * sc, 0.50 * sc],
                flight_yaw,
                flight_pitch,
                side * flap_ang,
                if is_press_tome { 0.65 } else { 0.35 },
                1.0,
                ccol,
            );
        }

        if is_press_tome {
            // Rotating golden halo ring + dotted golden flight-arc trail back toward the Bookbinder Press
            push_styled_inst(
                &mut out.rings,
                max,
                [c.x, cy, c.z],
                [0.72, 0.12, 0.72],
                time * 4.2,
                0.4,
                0.0,
                1.15,
                5.0,
                hex_rgba(0xffd978, 0.95),
            );
            if !is_hovering && c.t > 0.02 {
                for step in 1..=6 {
                    let u_prev = (c.t - step as f32 * 0.055).clamp(0.0, 1.0);
                    if u_prev <= 0.005 {
                        break;
                    }
                    let su = u_prev * u_prev * (3.0 - 2.0 * u_prev);
                    let arc = (u_prev * std::f32::consts::PI).sin() * arc_h;
                    let tx = c.sx + (c.tx - c.sx) * su;
                    let ty = c.sy + (c.ty - c.sy) * su + arc;
                    let tz = c.sz + (c.tz - c.sz) * su;
                    let fade = 1.0 - (step as f32 / 7.0);
                    let sz = 0.24 * fade;
                    push_inst(
                        &mut out.spheres,
                        max,
                        [tx, ty, tz],
                        [sz, sz, sz],
                        0.0,
                        0.0,
                        0.0,
                        1.25,
                        hex_rgba(0xffe082, 0.85 * fade),
                    );
                }
            }
        }
    }

    // (Newly placed chunks animate cell-by-cell directly in TERRAIN_SHADER — zero boxy placeholders!)
    let _ = rising_chunks;

    // 9. Frontier Slot Pads & 3D Chunk Ghost Preview
    if let Some(prev) = pending_preview {
        for (i, slot) in prev.slots.iter().enumerate() {
            let is_hov = prev.hovered_slot.is_some_and(|h| h.cx == slot.cx && h.cz == slot.cz);
            let bob = 0.28 + (time * 5.0 + i as f32).sin() * 0.10;
            let alpha = if is_hov { 0.62 } else { 0.36 };
            push_inst(&mut out.boxes, max, [slot.wx, bob, slot.wz], [CHUNK_SIZE - 0.35, 0.34, CHUNK_SIZE - 0.35], 0.0, 0.0, 0.0, 0.72, hex_rgba(0xf2cf83, alpha));
            // Pulsing beacon ring so valid frontier snap slots stand out clearly from afar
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
            let valid = sim.world.validate_tile_placement(&slot, tpl, rot).is_ok();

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

            // Auto-Portal Preview Markers: show where portals will appear on ANY rotated road edge facing void!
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
                    if sim.world.chunks.contains_key(&(slot.cx + d.dx, slot.cz + d.dz)) {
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

    // 10. Build Placement Ghost + 3D Range Ring
    if let Some((gx, gz, tid, can_build)) = hover_build {
        let (wx, wz) = World::cell_to_world(gx, gz);
        let wy = sim.world.get_height_at(wx, wz);
        let col = if can_build { hex_rgba(0x5ac489, 0.80) } else { hex_rgba(0xe0524c, 0.80) };
        push_inst(&mut out.boxes, max, [wx, wy + 0.14, wz], [1.75, 0.22, 1.75], 0.0, 0.0, 0.0, 0.45, col);
        let spec = tower_spec(tid);
        let boost = compute_height_boost(sim.world.get_elevation_tier_at_cell(gx, gz));
        let r = spec.range * boost.range_mult;
        let ring_col = if can_build { hex_rgba(0xf2cf83, 0.75) } else { hex_rgba(0xe0524c, 0.75) };
        push_inst(&mut out.rings, max, [wx, wy + 0.18, wz], [r, 0.12, r], 0.0, 0.0, 0.0, 0.7, ring_col);
    } else if let Some(t_idx) = selected_tower_idx {
        if let Some(t) = sim.towers.towers.get(t_idx) {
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

/// Populates curved, procedurally rune-synthesized parchment page instances from:
/// - The Great Book's open summit pages + slowly flipping rune page
/// - Airborne & grounded loose monster pages
/// - Growing stitched page stacks carried by Sewing Needles
/// - Page stacks placed inside Bookbinder Presses during the binding ceremony
pub fn gather_page_instances(sim: &GameSim, vfx: &VfxSystem, time: f32, out: &mut Vec<crate::pages::PageInstance>) {
    out.clear();
    let species_id = |s: BookTypeId| -> f32 {
        match s {
            BookTypeId::Crimson => 0.0,
            BookTypeId::Emerald => 1.0,
            BookTypeId::Cobalt => 2.0,
            BookTypeId::Violet => 3.0,
            BookTypeId::Amber | BookTypeId::Chapbook => 4.0,
            BookTypeId::Obsidian => 5.0,
        }
    };

    // 1. The Great Book's Open Summit Pages + Slowly Flipping Rune Page!
    let gb_rise = sim.world.great_book.rise_anim;
    let gb_ease = gb_rise * gb_rise * (3.0 - 2.0 * gb_rise);
    let gb_y_off = -gb_ease * 2.15;
    let hx = sim.world.heart_x + if gb_rise > 0.0 { (time * 58.0).sin() * 0.09 * gb_rise } else { 0.0 };
    let hz = sim.world.heart_z + if gb_rise > 0.0 { (time * 51.0 + 1.3).cos() * 0.09 * gb_rise } else { 0.0 };
    let gy = sim.world.get_height_at(sim.world.heart_x, sim.world.heart_z);
    let top_y = gy + 1.28 + sim.world.great_book.tier as f32 * 2.15 + gb_y_off;
    let sum_yaw = (time * 0.45).sin() * 0.22;
    let flap = 0.26 + (time * 1.6).sin() * 0.04;
    let spine_y = top_y + 1.02;
    let cy_s = sum_yaw.cos();
    let sy_s = sum_yaw.sin();
    let flip_cycle = time / 3.8;
    let page_num = flip_cycle.floor();
    let flip_u = flip_cycle.fract(); // 0..1 smooth page turn right -> left
    // Left open page (shows page_num)
    let lx_l = -(0.07 + 0.56 * flap.cos());
    let ly_l = spine_y + 0.21 + 0.56 * flap.sin();
    out.push(crate::pages::PageInstance {
        pos_scale: [hx + cy_s * lx_l, ly_l, hz - sy_s * lx_l, 2.45],
        rot_euler: [0.0, sum_yaw, -flap, 0.0],
        variant_flutter: [page_num * 3.7 + 1.1, 0.65, 0.004, 6.0],
    });
    // Right open page (shows page_num + 1)
    let lx_r = 0.07 + 0.56 * flap.cos();
    let ly_r = spine_y + 0.21 + 0.56 * flap.sin();
    out.push(crate::pages::PageInstance {
        pos_scale: [hx + cy_s * lx_r, ly_r, hz - sy_s * lx_r, 2.45],
        rot_euler: [0.0, sum_yaw, flap, 1.0],
        variant_flutter: [(page_num + 1.0) * 3.7 + 2.3, 0.65, 0.004, 6.0],
    });
    // Actively flipping page lifted cleanly above resting pages so it NEVER clips or Z-fights!
    let turn_ang = flap + flip_u * (std::f32::consts::PI - 2.0 * flap);
    let lift_arc = (flip_u * std::f32::consts::PI).sin() * 0.18 + 0.055;
    let flx = 0.56 * turn_ang.cos();
    let fly = spine_y + 0.22 + lift_arc + 0.56 * turn_ang.sin();
    out.push(crate::pages::PageInstance {
        pos_scale: [hx + cy_s * flx, fly, hz - sy_s * flx, 2.38],
        rot_euler: [0.0, sum_yaw, turn_ang, flip_u * 6.0],
        variant_flutter: [(page_num + 2.0) * 3.7 + 5.1, 0.95, 0.012, 6.0],
    });

    for (idx, p) in vfx.pages.iter().enumerate() {
        let sc = (p.life * 1.35).min(1.0);
        out.push(crate::pages::PageInstance {
            pos_scale: [p.x, p.y, p.z, 0.95 * sc],
            rot_euler: [p.rx, p.ry, p.rz, p.sway_phase],
            variant_flutter: [idx as f32 * 5.3 + p.variant as f32, 1.0, 0.055, 4.0],
        });
    }
    for lp in &sim.swarm.loose_pages {
        let sp = species_id(lp.species);
        let claimed_lift = if lp.claimed_by_needle.is_some() { 0.07 } else { 0.0 };
        let scale = if lp.absorbing_into_book.is_some() {
            1.05 * (1.0 - lp.absorb_t * 0.52)
        } else {
            1.05
        };
        let flutter = if !lp.grounded || lp.absorbing_into_book.is_some() {
            0.065
        } else {
            0.015 + sim.world.wind_speed * 0.010
        };
        out.push(crate::pages::PageInstance {
            pos_scale: [lp.x, lp.y + claimed_lift, lp.z, scale],
            rot_euler: [lp.pitch, lp.yaw, lp.roll, lp.sway_phase],
            variant_flutter: [lp.id as f32 * 1.73, 1.0, flutter, sp],
        });
    }
    // Growing textured & species-shaded page stack carried behind each Clockwork Sewing Needle!
    for n in &sim.towers.needles {
        let bx = n.x - n.yaw.sin() * 0.60;
        let bz = n.z - n.yaw.cos() * 0.60;
        for (idx, &(species, variant)) in n.stitched_pages.iter().enumerate() {
            let sp = species_id(species);
            let py = n.y - 0.12 + idx as f32 * 0.055;
            out.push(crate::pages::PageInstance {
                pos_scale: [bx, py, bz, 0.88],
                rot_euler: [0.0, n.yaw + (idx as f32 * 0.08), 0.0, idx as f32],
                variant_flutter: [(n.id as f32 * 11.0 + idx as f32 * 3.1 + variant as f32), 0.55, 0.012, sp],
            });
        }
    }
    // Page stack visibly placed inside Bookbinder Press platen while it presses down!
    for t in &sim.towers.towers {
        if t.type_id != TowerTypeId::Press || t.press_stack_pages.is_empty() {
            continue;
        }
        for (idx, &(species, variant)) in t.press_stack_pages.iter().enumerate() {
            let sp = species_id(species);
            let py = t.wy + 0.44 + idx as f32 * 0.048;
            out.push(crate::pages::PageInstance {
                pos_scale: [t.wx, py, t.wz, 1.15],
                rot_euler: [0.0, (idx as f32 * 0.14), 0.0, idx as f32],
                variant_flutter: [(t.id as f32 * 7.0 + idx as f32 * 2.9 + variant as f32), 0.45, 0.005, sp],
            });
        }
    }
}
