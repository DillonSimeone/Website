//! World grid, biomes, 6x6 chunk templates, flow-field, elastic craters, & The Great Book.

use std::collections::{HashMap, HashSet, VecDeque};

use crate::sim::rng::Mulberry32;

pub const CHUNK_CELLS: i32 = 6;
pub const CELL_SIZE: f32 = 2.0;
pub const CHUNK_SIZE: f32 = CHUNK_CELLS as f32 * CELL_SIZE;
pub const SUB_PER_CELL: i32 = 2;
pub const CHUNK_SEGS: i32 = CHUNK_CELLS * SUB_PER_CELL;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CellType {
    Empty,
    Grass,
    Path,
    Water,
    Heart,
    Lava,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BiomeId {
    Plains,
    Mountains,
    Ocean,
    Lava,
    Ruins,
}

#[derive(Debug, Clone, Copy)]
pub struct BiomeSpec {
    pub id: BiomeId,
    pub name: &'static str,
    pub min_dist: i32,
    pub tier_bonus: u8,
    pub build_cost_mult: f32,
    pub tower_rate_mult: f32,
    pub fire_dmg_mult: f32,
    pub book_speed_mult: f32,
    pub tag: &'static str,
}

pub fn biome_spec(id: BiomeId) -> BiomeSpec {
    match id {
        BiomeId::Plains => BiomeSpec {
            id,
            name: "Emerald Plains",
            min_dist: 0,
            tier_bonus: 0,
            build_cost_mult: 1.0,
            tower_rate_mult: 1.0,
            fire_dmg_mult: 1.0,
            book_speed_mult: 1.0,
            tag: "Balanced Plains",
        },
        BiomeId::Mountains => BiomeSpec {
            id,
            name: "Highland Peaks",
            min_dist: 2,
            tier_bonus: 1,
            build_cost_mult: 1.0,
            tower_rate_mult: 1.0,
            fire_dmg_mult: 1.0,
            book_speed_mult: 0.92,
            tag: "Peaks (+1 Height)",
        },
        BiomeId::Ocean => BiomeSpec {
            id,
            name: "Archipelago Coast",
            min_dist: 2,
            tier_bonus: 0,
            build_cost_mult: 1.0,
            tower_rate_mult: 1.0,
            fire_dmg_mult: 0.85,
            book_speed_mult: 0.96,
            tag: "Springs & Waterfalls",
        },
        BiomeId::Lava => BiomeSpec {
            id,
            name: "Obsidian Caldera",
            min_dist: 3,
            tier_bonus: 0,
            build_cost_mult: 1.15,
            tower_rate_mult: 1.0,
            fire_dmg_mult: 1.30,
            book_speed_mult: 1.0,
            tag: "Lava (+30% Fire, +15% Cost)",
        },
        BiomeId::Ruins => BiomeSpec {
            id,
            name: "Ancient Babel Ruins",
            min_dist: 3,
            tier_bonus: 0,
            build_cost_mult: 1.0,
            tower_rate_mult: 1.25,
            fire_dmg_mult: 1.0,
            book_speed_mult: 1.15,
            tag: "Ruins (+25% Rate, Fast Books)",
        },
    }
}

pub const ALL_BIOMES: [BiomeId; 5] = [
    BiomeId::Plains,
    BiomeId::Mountains,
    BiomeId::Ocean,
    BiomeId::Lava,
    BiomeId::Ruins,
];

#[derive(Debug, Clone, Copy)]
pub struct DirInfo {
    pub dx: i32,
    pub dz: i32,
    pub opp: u8,
}

pub const DIRS: [DirInfo; 4] = [
    DirInfo { dx: 0, dz: -1, opp: 2 }, // N
    DirInfo { dx: 1, dz: 0, opp: 3 },  // E
    DirInfo { dx: 0, dz: 1, opp: 0 },  // S
    DirInfo { dx: -1, dz: 0, opp: 1 }, // W
];

#[derive(Debug, Clone, Copy)]
pub struct ChunkTemplate {
    pub id: &'static str,
    pub name: &'static str,
    pub exits: &'static [u8],
    pub path: &'static [(i32, i32)],
    pub tiers: [[u8; 6]; 6],
    pub water: &'static [(i32, i32)],
    pub spring: Option<(i32, i32)>,
}

pub const CHUNK_TEMPLATES: [ChunkTemplate; 6] = [
    ChunkTemplate {
        id: "grand_avenue",
        name: "Archivist Avenue",
        exits: &[0],
        path: &[
            (2, 5), (3, 5), (2, 4), (3, 4), (2, 3), (3, 3),
            (2, 2), (3, 2), (2, 1), (3, 1), (2, 0), (3, 0),
        ],
        tiers: [
            [2, 2, 0, 0, 2, 2],
            [2, 1, 0, 0, 1, 2],
            [1, 1, 0, 0, 1, 1],
            [1, 1, 0, 0, 1, 1],
            [1, 0, 0, 0, 0, 1],
            [1, 0, 0, 0, 0, 1],
        ],
        water: &[],
        spring: None,
    },
    ChunkTemplate {
        id: "bend_east",
        name: "Scriptorium Bend",
        exits: &[1],
        path: &[
            (2, 5), (3, 5), (2, 4), (3, 4), (2, 3), (3, 3),
            (3, 2), (4, 2), (4, 3), (5, 2), (5, 3),
        ],
        tiers: [
            [3, 3, 2, 1, 1, 1],
            [3, 2, 2, 1, 1, 1],
            [2, 2, 1, 0, 0, 0],
            [2, 1, 0, 0, 0, 0],
            [1, 1, 0, 0, 1, 2],
            [1, 0, 0, 0, 1, 2],
        ],
        water: &[],
        spring: None,
    },
    ChunkTemplate {
        id: "bend_west",
        name: "Cloister Elbow",
        exits: &[3],
        path: &[
            (2, 5), (3, 5), (2, 4), (3, 4), (2, 3), (3, 3),
            (2, 2), (1, 2), (1, 3), (0, 2), (0, 3),
        ],
        tiers: [
            [1, 1, 1, 2, 3, 3],
            [1, 1, 1, 2, 2, 3],
            [0, 0, 0, 1, 2, 2],
            [0, 0, 0, 0, 1, 2],
            [2, 1, 0, 0, 1, 1],
            [2, 1, 0, 0, 0, 1],
        ],
        water: &[],
        spring: None,
    },
    ChunkTemplate {
        id: "cascade_spring",
        name: "Cascade Spring",
        exits: &[0],
        path: &[
            (2, 5), (3, 5), (2, 4), (3, 4), (2, 3), (3, 3),
            (2, 2), (3, 2), (2, 1), (3, 1), (2, 0), (3, 0),
        ],
        tiers: [
            [2, 2, 0, 0, 2, 2],
            [2, 1, 0, 0, 1, 1],
            [1, 0, 0, 0, 0, 0],
            [1, 0, 0, 0, 0, 0],
            [1, 1, 0, 0, 1, 1],
            [1, 1, 0, 0, 1, 1],
        ],
        water: &[(0, 2), (1, 2), (2, 2), (3, 2), (4, 2), (5, 2), (4, 3), (5, 3)],
        spring: Some((0, 2)),
    },
    ChunkTemplate {
        id: "fork_bastion",
        name: "Bifurcated Bastion",
        exits: &[1, 3],
        path: &[
            (2, 5), (3, 5), (2, 4), (3, 4), (2, 3), (3, 3),
            (0, 2), (1, 2), (0, 3), (1, 3), (4, 2), (5, 2), (4, 3), (5, 3),
        ],
        tiers: [
            [1, 2, 3, 3, 2, 1],
            [1, 2, 3, 3, 2, 1],
            [0, 0, 2, 2, 0, 0],
            [0, 0, 0, 0, 0, 0],
            [1, 1, 0, 0, 1, 1],
            [1, 1, 0, 0, 1, 1],
        ],
        water: &[],
        spring: None,
    },
    ChunkTemplate {
        id: "switchback_gorge",
        name: "Switchback Gorge",
        exits: &[0],
        path: &[
            (2, 5), (3, 5), (3, 4), (4, 4), (4, 3), (4, 2),
            (3, 2), (2, 2), (1, 2), (1, 1), (2, 1), (2, 0), (3, 0),
        ],
        tiers: [
            [2, 1, 0, 0, 2, 3],
            [2, 0, 0, 1, 2, 2],
            [1, 0, 0, 0, 0, 1],
            [2, 2, 1, 1, 0, 1],
            [2, 2, 1, 0, 0, 1],
            [1, 1, 0, 0, 1, 1],
        ],
        water: &[(0, 3), (0, 4), (1, 4)],
        spring: Some((0, 3)),
    },
];

pub const GAP_TEMPLATES: [ChunkTemplate; 3] = [
    ChunkTemplate {
        id: "citadel_overlook",
        name: "Citadel Overlook",
        exits: &[],
        path: &[],
        tiers: [
            [2, 2, 2, 2, 2, 2],
            [2, 3, 3, 3, 3, 2],
            [2, 3, 4, 4, 3, 2],
            [2, 3, 4, 4, 3, 2],
            [2, 3, 3, 3, 3, 2],
            [2, 2, 2, 2, 2, 2],
        ],
        water: &[],
        spring: None,
    },
    ChunkTemplate {
        id: "scriptorium_nexus",
        name: "Scriptorium Nexus",
        exits: &[],
        path: &[],
        tiers: [
            [1, 1, 2, 2, 1, 1],
            [1, 2, 2, 2, 2, 1],
            [2, 2, 3, 3, 2, 2],
            [2, 2, 3, 3, 2, 2],
            [1, 2, 2, 2, 2, 1],
            [1, 1, 2, 2, 1, 1],
        ],
        water: &[],
        spring: None,
    },
    ChunkTemplate {
        id: "eternal_ink_basin",
        name: "Eternal Ink Basin",
        exits: &[],
        path: &[],
        tiers: [
            [2, 2, 1, 1, 2, 2],
            [2, 1, 1, 1, 1, 2],
            [1, 1, 0, 0, 1, 1],
            [1, 1, 0, 0, 1, 1],
            [2, 1, 1, 1, 1, 2],
            [2, 2, 1, 1, 2, 2],
        ],
        water: &[(2, 2), (3, 2), (2, 3), (3, 3), (2, 1), (3, 1), (2, 4), (3, 4)],
        spring: Some((2, 2)),
    },
];

pub fn chunk_template(idx: usize) -> &'static ChunkTemplate {
    if idx < CHUNK_TEMPLATES.len() {
        &CHUNK_TEMPLATES[idx]
    } else {
        &GAP_TEMPLATES[(idx - CHUNK_TEMPLATES.len()).min(GAP_TEMPLATES.len() - 1)]
    }
}

