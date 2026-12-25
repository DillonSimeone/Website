//! One texel per world metre. Pigment only increases, liquid can move or be spent.
use super::{towers::TowerManager, world::World};
use crate::gpu::types::{GRID_CELLS_TOTAL, GRID_DIM, GRID_ORIGIN};

#[derive(Default, Clone, Copy)]
struct Cell {
    liquid: f32,
    pigment: f32,
}

fn index(x: i32, z: i32) -> Option<usize> {
    let (x, z) = ((x - GRID_ORIGIN) as u32, (z - GRID_ORIGIN) as u32);
    if x >= GRID_DIM || z >= GRID_DIM {
        return None;
    }
    Some((x + z * GRID_DIM) as usize)
}

pub struct Ink {
    cells: Vec<Cell>,
    delta: Vec<f32>,
    clock: f32,
    unsettled: bool,
    pub pixels: Vec<u32>,
    pub dirty: bool,
    pub falls: Vec<[f32; 4]>,
}

impl Default for Ink {
    fn default() -> Self {
        Self {
            cells: vec![Cell::default(); GRID_CELLS_TOTAL],
            delta: vec![0.; GRID_CELLS_TOTAL],
            pixels: vec![0; GRID_CELLS_TOTAL],
            clock: 0.,
            unsettled: false,
            dirty: true,
            falls: Vec::new(),
        }
    }
}

impl Ink {
    pub fn spill(&mut self, world: &World, x: f32, z: f32, count: u32) {
        if !world.is_point_on_island(x, z) {
            return;
        }
        if let Some(i) = index(x.floor() as i32, z.floor() as i32) {
            self.unsettled = true;
            self.cells[i].liquid += count as f32 * 1.15;
        }
    }

    fn pump(&mut self, x: f32, z: f32, r: i32) -> Option<(f32, f32)> {
        // Spend one book's worth, preferring the fullest pool within reach.
        let mut best = None;
        let mut depth = 1.;
        for dx in -r..=r {
            for dz in -r..=r {
                let a = x.floor() as i32 + dx;
                let b = z.floor() as i32 + dz;
                if (a as f32 + 0.5 - x).hypot(b as f32 + 0.5 - z) > r as f32 {
                    continue;
                }
                if let Some(i) = index(a, b) {
                    if self.cells[i].liquid >= depth {
                        best = Some(i);
                        depth = self.cells[i].liquid;
                    }
                }
            }
        }
        if let Some(i) = best {
            self.unsettled = true;
            self.cells[i].liquid -= 1.;
            return Some((
                (i as u32 % GRID_DIM) as f32 + GRID_ORIGIN as f32 + 0.5,
                (i as u32 / GRID_DIM) as f32 + GRID_ORIGIN as f32 + 0.5,
            ));
        }
        None
    }

