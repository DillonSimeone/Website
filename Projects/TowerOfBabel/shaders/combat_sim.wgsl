// GPU-Compute Combat Simulation: Towers (`step_towers`) & Projectiles (`step_projectiles`)
// Each stage uses <= 7 storage buffers (within wgpu default max_storage_buffers_per_shader_stage = 8).
// Matches src/gpu/types.rs #[repr(C)] structs byte-for-byte. No vec3 in storage/uniform structs.

const GRID_DIM: u32 = 256u;
const GRID_ORIGIN: i32 = -128;

const HASH_DIM: u32 = 128u;
const HASH_CELL_SIZE: f32 = 2.0;


const HP_FIXED_SCALE: f32 = 100.0;
const PROJ_GRAVITY: f32 = 14.0;

// Book bitflags in GpuBook.color_flags.y
const BOOK_FLAG_ALIVE: u32 = 1u << 0u;
const BOOK_FLAG_FLYING: u32 = 1u << 1u;
const BOOK_FLAG_AIRBORNE: u32 = 1u << 2u;
const BOOK_FLAG_FALLING: u32 = 1u << 3u;

// Story modifier bitflags in GpuTower.flags.z and GpuProjectile.meta.z
const STORY_FLAG_ANTI_AIR: u32 = 1u << 0u;
const STORY_FLAG_IGNITE: u32 = 1u << 1u;
const STORY_FLAG_GLUE: u32 = 1u << 2u;
const STORY_FLAG_WATER: u32 = 1u << 3u;
const STORY_FLAG_EXPLODE: u32 = 1u << 4u;

// Projectile kinds in GpuProjectile.meta.x
const PROJ_KIND_DEAD: u32 = 0u;
const PROJ_KIND_DART: u32 = 1u;
const PROJ_KIND_WATER: u32 = 2u;
const PROJ_KIND_GLUE: u32 = 3u;
// Internal same-frame pulses emitted by step_towers and resolved immediately in step_projectiles:
const PROJ_KIND_SHOVE_PULSE: u32 = 4u;
const PROJ_KIND_BEAM_PULSE: u32 = 5u;
const PROJ_KIND_EXPLODE_PULSE: u32 = 6u;
const PROJ_KIND_SHOCKWAVE: u32 = 7u;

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
    cell_type: u32,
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

struct GpuBook {
    pos_yaw: vec4<f32>,      // x, y, z, yaw
    vel_phase: vec4<f32>,    // vx, vy, vz, phase
    scale_mass: vec4<f32>,   // sx, sy, sz, mass
    rot_status: vec4<f32>,   // pitch, roll, burn_timer, glue_timer
    wet_flash_hp: vec4<f32>, // wet_timer, hit_flash, max_hp, base_speed
    color_flags: vec4<u32>,  // color_hex, flags, (heart_dmg << 16) | reward, (eaten_pages << 8) | species_id
};

struct GpuTower {
    pos_range: vec4<f32>, // wx, wy, wz, range
    stats: vec4<f32>,     // damage, fire_rate, knockback, cooldown
    ammo_aim: vec4<f32>,  // ammo, max_ammo, aim_yaw, aoe_radius
    flags: vec4<u32>,     // tower_type, target_mode, story_flags, extra_shots
};

struct GpuProjectile {
    pos_life: vec4<f32>, // x, y, z, life
    vel_dmg: vec4<f32>,  // vx, vy, vz, damage
    proj_meta: vec4<u32>, // kind, target_idx, story_flags, kb_x100
};

fn hash_coords(wx: f32, wz: f32, grid_origin: i32, hash_dim: u32) -> vec2<i32> {
    let origin = f32(grid_origin);
    let hdim = i32(hash_dim);
    let hx = clamp(i32(floor((wx - origin) / HASH_CELL_SIZE)), 0, hdim - 1);
    let hz = clamp(i32(floor((wz - origin) / HASH_CELL_SIZE)), 0, hdim - 1);
    return vec2<i32>(hx, hz);
}

// === STAGE: STEP_TOWERS ===
@group(0) @binding(0) var<uniform> sim: SimParams;
@group(0) @binding(1) var<storage, read_write> towers: array<GpuTower>;
@group(0) @binding(2) var<storage, read_write> projectiles: array<GpuProjectile>;
@group(0) @binding(3) var<storage, read_write> proj_cursor: atomic<u32>;
@group(0) @binding(4) var<storage, read> books: array<GpuBook>;
@group(0) @binding(5) var<storage, read_write> book_hp: array<atomic<i32>>;
@group(0) @binding(6) var<storage, read> hash_counts: array<u32>;
@group(0) @binding(7) var<storage, read> hash_bins: array<u32>;

fn alloc_proj_slot() -> u32 {
    // Slots 2560..4096 are reserved for Glue Vat persistent Paintbrush Drones (3 per tower).
    let max_p = min(max(sim.max_projectiles, 1u), 2560u);
    var slot = atomicAdd(&proj_cursor, 1u) % max_p;
    for (var p: u32 = 0u; p < 8u; p = p + 1u) {
        if (projectiles[slot].proj_meta.x == PROJ_KIND_DEAD) {
            return slot;
        }
        slot = atomicAdd(&proj_cursor, 1u) % max_p;
    }
    return slot;
}

