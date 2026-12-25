//! Directional Sun Shadow Map (2048x2048 Depth32Float, 2x2 PCF).
//! Renders 3D terrain, 3D diorama meshes (Great Book, trees, portals), 2D sprite-baked towers,
//! and 2D sprite-baked monster books into a shared world-space shadow map.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

pub const SHADOW_MAP_SIZE: u32 = 2048;

pub const SUN_DIR_RAW: [f32; 3] = [0.55, 0.80, 0.35];

pub fn sun_dir_normalized() -> [f32; 3] {
    let [x, y, z] = SUN_DIR_RAW;
    let len = (x * x + y * y + z * z).sqrt();
    [x / len, y / len, z / len]
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct ShadowUniforms {
    pub light_vp: [[f32; 4]; 4],
    pub sun_dir: [f32; 4], // xyz = normalized sun dir, w = 1.0 / SHADOW_MAP_SIZE
    pub params: [f32; 4],  // x = bias, y = normal_bias, z = strength, w = half_extent
}

fn cross3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn norm3(v: [f32; 3]) -> [f32; 3] {
    let l = dot3(v, v).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
}

pub fn build_light_vp(center: [f32; 3], half_extent: f32) -> [[f32; 4]; 4] {
    let sun = sun_dir_normalized();
    let forward = [-sun[0], -sun[1], -sun[2]];
    let right = norm3(cross3(forward, [0.0, 1.0, 0.0]));
    let up = cross3(right, forward);

    // Snap center in light-space to shadow texel grid to prevent shadow shimmer while panning
    let texel_world = (2.0 * half_extent) / SHADOW_MAP_SIZE as f32;
    let cx = (dot3(center, right) / texel_world).round() * texel_world;
    let cy = (dot3(center, up) / texel_world).round() * texel_world;
    let cz = dot3(center, forward);
    let snapped_center = [
        right[0] * cx + up[0] * cy + forward[0] * cz,
        right[1] * cx + up[1] * cy + forward[1] * cz,
        right[2] * cx + up[2] * cy + forward[2] * cz,
    ];

    let eye = [
        snapped_center[0] + sun[0] * 60.0,
        snapped_center[1] + sun[1] * 60.0,
        snapped_center[2] + sun[2] * 60.0,
    ];

    let near = -80.0_f32;
    let far = 180.0_f32;
    let inv_w = 1.0 / half_extent;
    let inv_h = 1.0 / half_extent;
    let inv_d = 1.0 / (far - near);

    let ex = dot3(right, eye);
    let ey = dot3(up, eye);
    let ez = dot3(forward, eye);

    // Column-major matrix mapping world pos -> clip space (x,y in [-1,1], z in [0,1])
    [
        [right[0] * inv_w, up[0] * inv_h, forward[0] * inv_d, 0.0],
        [right[1] * inv_w, up[1] * inv_h, forward[1] * inv_d, 0.0],
        [right[2] * inv_w, up[2] * inv_h, forward[2] * inv_d, 0.0],
        [
            -ex * inv_w,
            -ey * inv_h,
            (-ez - near) * inv_d,
            1.0,
        ],
    ]
}

const SHADOW_TERRAIN_WGSL: &str = r#"
struct ShadowUniforms {
    light_vp: mat4x4<f32>,
    sun_dir: vec4<f32>,
    params: vec4<f32>,
};
@group(0) @binding(0) var<uniform> su: ShadowUniforms;

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) _normal: vec3<f32>,
    @location(2) _color: vec3<f32>,
) -> @builtin(position) vec4<f32> {
    return su.light_vp * vec4<f32>(pos, 1.0);
}
"#;

const SHADOW_DIORAMA_WGSL: &str = r#"
struct ShadowUniforms {
    light_vp: mat4x4<f32>,
    sun_dir: vec4<f32>,
    params: vec4<f32>,
};
@group(0) @binding(0) var<uniform> su: ShadowUniforms;

fn rot_x(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a); let s = sin(a);
    return vec3<f32>(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}