    pub fn step(&mut self, dt: f32, world: &World, towers: &mut TowerManager, combat: bool) {
        self.clock += dt;
        if self.clock < 0.2 {
            return;
        }
        self.clock -= 0.2;
        self.falls.clear();
        let mut changed = self.unsettled;
        if self.unsettled {
            self.unsettled = false;
            // Simultaneous flux. Leave a shallow puddle behind and limit total
            // outflow to available liquid, even on a four-sided cliff.
            for (i, c) in self.cells.iter().enumerate() {
                if c.liquid <= 2. {
                    continue;
                }
                let x = (i as u32 % GRID_DIM) as i32 + GRID_ORIGIN;
                let z = (i as u32 / GRID_DIM) as i32 + GRID_ORIGIN;
                let (wx, wz) = (x as f32 + 0.5, z as f32 + 0.5);
                let y = world.get_height_at(wx, wz);
                for (dx, dz) in [(0, 1), (1, 0), (0, -1), (-1, 0)] {
                    let (a, b) = (wx + dx as f32, wz + dz as f32);
                    let dest = index(x + dx, z + dz).filter(|_| world.is_point_on_island(a, b));
                    let head = dest.map_or(c.liquid, |k| {
                        c.liquid - self.cells[k].liquid + 8. * (y - world.get_height_at(a, b))
                    });
                    let flow = (head * 0.12).min((c.liquid - 2.) * 0.25);
                    if flow < 0.01 {
                        continue;
                    }
                    self.unsettled = true;
                    self.delta[i] -= flow;
                    if let Some(k) = dest {
                        self.delta[k] += flow;
                    } else if self.falls.len() < 64 {
                        self.falls.push([(wx + a) * 0.5, y, (wz + b) * 0.5, flow]);
                    }
                }
            }
            for (c, d) in self.cells.iter_mut().zip(&mut self.delta) {
                c.pigment = c.pigment.max(c.liquid.min(1.));
                c.liquid += std::mem::take(d);
                c.pigment = c.pigment.max(c.liquid.min(1.));
            }
        }
        if combat {
            for t in &mut towers.towers {
                if t.sold || !t.can_pump() {
                    continue;
                }
                let powered = t.charge_ticks > 0;
                t.charge_ticks = t.charge_ticks.saturating_sub(1);
                if t.charge_ticks == 0 {
                    if let Some((x, z)) = self.pump(t.wx, t.wz, t.pump_radius()) {
                        changed = true;
                        t.charge_ticks = 15;
                        t.ink_source = [x, world.get_height_at(x, z) + 0.2, z];
                    }
                }
                towers.dirty |= powered != (t.charge_ticks > 0);
            }
        }
        if !changed {
            return;
        }
        for (pixel, c) in self.pixels.iter_mut().zip(&self.cells) {
            let packed = (c.pigment * 255.) as u32 | (((c.liquid * 48.).min(255.) as u32) << 8);
            self.dirty |= *pixel != packed;
            *pixel = packed;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::rng::Mulberry32;
    #[test]
    fn furnace_burns_one_unit_and_expires() {
        use crate::sim::{
            stories::{roll_verse, StoryArchId::*},
            towers::TowerTypeId,
        };
        let mut rng = Mulberry32::new(1);
        let mut world = World::new(1337, &mut rng);
        let (a, b) = world
            .cells
            .keys()
            .copied()
            .find(|&(a, b)| world.can_build_at_cell(a, b))
            .unwrap();
        let mut towers = TowerManager::new();
        towers
            .place_tower(&mut world, TowerTypeId::Catalog, a, b, None)
            .unwrap();
        let mut uid = 1;
        for (i, id) in [DelugePsalm, StickyAppendix, SwellingEmber]
            .into_iter()
            .enumerate()
        {
            towers.inscribe_story(&world, 0, i, roll_verse(&mut uid, &mut rng, id));
        }
        let mut ink = Ink::default();
        let t = &towers.towers[0];
        let dmg = t.stats.damage;
        ink.spill(&world, t.wx, t.wz, 1);
        ink.step(0.2, &world, &mut towers, false);
        assert_eq!(towers.towers[0].charge_ticks, 0);
        ink.step(0.2, &world, &mut towers, true);
        assert_eq!(towers.towers[0].to_gpu_tower().stats[0], dmg * 1.8);
        for _ in 0..15 {
            ink.step(0.2, &world, &mut towers, true);
        }
        assert_eq!(towers.towers[0].to_gpu_tower().stats[0], dmg);
        towers.move_verse(&world, 0, 1);
        assert!(!towers.towers[0].can_pump());
    }
    #[test]
    fn permanent_after_drain() {
        let world = World::new(1337, &mut Mulberry32::new(1));
        let mut ink = Ink::default();
        let (x, z) = (world.heart_x, world.heart_z);
        let mut towers = TowerManager::new();
        ink.spill(&world, x, z, 1);
        ink.step(0.2, &world, &mut towers, false);
        assert!(ink.pump(x, z, 5).is_some());
        assert!(!ink.pump(x, z, 5).is_some());
        ink.step(0.2, &world, &mut towers, false);
        assert_eq!(ink.pixels.iter().copied().max(), Some(255 | (7 << 8)));
    }
    #[test]
    fn cliff_runoff_removes_only_the_spilled_volume() {
        let world = World::new(1337, &mut Mulberry32::new(1));
        let (x, z) = (-64..64)
            .flat_map(|x| (-64..64).map(move |z| (x as f32 + 0.5, z as f32 + 0.5)))
            .find(|&(x, z)| world.is_point_on_island(x, z) && !world.is_point_on_island(x + 1., z))
            .unwrap();
        let mut ink = Ink::default();
        ink.spill(&world, x, z, 100);
        ink.step(0.2, &world, &mut TowerManager::new(), false);
        let lost = ink.falls.iter().map(|f| f[3]).sum::<f32>();
        assert!(lost > 0.);
        assert!((ink.cells.iter().map(|c| c.liquid).sum::<f32>() + lost - 115.).abs() < 0.001);
    }
    #[test]
    fn flow_conserves_volume_until_cliff() {
        let world = World::new(1337, &mut Mulberry32::new(1));
        let mut ink = Ink::default();
        ink.spill(&world, world.heart_x, world.heart_z, 100);
        ink.step(0.2, &world, &mut TowerManager::new(), false);
        assert!(ink.cells.iter().filter(|c| c.liquid > 0.).count() > 1);
        assert!((ink.cells.iter().map(|c| c.liquid).sum::<f32>() - 115.).abs() < 0.001);
    }
}
