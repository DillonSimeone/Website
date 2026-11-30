//! Smooth heightfield terrain + tapered jagged floating-island cliffs (ported from legacy/js/world.js).

use bytemuck::{Pod, Zeroable};
use tower_of_babel::world::{
    biome_spec, BiomeId, CellType, World, CHUNK_SEGS, CHUNK_SIZE, SUB_PER_CELL,
};

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct TerrainVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub color: [f32; 3],
}

fn biome_palette(id: BiomeId) -> ([f32; 3], [f32; 3], [f32; 3], [f32; 3], [f32; 3], [f32; 3]) {
    match id {
        BiomeId::Plains => (
            [0.24, 0.48, 0.16],
            [0.46, 0.64, 0.22],
            [0.64, 0.56, 0.44],
            [0.29, 0.44, 0.17],
            [0.43, 0.29, 0.18],
            [0.24, 0.20, 0.19],
        ),
        BiomeId::Mountains => (
            [0.27, 0.42, 0.24],
            [0.68, 0.70, 0.67],
            [0.54, 0.52, 0.49],
            [0.36, 0.40, 0.33],
            [0.36, 0.33, 0.30],
            [0.22, 0.21, 0.23],
        ),
        BiomeId::Ocean => (
            [0.22, 0.52, 0.28],
            [0.42, 0.66, 0.34],
            [0.76, 0.68, 0.52],
            [0.29, 0.48, 0.29],
            [0.49, 0.40, 0.29],
            [0.21, 0.27, 0.30],
        ),
        BiomeId::Lava => (
            [0.24, 0.19, 0.20],
            [0.38, 0.24, 0.20],
            [0.32, 0.27, 0.29],
            [0.25, 0.16, 0.14],
            [0.20, 0.13, 0.12],
            [0.11, 0.09, 0.10],
        ),
        BiomeId::Ruins => (
            [0.28, 0.46, 0.30],
            [0.58, 0.62, 0.48],
            [0.70, 0.66, 0.58],
            [0.36, 0.45, 0.32],
            [0.41, 0.38, 0.33],
            [0.27, 0.26, 0.24],
        ),
    }
}

fn lerp3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

fn tri_normal(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 3] {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * v[2] - u[2] * v[1];
    let ny = u[2] * v[0] - u[0] * v[2];
    let nz = u[0] * v[1] - u[1] * v[0];
    let len = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
    [nx / len, ny / len, nz / len]
}

fn srgb3(c: [f32; 3]) -> [f32; 3] {
    [c[0].powf(2.2), c[1].powf(2.2), c[2].powf(2.2)]
}

fn push_tri(
    out: &mut Vec<TerrainVertex>,
    pa: [f32; 3],
    ca: [f32; 3],
    pb: [f32; 3],
    cb: [f32; 3],
    pc: [f32; 3],
    cc: [f32; 3],
) {
    let n = tri_normal(pa, pb, pc);
    out.push(TerrainVertex { pos: pa, normal: n, color: srgb3(ca) });
    out.push(TerrainVertex { pos: pb, normal: n, color: srgb3(cb) });
    out.push(TerrainVertex { pos: pc, normal: n, color: srgb3(cc) });
}