fn rot_y(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a); let s = sin(a);
    return vec3<f32>(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}
fn rot_z(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a); let s = sin(a);
    return vec3<f32>(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
}

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) _normal: vec3<f32>,
    @location(2) inst_pos: vec4<f32>,
    @location(3) inst_scale_yaw: vec4<f32>,
    @location(4) inst_rot_xz: vec4<f32>,
    @location(5) _inst_col: vec4<f32>,
) -> @builtin(position) vec4<f32> {
    let scaled = pos * inst_scale_yaw.xyz;
    let pitched = rot_x(scaled, inst_rot_xz.x);
    let rolled = rot_z(pitched, inst_rot_xz.y);
    let rotated = rot_y(rolled, inst_scale_yaw.w);
    let wp = rotated + inst_pos.xyz;
    return su.light_vp * vec4<f32>(wp, 1.0);
}
"#;

const SHADOW_TOWERS_WGSL: &str = r#"
struct ShadowUniforms {
    light_vp: mat4x4<f32>,
    sun_dir: vec4<f32>,
    params: vec4<f32>,
};
@group(0) @binding(0) var<uniform> su: ShadowUniforms;

struct TowerRenderUniforms {
    view_proj: mat4x4<f32>,
    cam_pos: vec4<f32>,
    time_pad: vec4<f32>,
};
struct Tower2DInstance {
    pos_scale: vec4<f32>,
    anim: vec4<f32>,
    info: vec4<u32>,
};
struct GpuTower {
    pos_range: vec4<f32>,
    stats: vec4<f32>,
    ammo_aim: vec4<f32>,
    flags: vec4<u32>,
};

@group(1) @binding(0) var<uniform> u: TowerRenderUniforms;
@group(1) @binding(1) var<storage, read> instances: array<Tower2DInstance>;
@group(1) @binding(2) var<storage, read> gpu_towers: array<GpuTower>;
@group(1) @binding(3) var atlas_tex: texture_2d_array<f32>;
@group(1) @binding(4) var atlas_samp: sampler;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) atlas_uv: vec2<f32>,
    @location(1) @interpolate(flat) kind: u32,
};

@vertex
fn vs_main(
    @builtin(instance_index) inst_idx: u32,
    @location(0) quad_uv: vec2<f32>,
) -> VsOut {
    let inst = instances[inst_idx];
    let kind = min(inst.info.x, 11u);
    let gpu_idx = inst.info.y;

    var heat = 0.0;
    var recoil = 0.0;
    if (kind < 7u && gpu_idx < 512u) {
        let gt = gpu_towers[gpu_idx];
        let cooldown = max(gt.stats.w, 0.0);
        let fire_rate = max(gt.stats.y, 0.2);
        let cycle = clamp(cooldown * fire_rate, 0.0, 1.0);
        heat = clamp(cycle * 1.35, 0.0, 1.0);
        recoil = pow(cycle, 2.0);
    }

    let rise = inst.anim.x;
    let ease = rise * rise * (3.0 - 2.0 * rise);
    let y_off = -ease * 2.35;
    let scale = inst.pos_scale.w;

    let center = vec3<f32>(
        inst.pos_scale.x,
        inst.pos_scale.y + y_off + scale * 0.40,
        inst.pos_scale.z
    );

    let to_sun = normalize(su.sun_dir.xyz);
    var right = cross(vec3<f32>(0.0, 1.0, 0.0), to_sun);
    if (dot(right, right) < 0.0001) {
        right = vec3<f32>(1.0, 0.0, 0.0);
    } else {
        right = normalize(right);
    }
    let up = cross(to_sun, right);
    let wp = center + right * (quad_uv.x * scale) + up * (quad_uv.y * scale);

    let sun_yaw = atan2(to_sun.x, to_sun.z);
    let norm_yaw = fract(sun_yaw / 6.283185 + 2.0);
    let angle_idx = u32(round(norm_yaw * 8.0)) % 8u;

    let t = u.time_pad.x;
    var frame_f = fract(t * 0.55 + inst.anim.z) * 24.0;
    if (kind == 0u) {
        frame_f = fract(t * (0.28 + heat * 1.35) + inst.anim.z) * 24.0;
    } else if (kind == 1u || kind == 2u || kind == 3u) {
        frame_f = recoil * 23.0;
    } else if (kind == 4u) {
        frame_f = heat * 23.0;
    } else if (kind == 6u) {
        frame_f = fract(t * 0.90 + inst.anim.z) * 24.0;
    }
    if (kind >= 9u) { frame_f = inst.anim.z; }
    let frame = u32(frame_f) % 24u;

    let u_cell = (f32(frame) + (quad_uv.x + 0.5)) / 24.0;
    let v_cell = (f32(angle_idx) + (0.5 - quad_uv.y)) / 8.0;

    var out: VsOut;
    out.clip_pos = su.light_vp * vec4<f32>(wp, 1.0);
    out.atlas_uv = vec2<f32>(u_cell, v_cell);
    out.kind = kind;
    return out;
}

