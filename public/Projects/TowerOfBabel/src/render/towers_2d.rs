//! 2D Procedural Vector-Sprite Billboard Renderer for Towers & The Great Book.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::gpu::types::MAX_GPU_TOWERS;
use crate::sim::towers::{Tower, TowerTypeId};
use crate::sim::world::World;

const MAX_TOWER_2D_INSTANCES: usize = MAX_GPU_TOWERS as usize + 2;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct TowerQuadVertex {
    uv: [f32; 2],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct TowerRenderUniforms {
    view_proj: [[f32; 4]; 4],
    cam_pos: [f32; 4],
    time_pad: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct Tower2DInstance {
    pub pos_scale: [f32; 4],
    pub anim: [f32; 4],
    pub meta: [u32; 4],
}

pub struct Towers2DRenderer {
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    instance_buf: wgpu::Buffer,
    vertex_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    _atlas_tex: wgpu::Texture,
    scratch: Vec<Tower2DInstance>,
    count: u32,
}

impl Towers2DRenderer {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        color_format: wgpu::TextureFormat,
        gpu_towers_buf: &wgpu::Buffer,
    ) -> Self {
        let verts = [
            TowerQuadVertex { uv: [-0.5, -0.5] },
            TowerQuadVertex { uv: [0.5, -0.5] },
            TowerQuadVertex { uv: [0.5, 0.5] },
            TowerQuadVertex { uv: [-0.5, -0.5] },
            TowerQuadVertex { uv: [0.5, 0.5] },
            TowerQuadVertex { uv: [-0.5, 0.5] },
        ];
        let vertex_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("towers_2d_vbuf"),
            contents: bytemuck::cast_slice(&verts),
            usage: wgpu::BufferUsages::VERTEX,
        });

        let uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("towers_2d_ubuf"),
            contents: bytemuck::bytes_of(&TowerRenderUniforms {
                view_proj: [[0.0; 4]; 4],
                cam_pos: [0.0, 20.0, 20.0, 1.0],
                time_pad: [0.0; 4],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let instance_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("towers_2d_ibuf"),
            size: (MAX_TOWER_2D_INSTANCES * std::mem::size_of::<Tower2DInstance>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let atlas_bytes = include_bytes!("../../assets/atlas_towers.png");
        let atlas_img = image::load_from_memory(atlas_bytes)
            .expect("decode atlas_towers.png")
            .to_rgba8();
        let (aw, ah) = atlas_img.dimensions();
        let layer_h = ah / 9;
        let atlas_tex = device.create_texture_with_data(
            &queue,
            &wgpu::TextureDescriptor {
                label: Some("towers_atlas_tex"),
                size: wgpu::Extent3d { width: aw, height: layer_h, depth_or_array_layers: 9 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            },
            wgpu::util::TextureDataOrder::LayerMajor,
            &atlas_img,
        );
        let atlas_view = atlas_tex.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });
        let atlas_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("towers_atlas_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("towers_2d_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("towers_2d_bg"),
            layout: &bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: instance_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: gpu_towers_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&atlas_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&atlas_sampler),
                },
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("towers_2d_shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/towers_render.wgsl").into()),
        });

        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("towers_2d_pl"),
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("towers_2d_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<TowerQuadVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![0 => Float32x2],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: color_format,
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

        Self {
            pipeline,
            uniform_buf,
            instance_buf,
            vertex_buf,
            bind_group,
            _atlas_tex: atlas_tex,
            scratch: Vec::with_capacity(MAX_TOWER_2D_INSTANCES),
            count: 0,
        }
    }

    pub fn update(
        &mut self,
        queue: &wgpu::Queue,
        world: &World,
        towers: &[Tower],
        selected_tower_idx: Option<usize>,
        view_proj: [[f32; 4]; 4],
        cam_pos: [f32; 4],
        time: f32,
    ) {
        queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&TowerRenderUniforms {
                view_proj,
                cam_pos,
                time_pad: [time, 0.0, 0.0, 0.0],
            }),
        );

        self.scratch.clear();

        // 1. Modular Great Book (base + `tier` repeatable middle library tiers (kind=7) + top crown (kind=8))
        let (hx, hz) = (world.heart_x, world.heart_z);
        let gy = world.get_height_at(hx, hz);
        let tier_h = 1.65_f32;
        let rumble = if world.great_book.rise_anim > 0.0 {
            (time * 55.0).sin() * 0.08 * world.great_book.rise_anim
        } else {
            0.0
        };
        let tiers = world.great_book.tier.max(1);
        for s_idx in 0..tiers {
            self.scratch.push(Tower2DInstance {
                pos_scale: [hx + rumble, gy + 1.28 + s_idx as f32 * tier_h, hz - rumble * 0.7, 4.5],
                anim: [0.0, s_idx as f32, s_idx as f32 * 0.2, 1.0],
                meta: [7, u32::MAX, 0xd93f38, 0],
            });
        }
        self.scratch.push(Tower2DInstance {
            pos_scale: [hx + rumble, gy + 1.28 + tiers as f32 * tier_h, hz - rumble * 0.7, 4.5],
            anim: [0.0, tiers as f32, 0.0, 1.0],
            meta: [8, u32::MAX, 0xd93f38, 0],
        });

        // 2. Player Towers (kind = 0..6)
        let mut gpu_idx = 0u32;
        for (i, t) in towers.iter().enumerate() {
            if t.sold || gpu_idx >= MAX_GPU_TOWERS {
                continue;
            }
            let kind = match t.type_id {
                TowerTypeId::Catalog => 0,
                TowerTypeId::Bookshelf => 1,
                TowerTypeId::Press => 2,
                TowerTypeId::Inkwell => 3,
                TowerTypeId::Lamp => 4,
                TowerTypeId::Glue => 5,
                TowerTypeId::Relay => 6,
            };
            let selected = if selected_tower_idx == Some(i) { 1 } else { 0 };
            self.scratch.push(Tower2DInstance {
                pos_scale: [t.wx, t.wy + 0.35, t.wz, 3.8],
                anim: [t.rise_anim, t.tier as f32, i as f32 * 0.7, 1.0],
                meta: [kind, gpu_idx, 0xc89a38, selected],
            });
            gpu_idx += 1;
        }

        self.count = self.scratch.len().min(MAX_TOWER_2D_INSTANCES) as u32;
        if self.count > 0 {
            queue.write_buffer(
                &self.instance_buf,
                0,
                bytemuck::cast_slice(&self.scratch[..self.count as usize]),
            );
        }
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        if self.count == 0 {
            return;
        }
        rp.set_pipeline(&self.pipeline);
        rp.set_bind_group(0, &self.bind_group, &[]);
        rp.set_vertex_buffer(0, self.vertex_buf.slice(..));
        rp.draw(0..6, 0..self.count);
    }
}
