// GPU Page Economy: Tower/Press Harvesting & Monster Page Consumption.
// Runs 1 thread per loose page (O(1) spatial hash lookup for monster consumption).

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
    reserved: array<u32,7>,
    harvest: array<array<atomic<u32>,2>,512>,
};

struct PressNeedleState {
    bends: array<vec4<f32>,12>,
    route: vec4<u32>,
    pos_state: vec4<f32>,
    dir_timer: vec4<f32>,
    target_info: vec4<u32>,
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> pages: array<GpuPage>;
@group(0) @binding(2) var<storage, read_write> books: array<GpuBook>;
@group(0) @binding(3) var<storage, read_write> ledger: Ledger;
@group(0) @binding(4) var<storage, read> hash_counts: array<u32>;
@group(0) @binding(5) var<storage, read> hash_bins: array<u32>;
@group(0) @binding(6) var<storage, read> towers: array<GpuTower>;
@group(0) @binding(7) var<storage, read_write> telemetry: GpuTelemetry;
@group(0) @binding(8) var<storage, read> needles: array<PressNeedleState>;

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

    atomicAdd(&telemetry.pages_active,u32(p.pos_scale.w));
    if (params.dt <= 0.0 || p.vel_life.w > 11.6) { return; }
    let claim = atomicLoad(&ledger.owners[idx]);
    if (claim != 0u) {
        let ti = (claim & 1023u)-1u;
        let owner = claim >> 10u;
        if (ti >= params.tower_count || towers[ti].flags.x != 2u || (towers[ti].flags.w >> 8u) != owner) {
            atomicStore(&ledger.owners[idx],0u);
            pages[idx].rot_meta.w = p.rot_meta.w % 100.0;
            return;
        }
        let n = needles[ti];
        if (n.pos_state.w == 0.0) {
            let amount = u32(p.pos_scale.w);
            atomicAdd(&telemetry.pages_harvested_delta,amount);
            atomicStore(&telemetry.harvest[ti][0],owner);
            atomicAdd(&telemetry.harvest[ti][1],amount);
            pages[idx].pos_scale.w = 0.0;
            atomicStore(&ledger.owners[idx],0u);
            return;
        }
        p.rot_meta.w = 1000.0 + p.rot_meta.w % 100.0;
        let offset = f32(idx%13u)*0.023;
        var dest = n.pos_state.xyz - n.dir_timer.xyz*(0.22+offset);
        if (n.pos_state.w == 3.0 && n.route.x>0u) {
            let anchor = needles[ti].bends[n.route.x-1u].xyz;
            dest = mix(n.pos_state.xyz,anchor,min(1.0,0.3/max(0.01,distance(anchor,n.pos_state.xyz))));
        }
        p.pos_scale = vec4<f32>(dest+vec3<f32>(0.0,offset,0.0),p.pos_scale.w);
        p.vel_life = vec4<f32>(0.0,0.0,0.0,1.0);
        p.rot_meta.x = 0.0;
        p.rot_meta.z = 0.0;
        pages[idx] = p;
        return;
    }
    // Search all intersecting bins. A monster takes one bite per chewing interval.
    let origin = vec2<f32>(f32(params.grid_origin));
    let lo = max(vec2<i32>(0),vec2<i32>(floor((p.pos_scale.xz-origin-1.45)*0.5)));
    let hi = min(vec2<i32>(127),vec2<i32>(floor((p.pos_scale.xz-origin+1.45)*0.5)));
    var nearest = 2.1025;
    var chosen = params.max_books;
    for (var z=lo.y; z<=hi.y; z++) {
        for (var x=lo.x; x<=hi.x; x++) {
            let c = u32(z*128+x);
            let population=hash_counts[c];
            if(population==0u){continue;}
            let start=(idx+params.frame_seed*13u)%population;
            for (var k=0u; k<min(16u,population); k++) {
                let id = hash_bins[hash_counts[16384u+c]+(start+k)%population];
                if (ledger.meals[id].delay != 0.0 || atomicLoad(&ledger.meals[id].impact)>1u) { continue; }
                let diff = books[id].pos_yaw.xyz-p.pos_scale.xyz;
                let d = dot(diff.xz,diff.xz);
                if (abs(diff.y)<2.4 && d < nearest) { chosen=id; nearest=d; }
            }
        }
    }
    if (chosen == params.max_books) { return; }
    if (nearest <= 1.1) {
        if (atomicCompareExchangeWeak(&ledger.meals[chosen].bites,0u,1u).exchanged) {
            pages[idx].pos_scale.w -= 1.0;
        }
    } else if (p.pos_scale.w == 1.0) {
        let delta = books[chosen].pos_yaw.xyz-p.pos_scale.xyz;
        pages[idx].vel_life = vec4<f32>(normalize(delta)*12.0+vec3<f32>(0.0,1.0,0.0),p.vel_life.w);
    }
}