fn count_neighbors(wx: f32, wz: f32) -> u32 {
    let hc = hash_coords(wx, wz, sim.grid_origin, sim.hash_dim);
    let hdim = i32(sim.hash_dim);
    var n: u32 = 0u;
    for (var oz: i32 = -1; oz <= 1; oz = oz + 1) {
        let hz = hc.y + oz;
        if (hz < 0 || hz >= hdim) {
            continue;
        }
        for (var ox: i32 = -1; ox <= 1; ox = ox + 1) {
            let hx = hc.x + ox;
            if (hx < 0 || hx >= hdim) {
                continue;
            }
            let cell = u32(hz) * sim.hash_dim + u32(hx);
            // A weighted density stencil keeps clump targeting linear in swarm size.
            let weight=select(1u,4u,ox==0 && oz==0);
            n += hash_counts[cell]*weight;
        }
    }
    return n;
}

@compute @workgroup_size(64)
fn step_towers(@builtin(global_invocation_id) gid: vec3<u32>) {
    let tid = gid.x;
    if (tid >= sim.tower_count) {
        return;
    }

    var t = towers[tid];
    t.ammo_aim.x = min(t.ammo_aim.x, t.ammo_aim.y);
    let t_type = t.flags.x;
    // Press damage belongs exclusively to the returning needle. Relays supply reload speed.
    if (t_type == 2u || t_type >= 6u) {
        return;
    }

    let dt = clamp(sim.dt, 0.0, 0.05);
    let relay=(t.flags.z & 32u)!=0u;
    let empty=t.ammo_aim.x<0.05;
    t.stats.w=max(0.0,t.stats.w-dt*select(1.0,1.35,relay && empty));
    if (t_type==0u) {
        t.ammo_aim.z=fract(t.ammo_aim.z+dt*(0.28+min(1.0,t.stats.w*t.stats.y)*1.35));
    }
    if (t_type==4u) { t.ammo_aim.z=max(0.0,t.ammo_aim.z-dt*3.0); }
    if(empty && t.stats.w<=0.0){t.ammo_aim.x=t.ammo_aim.y;}

    if (sim.active_combat == 0u) {
        towers[tid] = t;
        return;
    }

    // No retargeting work until this tower can fire again.
    if (t.stats.w>0.0) { towers[tid]=t; return; }
    let wx = t.pos_range.x;
    let wy = t.pos_range.y;
    let wz = t.pos_range.z;
    let range = max(t.pos_range.w, 0.5);
    let r2 = range * range;
    let target_mode = t.flags.y;
    let story_flags = t.flags.z;
    let anti_air = (story_flags & STORY_FLAG_ANTI_AIR) != 0u;
    let extra_shots = t.flags.w & 255u;

    var best_idx = array<u32, 4>(0u, 0u, 0u, 0u);
    var best_score = array<f32, 4>(-1e30, -1e30, -1e30, -1e30);
    var found_count: u32 = 0u;

    let hc = hash_coords(wx, wz, sim.grid_origin, sim.hash_dim);
    let hdim = i32(sim.hash_dim);
    let h_rad = i32(ceil(range / HASH_CELL_SIZE));
    let min_hx = max(hc.x - h_rad, 0);
    let max_hx = min(hc.x + h_rad, hdim - 1);
    let min_hz = max(hc.y - h_rad, 0);
    let max_hz = min(hc.y + h_rad, hdim - 1);

    for (var hz: i32 = min_hz; hz <= max_hz; hz = hz + 1) {
        for (var hx: i32 = min_hx; hx <= max_hx; hx = hx + 1) {
            let cell = u32(hz) * sim.hash_dim + u32(hx);
            let cnt = hash_counts[cell];
            for (var k: u32 = 0u; k < cnt; k = k + 1u) {
                let bid = hash_bins[hash_counts[cell + 16384u] + k];
                if (bid >= sim.max_books) {
                    continue;
                }
                let b = books[bid];
                let bflags = b.color_flags.y;
                if ((bflags & BOOK_FLAG_ALIVE) == 0u || (bflags & BOOK_FLAG_FALLING) != 0u) {
                    continue;
                }
                if ((bflags & BOOK_FLAG_FLYING) != 0u && !anti_air) {
                    continue;
                }
                let hp_fp = atomicLoad(&book_hp[bid]);
                if (hp_fp <= 0) {
                    continue;
                }
                let dx = b.pos_yaw.x - wx;
                let dz = b.pos_yaw.z - wz;
                let d2 = dx * dx + dz * dz;
                if (d2 > r2) {
                    continue;
                }

                let heart_dist = length(vec2<f32>(b.pos_yaw.x - sim.heart_x, b.pos_yaw.z - sim.heart_z));
                var score = -heart_dist;
                if (target_mode == 1u) {
                    // Strongest
                    score = f32(hp_fp) * 0.1 - heart_dist;
                } else if (target_mode == 2u) {
                    // Closest
                    score = -d2;
                } else if (target_mode == 3u) {
                    // Clumped
                    let nbrs = count_neighbors(b.pos_yaw.x, b.pos_yaw.z);
                    score = f32(nbrs) * 10.0 - heart_dist;
                }

                // Insert into sorted top-4
                if (score > best_score[3]) {
                    var pos: u32 = 3u;
                    while (pos > 0u && score > best_score[pos - 1u]) {
                        best_score[pos] = best_score[pos - 1u];
                        best_idx[pos] = best_idx[pos - 1u];
                        pos = pos - 1u;
                    }
                    best_score[pos] = score;
                    best_idx[pos] = bid;
                    found_count = min(found_count + 1u, 4u);
                }
            }
        }
    }

    if (found_count == 0u) {
        towers[tid] = t;
        return;
    }

    let primary_id = best_idx[0];
    let primary = books[primary_id];
    if(t_type!=0u && t_type!=4u){ t.ammo_aim.z = atan2(primary.pos_yaw.x - wx, primary.pos_yaw.z - wz); }

    // Wait on cooldown / magazine reload pause
    let damage = max(0.0, t.stats.x);
    let fire_rate = max(0.18, t.stats.y);
    let knockback = max(0.0, t.stats.z);
    let kb_x100 = u32(round(knockback * 100.0));

    // Type 4: Brass Lamp (continuous beam DPS via atomicSub + ignite)
    if (t_type == 4u) {
        t.ammo_aim.z=1.0;
        t.ammo_aim.x = max(0.0, t.ammo_aim.x - dt * 1.1);
        if (t.ammo_aim.x <= 0.05) {
            t.ammo_aim.x = 0.0;
            t.stats.w = 1.4;
        }
        let wet_mod = select(1.15, 0.45, primary.wet_flash_hp.x > 0.0);
        let dmg_fp = max(1, i32(round(damage * wet_mod * dt * HP_FIXED_SCALE)));
        atomicSub(&book_hp[primary_id], dmg_fp);

        let slot = alloc_proj_slot();
        projectiles[slot] = GpuProjectile(
            vec4<f32>(wx, wy + 1.85, wz, 0.06),
            vec4<f32>(primary.pos_yaw.x, primary.pos_yaw.y, primary.pos_yaw.z, 0.0),
            vec4<u32>(PROJ_KIND_BEAM_PULSE, primary_id, story_flags | STORY_FLAG_IGNITE, 0u)
        );
        towers[tid] = t;
        return;
    }

    // Discrete-fire towers: consume 1 ammo, reset cooldown, auto-reload pause on empty magazine
    t.ammo_aim.x = max(0.0, t.ammo_aim.x - 1.0);
    t.stats.w = 1.0 / fire_rate;
    if (t.ammo_aim.x < 1.0) {
        t.ammo_aim.x = 0.0;
        t.stats.w = max(t.stats.w, 1.4);
    }

    let shots = min(1u + extra_shots, 8u);

    if (t_type == 0u) {
        // Type 0: Catalog / Bookmark Tower -> homing Dart projectiles (kind = 1)
        let is_explode = (story_flags & STORY_FLAG_EXPLODE) != 0u;
        let speed = select(26.0, 17.0, is_explode);
        let start_y = wy + 1.84;
        for (var s: u32 = 0u; s < shots; s = s + 1u) {
            let trg_id = best_idx[s % found_count];
            let trg = books[trg_id];
            let to_t = trg.pos_yaw.xyz - vec3<f32>(wx, start_y, wz);
            let dist = max(length(to_t), 0.001);
            let dir = to_t / dist;
            let slot = alloc_proj_slot();
            projectiles[slot] = GpuProjectile(
                vec4<f32>(wx, start_y, wz, 1.8),
                vec4<f32>(dir.x * speed, dir.y * speed, dir.z * speed, damage),
                vec4<u32>(PROJ_KIND_DART, trg_id, story_flags, kb_x100)
            );
        }
    } else if (t_type == 1u) {
        // Type 1: Oak Bookshelf -> immediate directional cone knockback + atomicSub damage
        let aim_vec = vec2<f32>(primary.pos_yaw.x - wx, primary.pos_yaw.z - wz);
        let aim_len = max(length(aim_vec), 0.001);
        let nx = aim_vec.x / aim_len;
        let nz = aim_vec.y / aim_len;
        let cone_r = range * 1.1;
        let dmg_fp = max(1, i32(round(damage * HP_FIXED_SCALE)));

        let s_rad = i32(ceil(cone_r / HASH_CELL_SIZE));
        let min_sx = max(hc.x - s_rad, 0);
        let max_sx = min(hc.x + s_rad, hdim - 1);
        let min_sz = max(hc.y - s_rad, 0);
        let max_sz = min(hc.y + s_rad, hdim - 1);

        for (var hz: i32 = min_sz; hz <= max_sz; hz = hz + 1) {
            for (var hx: i32 = min_sx; hx <= max_sx; hx = hx + 1) {
                let cell = u32(hz) * sim.hash_dim + u32(hx);
                let cnt = hash_counts[cell];
                for (var k: u32 = 0u; k < cnt; k = k + 1u) {
                    let bid = hash_bins[hash_counts[cell + 16384u] + k];
                    if (bid >= sim.max_books) {
                        continue;
                    }
                    let b = books[bid];
                    let bflags = b.color_flags.y;
                    if ((bflags & BOOK_FLAG_ALIVE) == 0u || (bflags & BOOK_FLAG_FALLING) != 0u) {
                        continue;
                    }
                    if ((bflags & BOOK_FLAG_FLYING) != 0u && !anti_air) {
                        continue;
                    }
                    let dx = b.pos_yaw.x - wx;
                    let dz = b.pos_yaw.z - wz;
                    let dist = length(vec2<f32>(dx, dz));
                    if (dist > cone_r) {
                        continue;
                    }
                    let inv_d = 1.0 / max(dist, 0.001);
                    if ((dx * nx + dz * nz) * inv_d < 0.28) {
                        continue;
                    }

                    atomicSub(&book_hp[bid], dmg_fp);

                    let away_len = max(length(vec2<f32>(b.pos_yaw.x - sim.heart_x, b.pos_yaw.z - sim.heart_z)), 0.5);
                    let ax = (b.pos_yaw.x - sim.heart_x) / away_len;
                    let az = (b.pos_yaw.z - sim.heart_z) / away_len;
                    let imp_x = (nx * 0.68 + ax * 0.32) * knockback;
                    let imp_z = (nz * 0.68 + az * 0.32) * knockback;
                    let imp_y = knockback * 0.44 + select(0.0, 2.2, (story_flags & STORY_FLAG_EXPLODE) != 0u);

                    let slot = alloc_proj_slot();
                    projectiles[slot] = GpuProjectile(
                        vec4<f32>(b.pos_yaw.x, b.pos_yaw.y, b.pos_yaw.z, 0.0),
                        vec4<f32>(imp_x, imp_y, imp_z, 0.0),
                        vec4<u32>(PROJ_KIND_SHOVE_PULSE, bid, story_flags & (~STORY_FLAG_EXPLODE), 0u)
                    );
                }
            }
        }

        let shock_slot = alloc_proj_slot();
        projectiles[shock_slot] = GpuProjectile(
            vec4<f32>(wx, wy + 0.65, wz, 0.42),
            vec4<f32>(cone_r, 0.0, 0.0, 0.0),
            vec4<u32>(PROJ_KIND_SHOCKWAVE, 0u, story_flags, 0u)
        );

        if ((story_flags & STORY_FLAG_EXPLODE) != 0u) {
            let ex_r = max(t.ammo_aim.w, 2.8);
            let slot = alloc_proj_slot();
            projectiles[slot] = GpuProjectile(
                vec4<f32>(primary.pos_yaw.x, primary.pos_yaw.y, primary.pos_yaw.z, ex_r),
                vec4<f32>(0.0, 4.2, 0.0, damage * 0.85),
                vec4<u32>(PROJ_KIND_EXPLODE_PULSE, 0u, story_flags, u32(round(knockback * 140.0)))
            );
        }
    } else if (t_type == 3u) {
        // Type 3: Inkwell Siphon -> Water projectile (kind = 2)
        let start_y = wy + 1.68;
        for (var s: u32 = 0u; s < shots; s = s + 1u) {
            let trg_id = best_idx[s % found_count];
            let trg = books[trg_id];
            let dist = length(vec2<f32>(trg.pos_yaw.x - wx, trg.pos_yaw.z - wz));
            let flight_t = clamp(dist / 12.0, 0.28, 0.72);
            let pred_x = trg.pos_yaw.x + trg.vel_phase.x * flight_t * 0.65;
            let pred_z = trg.pos_yaw.z + trg.vel_phase.z * flight_t * 0.65;
            let end_y = trg.pos_yaw.y;
            let vx = (pred_x - wx) / flight_t;
            let vz = (pred_z - wz) / flight_t;
            let vy = (end_y - start_y + 0.5 * PROJ_GRAVITY * flight_t * flight_t) / flight_t;
            let slot = alloc_proj_slot();
            projectiles[slot] = GpuProjectile(
                vec4<f32>(wx, start_y, wz, flight_t + 0.35),
                vec4<f32>(vx, vy, vz, damage),
                vec4<u32>(PROJ_KIND_WATER, trg_id, story_flags, kb_x100)
            );
        }
    } else if (t_type == 5u) {
        // Type 5: Glue Vat -> 3 persistent Paintbrush Drones (1 brush per unique book!)
        let start_y = wy + 1.52;
        if (tid < 512u) {
            for (var b_i: u32 = 0u; b_i < 3u; b_i = b_i + 1u) {
                let slot = 2560u + tid * 3u + b_i;
                if (projectiles[slot].proj_meta.x == PROJ_KIND_DEAD) {
                    // Pick first target not already painted by another brush of this vat
                    var picked = best_idx[0];
                    var found_unique = false;
                    for (var cand: u32 = 0u; cand < found_count; cand = cand + 1u) {
                        let cid = best_idx[cand];
                        var already = false;
                        for (var o_i: u32 = 0u; o_i < 3u; o_i = o_i + 1u) {
                            let op = projectiles[2560u + tid * 3u + o_i];
                            if (op.proj_meta.x == PROJ_KIND_GLUE && op.proj_meta.w == 0u && op.proj_meta.y == cid) {
                                already = true;
                            }
                        }
                        if (!already) {
                            picked = cid;
                            found_unique = true;
                            break;
                        }
                    }
                    if (found_unique) {
                        projectiles[slot] = GpuProjectile(
                            vec4<f32>(wx, start_y, wz, 3.0),
                            vec4<f32>(wx, start_y, wz, damage),
                            vec4<u32>(PROJ_KIND_GLUE, picked, story_flags, 0u)
                        );
                    }
                    break;
                }
            }
        }
    }

    towers[tid] = t;
}

