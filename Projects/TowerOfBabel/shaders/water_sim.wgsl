// 2D Shallow-Water Compute Simulation & Cliff Waterfall Detection
// Bindings (@group(0)):
//   0: SimParams (uniform)
//   1: world_cells (storage, read)
//   2: water_in (storage, read)
//   3: water_out (storage, read_write)

struct SimParams {
    dt: f32,
    time: f32,
    wind_dir_x: f32,
    wind_dir_z: f32,
    wind_speed: f32,
    heart_x: f32,
    heart_z: f32,
    grid_dim: u32,
    grid_origin: i32,
    hash_dim: u32,
    max_books: u32,
    tower_count: u32,
    max_projectiles: u32,
    max_pages: u32,
    frame_seed: u32,
    active_combat: u32,
};

struct WorldCellGpu {
    height: f32,
    flow_dx: f32,
    flow_dz: f32,
    flow_dist: f32,
    cell_type: u32, // 0=Empty, 1=Grass, 2=Path, 3=Water, 4=Heart, 5=Lava
    spring_rate: f32,
    deform: f32,
    pad: f32,
};

struct WaterCellGpu {
    depth: f32,
    vx: f32,
    vz: f32,
    waterfall: f32,
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read> world_cells: array<WorldCellGpu>;
@group(0) @binding(2) var<storage, read> water_in: array<WaterCellGpu>;
@group(0) @binding(3) var<storage, read_write> water_out: array<WaterCellGpu>;

fn in_bounds(ix: i32, iz: i32, dim: i32) -> bool {
    return ix >= 0 && ix < dim && iz >= 0 && iz < dim;
}

fn cell_index(ix: i32, iz: i32, dim: i32) -> u32 {
    return u32(iz) * u32(dim) + u32(ix);
}

// Computes exact mass-conserving outflows from cell (ix, iz) to its 4 cardinal neighbors:
// returns vec4(out_pos_x, out_neg_x, out_pos_z, out_neg_z).
fn compute_outflow(ix: i32, iz: i32, dim: i32, flow_rate: f32) -> vec4<f32> {
    if (!in_bounds(ix, iz, dim)) {
        return vec4<f32>(0.0);
    }
    let idx = cell_index(ix, iz, dim);
    let wc = world_cells[idx];
    if (wc.cell_type == 0u) {
        return vec4<f32>(0.0);
    }
    let depth = water_in[idx].depth;
    // Keep shallow puddles on land. Only the excess can run downhill.
    let mobile=max(0.0,depth-0.045);
    if (mobile <= 0.0) {
        return vec4<f32>(0.0);
    }
    let head = wc.height + depth;

    var d_px = 0.0;
    var d_nx = 0.0;
    var d_pz = 0.0;
    var d_nz = 0.0;

    // +X
    if (in_bounds(ix + 1, iz, dim)) {
        let ni = cell_index(ix + 1, iz, dim);
        let nwc = world_cells[ni];
        if (nwc.cell_type != 0u) {
            d_px = max(head - (nwc.height + water_in[ni].depth), 0.0);
        } else {
            d_px = depth * 1.4;
        }
    } else {
        d_px = depth * 1.4;
    }

    // -X
    if (in_bounds(ix - 1, iz, dim)) {
        let ni = cell_index(ix - 1, iz, dim);
        let nwc = world_cells[ni];
        if (nwc.cell_type != 0u) {
            d_nx = max(head - (nwc.height + water_in[ni].depth), 0.0);
        } else {
            d_nx = depth * 1.4;
        }
    } else {
        d_nx = depth * 1.4;
    }

    // +Z
    if (in_bounds(ix, iz + 1, dim)) {
        let ni = cell_index(ix, iz + 1, dim);
        let nwc = world_cells[ni];
        if (nwc.cell_type != 0u) {
            d_pz = max(head - (nwc.height + water_in[ni].depth), 0.0);
        } else {
            d_pz = depth * 1.4;
        }
    } else {
        d_pz = depth * 1.4;
    }

    // -Z
    if (in_bounds(ix, iz - 1, dim)) {
        let ni = cell_index(ix, iz - 1, dim);
        let nwc = world_cells[ni];
        if (nwc.cell_type != 0u) {
            d_nz = max(head - (nwc.height + water_in[ni].depth), 0.0);
        } else {
            d_nz = depth * 1.4;
        }
    } else {
        d_nz = depth * 1.4;
    }

    let sum_diff = d_px + d_nx + d_pz + d_nz;
    if (sum_diff <= 0.001) {
        return vec4<f32>(0.0);
    }
    let scale = min(mobile * 0.5, sum_diff * flow_rate) / sum_diff;
    return vec4<f32>(d_px, d_nx, d_pz, d_nz) * scale;
}

fn is_empty_neighbor(ix: i32, iz: i32, dim: i32) -> bool {
    if (!in_bounds(ix, iz, dim)) {
        return true;
    }
    return world_cells[cell_index(ix, iz, dim)].cell_type == 0u;
}

@compute @workgroup_size(8, 8, 1)
fn step_water(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dim = i32(params.grid_dim);
    let ix = i32(gid.x);
    let iz = i32(gid.y);
    if (!in_bounds(ix, iz, dim)) {
        return;
    }

    let idx = cell_index(ix, iz, dim);
    let wc = world_cells[idx];
    if (wc.cell_type == 0u) {
        water_out[idx] = WaterCellGpu(0.0, 0.0, 0.0, 0.0);
        return;
    }

    let dt = clamp(params.dt, 0.0, 0.10);
    let flow_rate = min(dt * 2.35, 0.20);

    let self_in = water_in[idx];
    let self_out = compute_outflow(ix, iz, dim, flow_rate);
    let total_out = self_out.x + self_out.y + self_out.z + self_out.w;

    // Gather inflows from the 4 orthogonal neighbors (exact conservation, zero atomics)
    let in_from_px = compute_outflow(ix + 1, iz, dim, flow_rate).y; // neighbor's -X outflow
    let in_from_nx = compute_outflow(ix - 1, iz, dim, flow_rate).x; // neighbor's +X outflow
    let in_from_pz = compute_outflow(ix, iz + 1, dim, flow_rate).w; // neighbor's -Z outflow
    let in_from_nz = compute_outflow(ix, iz - 1, dim, flow_rate).z; // neighbor's +Z outflow
    let total_in = in_from_px + in_from_nx + in_from_pz + in_from_nz;

    var next_depth = self_in.depth - total_out + total_in;

    // Spring emission (Ocean & Cascade Spring chunks)
    if (wc.spring_rate > 0.0) {
        next_depth += min(max(0.0,0.95-next_depth),wc.spring_rate * dt);
    }

    // Gentle evaporation on dry land; permanent Water basins gently maintain pool floor
    if (wc.cell_type == 3u) {
        if (next_depth < 0.28) {
            next_depth = min(0.28, next_depth + 0.08 * dt);
        }
    } else {
        next_depth = max(0.0, next_depth - 0.009 * dt);
    }

    next_depth = clamp(next_depth, 0.0, 1.8);

    // Net velocity flux
    let fx = (self_out.x + in_from_nx - self_out.y - in_from_px) * (0.23/max(dt,0.001));
    let fz = (self_out.z + in_from_nz - self_out.w - in_from_pz) * (0.23/max(dt,0.001));
    let blend = clamp(dt * 6.0, 0.0, 0.45);
    var vx = mix(self_in.vx, fx, blend);
    var vz = mix(self_in.vz, fz, blend);

    // Cliff waterfall detection: water flowing off a cell_type == 0u cliff edge
    var waterfall = 0.0;
    let cliff_edge =
        (is_empty_neighbor(ix + 1, iz, dim) && self_out.x > dt*0.025) ||
        (is_empty_neighbor(ix - 1, iz, dim) && self_out.y > dt*0.025) ||
        (is_empty_neighbor(ix, iz + 1, dim) && self_out.z > dt*0.025) ||
        (is_empty_neighbor(ix, iz - 1, dim) && self_out.w > dt*0.025);

    if (cliff_edge && next_depth > 0.04) {
        waterfall = 1.0;
    }

    if (next_depth < 0.005) {
        next_depth = 0.0;
        vx = 0.0;
        vz = 0.0;
        waterfall = 0.0;
    }

    water_out[idx] = WaterCellGpu(next_depth, vx, vz, waterfall);
}

@compute @workgroup_size(8, 8, 1)
fn copy_back(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dim = i32(params.grid_dim);
    let ix = i32(gid.x);
    let iz = i32(gid.y);
    if (!in_bounds(ix, iz, dim)) {
        return;
    }
    let idx = cell_index(ix, iz, dim);
    water_out[idx] = water_in[idx];
}
