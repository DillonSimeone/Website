//! Lightweight Diorama Geometry Builder for Static Decor, Towers, Great Book, Portals, & Previews.
//! Books, Loose Pages, Water, Waterfalls, and Projectiles are simulated & rendered directly on GPU!

use bytemuck::{Pod, Zeroable};
use crate::sim::rng::Mulberry32;
use crate::sim::stories::StoryFragment;
use crate::sim::towers::{Tower, TowerTypeId};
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

pub struct CourierFlight {
    pub shelf_idx: usize,
    pub start: [f32; 3],
    pub target: [f32; 3],
    pub progress: f32, // 0..0.25 slide out, 0.25..1.0 fly to tower, 1.0..1.75 fly back, 1.75..2.0 slide in
    pub speed: f32,
    pub color: u32,
}

pub struct SpawnOrb {
    pub start: [f32; 3],
    pub target: [f32; 3],
    pub progress: f32,
    pub duration: f32,
    pub color: [f32; 4],
}

struct PaperBurst { origin:[f32;3], age:f32, sheets:usize }

pub struct VfxSystem {
    pub falls:Vec<[f32;4]>,
    pub stains:[[f32;4];256],
    bursts: Vec<PaperBurst>,
    clusters: [(f32,u32,[f32;3]);256],
    pub sparks: Vec<SparkParticle>,
    pub rings: Vec<RingVfx>,
    pub screen_ripples: Vec<ScreenRipple>,
    pub popups: Vec<WorldPopup>,
    pub couriers: Vec<CourierFlight>,
    pub spawn_orbs: Vec<SpawnOrb>,
    pub shake_trauma: f32,
    rng: Mulberry32,
}

impl VfxSystem {
    pub fn new(seed: u32) -> Self {
        Self {
            falls:Vec::new(),
            stains:[[0.0;4];256],
            bursts: Vec::new(),
            clusters: [(-2.0,0,[0.0;3]);256],
            sparks: Vec::with_capacity(180),
            rings: Vec::with_capacity(64),
            screen_ripples: Vec::with_capacity(8),
            popups: Vec::with_capacity(32),
            couriers: Vec::with_capacity(16),
            spawn_orbs: Vec::with_capacity(32),
            shake_trauma: 0.0,
            rng: Mulberry32::new(seed ^ 0x517c_c1b7),
        }
    }

