//! Sparse unbounded shallow-water engine & cascading cliff waterfalls.

use std::collections::HashMap;

use crate::world::World;

pub const MAX_WATERFALLS: usize = 96;

#[derive(Debug, Clone, Copy)]
pub struct WaterCell {
    pub hx: i32,
    pub hz: i32,
    pub depth: f32,
    pub next: f32,
    pub vx: f32,
    pub vz: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct Waterfall {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub dir_x: i32,
    pub dir_z: i32,
    pub strength: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct WaterSample {
    pub depth: f32,
    pub vx: f32,
    pub vz: f32,
}

pub struct WaterSystem {
    pub cells: HashMap<(i32, i32), WaterCell>,
    pub waterfalls: Vec<Waterfall>,
    accum: f32,
    step_interval: f32,
    scratch_coords: Vec<(i32, i32)>,
}

impl WaterSystem {
    pub fn new(world: &World) -> Self {
        let mut sys = Self {
            cells: HashMap::new(),
            waterfalls: Vec::new(),
            accum: 0.0,
            step_interval: 1.0 / 12.0,
            scratch_coords: Vec::new(),
        };
        for _ in 0..32 {
            sys.step_sim(0.055, world);
        }
        sys
    }

    fn get_or_create(&mut self, hx: i32, hz: i32) -> &mut WaterCell {
        self.cells.entry((hx, hz)).or_insert(WaterCell {
            hx,
            hz,
            depth: 0.0,
            next: 0.0,
            vx: 0.0,
            vz: 0.0,
        })
    }

    pub fn add_water(&mut self, world: &World, wx: f32, wz: f32, amount: f32, radius: f32) {
        let cx = wx.floor() as i32;
        let cz = wz.floor() as i32;
        let r = radius.ceil() as i32;
        for dz in -r..=r {
            for dx in -r..=r {
                let hx = cx + dx;
                let hz = cz + dz;
                if world.get_vert(hx, hz).is_none() {
                    continue;
                }
                let dist = (dx as f32).hypot(dz as f32);
                if dist > radius {
                    continue;
                }
                let w = 1.0 - dist / (radius + 0.05);
                let cell = self.get_or_create(hx, hz);
                cell.depth = (cell.depth + amount * w).min(1.8);
            }
        }
    }

    pub fn splash_outward(&mut self, world: &World, wx: f32, wz: f32, radius: f32) {
        let r2 = (radius + 1.2) * (radius + 1.2);
        self.scratch_coords.clear();
        for (&coord, c) in &mut self.cells {
            let dx = c.hx as f32 - wx;
            let dz = c.hz as f32 - wz;
            let d2 = dx * dx + dz * dz;
            if d2 > r2 || c.depth < 0.03 {
                continue;
            }
            let d = d2.sqrt().max(1.0);
            c.vx += (dx / d) * 14.0;
            c.vz += (dz / d) * 14.0;
            self.scratch_coords.push(coord);
        }

        let len = self.scratch_coords.len();
        for idx in 0..len {
            let (hx, hz) = self.scratch_coords[idx];
            let Some(c) = self.cells.get_mut(&(hx, hz)) else {
                continue;
            };
            let dx = hx as f32 - wx;
            let dz = hz as f32 - wz;
            let d = (dx * dx + dz * dz).sqrt().max(1.0);
            let ox = (hx as f32 + (dx / d) * 1.5).round() as i32;
            let oz = (hz as f32 + (dz / d) * 1.5).round() as i32;
            let transfer = c.depth * 0.45;
            c.depth *= 0.55;
            if world.get_vert(ox, oz).is_some() {
                let dest = self.get_or_create(ox, oz);
                dest.depth = (dest.depth + transfer).min(1.5);
            }
        }
    }

    pub fn sample_water(&self, wx: f32, wz: f32) -> WaterSample {
        let key = (wx.floor() as i32, wz.floor() as i32);
        match self.cells.get(&key) {
            Some(c) if c.depth >= 0.025 => WaterSample {
                depth: c.depth,
                vx: c.vx,
                vz: c.vz,
            },
            _ => WaterSample {
                depth: 0.0,
                vx: 0.0,
                vz: 0.0,
            },
        }
    }

    pub fn update(&mut self, dt: f32, world: &World) {
        self.accum += dt;
        let mut guard = 0;
        while self.accum >= self.step_interval && guard < 2 {
            self.step_sim(self.step_interval, world);
            self.accum -= self.step_interval;
            guard += 1;
        }
    }

    fn step_sim(&mut self, dt: f32, world: &World) {
        for sp in &world.springs {
            if world.get_vert(sp.hx, sp.hz).is_none() {
                continue;
            }
            let c = self.get_or_create(sp.hx, sp.hz);
            c.depth = (c.depth + sp.rate * dt).min(0.95);
        }

        self.scratch_coords.clear();
        for (&coord, c) in &mut self.cells {
            c.next = c.depth;
            if c.depth >= 0.015 {
                self.scratch_coords.push(coord);
            }
        }

        self.waterfalls.clear();
        const FLOW_RATE: f32 = 0.22;
        const DIRS: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];

        let active_len = self.scratch_coords.len();
        for i in 0..active_len {
            let (hx, hz) = self.scratch_coords[i];
            let depth = self.cells[&(hx, hz)].depth;
            let Some(v) = world.get_vert(hx, hz) else {
                if let Some(c) = self.cells.get_mut(&(hx, hz)) {
                    c.next = 0.0;
                }
                continue;
            };

            let head = v.base + v.deform + depth;
            let mut sum_diff = 0.0_f32;
            let mut diffs = [0.0_f32; 4];
            let mut has_neighbor = [false; 4];

            for d in 0..4 {
                let nx = hx + DIRS[d].0;
                let nz = hz + DIRS[d].1;
                if let Some(nv) = world.get_vert(nx, nz) {
                    has_neighbor[d] = true;
                    let n_depth = self.cells.get(&(nx, nz)).map_or(0.0, |nc| nc.depth);
                    let n_head = nv.base + nv.deform + n_depth;
                    let diff = (head - n_head).max(0.0);
                    diffs[d] = diff;
                    sum_diff += diff;
                } else {
                    if depth > 0.055 && self.waterfalls.len() < MAX_WATERFALLS {
                        self.waterfalls.push(Waterfall {
                            x: hx as f32 + DIRS[d].0 as f32 * 0.55,
                            y: v.base + v.deform,
                            z: hz as f32 + DIRS[d].1 as f32 * 0.55,
                            dir_x: DIRS[d].0,
                            dir_z: DIRS[d].1,
                            strength: (depth * 2.5).min(1.0),
                        });
                    }
                    diffs[d] = (depth * 1.4).max(0.0);
                    sum_diff += diffs[d];
                }
            }

            let mut fx = 0.0_f32;
            let mut fz = 0.0_f32;
            if sum_diff > 0.001 {
                let scale = (depth * 0.82).min(sum_diff * FLOW_RATE) / sum_diff;
                for d in 0..4 {
                    if diffs[d] <= 0.0 {
                        continue;
                    }
                    let out = diffs[d] * scale;
                    if let Some(c) = self.cells.get_mut(&(hx, hz)) {
                        c.next -= out;
                    }
                    if has_neighbor[d] {
                        let dest = self.get_or_create(hx + DIRS[d].0, hz + DIRS[d].1);
                        dest.next += out;
                    }
                    fx += DIRS[d].0 as f32 * out * 26.0;
                    fz += DIRS[d].1 as f32 * out * 26.0;
                }
            }

            if let Some(c) = self.cells.get_mut(&(hx, hz)) {
                c.vx = c.vx * 0.72 + fx * 0.28;
                c.vz = c.vz * 0.72 + fz * 0.28;
                c.next = (c.next - 0.025 * dt).max(0.0);
            }
        }

        self.cells.retain(|_, c| {
            c.depth = c.next;
            c.depth >= 0.005
        });
    }
}
