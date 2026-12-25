//! Smooth heightfield terrain + tapered jagged floating-island cliffs (ported from legacy/js/world.js).

use bytemuck::{Pod, Zeroable};
use crate::sim::world::{
    biome_spec, BiomeId, CellType, World, CHUNK_SEGS, CHUNK_SIZE, SUB_PER_CELL,
};

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct TerrainVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub color: [f32; 3],
}

fn biome_palette(id: BiomeId) -> ([f32; 3], [f32; 3], [f32; 3], [f32; 3], [f32; 3], [f32; 3]) {
    match id {
        BiomeId::Plains => (
            [0.24, 0.48, 0.16],
            [0.46, 0.64, 0.22],
            [0.64, 0.56, 0.44],
            [0.29, 0.44, 0.17],
            [0.43, 0.29, 0.18],
            [0.24, 0.20, 0.19],
        ),
        BiomeId::Mountains => (
            [0.27, 0.42, 0.24],
            [0.68, 0.70, 0.67],
            [0.54, 0.52, 0.49],
            [0.36, 0.40, 0.33],
            [0.36, 0.33, 0.30],
            [0.22, 0.21, 0.23],
        ),
        BiomeId::Ocean => (
            [0.22, 0.52, 0.28],
            [0.42, 0.66, 0.34],
            [0.76, 0.68, 0.52],
            [0.29, 0.48, 0.29],
            [0.49, 0.40, 0.29],
            [0.21, 0.27, 0.30],
        ),
        BiomeId::Lava => (
            [0.24, 0.19, 0.20],
            [0.38, 0.24, 0.20],
            [0.32, 0.27, 0.29],
            [0.25, 0.16, 0.14],
            [0.20, 0.13, 0.12],
            [0.11, 0.09, 0.10],
        ),
        BiomeId::Ruins => (
            [0.28, 0.46, 0.30],
            [0.58, 0.62, 0.48],
            [0.70, 0.66, 0.58],
            [0.36, 0.45, 0.32],
            [0.41, 0.38, 0.33],
            [0.27, 0.26, 0.24],
        ),
    }
}

fn lerp3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

fn tri_normal(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 3] {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * v[2] - u[2] * v[1];
    let ny = u[2] * v[0] - u[0] * v[2];
    let nz = u[0] * v[1] - u[1] * v[0];
    let len = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
    [nx / len, ny / len, nz / len]
}

fn srgb3(c: [f32; 3]) -> [f32; 3] {
    [c[0].powf(2.2), c[1].powf(2.2), c[2].powf(2.2)]
}

fn push_tri(
    out: &mut Vec<TerrainVertex>,
    pa: [f32; 3],
    ca: [f32; 3],
    pb: [f32; 3],
    cb: [f32; 3],
    pc: [f32; 3],
    cc: [f32; 3],
) {
    let n = tri_normal(pa, pb, pc);
    out.push(TerrainVertex { pos: pa, normal: n, color: srgb3(ca) });
    out.push(TerrainVertex { pos: pb, normal: n, color: srgb3(cb) });
    out.push(TerrainVertex { pos: pc, normal: n, color: srgb3(cc) });
}