// === STAGE: STEP_PROJECTILES ===
@group(0) @binding(8) var<storage, read_write> gauges: array<atomic<u32>>;
@group(0) @binding(0) var<uniform> sim: SimParams;
@group(0) @binding(1) var<storage, read_write> projectiles: array<GpuProjectile>;
@group(0) @binding(2) var<storage, read_write> books: array<GpuBook>;
@group(0) @binding(3) var<storage, read_write> book_hp: array<atomic<i32>>;
@group(0) @binding(4) var<storage, read> world_cells: array<WorldCellGpu>;
@group(0) @binding(5) var<storage, read_write> water_cells: array<WaterCellGpu>;
@group(0) @binding(6) var<storage, read> hash_counts: array<u32>;
@group(0) @binding(7) var<storage, read> hash_bins: array<u32>;

fn world_cell_index(gx: i32, gz: i32) -> i32 {
    let ix = gx - sim.grid_origin;
    let iz = gz - sim.grid_origin;
    let dim = i32(sim.grid_dim);
    if (ix < 0 || ix >= dim || iz < 0 || iz >= dim) {
        return -1;
    }
    return iz * dim + ix;
}

fn load_world_cell(gx: i32, gz: i32) -> WorldCellGpu {
    let idx = world_cell_index(gx, gz);
    if (idx < 0) {
        return WorldCellGpu(0.0, 0.0, 0.0, 9999.0, 0u, 0.0, 0.0, 0.0);
    }
    return world_cells[u32(idx)];
}

