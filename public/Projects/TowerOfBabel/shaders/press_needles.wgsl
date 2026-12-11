// Direct GPU Renderer for Bookbinder Press Red-String Threads & Sewing Needles.
// Draws a crimson thread from the nearest Press to each page with rot_meta.w >= 999.0,
// plus a silver needle stitching into the page.

struct NeedleUniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>, // x = time, y = tower_count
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

@group(0) @binding(0) var<uniform> u: NeedleUniforms;
@group(0) @binding(1) var<storage, read> pages: array<GpuPage>;
@group(0) @binding(2) var<storage, read> towers: array<GpuTower>;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec3<f32>,
};

@vertex
fn vs_main(
    @builtin(vertex_index) vid: u32,
    @builtin(instance_index) iid: u32,
) -> VsOut {
    var out: VsOut;
    let p = pages[iid];
    if (p.pos_scale.w <= 0.0 || p.rot_meta.w < 999.0) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.color = vec3<f32>(0.0);
        return out;
    }

    let t_count = min(u32(u.time_pad.y), 512u);
    var best_d2 = 1e9;
    var press_pos = p.pos_scale.xyz + vec3<f32>(0.0, 2.0, 0.0);
    var found = false;
    for (var ti = 0u; ti < t_count; ti = ti + 1u) {
        let tw = towers[ti];
        if (tw.flags.x != 2u) {
            continue;
        }
        let d = tw.pos_range.xz - p.pos_scale.xz;
        let d2 = dot(d, d);
        if (d2 < best_d2) {
            best_d2 = d2;
            press_pos = vec3<f32>(tw.pos_range.x, tw.pos_range.y + 1.65, tw.pos_range.z);
            found = true;
        }
    }
    if (!found) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.color = vec3<f32>(0.0);
        return out;
    }

    let page_pos = p.pos_scale.xyz;
    let dir = page_pos - press_pos;
    let len = max(length(dir), 0.001);
    let fwd = dir / len;
    var side = cross(fwd, vec3<f32>(0.0, 1.0, 0.0));
    if (dot(side, side) < 0.0001) {
        side = vec3<f32>(1.0, 0.0, 0.0);
    } else {
        side = normalize(side);
    }

    var wp = vec3<f32>(0.0);
    var col = vec3<f32>(0.92, 0.10, 0.10);

    if (vid < 6u) {
        // Red thread quad from Press to Page
        let w = 0.032;
        var t = 0.0;
        var s = -1.0;
        switch vid {
            case 0u: { t = 0.0; s = -1.0; }
            case 1u: { t = 0.0; s = 1.0; }
            case 2u: { t = 1.0; s = 1.0; }
            case 3u: { t = 0.0; s = -1.0; }
            case 4u: { t = 1.0; s = 1.0; }
            default: { t = 1.0; s = -1.0; }
        }
        let sag = sin(t * 3.14159) * 0.22;
        wp = mix(press_pos, page_pos, t) + side * (s * w) - vec3<f32>(0.0, sag, 0.0);
        col = vec3<f32>(1.05, 0.14, 0.14);
    } else {
        // Silver sewing needle stitching up-and-down into the page
        let stitch_bob = sin(u.time_pad.x * 16.0 + f32(iid)) * 0.24;
        let n_base = page_pos + vec3<f32>(0.0, 0.18 + stitch_bob, 0.0);
        let n_tip = page_pos + vec3<f32>(0.0, -0.18 + stitch_bob, 0.0);
        let w = 0.045;
        let nvid = vid - 6u;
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
        col = vec3<f32>(1.15, 1.22, 1.35);
    }

    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.color = col;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    return vec4<f32>(in.color, 1.0);
}