pub fn build_world_terrain_mesh(world: &World, skip_chunks: &[(i32, i32)], out: &mut Vec<TerrainVertex>) {
    out.clear();
    let half = CHUNK_SIZE * 0.5;
    let step = CHUNK_SIZE / CHUNK_SEGS as f32;
    let under_col = [0.125, 0.106, 0.11];

    for ch in world.chunks.values() {
        if skip_chunks.iter().any(|&(sx, sz)| sx == ch.cx && sz == ch.cz) {
            continue;
        }
        let _ = biome_spec(ch.biome);
        let (grass_low, grass_high, _path_col, lip_col, dirt_col, rock_col) = biome_palette(ch.biome);
        let h_start_x = ch.base_gx * SUB_PER_CELL;
        let h_start_z = ch.base_gz * SUB_PER_CELL;
        let ox = ch.cx as f32 * CHUNK_SIZE;
        let oz = ch.cz as f32 * CHUNK_SIZE;

        let sample_vert = |dx: i32, dz: i32| -> ([f32; 3], [f32; 3]) {
            let hx = h_start_x + dx;
            let hz = h_start_z + dz;
            let v = world.get_vert(hx, hz);
            let (h, deform, scorch) = v.map_or((0.0, 0.0, 0.0), |v| (v.base + v.deform, v.deform, v.scorch));

            // Smoothly blend biome & cell colors across neighboring cells (seamless across chunk borders!)
            let gxf = hx as f32 / SUB_PER_CELL as f32;
            let gzf = hz as f32 / SUB_PER_CELL as f32;
            let gx0 = gxf.floor() as i32;
            let gz0 = gzf.floor() as i32;
            let mut acc = [0.0_f32; 3];
            let mut weight = 0.0_f32;
            for oz_c in -1..=0 {
                for ox_c in -1..=0 {
                    if let Some(cell) = world.get_cell(gx0 + ox_c, gz0 + oz_c) {
                        let (gl, gh, pc, _, _, _) = biome_palette(cell.biome);
                        let cell_col = match cell.cell_type {
                            CellType::Path => {
                                let cob = if ((hx + hz) & 1) != 0 { 0.03 } else { -0.025 };
                                [pc[0] + cob, pc[1] + cob, pc[2] + cob]
                            }
                            CellType::Heart => [0.62, 0.58, 0.52],
                            CellType::Water => [0.24, 0.36, 0.34],
                            CellType::Lava => [0.24, 0.14, 0.12],
                            _ => {
                                let tn = (h / 4.2).clamp(0.0, 1.0);
                                lerp3(gl, gh, tn)
                            }
                        };
                        acc[0] += cell_col[0];
                        acc[1] += cell_col[1];
                        acc[2] += cell_col[2];
                        weight += 1.0;
                    }
                }
            }
            let mut c = if weight > 0.0 {
                [acc[0] / weight, acc[1] / weight, acc[2] / weight]
            } else {
                lerp3(grass_low, grass_high, (h / 4.2).clamp(0.0, 1.0))
            };
            if deform < -0.08 {
                c = lerp3(c, [0.27, 0.19, 0.13], (-deform * 0.85).min(1.0) * 0.72);
            }
            if scorch > 0.02 {
                c = lerp3(c, [0.13, 0.10, 0.09], scorch.min(0.75));
            }
            ([ox - half + dx as f32 * step, h, oz - half + dz as f32 * step], c)
        };

        for dz in 0..CHUNK_SEGS {
            for dx in 0..CHUNK_SEGS {
                let (p00, c00) = sample_vert(dx, dz);
                let (p10, c10) = sample_vert(dx + 1, dz);
                let (p01, c01) = sample_vert(dx, dz + 1);
                let (p11, c11) = sample_vert(dx + 1, dz + 1);
                push_tri(out, p00, c00, p01, c01, p10, c10);
                push_tri(out, p10, c10, p01, c01, p11, c11);
            }
        }

        // Tapered floating-island cliff walls on exposed chunk edges
        let bottom_y = |hx: i32, hz: i32| -> f32 {
            let fhx = hx as f32;
            let fhz = hz as f32;
            -4.8 + (fhx * 0.7 + fhz * 0.6).sin() * 0.65 + (fhx * 0.35 - fhz * 0.9).cos() * 0.45
        };

        let edges = [
            (world.chunks.contains_key(&(ch.cx, ch.cz - 1)), 0u8, 0.0_f32, 1.0_f32),
            (world.chunks.contains_key(&(ch.cx, ch.cz + 1)), 1u8, 0.0_f32, -1.0_f32),
            (world.chunks.contains_key(&(ch.cx - 1, ch.cz)), 2u8, 1.0_f32, 0.0_f32),
            (world.chunks.contains_key(&(ch.cx + 1, ch.cz)), 3u8, -1.0_f32, 0.0_f32),
        ];

        // Compute world-consistent inward cliff taper for any world height-vertex (hx, hz)
        // so adjacent chunks sharing an exposed cliff wall NEVER split apart!
        let cliff_bot_pos = |wx: f32, wz: f32, hx: i32, hz: i32, in_x: f32, in_z: f32| -> [f32; 3] {
            let y_bot = bottom_y(hx, hz);
            // Taper inward purely along exposed edge normal (shared seamlessly across chunk seams)
            [wx + in_x * 0.78, y_bot, wz + in_z * 0.78]
        };

        for (has_neighbor, edge, in_x, in_z) in edges {
            if has_neighbor {
                continue;
            }
            for i in 0..CHUNK_SEGS {
                let edge_pt = |idx: i32| -> (f32, f32, f32, i32, i32) {
                    let (dx, dz) = match edge {
                        0 => (idx, 0),
                        1 => (CHUNK_SEGS - idx, CHUNK_SEGS),
                        2 => (0, CHUNK_SEGS - idx),
                        _ => (CHUNK_SEGS, idx),
                    };
                    let wx = ox - half + dx as f32 * step;
                    let wz = oz - half + dz as f32 * step;
                    let hx = h_start_x + dx;
                    let hz = h_start_z + dz;
                    let y = world.get_vert(hx, hz).map_or(0.0, |v| v.base + v.deform);
                    (wx, y, wz, hx, hz)
                };

                let (awx, ay, awz, ahx, ahz) = edge_pt(i);
                let (bwx, by, bwz, bhx, bhz) = edge_pt(i + 1);
                let ay_mid = ay - 1.25;
                let by_mid = by - 1.25;

                let pa_top = [awx, ay, awz];
                let pb_top = [bwx, by, bwz];
                let pa_mid = [awx, ay_mid, awz];
                let pb_mid = [bwx, by_mid, bwz];
                let pa_bot = cliff_bot_pos(awx, awz, ahx, ahz, in_x, in_z);
                let pb_bot = cliff_bot_pos(bwx, bwz, bhx, bhz, in_x, in_z);
                let p_under = [ox, -6.4, oz];

                push_tri(out, pa_top, lip_col, pb_top, lip_col, pa_mid, dirt_col);
                push_tri(out, pb_top, lip_col, pb_mid, dirt_col, pa_mid, dirt_col);
                push_tri(out, pa_mid, dirt_col, pb_mid, dirt_col, pa_bot, rock_col);
                push_tri(out, pb_mid, dirt_col, pb_bot, rock_col, pa_bot, rock_col);
                push_tri(out, pa_bot, rock_col, pb_bot, rock_col, p_under, under_col);
            }
        }
    }
}

