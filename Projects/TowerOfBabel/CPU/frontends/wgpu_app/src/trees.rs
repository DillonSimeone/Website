//! Florasynth-inspired procedural branching trees & swaying instanced leaf clusters.
//! Generates tapered 3-level recursive trunks, primary limbs, and delicate outer twigs
//! (Silver Birch for Plains/Ruins, Broadleaf Oak for Ocean, Alpine Pine for Mountains),
//! crowned with crossed botanical leaf-cluster cards that flutter in the directional wind.

use bytemuck::{Pod, Zeroable};
use tower_of_babel::rng::Mulberry32;
use tower_of_babel::world::{BiomeId, CellType, World, CHUNK_CELLS};
use wgpu::util::DeviceExt;

const MAX_TREE_BARK_VERTS: usize = 96_000;
const MAX_LEAF_INSTANCES: usize = 48_000;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct TreeBarkVertex {
    pos: [f32; 3],
    normal: [f32; 3],
    color: [f32; 3],
    bark_kind: f32, // 0.0 = birch (white w/ lenticels), 1.0 = oak, 2.0 = pine
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct LeafQuadVert {
    pos: [f32; 3],
    uv: [f32; 2],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct LeafInstance {
    pos_yaw: [f32; 4],    // xyz = world pos, w = yaw
    scale_tilt: [f32; 4], // x = size, y = pitch, z = roll, w = sway_weight
    color_seed: [f32; 4], // rgb = linear leaf color, w = species (0 birch, 1 oak, 2 pine)
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct TreeUniforms {
    view_proj: [[f32; 4]; 4],
    wind: [f32; 4], // x: dir.x, y: dir.y, z: speed, w: time
}

const BARK_SHADER: &str = r#"
struct TreeUniforms {
    view_proj: mat4x4<f32>,
    wind: vec4<f32>,
};
@group(0) @binding(0) var<uniform> u: TreeUniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
    @location(2) world_pos: vec3<f32>,
    @location(3) bark_kind: f32,
};

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
    @location(3) bark_kind: f32,
) -> VsOut {
    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(pos, 1.0);
    out.normal = normal;
    out.color = color;
    out.world_pos = pos;
    out.bark_kind = bark_kind;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let sun = normalize(vec3<f32>(0.55, 0.80, 0.35));
    let n = normalize(in.normal);
    let ndl = max(dot(n, sun), 0.0);
    var col = in.color;
    // Papery Silver Birch dark horizontal lenticel bands!
    if (in.bark_kind < 0.5) {
        let band = sin(in.world_pos.y * 26.0 + sin(in.world_pos.x * 14.0 + in.world_pos.z * 11.0) * 1.8);
        let mark = smoothstep(0.76, 0.94, band);
        col = mix(col, vec3<f32>(0.11, 0.10, 0.09), mark * 0.72);
    } else {
        let grain = sin(in.world_pos.y * 12.0 + in.world_pos.x * 22.0) * 0.06;
        col = col * (0.94 + grain);
    }
    let lit = col * (0.42 + ndl * 0.74);
    return vec4<f32>(lit, 1.0);
}
"#;

const LEAF_SHADER: &str = r#"
struct TreeUniforms {
    view_proj: mat4x4<f32>,
    wind: vec4<f32>,
};
@group(0) @binding(0) var<uniform> u: TreeUniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) color: vec3<f32>,
    @location(2) species: f32,
    @location(3) shade: f32,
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

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) inst_pos_yaw: vec4<f32>,
    @location(3) inst_scale_tilt: vec4<f32>,
    @location(4) inst_col_sp: vec4<f32>,
) -> VsOut {
    let wdir = normalize(u.wind.xy + vec2<f32>(0.0001, 0.0));
    let wspd = u.wind.z;
    let time = u.wind.w;
    let p = inst_pos_yaw.xyz;
    let proj = dot(p.xz, wdir);
    let gust = sin(proj * 0.28 - time * (2.0 + wspd * 1.1)) * 0.65
             + sin(p.x * 2.1 + p.z * 1.7 + time * 4.2) * 0.35;
    let flutter = gust * 0.14 * wspd * inst_scale_tilt.w;

    let scaled = pos * inst_scale_tilt.x;
    let r = rot_y(
        rot_z(rot_x(scaled, inst_scale_tilt.y + flutter), inst_scale_tilt.z + flutter * 0.6),
        inst_pos_yaw.w,
    );
    let sway = vec3<f32>(wdir.x * flutter * 0.55, abs(flutter) * 0.12, wdir.y * flutter * 0.55);
    let wp = p + r + sway;

    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.uv = uv;
    out.color = inst_col_sp.rgb;
    out.species = inst_col_sp.w;
    out.shade = 0.84 + 0.24 * clamp(uv.y * 0.6 + 0.4, 0.0, 1.0) + max(gust, 0.0) * 0.10;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    // Procedural botanical leaf-twig cluster cutout (5 overlapping leaflets per card!)
    let p = in.uv * 2.0 - vec2<f32>(1.0, 1.0);
    var d = 10.0;
    if (in.species > 1.5) {
        // Pine needle fan cluster
        let a = atan2(p.y + 0.55, p.x);
        let r = length(vec2<f32>(p.x * 1.15, (p.y + 0.25) * 0.95));
        let needles = 0.72 + 0.18 * sin(a * 14.0);
        d = r - needles;
    } else {
        // Birch / Oak 5-leaflet sprig silhouette
        let c0 = length(vec2<f32>(p.x * 1.45, (p.y - 0.38) * 1.35)) - 0.52;
        let c1 = length(vec2<f32>((p.x - 0.42) * 1.45, (p.y - 0.05) * 1.55)) - 0.46;
        let c2 = length(vec2<f32>((p.x + 0.42) * 1.45, (p.y - 0.05) * 1.55)) - 0.46;
        let c3 = length(vec2<f32>((p.x - 0.28) * 1.50, (p.y + 0.40) * 1.55)) - 0.42;
        let c4 = length(vec2<f32>((p.x + 0.28) * 1.50, (p.y + 0.40) * 1.55)) - 0.42;
        d = min(c0, min(min(c1, c2), min(c3, c4)));
    }
    if (d > 0.0) {
        discard;
    }
    let edge_glow = smoothstep(-0.32, 0.0, d) * 0.16;
    let col = in.color * (in.shade + edge_glow);
    return vec4<f32>(col, 1.0);
}
"#;