pub fn build_world_terrain_mesh(world: &World, skip_chunks: &[(i32, i32)], out: &mut Vec<TerrainVertex>) {
    out.clear();
    let half = CHUNK_SIZE * 0.5;
    let step = CHUNK_SIZE / CHUNK_SEGS as f32;
    let under_col = [0.125, 0.106, 0.11];

    for ch in world.chunks.values() {
        if skip_chunks.iter().any(|&(sx, sz)| sx == ch.cx && sz == ch.cz) {
            continue;
        }
        let _ = biome_spec(ch.biome);
        let (grass_low, grass_high, _path_col, lip_col, dirt_col, rock_col) = biome_palette(ch.biome);
        let h_start_x = ch.base_gx * SUB_PER_CELL;
        let h_start_z = ch.base_gz * SUB_PER_CELL;
        let ox = ch.cx as f32 * CHUNK_SIZE;
        let oz = ch.cz as f32 * CHUNK_SIZE;

        let sample_vert = |dx: i32, dz: i32| -> ([f32; 3], [f32; 3]) {
            let hx = h_start_x + dx;
            let hz = h_start_z + dz;
            let v = world.get_vert(hx, hz);
            let (h, deform, scorch) = v.map_or((0.0, 0.0, 0.0), |v| (v.base + v.deform, v.deform, v.scorch));

            // Smoothly blend biome & cell colors across neighboring cells (seamless across chunk borders!)
            let gxf = hx as f32 / SUB_PER_CELL as f32;
            let gzf = hz as f32 / SUB_PER_CELL as f32;
            let gx0 = gxf.floor() as i32;
            let gz0 = gzf.floor() as i32;
            let mut acc = [0.0_f32; 3];
            let mut weight = 0.0_f32;
            for oz_c in -1..=0 {
                for ox_c in -1..=0 {
                    if let Some(cell) = world.get_cell(gx0 + ox_c, gz0 + oz_c) {
                        let (gl, gh, pc, _, _, _) = biome_palette(cell.biome);
                        let cell_col = match cell.cell_type {
                            CellType::Path => {
                                let cob = if ((hx + hz) & 1) != 0 { 0.03 } else { -0.025 };
                                [pc[0] + cob, pc[1] + cob, pc[2] + cob]
                            }
                            CellType::Heart => [0.62, 0.58, 0.52],
                            CellType::Water => [0.24, 0.36, 0.34],
                            CellType::Lava => [0.24, 0.14, 0.12],
                            _ => {
                                let tn = (h / 4.2).clamp(0.0, 1.0);
                                lerp3(gl, gh, tn)
                            }
                        };
                        acc[0] += cell_col[0];
                        acc[1] += cell_col[1];
                        acc[2] += cell_col[2];
                        weight += 1.0;
                    }
                }
            }
            let mut c = if weight > 0.0 {
                [acc[0] / weight, acc[1] / weight, acc[2] / weight]
            } else {
                lerp3(grass_low, grass_high, (h / 4.2).clamp(0.0, 1.0))
            };
            if deform < -0.08 {
                c = lerp3(c, [0.27, 0.19, 0.13], (-deform * 0.85).min(1.0) * 0.72);
            }
            if scorch > 0.02 {
                c = lerp3(c, [0.13, 0.10, 0.09], scorch.min(0.75));
            }
            ([ox - half + dx as f32 * step, h, oz - half + dz as f32 * step], c)
        };

        for dz in 0..CHUNK_SEGS {
            for dx in 0..CHUNK_SEGS {
                let (p00, c00) = sample_vert(dx, dz);
                let (p10, c10) = sample_vert(dx + 1, dz);
                let (p01, c01) = sample_vert(dx, dz + 1);
                let (p11, c11) = sample_vert(dx + 1, dz + 1);
                push_tri(out, p00, c00, p01, c01, p10, c10);
                push_tri(out, p10, c10, p01, c01, p11, c11);
            }
        }

        // Tapered floating-island cliff walls on exposed chunk edges
        let bottom_y = |hx: i32, hz: i32| -> f32 {
            let fhx = hx as f32;
            let fhz = hz as f32;
            -4.8 + (fhx * 0.7 + fhz * 0.6).sin() * 0.65 + (fhx * 0.35 - fhz * 0.9).cos() * 0.45
        };

        let edges = [
            (world.chunks.contains_key(&(ch.cx, ch.cz - 1)), 0u8, 0.0_f32, 1.0_f32),
            (world.chunks.contains_key(&(ch.cx, ch.cz + 1)), 1u8, 0.0_f32, -1.0_f32),
            (world.chunks.contains_key(&(ch.cx - 1, ch.cz)), 2u8, 1.0_f32, 0.0_f32),
            (world.chunks.contains_key(&(ch.cx + 1, ch.cz)), 3u8, -1.0_f32, 0.0_f32),
        ];

        // Compute world-consistent inward cliff taper for any world height-vertex (hx, hz)
        // so adjacent chunks sharing an exposed cliff wall NEVER split apart!
        let cliff_bot_pos = |wx: f32, wz: f32, hx: i32, hz: i32, in_x: f32, in_z: f32| -> [f32; 3] {
            let y_bot = bottom_y(hx, hz);
            // Taper inward purely along exposed edge normal (shared seamlessly across chunk seams)
            [wx + in_x * 0.78, y_bot, wz + in_z * 0.78]
        };

        for (has_neighbor, edge, in_x, in_z) in edges {
            if has_neighbor {
                continue;
            }
            for i in 0..CHUNK_SEGS {
                let edge_pt = |idx: i32| -> (f32, f32, f32, i32, i32) {
                    let (dx, dz) = match edge {
                        0 => (idx, 0),
                        1 => (CHUNK_SEGS - idx, CHUNK_SEGS),
                        2 => (0, CHUNK_SEGS - idx),
                        _ => (CHUNK_SEGS, idx),
                    };
                    let wx = ox - half + dx as f32 * step;
                    let wz = oz - half + dz as f32 * step;
                    let hx = h_start_x + dx;
                    let hz = h_start_z + dz;
                    let y = world.get_vert(hx, hz).map_or(0.0, |v| v.base + v.deform);
                    (wx, y, wz, hx, hz)
                };

                let (awx, ay, awz, ahx, ahz) = edge_pt(i);
                let (bwx, by, bwz, bhx, bhz) = edge_pt(i + 1);
                let ay_mid = ay - 1.25;
                let by_mid = by - 1.25;

                let pa_top = [awx, ay, awz];
                let pb_top = [bwx, by, bwz];
                let pa_mid = [awx, ay_mid, awz];
                let pb_mid = [bwx, by_mid, bwz];
                let pa_bot = cliff_bot_pos(awx, awz, ahx, ahz, in_x, in_z);
                let pb_bot = cliff_bot_pos(bwx, bwz, bhx, bhz, in_x, in_z);
                let p_under = [ox, -6.4, oz];

                push_tri(out, pa_top, lip_col, pb_top, lip_col, pa_mid, dirt_col);
                push_tri(out, pb_top, lip_col, pb_mid, dirt_col, pa_mid, dirt_col);
                push_tri(out, pa_mid, dirt_col, pb_mid, dirt_col, pa_bot, rock_col);
                push_tri(out, pb_mid, dirt_col, pb_bot, rock_col, pa_bot, rock_col);
                push_tri(out, pa_bot, rock_col, pb_bot, rock_col, p_under, under_col);
            }
        }
    }
}