pub fn ink_buffer(device:&wgpu::Device)->wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor{
        label:Some("permanent ink"),
        size:(crate::gpu::types::GRID_CELLS_TOTAL*4) as u64,
        usage:wgpu::BufferUsages::STORAGE|wgpu::BufferUsages::COPY_DST,
        mapped_at_creation:false,
    })
}

pub const INK_LAYOUT:wgpu::BindGroupLayoutEntry=wgpu::BindGroupLayoutEntry{
    binding:1,
    visibility:wgpu::ShaderStages::FRAGMENT,
    ty:wgpu::BindingType::Buffer{ty:wgpu::BufferBindingType::Storage{read_only:true},has_dynamic_offset:false,min_binding_size:None},
    count:None,
};

pub const SLAM_LAYOUT:wgpu::BindGroupLayoutEntry=wgpu::BindGroupLayoutEntry{
    binding:2,visibility:wgpu::ShaderStages::VERTEX,..INK_LAYOUT
};

pub const TERRAIN_SHADER: &str = r#"
struct Uniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>,
    cam_pos: vec4<f32>,
    rise_chunks: array<vec4<f32>, 4>,
    stains: array<vec4<f32>,256>,
    counts: vec4<u32>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

@group(0) @binding(1) var<storage,read> pigment:array<u32>;
fn ink_at(p:vec2<i32>)->vec2<f32>{
    if(any(p<vec2<i32>(0)) || any(p>=vec2<i32>(256))){return vec2<f32>(0.0);}
    let bits=pigment[p.y*256+p.x];
    return vec2<f32>(f32(bits&255u),f32(bits>>8u))/255.0;
}

struct SlamSource {
    pos_range:vec4<f32>, stats:vec4<f32>, ammo_aim:vec4<f32>, flags:vec4<u32>,
};
@group(0) @binding(2) var<storage,read> sources:array<SlamSource>;