    pub fn record_deaths(&mut self, index: usize, pos: [f32; 3], count: u32, time: f32) {
        let (since, n, last) = &mut self.clusters[index];
        if time - *since > 1.0 || (last[0]-pos[0]).hypot(last[2]-pos[2])>2.9 {
            *since = time;
            *n = 0;
            *last = pos;
        }
        let previous = *n;
        *n += count;
        self.stains[index]=[pos[0],pos[2],time,(0.62+(*n as f32).sqrt()*0.09).min(1.0)];
        if previous==0 && self.bursts.len()<48 {
            self.bursts.push(PaperBurst{origin:pos,age:0.0,sheets:0});
        }
        if previous < 4 && *n >= 4 && self.bursts.len() < 64 {
            let sheets = (*n as usize + 6).min(20);
            self.bursts.push(PaperBurst {
                origin: pos,
                age: 0.0,
                sheets,
            });
            self.spawn_ring(pos[0], pos[1], pos[2], 2.6, hex_rgba(0xe2bd79, 0.75), 0.44);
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

    pub fn spawn_falling_orb(&mut self, target: [f32; 3], color: [f32; 4]) {
        if self.spawn_orbs.len() >= 32 {
            self.spawn_orbs.remove(0);
        }
        let ang = self.rng.next_f32() * std::f32::consts::TAU;
        let rad = 5.0 + self.rng.next_f32() * 9.0;
        let height = 14.0 + self.rng.next_f32() * 8.0;
        self.spawn_orbs.push(SpawnOrb {
            start: [
                target[0] + ang.cos() * rad,
                target[1] + height,
                target[2] + ang.sin() * rad,
            ],
            target,
            progress: 0.0,
            duration: 0.48 + self.rng.next_f32() * 0.16,
            color,
        });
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

    pub fn spawn_courier(
        &mut self,
        shelf_idx: usize,
        start: [f32; 3],
        target: [f32; 3],
        speed: f32,
        color: u32,
    ) {
        self.couriers.push(CourierFlight {
            shelf_idx,
            start,
            target,
            progress: 0.0,
            speed,
            color,
        });
    }

    pub fn update_couriers(&mut self, dt: f32, great_book: &mut crate::sim::world::GreatBook) {
        let mut i = self.couriers.len();
        while i > 0 {
            i -= 1;
            self.couriers[i].progress += dt * self.couriers[i].speed;
            if self.couriers[i].progress >= 2.0 {
                let c = self.couriers.swap_remove(i);
                great_book.return_shelf_book(Some(c.shelf_idx));
            }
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
        self.bursts.retain_mut(|b| { b.age+=dt; b.age<1.0 });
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
        let mut o = self.spawn_orbs.len();
        while o > 0 {
            o -= 1;
            self.spawn_orbs[o].progress += dt / self.spawn_orbs[o].duration.max(0.1);
            if self.spawn_orbs[o].progress >= 1.0 {
                let orb = self.spawn_orbs.swap_remove(o);
                self.emit_sparks(orb.target[0], orb.target[1], orb.target[2], 6);
                self.spawn_ring(orb.target[0], orb.target[1] + 0.15, orb.target[2], 2.2, orb.color, 0.35);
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
    build_map_decor(world, out, max, None, &[]);
}

pub fn build_map_decor(
    world: &World, out: &mut SceneBuckets, max: usize,
    mut sprites: Option<&mut Vec<super::towers_2d::Tower2DInstance>>,
    skip: &[(i32, i32)],
) {
    out.clear();

    for ch in world.chunks.values() {
        if skip.contains(&(ch.cx, ch.cz)) { continue; }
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

                if let Some(props) = sprites.as_deref_mut() {
                    let ruin = ch.biome == BiomeId::Ruins && r < 0.13;
                    if ruin || (ch.biome != BiomeId::Lava && r < 0.105) {
                        let variant = match ch.biome {
                            BiomeId::Ruins => 3 + (gx.unsigned_abs()*7 + gz.unsigned_abs()*13) % 3,
                            BiomeId::Mountains => 2,
                            BiomeId::Ocean => 1,
                            _ => u32::from(r < 0.033),
                        };
                        let scale = if ruin {3.6 + h_roll} else {3.1 + h_roll * 1.05};
                        props.push(super::towers_2d::Tower2DInstance {
                            pos_scale: [px, py - 0.09, pz, scale],
                            anim: [0.0, 0.0, variant as f32, 1.0],
                            meta: [9, 0, 0, 0],
                        });
                        continue;
                    }
                }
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

pub fn relay_mouth(world: &World, tower: &Tower, time: f32) -> [f32;3] {
    let a = tower.id as f32 * 2.39996 + time * 0.48;
    [world.heart_x+a.cos()*3.0, world.get_height_at(world.heart_x,world.heart_z)+2.0+
        (tower.id % world.great_book.tier.max(1)) as f32 * 1.4, world.heart_z+a.sin()*3.0]
}

pub fn gather_dynamic_instances(
    world: &World,
    towers: &[Tower],
    _stories: &[StoryFragment],
    health: f32,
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

    for &[x,y,z,flow] in &vfx.falls {
        let width=0.14+flow.min(1.0)*0.42;
        let len=8.0+y;
        push_inst(&mut out.cyls,max,[x,y-len*0.5,z],[width,len,width],0.,0.,0.,0.,hex_rgba(0x170924,1.));
        let phase=(time*1.7+x+z).rem_euclid(1.0);
        push_inst(&mut out.spheres,max,[x,y-len*phase*phase,z],[width*1.16,0.67,width*1.16],0.,0.,0.,0.15,hex_rgba(0x532566,1.));
    }
    for t in towers.iter().filter(|t|!t.sold && t.charge_ticks>0){
        let [x,y,z]=t.ink_source;
        for j in 0..6 {
            let p=(time*1.35-j as f32*0.069).rem_euclid(1.0);
            let a=p*6.28;
            let pos=[x+(t.wx-x)*p+0.45*a.sin(),y+(t.wy+1.1-y)*p+5.0*p*(1.0-p),z+(t.wz-z)*p+0.45*a.cos()];
            let color=if j==0 {0xcf8aff} else {0x381251};
            push_inst(&mut out.spheres,max,pos,[0.23-j as f32*0.022;3],0.,0.,0.,0.3,hex_rgba(color,1.));
        }
    }

    // 1. The Great Book Citadel (embedded cleanly into circular concentric terraced mound!)
    let hx = world.heart_x;
    let hz = world.heart_z;
    let gy = world.get_height_at(hx, hz);
    let stone = hex_rgba(0x7c766d, 1.0);
    let dark_stone = hex_rgba(0x56514b, 1.0);
    let brass = hex_rgba(0xedb95e, 1.0);
    let page_col = hex_rgba(0xfbf2dc, 1.0);
    let _ = page_col;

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

    let story_h = 1.65_f32;
    let gb_rise = world.great_book.rise_anim;
    let gb_ease = gb_rise * gb_rise * (3.0 - 2.0 * gb_rise);
    let rumble = if world.great_book.rumble_timer > 0.0 {
        (time * 55.0).sin() * 0.14 * world.great_book.rumble_timer
    } else {
        0.0
    };
    let gb_y_off = -gb_ease * story_h * 0.35;
    push_great_book_spire(
        out,
        max,
        hx + rumble,
        gy + 1.28 + gb_y_off,
        hz - rumble * 0.7,
        world.great_book.tier.max(1),
        time, health,
    );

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

    // 3. Towers (Plinths & story-slot gems; 2D tower sprites are rendered by Towers2DRenderer)
    let dark_oak_t = hex_rgba(0x4a2c18, 1.0);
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

        if t.spec.is_relay {
            let mouth = relay_mouth(world,t,time);
            // A solid backing sphere would occlude its own depth-tested lens.
            if towers.iter().filter(|r|r.spec.is_relay).take(4).all(|r|r.id!=t.id) {
                push_styled_inst(&mut out.spheres,max,mouth,[1.12,1.36,1.12],time,0.0,0.0,0.28,4.0,hex_rgba(0x982ddb,1.0));
            }
            push_inst(&mut out.rings,max,mouth,[0.85,0.07,0.85],time,1.2,0.0,0.6,brass);
        }
        if t.blank(){
            push_inst(&mut out.boxes,max,[t.wx,t.wy+0.43,t.wz],[1.12,0.08,1.28],0.12,0.,0.,0.12,page_col);
            for k in 0..3{
                push_inst(&mut out.boxes,max,[t.wx,t.wy+0.48,t.wz-0.26+k as f32*0.24],[0.77,0.03,0.06],0.12,0.,0.,0.,dark_oak_t);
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

    // Bounded regional paper plumes. These are decoration, never harvestable currency.
    for burst in &vfx.bursts {
        let [x,y,z]=burst.origin;
        // A sharp ink crown on every death, followed by heavier paper plumes for chains.
        if burst.age<0.55 {
            let t=burst.age/0.55;
            for i in 0..if burst.sheets==0 {7} else {13} {
                let a=i as f32*2.4+x;
                let r=t*(1.1+0.38*a.sin());
                let h=t*(5.2+1.5*(a*3.1).cos()-5.5*t);
                let size=(1.0-t)*0.23;
                push_inst(&mut out.spheres,max,[x+a.cos()*r,y+h,z+a.sin()*r],
                    [size,2.3*size,size],-a,0.0,0.8-t,0.0,hex_rgba(0x240e3a,1.0));
            }
        }
        for i in 0..burst.sheets {
            let f=i as f32;
            let t=(burst.age-f*0.007).max(0.0);
            let a=f*2.4+t*3.8;
            let r=t*(2.2+(f*1.3).sin());
            let scale=(1.0-t)*0.52;
            let tint=if i%5==0 {0x84272c} else {0xe8c990};
            push_inst(&mut out.boxes,max,[x+a.cos()*r,y+t*(8.0+f.sin()-8.6*t),z+a.sin()*r],
                [scale,0.025,scale*1.36],a,t*11.0,f,0.08,hex_rgba(tint,1.0));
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
    for (ci, c) in vfx.couriers.iter().enumerate() {
        let p = c.progress;
        let dx = c.start[0] - hx;
        let dz = c.start[2] - hz;
        let d_len = (dx * dx + dz * dz).sqrt().max(0.1);
        let slide_out = [
            c.start[0] + (dx / d_len) * 1.45,
            c.start[1] + 0.35,
            c.start[2] + (dz / d_len) * 1.45,
        ];
        let hover_pos = [c.target[0], c.target[1] + 2.4, c.target[2]];
        let relay = towers.iter().find(|t| t.spec.is_relay &&
            (t.wx-c.target[0]).hypot(t.wz-c.target[2])<=t.stats.range);
        let (pos, yaw) = if let Some(r) = relay {
            let entry = relay_mouth(world,r,time);
            let exit = [r.wx,r.wy+1.8,r.wz];
            let progress = 1.0-(1.0-p).abs();
            let (a,b,f) = if progress<0.28 {(c.start,entry,progress/0.28)}
                else {(exit,hover_pos,((progress-0.28)/0.54).min(1.0))};
            (std::array::from_fn(|i| a[i]+(b[i]-a[i])*f), (b[0]-a[0]).atan2(b[2]-a[2]))
        } else if p < 0.25 {
            let t = p / 0.25;
            (
                [
                    c.start[0] + (slide_out[0] - c.start[0]) * t,
                    c.start[1] + (slide_out[1] - c.start[1]) * t,
                    c.start[2] + (slide_out[2] - c.start[2]) * t,
                ],
                dx.atan2(dz),
            )
        } else if p < 0.75 {
            let t = (p - 0.25) / 0.50;
            let arc = (t * std::f32::consts::PI).sin() * 3.2;
            (
                [
                    slide_out[0] + (hover_pos[0] - slide_out[0]) * t,
                    slide_out[1] + (hover_pos[1] - slide_out[1]) * t + arc,
                    slide_out[2] + (hover_pos[2] - slide_out[2]) * t,
                ],
                (hover_pos[0] - slide_out[0]).atan2(hover_pos[2] - slide_out[2]),
            )
        } else if p < 1.35 {
            let ht = (p - 0.75) / 0.60;
            let ang = ht * std::f32::consts::TAU * 1.5;
            let cur_pos = [
                hover_pos[0] + ang.cos() * 0.55,
                hover_pos[1] + (ang * 2.0).sin() * 0.18,
                hover_pos[2] + ang.sin() * 0.55,
            ];
            // Drop 4 golden bookmarks that spiral downward and get sucked into the tower
            for bi in 0..4 {
                let bt = ((ht * 1.55) - bi as f32 * 0.16).clamp(0.0, 1.0);
                if bt > 0.0 && bt < 1.0 {
                    let b_ang = ang + bi as f32 * 1.57 + bt * 6.0;
                    let b_rad = (1.0 - bt) * 0.65;
                    let bx = c.target[0] + b_ang.cos() * b_rad;
                    let by = (cur_pos[1] - 0.2) * (1.0 - bt * bt) + (c.target[1] + 0.35) * (bt * bt);
                    let bz = c.target[2] + b_ang.sin() * b_rad;
                    let sc = 1.0 - bt * 0.45;
                    push_styled_inst(
                        &mut out.boxes,
                        max,
                        [bx, by, bz],
                        [0.14 * sc, 0.04 * sc, 0.34 * sc],
                        b_ang,
                        bt * 1.2,
                        0.0,
                        0.85,
                        5.0,
                        brass,
                    );
                }
            }
            (cur_pos, ang + std::f32::consts::FRAC_PI_2)
        } else if p < 1.80 {
            let t = (p - 1.35) / 0.45;
            let arc = (t * std::f32::consts::PI).sin() * 2.8;
            (
                [
                    hover_pos[0] + (slide_out[0] - hover_pos[0]) * t,
                    hover_pos[1] + (slide_out[1] - hover_pos[1]) * t + arc,
                    hover_pos[2] + (slide_out[2] - hover_pos[2]) * t,
                ],
                (slide_out[0] - hover_pos[0]).atan2(slide_out[2] - hover_pos[2]),
            )
        } else {
            let t = ((p - 1.80) / 0.20).min(1.0);
            (
                [
                    slide_out[0] + (c.start[0] - slide_out[0]) * t,
                    slide_out[1] + (c.start[1] - slide_out[1]) * t,
                    slide_out[2] + (c.start[2] - slide_out[2]) * t,
                ],
                (-dx).atan2(-dz),
            )
        };
        let col = hex_rgba(c.color, 1.0);
        let flap = 0.28 + (time * 14.0 + ci as f32).sin().abs() * 0.45;
        let cy = yaw.cos();
        let sy = yaw.sin();
        push_styled_inst(&mut out.boxes, max, pos, [0.16, 0.12, 0.62], yaw, 0.0, 0.0, 0.35, 5.0, brass);
        for side in [-1.0_f32, 1.0_f32] {
            let lx = side * (0.06 + 0.26 * flap.cos());
            let ly = 0.26 * flap.sin();
            push_styled_inst(&mut out.boxes, max, [pos[0] + cy * lx, pos[1] + ly, pos[2] - sy * lx], [0.52, 0.09, 0.64], yaw, 0.0, side * flap, 0.25, 1.0, col);
            push_styled_inst(&mut out.boxes, max, [pos[0] + cy * lx * 0.9, pos[1] + ly + 0.06, pos[2] - sy * lx * 0.9], [0.44, 0.10, 0.56], yaw, 0.0, side * flap, 0.2, 2.0, page_col);
        }
    }

    // 4b. Falling Light-Orbs descending to spawn gates from random sky directions
    for orb in &vfx.spawn_orbs {
        let t = orb.progress.clamp(0.0, 1.0);
        let ease = t * t;
        for step in 0..4 {
            let ts = (t - step as f32 * 0.055).max(0.0);
            let es = ts * ts;
            let px = orb.start[0] + (orb.target[0] - orb.start[0]) * ts;
            let py = orb.start[1] + (orb.target[1] - orb.start[1]) * es;
            let pz = orb.start[2] + (orb.target[2] - orb.start[2]) * ts;
            let sc = (0.58 - step as f32 * 0.11) * (1.0 - ease * 0.2);
            push_inst(&mut out.spheres, max, [px, py, pz], [sc, sc, sc], 0.0, 0.0, 0.0, 1.0, orb.color);
        }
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
    if let Some((gx, gz, _tid, can_build)) = hover_build {
        let (wx, wz) = World::cell_to_world(gx, gz);
        let wy = world.get_height_at(wx, wz);
        let col = if can_build { hex_rgba(0x5ac489, 0.80) } else { hex_rgba(0xe0524c, 0.80) };
        push_inst(&mut out.boxes, max, [wx, wy + 0.14, wz], [1.75, 0.22, 1.75], 0.0, 0.0, 0.0, 0.45, col);
    } else if let Some(t_idx) = selected_tower_idx {
        if let Some(t) = towers.get(t_idx) {
            if let Some(idx)=t.echo(towers,&t.story_slots) {
                let other=&towers[idx];
                for k in 0..14 {
                    let p=(time*0.5+k as f32/14.).fract();
                    let pos=[t.wx+(other.wx-t.wx)*p,t.wy+1.0+(other.wy-t.wy)*p+4.*p*(1.-p),t.wz+(other.wz-t.wz)*p];
                    push_inst(&mut out.boxes,max,pos,[0.11;3],time,0.,0.,0.7,hex_rgba(if other.charge_ticks>0{0xd494ff}else{0x70ffd6},1.));
                }
            }
            let r = preview_range.unwrap_or(t.stats.range);
            if r<=0.0{return;}
            let ring_col = if r >= t.stats.range - 0.01 {
                hex_rgba(0xf2cf83, 0.85)
            } else {
                hex_rgba(0xe0524c, 0.85)
            };
            push_styled_inst(&mut out.rings, max, [t.wx, t.wy + 0.18, t.wz], [r, 0.12, r], 0.0, 0.0, 0.0, 0.7, 7.0, ring_col);
        }
    }
}

/// Builds the 3D instanced Great Book library spire (repeatable middle tiers + flapping crimson/gold crown + halo).
pub fn push_great_book_spire(
    out: &mut SceneBuckets,
    max: usize,
    hx: f32,
    base_y: f32,
    hz: f32,
    tiers: u32,
    time: f32,
    health: f32,
) {
    let oak = hex_rgba(0x704528, 1.0);
    let dark_oak = hex_rgba(0x452817, 1.0);
    let brass = hex_rgba(0xedb95e, 1.0);
    let crimson = hex_rgba(0xa82828, 1.0);
    let spine_dark = hex_rgba(0x781818, 1.0);
    let cream = hex_rgba(0xfbf2dc, 1.0);
    let glow = hex_rgba(0xffe48c, 1.0);

    let story_h = 1.65_f32;
    let radius = 1.75_f32;
    let palette = [
        0xd93f38_u32,
        0x3b7dd8,
        0x4ca64c,
        0xedb95e,
        0x9b4dca,
        0xde8234,
        0x2c6e73,
        0xa83256,
    ];

    for t_idx in 0..tiers.max(1) {
        let ty = base_y + t_idx as f32 * story_h;
        push_inst(
            &mut out.cyls,
            max,
            [hx, ty + story_h * 0.5, hz],
            [(radius - 0.20) * 2.0, story_h, (radius - 0.20) * 2.0],
            0.39,
            0.0,
            0.0,
            0.0,
            dark_oak,
        );
        for &ly in &[0.12_f32, 0.84, 1.48] {
            push_inst(
                &mut out.cyls,
                max,
                [hx, ty + ly, hz],
                [(radius + 0.24) * 2.0, 0.10, (radius + 0.24) * 2.0],
                0.39,
                0.0,
                0.0,
                0.0,
                oak,
            );
        }
        for corner in 0..8 {
            let ang = (corner as f32 / 8.0) * std::f32::consts::TAU + std::f32::consts::FRAC_PI_8;
            push_inst(
                &mut out.boxes,
                max,
                [
                    hx + ang.cos() * (radius + 0.12),
                    ty + story_h * 0.5,
                    hz + ang.sin() * (radius + 0.12),
                ],
                [0.16, story_h, 0.22],
                ang.cos().atan2(ang.sin()),
                0.0,
                0.0,
                0.0,
                dark_oak,
            );
        }
        for bi in 0..36 {
            let ang = (bi as f32 / 36.0) * std::f32::consts::TAU;
            let col = hex_rgba(palette[(bi * 3 + t_idx as usize) % 8], 1.0);
            let bh = 0.40 + ((bi * 7 + t_idx as usize * 3) % 5) as f32 * 0.035;
            let bt = 0.12 + ((bi + t_idx as usize) % 3) as f32 * 0.025;
            let yaw = ang.cos().atan2(ang.sin());
            push_styled_inst(
                &mut out.boxes,
                max,
                [
                    hx + ang.cos() * (radius + 0.03),
                    ty + 0.22 + bh * 0.5,
                    hz + ang.sin() * (radius + 0.03),
                ],
                [bt, bh, 0.30],
                yaw,
                0.0,
                0.0,
                0.05,
                1.0,
                col,
            );
            push_styled_inst(
                &mut out.boxes,
                max,
                [
                    hx + ang.cos() * (radius + 0.15),
                    ty + 0.22 + bh * 0.72,
                    hz + ang.sin() * (radius + 0.15),
                ],
                [bt * 1.06, 0.04, 0.06],
                yaw,
                0.0,
                0.0,
                0.20,
                5.0,
                brass,
            );
        }
        push_styled_inst(
            &mut out.cyls,
            max,
            [hx, ty + story_h, hz],
            [(radius + 0.20) * 2.0, 0.12, (radius + 0.20) * 2.0],
            0.39,
            0.0,
            0.0,
            0.15,
            5.0,
            brass,
        );
    }

    // Top Crown: brass pedestal + flapping Crimson & Gold Great Book + halo
    let crown_y = base_y + tiers.max(1) as f32 * story_h;
    let phase = time * 2.4;
    let flap = 0.26 + phase.sin() * 0.07;
    let sum_yaw = phase.sin() * 0.18;
    let (cy_s, sy_s) = (sum_yaw.cos(), sum_yaw.sin());
    let spine_y = crown_y + 0.92;
    push_styled_inst(
        &mut out.cyls,
        max,
        [hx, crown_y + 0.38, hz],
        [1.10, 0.72, 1.10],
        sum_yaw,
        0.0,
        0.0,
        0.20,
        5.0,
        brass,
    );
    push_styled_inst(
        &mut out.boxes,
        max,
        [hx, spine_y, hz],
        [0.26, 0.18, 1.56],
        sum_yaw,
        0.0,
        0.0,
        0.10,
        1.0,
        spine_dark,
    );
    for side in [-1.0_f32, 1.0_f32] {
        let lx = side * (0.09 + 0.56 * flap.cos());
        let ly = spine_y + 0.56 * flap.sin();
        push_styled_inst(
            &mut out.boxes,
            max,
            [hx + cy_s * lx, ly, hz - sy_s * lx],
            [1.16, 0.12, 1.52],
            sum_yaw,
            0.0,
            side * flap,
            0.10,
            1.0,
            crimson,
        );
        let plx = side * (0.07 + 0.52 * flap.cos());
        let ply = spine_y + 0.10 + 0.52 * flap.sin();
        push_styled_inst(
            &mut out.boxes,
            max,
            [hx + cy_s * plx, ply, hz - sy_s * plx],
            [1.04, 0.14, 1.40],
            sum_yaw,
            0.0,
            side * flap,
            0.04,
            8.0 + health.clamp(0.0, 1.0) + if side > 0.0 { 2.0 } else { 0.0 },
            cream,
        );
    }
    push_inst(
        &mut out.rings,
        max,
        [hx, crown_y + 2.35 + phase.sin() * 0.08, hz],
        [1.15, 0.14, 1.15],
        phase,
        0.0,
        0.0,
        0.95,
        glow,
    );
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct CubeVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
}

fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn normalize3(v: [f32; 3]) -> [f32; 3] {
    let l = dot3(v, v).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
}

pub const CUBE_VERTS: &[CubeVertex] = &[
    CubeVertex { pos: [-0.5, -0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], normal: [-1.0, 0.0, 0.0] },
];

pub fn build_oct_cylinder_verts() -> Vec<CubeVertex> {
    let mut v = Vec::new();
    let sides = 24usize;
    for i in 0..sides {
        let a0 = (i as f32 / sides as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / sides as f32) * std::f32::consts::TAU;
        let (x0, z0) = (a0.cos() * 0.5, a0.sin() * 0.5);
        let (x1, z1) = (a1.cos() * 0.5, a1.sin() * 0.5);
        let n0 = [a0.cos(), 0.0, a0.sin()];
        let n1 = [a1.cos(), 0.0, a1.sin()];
        v.push(CubeVertex { pos: [x0, -0.5, z0], normal: n0 });
        v.push(CubeVertex { pos: [x1, -0.5, z1], normal: n1 });
        v.push(CubeVertex { pos: [x1, 0.5, z1], normal: n1 });
        v.push(CubeVertex { pos: [x0, -0.5, z0], normal: n0 });
        v.push(CubeVertex { pos: [x1, 0.5, z1], normal: n1 });
        v.push(CubeVertex { pos: [x0, 0.5, z0], normal: n0 });
        v.push(CubeVertex { pos: [0.0, 0.5, 0.0], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [x1, 0.5, z1], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [x0, 0.5, z0], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [0.0, -0.5, 0.0], normal: [0.0, -1.0, 0.0] });
        v.push(CubeVertex { pos: [x0, -0.5, z0], normal: [0.0, -1.0, 0.0] });
        v.push(CubeVertex { pos: [x1, -0.5, z1], normal: [0.0, -1.0, 0.0] });
    }
    v
}

pub fn build_cone_verts() -> Vec<CubeVertex> {
    let mut v = Vec::new();
    let sides = 24usize;
    let r_top = 0.22_f32;
    let r_bot = 0.52_f32;
    for i in 0..sides {
        let a0 = (i as f32 / sides as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / sides as f32) * std::f32::consts::TAU;
        let (c0, s0) = (a0.cos(), a0.sin());
        let (c1, s1) = (a1.cos(), a1.sin());
        let n0 = normalize3([c0, 0.30, s0]);
        let n1 = normalize3([c1, 0.30, s1]);
        v.push(CubeVertex { pos: [c0 * r_bot, -0.5, s0 * r_bot], normal: n0 });
        v.push(CubeVertex { pos: [c1 * r_bot, -0.5, s1 * r_bot], normal: n1 });
        v.push(CubeVertex { pos: [c1 * r_top, 0.5, s1 * r_top], normal: n1 });
        v.push(CubeVertex { pos: [c0 * r_bot, -0.5, s0 * r_bot], normal: n0 });
        v.push(CubeVertex { pos: [c1 * r_top, 0.5, s1 * r_top], normal: n1 });
        v.push(CubeVertex { pos: [c0 * r_top, 0.5, s0 * r_top], normal: n0 });
        v.push(CubeVertex { pos: [0.0, 0.5, 0.0], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [c1 * r_top, 0.5, s1 * r_top], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [c0 * r_top, 0.5, s0 * r_top], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [0.0, -0.5, 0.0], normal: [0.0, -1.0, 0.0] });
        v.push(CubeVertex { pos: [c0 * r_bot, -0.5, s0 * r_bot], normal: [0.0, -1.0, 0.0] });
        v.push(CubeVertex { pos: [c1 * r_bot, -0.5, s1 * r_bot], normal: [0.0, -1.0, 0.0] });
    }
    v
}

pub fn build_low_sphere_verts() -> Vec<CubeVertex> {
    let mut v = Vec::new();
    let rings = 12usize;
    let segs = 20usize;
    for r in 0..rings {
        let t0 = (r as f32 / rings as f32) * std::f32::consts::PI;
        let t1 = ((r + 1) as f32 / rings as f32) * std::f32::consts::PI;
        for s in 0..segs {
            let p0 = (s as f32 / segs as f32) * std::f32::consts::TAU;
            let p1 = ((s + 1) as f32 / segs as f32) * std::f32::consts::TAU;
            let pt = |t: f32, p: f32| -> CubeVertex {
                let n = [t.sin() * p.cos(), t.cos(), t.sin() * p.sin()];
                CubeVertex { pos: [n[0] * 0.5, n[1] * 0.5, n[2] * 0.5], normal: n }
            };
            let a = pt(t0, p0);
            let b = pt(t0, p1);
            let c = pt(t1, p1);
            let d = pt(t1, p0);
            v.push(a);
            v.push(b);
            v.push(c);
            v.push(a);
            v.push(c);
            v.push(d);
        }
    }
    v
}

pub fn build_ring_verts() -> Vec<CubeVertex> {
    let mut v = Vec::new();
    let major = 32usize;
    let minor = 10usize;
    let r_maj = 0.96_f32;
    let r_min = 0.09_f32;
    let pt = |u: f32, w: f32| -> CubeVertex {
        let cu = u.cos();
        let su = u.sin();
        let cw = w.cos();
        let sw = w.sin();
        let rr = r_maj + r_min * cw;
        CubeVertex {
            pos: [rr * cu, r_min * sw, rr * su],
            normal: [cw * cu, sw, cw * su],
        }
    };
    for i in 0..major {
        let u0 = (i as f32 / major as f32) * std::f32::consts::TAU;
        let u1 = ((i + 1) as f32 / major as f32) * std::f32::consts::TAU;
        for j in 0..minor {
            let w0 = (j as f32 / minor as f32) * std::f32::consts::TAU;
            let w1 = ((j + 1) as f32 / minor as f32) * std::f32::consts::TAU;
            let a = pt(u0, w0);
            let b = pt(u1, w0);
            let c = pt(u1, w1);
            let d = pt(u0, w1);
            v.push(a);
            v.push(b);
            v.push(c);
            v.push(a);
            v.push(c);
            v.push(d);
        }
    }
    v
}

pub fn build_faceted_rock_verts() -> Vec<CubeVertex> {
    let phi = (1.0 + 5.0_f32.sqrt()) * 0.5;
    let raw: [[f32; 3]; 12] = [
        [-1.0, phi, 0.0], [1.0, phi, 0.0], [-1.0, -phi, 0.0], [1.0, -phi, 0.0],
        [0.0, -1.0, phi], [0.0, 1.0, phi], [0.0, -1.0, -phi], [0.0, 1.0, -phi],
        [phi, 0.0, -1.0], [phi, 0.0, 1.0], [-phi, 0.0, -1.0], [-phi, 0.0, 1.0],
    ];
    let mut verts = [[0.0_f32; 3]; 12];
    for (i, p) in raw.iter().enumerate() {
        let n = normalize3(*p);
        let jitter = 0.78 + ((i as f32 * 2.37).sin() * 0.5 + 0.5) * 0.34;
        let y_flat = if n[1] < -0.2 { 0.72 } else { 1.0 };
        verts[i] = [n[0] * 0.5 * jitter, n[1] * 0.5 * jitter * y_flat, n[2] * 0.5 * jitter];
    }
    let faces: [[usize; 3]; 20] = [
        [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
        [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
        [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
        [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ];
    let mut out = Vec::with_capacity(60);
    for [ia, ib, ic] in faces {
        let (a, b, c) = (verts[ia], verts[ib], verts[ic]);
        let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let n = normalize3(cross3(ab, ac));
        out.push(CubeVertex { pos: a, normal: n });
        out.push(CubeVertex { pos: b, normal: n });
        out.push(CubeVertex { pos: c, normal: n });
    }
    out
}

pub const DIORAMA_SHADER: &str = r#"
struct Uniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>,
    cam_pos: vec4<f32>,
    rise_chunks: array<vec4<f32>, 4>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

struct ShadowUniforms {
    light_vp: mat4x4<f32>,
    sun_dir: vec4<f32>,
    params: vec4<f32>,
};
@group(1) @binding(0) var<uniform> su: ShadowUniforms;
@group(1) @binding(1) var shadow_tex: texture_depth_2d;
@group(1) @binding(2) var shadow_samp: sampler_comparison;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec4<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) emissive: f32,
    @location(3) local_pos: vec3<f32>,
    @location(4) style_id: f32,
    @location(5) world_pos: vec3<f32>,
};

fn rot_x(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec3<f32>(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}
fn rot_y(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec3<f32>(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}
fn rot_z(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec3<f32>(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
}

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) inst_pos: vec4<f32>,
    @location(3) inst_scale_yaw: vec4<f32>,
    @location(4) inst_rot_xz: vec4<f32>,
    @location(5) inst_col: vec4<f32>,
) -> VsOut {
    var scaled = pos * inst_scale_yaw.xyz;
    // Keep the targeting line a constant world width at every attack radius.
    if (inst_rot_xz.w == 7.0) {
        let rim = normalize(pos.xz) * (inst_scale_yaw.x + length(pos.xz) - 0.96);
        scaled = vec3<f32>(rim.x, scaled.y, rim.y);
    }
    let pitched = rot_x(scaled, inst_rot_xz.x);
    let rolled = rot_z(pitched, inst_rot_xz.y);
    let rotated = rot_y(rolled, inst_scale_yaw.w);
    let n_rot = rot_y(rot_z(rot_x(normal, inst_rot_xz.x), inst_rot_xz.y), inst_scale_yaw.w);
    let wp = rotated + inst_pos.xyz;

    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.color = inst_col;
    out.normal = n_rot;
    out.emissive = inst_rot_xz.z;
    out.local_pos = pos;
    out.style_id = inst_rot_xz.w;
    out.world_pos = wp;
    return out;
}

fn sample_shadow(world_pos: vec3<f32>, normal: vec3<f32>) -> f32 {
    let ndl = max(dot(normal, su.sun_dir.xyz), 0.0);
    let bias = su.params.x + (1.0 - ndl) * 0.0018;
    let biased_pos = world_pos + normal * su.params.y * (1.0 - ndl);
    let lp = su.light_vp * vec4<f32>(biased_pos, 1.0);
    let ndc = lp.xyz / lp.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z < 0.0 || ndc.z > 1.0) {
        return 1.0;
    }
    return textureSampleCompare(shadow_tex, shadow_samp, uv, ndc.z - bias);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let sun = su.sun_dir.xyz;
    let n = normalize(in.normal);
    let v = normalize(u.cam_pos.xyz - in.world_pos);
    let h = normalize(sun + v);
    let ndl = max(dot(n, sun), 0.0);
    let ndh = max(dot(n, h), 0.0);
    let fres = pow(1.0 - max(dot(n, v), 0.0), 3.2);
    let hemi = 0.34 + 0.22 * (n.y * 0.5 + 0.5);

    var base = in.color.rgb;
    var extra_em = in.emissive;
    var spec_pow = 18.0;
    var spec_str = 0.08;
    var metalness = 0.0;

    if (in.style_id > 0.5 && in.style_id < 1.5) {
        let lp = in.local_pos;
        let grain = sin(lp.x * 58.0 + lp.y * 44.0) * cos(lp.z * 52.0 - lp.y * 36.0) * 0.07;
        base = base * (0.93 + grain);
        spec_pow = 26.0;
        spec_str = 0.22;
        if (lp.z > 0.46 || lp.z < -0.46) {
            let rib = step(0.84, fract((lp.y + 0.5) * 5.0));
            let title_box = step(abs(lp.y - 0.14), 0.13) * step(abs(lp.x), 0.32);
            let stamp = step(0.75, sin(lp.y * 26.0) * cos(lp.x * 22.0)) * title_box;
            let foil = max(rib, stamp);
            if (foil > 0.5) {
                base = mix(base, vec3<f32>(0.90, 0.68, 0.20), 0.80);
                spec_pow = 48.0;
                spec_str = 0.65;
                metalness = 0.75;
            }
        } else if (abs(lp.x) > 0.46) {
            let bx = abs(lp.z);
            let by = abs(lp.y);
            let border = (step(0.36, bx) * step(bx, 0.42) * step(by, 0.42))
                       + (step(0.36, by) * step(by, 0.42) * step(bx, 0.42));
            if (border > 0.5) {
                base = mix(base, vec3<f32>(0.88, 0.66, 0.20), 0.72);
                spec_str = 0.52;
                metalness = 0.65;
            }
        }
    } else if (in.style_id > 1.5 && in.style_id < 2.5) {
        let pages = step(0.55, fract((in.local_pos.x + 0.5) * 18.0));
        base = base * (0.86 + pages * 0.14);
        spec_str = 0.04;
    } else if (in.style_id > 2.5 && in.style_id < 3.5) {
        let lp = in.local_pos;
        if (lp.y > 0.45) {
            let p = lp.xz * 2.0;
            let r = length(p);
            let ang = atan2(p.y, p.x);
            let ring1 = 1.0 - smoothstep(0.015, 0.032, abs(r - 0.86));
            let ring2 = 1.0 - smoothstep(0.015, 0.030, abs(r - 0.74));
            let glyph_band = step(0.75, r) * step(r, 0.85) * step(0.45, sin(ang * 24.0) * cos(r * 45.0));
            let rune = clamp(ring1 + ring2 * 0.8 + glyph_band, 0.0, 1.0);
            if (rune > 0.2) {
                let pulse = 0.65 + 0.35 * sin(u.time_pad.x * 2.6 + ang * 4.0);
                base = mix(base, vec3<f32>(0.96, 0.74, 0.24), rune * 0.85);
                extra_em += rune * (0.45 * pulse + in.emissive * 1.4);
            }
        }
    } else if (in.style_id > 3.5 && in.style_id < 4.5) {
        let p = in.local_pos.xy * 2.0;
        let r = length(p);
        let ang = atan2(p.y, p.x);
        let swirl = sin(ang * 4.0 + r * 10.0 - u.time_pad.x * 5.2) * 0.5 + 0.5;
        let spiral2 = cos(ang * 3.0 - r * 7.5 - u.time_pad.x * 3.4) * 0.5 + 0.5;
        let core = exp(-r * 2.2);
        base = mix(vec3<f32>(0.24, 0.08, 0.42), vec3<f32>(0.88, 0.48, 1.0), swirl * 0.65 + spiral2 * 0.35);
        base = mix(base, vec3<f32>(1.0, 0.88, 0.55), core * 0.85);
        extra_em += 0.55 + swirl * 0.45 + core * 0.65;
    } else if (in.style_id > 4.5 && in.style_id < 5.5) {
        let brush = sin(in.local_pos.y * 62.0 + in.local_pos.x * 14.0) * 0.05;
        base = base * (0.95 + brush);
        spec_pow = 42.0;
        spec_str = 0.78;
        metalness = 0.82;
    } else if (in.style_id >= 7.9) {
        // Local coordinates follow the two hinged leaves, including through the page flap.
        let right = step(9.5,in.style_id);
        let ink = clamp(in.style_id-8.0-2.0*right,0.0,1.0);
        let uv = in.local_pos.xz+0.5;
        let edge = min(uv,1.0-uv);
        let seam = select(edge.x,0.24,abs(uv.x-right)<0.5);
        base = vec3<f32>(0.91,0.72,0.39)*(0.68+0.32*smoothstep(0.0,0.14,seam));
        if (in.local_pos.y > 0.49) {
            let cell = (uv-0.12)/0.76*vec2<f32>(13.0,10.0);
            let row = floor(cell.y);
            let glyph = floor(cell.x);
            let bit = floor(fract(cell)*vec2<f32>(4.0,6.0));
            let hash = u32(max(glyph+row*17.0+right*181.0+17.0,1.0))*2654435761u;
            let stroke = ((hash >> u32(bit.x+bit.y*4.0))&1u)!=0u || bit.y==3.0;
            let border = min(edge.x,edge.y);
            if (abs(border-0.065)<0.014) {base=vec3<f32>(0.52,0.12,0.028);}
            if (row>=0.0 && row<10.0 && glyph>=0.0 && glyph<13.0-floor(fract(row*0.732)*3.0)
                && row+10.0*right < ceil(ink*20.0)) {
                let initial = glyph<3.0 && row<2.0;
                let mark = select(stroke && bit.x<3.0 && bit.y<5.0,
                    abs(length((cell-vec2<f32>(1.5,1.0))*vec2<f32>(0.65,1.0))-0.65)<0.25,initial);
                if (mark) {
                    base=select(vec3<f32>(0.025,0.009,0.012),vec3<f32>(0.55,0.018,0.008),initial || row==0.0);
                    extra_em+=select(0.0,0.42,initial);
                }
            }
        }
    } else if (in.style_id == 7.0) {
        if (fract(atan2(in.local_pos.z, in.local_pos.x) * 10.185916) < 0.18) {discard;}
    } else if (in.style_id > 5.5) {
        let shimmer = 0.5 + 0.5 * sin(u.time_pad.x * 3.6 + in.local_pos.y * 12.0);
        base = mix(base, vec3<f32>(0.72, 0.94, 1.0), fres * 0.65 + shimmer * 0.12);
        spec_pow = 64.0;
        spec_str = 0.95;
        extra_em += fres * 0.35;
    }

    let sh = sample_shadow(in.world_pos, n);
    let spec = pow(ndh, spec_pow) * spec_str * sh;
    let spec_col = mix(vec3<f32>(1.0, 0.96, 0.88), base * 1.4, metalness);
    let env_rim = mix(vec3<f32>(0.55, 0.68, 0.85), base * 1.35, metalness) * fres * (0.18 + metalness * 0.35);
    let lit = base * (hemi + ndl * 0.62 * sh + extra_em) + spec_col * spec + env_rim;
    return vec4<f32>(lit, in.color.a);
}
"#;