fn sample_ground_height(wx: f32, wz: f32) -> f32 {
    let fx = wx - 0.5;
    let fz = wz - 0.5;
    let x0 = i32(floor(fx));
    let z0 = i32(floor(fz));
    let tx = fx - f32(x0);
    let tz = fz - f32(z0);

    let c00 = load_world_cell(x0, z0);
    let h00 = select(-2.0, c00.height + c00.deform, c00.cell_type != 0u);
    let c10 = load_world_cell(x0 + 1, z0);
    let h10 = select(h00, c10.height + c10.deform, c10.cell_type != 0u);
    let c01 = load_world_cell(x0, z0 + 1);
    let h01 = select(h00, c01.height + c01.deform, c01.cell_type != 0u);
    let c11 = load_world_cell(x0 + 1, z0 + 1);
    let h11 = select(h00, c11.height + c11.deform, c11.cell_type != 0u);

    return mix(mix(h00, h10, tx), mix(h01, h11, tx), tz);
}

fn add_water_at_cell(gx: i32, gz: i32, amount: f32) {
    let idx = world_cell_index(gx, gz);
    if (idx < 0) {
        return;
    }
    let u_idx = u32(idx);
    if (world_cells[u_idx].cell_type == 0u) {
        return;
    }
    water_cells[u_idx].depth = min(water_cells[u_idx].depth + amount, 4.0);
}