struct ShadowUniforms {
    light_vp: mat4x4<f32>,
    sun_dir: vec4<f32>,
    params: vec4<f32>,
};
@group(1) @binding(0) var<uniform> su: ShadowUniforms;
@group(1) @binding(1) var shadow_tex: texture_depth_2d;
@group(1) @binding(2) var shadow_samp: sampler_comparison;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) world_pos: vec3<f32>,
    @location(3) rise_alpha: f32,
};

@vertex
fn vs_main(@location(0) pos: vec3<f32>, @location(1) normal: vec3<f32>, @location(2) color: vec3<f32>) -> VsOut {
    var wp = pos;
    var r_alpha = 1.0;
    for (var i = 0u; i < 4u; i = i + 1u) {
        let rc = u.rise_chunks[i];
        if (rc.w > 0.01) {
            let dx = abs(pos.x - rc.x);
            let dz = abs(pos.z - rc.y);
            if (dx <= 6.1 && dz <= 6.1) {
                let cell = floor(pos.xz * 0.5);
                let h = fract(sin(dot(cell, vec2<f32>(12.9898, 78.233))) * 43758.5453);
                let delay = h * 0.36;
                let lt = clamp((rc.z - delay) / max(rc.w - delay, 0.2), 0.0, 1.0);
                let inv = 1.0 - lt;
                let ease = 1.0 - inv * inv * inv;
                wp.y -= (1.0 - ease) * 5.8;
                r_alpha = clamp(lt * 1.6, 0.0, 1.0);
            }
        }
    }
    // Render only. Keep the walkable heightfield and combat distances intact.
    var wave=0.0;
    for(var i=0u;i<u.counts.x;i++){
        let kind=sources[i].flags.x;
        if(kind!=1u && kind!=2u){continue;}
        let src=sources[i];
        var age=0.46-src.stats.w;
        if(kind==1u){
            if(src.ammo_aim.z<=0.0){continue;}
            age=u.time_pad.x-src.ammo_aim.z;
        }
        if(age<0.0 || age>=0.46){continue;}
        let phase=age/0.46;
        let d=distance(pos.xz,src.pos_range.xz)-phase*src.pos_range.w*1.1;
        wave+=(1.0-phase)*cos(d*2.6)*(1.0-smoothstep(0.0,1.55,abs(d)));
    }
    wave=clamp(wave,-1.0,1.0);
    wp.y+=wave*0.30;
    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.color = color+max(wave,0.0)*vec3<f32>(0.44,0.28,0.08);
    out.normal = normal;
    out.world_pos = pos;
    out.rise_alpha = r_alpha;
    return out;
}

fn hash21(p: vec2<f32>) -> f32 {
    let q = fract(p * vec2<f32>(123.34, 456.21));
    let r = q + dot(q, q + 45.32);
    return fract(r.x * r.y);
}

