// GPU-Compute Monster Book Swarm Simulation
// Matches src/gpu/types.rs #[repr(C)] structs byte-for-byte. No vec3 in storage/uniform structs.

const GRID_DIM: u32 = 256u;
const GRID_ORIGIN: i32 = -128;

const HASH_DIM: u32 = 128u;
const HASH_CELLS_TOTAL: u32 = 16384u;
const HASH_CELL_SIZE: f32 = 2.0;
const CONTACT_SAMPLES: u32 = 8u;
const THREADED: u32 = 1u << 19u;
const SHOVED: u32 = 1u << 20u;

const HP_FIXED_SCALE: f32 = 100.0;
const GRAVITY: f32 = 20.0;
const PI: f32 = 3.14159265;
const TAU: f32 = 6.28318530;

// Book bitflags in GpuBook.color_flags.y
const BOOK_FLAG_ALIVE: u32 = 1u << 0u;
const BOOK_FLAG_FLYING: u32 = 1u << 1u;
const BOOK_FLAG_AIRBORNE: u32 = 1u << 2u;
const BOOK_FLAG_FALLING: u32 = 1u << 3u;
const BOOK_FLAG_BOSS: u32 = 1u << 4u;
const BOOK_FLAG_SPLITS: u32 = 1u << 5u;
const BOOK_FLAG_AMPHIBIOUS: u32 = 1u << 6u;

// Internal per-frame death flags set by step_books and consumed by compact_and_kill
const BOOK_FLAG_REACHED_HEART: u32 = 1u << 16u;
const BOOK_FLAG_RINGED_OUT: u32 = 1u << 17u;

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

struct GpuPage {
    pos_scale: vec4<f32>, // x, y, z, scale (0 = dead)
    vel_life: vec4<f32>,  // vx, vy, vz, life
    rot_meta: vec4<f32>,  // rx, ry, rz, species_variant
};

struct DrawIndirectArgs {
    vertex_count: u32,
    instance_count: atomic<u32>,
    first_vertex: u32,
    first_instance: u32,
};