fn splash_water(wx: f32, wz: f32, amount: f32) {
    let gx = i32(floor(wx));
    let gz = i32(floor(wz));
    add_water_at_cell(gx, gz, amount);
    let side = amount * 0.42;
    add_water_at_cell(gx + 1, gz, side);
    add_water_at_cell(gx - 1, gz, side);
    add_water_at_cell(gx, gz + 1, side);
    add_water_at_cell(gx, gz - 1, side);
}

fn apply_story_status(bid: u32, story_flags: u32, hit_x: f32, hit_z: f32, do_water_splash: bool) {
    if (bid >= sim.max_books) {
        return;
    }
    var b = books[bid];
    if ((story_flags & STORY_FLAG_WATER) != 0u) {
        b.wet_flash_hp.x = max(b.wet_flash_hp.x, 3.2);
        b.rot_status.z = 0.0;
        if (do_water_splash) {
            splash_water(hit_x, hit_z, 0.35);
        }
    }
    if ((story_flags & STORY_FLAG_IGNITE) != 0u && b.wet_flash_hp.x <= 0.0) {
        b.rot_status.z = max(b.rot_status.z, 3.0);
    }
    if ((story_flags & STORY_FLAG_GLUE) != 0u) {
        b.rot_status.w = max(b.rot_status.w, 3.6);
    }
    books[bid] = b;
}

