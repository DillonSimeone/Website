// Instanced GPU Projectile Renderer (1 draw call for all MAX_GPU_PROJECTILES, culls kind == 0u in VS)
// Matches src/gpu/types.rs GpuProjectile layout byte-for-byte. No vec3 in storage/uniform structs.

const PROJ_KIND_DART: u32 = 1u;
const PROJ_KIND_WATER: u32 = 2u;
const PROJ_KIND_GLUE: u32 = 3u;
const PROJ_KIND_BEAM_PULSE: u32 = 5u;
const PROJ_KIND_SHOCKWAVE: u32 = 7u;
const STORY_FLAG_EXPLODE: u32 = 1u << 4u;

struct ProjRenderUniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>, // x = time
};

struct GpuProjectile {
    pos_life: vec4<f32>, // x, y, z, life
    vel_dmg: vec4<f32>,  // vx, vy, vz, damage
    proj_meta: vec4<u32>, // kind (0=dead,1=dart,2=water,3=glue), target_idx, story_flags, kb_x100
};

@group(0) @binding(0) var<uniform> u: ProjRenderUniforms;
@group(0) @binding(1) var<storage, read> projectiles: array<GpuProjectile>;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) emissive: f32,
};

fn oct_vertex(vid: u32) -> vec3<f32> {
    let top = vec3<f32>(0.0, 1.0, 0.0);
    let bot = vec3<f32>(0.0, -1.0, 0.0);
    let e0 = vec3<f32>(0.0, 0.0, 1.0);
    let e1 = vec3<f32>(1.0, 0.0, 0.0);
    let e2 = vec3<f32>(0.0, 0.0, -1.0);
    let e3 = vec3<f32>(-1.0, 0.0, 0.0);

    switch vid {
        case 0u: { return top; }
        case 1u: { return e0; }
        case 2u: { return e1; }
        case 3u: { return top; }
        case 4u: { return e1; }
        case 5u: { return e2; }
        case 6u: { return top; }
        case 7u: { return e2; }
        case 8u: { return e3; }
        case 9u: { return top; }
        case 10u: { return e3; }
        case 11u: { return e0; }
        case 12u: { return bot; }
        case 13u: { return e1; }
        case 14u: { return e0; }
        case 15u: { return bot; }
        case 16u: { return e2; }
        case 17u: { return e1; }
        case 18u: { return bot; }
        case 19u: { return e3; }
        case 20u: { return e2; }
        case 21u: { return bot; }
        case 22u: { return e0; }
        default: { return e3; }
    }
}

fn oct_face_normal(face_idx: u32) -> vec3<f32> {
    let s = 0.57735027; // 1 / sqrt(3)
    switch face_idx {
        case 0u: { return vec3<f32>(s, s, s); }
        case 1u: { return vec3<f32>(s, s, -s); }
        case 2u: { return vec3<f32>(-s, s, -s); }
        case 3u: { return vec3<f32>(-s, s, s); }
        case 4u: { return vec3<f32>(s, -s, s); }
        case 5u: { return vec3<f32>(s, -s, -s); }
        case 6u: { return vec3<f32>(-s, -s, -s); }
        default: { return vec3<f32>(-s, -s, s); }
    }
}

