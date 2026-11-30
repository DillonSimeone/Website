//! Sky gradient + 12-slice domain-warped FBM volumetric gas clouds (ported from legacy/js/environment.js).

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct CloudUniforms {
    pub view_proj: [[f32; 4]; 4],
    pub sun_col: [f32; 4],
    pub shadow_col: [f32; 4],
    pub horizon_col: [f32; 4],
    pub time_frac: [f32; 4], // x = time, y = frac, z = 0, w = 0
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct SkyVertex {
    pos: [f32; 2],
}

const SKY_VERTS: &[SkyVertex] = &[
    SkyVertex { pos: [-1.0, -1.0] },
    SkyVertex { pos: [3.0, -1.0] },
    SkyVertex { pos: [-1.0, 3.0] },
];

const SKY_SHADER: &str = r#"
struct SkyUniforms {
    inv_view_proj: mat4x4<f32>,
    top_col: vec4<f32>,
    horizon_col: vec4<f32>,
    time_stars: vec4<f32>,
};
@group(0) @binding(0) var<uniform> u: SkyUniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) ndc: vec2<f32>,
};

@vertex
fn vs_main(@location(0) pos: vec2<f32>) -> VsOut {
    var out: VsOut;
    out.clip_pos = vec4<f32>(pos, 0.9999, 1.0);
    out.ndc = pos;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let p_near = u.inv_view_proj * vec4<f32>(in.ndc, 0.0, 1.0);
    let p_far  = u.inv_view_proj * vec4<f32>(in.ndc, 1.0, 1.0);
    let dir = normalize(p_far.xyz / p_far.w - p_near.xyz / p_near.w);
    let h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
    var col = mix(u.horizon_col.rgb, u.top_col.rgb, smoothstep(0.30, 0.85, h));
    col = mix(u.top_col.rgb * 0.55, col, smoothstep(0.05, 0.45, h));
    return vec4<f32>(col, 1.0);
}
"#;

const CLOUD_SHADER: &str = r#"
struct CloudUniforms {
    view_proj: mat4x4<f32>,
    sun_col: vec4<f32>,
    shadow_col: vec4<f32>,
    horizon_col: vec4<f32>,
    time_frac: vec4<f32>,
};
@group(0) @binding(0) var<uniform> u: CloudUniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) xz: vec2<f32>,
};

@vertex
fn vs_main(@location(0) pos: vec3<f32>) -> VsOut {
    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(pos, 1.0);
    out.xz = pos.xz;
    return out;
}

fn hash2(p: vec2<f32>) -> f32 {
    return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453123);
}

fn noise2(p: vec2<f32>) -> f32 {
    let i = floor(p);
    var f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash2(i), hash2(i + vec2<f32>(1.0, 0.0)), f.x),
        mix(hash2(i + vec2<f32>(0.0, 1.0)), hash2(i + vec2<f32>(1.0, 1.0)), f.x),
        f.y
    );
}

fn fbm(p_in: vec2<f32>) -> f32 {
    var p = p_in;
    var v = 0.0;
    var a = 0.5;
    for (var k = 0; k < 5; k++) {
        v += a * noise2(p);
        p = vec2<f32>(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 2.03 + vec2<f32>(13.4, 7.8);
        a *= 0.5;
    }
    return v;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let t = u.time_frac.x;
    let frac = u.time_frac.y;
    let drift = vec2<f32>(t * (0.9 + frac * 0.35), t * 0.28);
    let p = (in.xz + drift) * 0.022;

    let warp = vec2<f32>(
        fbm(p + vec2<f32>(1.7, 9.2) + t * 0.03),
        fbm(p + vec2<f32>(8.3, 2.8) - t * 0.02)
    );
    let d = fbm(p + warp * 1.45 + vec2<f32>(frac * 0.35, -frac * 0.25));

    let thresh = mix(0.60, 0.24, frac);
    let density = smoothstep(thresh, thresh + 0.30, d);
    let alpha = density * mix(0.20, 0.58, frac);
    if (alpha < 0.008) {
        discard;
    }

    let d_sun = fbm(p + warp * 1.45 + vec2<f32>(0.22, 0.14));
    let rim_lit = clamp((d - d_sun) * 3.2 + 0.52 - frac * 0.38, 0.0, 1.0);
    var col = mix(u.shadow_col.rgb, u.sun_col.rgb, rim_lit);

    let dist_fade = smoothstep(75.0, 200.0, length(in.xz));
    col = mix(col, u.horizon_col.rgb, dist_fade * 0.65);
    return vec4<f32>(col, alpha * (1.0 - dist_fade * 0.85));
}
"#;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct SkyUniforms {
    pub inv_view_proj: [[f32; 4]; 4],
    pub top_col: [f32; 4],
    pub horizon_col: [f32; 4],
    pub time_stars: [f32; 4],
}

pub const CLOUD_SLICES: usize = 12;

pub struct SkyAndClouds {
    sky_pipeline: wgpu::RenderPipeline,
    sky_vbuf: wgpu::Buffer,
    sky_ubuf: wgpu::Buffer,
    sky_bg: wgpu::BindGroup,

    cloud_pipeline: wgpu::RenderPipeline,
    cloud_vbuf: wgpu::Buffer,
    cloud_ubufs: Vec<wgpu::Buffer>,
    cloud_bgs: Vec<wgpu::BindGroup>,
}