struct GpuTelemetryAtomic {
    alive_books: atomic<u32>,
    kills_delta: atomic<u32>,
    gold_delta: atomic<u32>,
    heart_damage_delta: atomic<u32>,
    ring_outs_delta: atomic<u32>,
    pages_active: atomic<u32>,
    projectiles_active: atomic<u32>,
    waterfalls_active: atomic<u32>,
    pages_harvested_delta: atomic<u32>,
    peak: atomic<u32>, dense: atomic<u32>, pending: atomic<u32>,
    consumed: u32, snared: atomic<u32>, spare: array<u32,2>, harvest: array<vec2<u32>,512>,
    regions: array<array<atomic<u32>,2>,256>,
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> books: array<GpuBook>;
@group(0) @binding(2) var<storage, read_write> book_hp: array<atomic<i32>>;
@group(0) @binding(3) var<storage, read_write> hash_counts: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> hash_bins: array<u32>;
@group(0) @binding(5) var<storage, read_write> alive_indices: array<u32>;
@group(0) @binding(6) var<storage, read_write> draw_args: DrawIndirectArgs;
@group(0) @binding(7) var<storage, read> world_cells: array<WorldCellGpu>;
@group(0) @binding(8) var<storage, read> water_cells: array<WaterCellGpu>;
@group(0) @binding(9) var<storage, read_write> pages: array<GpuPage>;
@group(0) @binding(10) var<storage, read_write> ledger: Ledger;
@group(0) @binding(12) var<storage, read_write> snapshot: array<GpuBook>;
@group(0) @binding(13) var<storage, read> incoming: array<GpuBook>;
@group(0) @binding(11) var<storage, read_write> telemetry: GpuTelemetryAtomic;

fn hash_u32(v_in: u32) -> u32 {
    var v = v_in;
    v ^= v >> 16u;
    v *= 0x7feb352du;
    v ^= v >> 15u;
    v *= 0x846ca68bu;
    v ^= v >> 16u;
    return v;
}

fn hash_f32(seed: u32) -> f32 {
    return f32(hash_u32(seed) & 0x00ffffffu) / 16777216.0;
}

fn hash_coords(wx: f32, wz: f32) -> vec2<i32> {
    let origin = f32(params.grid_origin);
    let hdim = i32(params.hash_dim);
    let hx = clamp(i32(floor((wx - origin) / HASH_CELL_SIZE)), 0, hdim - 1);
    let hz = clamp(i32(floor((wz - origin) / HASH_CELL_SIZE)), 0, hdim - 1);
    return vec2<i32>(hx, hz);
}

fn hash_cell_index(wx: f32, wz: f32) -> u32 {
    let hc = hash_coords(wx, wz);
    return u32(hc.y) * params.hash_dim + u32(hc.x);
}

fn world_cell_index(gx: i32, gz: i32) -> i32 {
    let ix = gx - params.grid_origin;
    let iz = gz - params.grid_origin;
    let dim = i32(params.grid_dim);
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

fn load_water_cell(gx: i32, gz: i32) -> WaterCellGpu {
    let idx = world_cell_index(gx, gz);
    if (idx < 0) {
        return WaterCellGpu(0.0, 0.0, 0.0, 0.0);
    }
    return water_cells[u32(idx)];
}

fn sample_ground_height(wx: f32, wz: f32) -> f32 {
    let fx = wx - 0.5;
    let fz = wz - 0.5;
    let x0 = i32(floor(fx));
    let z0 = i32(floor(fz));
    let tx = fx - f32(x0);
    let tz = fz - f32(z0);

    let c00 = load_world_cell(x0, z0);
    let h00 = select(0.0, c00.height + c00.deform, c00.cell_type != 0u);
    let c10 = load_world_cell(x0 + 1, z0);
    let h10 = select(h00, c10.height + c10.deform, c10.cell_type != 0u);
    let c01 = load_world_cell(x0, z0 + 1);
    let h01 = select(h00, c01.height + c01.deform, c01.cell_type != 0u);
    let c11 = load_world_cell(x0 + 1, z0 + 1);
    let h11 = select(h00, c11.height + c11.deform, c11.cell_type != 0u);

    let hx0 = mix(h00, h10, tx);
    let hx1 = mix(h01, h11, tx);
    return mix(hx0, hx1, tz);
}

fn page_drop_count(species_id: u32, sx: f32) -> u32 {
    if (species_id == 0u) {
        return 2u; // Crimson
    }
    if (species_id == 1u || species_id == 3u) {
        return 3u; // Emerald / Violet
    }
    if (species_id == 2u) {
        return 5u; // Cobalt
    }
    if (species_id == 5u) {
        return 12u; // Obsidian
    }
    // 4u = Amber or Chapbook
    return select(3u, 1u, sx < 0.45);
}

// Pass 1: Clear spatial hash counts, indirect draw count, and per-frame gauges.

@compute @workgroup_size(256)
fn clear_hash(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    atomicStore(&ledger.piles[idx],0u);
    atomicStore(&ledger.page_heads[idx],0u);
    if (idx < HASH_CELLS_TOTAL) {
        atomicStore(&hash_counts[idx], 0u);
    }
    if (idx == 0u) {
        draw_args.vertex_count = 6u;
        atomicStore(&draw_args.instance_count, 0u);
        draw_args.first_vertex = 0u;
        draw_args.first_instance = 0u;

        atomicStore(&telemetry.alive_books, 0u);
        atomicStore(&telemetry.snared,0u);
        atomicStore(&telemetry.peak,0u);
        atomicStore(&telemetry.dense,0u);
        atomicStore(&telemetry.pages_active,0u);
        atomicStore(&telemetry.projectiles_active,0u);
        atomicStore(&telemetry.waterfalls_active,0u);
        atomicStore(&ledger.tickets,0u);
        atomicStore(&ledger.cursor,0u);
        atomicStore(&ledger.free_count,0u);
        atomicStore(&ledger.used,0u);
    }
}

// Histogram, reserve and scatter keep every target even in a congested portal.
@compute @workgroup_size(256)
fn build_hash(@builtin(global_invocation_id) gid: vec3<u32>) {
    let id = gid.x;
    if (id < 65536u && water_cells[id].waterfall >= 0.5 && water_cells[id].depth >= 0.03) { atomicAdd(&telemetry.waterfalls_active,1u); }
    var b = books[id];
    if ((b.color_flags.y & BOOK_FLAG_ALIVE) == 0u && ledger.tail != ledger.head) {
        let ticket = atomicAdd(&ledger.tickets,1u);
        if (ticket < ledger.tail - ledger.head) {
            b = incoming[(ledger.head + ticket) % params.max_books];
            books[id] = b;
            atomicStore(&book_hp[id],i32(round(b.wet_flash_hp.z * HP_FIXED_SCALE)));
            ledger.meals[id].base = page_drop_count(b.color_flags.w & 255u,b.scale_mass.x);
            ledger.meals[id].eaten = 0u;
            ledger.meals[id].delay = 0.0;
            ledger.meals[id].death = 0.0;
            ledger.meals[id].thread = 0.0;
            atomicStore(&ledger.meals[id].impact,0u);
            atomicStore(&ledger.meals[id].status,0u);
            atomicStore(&ledger.meals[id].bites,0u);
        }
    }
    // Scatter only needs flags for vacant slots.
    if ((b.color_flags.y & BOOK_FLAG_ALIVE)==0u) {
        snapshot[id].color_flags.y=0u;
        return;
    }
    snapshot[id] = b;
    if ((b.color_flags.y & (BOOK_FLAG_ALIVE | BOOK_FLAG_FALLING)) == BOOK_FLAG_ALIVE && ledger.meals[id].death == 0.0) {
        atomicAdd(&hash_counts[hash_cell_index(b.pos_yaw.x,b.pos_yaw.z)],1u);
    }
}
@compute @workgroup_size(256)
fn reserve_bins(@builtin(global_invocation_id) gid: vec3<u32>) {
    let c = gid.x;
    let n = atomicExchange(&hash_counts[c],0u);
    atomicStore(&hash_counts[c + HASH_CELLS_TOTAL],atomicAdd(&ledger.cursor,n));
    atomicMax(&telemetry.peak,n);
    if (n > 64u) { atomicAdd(&telemetry.dense,1u); }
    if (c == 0u) {
        ledger.head += min(ledger.tail-ledger.head,atomicLoad(&ledger.tickets));
        telemetry.consumed=ledger.head;
        atomicStore(&telemetry.pending,ledger.tail-ledger.head);
    }
}
@compute @workgroup_size(256)
fn scatter_bins(@builtin(global_invocation_id) gid: vec3<u32>) {
    let b = snapshot[gid.x];
    if ((b.color_flags.y & (BOOK_FLAG_ALIVE | BOOK_FLAG_FALLING | 262144u)) != BOOK_FLAG_ALIVE) { return; }
    let cell = hash_cell_index(b.pos_yaw.x,b.pos_yaw.z);
    hash_bins[atomicLoad(&hash_counts[cell+HASH_CELLS_TOTAL])+atomicAdd(&hash_counts[cell],1u)] = gid.x;
}

// Build an intrusive list of eligible loose pages per tile, before needles run.
@compute @workgroup_size(256)
fn index_pages(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i=gid.x;
    let p=pages[i];
    if (p.pos_scale.w<=0.0 || p.vel_life.w>11.6 || atomicLoad(&ledger.owners[i])!=0u) {return;}
    let c=world_cell_index(i32(floor(p.pos_scale.x)),i32(floor(p.pos_scale.z)));
    if(c>=0) { ledger.page_next[i]=atomicExchange(&ledger.page_heads[u32(c)],i+1u); }
}

// Settled pages elect one pile per world tile. Only the following dispatch edits the winner.
@compute @workgroup_size(256)
fn merge_piles(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i = gid.x;
    let p = pages[i];
    if (p.pos_scale.w <= 0.0 || p.vel_life.w > 10.5 || length(p.vel_life.xyz)>0.05 ||
        atomicLoad(&ledger.owners[i]) != 0u) { return; }
    let cell = world_cell_index(i32(floor(p.pos_scale.x)),i32(floor(p.pos_scale.z)));
    if (cell < 0) { return; }
    let elected = atomicCompareExchangeWeak(&ledger.piles[u32(cell)],0u,i+1u);
    if (!elected.exchanged && elected.old_value != 0u) {
        atomicAdd(&ledger.additions[elected.old_value-1u],u32(p.pos_scale.w));
        pages[i].pos_scale.w = 0.0;
    }
}
@compute @workgroup_size(256)
fn list_free_pages(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i = gid.x;
    if (pages[i].pos_scale.w <= 0.0) {
        atomicStore(&ledger.owners[i],0u);
        ledger.free[atomicAdd(&ledger.free_count,1u)] = i;
    } else {
        pages[i].pos_scale.w += f32(atomicExchange(&ledger.additions[i],0u));
    }
}
@compute @workgroup_size(1)
fn heart_pages() {
    let n = atomicLoad(&ledger.heart);
    if (n == 0u || atomicLoad(&ledger.free_count)==0u) { return; }
    let count = min(n,atomicLoad(&ledger.free_count));
    for (var i=0u; i<count; i++) {
        let a = f32(i)*2.4;
        pages[ledger.free[i]] = GpuPage(vec4<f32>(params.heart_x,6.0,params.heart_z,f32(select(1u,n-count+1u,i==0u))),
            vec4<f32>(cos(a)*3.0,4.0,sin(a)*3.0,12.0),vec4<f32>(0.0,a,0.0,0.0));
    }
    atomicStore(&ledger.used,count);
    atomicStore(&ledger.heart,0u);
}

// Pass 3: Step book physics, flow steering, status timers, water/lava interaction, collisions,
// ring-out detection, and heart arrival.

@compute @workgroup_size(256)
fn step_books(@builtin(global_invocation_id) gid: vec3<u32>) {
    let id = gid.x;
    if (id >= params.max_books) {
        return;
    }
    var b = books[id];
    var flags = b.color_flags.y;
    if ((flags & BOOK_FLAG_ALIVE) == 0u) {
        return;
    }

    let dt = clamp(params.dt, 0.0, 0.05);
    if (ledger.meals[id].death > 0.0) { return; }
    let bites = atomicExchange(&ledger.meals[id].bites,0u);
    let status=atomicExchange(&ledger.meals[id].status,0u);
    if((status & 4u)!=0u){b.rot_status.w=max(b.rot_status.w,2.0);}
    if((status & 8u)!=0u){b.wet_flash_hp.x=max(b.wet_flash_hp.x,2.0);}
    if((status & 2u)!=0u){b.rot_status.z=max(b.rot_status.z,2.0);}
    let impact = atomicExchange(&ledger.meals[id].impact,0u);
    if (atomicLoad(&book_hp[id])<=0) {
        ledger.meals[id].eaten+=bites;
        return;
    }
    if (bites > 0u) {
        let before = f32(ledger.meals[id].eaten);
        ledger.meals[id].eaten += bites;
        let total = ledger.meals[id].eaten;
        // Diminishing, unbounded growth. The packed render field is cosmetic only.
        let ratio = (12.0 + f32(total))/(12.0 + before);
        b.scale_mass *= pow(vec4<f32>(ratio),vec4<f32>(0.38,0.58,0.38,0.8));
        b.wet_flash_hp.z *= pow(ratio,0.75);
        b.wet_flash_hp.w *= pow(ratio,0.16);
        b.color_flags.w = (b.color_flags.w & ~0xfff00u) | (min(total,4095u)<<8u);
        let heal = i32(min(2.0e9,b.wet_flash_hp.z*0.025*HP_FIXED_SCALE/(1.0+0.25*before)));
        let old = atomicLoad(&book_hp[id]);
        atomicStore(&book_hp[id],min(i32(min(2.0e9,b.wet_flash_hp.z*HP_FIXED_SCALE)),old+min(heal,2100000000-old)));
        ledger.meals[id].delay = 0.23;
    }
    // A thread is a local snare, never contagious glue.
    let was_bound = ledger.meals[id].thread>0.0;
    ledger.meals[id].thread=max(0.0,ledger.meals[id].thread-dt);
    if (impact==1u) {
        ledger.meals[id].thread=0.42;
        if (!was_bound) { b.vel_phase.x*=0.22; b.vel_phase.z*=0.22; }
    }
    flags &= ~THREADED;
    if (ledger.meals[id].thread>0.0) {flags |= THREADED;}
    b.color_flags.y=flags;
    if (impact >= 2u) {
        let angle = f32(impact & 65535u)*TAU/65535.0;
        let strength = f32(impact>>16u)*0.01;
        b.vel_phase.x += sin(angle)*strength;
        b.vel_phase.z += cos(angle)*strength;
        ledger.meals[id].delay = -0.85;
        flags |= SHOVED;
    }
    if (ledger.meals[id].delay < 0.0) { ledger.meals[id].delay = min(0.0,ledger.meals[id].delay+dt); }
    if (ledger.meals[id].delay > 0.0) {
        ledger.meals[id].delay = max(0.0,ledger.meals[id].delay-dt);
        b.rot_status.y = sin(params.time*65.0)*ledger.meals[id].delay*0.6;
        b.vel_phase.w += dt*25.0;
        // After chewing, walk past the pile before looking for another meal.
        // A negative delay allows movement but excludes the book from bite claims.
        if (ledger.meals[id].delay==0.0) {
            ledger.meals[id].delay=-1.45-min(2.0,0.22*f32(ledger.meals[id].eaten));
        }
        books[id] = b;
        return;
    }
    let is_flying = (flags & BOOK_FLAG_FLYING) != 0u;
    var is_airborne = (flags & BOOK_FLAG_AIRBORNE) != 0u;
    let is_falling = (flags & BOOK_FLAG_FALLING) != 0u;
    let is_amphibious = (flags & BOOK_FLAG_AMPHIBIOUS) != 0u;

    let mass = max(b.scale_mass.w, 0.1);
    let inv_mass = 1.0 / mass;

    // Animation phase & status timers
    b.vel_phase.w += dt * select(7.6, 9.2, is_flying);
    b.wet_flash_hp.x = max(b.wet_flash_hp.x - dt, 0.0); // wet_timer
    b.wet_flash_hp.y = max(b.wet_flash_hp.y - dt, 0.0); // hit_flash
    b.rot_status.w = max(b.rot_status.w - dt, 0.0);     // glue_timer

    // Ring-out falling state
    if (is_falling) {
        b.vel_phase.y -= GRAVITY * 1.15 * dt;
        b.pos_yaw.x += b.vel_phase.x * dt;
        b.pos_yaw.y += b.vel_phase.y * dt;
        b.pos_yaw.z += b.vel_phase.z * dt;
        let spin_dir = select(-1.0, 1.0, (id & 1u) == 0u);
        b.rot_status.x += 7.5 * spin_dir * dt;
        b.rot_status.y -= 6.5 * spin_dir * dt;
        if (b.pos_yaw.y < -12.5) {
            flags |= BOOK_FLAG_RINGED_OUT;
        }
        b.color_flags.y = flags;
        books[id] = b;
        return;
    }

    // Burn damage & water extinguish
    if (b.rot_status.z > 0.0) {
        if (b.wet_flash_hp.x > 0.0) {
            b.rot_status.z = 0.0;
        } else {
            b.rot_status.z = max(b.rot_status.z - dt, 0.0);
            let burn_dmg = i32(round(12.0 * dt * HP_FIXED_SCALE));
            if (burn_dmg > 0) {
                atomicSub(&book_hp[id], burn_dmg);
            }
        }
    }

    let gx = i32(floor(b.pos_yaw.x));
    let gz = i32(floor(b.pos_yaw.z));
    let cell = load_world_cell(gx, gz);

    // Lava ignites non-flying books
    if (!is_flying && cell.cell_type == 5u) {
        b.rot_status.z = max(b.rot_status.z, 2.2);
    }

    // Flow-field steering (flying books fly straight toward The Great Book)
    var steer_x = 0.0;
    var steer_z = 0.0;
    if (is_flying || cell.cell_type == 0u || (abs(cell.flow_dx) + abs(cell.flow_dz) < 0.001)) {
        let dx_h = params.heart_x - b.pos_yaw.x;
        let dz_h = params.heart_z - b.pos_yaw.z;
        let d_h = max(length(vec2<f32>(dx_h, dz_h)), 1.0);
        steer_x = dx_h / d_h;
        steer_z = dz_h / d_h;
    } else {
        steer_x = cell.flow_dx;
        steer_z = cell.flow_dz;
    }

    var speed_mult = select(1.0,0.28,(flags & THREADED)!=0u);
    if (b.rot_status.w > 0.0) {
        speed_mult *= 0.36;
    }
    if (b.rot_status.z > 0.0) {
        speed_mult *= 1.16;
    }

    // Shallow water advection & wetting
    let wc = load_water_cell(gx, gz);
    if (!is_flying && wc.depth > 0.04) {
        b.wet_flash_hp.x = max(b.wet_flash_hp.x, 1.5);
        if (is_amphibious) {
            speed_mult *= 1.28;
        } else {
            speed_mult *= 0.62;
            let water_force = (1.6 * inv_mass) * min(wc.depth * 2.5, 1.2);
            b.vel_phase.x += wc.vx * water_force * dt;
            b.vel_phase.z += wc.vz * water_force * dt;
        }
    }

    // Neighbor book-book separation & glue transfer via 3x3 spatial hash
    let hc = hash_coords(b.pos_yaw.x, b.pos_yaw.z);
    let start_xz=b.pos_yaw.xz;
    let entry_vel=b.vel_phase.xz;
    // Crowds compress before they spill off a ridge. Combat queries still see every book.
    let crowd=f32(atomicLoad(&hash_counts[u32(hc.y)*params.hash_dim+u32(hc.x)]));
    let spacing=0.82*clamp(sqrt(6.0/max(crowd,1.0)),0.24,1.0);
    let rad_a = b.scale_mass.x * spacing;
    let hdim = i32(params.hash_dim);

    for (var oz: i32 = -1; oz <= 1; oz = oz + 1) {
        let nz_c = hc.y + oz;
        if (nz_c < 0 || nz_c >= hdim) {
            continue;
        }
        for (var ox: i32 = -1; ox <= 1; ox = ox + 1) {
            let nx_c = hc.x + ox;
            if (nx_c < 0 || nx_c >= hdim) {
                continue;
            }
            let ncell = u32(nz_c) * params.hash_dim + u32(nx_c);
            let population=atomicLoad(&hash_counts[ncell]);
            if(population==0u){continue;}
            let count=min(population,CONTACT_SAMPLES);
            let offset=atomicLoad(&hash_counts[ncell+HASH_CELLS_TOTAL]);
            var slot=(id + 17u*params.frame_seed)%population;
            for (var k=0u;k<count;k++) {
                let other_id=hash_bins[offset+slot];
                slot=select(slot+1u,0u,slot+1u>=population);
                if (other_id == id) {
                    continue;
                }
                let other = snapshot[other_id];
                let o_flags = other.color_flags.y;
                if ((o_flags & BOOK_FLAG_ALIVE) == 0u || (o_flags & BOOK_FLAG_FALLING) != 0u) {
                    continue;
                }
                if (((o_flags & BOOK_FLAG_FLYING) != 0u) != is_flying) {
                    continue;
                }
                let dx = b.pos_yaw.x - other.pos_yaw.x;
                let dz = b.pos_yaw.z - other.pos_yaw.z;
                let min_dist = rad_a + other.scale_mass.x * spacing;
                let d2 = dx * dx + dz * dz;
                if (d2 < min_dist * min_dist && d2 > 1e-6) {
                    let dist = sqrt(d2);
                    let overlap = min_dist - dist;
                    let nx = dx / dist;
                    let nz = dz / dist;
                    let o_mass = max(other.scale_mass.w, 0.1);
                    let ratio_a = o_mass / (mass + o_mass);
                    b.pos_yaw.x += nx * overlap * 0.55 * ratio_a;
                    b.pos_yaw.z += nz * overlap * 0.55 * ratio_a;

                    let rvx = b.vel_phase.x - other.vel_phase.x;
                    let rvz = b.vel_phase.z - other.vel_phase.z;
                    let vel_along = rvx * nx + rvz * nz;
                    if (vel_along < 0.0) {
                        let imp = -1.1 * vel_along * ratio_a;
                        b.vel_phase.x += nx * imp;
                        b.vel_phase.z += nz * imp;
                    }
                    if (other.rot_status.w > 0.0 && b.rot_status.w <= 0.0) {
                        b.rot_status.w = max(b.rot_status.w, 0.45);
                    }
                }
            }
        }
    }

    let correction=b.pos_yaw.xz-start_xz;
    let limited=start_xz+correction*min(1.0,dt*2.4/max(length(correction),0.0001));
    b.pos_yaw.x=limited.x;
    b.pos_yaw.z=limited.y;
    let impulse=b.vel_phase.xz-entry_vel;
    let resolved=entry_vel+impulse*min(1.0,dt*12.0/max(length(impulse),0.0001));
    b.vel_phase.x=resolved.x;
    b.vel_phase.z=resolved.y;

    // Steering acceleration
    let base_speed = b.wet_flash_hp.w;
    let target_speed = base_speed * speed_mult;
    let accel = select(7.5, 1.6, is_airborne);
    let blend = min(accel * dt, 1.0);
    b.vel_phase.x += (steer_x * target_speed - b.vel_phase.x) * blend;
    b.vel_phase.z += (steer_z * target_speed - b.vel_phase.z) * blend;

    // Terrain slope gravity slide for grounded books
    if (!is_flying && !is_airborne) {
        let eps = 0.6;
        let sx = (sample_ground_height(b.pos_yaw.x + eps, b.pos_yaw.z) - sample_ground_height(b.pos_yaw.x - eps, b.pos_yaw.z)) / (2.0 * eps);
        let sz = (sample_ground_height(b.pos_yaw.x, b.pos_yaw.z + eps) - sample_ground_height(b.pos_yaw.x, b.pos_yaw.z - eps)) / (2.0 * eps);
        b.vel_phase.x -= sx * 3.8 * dt;
        b.vel_phase.z -= sz * 3.8 * dt;
    }

    // Integrate XZ
    b.pos_yaw.x += b.vel_phase.x * dt;
    b.pos_yaw.z += b.vel_phase.z * dt;

    // Island cliff ring-out check
    let new_cell = load_world_cell(i32(floor(b.pos_yaw.x)), i32(floor(b.pos_yaw.z)));
    let shoved=(flags & SHOVED)!=0u;
    if (length(b.vel_phase.xz)<base_speed+0.7 && !is_airborne) {flags &= ~SHOVED;}
    if (!is_flying && new_cell.cell_type==0u && !shoved) {
        // Slide back toward the island when pressure alone crosses a cliff.
        let back=params.heart_x-start_xz.x;
        let across=params.heart_z-start_xz.y;
        let inward=vec2<f32>(back,across)/max(1.0,length(vec2<f32>(back,across)));
        b.pos_yaw.x=start_xz.x+inward.x*dt;
        b.pos_yaw.z=start_xz.y+inward.y*dt;
        b.vel_phase.x=inward.x*base_speed;
        b.vel_phase.z=inward.y*base_speed;
    } else if (!is_flying && new_cell.cell_type == 0u) {
        flags |= BOOK_FLAG_FALLING;
        b.color_flags.y = flags;
        books[id] = b;
        return;
    }

    // Vertical motion & ground contact
    let ground_y = sample_ground_height(b.pos_yaw.x, b.pos_yaw.z);
    let half_h = b.scale_mass.y * 0.5;
    if (is_flying) {
        let desired_y = ground_y + 2.45 + sin(b.vel_phase.w * 0.6) * 0.25;
        b.pos_yaw.y += (desired_y - b.pos_yaw.y) * min(5.0 * dt, 1.0);
        b.vel_phase.y *= 0.85;
    } else {
        b.vel_phase.y -= GRAVITY * dt;
        b.pos_yaw.y += b.vel_phase.y * dt;
        if (b.pos_yaw.y <= ground_y + half_h) {
            if (b.vel_phase.y < -5.5) {
                b.vel_phase.y = -b.vel_phase.y * 0.28;
                b.pos_yaw.y = ground_y + half_h;
                is_airborne = true;
            } else {
                b.pos_yaw.y = ground_y + half_h;
                b.vel_phase.y = 0.0;
                is_airborne = false;
            }
            b.rot_status.x *= 0.72;
            b.rot_status.y *= 0.72;
        } else {
            is_airborne = true;
            b.rot_status.x += 4.5 * dt;
            b.rot_status.y += 3.2 * dt;
        }
    }

    if (is_airborne) {
        flags |= BOOK_FLAG_AIRBORNE;
    } else {
        flags &= ~BOOK_FLAG_AIRBORNE;
    }

    // Smooth yaw toward movement vector
    let horiz_spd = length(vec2<f32>(b.vel_phase.x, b.vel_phase.z));
    if (horiz_spd > 0.25) {
        let target_yaw = atan2(b.vel_phase.x, b.vel_phase.z);
        var diff = target_yaw - b.pos_yaw.w;
        if (diff > PI) {
            diff -= TAU;
        }
        if (diff < -PI) {
            diff += TAU;
        }
        b.pos_yaw.w += diff * min(8.0 * dt, 1.0);
    }

    // Citadel ramp approach & Heart arrival
    let dx_heart = b.pos_yaw.x - params.heart_x;
    let dz_heart = b.pos_yaw.z - params.heart_z;
    let dist_heart = length(vec2<f32>(dx_heart, dz_heart));
    if (dist_heart < 5.0 && !is_flying) {
        let inv_d = 1.0 / max(dist_heart, 0.1);
        b.vel_phase.x += (-dx_heart * inv_d * target_speed - b.vel_phase.x) * min(6.0 * dt, 1.0);
        b.vel_phase.z += (-dz_heart * inv_d * target_speed - b.vel_phase.z) * min(6.0 * dt, 1.0);
    }
    if (dist_heart < 3.85) {
        flags |= BOOK_FLAG_REACHED_HEART;
    }

    b.color_flags.y = flags;
    books[id] = b;
}

// Pass 4: Handle kills (HP <= 0), ring-outs, heart arrivals, loose page drops via atomic page_cursor,
// telemetry updates, and indirect draw compaction into alive_indices + draw_args.instance_count.

@compute @workgroup_size(256)
fn compact_and_kill(@builtin(global_invocation_id) gid: vec3<u32>) {
    let id = gid.x;
    if (id >= params.max_books) {
        return;
    }
    var b = books[id];
    let flags = b.color_flags.y;
    if ((flags & BOOK_FLAG_ALIVE) == 0u) {
        return;
    }

    let hp = atomicLoad(&book_hp[id]);
    let reached_heart = (flags & BOOK_FLAG_REACHED_HEART) != 0u;
    let ringed_out = (flags & BOOK_FLAG_RINGED_OUT) != 0u;
    let hp_dead = hp <= 0 || ledger.meals[id].death > 0.0;

    if (reached_heart) {
        let heart_dmg = (b.color_flags.z >> 16u) & 0xffffu;
        atomicAdd(&telemetry.heart_damage_delta, heart_dmg + ledger.meals[id].eaten / 5u);
        books[id].color_flags.y = flags & ~(BOOK_FLAG_ALIVE | BOOK_FLAG_REACHED_HEART | BOOK_FLAG_RINGED_OUT);
        return;
    }

    if (ringed_out || hp_dead) {
        var first = 0u;
        var pieces = 0u;
        let eaten_pages = ledger.meals[id].eaten;
        let drop_n = ledger.meals[id].base + eaten_pages*2u;
        if (!ringed_out) {
            let cell = hash_cell_index(b.pos_yaw.x,b.pos_yaw.z);
            if (ledger.meals[id].death == 0.0) {
                let ms = u32(params.time*1000.0)+1u;
                let last = atomicExchange(&ledger.deaths[cell],ms);
                let chain = last != 0u && ms-last < 1000u;
                ledger.meals[id].death = params.time + select(0.16,0.045+0.09*hash_f32(id),chain);
                books[id].color_flags.y |= 262144u;
                books[id].wet_flash_hp.y = 0.25;
            }
            if (params.time >= ledger.meals[id].death) {
                let available = atomicLoad(&ledger.free_count);
                let wanted = select(min(drop_n,8u),1u,available < 8192u);
                first = atomicAdd(&ledger.used,wanted);
                if (first < available) { pieces = min(wanted,available-first); }
            }
            if (pieces == 0u) {
                alive_indices[atomicAdd(&draw_args.instance_count,1u)] = id;
                atomicAdd(&telemetry.alive_books,1u);
                return;
            }
        }
        let reward = b.color_flags.z & 0xffffu;
        atomicAdd(&telemetry.kills_delta, 1u);
        atomicAdd(&telemetry.gold_delta, reward);

        if (ringed_out) {
            atomicAdd(&telemetry.ring_outs_delta, 1u);
        } else {
            let cell = hash_cell_index(b.pos_yaw.x,b.pos_yaw.z);
            let region=((cell/128u)%16u)*16u+cell%16u;
            let point=vec2<u32>(clamp((b.pos_yaw.xz+128.0)*256.0,vec2<f32>(0.0),vec2<f32>(65535.0)));
            atomicStore(&telemetry.regions[region][0],point.x | (point.y<<16u));
            atomicAdd(&telemetry.regions[region][1],1u);
            let species_id = b.color_flags.w & 0xffu;
            let bloat_boost = 1.0 + min(f32(eaten_pages) * 0.08, 1.2);
            for (var p: u32 = 0u; p < pieces; p = p + 1u) {
                let pslot = ledger.free[first+p];
                let base_seed = (id * 977u) ^ (p * 131u) ^ params.frame_seed;
                let ang = hash_f32(base_seed + 1u) * TAU;
                let spd = (1.4 + hash_f32(base_seed + 2u) * 3.2) * bloat_boost;
                let jx = (hash_f32(base_seed + 3u) - 0.5) * 0.35;
                let jy = 0.35 + hash_f32(base_seed + 4u) * 0.45;
                let jz = (hash_f32(base_seed + 5u) - 0.5) * 0.35;
                let vy = (2.6 + hash_f32(base_seed + 6u) * 3.4) * (1.0 + (bloat_boost - 1.0) * 0.5);
                let rx = hash_f32(base_seed + 7u) * TAU;
                let ry = hash_f32(base_seed + 8u) * TAU;
                let rz = hash_f32(base_seed + 9u) * TAU;
                let variant = (species_id << 2u) | (p & 3u);

                pages[pslot] = GpuPage(
                    vec4<f32>(b.pos_yaw.x + jx, b.pos_yaw.y + jy, b.pos_yaw.z + jz, f32(select(1u,drop_n-pieces+1u,p==0u))),
                    vec4<f32>(cos(ang) * spd, vy, sin(ang) * spd, 12.0),
                    vec4<f32>(rx, ry, rz, f32(variant))
                );
            }
        }

        books[id].color_flags.y = flags & ~(BOOK_FLAG_ALIVE | BOOK_FLAG_REACHED_HEART | BOOK_FLAG_RINGED_OUT);
        return;
    }

    let lost=clamp(1.0-f32(hp)/max(1.0,b.wet_flash_hp.z*HP_FIXED_SCALE),0.0,1.0);
    books[id].color_flags.y=(flags & 0xffffffu) | (u32(lost*255.0)<<24u);
    if ((flags & THREADED)!=0u) { atomicAdd(&telemetry.snared,1u); }
    let out_slot = atomicAdd(&draw_args.instance_count, 1u);
    if (out_slot < params.max_books) {
        alive_indices[out_slot] = id;
    }
    atomicAdd(&telemetry.alive_books, 1u);
}
