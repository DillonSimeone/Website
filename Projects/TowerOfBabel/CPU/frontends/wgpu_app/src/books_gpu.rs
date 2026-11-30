//! Dedicated 1-instance-per-book GPU instanced BookRenderer.
//! Expands left cover, right cover, and stacked parchment page core in a single GPU draw call
//! (3x less instance bandwidth than generic BoxInstances, supporting 1,500+ books smoothly
//! and sharing the exact buffer layout needed for a future GPU-compute swarm backend!).

use bytemuck::{Pod, Zeroable};
use tower_of_babel::GameSim;
use wgpu::util::DeviceExt;

pub const MAX_BOOK_INSTANCES: usize = 1500;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct BookVertex {
    pos: [f32; 3],
    normal: [f32; 3],
    part_id: f32, // -1.0 = left cover, 0.0 = page block, +1.0 = right cover
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct BookInstance {
    pub pos_yaw: [f32; 4],    // xyz = world center, w = yaw
    pub scale_open: [f32; 4], // x = sx, y = sy, z = sz * thickness, w = open_ang
    pub rot_flags: [f32; 4],  // x = pitch, y = roll, z = emissive, w = squash_y
    pub color: [f32; 4],      // rgba linear cover color
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct BookUniforms {
    view_proj: [[f32; 4]; 4],
    cam_pos: [f32; 4],
}

const BOOK_SHADER: &str = r#"
struct BookUniforms {
    view_proj: mat4x4<f32>,
    cam_pos: vec4<f32>,
};
@group(0) @binding(0) var<uniform> u: BookUniforms;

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

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) part_id: f32,
    @location(3) inst_pos_yaw: vec4<f32>,
    @location(4) inst_scale_open: vec4<f32>,
    @location(5) inst_rot_flags: vec4<f32>,
    @location(6) inst_col: vec4<f32>,
) -> VsOut {
    let sx = inst_scale_open.x;
    let sy = inst_scale_open.y;
    let sz_t = inst_scale_open.z;
    let open_ang = inst_scale_open.w;
    let yaw = inst_pos_yaw.w;
    let pitch = inst_rot_flags.x;
    let roll = inst_rot_flags.y;

    var scaled: vec3<f32>;
    var part_yaw = yaw;
    var off_local = vec3<f32>(0.0, 0.0, 0.0);

    if (abs(part_id) > 0.5) {
        // Left (-1) or Right (+1) hinged hardcover!
        scaled = pos * vec3<f32>(sz_t * 0.36, sy, sx);
        part_yaw = yaw + part_id * open_ang;
        off_local = vec3<f32>(cos(yaw) * (part_id * sz_t * 0.34), 0.0, -sin(yaw) * (part_id * sz_t * 0.34));
    } else {
        // Stacked parchment page core
        scaled = pos * vec3<f32>(sz_t * 0.54, sy * 0.90, sx * 0.88);
    }

    let pitched = rot_x(scaled, pitch);
    let rolled = rot_z(pitched, roll);
    let rotated = rot_y(rolled, part_yaw);
    let n_rot = rot_y(rot_z(rot_x(normal, pitch), roll), part_yaw);
    let wp = rotated + inst_pos_yaw.xyz + off_local;

    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.color = inst_col.rgb;
    out.normal = n_rot;
    out.emissive = inst_rot_flags.z;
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
"#;

fn build_book_mesh_verts() -> Vec<BookVertex> {
    const CUBE: &[([f32; 3], [f32; 3])] = &[
        ([-0.5, -0.5, 0.5], [0.0, 0.0, 1.0]), ([0.5, -0.5, 0.5], [0.0, 0.0, 1.0]), ([0.5, 0.5, 0.5], [0.0, 0.0, 1.0]),
        ([-0.5, -0.5, 0.5], [0.0, 0.0, 1.0]), ([0.5, 0.5, 0.5], [0.0, 0.0, 1.0]), ([-0.5, 0.5, 0.5], [0.0, 0.0, 1.0]),
        ([0.5, -0.5, -0.5], [0.0, 0.0, -1.0]), ([-0.5, -0.5, -0.5], [0.0, 0.0, -1.0]), ([-0.5, 0.5, -0.5], [0.0, 0.0, -1.0]),
        ([0.5, -0.5, -0.5], [0.0, 0.0, -1.0]), ([-0.5, 0.5, -0.5], [0.0, 0.0, -1.0]), ([0.5, 0.5, -0.5], [0.0, 0.0, -1.0]),
        ([-0.5, 0.5, 0.5], [0.0, 1.0, 0.0]), ([0.5, 0.5, 0.5], [0.0, 1.0, 0.0]), ([0.5, 0.5, -0.5], [0.0, 1.0, 0.0]),
        ([-0.5, 0.5, 0.5], [0.0, 1.0, 0.0]), ([0.5, 0.5, -0.5], [0.0, 1.0, 0.0]), ([-0.5, 0.5, -0.5], [0.0, 1.0, 0.0]),
        ([-0.5, -0.5, -0.5], [0.0, -1.0, 0.0]), ([0.5, -0.5, -0.5], [0.0, -1.0, 0.0]), ([0.5, -0.5, 0.5], [0.0, -1.0, 0.0]),
        ([-0.5, -0.5, -0.5], [0.0, -1.0, 0.0]), ([0.5, -0.5, 0.5], [0.0, -1.0, 0.0]), ([-0.5, -0.5, 0.5], [0.0, -1.0, 0.0]),
        ([0.5, -0.5, 0.5], [1.0, 0.0, 0.0]), ([0.5, -0.5, -0.5], [1.0, 0.0, 0.0]), ([0.5, 0.5, -0.5], [1.0, 0.0, 0.0]),
        ([0.5, -0.5, 0.5], [1.0, 0.0, 0.0]), ([0.5, 0.5, -0.5], [1.0, 0.0, 0.0]), ([0.5, 0.5, 0.5], [1.0, 0.0, 0.0]),
        ([-0.5, -0.5, -0.5], [-1.0, 0.0, 0.0]), ([-0.5, -0.5, 0.5], [-1.0, 0.0, 0.0]), ([-0.5, 0.5, 0.5], [-1.0, 0.0, 0.0]),
        ([-0.5, -0.5, -0.5], [-1.0, 0.0, 0.0]), ([-0.5, 0.5, 0.5], [-1.0, 0.0, 0.0]), ([-0.5, 0.5, -0.5], [-1.0, 0.0, 0.0]),
    ];
    let mut out = Vec::with_capacity(CUBE.len() * 3);
    for part_id in [-1.0_f32, 0.0_f32, 1.0_f32] {
        for &(pos, normal) in CUBE {
            out.push(BookVertex { pos, normal, part_id });
        }
    }
    out
}

fn hex_rgba(hex: u32) -> [f32; 4] {
    [
        (((hex >> 16) & 0xff) as f32 / 255.0).powf(2.2),
        (((hex >> 8) & 0xff) as f32 / 255.0).powf(2.2),
        ((hex & 0xff) as f32 / 255.0).powf(2.2),
        1.0,
    ]
}

fn lerp4(a: [f32; 4], b: [f32; 4], t: f32) -> [f32; 4] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        1.0,
    ]
}

