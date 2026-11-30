// Instanced GPU Projectile Renderer (1 draw call for all MAX_GPU_PROJECTILES, culls kind == 0u in VS)
// Matches src/gpu/types.rs GpuProjectile layout byte-for-byte. No vec3 in storage/uniform structs.

const PROJ_KIND_DART: u32 = 1u;
const PROJ_KIND_WATER: u32 = 2u;
const PROJ_KIND_GLUE: u32 = 3u;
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

    // Cull dead or internal-pulse slots in vertex shader
    if (kind == 0u || kind > PROJ_KIND_GLUE) {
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
        // Flat spinning bookmark ribbon
        let scale = vec3<f32>(0.18, 0.032, 0.58) * swell;
        local_p *= scale;
        local_n = normalize(local_n / scale);

        let spin = time * 22.0 + f32(iid) * 1.37;
        local_p = rot_y(rot_x(local_p, 0.08), spin);
        local_n = rot_y(rot_x(local_n, 0.08), spin);

        if (is_explode) {
            color = vec3<f32>(1.0, 0.48, 0.16);
            emissive = 0.85;
        } else {
            color = vec3<f32>(0.94, 0.76, 0.39);
            emissive = 0.22;
        }
    } else if (kind == PROJ_KIND_WATER) {
        let scale = vec3<f32>(0.29, 0.29, 0.29) * swell;
        local_p *= scale;
        color = select(vec3<f32>(0.28, 0.78, 1.0), vec3<f32>(0.58, 0.86, 1.0), is_explode);
        emissive = 0.36;
    } else {
        // PROJ_KIND_GLUE
        let scale = vec3<f32>(0.32, 0.24, 0.32) * swell;
        local_p *= scale;
        local_n = normalize(local_n / scale);
        color = select(vec3<f32>(0.92, 0.85, 0.38), vec3<f32>(1.0, 0.65, 0.26), is_explode);
        emissive = 0.18;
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
