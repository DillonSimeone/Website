// Direct GPU Renderer for Bookbinder Press Red-String Threads & Sewing Needles.
// 1 instance per Press tower (iid = 0..tower_count):
//   - vid 0..120 (20 segments): ONE segmented red thread from Press to Needle, bending around any towers in the way.
//   - vid 120..126: ONE silver sewing needle at needle.pos_state.xyz.

const STRING_SEGS: u32 = 20u;

struct NeedleUniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>, // x = time, y = tower_count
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

@group(0) @binding(0) var<uniform> u: NeedleUniforms;
@group(0) @binding(1) var<storage, read> towers: array<GpuTower>;
@group(0) @binding(2) var<storage, read> needles: array<PressNeedleState>;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec3<f32>,
};

fn string_point(press_pos: vec3<f32>, needle_pos: vec3<f32>, t: f32, owner_ti: u32, t_count: u32) -> vec3<f32> {
    var pt = mix(press_pos, needle_pos, t);
    pt.y -= sin(t * 3.14159265) * 0.16;
    if (t > 0.01 && t < 0.99) {
        // Bend string laterally around any tower in the way rather than clipping through it
        for (var ti = 0u; ti < t_count; ti = ti + 1u) {
            if (ti == owner_ti) {
                continue;
            }
            let tw = towers[ti];
            let diff = pt.xz - tw.pos_range.xz;
            let dist = length(diff);
            let avoid_r = 1.38;
            if (dist < avoid_r) {
                let push_dir = select(vec2<f32>(1.0, 0.0), diff / max(dist, 0.001), dist > 0.001);
                let blend = sin(t * 3.14159265);
                pt.x = mix(pt.x, tw.pos_range.x + push_dir.x * avoid_r, 0.85 * blend + 0.15);
                pt.z = mix(pt.z, tw.pos_range.z + push_dir.y * avoid_r, 0.85 * blend + 0.15);
            }
        }
    }
    return pt;
}

@vertex
fn vs_main(
    @builtin(vertex_index) vid: u32,
    @builtin(instance_index) iid: u32,
) -> VsOut {
    var out: VsOut;
    let t_count = min(u32(u.time_pad.y), 512u);
    if (iid >= t_count) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.color = vec3<f32>(0.0);
        return out;
    }

    let n = needles[iid];
    if (n.pos_state.w < 0.5) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.color = vec3<f32>(0.0);
        return out;
    }

    let tw = towers[iid];
    let press_pos = vec3<f32>(tw.pos_range.x, tw.pos_range.y + 1.55, tw.pos_range.z);
    let needle_pos = n.pos_state.xyz;
    let state = u32(round(n.pos_state.w));

    var wp = vec3<f32>(0.0);
    var col = vec3<f32>(1.05, 0.14, 0.14);

    if (vid < STRING_SEGS * 6u) {
        let seg = vid / 6u;
        let qv = vid % 6u;
        let t0 = f32(seg) / f32(STRING_SEGS);
        let t1 = f32(seg + 1u) / f32(STRING_SEGS);
        let p0 = string_point(press_pos, needle_pos, t0, iid, t_count);
        let p1 = string_point(press_pos, needle_pos, t1, iid, t_count);
        let seg_dir = p1 - p0;
        let fwd = seg_dir / max(length(seg_dir), 0.0001);
        var side = cross(fwd, vec3<f32>(0.0, 1.0, 0.0));
        if (dot(side, side) < 0.0001) {
            side = vec3<f32>(1.0, 0.0, 0.0);
        } else {
            side = normalize(side);
        }
        let w = 0.032;
        var s = -1.0;
        var end_p = p0;
        switch qv {
            case 0u: { end_p = p0; s = -1.0; }
            case 1u: { end_p = p0; s = 1.0; }
            case 2u: { end_p = p1; s = 1.0; }
            case 3u: { end_p = p0; s = -1.0; }
            case 4u: { end_p = p1; s = 1.0; }
            default: { end_p = p1; s = -1.0; }
        }
        wp = end_p + side * (s * w);
    } else {
        // ONE silver sewing needle at needle_pos
        let stitch_bob = select(0.0, sin(u.time_pad.x * 22.0 + f32(iid)) * 0.22, state == 2u);
        let fwd = normalize(select(n.dir_timer.xyz, vec3<f32>(0.0, -1.0, 0.0), state == 2u));
        var side = cross(fwd, vec3<f32>(0.0, 1.0, 0.0));
        if (dot(side, side) < 0.0001) {
            side = vec3<f32>(1.0, 0.0, 0.0);
        } else {
            side = normalize(side);
        }
        let center = needle_pos + vec3<f32>(0.0, stitch_bob, 0.0);
        let n_base = center - fwd * 0.24;
        let n_tip = center + fwd * 0.28;
        let nvid = vid - STRING_SEGS * 6u;
        let w = 0.05;
        var t = 0.0;
        var s = -1.0;
        switch nvid {
            case 0u: { t = 0.0; s = -1.0; }
            case 1u: { t = 0.0; s = 1.0; }
            case 2u: { t = 1.0; s = 0.0; }
            case 3u: { t = 0.0; s = -1.0; }
            case 4u: { t = 1.0; s = 0.0; }
            default: { t = 0.0; s = 1.0; }
        }
        wp = mix(n_base, n_tip, t) + side * (s * w);
        col = vec3<f32>(1.20, 1.26, 1.38);
    }

    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.color = col;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    return vec4<f32>(in.color, 1.0);
}