fn trigger_explode_aoe(wx: f32, wz: f32, radius: f32, base_dmg: f32, kb: f32, up_boost: f32) {
    let hc = hash_coords(wx, wz, sim.grid_origin, sim.hash_dim);
    let hdim = i32(sim.hash_dim);
    let h_rad = i32(ceil(radius / HASH_CELL_SIZE));
    let min_hx = max(hc.x - h_rad, 0);
    let max_hx = min(hc.x + h_rad, hdim - 1);
    let min_hz = max(hc.y - h_rad, 0);
    let max_hz = min(hc.y + h_rad, hdim - 1);

    for (var hz: i32 = min_hz; hz <= max_hz; hz = hz + 1) {
        for (var hx: i32 = min_hx; hx <= max_hx; hx = hx + 1) {
            let cell = u32(hz) * sim.hash_dim + u32(hx);
            let cnt = hash_counts[cell];
            for (var k: u32 = 0u; k < cnt; k = k + 1u) {
                let bid = hash_bins[hash_counts[cell + 16384u] + k];
                if (bid >= sim.max_books) {
                    continue;
                }
                var b = books[bid];
                let bflags = b.color_flags.y;
                if ((bflags & BOOK_FLAG_ALIVE) == 0u || (bflags & BOOK_FLAG_FALLING) != 0u) {
                    continue;
                }
                let dx = b.pos_yaw.x - wx;
                let dz = b.pos_yaw.z - wz;
                let dist = length(vec2<f32>(dx, dz));
                if (dist > radius) {
                    continue;
                }
                let falloff = 1.0 - (dist / max(radius, 0.001)) * 0.45;
                let dmg_fp = max(1, i32(round(base_dmg * falloff * HP_FIXED_SCALE)));
                atomicSub(&book_hp[bid], dmg_fp);

                let inv_mass = 1.0 / max(b.scale_mass.w, 0.5);
                let inv_d = 1.0 / max(dist, 0.05);
                let nx = select(1.0, dx * inv_d, dist > 0.05);
                let nz = select(0.0, dz * inv_d, dist > 0.05);

                b.color_flags.y |= 1u<<20u; // explicit knockback permits ring-out
                b.vel_phase.x += nx * kb * falloff * inv_mass;
                b.vel_phase.y += up_boost * falloff * inv_mass;
                b.vel_phase.z += nz * kb * falloff * inv_mass;
                b.wet_flash_hp.y = 1.0;
                if (b.wet_flash_hp.x <= 0.0) {
                    b.rot_status.z = max(b.rot_status.z, 3.4);
                }
                books[bid] = b;
            }
        }
    }
}

