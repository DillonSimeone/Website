//! 2D Procedural Vector-Sprite Billboard Renderer for Towers & The Great Book.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::gpu::types::MAX_GPU_TOWERS;
use crate::sim::towers::{Tower, TowerTypeId};
use crate::sim::world::World;

const MAX_TOWER_2D_INSTANCES: usize = MAX_GPU_TOWERS as usize * 6 + 8192;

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
    bind_group_layout: wgpu::BindGroupLayout,
    bind_group: wgpu::BindGroup,
    _atlas_tex: wgpu::Texture,
    pub draft: Option<(usize,crate::sim::stories::Verses)>,
    pub scenery: Vec<Tower2DInstance>,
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
        // Layer nine uses its first six frame columns for static scenery.
        let props = image::load_from_memory(include_bytes!("../../assets/atlas_scenery.png"))
            .expect("decode scenery").to_rgba8();
        let mut atlas_data = atlas_img.into_raw();
        let mut layer = image::RgbaImage::new(aw, layer_h);
        image::imageops::replace(&mut layer, &props, 0, 0);
        atlas_data.extend_from_slice(&layer);
        let parts=image::load_from_memory(include_bytes!("../../assets/atlas_fittings.png")).expect("decode fittings").to_rgba8();
        assert_eq!(parts.dimensions(),(aw,layer_h*2));
        atlas_data.extend_from_slice(&parts);
        let atlas_tex = device.create_texture_with_data(
            &queue,
            &wgpu::TextureDescriptor {
                label: Some("towers_atlas_tex"),
                size: wgpu::Extent3d { width: aw, height: layer_h, depth_or_array_layers: 12 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            },
            wgpu::util::TextureDataOrder::LayerMajor,
            &atlas_data,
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
            bind_group_layout: bgl,
            bind_group,
            _atlas_tex: atlas_tex,
            scenery: Vec::new(),
            draft:None,
            scratch: Vec::with_capacity(MAX_TOWER_2D_INSTANCES),
            count: 0,
        }
    }

    pub fn update(
        &mut self,
        queue: &wgpu::Queue,
        _world: &World,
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

        // Player Towers (kind = 0..6); Great Book is rendered in 3D via diorama::push_great_book_spire
        let mut gpu_idx = 0u32;
        for (i, t) in towers.iter().enumerate() {
            if t.sold || gpu_idx >= MAX_GPU_TOWERS {
                continue;
            }
            let slots=self.draft.as_ref().filter(|d|d.0==i).map_or(&t.story_slots,|d|&d.1);
            let weapon=if t.written {
                let Some(base)=slots[0] else {continue};
                crate::sim::towers::opening(base.arch_id).0
            }else{t.type_id};
            let kind = match weapon {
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
                pos_scale: [t.wx, t.wy + 0.35, t.wz, if kind==0 {3.08}else{3.48}],
                anim: [t.rise_anim, t.tier as f32, i as f32 * 0.7, 1.0],
                meta: [kind, t.gpu_slot as u32, 0xc89a38, selected],
            });
            let tower=*self.scratch.last().unwrap();
            for (socket,verse) in slots.iter().enumerate(){
                let Some(verse)=verse else {continue};
                let tile=socket as u32*8+verse.arch_id as u32;
                let mut part=tower;
                part.meta[0]=10+tile/24;
                part.anim[2]=(tile%24) as f32;
                part.meta[3]|=(socket as u32+1)<<1;
                if t.charge_ticks>0 {part.meta[3]|=16;}
                self.scratch.push(part);
            }
            gpu_idx += 1;
        }

        self.scratch.extend_from_slice(&self.scenery);
        self.count = self.scratch.len().min(MAX_TOWER_2D_INSTANCES) as u32;
        if self.count > 0 {
            queue.write_buffer(
                &self.instance_buf,
                0,
                bytemuck::cast_slice(&self.scratch[..self.count as usize]),
            );
        }
    }

    pub fn bind_group_layout(&self) -> &wgpu::BindGroupLayout {
        &self.bind_group_layout
    }

    pub fn bind_group(&self) -> &wgpu::BindGroup {
        &self.bind_group
    }

    pub fn vertex_buf(&self) -> &wgpu::Buffer {
        &self.vertex_buf
    }

    pub fn count(&self) -> u32 {
        self.count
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