fn rot_y(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec3<f32>(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}

fn rot_x(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec3<f32>(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}

@vertex
fn vs_main(
    @builtin(vertex_index) vid: u32,
    @builtin(instance_index) iid: u32,
) -> VsOut {
    var out: VsOut;
    let p = projectiles[iid];
    let kind = p.proj_meta.x;

    // Cull dead or internal-only pulse slots in vertex shader
    if (kind == 0u || kind == 4u || kind == 6u || kind > PROJ_KIND_SHOCKWAVE) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.color = vec3<f32>(0.0);
        out.normal = vec3<f32>(0.0, 1.0, 0.0);
        out.emissive = 0.0;
        return out;
    }

    let time = u.time_pad.x;
    let life = p.pos_life.w;
    let sflags = p.proj_meta.z;
    let is_explode = (sflags & STORY_FLAG_EXPLODE) != 0u;
    let swell = select(1.0, clamp(1.0 + (1.8 - life) * 1.15, 1.0, 3.2), is_explode);

    var local_p = oct_vertex(vid);
    var local_n = oct_face_normal(vid / 3u);

    var color = vec3<f32>(0.94, 0.76, 0.40);
    var emissive = 0.15;

    if (kind == PROJ_KIND_DART) {
        // Flat rectangular golden bookmark ribbon matching the Bookmark Tower's orbiting halo
        let w = 0.11 * swell;
        let l = 0.28 * swell;
        let face = vid % 12u;
        var q = vec3<f32>(0.0);
        switch face {
            case 0u: { q = vec3<f32>(-w, 0.0, -l); }
            case 1u: { q = vec3<f32>( w, 0.0, -l); }
            case 2u: { q = vec3<f32>( w, 0.0,  l); }
            case 3u: { q = vec3<f32>(-w, 0.0, -l); }
            case 4u: { q = vec3<f32>( w, 0.0,  l); }
            case 5u: { q = vec3<f32>(-w, 0.0,  l); }
            case 6u: { q = vec3<f32>(-w, 0.025, -l); }
            case 7u: { q = vec3<f32>( w, 0.025,  l); }
            case 8u: { q = vec3<f32>( w, 0.025, -l); }
            case 9u: { q = vec3<f32>(-w, 0.025, -l); }
            case 10u: { q = vec3<f32>(-w, 0.025, l); }
            default: { q = vec3<f32>( w, 0.025,  l); }
        }
        let spin = time * 18.0 + f32(iid) * 1.37;
        local_p = rot_y(rot_x(q, 0.18), spin);
        local_n = vec3<f32>(0.0, 1.0, 0.0);

        if (is_explode) {
            color = vec3<f32>(1.0, 0.48, 0.16);
            emissive = 1.05;
        } else {
            color = vec3<f32>(0.96, 0.78, 0.28);
            emissive = 0.55;
        }
    } else if (kind == PROJ_KIND_WATER) {
        let scale = vec3<f32>(0.24, 0.24, 0.42) * swell;
        local_p *= scale;
        color = select(vec3<f32>(0.18, 0.68, 1.05), vec3<f32>(0.58, 0.90, 1.25), is_explode);
        emissive = 0.55;
    } else if (kind == PROJ_KIND_BEAM_PULSE) {
        // Brass Lamp searing laser beam from pos_life.xyz -> vel_dmg.xyz (drawn with 2 crossed quads = 12 verts)
        let start = p.pos_life.xyz;
        let end = p.vel_dmg.xyz;
        let dir = end - start;
        let len = max(length(dir), 0.001);
        let fwd = dir / len;
        var side = cross(fwd, vec3<f32>(0.0, 1.0, 0.0));
        if (dot(side, side) < 0.0001) {
            side = vec3<f32>(1.0, 0.0, 0.0);
        } else {
            side = normalize(side);
        }
        let up = cross(side, fwd);
        let pulse = 0.09 + sin(time * 42.0 + f32(iid)) * 0.025;
        let qv = vid % 6u;
        let plane = vid / 6u;
        var t = 0.0;
        var s = -1.0;
        switch qv {
            case 0u: { t = 0.0; s = -1.0; }
            case 1u: { t = 0.0; s = 1.0; }
            case 2u: { t = 1.0; s = 1.0; }
            case 3u: { t = 0.0; s = -1.0; }
            case 4u: { t = 1.0; s = 1.0; }
            default: { t = 1.0; s = -1.0; }
        }
        let offset_axis = select(side, up, (plane & 1u) != 0u);
        let wp = mix(start, end, t) + offset_axis * (s * pulse * (1.0 - t * 0.35));
        out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
        out.color = vec3<f32>(1.0, 0.62, 0.16);
        out.normal = vec3<f32>(0.0, 1.0, 0.0);
        out.emissive = 1.65;
        return out;
    } else if (kind == PROJ_KIND_SHOCKWAVE) {
        // Oak Bookshelf expanding gravity shockwave ring (8 segments x 3 verts = 24 verts)
        let seg = vid / 3u;
        let sub = vid % 3u;
        let prog = clamp(1.0 - life / 0.42, 0.0, 1.0);
        let max_r = max(p.vel_dmg.x, 3.0);
        let r_outer = 0.6 + prog * max_r;
        let r_inner = max(0.0, r_outer - 0.55 * (1.0 - prog * 0.5));
        let a0 = (f32(seg) / 8.0) * 6.283185;
        let a1 = (f32(seg + 1u) / 8.0) * 6.283185;
        var pt = vec3<f32>(0.0);
        if (sub == 0u) {
            pt = vec3<f32>(cos(a0) * r_inner, 0.0, sin(a0) * r_inner);
        } else if (sub == 1u) {
            pt = vec3<f32>(cos(a0) * r_outer, 0.15, sin(a0) * r_outer);
        } else {
            pt = vec3<f32>(cos(a1) * r_outer, 0.15, sin(a1) * r_outer);
        }
        let wp = p.pos_life.xyz + pt;
        out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
        out.color = vec3<f32>(0.68, 0.45, 1.0);
        out.normal = vec3<f32>(0.0, 1.0, 0.0);
        out.emissive = 1.1 * (1.0 - prog);
        return out;
    } else {
        // PROJ_KIND_GLUE: True Paintbrush (wooden handle + silver ferrule + flared golden-glue bristle head)
        let tri = vid / 3u;
        let v_in_tri = vid % 3u;
        var bp = vec3<f32>(0.0);
        if (tri < 4u) {
            // Wooden handle (top shaft: y = 0.08..0.65)
            let a0 = f32(tri) * 1.5708;
            let a1 = f32(tri + 1u) * 1.5708;
            let r_bot = 0.055;
            let r_top = 0.025;
            if (v_in_tri == 0u) { bp = vec3<f32>(cos(a0) * r_bot, 0.08, sin(a0) * r_bot); }
            else if (v_in_tri == 1u) { bp = vec3<f32>(cos(a1) * r_bot, 0.08, sin(a1) * r_bot); }
            else { bp = vec3<f32>(cos(a0) * r_top, 0.65, sin(a0) * r_top); }
            color = vec3<f32>(0.52, 0.28, 0.12);
            emissive = 0.08;
        } else if (tri < 6u) {
            // Silver metal ferrule (y = -0.02..0.08)
            let s = select(-1.0, 1.0, tri == 4u);
            if (v_in_tri == 0u) { bp = vec3<f32>(s * 0.06, 0.08, -0.05); }
            else if (v_in_tri == 1u) { bp = vec3<f32>(s * 0.065, -0.02, 0.05); }
            else { bp = vec3<f32>(-s * 0.06, -0.02, -0.05); }
            color = vec3<f32>(0.80, 0.84, 0.90);
            emissive = 0.15;
        } else {
            // Flared golden-glue bristle tuft (y = -0.30..-0.02)
            let s = select(-1.0, 1.0, tri == 6u);
            if (v_in_tri == 0u) { bp = vec3<f32>(-0.06, -0.02, 0.0); }
            else if (v_in_tri == 1u) { bp = vec3<f32>(0.06, -0.02, 0.0); }
            else { bp = vec3<f32>(s * 0.095, -0.32, s * 0.04); }
            color = vec3<f32>(1.05, 0.88, 0.25);
            emissive = 0.65;
        }
        let brush_tilt = 0.35 + sin(time * 16.0 + f32(iid)) * 0.32;
        local_p = rot_x(rot_y(bp * swell, time * 4.0 + f32(iid)), brush_tilt);
        local_n = vec3<f32>(0.0, 1.0, 0.0);
    }

    let world_pos = p.pos_life.xyz + local_p;
    out.clip_pos = u.view_proj * vec4<f32>(world_pos, 1.0);
    out.color = color;
    out.normal = normalize(local_n);
    out.emissive = emissive;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let sun_dir = normalize(vec3<f32>(0.52, 0.82, 0.36));
    let ndl = max(dot(normalize(in.normal), sun_dir), 0.0);
    let lit = in.color * (0.45 + ndl * 0.68) + in.color * in.emissive;
    return vec4<f32>(lit, 1.0);
}