pub const PLAINS_SCENIC_TEMPLATE: ChunkTemplate = ChunkTemplate {
    id: "scenic_plains",
    name: "Babel Meadow",
    exits: &[],
    path: &[],
    tiers: [
        [1, 1, 1, 1, 1, 1],
        [1, 1, 2, 1, 1, 1],
        [1, 1, 1, 1, 1, 1],
        [1, 1, 1, 1, 2, 1],
        [1, 1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1, 1],
    ],
    water: &[],
    spring: None,
};

pub fn rotate_local(x: i32, z: i32, rot: u8) -> (i32, i32) {
    let mut rx = x;
    let mut rz = z;
    for _ in 0..(rot & 3) {
        let nx = CHUNK_CELLS - 1 - rz;
        let nz = rx;
        rx = nx;
        rz = nz;
    }
    (rx, rz)
}

#[derive(Debug, Clone, Copy)]
pub struct Cell {
    pub cell_type: CellType,
    pub tier: u8,
    pub occupied: bool,
    pub biome: BiomeId,
    pub cx: i32,
    pub cz: i32,
    pub is_nexus: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct Vert {
    pub base: f32,
    pub deform: f32,
    pub scorch: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct FlowSample {
    pub dist: f32,
    pub dx: f32,
    pub dz: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct Portal {
    pub cx: i32,
    pub cz: i32,
    pub dir: u8,
    pub wx: f32,
    pub wy: f32,
    pub wz: f32,
    pub spawn_x: f32,
    pub spawn_z: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct FrontierSlot {
    pub cx: i32,
    pub cz: i32,
    pub entry_dir: u8,
    pub wx: f32,
    pub wz: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct Spring {
    pub hx: i32,
    pub hz: i32,
    pub rate: f32,
}

pub struct ActiveCrater {
    pub wx: f32,
    pub wz: f32,
    pub radius: f32,
    pub verts: Vec<(i32, i32)>,
    pub timer: f32,
}

pub const STORY_SLOTS_PER_TIER: usize = 16;

#[derive(Debug, Clone, Copy)]
pub struct ShelfBook {
    pub world_x: f32,
    pub world_y: f32,
    pub world_z: f32,
    pub height: f32,
    pub default_color: u32,
    pub borrowed: bool,
    pub is_story_slot: bool,
    pub story_uid: Option<u32>,
    pub story_arrived: bool,
}

pub struct GreatBook {
    pub tier: u32,
    pub max_pages: u32,
    pub courier_speed_mult: f32,
    pub max_couriers: usize,
    pub upgrade_cost: u32,
    pub summit_y: f32,
    pub shelf_pulse_timer: f32,
    pub rise_anim: f32,
    pub rumble_timer: f32,
    pub shelf_books: Vec<ShelfBook>,
}

impl GreatBook {
    pub fn new(heart_x: f32, heart_z: f32, ground_y: f32) -> Self {
        let mut gb = Self {
            tier: 1,
            max_pages: 20,
            courier_speed_mult: 1.0,
            max_couriers: 5,
            upgrade_cost: 110,
            summit_y: ground_y + 1.28 + 2.15 + 1.5,
            shelf_pulse_timer: 0.0,
            rise_anim: 0.0,
            rumble_timer: 0.0,
            shelf_books: Vec::with_capacity(192),
        };
        gb.populate_story_shelves(1, heart_x, heart_z, ground_y);
        gb
    }

    fn populate_story_shelves(&mut self, story_index: u32, heart_x: f32, heart_z: f32, ground_y: f32) {
        const PALETTE: [u32; 8] = [
            0xd64038, 0x3b72c9, 0x39a368, 0xe69f30, 0x9152d6, 0xc7527a, 0x4ca6b8, 0xd4c268,
        ];
        let story_h = 2.15_f32;
        let y_base = (story_index - 1) as f32 * story_h;
        let radius = (2.22 - ((story_index - 1).min(8) as f32) * 0.05).max(1.55);
        let base_world_y = ground_y + 1.28;
        // Shelf ledges sit at y_base + [0.12, 0.94, 1.76] (thickness 0.10 -> top surfaces at 0.17, 0.99)
        let row_ys = [0.17_f32, 0.99_f32];

        for face in 0..8 {
            let ang = (face as f32 / 8.0) * std::f32::consts::TAU;
            let fnx = ang.cos();
            let fnz = ang.sin();
            let tx = -fnz;
            let tz = fnx;
            for (row, &ry) in row_ys.iter().enumerate() {
                let row_width = radius * 0.66;
                for b in 0..6 {
                    let u = ((b as f32 + 0.5) / 6.0 - 0.5) * row_width;
                    let bh = 0.42 + ((face * 7 + b * 13 + row * 5 + story_index as usize) % 5) as f32 * 0.036;
                    let color = PALETTE[(face * 3 + b + row * 2 + story_index as usize) % PALETTE.len()];
                    let lx = fnx * (radius - 0.01) + tx * u;
                    let ly = y_base + ry + bh * 0.5;
                    let lz = fnz * (radius - 0.01) + tz * u;
                    let is_story_slot = b == 2; // 8 faces * 2 rows * 1 = 16 dedicated Story slots per tier
                    self.shelf_books.push(ShelfBook {
                        world_x: heart_x + lx,
                        world_y: base_world_y + ly,
                        world_z: heart_z + lz,
                        height: bh,
                        default_color: color,
                        borrowed: false,
                        is_story_slot,
                        story_uid: None,
                        story_arrived: false,
                    });
                }
            }
        }
        self.summit_y = ground_y + 1.28 + story_index as f32 * story_h + 1.5;
    }

    pub fn story_capacity(&self) -> usize {
        self.tier as usize * STORY_SLOTS_PER_TIER
    }

    pub fn borrow_shelf_book(&mut self, rng: &mut Mulberry32) -> Option<(usize, ShelfBook)> {
        let mut avail = 0usize;
        for sb in &self.shelf_books {
            if !sb.is_story_slot && !sb.borrowed && sb.story_uid.is_none() {
                avail += 1;
            }
        }
        if avail == 0 {
            return None;
        }
        let mut target = rng.range_usize(avail);
        for (idx, sb) in self.shelf_books.iter_mut().enumerate() {
            if !sb.is_story_slot && !sb.borrowed && sb.story_uid.is_none() {
                if target == 0 {
                    sb.borrowed = true;
                    return Some((idx, *sb));
                }
                target -= 1;
            }
        }
        None
    }

    pub fn return_shelf_book(&mut self, slot_idx: Option<usize>) {
        if let Some(idx) = slot_idx {
            if let Some(sb) = self.shelf_books.get_mut(idx) {
                sb.borrowed = false;
            }
        }
    }

    pub fn reserve_story_slot(&mut self, story_uid: u32, rng: &mut Mulberry32) -> Option<(usize, ShelfBook)> {
        let mut avail = 0usize;
        for sb in &self.shelf_books {
            if sb.is_story_slot && sb.story_uid.is_none() {
                avail += 1;
            }
        }
        if avail == 0 {
            return None;
        }
        let mut target = rng.range_usize(avail);
        for (idx, sb) in self.shelf_books.iter_mut().enumerate() {
            if sb.is_story_slot && sb.story_uid.is_none() {
                if target == 0 {
                    sb.story_uid = Some(story_uid);
                    sb.story_arrived = false;
                    return Some((idx, *sb));
                }
                target -= 1;
            }
        }
        None
    }

    pub fn commit_story_on_shelf(&mut self, slot_idx: Option<usize>) {
        if let Some(idx) = slot_idx {
            if let Some(sb) = self.shelf_books.get_mut(idx) {
                sb.story_arrived = true;
                self.shelf_pulse_timer = 1.0;
            }
        }
    }

    pub fn take_story_from_shelf(&mut self, story_uid: u32) -> Option<ShelfBook> {
        for sb in &mut self.shelf_books {
            if sb.story_uid == Some(story_uid) {
                sb.story_uid = None;
                sb.story_arrived = false;
                return Some(*sb);
            }
        }
        None
    }

    pub fn upgrade(&mut self, heart_x: f32, heart_z: f32, ground_y: f32) -> (u32, u32, bool) {
        self.tier += 1;
        self.max_pages += 10;
        self.courier_speed_mult = 1.0 + (self.tier - 1) as f32 * 0.20;
        self.max_couriers = 5 + (self.tier as usize - 1) * 2;
        self.upgrade_cost = (110.0 * 1.42_f32.powi((self.tier - 1) as i32)).round() as u32;
        self.rise_anim = 1.0;
        self.shelf_pulse_timer = 1.1;
        self.populate_story_shelves(self.tier, heart_x, heart_z, ground_y);
        (self.tier, 10, self.tier == 2)
    }
}

pub struct ChunkData {
    pub cx: i32,
    pub cz: i32,
    pub base_gx: i32,
    pub base_gz: i32,
    pub biome: BiomeId,
    pub exits: Vec<u8>,
}

#[derive(Debug, Clone, Copy)]
pub struct DraftChoice {
    pub template_idx: usize,
    pub biome: BiomeId,
    pub tier_boost: u8,
    pub is_gap_filler: bool,
}

pub struct World {
    pub seed: u32,
    pub chunks: HashMap<(i32, i32), ChunkData>,
    pub cells: HashMap<(i32, i32), Cell>,
    pub verts: HashMap<(i32, i32), Vert>,
    pub flow: HashMap<(i32, i32), FlowSample>,
    pub portals: Vec<Portal>,
    pub springs: Vec<Spring>,
    pub lava_cells: Vec<(i32, i32, f32)>,
    pub active_craters: Vec<ActiveCrater>,
    pub heart_x: f32,
    pub heart_z: f32,
    pub wind_dir: [f32; 2],
    pub wind_speed: f32,
    pub wind_time: f32,
    pub great_book: GreatBook,
}

impl World {
    pub fn new(seed: u32, rng: &mut Mulberry32) -> Self {
        let mut w = Self {
            seed,
            chunks: HashMap::new(),
            cells: HashMap::new(),
            verts: HashMap::new(),
            flow: HashMap::new(),
            portals: Vec::new(),
            springs: Vec::new(),
            lava_cells: Vec::new(),
            active_craters: Vec::new(),
            heart_x: -3.0,
            heart_z: 3.0,
            wind_dir: [0.82, 0.57],
            wind_speed: 1.4,
            wind_time: 0.0,
            great_book: GreatBook::new(-3.0, 3.0, 1.15),
        };
        w.randomize_wind(rng);
        w.init_starting_valley(rng);
        w
    }

    /// Randomizes prevailing wind direction and gust strength (called on init & every new wave).
    pub fn randomize_wind(&mut self, rng: &mut Mulberry32) {
        let ang = rng.next_f32() * std::f32::consts::TAU;
        self.wind_dir = [ang.cos(), ang.sin()];
        self.wind_speed = 0.85 + rng.next_f32() * 1.95;
    }

    /// Samples local wind velocity vector (wx, wz) with traveling wave gusts.
    pub fn sample_wind(&self, wx: f32, wz: f32) -> (f32, f32) {
        let proj = wx * self.wind_dir[0] + wz * self.wind_dir[1];
        let gust = 0.72 + 0.38 * (proj * 0.14 - self.wind_time * 2.1).sin()
            + 0.18 * (wx * 0.09 - wz * 0.11 + self.wind_time * 1.3).cos();
        let spd = self.wind_speed * gust.max(0.25);
        (self.wind_dir[0] * spd, self.wind_dir[1] * spd)
    }

    pub fn world_to_cell(wx: f32, wz: f32) -> (i32, i32) {
        ((wx / CELL_SIZE).floor() as i32, (wz / CELL_SIZE).floor() as i32)
    }

    pub fn cell_to_world(gx: i32, gz: i32) -> (f32, f32) {
        ((gx as f32 + 0.5) * CELL_SIZE, (gz as f32 + 0.5) * CELL_SIZE)
    }

    pub fn get_cell(&self, gx: i32, gz: i32) -> Option<&Cell> {
        self.cells.get(&(gx, gz))
    }

    pub fn get_cell_at_world(&self, wx: f32, wz: f32) -> Option<&Cell> {
        let (gx, gz) = Self::world_to_cell(wx, wz);
        self.get_cell(gx, gz)
    }

    pub fn is_point_on_island(&self, wx: f32, wz: f32) -> bool {
        matches!(self.get_cell_at_world(wx, wz), Some(c) if c.cell_type != CellType::Empty)
    }

    pub fn get_biome_at_cell(&self, gx: i32, gz: i32) -> BiomeSpec {
        let id = self.get_cell(gx, gz).map_or(BiomeId::Plains, |c| c.biome);
        biome_spec(id)
    }

    pub fn get_vert(&self, hx: i32, hz: i32) -> Option<&Vert> {
        self.verts.get(&(hx, hz))
    }

    pub fn get_height_at(&self, wx: f32, wz: f32) -> f32 {
        let x0 = wx.floor() as i32;
        let z0 = wz.floor() as i32;
        let tx = wx - x0 as f32;
        let tz = wz - z0 as f32;
        let h00 = self.get_vert(x0, z0).map_or(0.0, |v| v.base + v.deform);
        let h10 = self.get_vert(x0 + 1, z0).map_or(h00, |v| v.base + v.deform);
        let h01 = self.get_vert(x0, z0 + 1).map_or(h00, |v| v.base + v.deform);
        let h11 = self.get_vert(x0 + 1, z0 + 1).map_or(h00, |v| v.base + v.deform);
        let hx0 = h00 + (h10 - h00) * tx;
        let hx1 = h01 + (h11 - h01) * tx;
        hx0 + (hx1 - hx0) * tz
    }

    pub fn get_slope_at(&self, wx: f32, wz: f32) -> (f32, f32) {
        let eps = 0.6;
        (
            (self.get_height_at(wx + eps, wz) - self.get_height_at(wx - eps, wz)) / (2.0 * eps),
            (self.get_height_at(wx, wz + eps) - self.get_height_at(wx, wz - eps)) / (2.0 * eps),
        )
    }

    pub fn get_elevation_tier_at_cell(&self, gx: i32, gz: i32) -> u8 {
        let (wx, wz) = Self::cell_to_world(gx, gz);
        (self.get_height_at(wx, wz) / 1.1).round().clamp(0.0, 5.0) as u8
    }

    pub fn can_build_at_cell(&self, gx: i32, gz: i32) -> bool {
        matches!(self.get_cell(gx, gz), Some(c) if c.cell_type == CellType::Grass && !c.occupied)
    }

    pub fn set_occupied(&mut self, gx: i32, gz: i32, occupied: bool) {
        if let Some(c) = self.cells.get_mut(&(gx, gz)) {
            c.occupied = occupied;
        }
    }

    fn init_starting_valley(&mut self, rng: &mut Mulberry32) {
        self.place_heart_chunk(0, 0);
        for (cx, cz) in [(-1, 0), (0, 1), (-1, 1), (1, 1), (-1, -1)] {
            self.place_template_chunk(cx, cz, &PLAINS_SCENIC_TEMPLATE, 0, BiomeId::Plains, 0, rng);
        }
        self.place_template_chunk(0, -1, &CHUNK_TEMPLATES[3], 0, BiomeId::Plains, 0, rng);
        self.place_template_chunk(1, 0, &CHUNK_TEMPLATES[0], 1, BiomeId::Plains, 0, rng);
        let ground_y = self.get_height_at(self.heart_x, self.heart_z);
        self.great_book = GreatBook::new(self.heart_x, self.heart_z, ground_y);
    }

    fn place_heart_chunk(&mut self, cx: i32, cz: i32) {
        let base_gx = cx * CHUNK_CELLS - CHUNK_CELLS / 2;
        let base_gz = cz * CHUNK_CELLS - CHUNK_CELLS / 2;

        for lz in 0..CHUNK_CELLS {
            for lx in 0..CHUNK_CELLS {
                let gx = base_gx + lx;
                let gz = base_gz + lz;
                let is_citadel = (0..=2).contains(&lx) && (3..=5).contains(&lz);
                let is_north_road = (lx == 2 || lx == 3) && lz <= 2;
                let is_east_road = (lz == 2 || lz == 3) && lx >= 3;

                let (cell_type, tier) = if is_citadel {
                    (CellType::Heart, 1)
                } else if is_north_road || is_east_road {
                    (CellType::Path, 0)
                } else {
                    (CellType::Grass, 1)
                };
                self.cells.insert(
                    (gx, gz),
                    Cell {
                        cell_type,
                        tier,
                        occupied: false,
                        biome: BiomeId::Plains,
                        cx,
                        cz,
                        is_nexus: false,
                    },
                );
            }
        }
        self.chunks.insert(
            (cx, cz),
            ChunkData {
                cx,
                cz,
                base_gx,
                base_gz,
                biome: BiomeId::Plains,
                exits: vec![0, 1],
            },
        );
        self.stamp_chunk_heightfield(base_gx, base_gz);
        self.rebuild_portals();
        self.recompute_flow_field();
    }

    pub fn place_template_chunk(
        &mut self,
        cx: i32,
        cz: i32,
        template: &ChunkTemplate,
        rot: u8,
        biome: BiomeId,
        tier_boost: u8,
        rng: &mut Mulberry32,
    ) {
        let base_gx = cx * CHUNK_CELLS - CHUNK_CELLS / 2;
        let base_gz = cz * CHUNK_CELLS - CHUNK_CELLS / 2;

        let is_nexus_tpl = template.id == "scriptorium_nexus";
        for lz in 0..CHUNK_CELLS {
            for lx in 0..CHUNK_CELLS {
                let (rx, rz) = rotate_local(lx, lz, rot);
                let gx = base_gx + rx;
                let gz = base_gz + rz;
                let tier = (template.tiers[lz as usize][lx as usize] + tier_boost).min(4);
                self.cells.insert(
                    (gx, gz),
                    Cell {
                        cell_type: CellType::Grass,
                        tier,
                        occupied: false,
                        biome,
                        cx,
                        cz,
                        is_nexus: is_nexus_tpl,
                    },
                );
            }
        }

        for &(lx, lz) in template.path {
            let (rx, rz) = rotate_local(lx, lz, rot);
            if let Some(c) = self.cells.get_mut(&(base_gx + rx, base_gz + rz)) {
                c.cell_type = CellType::Path;
                c.tier = 0;
            }
        }

        let default_ocean = [(0, 2), (1, 2), (0, 3), (5, 3)];
        let water_cells: &[(i32, i32)] = if biome == BiomeId::Ocean && template.water.is_empty() {
            &default_ocean
        } else {
            template.water
        };
        for &(lx, lz) in water_cells {
            let (rx, rz) = rotate_local(lx, lz, rot);
            if let Some(c) = self.cells.get_mut(&(base_gx + rx, base_gz + rz)) {
                if c.cell_type != CellType::Path {
                    c.cell_type = if biome == BiomeId::Lava {
                        CellType::Lava
                    } else {
                        CellType::Water
                    };
                }
            }
        }

        if biome == BiomeId::Lava {
            for lz in 0..CHUNK_CELLS {
                for lx in 0..CHUNK_CELLS {
                    let gx = base_gx + lx;
                    let gz = base_gz + lz;
                    let is_lava = if let Some(c) = self.cells.get_mut(&(gx, gz)) {
                        if c.cell_type == CellType::Grass && rng.next_f32() < 0.24 {
                            c.cell_type = CellType::Lava;
                        }
                        c.cell_type == CellType::Lava
                    } else {
                        false
                    };
                    if is_lava && self.lava_cells.len() < 400 {
                        self.lava_cells.push((gx, gz, rng.next_f32() * std::f32::consts::TAU));
                    }
                }
            }
        } else {
            let sp = template.spring.or_else(|| (biome == BiomeId::Ocean).then_some((0, 2)));
            if let Some((sx, sz)) = sp {
                let (rx, rz) = rotate_local(sx, sz, rot);
                let hx = (base_gx + rx) * SUB_PER_CELL + 1;
                let hz = (base_gz + rz) * SUB_PER_CELL + 1;
                self.springs.push(Spring {
                    hx,
                    hz,
                    rate: if biome == BiomeId::Ocean { 2.1 } else { 1.5 },
                });
            }
        }

        let rot_entry = (2 + rot) & 3;
        let mut exits: Vec<u8> = template.exits.iter().map(|&e| (e + rot) & 3).collect();
        if !exits.contains(&rot_entry) && !template.path.is_empty() {
            exits.push(rot_entry);
        }
        self.chunks.insert(
            (cx, cz),
            ChunkData {
                cx,
                cz,
                base_gx,
                base_gz,
                biome,
                exits,
            },
        );

        self.stamp_chunk_heightfield(base_gx, base_gz);
        for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
            if let Some(n) = self.chunks.get(&(cx + dx, cz + dz)) {
                let n_gx = n.base_gx;
                let n_gz = n.base_gz;
                self.stamp_chunk_heightfield(n_gx, n_gz);
            }
        }

        self.rebuild_portals();
        self.recompute_flow_field();
    }

    fn stamp_chunk_heightfield(&mut self, base_gx: i32, base_gz: i32) {
        let h_start_x = base_gx * SUB_PER_CELL;
        let h_start_z = base_gz * SUB_PER_CELL;

        for dz in 0..=CHUNK_SEGS {
            for dx in 0..=CHUNK_SEGS {
                let hx = h_start_x + dx;
                let hz = h_start_z + dz;
                let mut sum_h = 0.0_f32;
                let mut count = 0_i32;

                for oz in -1..=0 {
                    for ox in -1..=0 {
                        let gx = ((hx as f32 + ox as f32 * 0.5) / SUB_PER_CELL as f32).floor() as i32;
                        let gz = ((hz as f32 + oz as f32 * 0.5) / SUB_PER_CELL as f32).floor() as i32;
                        let Some(c) = self.get_cell(gx, gz) else {
                            continue;
                        };
                        if c.cell_type == CellType::Empty {
                            continue;
                        }
                        let h = match c.cell_type {
                            CellType::Path => 0.08,
                            CellType::Water | CellType::Lava => -0.35,
                            CellType::Heart => 1.15,
                            CellType::Grass => {
                                let noise = (hx as f32 * 0.55 + self.seed as f32).sin()
                                    * (hz as f32 * 0.55 - self.seed as f32 * 0.5).cos();
                                c.tier as f32 * 1.1 + 0.32 + noise * 0.14
                            }
                            CellType::Empty => 0.0,
                        };
                        sum_h += h;
                        count += 1;
                    }
                }

                let base = if count > 0 {
                    (sum_h / count as f32) - if count < 4 { 0.16 } else { 0.0 }
                } else {
                    0.0
                };
                self.verts
                    .entry((hx, hz))
                    .and_modify(|v| v.base = base)
                    .or_insert(Vert {
                        base,
                        deform: 0.0,
                        scorch: 0.0,
                    });
            }
        }
    }

    pub fn deform_terrain(
        &mut self,
        wx: f32,
        wz: f32,
        radius: f32,
        delta_height: f32,
        scorch_amount: f32,
        elastic: bool,
    ) {
        let min_hx = (wx - radius).floor() as i32;
        let max_hx = (wx + radius).ceil() as i32;
        let min_hz = (wz - radius).floor() as i32;
        let max_hz = (wz + radius).ceil() as i32;
        let r2 = radius * radius;
        let mut crater_verts = Vec::new();

        for hz in min_hz..=max_hz {
            for hx in min_hx..=max_hx {
                let d2 = (hx as f32 - wx).powi(2) + (hz as f32 - wz).powi(2);
                if d2 > r2 || (hx * hx + hz * hz) < 18 {
                    continue;
                }
                let Some(v) = self.verts.get_mut(&(hx, hz)) else {
                    continue;
                };
                let falloff = ((d2.sqrt() / radius) * std::f32::consts::FRAC_PI_2).cos();
                let applied = delta_height * falloff;
                v.deform = (v.deform + applied).clamp(-1.75, 1.5);
                if scorch_amount > 0.0 {
                    v.scorch = (v.scorch + scorch_amount * falloff).min(1.0);
                }
                if elastic && applied < -0.02 {
                    crater_verts.push((hx, hz));
                }
            }
        }

        if elastic && !crater_verts.is_empty() {
            self.active_craters.push(ActiveCrater {
                wx,
                wz,
                radius,
                verts: crater_verts,
                timer: 2.2,
            });
        }
    }

    pub fn update_craters(&mut self, dt: f32, popped_out: &mut Vec<(f32, f32, f32)>) {
        let mut i = self.active_craters.len();
        while i > 0 {
            i -= 1;
            self.active_craters[i].timer -= dt;
            if self.active_craters[i].timer <= 0.0 {
                let cr = self.active_craters.swap_remove(i);
                for (hx, hz) in cr.verts {
                    if let Some(v) = self.verts.get_mut(&(hx, hz)) {
                        v.deform *= 0.12;
                        if v.deform.abs() < 0.05 {
                            v.deform = 0.0;
                        }
                        v.scorch *= 0.7;
                    }
                }
                popped_out.push((cr.wx, cr.wz, cr.radius));
            }
        }
    }

    /// Auto-places spawn portals at every open perimeter road end across the entire valley!
    fn rebuild_portals(&mut self) {
        self.portals.clear();
        let edge_cells: [[(i32, i32); 2]; 4] = [
            [(2, 0), (3, 0)], // North (-Z)
            [(5, 2), (5, 3)], // East (+X)
            [(2, 5), (3, 5)], // South (+Z)
            [(0, 2), (0, 3)], // West (-X)
        ];
        for ch in self.chunks.values() {
            for dir in 0..4u8 {
                let d = DIRS[dir as usize];
                if self.chunks.contains_key(&(ch.cx + d.dx, ch.cz + d.dz)) {
                    continue;
                }
                let has_road_on_edge = edge_cells[dir as usize].iter().any(|&(lx, lz)| {
                    matches!(
                        self.cells.get(&(ch.base_gx + lx, ch.base_gz + lz)),
                        Some(c) if c.cell_type == CellType::Path
                    )
                });
                if !has_road_on_edge {
                    continue;
                }
                let wx = ch.cx as f32 * CHUNK_SIZE + d.dx as f32 * (CHUNK_SIZE * 0.40);
                let wz = ch.cz as f32 * CHUNK_SIZE + d.dz as f32 * (CHUNK_SIZE * 0.40);
                let spawn_x = ch.cx as f32 * CHUNK_SIZE + d.dx as f32 * (CHUNK_SIZE * 0.22);
                let spawn_z = ch.cz as f32 * CHUNK_SIZE + d.dz as f32 * (CHUNK_SIZE * 0.22);
                let wy = self.get_height_at(wx, wz);
                self.portals.push(Portal {
                    cx: ch.cx,
                    cz: ch.cz,
                    dir,
                    wx,
                    wy,
                    wz,
                    spawn_x,
                    spawn_z,
                });
            }
        }
    }

    pub fn validate_tile_placement(
        &self,
        slot: &FrontierSlot,
        template: &ChunkTemplate,
        rot: u8,
    ) -> Result<(), &'static str> {
        if self.chunks.contains_key(&(slot.cx, slot.cz)) {
            return Err("Space already occupied");
        }
        // Interior gap-filler sanctuary pieces have no roads and snap cleanly into any open interior gap!
        if template.exits.is_empty() && template.path.is_empty() {
            let portals_into_slot = self
                .portals
                .iter()
                .filter(|p| {
                    let d = DIRS[p.dir as usize];
                    p.cx + d.dx == slot.cx && p.cz + d.dz == slot.cz
                })
                .count();
            if self.portals.len().saturating_sub(portals_into_slot) < 1 {
                return Err("Cannot seal off the last spawn portal");
            }
            return Ok(());
        }

        let portals_into_slot = self
            .portals
            .iter()
            .filter(|p| {
                let d = DIRS[p.dir as usize];
                p.cx + d.dx == slot.cx && p.cz + d.dz == slot.cz
            })
            .count();

        // Allow ANY rotated road edge of the template (South entry 2 OR any exit edge) to connect
        // cleanly to slot.entry_dir — so pieces can be freely rotated and portals auto-spawn at void edges!
        let mut road_dirs = [false; 4];
        road_dirs[((2 + rot) & 3) as usize] = true;
        for &ex in template.exits {
            road_dirs[((ex + rot) & 3) as usize] = true;
        }
        if !road_dirs[slot.entry_dir as usize] {
            return Err("A road edge must connect to the frontier portal");
        }

        let mut new_open_portals = 0usize;
        for dir in 0..4usize {
            if !road_dirs[dir] || dir == slot.entry_dir as usize {
                continue;
            }
            let d = DIRS[dir];
            let tx = slot.cx + d.dx;
            let tz = slot.cz + d.dz;
            if !self.chunks.contains_key(&(tx, tz)) {
                new_open_portals += 1;
            }
        }

        let remaining = self.portals.len().saturating_sub(portals_into_slot);
        if remaining + new_open_portals < 1 {
            return Err("Cannot seal off the last spawn portal");
        }
        Ok(())
    }

    /// Finds interior dead-end gaps ONLY when the valley has at least 3 active paths
    /// AND a path/portal leads into an enclosed gap surrounded on 3+ sides!
    pub fn get_gap_slots(&self) -> Vec<FrontierSlot> {
        if self.portals.len() < 3 {
            return Vec::new();
        }
        let mut candidates = HashSet::new();
        for &(cx, cz) in self.chunks.keys() {
            for d in &DIRS {
                let ncx = cx + d.dx;
                let ncz = cz + d.dz;
                if !self.chunks.contains_key(&(ncx, ncz)) {
                    candidates.insert((ncx, ncz));
                }
            }
        }
        let mut gaps = Vec::new();
        for (gx, gz) in candidates {
            let mut adj = 0usize;
            let mut entry_dir = 0u8;
            for (dir_idx, d) in DIRS.iter().enumerate() {
                if self.chunks.contains_key(&(gx + d.dx, gz + d.dz)) {
                    adj += 1;
                    entry_dir = dir_idx as u8;
                }
            }
            if adj >= 3 {
                let portals_into = self
                    .portals
                    .iter()
                    .filter(|p| {
                        let d = DIRS[p.dir as usize];
                        p.cx + d.dx == gx && p.cz + d.dz == gz
                    })
                    .count();
                // Must have at least 1 path leading into this enclosed dead-end gap,
                // while leaving at least 1 open portal elsewhere!
                if portals_into >= 1 && self.portals.len().saturating_sub(portals_into) >= 1 {
                    gaps.push(FrontierSlot {
                        cx: gx,
                        cz: gz,
                        entry_dir,
                        wx: gx as f32 * CHUNK_SIZE,
                        wz: gz as f32 * CHUNK_SIZE,
                    });
                }
            }
        }
        gaps
    }

    pub fn generate_gap_choice(&self, rng: &mut Mulberry32) -> Option<DraftChoice> {
        if self.get_gap_slots().is_empty() {
            return None;
        }
        let pick = rng.range_usize(GAP_TEMPLATES.len());
        let biome = match pick {
            0 => BiomeId::Ruins,
            1 => BiomeId::Plains,
            _ => BiomeId::Ocean,
        };
        Some(DraftChoice {
            template_idx: CHUNK_TEMPLATES.len() + pick,
            biome,
            tier_boost: 0,
            is_gap_filler: true,
        })
    }

    pub fn get_valid_rotations(&self, slot: &FrontierSlot, template: &ChunkTemplate) -> Vec<u8> {
        let mut valids = Vec::with_capacity(4);
        for r in 0..4 {
            if self.validate_tile_placement(slot, template, r).is_ok() {
                valids.push(r);
            }
        }
        valids
    }

    pub fn get_frontier_slots(&self) -> Vec<FrontierSlot> {
        let mut slots = Vec::new();
        let mut seen = HashSet::new();
        for p in &self.portals {
            let d = DIRS[p.dir as usize];
            let ncx = p.cx + d.dx;
            let ncz = p.cz + d.dz;
            if self.chunks.contains_key(&(ncx, ncz)) || !seen.insert((ncx, ncz)) {
                continue;
            }
            slots.push(FrontierSlot {
                cx: ncx,
                cz: ncz,
                entry_dir: d.opp,
                wx: ncx as f32 * CHUNK_SIZE,
                wz: ncz as f32 * CHUNK_SIZE,
            });
        }
        slots
    }

    pub fn generate_tile_draft(&self, wave_num: u32, rng: &mut Mulberry32) -> [DraftChoice; 3] {
        let slots = self.get_frontier_slots();
        let max_dist = slots
            .iter()
            .map(|s| s.cx.abs().max(s.cz.abs()))
            .max()
            .unwrap_or(1);

        let mut pool = [0usize, 1, 2, 3, 4, 5];
        let mut pool_len = pool.len();
        let mut choices = [DraftChoice {
            template_idx: 0,
            biome: BiomeId::Plains,
            tier_boost: 0,
            is_gap_filler: false,
        }; 3];

        for ch in &mut choices {
            let pick = rng.range_usize(pool_len);
            let tpl_idx = pool[pick];
            pool_len -= 1;
            pool[pick] = pool[pool_len];

            let biome = self.pick_biome_for_distance(max_dist, rng);
            let spec = biome_spec(biome);
            let tier_boost = spec.tier_bonus + u8::from(wave_num >= 5 && rng.next_f32() < 0.35);
            *ch = DraftChoice {
                template_idx: tpl_idx,
                biome,
                tier_boost,
                is_gap_filler: false,
            };
        }
        choices
    }

    fn pick_biome_for_distance(&self, max_dist: i32, rng: &mut Mulberry32) -> BiomeId {
        let mut non_plains = [BiomeId::Plains; 4];
        let mut count = 0usize;
        for &b in &ALL_BIOMES {
            if b != BiomeId::Plains && biome_spec(b).min_dist <= max_dist {
                non_plains[count] = b;
                count += 1;
            }
        }
        if count > 0 && rng.next_f32() < 0.72 {
            non_plains[rng.range_usize(count)]
        } else {
            BiomeId::Plains
        }
    }

    pub fn recompute_flow_field(&mut self) {
        self.flow.clear();
        let mut queue = VecDeque::new();

        for (&(gx, gz), c) in &self.cells {
            if c.cell_type == CellType::Heart {
                self.flow.insert((gx, gz), FlowSample { dist: 0.0, dx: 0.0, dz: 0.0 });
                queue.push_back((gx, gz));
            }
        }

        const N_DIRS: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
        while let Some((gx, gz)) = queue.pop_front() {
            let cur_dist = self.flow[&(gx, gz)].dist;
            for (dx, dz) in N_DIRS {
                let nx = gx + dx;
                let nz = gz + dz;
                let Some(nc) = self.cells.get(&(nx, nz)) else {
                    continue;
                };
                if nc.cell_type == CellType::Empty {
                    continue;
                }
                let step_cost = match nc.cell_type {
                    CellType::Path | CellType::Heart => 1.0,
                    CellType::Water | CellType::Lava => 18.0,
                    CellType::Grass => 60.0 + nc.tier as f32 * 20.0,
                    CellType::Empty => 999.0,
                };
                let nd = cur_dist + step_cost;
                let update = match self.flow.get(&(nx, nz)) {
                    Some(existing) => nd < existing.dist,
                    None => true,
                };
                if update {
                    self.flow.insert((nx, nz), FlowSample { dist: nd, dx: 0.0, dz: 0.0 });
                    queue.push_back((nx, nz));
                }
            }
        }

        let keys: Vec<(i32, i32)> = self.flow.keys().copied().collect();
        for (gx, gz) in keys {
            let cur_dist = self.flow[&(gx, gz)].dist;
            let mut best_d = cur_dist;
            let mut best_dx = 0.0_f32;
            let mut best_dz = 0.0_f32;
            for (dx, dz) in N_DIRS {
                if let Some(nf) = self.flow.get(&(gx + dx, gz + dz)) {
                    if nf.dist < best_d {
                        best_d = nf.dist;
                        best_dx = dx as f32;
                        best_dz = dz as f32;
                    }
                }
            }
            let len = best_dx.hypot(best_dz).max(1.0);
            if let Some(f) = self.flow.get_mut(&(gx, gz)) {
                f.dx = best_dx / len;
                f.dz = best_dz / len;
            }
        }
    }

    pub fn sample_flow(&self, wx: f32, wz: f32) -> FlowSample {
        let (gx, gz) = Self::world_to_cell(wx, wz);
        if let Some(&f) = self.flow.get(&(gx, gz)) {
            return f;
        }
        let len = wx.hypot(wz).max(1.0);
        FlowSample {
            dist: len,
            dx: -wx / len,
            dz: -wz / len,
        }
    }
}