impl SkyAndClouds {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let sky_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sky_shader"),
            source: wgpu::ShaderSource::Wgsl(SKY_SHADER.into()),
        });
        let sky_ubuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sky_ubuf"),
            contents: bytemuck::bytes_of(&SkyUniforms {
                inv_view_proj: [[0.0; 4]; 4],
                top_col: [0.23, 0.47, 0.72, 1.0],
                horizon_col: [0.94, 0.79, 0.60, 1.0],
                time_stars: [0.0; 4],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let sky_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: sky_ubuf.as_entire_binding(),
            }],
        });
        let sky_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });
        let sky_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sky_pipeline"),
            layout: Some(&sky_pl),
            vertex: wgpu::VertexState {
                module: &sky_shader,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: 8,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![0 => Float32x2],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &sky_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: false,
                depth_compare: wgpu::CompareFunction::LessEqual,
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });
        let sky_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sky_vbuf"),
            contents: bytemuck::cast_slice(SKY_VERTS),
            usage: wgpu::BufferUsages::VERTEX,
        });

        // 12 horizontal cloud quads
        let mut slice_verts: Vec<[f32; 3]> = Vec::with_capacity(CLOUD_SLICES * 6);
        let half = 210.0_f32;
        for i in 0..CLOUD_SLICES {
            let frac = i as f32 / (CLOUD_SLICES - 1) as f32;
            let y = -8.5 - frac * 14.5;
            slice_verts.extend_from_slice(&[
                [-half, y, -half],
                [-half, y, half],
                [half, y, half],
                [-half, y, -half],
                [half, y, half],
                [half, y, -half],
            ]);
        }
        let cloud_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("cloud_vbuf"),
            contents: bytemuck::cast_slice(&slice_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });

        let cloud_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("cloud_shader"),
            source: wgpu::ShaderSource::Wgsl(CLOUD_SHADER.into()),
        });
        let cloud_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("cloud_pipeline"),
            layout: Some(&sky_pl),
            vertex: wgpu::VertexState {
                module: &cloud_shader,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: 12,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![0 => Float32x3],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &cloud_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: false,
                depth_compare: wgpu::CompareFunction::Less,
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let mut cloud_ubufs = Vec::with_capacity(CLOUD_SLICES);
        let mut cloud_bgs = Vec::with_capacity(CLOUD_SLICES);
        for _ in 0..CLOUD_SLICES {
            let ub = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("cloud_ubuf"),
                contents: bytemuck::bytes_of(&CloudUniforms {
                    view_proj: [[0.0; 4]; 4],
                    sun_col: [1.0, 0.95, 0.87, 1.0],
                    shadow_col: [0.35, 0.43, 0.58, 1.0],
                    horizon_col: [0.94, 0.79, 0.60, 1.0],
                    time_frac: [0.0; 4],
                }),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            });
            let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &bgl,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: ub.as_entire_binding(),
                }],
            });
            cloud_ubufs.push(ub);
            cloud_bgs.push(bg);
        }

        Self {
            sky_pipeline,
            sky_vbuf,
            sky_ubuf,
            sky_bg,
            cloud_pipeline,
            cloud_vbuf,
            cloud_ubufs,
            cloud_bgs,
        }
    }

    pub fn update(
        &self,
        queue: &wgpu::Queue,
        view_proj: [[f32; 4]; 4],
        inv_view_proj: [[f32; 4]; 4],
        time: f32,
    ) {
        let lin = |c: [f32; 3]| -> [f32; 4] {
            [c[0].powf(2.2), c[1].powf(2.2), c[2].powf(2.2), 1.0]
        };
        let top_col = lin([0.16, 0.38, 0.68]);
        let hor_col = lin([0.88, 0.70, 0.52]);
        let sun_col = lin([1.0, 0.93, 0.80]);
        let shad_col = lin([0.26, 0.33, 0.48]);

        queue.write_buffer(
            &self.sky_ubuf,
            0,
            bytemuck::bytes_of(&SkyUniforms {
                inv_view_proj,
                top_col,
                horizon_col: hor_col,
                time_stars: [time, 0.0, 0.0, 0.0],
            }),
        );
        for i in 0..CLOUD_SLICES {
            let frac = i as f32 / (CLOUD_SLICES - 1) as f32;
            queue.write_buffer(
                &self.cloud_ubufs[i],
                0,
                bytemuck::bytes_of(&CloudUniforms {
                    view_proj,
                    sun_col,
                    shadow_col: shad_col,
                    horizon_col: hor_col,
                    time_frac: [time, frac, 0.0, 0.0],
                }),
            );
        }
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        rp.set_pipeline(&self.sky_pipeline);
        rp.set_bind_group(0, &self.sky_bg, &[]);
        rp.set_vertex_buffer(0, self.sky_vbuf.slice(..));
        rp.draw(0..3, 0..1);

        rp.set_pipeline(&self.cloud_pipeline);
        rp.set_vertex_buffer(0, self.cloud_vbuf.slice(..));
        // Draw bottom-to-top so alpha blends naturally
        for i in (0..CLOUD_SLICES).rev() {
            rp.set_bind_group(0, &self.cloud_bgs[i], &[]);
            let start = (i * 6) as u32;
            rp.draw(start..start + 6, 0..1);
        }
    }
}