@fragment
fn fs_main(in: VsOut) {
    let texel = textureSample(atlas_tex, atlas_samp, in.atlas_uv, i32(in.kind));
    if (texel.a < 0.35) {
        discard;
    }
}
"#;

const SHADOW_BOOKS_WGSL: &str = r#"
struct ShadowUniforms {
    light_vp: mat4x4<f32>,
    sun_dir: vec4<f32>,
    params: vec4<f32>,
};
@group(0) @binding(0) var<uniform> su: ShadowUniforms;

struct BookRenderUniforms {
    view_proj: mat4x4<f32>,
    cam_pos: vec4<f32>,
    time_pad: vec4<f32>,
};
struct GpuBook {
    pos_yaw: vec4<f32>,
    vel_phase: vec4<f32>,
    scale_mass: vec4<f32>,
    rot_status: vec4<f32>,
    wet_flash_hp: vec4<f32>,
    color_flags: vec4<u32>,
};

@group(1) @binding(0) var<uniform> u: BookRenderUniforms;
@group(1) @binding(1) var<storage, read> books: array<GpuBook>;
@group(1) @binding(2) var<storage, read> alive_indices: array<u32>;
@group(1) @binding(3) var atlas_tex: texture_2d_array<f32>;
@group(1) @binding(4) var atlas_samp: sampler;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) atlas_uv: vec2<f32>,
    @location(1) @interpolate(flat) species: u32,
};

@vertex
fn vs_main(
    @builtin(instance_index) inst_idx: u32,
    @location(0) quad_uv: vec2<f32>,
) -> VsOut {
    let book_id = alive_indices[inst_idx];
    let b = books[book_id];
    let species = b.color_flags.w & 0xffu;
    let is_boss = (b.color_flags.y & 16u) != 0u;
    let bloat = f32((b.color_flags.w >> 8u) & 0xfffu);
    let bloat_sc = 1.0 + min(bloat * 0.04, 1.2);
    let size = select(1.45, 2.55, is_boss) * max(b.scale_mass.x, 0.7) * bloat_sc;

    let center = b.pos_yaw.xyz + vec3<f32>(0.0, size * 0.25, 0.0);
    let to_sun = normalize(su.sun_dir.xyz);
    var right = cross(vec3<f32>(0.0, 1.0, 0.0), to_sun);
    if (dot(right, right) < 0.0001) {
        right = vec3<f32>(1.0, 0.0, 0.0);
    } else {
        right = normalize(right);
    }
    let up = cross(to_sun, right);
    let wp = center + right * (quad_uv.x * size) + up * (quad_uv.y * size);

    let sun_yaw = atan2(to_sun.x, to_sun.z);
    let rel_yaw = fract((sun_yaw - b.pos_yaw.w) / 6.283185 + 2.0);
    let angle_idx = u32(round(rel_yaw * 8.0)) % 8u;
    let frame = u32(fract(b.vel_phase.w / 6.283185) * 24.0) % 24u;

    let u_cell = (f32(frame) + (quad_uv.x + 0.5)) / 24.0;
    let v_cell = (f32(angle_idx) + (0.5 - quad_uv.y)) / 8.0;

    var out: VsOut;
    out.clip_pos = su.light_vp * vec4<f32>(wp, 1.0);
    out.atlas_uv = vec2<f32>(u_cell, v_cell);
    out.species = min(species, 5u);
    return out;
}