@compute @workgroup_size(64)
fn step_projectiles(@builtin(global_invocation_id) gid: vec3<u32>) {
    let pid = gid.x;
    if (pid >= sim.max_projectiles) {
        return;
    }

    var p = projectiles[pid];
    let kind = p.proj_meta.x;
    if (kind != 0u) { atomicAdd(&gauges[6],1u); }
    if (kind == PROJ_KIND_DEAD) {
        return;
    }

    let dt = clamp(sim.dt, 0.0, 0.05);
    let story_flags = p.proj_meta.z;
    let kb = f32(p.proj_meta.w) * 0.01;

    // Same-frame shove pulse from Bookshelf
    if (kind == PROJ_KIND_SHOVE_PULSE) {
        let bid = p.proj_meta.y;
        if (bid < sim.max_books && (books[bid].color_flags.y & BOOK_FLAG_ALIVE) != 0u) {
            var b = books[bid];
            let inv_mass = 1.0 / max(b.scale_mass.w, 0.5);
            b.color_flags.y |= 1u<<20u; // explicit knockback permits ring-out
            b.vel_phase.x += p.vel_dmg.x * inv_mass;
            b.vel_phase.y += p.vel_dmg.y * inv_mass;
            b.vel_phase.z += p.vel_dmg.z * inv_mass;
            if (p.vel_dmg.y * inv_mass > 0.5) {
                b.color_flags.y |= BOOK_FLAG_AIRBORNE;
            }
            b.wet_flash_hp.y = 1.0;
            books[bid] = b;
            apply_story_status(bid, story_flags, b.pos_yaw.x, b.pos_yaw.z, true);
        }
        p.proj_meta.x = PROJ_KIND_DEAD;
        projectiles[pid] = p;
        return;
    }

    // Beam pulse from Brass Lamp (applies burn on first step, stays alive briefly so proj_render draws the laser)
    if (kind == PROJ_KIND_BEAM_PULSE) {
        if (p.proj_meta.w == 0u) {
            let bid = p.proj_meta.y;
            if (bid < sim.max_books && (books[bid].color_flags.y & BOOK_FLAG_ALIVE) != 0u) {
                var b = books[bid];
                b.wet_flash_hp.y = max(b.wet_flash_hp.y, 0.55);
                if (b.wet_flash_hp.x <= 0.0) {
                    b.rot_status.z = max(b.rot_status.z, 2.4);
                }
                books[bid] = b;
                apply_story_status(bid, story_flags, b.pos_yaw.x, b.pos_yaw.z, true);
            }
            p.proj_meta.w = 1u;
        }
        p.pos_life.w -= dt;
        if (p.pos_life.w <= 0.0) {
            p.proj_meta.x = PROJ_KIND_DEAD;
        }
        projectiles[pid] = p;
        return;
    }

    // Expanding gravity shockwave ring from Oak Bookshelf slam
    if (kind == PROJ_KIND_SHOCKWAVE) {
        p.pos_life.w -= dt;
        if (p.pos_life.w <= 0.0) {
            p.proj_meta.x = PROJ_KIND_DEAD;
        }
        projectiles[pid] = p;
        return;
    }

    // Same-frame AoE explosion pulse
    if (kind == PROJ_KIND_EXPLODE_PULSE) {
        trigger_explode_aoe(p.pos_life.x, p.pos_life.z, max(p.pos_life.w, 2.8), p.vel_dmg.w, kb, max(p.vel_dmg.y, 4.2));
        p.proj_meta.x = PROJ_KIND_DEAD;
        projectiles[pid] = p;
        return;
    }

    p.pos_life.w -= dt;

    if (kind == PROJ_KIND_DART) {
        let trg_id = p.proj_meta.y;
        if (trg_id >= sim.max_books || p.pos_life.w <= 0.0) {
            p.proj_meta.x = PROJ_KIND_DEAD;
            projectiles[pid] = p;
            return;
        }
        let trg = books[trg_id];
        let tflags = trg.color_flags.y;
        if ((tflags & BOOK_FLAG_ALIVE) == 0u || atomicLoad(&book_hp[trg_id]) <= 0) {
            p.proj_meta.x = PROJ_KIND_DEAD;
            projectiles[pid] = p;
            return;
        }

        let to_t = trg.pos_yaw.xyz - p.pos_life.xyz;
        let dist = length(to_t);
        if (dist < 0.72) {
            let dmg_fp = max(1, i32(round(p.vel_dmg.w * HP_FIXED_SCALE)));
            atomicSub(&book_hp[trg_id], dmg_fp);

            var b = books[trg_id];
            let inv_mass = 1.0 / max(b.scale_mass.w, 0.5);
            let hlen = max(length(p.vel_dmg.xz), 0.001);
            let dir_x = p.vel_dmg.x / hlen;
            let dir_z = p.vel_dmg.z / hlen;

            b.color_flags.y |= 1u<<20u; // explicit knockback permits ring-out
            b.vel_phase.x += dir_x * kb * inv_mass;
            b.vel_phase.y += 1.2 * inv_mass;
            b.vel_phase.z += dir_z * kb * inv_mass;
            // Embedded bookmark tips the book slightly off-balance & sticks into the struck side
            b.rot_status.x += dir_z * 0.25;
            b.rot_status.y -= dir_x * 0.25;
            b.wet_flash_hp.y = 1.0;
            let stuck = min(((b.color_flags.w >> 20u) & 0xfu) + 1u, 15u);
            let side_bit = select(0u, 1u, dir_x < 0.0);
            b.color_flags.w = (b.color_flags.w & ~(0x3fu << 20u)) | (stuck << 20u) | (side_bit << 24u);
            books[trg_id] = b;

            apply_story_status(trg_id, story_flags, b.pos_yaw.x, b.pos_yaw.z, true);
        if ((story_flags & STORY_FLAG_EXPLODE) != 0u) {
                trigger_explode_aoe(b.pos_yaw.x, b.pos_yaw.z, 2.8, p.vel_dmg.w * 0.85, kb * 1.4, 4.2);
            }

            p.proj_meta.x = PROJ_KIND_DEAD;
            projectiles[pid] = p;
            return;
        }

        let speed = max(length(p.vel_dmg.xyz), 16.0);
        let dir = to_t / max(dist, 0.0001);
        p.vel_dmg.x = dir.x * speed;
        p.vel_dmg.y = dir.y * speed;
        p.vel_dmg.z = dir.z * speed;
        p.pos_life.x += p.vel_dmg.x * dt;
        p.pos_life.y += p.vel_dmg.y * dt;
        p.pos_life.z += p.vel_dmg.z * dt;
        projectiles[pid] = p;
        return;
    }

    if (kind == PROJ_KIND_GLUE) {
        // Persistent Paintbrush Drone: vel_dmg.xyz = home vat pos, proj_meta.w = 0 (paint) / 1 (return)
        let returning = p.proj_meta.w != 0u;
        let home = p.vel_dmg.xyz;
        if (!returning) {
            let trg_id = p.proj_meta.y;
            if (trg_id >= sim.max_books || p.pos_life.w <= 0.0) {
                p.proj_meta.w = 1u;
                p.pos_life.w = 3.0;
                projectiles[pid] = p;
                return;
            }
            var trg = books[trg_id];
            if ((trg.color_flags.y & BOOK_FLAG_ALIVE) == 0u || atomicLoad(&book_hp[trg_id]) <= 0) {
                p.proj_meta.w = 1u;
                p.pos_life.w = 3.0;
                projectiles[pid] = p;
                return;
            }
            let paint_target = trg.pos_yaw.xyz + vec3<f32>(
                sin(sim.time * 7.5 + f32(pid)) * 0.45,
                0.85 + cos(sim.time * 9.0 + f32(pid)) * 0.18,
                cos(sim.time * 7.5 + f32(pid)) * 0.45
            );
            let to_t = paint_target - p.pos_life.xyz;
            let dist = length(to_t);
            let step_d = min(dist, 15.0 * dt);
            if (dist > 0.001) {
                p.pos_life.x += (to_t.x / dist) * step_d;
                p.pos_life.y += (to_t.y / dist) * step_d;
                p.pos_life.z += (to_t.z / dist) * step_d;
            }
            if (dist < 1.35) {
                // Painting the book: continuous slow + glue tint + light damage
                trg.rot_status.w = max(trg.rot_status.w, 1.5);
                books[trg_id] = trg;
                let tick_dmg = max(1, i32(round(p.vel_dmg.w * dt * HP_FIXED_SCALE)));
                atomicSub(&book_hp[trg_id], tick_dmg);
                apply_story_status(trg_id, story_flags, trg.pos_yaw.x, trg.pos_yaw.z, false);
                p.pos_life.w -= dt;
                if (p.pos_life.w <= 0.0) {
                    p.proj_meta.w = 1u;
                    p.pos_life.w = 3.0;
                }
            }
            projectiles[pid] = p;
            return;
        } else {
            let to_home = home - p.pos_life.xyz;
            let dist = length(to_home);
            if (dist < 0.75 || p.pos_life.w <= 0.0) {
                p.proj_meta.x = PROJ_KIND_DEAD;
                projectiles[pid] = p;
                return;
            }
            let step_d = min(dist, 15.0 * dt);
            p.pos_life.x += (to_home.x / dist) * step_d;
            p.pos_life.y += (to_home.y / dist) * step_d + sin(sim.time * 8.0) * 0.4 * dt;
            p.pos_life.z += (to_home.z / dist) * step_d;
            projectiles[pid] = p;
            return;
        }
    }

    // Ballistic Water / Ink (kind == 2)
    p.vel_dmg.y -= PROJ_GRAVITY * dt;
    p.pos_life.x += p.vel_dmg.x * dt;
    p.pos_life.y += p.vel_dmg.y * dt;
    p.pos_life.z += p.vel_dmg.z * dt;

    let gy = sample_ground_height(p.pos_life.x, p.pos_life.z);
    if (p.pos_life.y <= gy + 0.15 || p.pos_life.w <= 0.0) {
        let hit_x = p.pos_life.x;
        let hit_z = p.pos_life.z;
        let is_water = kind == PROJ_KIND_WATER;
        let splash_r = select(2.6, 2.35, is_water);

        if (is_water) {
            splash_water(hit_x, hit_z, 0.58);
        } else if ((story_flags & STORY_FLAG_WATER) != 0u) {
            splash_water(hit_x, hit_z, 0.35);
        }

        let hc = hash_coords(hit_x, hit_z, sim.grid_origin, sim.hash_dim);
        let hdim = i32(sim.hash_dim);
        let h_rad = i32(ceil(splash_r / HASH_CELL_SIZE));
        let min_hx = max(hc.x - h_rad, 0);
        let max_hx = min(hc.x + h_rad, hdim - 1);
        let min_hz = max(hc.y - h_rad, 0);
        let max_hz = min(hc.y + h_rad, hdim - 1);
        let dmg_fp = max(1, i32(round(p.vel_dmg.w * HP_FIXED_SCALE)));

        for (var hz: i32 = min_hz; hz <= max_hz; hz = hz + 1) {
            for (var hx: i32 = min_hx; hx <= max_hx; hx = hx + 1) {
                let cell = u32(hz) * sim.hash_dim + u32(hx);
                let cnt = hash_counts[cell];
                for (var k: u32 = 0u; k < cnt; k = k + 1u) {
                    let bid = hash_bins[hash_counts[cell + 16384u] + k];
                    if (bid >= sim.max_books) {
                        continue;
                    }
                    var b = books[bid];
                    let bflags = b.color_flags.y;
                    if ((bflags & BOOK_FLAG_ALIVE) == 0u || (bflags & BOOK_FLAG_FALLING) != 0u || (bflags & BOOK_FLAG_FLYING) != 0u) {
                        continue;
                    }
                    let dx = b.pos_yaw.x - hit_x;
                    let dz = b.pos_yaw.z - hit_z;
                    let dist = length(vec2<f32>(dx, dz));
                    if (dist >= splash_r) {
                        continue;
                    }

                    atomicSub(&book_hp[bid], dmg_fp);
                    b.wet_flash_hp.y = 1.0;

                    if (is_water) {
                        b.wet_flash_hp.x = max(b.wet_flash_hp.x, 4.0);
                        b.rot_status.z = 0.0;
                        let inv_mass = 1.0 / max(b.scale_mass.w, 0.5);
                        let inv_d = 1.0 / max(dist, 0.05);
                        let nx = select(0.0, dx * inv_d, dist > 0.05);
                        let nz = select(0.0, dz * inv_d, dist > 0.05);
                        b.color_flags.y |= 1u<<20u; // explicit knockback permits ring-out
                        b.vel_phase.x += nx * kb * inv_mass;
                        b.vel_phase.y += 1.6 * inv_mass;
                        b.vel_phase.z += nz * kb * inv_mass;
                    } else {
                        b.rot_status.w = max(b.rot_status.w, 4.5);
                    }

                    books[bid] = b;
                    apply_story_status(bid, story_flags, hit_x, hit_z, false);
                }
            }
        }

        if ((story_flags & STORY_FLAG_EXPLODE) != 0u) {
            trigger_explode_aoe(hit_x, hit_z, 2.8, p.vel_dmg.w * 0.85, kb * 1.4, 4.2);
        }

        p.proj_meta.x = PROJ_KIND_DEAD;
    }

    projectiles[pid] = p;
}
