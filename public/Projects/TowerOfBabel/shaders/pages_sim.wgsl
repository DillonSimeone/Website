// Loose Parchment Pages Compute Simulation
// Bindings (@group(0)):
//   0: SimParams (uniform)
//   1: world_cells (storage, read)
//   2: pages (storage, read_write)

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

struct GpuPage {
    pos_scale: vec4<f32>, // x, y, z, scale (0 = dead)
    vel_life: vec4<f32>,  // vx, vy, vz, life
    rot_meta: vec4<f32>,  // rx, ry, rz, species_variant
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read> world_cells: array<WorldCellGpu>;
@group(0) @binding(2) var<storage, read_write> pages: array<GpuPage>;

fn sample_cell(ix: i32, iz: i32) -> WorldCellGpu {
    let dim = i32(params.grid_dim);
    if (ix < 0 || ix >= dim || iz < 0 || iz >= dim) {
        return WorldCellGpu(0.0, 0.0, 0.0, 0.0, 0u, 0.0, 0.0, 0.0);
    }
    return world_cells[u32(iz) * params.grid_dim + u32(ix)];
}

struct GroundSample {
    on_island: bool,
    height: f32,
};

fn sample_ground(wx: f32, wz: f32) -> GroundSample {
    let fx = wx - f32(params.grid_origin);
    let fz = wz - f32(params.grid_origin);
    let ix0 = i32(floor(fx));
    let iz0 = i32(floor(fz));
    let c00 = sample_cell(ix0, iz0);
    if (c00.cell_type == 0u) {
        return GroundSample(false, -20.0);
    }
    let h00 = c00.height;
    let c10 = sample_cell(ix0 + 1, iz0);
    let c01 = sample_cell(ix0, iz0 + 1);
    let c11 = sample_cell(ix0 + 1, iz0 + 1);
    let h10 = select(h00, c10.height, c10.cell_type != 0u);
    let h01 = select(h00, c01.height, c01.cell_type != 0u);
    let h11 = select(h00, c11.height, c11.cell_type != 0u);
    let tx = fx - floor(fx);
    let tz = fz - floor(fz);
    let h = mix(mix(h00, h10, tx), mix(h01, h11, tx), tz);
    return GroundSample(true, h);
}

@compute @workgroup_size(64, 1, 1)
fn step_pages(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    if (idx >= params.max_pages) {
        return;
    }

    var p = pages[idx];
    if (p.pos_scale.w <= 0.0 || p.vel_life.w <= 0.0) {
        if (p.pos_scale.w > 0.0) {
            p.pos_scale.w = 0.0;
            p.vel_life.w = 0.0;
            pages[idx] = p;
        }
        return;
    }

    let dt = clamp(params.dt, 0.001, 0.05);
    // Keep vel_life.w as an age/scatter timer (>= 1.0) so pages stay on the ground forever
    // until harvested by a Bookbinder Press, consumed by a monster, or falling off the island.
    p.vel_life.w = max(p.vel_life.w - dt, 1.0);

    let seed = f32(idx) * 1.731 + p.rot_meta.w * 7.13;
    let wdir = vec2<f32>(params.wind_dir_x, params.wind_dir_z);
    let proj = p.pos_scale.x * wdir.x + p.pos_scale.z * wdir.y;
    let gust = 0.72
        + 0.38 * sin(proj * 0.14 - params.time * 2.1)
        + 0.18 * cos(p.pos_scale.x * 0.09 - p.pos_scale.z * 0.11 + params.time * 1.3);
    let wspd = params.wind_speed * max(gust, 0.25);
    let wind_vx = wdir.x * wspd;
    let wind_vz = wdir.y * wspd;

    let g_pre = sample_ground(p.pos_scale.x, p.pos_scale.z);
    let is_airborne = (!g_pre.on_island) || (p.pos_scale.y > g_pre.height + 0.06);

    if (is_airborne) {
        // Gravity + light paper aerodynamic flutter lift
        let flutter_lift = sin(params.time * 6.5 + seed) * 1.85 + 1.35;
        p.vel_life.y += (-5.8 + flutter_lift) * dt;
        p.vel_life.y = clamp(p.vel_life.y, -4.5, 6.5);

        // Wind advection + swirling horizontal paper drift + air drag
        let swirl_x = sin(params.time * 3.7 + seed) * 1.1;
        let swirl_z = cos(params.time * 4.1 + seed * 1.3) * 1.1;
        p.vel_life.x += (wind_vx * 1.35 + swirl_x - p.vel_life.x * 1.45) * dt;
        p.vel_life.z += (wind_vz * 1.35 + swirl_z - p.vel_life.z * 1.45) * dt;

        // 3D aerodynamic tumble while airborne
        p.rot_meta.x += (sin(params.time * 4.3 + seed) * 2.6 + p.vel_life.z * 0.45) * dt;
        p.rot_meta.y += (cos(params.time * 3.1 + seed) * 2.2 + 0.85) * dt;
        p.rot_meta.z += (sin(params.time * 5.0 + seed * 0.7) * 2.4 - p.vel_life.x * 0.45) * dt;
    }

    p.pos_scale.x += p.vel_life.x * dt;
    p.pos_scale.y += p.vel_life.y * dt;
    p.pos_scale.z += p.vel_life.z * dt;

    // Terrain grounding & gust skittering
    let g_post = sample_ground(p.pos_scale.x, p.pos_scale.z);
    if (g_post.on_island && p.pos_scale.y <= g_post.height + 0.045) {
        p.pos_scale.y = g_post.height + 0.045;
        if (p.vel_life.y < 0.0) {
            p.vel_life.y = 0.0;
        }
        let damp = exp(-6.5 * dt);
        let gust_push = max(0.0, wspd - 1.55);
        p.vel_life.x = p.vel_life.x * damp + wind_vx * gust_push * 0.45 * dt;
        p.vel_life.z = p.vel_life.z * damp + wind_vz * gust_push * 0.45 * dt;

        // Occasional strong gust lifts grounded page slightly
        if (gust_push > 0.65 && sin(params.time * 5.0 + seed * 2.3) > 0.92) {
            p.vel_life.y = 1.4 + gust_push * 0.5;
        }

        // Flatten pitch/roll gently onto ground while keeping yaw
        let rot_damp = exp(-7.5 * dt);
        p.rot_meta.x *= rot_damp;
        p.rot_meta.z *= rot_damp;
    }

    // Cliff abyss falloff kill
    if (p.pos_scale.y < -18.0) {
        p.pos_scale.w = 0.0;
        p.vel_life.w = 0.0;
    }

    pages[idx] = p;
}