@fragment
fn fs_main(in: VsOut) {
    let texel = textureSample(atlas_tex, atlas_samp, in.atlas_uv, i32(in.species));
    if (texel.a < 0.35) {
        discard;
    }
}
"#;

pub struct ShadowMap {
    pub depth_tex: wgpu::Texture,
    pub depth_view: wgpu::TextureView,
    pub ubuf: wgpu::Buffer,
    pub pass_bgl: wgpu::BindGroupLayout,
    pub pass_bg: wgpu::BindGroup,
    pub recv_bgl: wgpu::BindGroupLayout,
    pub recv_bg: wgpu::BindGroup,
    pub terrain_pipeline: wgpu::RenderPipeline,
    pub diorama_pipeline: wgpu::RenderPipeline,
    pub towers_pipeline: wgpu::RenderPipeline,
    pub books_pipeline: wgpu::RenderPipeline,
}

impl ShadowMap {
    pub fn new(
        device: &wgpu::Device,
        towers_bgl: &wgpu::BindGroupLayout,
        books_bgl: &wgpu::BindGroupLayout,
    ) -> Self {
        let depth_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sun_shadow_map"),
            size: wgpu::Extent3d {
                width: SHADOW_MAP_SIZE,
                height: SHADOW_MAP_SIZE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let depth_view = depth_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let cmp_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sun_shadow_cmp_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            compare: Some(wgpu::CompareFunction::LessEqual),
            ..Default::default()
        });

        let sun = sun_dir_normalized();
        let ubuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("shadow_ubuf"),
            contents: bytemuck::bytes_of(&ShadowUniforms {
                light_vp: build_light_vp([0.0, 0.0, 0.0], 45.0),
                sun_dir: [sun[0], sun[1], sun[2], 1.0 / SHADOW_MAP_SIZE as f32],
                params: [0.0014, 0.05, 0.56, 45.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let pass_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("shadow_pass_bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let pass_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("shadow_pass_bg"),
            layout: &pass_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: ubuf.as_entire_binding(),
            }],
        });

