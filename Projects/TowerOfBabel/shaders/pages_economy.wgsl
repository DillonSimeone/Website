// GPU Page Economy: Tower/Press Harvesting & Monster Page Consumption.
// Runs 1 thread per loose page (O(1) spatial hash lookup for monster consumption).

const HASH_DIM: u32 = 128u;
const HASH_BIN_CAP: u32 = 64u;
const HP_FIXED_SCALE: f32 = 100.0;

const BOOK_FLAG_ALIVE: u32 = 1u << 0u;
const BOOK_FLAG_FALLING: u32 = 1u << 3u;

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

struct GpuPage {
    pos_scale: vec4<f32>, // x, y, z, scale (0 = dead)
    vel_life: vec4<f32>,  // vx, vy, vz, life
    rot_meta: vec4<f32>,  // rx, ry, rz, species_variant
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

struct GpuTelemetry {
    alive_books: atomic<u32>,
    kills_delta: atomic<u32>,
    gold_delta: atomic<u32>,
    heart_damage_delta: atomic<u32>,
    ring_outs_delta: atomic<u32>,
    pages_active: atomic<u32>,
    projectiles_active: atomic<u32>,
    waterfalls_active: atomic<u32>,
    pages_harvested_delta: atomic<u32>,
    reserved0: u32,
    reserved1: u32,
    reserved2: u32,
    reserved3: u32,
    reserved4: u32,
    reserved5: u32,
    reserved6: u32,
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> pages: array<GpuPage>;
@group(0) @binding(2) var<storage, read_write> books: array<GpuBook>;
@group(0) @binding(3) var<storage, read_write> book_hp: array<atomic<i32>>;
@group(0) @binding(4) var<storage, read> hash_counts: array<u32>;
@group(0) @binding(5) var<storage, read> hash_bins: array<u32>;
@group(0) @binding(6) var<storage, read> towers: array<GpuTower>;
@group(0) @binding(7) var<storage, read_write> telemetry: GpuTelemetry;

fn world_to_hash_cell(wx: f32, wz: f32) -> i32 {
    let hx = i32(floor((wx - f32(params.grid_origin)) * 0.5));
    let hz = i32(floor((wz - f32(params.grid_origin)) * 0.5));
    if (hx < 0 || hx >= i32(HASH_DIM) || hz < 0 || hz >= i32(HASH_DIM)) {
        return -1;
    }
    return hz * i32(HASH_DIM) + hx;
}

@compute @workgroup_size(64, 1, 1)
fn step_pages_economy(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    if (idx >= params.max_pages) {
        return;
    }
    var p = pages[idx];
    if (p.pos_scale.w <= 0.0 || p.vel_life.w <= 0.0) {
        return;
    }

    // Let freshly burst pages scatter for ~0.4s before harvesting or eating
    if (p.vel_life.w > 11.6) {
        return;
    }

    let dt = clamp(params.dt, 0.001, 0.05);
    let px = p.pos_scale.x;
    let py = p.pos_scale.y;
    let pz = p.pos_scale.z;

    // 1. Bookbinder Press Only Harvesting (ONLY when books are on the field, 1 sequential sweep at a time)
    var best_d2 = 1e9;
    var best_tx = 0.0;
    var best_ty = 0.0;
    var best_tz = 0.0;
    var found_harvester = false;

    let t_count = select(0u, min(params.tower_count, 512u), params.active_combat != 0u);
    for (var ti = 0u; ti < t_count; ti = ti + 1u) {
        let tw = towers[ti];
        // ONLY Bookbinder Press (type 2) harvests loose pages
        if (tw.flags.x != 2u) {
            continue;
        }
        let r = 7.5;
        let dx = px - tw.pos_range.x;
        let dz = pz - tw.pos_range.z;
        let d2 = dx * dx + dz * dz;
        if (d2 < r * r && d2 < best_d2) {
            // Sequential needle sweep sector so pages are stitched into a stack rather than all 100 at once
            let ang = atan2(dz, dx);
            let sweep = fract(params.time * 0.45 + f32(ti) * 0.37) * 6.283185 - 3.141592;
            let diff = abs(atan2(sin(ang - sweep), cos(ang - sweep)));
            if (diff < 0.45 || p.rot_meta.w >= 999.0) {
                best_d2 = d2;
                best_tx = tw.pos_range.x;
                best_ty = tw.pos_range.y + 1.4;
                best_tz = tw.pos_range.z;
                found_harvester = true;
            }
        }
    }

    if (found_harvester) {
        if (best_d2 < 1.35) {
            p.pos_scale.w = 0.0;
            p.vel_life.w = 0.0;
            pages[idx] = p;
            atomicAdd(&telemetry.pages_harvested_delta, 1u);
            return;
        }
        // Pull page smoothly toward the Press (reeling in on red thread)
        let d = sqrt(max(best_d2, 0.001));
        let pull = 16.0 * dt;
        p.vel_life.x += ((best_tx - px) / d) * pull;
        p.vel_life.y += ((best_ty - py) / d) * pull * 0.75;
        p.vel_life.z += ((best_tz - pz) / d) * pull;
        if (p.rot_meta.w < 1000.0) {
            p.rot_meta.w += 1000.0;
        }
        pages[idx] = p;
        return;
    }

    // 2. Monster Page Consumption (O(1) spatial hash cell lookup)
    let cell = world_to_hash_cell(px, pz);
    if (cell < 0) {
        return;
    }
    let ucell = u32(cell);
    let cnt = min(hash_counts[ucell], HASH_BIN_CAP);
    for (var k = 0u; k < cnt; k = k + 1u) {
        let bid = hash_bins[ucell * HASH_BIN_CAP + k];
        if (bid >= params.max_books) {
            continue;
        }
        var b = books[bid];
        let flags = b.color_flags.y;
        if ((flags & BOOK_FLAG_ALIVE) == 0u || (flags & BOOK_FLAG_FALLING) != 0u) {
            continue;
        }
        let dx = b.pos_yaw.x - px;
        let dz = b.pos_yaw.z - pz;
        let dy = b.pos_yaw.y - py;
        if (dx * dx + dz * dz < 1.35 && abs(dy) < 1.8) {
            // Consume page!
            p.pos_scale.w = 0.0;
            p.vel_life.w = 0.0;
            pages[idx] = p;

            let eaten = min(((b.color_flags.w >> 8u) & 0xfffu) + 1u, 1000u);
            b.color_flags.w = (b.color_flags.w & ~(0xfffu << 8u)) | (eaten << 8u);
            b.scale_mass.x = min(b.scale_mass.x * 1.03, 2.4);
            b.scale_mass.y = min(b.scale_mass.y * 1.03, 2.8);
            b.scale_mass.z = min(b.scale_mass.z * 1.03, 1.4);
            b.scale_mass.w = min(b.scale_mass.w * 1.04, 18.0);
            b.wet_flash_hp.z *= 1.04;
            b.wet_flash_hp.w = min(b.wet_flash_hp.w * 1.012, 9.5);
            b.wet_flash_hp.y = 0.25; // brief flash on consume
            books[bid] = b;

            let heal = max(b.wet_flash_hp.z * 0.05, 3.0);
            atomicAdd(&book_hp[bid], i32(heal * HP_FIXED_SCALE));
            return;
        }
    }
}
