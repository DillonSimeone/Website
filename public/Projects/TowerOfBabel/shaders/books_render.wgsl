// 1-instance-per-book indirect renderer reading compacted alive_indices -> books storage buffers.
// Matches src/gpu/types.rs GpuBook layout byte-for-byte (no vec3 in storage/uniform structs).

const BOOK_FLAG_FLYING: u32 = 1u << 1u;
const BOOK_FLAG_AIRBORNE: u32 = 1u << 2u;
const BOOK_FLAG_FALLING: u32 = 1u << 3u;
const FRAC_PI_2: f32 = 1.57079633;

struct BookRenderUniforms {
    view_proj: mat4x4<f32>,
    cam_pos: vec4<f32>,
    time_pad: vec4<f32>,
};

struct GpuBook {
    pos_yaw: vec4<f32>,      // x, y, z, yaw
    vel_phase: vec4<f32>,    // vx, vy, vz, phase
    scale_mass: vec4<f32>,   // sx, sy, sz, mass
    rot_status: vec4<f32>,   // pitch, roll, burn_timer, glue_timer
    wet_flash_hp: vec4<f32>, // wet_timer, hit_flash, max_hp, base_speed
    color_flags: vec4<u32>,  // color_hex, flags, (heart_dmg << 16) | reward, species_id
};

@group(0) @binding(0) var<uniform> u: BookRenderUniforms;
@group(0) @binding(1) var<storage, read> books: array<GpuBook>;
@group(0) @binding(2) var<storage, read> alive_indices: array<u32>;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) emissive: f32,
    @location(3) local_pos: vec3<f32>,
    @location(4) part_id: f32,
    @location(5) world_pos: vec3<f32>,
};