        let recv_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("shadow_recv_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Comparison),
                    count: None,
                },
            ],
        });
        let recv_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("shadow_recv_bg"),
            layout: &recv_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: ubuf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&cmp_sampler),
                },
            ],
        });

        let depth_state = Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth32Float,
            depth_write_enabled: true,
            depth_compare: wgpu::CompareFunction::LessEqual,
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState {
                constant: 2,
                slope_scale: 1.5,
                clamp: 0.0,
            },
        });

        let terrain_sm = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("shadow_terrain_wgsl"),
            source: wgpu::ShaderSource::Wgsl(SHADOW_TERRAIN_WGSL.into()),
        });
        let terrain_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("shadow_terrain_pl"),
            bind_group_layouts: &[&pass_bgl],
            push_constant_ranges: &[],
        });
        let terrain_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow_terrain_pipeline"),
            layout: Some(&terrain_pl),
            vertex: wgpu::VertexState {
                module: &terrain_sm,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: 36,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &[
                        wgpu::VertexAttribute {
                            offset: 0,
                            shader_location: 0,
                            format: wgpu::VertexFormat::Float32x3,
                        },
                        wgpu::VertexAttribute {
                            offset: 12,
                            shader_location: 1,
                            format: wgpu::VertexFormat::Float32x3,
                        },
                        wgpu::VertexAttribute {
                            offset: 24,
                            shader_location: 2,
                            format: wgpu::VertexFormat::Float32x3,
                        },
                    ],
                }],
                compilation_options: Default::default(),
            },
            fragment: None,
            primitive: wgpu::PrimitiveState {
                cull_mode: Some(wgpu::Face::Back),
                ..Default::default()
            },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let diorama_sm = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("shadow_diorama_wgsl"),
            source: wgpu::ShaderSource::Wgsl(SHADOW_DIORAMA_WGSL.into()),
        });
        let diorama_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow_diorama_pipeline"),
            layout: Some(&terrain_pl),
            vertex: wgpu::VertexState {
                module: &diorama_sm,
                entry_point: Some("vs_main"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: 24,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &[
                            wgpu::VertexAttribute {
                                offset: 0,
                                shader_location: 0,
                                format: wgpu::VertexFormat::Float32x3,
                            },
                            wgpu::VertexAttribute {
                                offset: 12,
                                shader_location: 1,
                                format: wgpu::VertexFormat::Float32x3,
                            },
                        ],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: 64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &[
                            wgpu::VertexAttribute {
                                offset: 0,
                                shader_location: 2,
                                format: wgpu::VertexFormat::Float32x4,
                            },
                            wgpu::VertexAttribute {
                                offset: 16,
                                shader_location: 3,
                                format: wgpu::VertexFormat::Float32x4,
                            },
                            wgpu::VertexAttribute {
                                offset: 32,
                                shader_location: 4,
                                format: wgpu::VertexFormat::Float32x4,
                            },
                            wgpu::VertexAttribute {
                                offset: 48,
                                shader_location: 5,
                                format: wgpu::VertexFormat::Float32x4,
                            },
                        ],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: None,
            primitive: wgpu::PrimitiveState {
                cull_mode: Some(wgpu::Face::Back),
                ..Default::default()
            },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let towers_sm = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("shadow_towers_wgsl"),
            source: wgpu::ShaderSource::Wgsl(SHADOW_TOWERS_WGSL.into()),
        });
        let towers_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("shadow_towers_pl"),
            bind_group_layouts: &[&pass_bgl, towers_bgl],
            push_constant_ranges: &[],
        });
        let towers_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow_towers_pipeline"),
            layout: Some(&towers_pl),
            vertex: wgpu::VertexState {
                module: &towers_sm,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: 8,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &[wgpu::VertexAttribute {
                        offset: 0,
                        shader_location: 0,
                        format: wgpu::VertexFormat::Float32x2,
                    }],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &towers_sm,
                entry_point: Some("fs_main"),
                targets: &[],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: depth_state.clone(),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let books_sm = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("shadow_books_wgsl"),
            source: wgpu::ShaderSource::Wgsl(SHADOW_BOOKS_WGSL.into()),
        });
        let books_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("shadow_books_pl"),
            bind_group_layouts: &[&pass_bgl, books_bgl],
            push_constant_ranges: &[],
        });
        let books_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("shadow_books_pipeline"),
            layout: Some(&books_pl),
            vertex: wgpu::VertexState {
                module: &books_sm,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: 8,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &[wgpu::VertexAttribute {
                        offset: 0,
                        shader_location: 0,
                        format: wgpu::VertexFormat::Float32x2,
                    }],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &books_sm,
                entry_point: Some("fs_main"),
                targets: &[],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: depth_state,
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        Self {
            depth_tex,
            depth_view,
            ubuf,
            pass_bgl,
            pass_bg,
            recv_bgl,
            recv_bg,
            terrain_pipeline,
            diorama_pipeline,
            towers_pipeline,
            books_pipeline,
        }
    }

    pub fn update(&self, queue: &wgpu::Queue, center: [f32; 3], half_extent: f32) {
        let sun = sun_dir_normalized();
        queue.write_buffer(
            &self.ubuf,
            0,
            bytemuck::bytes_of(&ShadowUniforms {
                light_vp: build_light_vp(center, half_extent),
                sun_dir: [sun[0], sun[1], sun[2], 1.0 / SHADOW_MAP_SIZE as f32],
                params: [0.0014, 0.05, 0.56, half_extent],
            }),
        );
    }
}