fn vnoise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn sample_shadow(world_pos: vec3<f32>, normal: vec3<f32>) -> f32 {
    let ndl = max(dot(normal, su.sun_dir.xyz), 0.0);
    let bias = su.params.x + (1.0 - ndl) * 0.0018;
    let biased_pos = world_pos + normal * su.params.y * (1.0 - ndl);
    let lp = su.light_vp * vec4<f32>(biased_pos, 1.0);
    let ndc = lp.xyz / lp.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z < 0.0 || ndc.z > 1.0) {
        return 1.0;
    }
    return textureSampleCompare(shadow_tex, shadow_samp, uv, ndc.z - bias);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let sun = su.sun_dir.xyz;
    let rim = normalize(vec3<f32>(-0.55, 0.45, -0.50));
    let n = normalize(in.normal);
    let ndl = max(dot(n, sun), 0.0);
    let ndr = max(dot(n, rim), 0.0);
    let wp = in.world_pos;

    var base = in.color;
    let is_top = smoothstep(0.55, 0.80, n.y);
    let is_grass = smoothstep(0.02, 0.14, in.color.g - in.color.r) * is_top;

    if (is_grass > 0.05) {
        let macro_n = vnoise(wp.xz * 0.24);
        let mid_n = vnoise(wp.xz * 1.15);
        let fine_n = vnoise(wp.xz * 4.6 + vec2<f32>(mid_n * 0.8, -mid_n * 0.6));
        let wdir = normalize(u.time_pad.yz + vec2<f32>(0.001, 0.0));
        let wspd = u.time_pad.w;
        let proj = dot(wp.xz, wdir);
        let wave = sin(proj * 0.32 - u.time_pad.x * (1.7 + wspd * 0.95) + macro_n * 2.2) * 0.5 + 0.5;
        let lush_warm = base * vec3<f32>(1.12, 1.06, 0.86);
        let lush_cool = base * vec3<f32>(0.84, 0.98, 0.88);
        var meadow = mix(lush_cool, lush_warm, macro_n * 0.72 + mid_n * 0.28);
        meadow = meadow * (0.88 + fine_n * 0.22);
        meadow = meadow * (0.94 + wave * 0.13);
        base = mix(base, meadow, is_grass);
    } else if (is_top > 0.5) {
        let grain = vnoise(wp.xz * 3.4) * 0.6 + vnoise(wp.xz * 8.5) * 0.4;
        base = base * (0.91 + grain * 0.16);
    } else {
        let strata = sin(wp.y * 4.2 + vnoise(wp.xz * 0.55) * 2.4) * 0.5 + 0.5;
        base = base * (0.84 + strata * 0.24);
    }

    let sh = sample_shadow(in.world_pos, n);
    let shadow_amb = mix(vec3<f32>(0.36, 0.40, 0.48), vec3<f32>(0.44, 0.44, 0.44), sh);
    let lit = base * (shadow_amb + ndl * 0.72 * sh) + vec3<f32>(0.10, 0.14, 0.20) * ndr;
    if (in.rise_alpha < 0.02) {
        discard;
    }
    if(is_top<=0.0){return vec4<f32>(lit,in.rise_alpha);}
    // Read four nearby buckets, independent of how many books died this wave.
    var wet=0.0;
    let cell=vec2<i32>(floor(wp.xz*0.5-0.5));
    for(var j=0;j<2;j++){
        for(var i=0;i<2;i++){
            let key=(cell+vec2<i32>(i,j)) & vec2<i32>(15);
            let stain=u.stains[key.y*16+key.x];
            let age=u.time_pad.x-stain.z;
            let d=wp.xz-stain.xy;
            if (stain.w<=0.0 || age>11.0 || dot(d,d)>1.0){continue;}
            let p=d/max(0.06,stain.w*smoothstep(-0.02,0.19,age));
            let noisy=length(p)+vnoise(p*5.4)*0.61;
            let body=1.0-smoothstep(1.03,1.12,noisy);
            let spray=step(0.77,vnoise(p*9.0))*step(length(p),1.55);
            wet=max(wet,max(body,spray)*(1.0-smoothstep(6.0,11.0,age)));
        }
    }
    let ink=vec3<f32>(0.009,0.004,0.018)+vec3<f32>(0.03,0.012,0.042)*step(0.73,vnoise(wp.xz*6.0));
    let uv=wp.xz+127.5;
    let ij=vec2<i32>(floor(uv));
    let f=fract(uv);
    let pool=mix(mix(ink_at(ij),ink_at(ij+vec2<i32>(1,0)),f.x),
                 mix(ink_at(ij+vec2<i32>(0,1)),ink_at(ij+vec2<i32>(1)),f.x),f.y);
    if(pool.x<=0.0 && wet<=0.0){return vec4<f32>(lit,in.rise_alpha);}
    let edge=pool.x+0.24*vnoise(wp.xz*5.2);
    let coverage=max(wet,smoothstep(0.30,0.43,edge));
    let ripple=vnoise(wp.xz*3.0+u.time_pad.x*0.75);
    let gloss=vec3<f32>(0.135,0.105,0.19)*smoothstep(0.72,0.81,ripple)*smoothstep(0.02,0.5,pool.y);
    return vec4<f32>(mix(lit,ink+gloss,coverage*is_top), in.rise_alpha);
}
"#;