fn rot_x(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec3<f32>(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}

fn rot_y(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec3<f32>(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}

fn rot_z(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec3<f32>(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
}

fn hex_to_linear(hex: u32) -> vec3<f32> {
    let r = f32((hex >> 16u) & 0xffu) / 255.0;
    let g = f32((hex >> 8u) & 0xffu) / 255.0;
    let b = f32(hex & 0xffu) / 255.0;
    return pow(max(vec3<f32>(r, g, b), vec3<f32>(0.0001)), vec3<f32>(2.2));
}

@vertex
fn vs_main(
    @builtin(instance_index) inst_idx: u32,
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) part_id: f32,
) -> VsOut {
    let book_id = alive_indices[inst_idx];
    let b = books[book_id];

    let flags = b.color_flags.y;
    let is_flying = (flags & BOOK_FLAG_FLYING) != 0u;
    let is_airborne = (flags & BOOK_FLAG_AIRBORNE) != 0u;
    let is_falling = (flags & BOOK_FLAG_FALLING) != 0u;

    let time = u.time_pad.x;
    let phase = b.vel_phase.w;
    let hop = select(0.0, abs(sin(phase)) * 0.15, !is_airborne && !is_falling && !is_flying);

    let hit_flash = b.wet_flash_hp.y;
    let squash = clamp(hit_flash * 4.5, 0.0, 0.7);
    let sq_y = max(1.0 - squash * 0.32, 0.55);
    let sq_xz = 1.0 + squash * 0.28;

    let sx = b.scale_mass.x * sq_xz;
    let sy = b.scale_mass.y * sq_y;
    let sz_t = b.scale_mass.z * sq_xz;

    let open_ang = select(
        0.22 + abs(sin(phase * 0.5)) * 0.28,
        0.45 + sin(phase * 1.15) * 0.65,
        is_flying
    );

    let yaw = b.pos_yaw.w;
    let pitch = select(b.rot_status.x, FRAC_PI_2 * 0.9, is_flying);
    let roll = b.rot_status.y;

    var scaled: vec3<f32>;
    var part_yaw = yaw;
    var off_local = vec3<f32>(0.0, 0.0, 0.0);

    if (abs(part_id) > 0.5) {
        // Left (-1) or Right (+1) hinged hardcover
        scaled = pos * vec3<f32>(sz_t * 0.36, sy, sx);
        part_yaw = yaw + part_id * open_ang;
        off_local = vec3<f32>(
            cos(yaw) * (part_id * sz_t * 0.34),
            0.0,
            -sin(yaw) * (part_id * sz_t * 0.34)
        );
    } else {
        // Stacked parchment page core
        scaled = pos * vec3<f32>(sz_t * 0.54, sy * 0.90, sx * 0.88);
    }

    let pitched = rot_x(scaled, pitch);
    let rolled = rot_z(pitched, roll);
    let rotated = rot_y(rolled, part_yaw);
    let n_rot = rot_y(rot_z(rot_x(normal, pitch), roll), part_yaw);
    let center = vec3<f32>(b.pos_yaw.x, b.pos_yaw.y + hop, b.pos_yaw.z);
    let wp = rotated + center + off_local;

    var col = hex_to_linear(b.color_flags.x);
    var emissive = 0.0;
    if (hit_flash > 0.0) {
        col = mix(col, vec3<f32>(1.0, 1.0, 1.0), 0.78);
        emissive = 0.5;
    } else if (b.rot_status.z > 0.0) {
        col = mix(col, hex_to_linear(0xff7722u), 0.55 + sin(time * 24.0) * 0.2);
        emissive = 0.22;
    } else if (b.rot_status.w > 0.0) {
        col = mix(col, hex_to_linear(0xd9e07eu), 0.45);
    } else if (b.wet_flash_hp.x > 0.0) {
        col = mix(col, hex_to_linear(0x4aa3e8u), 0.35);
    }

    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.color = col;
    out.normal = n_rot;
    out.emissive = emissive;
    out.local_pos = pos;
    out.part_id = part_id;
    out.world_pos = wp;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let sun = normalize(vec3<f32>(0.55, 0.80, 0.35));
    let n = normalize(in.normal);
    let v = normalize(u.cam_pos.xyz - in.world_pos);
    let h = normalize(sun + v);
    let ndl = max(dot(n, sun), 0.0);
    let ndh = max(dot(n, h), 0.0);
    let hemi = 0.34 + 0.22 * (n.y * 0.5 + 0.5);

    var base = in.color;
    var spec_pow = 24.0;
    var spec_str = 0.20;
    var metalness = 0.0;

    if (abs(in.part_id) > 0.5) {
        // Stitched leather & gilded foil spine/border
        let lp = in.local_pos;
        let grain = sin(lp.x * 58.0 + lp.y * 44.0) * cos(lp.z * 52.0 - lp.y * 36.0) * 0.07;
        base = base * (0.93 + grain);
        if (lp.z > 0.46 || lp.z < -0.46) {
            let rib = step(0.84, fract((lp.y + 0.5) * 5.0));
            let title_box = step(abs(lp.y - 0.14), 0.13) * step(abs(lp.x), 0.32);
            let stamp = step(0.75, sin(lp.y * 26.0) * cos(lp.x * 22.0)) * title_box;
            if (max(rib, stamp) > 0.5) {
                base = mix(base, vec3<f32>(0.90, 0.68, 0.20), 0.80);
                spec_pow = 48.0;
                spec_str = 0.65;
                metalness = 0.75;
            }
        } else if (abs(lp.x) > 0.46) {
            let bx = abs(lp.z);
            let by = abs(lp.y);
            let border = (step(0.36, bx) * step(bx, 0.42) * step(by, 0.42))
                       + (step(0.36, by) * step(by, 0.42) * step(bx, 0.42));
            if (border > 0.5) {
                base = mix(base, vec3<f32>(0.88, 0.66, 0.20), 0.72);
                spec_str = 0.52;
                metalness = 0.65;
            }
        }
    } else {
        // Stacked cream parchment pages
        let pages = step(0.55, fract((in.local_pos.x + 0.5) * 18.0));
        base = vec3<f32>(0.96, 0.89, 0.72) * (0.86 + pages * 0.14);
        spec_str = 0.04;
    }

    let spec = pow(ndh, spec_pow) * spec_str;
    let spec_col = mix(vec3<f32>(1.0, 0.96, 0.88), base * 1.4, metalness);
    let lit = base * (hemi + ndl * 0.62 + in.emissive) + spec_col * spec;
    return vec4<f32>(lit, 1.0);
}