fn srgb3(c: [f32; 3]) -> [f32; 3] {
    [c[0].powf(2.2), c[1].powf(2.2), c[2].powf(2.2)]
}

fn norm3(v: [f32; 3]) -> [f32; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
}

fn cross3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn push_tapered_seg(
    verts: &mut Vec<TreeBarkVertex>,
    p0: [f32; 3],
    p1: [f32; 3],
    r0: f32,
    r1: f32,
    sides: usize,
    color: [f32; 3],
    bark_kind: f32,
) {
    if verts.len() + sides * 6 > MAX_TREE_BARK_VERTS {
        return;
    }
    let axis = norm3([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
    let ref_v = if axis[1].abs() < 0.92 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
    let u = norm3(cross3(axis, ref_v));
    let v = cross3(axis, u);

    for i in 0..sides {
        let a0 = (i as f32 / sides as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / sides as f32) * std::f32::consts::TAU;
        let n0 = [u[0] * a0.cos() + v[0] * a0.sin(), u[1] * a0.cos() + v[1] * a0.sin(), u[2] * a0.cos() + v[2] * a0.sin()];
        let n1 = [u[0] * a1.cos() + v[0] * a1.sin(), u[1] * a1.cos() + v[1] * a1.sin(), u[2] * a1.cos() + v[2] * a1.sin()];
        let b0 = [p0[0] + n0[0] * r0, p0[1] + n0[1] * r0, p0[2] + n0[2] * r0];
        let b1 = [p0[0] + n1[0] * r0, p0[1] + n1[1] * r0, p0[2] + n1[2] * r0];
        let t0 = [p1[0] + n0[0] * r1, p1[1] + n0[1] * r1, p1[2] + n0[2] * r1];
        let t1 = [p1[0] + n1[0] * r1, p1[1] + n1[1] * r1, p1[2] + n1[2] * r1];
        verts.push(TreeBarkVertex { pos: b0, normal: n0, color, bark_kind });
        verts.push(TreeBarkVertex { pos: b1, normal: n1, color, bark_kind });
        verts.push(TreeBarkVertex { pos: t1, normal: n1, color, bark_kind });
        verts.push(TreeBarkVertex { pos: b0, normal: n0, color, bark_kind });
        verts.push(TreeBarkVertex { pos: t1, normal: n1, color, bark_kind });
        verts.push(TreeBarkVertex { pos: t0, normal: n0, color, bark_kind });
    }
}

fn emit_leaf_sprig(
    leaves: &mut Vec<LeafInstance>,
    pos: [f32; 3],
    size: f32,
    sway_w: f32,
    species: f32,
    col_a: [f32; 3],
    col_b: [f32; 3],
    rng: &mut Mulberry32,
) {
    if leaves.len() + 3 > MAX_LEAF_INSTANCES {
        return;
    }
    let count = if species > 1.5 { 2 } else { 3 };
    for _ in 0..count {
        let mix_t = rng.next_f32();
        let c = [
            col_a[0] + (col_b[0] - col_a[0]) * mix_t,
            col_a[1] + (col_b[1] - col_a[1]) * mix_t,
            col_a[2] + (col_b[2] - col_a[2]) * mix_t,
        ];
        let jitter = size * 0.36;
        leaves.push(LeafInstance {
            pos_yaw: [
                pos[0] + (rng.next_f32() - 0.5) * jitter,
                pos[1] + (rng.next_f32() - 0.4) * jitter,
                pos[2] + (rng.next_f32() - 0.5) * jitter,
                rng.next_f32() * std::f32::consts::TAU,
            ],
            scale_tilt: [
                size * (0.78 + rng.next_f32() * 0.44),
                (rng.next_f32() - 0.5) * 0.85,
                (rng.next_f32() - 0.5) * 0.85,
                sway_w,
            ],
            color_seed: [c[0], c[1], c[2], species],
        });
    }
}

fn build_birch_or_oak(
    base: [f32; 3],
    is_birch: bool,
    height_scale: f32,
    rng: &mut Mulberry32,
    verts: &mut Vec<TreeBarkVertex>,
    leaves: &mut Vec<LeafInstance>,
) {
    let bark_col = if is_birch { srgb3([0.82, 0.80, 0.76]) } else { srgb3([0.36, 0.24, 0.15]) };
    let bark_kind = if is_birch { 0.0 } else { 1.0 };
    let leaf_a = if is_birch { srgb3([0.44, 0.62, 0.14]) } else { srgb3([0.20, 0.48, 0.20]) };
    let leaf_b = if is_birch { srgb3([0.66, 0.72, 0.18]) } else { srgb3([0.34, 0.64, 0.26]) };
    let species = if is_birch { 0.0 } else { 1.0 };

    // 4-segment gently curving main trunk with gravitropism
    let segs = 4usize;
    let total_h = (2.65 + height_scale * 1.15) * if is_birch { 1.12 } else { 0.94 };
    let seg_h = total_h / segs as f32;
    let base_r = if is_birch { 0.088 } else { 0.135 };
    let mut cur = base;
    let mut dir = norm3([(rng.next_f32() - 0.5) * 0.16, 1.0, (rng.next_f32() - 0.5) * 0.16]);

    for s in 0..segs {
        let u0 = s as f32 / segs as f32;
        let u1 = (s + 1) as f32 / segs as f32;
        let r0 = base_r * (1.0 - u0 * 0.68);
        let r1 = base_r * (1.0 - u1 * 0.68);
        let next = [cur[0] + dir[0] * seg_h, cur[1] + dir[1] * seg_h, cur[2] + dir[2] * seg_h];
        push_tapered_seg(verts, cur, next, r0, r1, 6, bark_col, bark_kind);

        // Spawn ascending primary branches from upper 75% of trunk
        if s >= 1 {
            let b_count = if s == segs - 1 { 4 } else { 3 };
            for bi in 0..b_count {
                let az = (bi as f32 / b_count as f32) * std::f32::consts::TAU
                    + s as f32 * 1.25
                    + (rng.next_f32() - 0.5) * 0.55;
                let elev = if is_birch { 0.68 + rng.next_f32() * 0.35 } else { 0.45 + rng.next_f32() * 0.35 };
                let b_len = total_h * (0.34 - u1 * 0.10) * (0.78 + rng.next_f32() * 0.42);
                let b_dir = norm3([az.cos() * (1.0 - elev * 0.35), elev, az.sin() * (1.0 - elev * 0.35)]);
                let b_mid = [
                    next[0] + b_dir[0] * b_len * 0.52,
                    next[1] + b_dir[1] * b_len * 0.52,
                    next[2] + b_dir[2] * b_len * 0.52,
                ];
                // Gravitropism curves outer branch slightly upward
                let b_end = [
                    b_mid[0] + b_dir[0] * b_len * 0.48,
                    b_mid[1] + (b_dir[1] + 0.16) * b_len * 0.48,
                    b_mid[2] + b_dir[2] * b_len * 0.48,
                ];
                let br0 = r1 * 0.56;
                let br1 = br0 * 0.45;
                push_tapered_seg(verts, next, b_mid, br0, br1, 4, bark_col, bark_kind);
                push_tapered_seg(verts, b_mid, b_end, br1, br1 * 0.45, 4, bark_col, bark_kind);

                // Secondary fine twigs + leafy sprigs at outer nodes!
                for ti in 0..2 {
                    let t_az = az + if ti == 0 { 0.68 } else { -0.68 };
                    let t_len = b_len * 0.44;
                    let t_end = [
                        b_mid[0] + t_az.cos() * t_len * 0.78,
                        b_mid[1] + t_len * 0.65,
                        b_mid[2] + t_az.sin() * t_len * 0.78,
                    ];
                    push_tapered_seg(verts, b_mid, t_end, br1 * 0.7, br1 * 0.25, 3, bark_col, bark_kind);
                    emit_leaf_sprig(leaves, t_end, 0.56, 0.7 + u1 * 0.5, species, leaf_a, leaf_b, rng);
                }
                emit_leaf_sprig(leaves, b_end, 0.64, 0.8 + u1 * 0.5, species, leaf_a, leaf_b, rng);
            }
        }
        cur = next;
        dir = norm3([
            dir[0] + (rng.next_f32() - 0.5) * 0.14,
            (dir[1] + 0.12).min(1.0),
            dir[2] + (rng.next_f32() - 0.5) * 0.14,
        ]);
    }
    // Crown apex sprigs
    emit_leaf_sprig(leaves, cur, 0.68, 1.35, species, leaf_a, leaf_b, rng);
}

fn build_alpine_pine(
    base: [f32; 3],
    height_scale: f32,
    rng: &mut Mulberry32,
    verts: &mut Vec<TreeBarkVertex>,
    leaves: &mut Vec<LeafInstance>,
) {
    let bark_col = srgb3([0.32, 0.20, 0.13]);
    let leaf_a = srgb3([0.11, 0.28, 0.18]);
    let leaf_b = srgb3([0.20, 0.44, 0.26]);
    let total_h = 3.1 + height_scale * 1.25;
    let top = [base[0], base[1] + total_h, base[2]];
    push_tapered_seg(verts, base, top, 0.11, 0.025, 5, bark_col, 2.0);

    // 5 whorled tiers of gently drooping conifer branches
    for tier in 0..5 {
        let u = 0.26 + (tier as f32 / 4.0) * 0.68;
        let y = base[1] + total_h * u;
        let b_len = (1.05 - u * 0.76).max(0.24) * (0.9 + height_scale * 0.22);
        let b_count = if tier < 3 { 5 } else { 4 };
        for bi in 0..b_count {
            let az = (bi as f32 / b_count as f32) * std::f32::consts::TAU + tier as f32 * 0.65;
            let start = [base[0], y, base[2]];
            let end = [base[0] + az.cos() * b_len, y - b_len * 0.18, base[2] + az.sin() * b_len];
            push_tapered_seg(verts, start, end, 0.036 * (1.0 - u * 0.5), 0.012, 3, bark_col, 2.0);
            emit_leaf_sprig(leaves, end, 0.58 * (1.12 - u * 0.35), 0.5 + u * 0.7, 2.0, leaf_a, leaf_b, rng);
        }
    }
    emit_leaf_sprig(leaves, top, 0.48, 1.3, 2.0, leaf_a, leaf_b, rng);
}

pub struct TreeRenderer {
    bark_pipeline: wgpu::RenderPipeline,
    leaf_pipeline: wgpu::RenderPipeline,
    ubuf: wgpu::Buffer,
    bg: wgpu::BindGroup,
    bark_vbuf: wgpu::Buffer,
    bark_vert_count: u32,
    leaf_vbuf: wgpu::Buffer,
    leaf_ibuf: wgpu::Buffer,
    leaf_index_count: u32,
    leaf_inst_buf: wgpu::Buffer,
    leaf_inst_count: u32,
}

impl TreeRenderer {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let ubuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("tree_ubuf"),
            contents: bytemuck::bytes_of(&TreeUniforms {
                view_proj: [[0.0; 4]; 4],
                wind: [0.82, 0.57, 1.2, 0.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: ubuf.as_entire_binding(),
            }],
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });

        let bark_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("tree_bark_shader"),
            source: wgpu::ShaderSource::Wgsl(BARK_SHADER.into()),
        });
        let bark_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("tree_bark_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &bark_shader,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<TreeBarkVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![
                        0 => Float32x3, 1 => Float32x3, 2 => Float32x3, 3 => Float32
                    ],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &bark_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: true,
                depth_compare: wgpu::CompareFunction::Less,
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        // Two crossed quads per leaf sprig so foliage has full 3D volume from every camera angle!
        let leaf_verts = [
            LeafQuadVert { pos: [-0.5, -0.5, 0.0], uv: [0.0, 0.0] },
            LeafQuadVert { pos: [0.5, -0.5, 0.0], uv: [1.0, 0.0] },
            LeafQuadVert { pos: [0.5, 0.5, 0.0], uv: [1.0, 1.0] },
            LeafQuadVert { pos: [-0.5, 0.5, 0.0], uv: [0.0, 1.0] },
            LeafQuadVert { pos: [0.0, -0.5, -0.5], uv: [0.0, 0.0] },
            LeafQuadVert { pos: [0.0, -0.5, 0.5], uv: [1.0, 0.0] },
            LeafQuadVert { pos: [0.0, 0.5, 0.5], uv: [1.0, 1.0] },
            LeafQuadVert { pos: [0.0, 0.5, -0.5], uv: [0.0, 1.0] },
        ];
        let leaf_indices: [u16; 12] = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
        let leaf_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("leaf_vbuf"),
            contents: bytemuck::cast_slice(&leaf_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let leaf_ibuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("leaf_ibuf"),
            contents: bytemuck::cast_slice(&leaf_indices),
            usage: wgpu::BufferUsages::INDEX,
        });

        let leaf_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("tree_leaf_shader"),
            source: wgpu::ShaderSource::Wgsl(LEAF_SHADER.into()),
        });
        let leaf_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("tree_leaf_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &leaf_shader,
                entry_point: Some("vs_main"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<LeafQuadVert>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x2],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<LeafInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![
                            2 => Float32x4, 3 => Float32x4, 4 => Float32x4
                        ],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &leaf_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: true,
                depth_compare: wgpu::CompareFunction::Less,
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let bark_vbuf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tree_bark_vbuf"),
            size: (MAX_TREE_BARK_VERTS * std::mem::size_of::<TreeBarkVertex>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let leaf_inst_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tree_leaf_inst_buf"),
            size: (MAX_LEAF_INSTANCES * std::mem::size_of::<LeafInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        Self {
            bark_pipeline,
            leaf_pipeline,
            ubuf,
            bg,
            bark_vbuf,
            bark_vert_count: 0,
            leaf_vbuf,
            leaf_ibuf,
            leaf_index_count: leaf_indices.len() as u32,
            leaf_inst_buf,
            leaf_inst_count: 0,
        }
    }

    pub fn rebuild(&mut self, queue: &wgpu::Queue, world: &World, skip_chunks: &[(i32, i32)]) {
        let mut verts = Vec::with_capacity(24_000);
        let mut leaves = Vec::with_capacity(12_000);

        for ch in world.chunks.values() {
            if ch.biome == BiomeId::Lava || skip_chunks.iter().any(|&(sx, sz)| sx == ch.cx && sz == ch.cz) {
                continue;
            }
            let seed = ((ch.cx as u32).wrapping_mul(73_856_093))
                ^ ((ch.cz as u32).wrapping_mul(19_349_663))
                ^ world.seed;
            let mut rng = Mulberry32::new(seed);

            for lz in 0..CHUNK_CELLS {
                for lx in 0..CHUNK_CELLS {
                    let r = rng.next_f32();
                    let sx = if rng.next_f32() > 0.5 { 0.62 } else { -0.62 };
                    let sz = if rng.next_f32() > 0.5 { 0.62 } else { -0.62 };
                    let h_roll = rng.next_f32();

                    // Hero-scale density (~35% fewer trees than 0.16) for crisp, airy Florasynth silhouettes!
                    if r >= 0.105 || (ch.biome == BiomeId::Ruins && r < 0.05) {
                        continue;
                    }
                    let gx = ch.base_gx + lx;
                    let gz = ch.base_gz + lz;
                    let Some(c) = world.get_cell(gx, gz) else {
                        continue;
                    };
                    if c.cell_type != CellType::Grass || c.occupied {
                        continue;
                    }
                    let (wx, wz) = World::cell_to_world(gx, gz);
                    let px = wx + sx;
                    let pz = wz + sz;
                    let py = world.get_height_at(px, pz) - 0.08;

                    let mut tree_rng = Mulberry32::new(
                        seed ^ ((gx as u32).wrapping_mul(374_761_393)) ^ ((gz as u32).wrapping_mul(668_265_263)),
                    );
                    match ch.biome {
                        BiomeId::Mountains => build_alpine_pine([px, py, pz], h_roll, &mut tree_rng, &mut verts, &mut leaves),
                        BiomeId::Ocean => build_birch_or_oak([px, py, pz], false, h_roll, &mut tree_rng, &mut verts, &mut leaves),
                        _ => build_birch_or_oak([px, py, pz], true, h_roll, &mut tree_rng, &mut verts, &mut leaves),
                    }
                }
            }
        }

        let vc = verts.len().min(MAX_TREE_BARK_VERTS);
        self.bark_vert_count = vc as u32;
        if vc > 0 {
            queue.write_buffer(&self.bark_vbuf, 0, bytemuck::cast_slice(&verts[..vc]));
        }
        let lc = leaves.len().min(MAX_LEAF_INSTANCES);
        self.leaf_inst_count = lc as u32;
        if lc > 0 {
            queue.write_buffer(&self.leaf_inst_buf, 0, bytemuck::cast_slice(&leaves[..lc]));
        }
    }

    pub fn update_uniforms(&self, queue: &wgpu::Queue, view_proj: [[f32; 4]; 4], wind_dir: [f32; 2], wind_speed: f32, time: f32) {
        queue.write_buffer(
            &self.ubuf,
            0,
            bytemuck::bytes_of(&TreeUniforms {
                view_proj,
                wind: [wind_dir[0], wind_dir[1], wind_speed, time],
            }),
        );
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        if self.bark_vert_count > 0 {
            rp.set_pipeline(&self.bark_pipeline);
            rp.set_bind_group(0, &self.bg, &[]);
            rp.set_vertex_buffer(0, self.bark_vbuf.slice(..));
            rp.draw(0..self.bark_vert_count, 0..1);
        }
        if self.leaf_inst_count > 0 {
            rp.set_pipeline(&self.leaf_pipeline);
            rp.set_bind_group(0, &self.bg, &[]);
            rp.set_vertex_buffer(0, self.leaf_vbuf.slice(..));
            rp.set_vertex_buffer(1, self.leaf_inst_buf.slice(..));
            rp.set_index_buffer(self.leaf_ibuf.slice(..), wgpu::IndexFormat::Uint16);
            rp.draw_indexed(0..self.leaf_index_count, 0, 0..self.leaf_inst_count);
        }
    }
}