pub struct BookRenderer {
    pipeline: wgpu::RenderPipeline,
    vbuf: wgpu::Buffer,
    vert_count: u32,
    ubuf: wgpu::Buffer,
    bg: wgpu::BindGroup,
    inst_buf: wgpu::Buffer,
    inst_count: u32,
    scratch: Vec<BookInstance>,
}

impl BookRenderer {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let verts = build_book_mesh_verts();
        let vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("book_mesh_vbuf"),
            contents: bytemuck::cast_slice(&verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let ubuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("book_ubuf"),
            contents: bytemuck::bytes_of(&BookUniforms {
                view_proj: [[0.0; 4]; 4],
                cam_pos: [0.0, 20.0, 20.0, 1.0],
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
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: ubuf.as_entire_binding(),
            }],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("book_inst_shader"),
            source: wgpu::ShaderSource::Wgsl(BOOK_SHADER.into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("book_inst_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<BookVertex>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<BookInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![
                            3 => Float32x4, 4 => Float32x4, 5 => Float32x4, 6 => Float32x4
                        ],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                cull_mode: Some(wgpu::Face::Back),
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
        let inst_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("book_inst_buf"),
            size: (MAX_BOOK_INSTANCES * std::mem::size_of::<BookInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self {
            pipeline,
            vbuf,
            vert_count: verts.len() as u32,
            ubuf,
            bg,
            inst_buf,
            inst_count: 0,
            scratch: Vec::with_capacity(MAX_BOOK_INSTANCES),
        }
    }

    pub fn upload(&mut self, queue: &wgpu::Queue, vp: [[f32; 4]; 4], cam_pos: [f32; 4], sim: &GameSim, time: f32) {
        queue.write_buffer(&self.ubuf, 0, bytemuck::bytes_of(&BookUniforms { view_proj: vp, cam_pos }));
        self.scratch.clear();
        let white = [1.0, 1.0, 1.0, 1.0];
        let burn_c = hex_rgba(0xff7722);
        let glue_c = hex_rgba(0xd9e07e);
        let wet_c = hex_rgba(0x4aa3e8);

        for b in &sim.swarm.books {
            if self.scratch.len() >= MAX_BOOK_INSTANCES {
                break;
            }
            let [sx, sy, sz] = b.spec.scale;
            let hop = if !b.airborne && !b.falling && !b.spec.flying {
                b.phase.sin().abs() * 0.15
            } else {
                0.0
            };
            let spawn_sc = 1.0 - b.spawn_anim * 0.85;
            let sq_y = (1.0 - b.squash * 0.32).max(0.55) * spawn_sc;
            let sq_xz = (1.0 + b.squash * 0.28) * spawn_sc;
            let mut col = hex_rgba(b.spec.color);
            if b.hit_flash > 0.0 {
                col = lerp4(col, white, 0.78);
            } else if b.burn_timer > 0.0 {
                col = lerp4(col, burn_c, 0.55 + (time * 24.0).sin() * 0.2);
            } else if b.glue_timer > 0.0 {
                col = lerp4(col, glue_c, 0.45);
            } else if b.wet_timer > 0.0 {
                col = lerp4(col, wet_c, 0.35);
            }
            let open_ang = if b.thrash_timer > 0.0 {
                0.55 + (time * 36.0 + b.phase).sin().abs() * 0.65
            } else if b.spec.flying {
                0.45 + (b.phase * 1.15).sin() * 0.65
            } else {
                0.22 + (b.phase * 0.5).sin().abs() * 0.28
            };
            let thrash_yaw = if b.thrash_timer > 0.0 {
                (time * 42.0 + b.phase).sin() * 0.32
            } else {
                0.0
            };
            let pitch = if b.spec.flying { std::f32::consts::FRAC_PI_2 * 0.9 } else { b.pitch };
            self.scratch.push(BookInstance {
                pos_yaw: [b.x, b.y + hop, b.z, b.yaw + thrash_yaw],
                scale_open: [sx * sq_xz, sy * sq_y, sz * b.thickness_mult * sq_xz, open_ang],
                rot_flags: [pitch, b.roll + b.balance_roll, if b.hit_flash > 0.0 { 0.5 } else { 0.0 }, sq_y],
                color: col,
            });
        }
        self.inst_count = self.scratch.len() as u32;
        if !self.scratch.is_empty() {
            queue.write_buffer(&self.inst_buf, 0, bytemuck::cast_slice(&self.scratch));
        }
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        if self.inst_count == 0 {
            return;
        }
        rp.set_pipeline(&self.pipeline);
        rp.set_bind_group(0, &self.bg, &[]);
        rp.set_vertex_buffer(0, self.vbuf.slice(..));
        rp.set_vertex_buffer(1, self.inst_buf.slice(..));
        rp.draw(0..self.vert_count, 0..self.inst_count);
    }
}
