// Per-Press Sequential Needle & Stack State Machine (1 thread per tower).
// Each Bookbinder Press (flags.x == 2u) owns 1 needle + 1 red string:
//   State 0: Idle (only departs when active_combat != 0 and loose pages are in range)
//   State 1: Flying smoothly to target loose page
//   State 2: Sewing page's spine (0.30s) before adding to trailing stack
//   State 3: Reeling entire stack back to Press (when stack == 16, no pages in range, or wave ends)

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
    pos_scale: vec4<f32>,
    vel_life: vec4<f32>,
    rot_meta: vec4<f32>,
};

struct GpuTower {
    pos_range: vec4<f32>,
    stats: vec4<f32>,
    ammo_aim: vec4<f32>,
    flags: vec4<u32>,
};

struct PressNeedleState {
    pos_state: vec4<f32>,   // x, y, z, state (0=idle, 1=flying, 2=sewing, 3=reeling)
    dir_timer: vec4<f32>,   // dx, dy, dz, sew_timer
    target_info: vec4<u32>, // target_page_idx, stack_count, press_tower_idx, active
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> pages: array<GpuPage>;
@group(0) @binding(2) var<storage, read> towers: array<GpuTower>;
@group(0) @binding(3) var<storage, read_write> needles: array<PressNeedleState>;

fn find_nearest_page(origin: vec3<f32>, max_r: f32) -> i32 {
    var best_i: i32 = -1;
    var best_d2 = max_r * max_r;
    for (var i = 0u; i < params.max_pages; i = i + 1u) {
        let p = pages[i];
        if (p.pos_scale.w <= 0.0 || p.vel_life.w <= 0.0 || p.vel_life.w > 11.6 || p.rot_meta.w >= 900.0) {
            continue;
        }
        let dx = p.pos_scale.x - origin.x;
        let dz = p.pos_scale.z - origin.z;
        let d2 = dx * dx + dz * dz;
        if (d2 < best_d2) {
            best_d2 = d2;
            best_i = i32(i);
        }
    }
    return best_i;
}

@compute @workgroup_size(64, 1, 1)
fn step_press_needles(@builtin(global_invocation_id) gid: vec3<u32>) {
    let ti = gid.x;
    if (ti >= min(params.tower_count, 512u)) {
        return;
    }
    let tw = towers[ti];
    if (tw.flags.x != 2u) {
        needles[ti].pos_state.w = 0.0;
        return;
    }

    let dt = clamp(params.dt, 0.001, 0.05);
    let press_pos = vec3<f32>(tw.pos_range.x, tw.pos_range.y + 1.55, tw.pos_range.z);
    var n = needles[ti];
    let state = u32(round(n.pos_state.w));

    if (state == 0u) {
        // Idle: only depart when books are on the field
        if (params.active_combat == 0u) {
            return;
        }
        let next_i = find_nearest_page(press_pos, 8.2);
        if (next_i >= 0) {
            let pp = pages[u32(next_i)].pos_scale.xyz;
            let to_p = pp - press_pos;
            let d = max(length(to_p), 0.001);
            n.pos_state = vec4<f32>(press_pos, 1.0);
            n.dir_timer = vec4<f32>(to_p / d, 0.0);
            n.target_info = vec4<u32>(u32(next_i), 0u, ti, 1u);
            needles[ti] = n;
        }
        return;
    }

    if (state == 1u) {
        // Flying smoothly toward target loose page
        if (params.active_combat == 0u) {
            n.pos_state.w = 3.0;
            needles[ti] = n;
            return;
        }
        let t_idx = n.target_info.x;
        var valid = t_idx < params.max_pages;
        if (valid) {
            let tp = pages[t_idx];
            if (tp.pos_scale.w <= 0.0 || tp.rot_meta.w >= 900.0) {
                valid = false;
            }
        }
        if (!valid) {
            let alt = find_nearest_page(press_pos, 8.2);
            if (alt >= 0) {
                n.target_info.x = u32(alt);
            } else {
                n.pos_state.w = 3.0;
            }
            needles[ti] = n;
            return;
        }

        let target_pos = pages[t_idx].pos_scale.xyz + vec3<f32>(0.0, 0.16, 0.0);
        let to_t = target_pos - n.pos_state.xyz;
        let dist = length(to_t);
        if (dist < 0.35) {
            // Claim page into stack & begin 0.30s sewing
            let orig_sp = pages[t_idx].rot_meta.w % 10.0;
            let slot = min(n.target_info.y, 15u);
            pages[t_idx].rot_meta.w = orig_sp + 1000.0 + f32(ti) * 200.0 + f32(slot) * 10.0;
            n.pos_state = vec4<f32>(target_pos, 2.0);
            n.dir_timer.w = 0.30;
            needles[ti] = n;
            return;
        }
        let dir = to_t / max(dist, 0.001);
        let step_dist = min(dist, 14.0 * dt);
        n.pos_state = vec4<f32>(n.pos_state.xyz + dir * step_dist, 1.0);
        n.dir_timer = vec4<f32>(dir, n.dir_timer.w);
        needles[ti] = n;
        return;
    }

    if (state == 2u) {
        // Sewing page spine for 0.30s
        n.dir_timer.w -= dt;
        if (n.dir_timer.w <= 0.0) {
            let next_count = n.target_info.y + 1u;
            n.target_info.y = next_count;
            if (params.active_combat == 0u || next_count >= 16u) {
                n.pos_state.w = 3.0;
            } else {
                let next_i = find_nearest_page(press_pos, 8.2);
                if (next_i >= 0) {
                    n.target_info.x = u32(next_i);
                    n.pos_state.w = 1.0;
                } else {
                    n.pos_state.w = 3.0;
                }
            }
        }
        needles[ti] = n;
        return;
    }

    // State 3: Reeling entire stack back to Press
    let to_home = press_pos - n.pos_state.xyz;
    let dist = length(to_home);
    if (dist < 0.65) {
        n.pos_state = vec4<f32>(press_pos, 0.0);
        n.target_info.y = 0u;
        needles[ti] = n;
        return;
    }
    let dir = to_home / max(dist, 0.001);
    let step_dist = min(dist, 12.5 * dt);
    n.pos_state = vec4<f32>(n.pos_state.xyz + dir * step_dist, 3.0);
    n.dir_timer = vec4<f32>(dir, 0.0);
    needles[ti] = n;
}
