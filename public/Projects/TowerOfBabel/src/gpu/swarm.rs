//! Pure GPU-compute Monster Book swarm simulation & 1-instance-per-book indirect renderer.
//! The histogram, prefix allocation and scatter passes publish an immutable snapshot.
//! Every compute entry point stays within the default eight storage bindings.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::gpu::types::{
    DrawIndirectArgs, GpuBook, HASH_CELLS_TOTAL, MAX_GPU_BOOKS,
};
use crate::gpu::world_grid::GpuWorldGrid;

const WORKGROUP_SIZE: u32 = 256;
const BOOK_VERTEX_COUNT: u32 = 6;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct BookVertex {
    uv: [f32; 2], // [-0.5, 0.5] x [-0.5, 0.5] billboard quad
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct BookRenderUniforms {
    view_proj: [[f32; 4]; 4],
    cam_pos: [f32; 4],
    time_pad: [f32; 4],
}

pub struct GpuBookSwarm {
    pub books_buf: wgpu::Buffer,
    pub book_hp_buf: wgpu::Buffer,
    pub hash_counts_buf: wgpu::Buffer,
    pub hash_bins_buf: wgpu::Buffer,
    pub alive_indices_buf: wgpu::Buffer,
    pub draw_indirect_buf: wgpu::Buffer,

    pub spawn_cursor: u32,
    acknowledged: u32,
    backlog: std::collections::VecDeque<GpuBook>,
    incoming: wgpu::Buffer,
    before_step: Vec<(wgpu::ComputePipeline, wgpu::BindGroup)>,
    page_passes: Vec<(wgpu::ComputePipeline, wgpu::BindGroup)>,

    clear_hash_pipeline: wgpu::ComputePipeline,
    clear_hash_bg: wgpu::BindGroup,
    build_hash_pipeline: wgpu::ComputePipeline,
    build_hash_bg: wgpu::BindGroup,
    step_books_pipeline: wgpu::ComputePipeline,
    step_books_bg: wgpu::BindGroup,
    compact_kill_pipeline: wgpu::ComputePipeline,
    compact_kill_bg: wgpu::BindGroup,

    render_pipeline: wgpu::RenderPipeline,
    render_uniform_buf: wgpu::Buffer,
    render_bgl: wgpu::BindGroupLayout,
    render_bg: wgpu::BindGroup,
    vertex_buf: wgpu::Buffer,
    _atlas_tex: wgpu::Texture,
    _symbols_tex: wgpu::Texture,
    _books_uv_tex: wgpu::Texture,
}

impl GpuBookSwarm {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        color_format: wgpu::TextureFormat,
        world_grid: &GpuWorldGrid,
        telemetry_buf: &wgpu::Buffer,
    ) -> Self {
        let books_size = MAX_GPU_BOOKS as u64 * std::mem::size_of::<GpuBook>() as u64;
        let book_hp_size = MAX_GPU_BOOKS as u64 * std::mem::size_of::<i32>() as u64;
        let hash_counts_size = HASH_CELLS_TOTAL as u64 * 8;
        let hash_bins_size = MAX_GPU_BOOKS as u64 * 4;
        let alive_indices_size = hash_bins_size;
        let make_storage = |label, size| device.create_buffer(&wgpu::BufferDescriptor {
            label: Some(label), size, mapped_at_creation: false,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let snapshot = make_storage("immutable collision snapshot", books_size);
        let incoming = make_storage("spawn FIFO", books_size);
        let ledger = &world_grid.ledger_buf;

        let books_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("swarm_books_buf"),
            size: books_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST
                | if cfg!(test) { wgpu::BufferUsages::COPY_SRC } else { wgpu::BufferUsages::empty() },
            mapped_at_creation: false,
        });
        let book_hp_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("swarm_book_hp_buf"),
            size: book_hp_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let hash_counts_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("swarm_hash_counts_buf"),
            size: hash_counts_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let hash_bins_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("swarm_hash_bins_buf"),
            size: hash_bins_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let alive_indices_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("swarm_alive_indices_buf"),
            size: alive_indices_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let draw_indirect_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("swarm_draw_indirect_buf"),
            contents: bytemuck::bytes_of(&DrawIndirectArgs {
                vertex_count: BOOK_VERTEX_COUNT,
                instance_count: 0,
                first_vertex: 0,
                first_instance: 0,
            }),
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::INDIRECT
                | wgpu::BufferUsages::COPY_DST,
        });

        let sim_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("books_sim_shader"),
            source: wgpu::ShaderSource::Wgsl(concat!(include_str!("../../shaders/ledger.wgsl"),include_str!("../../shaders/books_sim.wgsl")).into()),
        });

        let (clear_hash_pipeline, clear_hash_bg) = make_compute_pass(
            device,
            &sim_shader,
            "clear_hash",
            &[
                (0, uniform_ty(), &world_grid.sim_params_buf),
                (3, storage_ty(false), &hash_counts_buf),
                (6, storage_ty(false), &draw_indirect_buf),
                (11, storage_ty(false), telemetry_buf),
                (10, storage_ty(false), ledger),
            ],
        );

        let (build_hash_pipeline, build_hash_bg) = make_compute_pass(
            device,
            &sim_shader,
            "build_hash",
            &[
                (0, uniform_ty(), &world_grid.sim_params_buf),
                (1, storage_ty(false), &books_buf),
                (3, storage_ty(false), &hash_counts_buf),
                (10, storage_ty(false), ledger),
                (12, storage_ty(false), &snapshot),
                (13, storage_ty(true), &incoming),
                (8, storage_ty(true), &world_grid.water_ping_buf),
                (11, storage_ty(false), telemetry_buf),
                (2, storage_ty(false), &book_hp_buf),
            ],
        );

        let (step_books_pipeline, step_books_bg) = make_compute_pass(
            device,
            &sim_shader,
            "step_books",
            &[
                (0, uniform_ty(), &world_grid.sim_params_buf),
                (1, storage_ty(false), &books_buf),
                (2, storage_ty(false), &book_hp_buf),
                (3, storage_ty(false), &hash_counts_buf),
                (4, storage_ty(false), &hash_bins_buf),
                (7, storage_ty(true), &world_grid.world_cells_buf),
                (8, storage_ty(true), &world_grid.water_ping_buf),
                (10, storage_ty(false), ledger),
                (12, storage_ty(false), &snapshot),
            ],
        );

        let (compact_kill_pipeline, compact_kill_bg) = make_compute_pass(
            device,
            &sim_shader,
            "compact_and_kill",
            &[
                (0, uniform_ty(), &world_grid.sim_params_buf),
                (1, storage_ty(false), &books_buf),
                (2, storage_ty(false), &book_hp_buf),
                (5, storage_ty(false), &alive_indices_buf),
                (6, storage_ty(false), &draw_indirect_buf),
                (9, storage_ty(false), &world_grid.pages_buf),
                (10, storage_ty(false), &world_grid.ledger_buf),
                (11, storage_ty(false), telemetry_buf),
            ],
        );

        let pass = |name, entries: &[(u32, wgpu::BindingType, &wgpu::Buffer)]|
            make_compute_pass(device, &sim_shader, name, entries);
        let params = (0, uniform_ty(), &world_grid.sim_params_buf);
        let before_step = vec![
            pass("index_pages",&[params.clone(),(9,storage_ty(false),&world_grid.pages_buf),
                (10,storage_ty(false),ledger)]),
            pass("reserve_bins", &[(3,storage_ty(false),&hash_counts_buf),
                (10,storage_ty(false),ledger),(11,storage_ty(false),telemetry_buf)]),
            pass("scatter_bins", &[params.clone(), (3,storage_ty(false),&hash_counts_buf),
                (4,storage_ty(false),&hash_bins_buf),(12,storage_ty(false),&snapshot)]),
        ];
        let page_passes = ["merge_piles","list_free_pages","heart_pages"].map(|name|
            pass(name, &[params.clone(),(9,storage_ty(false),&world_grid.pages_buf),
                (10,storage_ty(false),ledger)])).into_iter().collect();
        let verts = build_book_mesh_verts();
        debug_assert_eq!(verts.len() as u32, BOOK_VERTEX_COUNT);
        let vertex_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("swarm_book_vertex_buf"),
            contents: bytemuck::cast_slice(&verts),
            usage: wgpu::BufferUsages::VERTEX,
        });

        let render_uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("swarm_render_uniform_buf"),
            contents: bytemuck::bytes_of(&BookRenderUniforms {
                view_proj: [[0.0; 4]; 4],
                cam_pos: [0.0, 20.0, 20.0, 1.0],
                time_pad: [0.0; 4],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let atlas_bytes = include_bytes!("../../assets/atlas_books.png");
        let atlas_img = image::load_from_memory(atlas_bytes)
            .expect("decode atlas_books.png")
            .to_rgba8();
        let (aw, ah) = atlas_img.dimensions();
        let layer_h = ah / 6;
        let atlas_tex = device.create_texture_with_data(
            &queue,
            &wgpu::TextureDescriptor {
                label: Some("books_atlas_tex"),
                size: wgpu::Extent3d { width: aw, height: layer_h, depth_or_array_layers: 6 },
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
            label: Some("books_atlas_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let sym_bytes = include_bytes!("../../assets/atlas_symbols.png");
        let sym_img = image::load_from_memory(sym_bytes)
            .expect("decode atlas_symbols.png")
            .to_rgba8();
        let (sw, sh) = sym_img.dimensions();
        let symbols_tex = device.create_texture_with_data(
            &queue,
            &wgpu::TextureDescriptor {
                label: Some("books_symbols_tex"),
                size: wgpu::Extent3d { width: sw, height: sh, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            },
            wgpu::util::TextureDataOrder::LayerMajor,
            &sym_img,
        );
        let symbols_view = symbols_tex.create_view(&Default::default());

        let uv_bytes = include_bytes!("../../assets/atlas_books_uv.png");
        let uv_img = image::load_from_memory(uv_bytes)
            .expect("decode atlas_books_uv.png")
            .to_rgba8();
        let (uw, uh) = uv_img.dimensions();
        let books_uv_tex = device.create_texture_with_data(
            &queue,
            &wgpu::TextureDescriptor {
                label: Some("books_uv_tex"),
                size: wgpu::Extent3d { width: uw, height: uh, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            },
            wgpu::util::TextureDataOrder::LayerMajor,
            &uv_img,
        );
        let books_uv_view = books_uv_tex.create_view(&Default::default());

        let render_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("swarm_render_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: uniform_ty(),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: storage_ty(true),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: storage_ty(true),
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
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 6,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });

        let render_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("swarm_render_bg"),
            layout: &render_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: render_uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: books_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: alive_indices_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&atlas_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&atlas_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&symbols_view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&books_uv_view),
                },
            ],
        });

        let render_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("books_render_shader"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../../shaders/books_render.wgsl").into(),
            ),
        });

        let render_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("swarm_render_pl"),
            bind_group_layouts: &[&render_bgl],
            push_constant_ranges: &[],
        });

        let render_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("swarm_render_pipeline"),
            layout: Some(&render_pl),
            vertex: wgpu::VertexState {
                module: &render_shader,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<BookVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![
                        0 => Float32x2
                    ],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &render_shader,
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
            books_buf,
            book_hp_buf,
            hash_counts_buf,
            hash_bins_buf,
            alive_indices_buf,
            draw_indirect_buf,
            spawn_cursor: 0,
            acknowledged: 0,
            backlog: Default::default(),
            incoming, before_step, page_passes,
            clear_hash_pipeline,
            clear_hash_bg,
            build_hash_pipeline,
            build_hash_bg,
            step_books_pipeline,
            step_books_bg,
            compact_kill_pipeline,
            compact_kill_bg,
            render_pipeline,
            render_uniform_buf,
            render_bgl,
            render_bg,
            vertex_buf,
            _atlas_tex: atlas_tex,
            _symbols_tex: symbols_tex,
            _books_uv_tex: books_uv_tex,
        }
    }

    pub fn reset(&mut self, queue: &wgpu::Queue) {
        self.spawn_cursor = 0;
        self.acknowledged = 0;
        self.backlog.clear();
        zero_buffer(
            queue,
            &self.books_buf,
            MAX_GPU_BOOKS as u64 * std::mem::size_of::<GpuBook>() as u64,
        );
        zero_buffer(
            queue,
            &self.book_hp_buf,
            MAX_GPU_BOOKS as u64 * std::mem::size_of::<i32>() as u64,
        );
        zero_buffer(
            queue,
            &self.hash_counts_buf,
            HASH_CELLS_TOTAL as u64 * std::mem::size_of::<u32>() as u64,
        );
        zero_buffer(
            queue,
            &self.alive_indices_buf,
            MAX_GPU_BOOKS as u64 * std::mem::size_of::<u32>() as u64,
        );
        queue.write_buffer(
            &self.draw_indirect_buf,
            0,
            bytemuck::bytes_of(&DrawIndirectArgs {
                vertex_count: BOOK_VERTEX_COUNT,
                instance_count: 0,
                first_vertex: 0,
                first_instance: 0,
            }),
        );
    }

    pub fn spawn_batch(&mut self, queue: &wgpu::Queue, batch: &[GpuBook]) {
        self.backlog.extend(batch);
        self.acknowledge(queue, self.acknowledged);
    }

    pub fn acknowledge(&mut self, queue: &wgpu::Queue, head: u32) {
        self.acknowledged = head;
        let mut space = MAX_GPU_BOOKS.saturating_sub(self.spawn_cursor.wrapping_sub(head));
        while space > 0 && !self.backlog.is_empty() {
            let rest = self.backlog.as_slices().0;
            let slot = self.spawn_cursor % MAX_GPU_BOOKS;
            let n = rest.len().min((MAX_GPU_BOOKS - slot).min(space) as usize);
            queue.write_buffer(
                &self.incoming,
                slot as u64 * std::mem::size_of::<GpuBook>() as u64,
                bytemuck::cast_slice(&rest[..n]),
            );
            self.spawn_cursor = self.spawn_cursor.wrapping_add(n as u32);
            self.backlog.drain(..n);
            space -= n as u32;
        }
    }

    pub fn dispatch_hash(&self, cp: &mut wgpu::ComputePass<'_>) {
        let book_groups = MAX_GPU_BOOKS.div_ceil(WORKGROUP_SIZE);
        cp.set_pipeline(&self.clear_hash_pipeline);
        cp.set_bind_group(0, &self.clear_hash_bg, &[]);
        cp.dispatch_workgroups(256, 1, 1);

        cp.set_pipeline(&self.build_hash_pipeline);
        cp.set_bind_group(0, &self.build_hash_bg, &[]);
        cp.dispatch_workgroups(book_groups, 1, 1);
        for (i, (pipeline, bg)) in self.before_step.iter().enumerate() {
            cp.set_pipeline(pipeline);
            cp.set_bind_group(0, bg, &[]);
            cp.dispatch_workgroups(
                match i {
                    0 => 256,
                    1 => 64,
                    _ => book_groups,
                },
                1,
                1,
            );
        }
    }

    pub fn dispatch_step(&self, cp: &mut wgpu::ComputePass<'_>) {
        let book_groups = MAX_GPU_BOOKS.div_ceil(WORKGROUP_SIZE);

        cp.set_pipeline(&self.step_books_pipeline);
        cp.set_bind_group(0, &self.step_books_bg, &[]);
        cp.dispatch_workgroups(book_groups, 1, 1);

        for (i, (pipeline, bg)) in self.page_passes.iter().enumerate() {
            cp.set_pipeline(pipeline);
            cp.set_bind_group(0, bg, &[]);
            cp.dispatch_workgroups(if i == 2 { 1 } else { 256 }, 1, 1);
        }
        cp.set_pipeline(&self.compact_kill_pipeline);
        cp.set_bind_group(0, &self.compact_kill_bg, &[]);
        cp.dispatch_workgroups(book_groups, 1, 1);
    }

    pub fn update_render_uniforms(
        &self,
        queue: &wgpu::Queue,
        view_proj: [[f32; 4]; 4],
        cam_pos: [f32; 4],
        time: f32,
    ) {
        queue.write_buffer(
            &self.render_uniform_buf,
            0,
            bytemuck::bytes_of(&BookRenderUniforms {
                view_proj,
                cam_pos,
                time_pad: [time, 0.0, 0.0, 0.0],
            }),
        );
    }

    pub fn render_bgl(&self) -> &wgpu::BindGroupLayout {
        &self.render_bgl
    }

    pub fn render_bg(&self) -> &wgpu::BindGroup {
        &self.render_bg
    }

    pub fn vertex_buf(&self) -> &wgpu::Buffer {
        &self.vertex_buf
    }

    pub fn draw_indirect_buf(&self) -> &wgpu::Buffer {
        &self.draw_indirect_buf
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        rp.set_pipeline(&self.render_pipeline);
        rp.set_bind_group(0, &self.render_bg, &[]);
        rp.set_vertex_buffer(0, self.vertex_buf.slice(..));
        rp.draw_indirect(&self.draw_indirect_buf, 0);
    }
}

fn uniform_ty() -> wgpu::BindingType {
    wgpu::BindingType::Buffer {
        ty: wgpu::BufferBindingType::Uniform,
        has_dynamic_offset: false,
        min_binding_size: None,
    }
}

fn storage_ty(read_only: bool) -> wgpu::BindingType {
    wgpu::BindingType::Buffer {
        ty: wgpu::BufferBindingType::Storage { read_only },
        has_dynamic_offset: false,
        min_binding_size: None,
    }
}

fn make_compute_pass(
    device: &wgpu::Device,
    shader: &wgpu::ShaderModule,
    entry_point: &str,
    bindings: &[(u32, wgpu::BindingType, &wgpu::Buffer)],
) -> (wgpu::ComputePipeline, wgpu::BindGroup) {
    let layout_entries: Vec<wgpu::BindGroupLayoutEntry> = bindings
        .iter()
        .map(|&(binding, ty, _)| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty,
            count: None,
        })
        .collect();
    let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some(entry_point),
        entries: &layout_entries,
    });
    let bg_entries: Vec<wgpu::BindGroupEntry<'_>> = bindings
        .iter()
        .map(|&(binding, _, buf)| wgpu::BindGroupEntry {
            binding,
            resource: buf.as_entire_binding(),
        })
        .collect();
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(entry_point),
        layout: &bgl,
        entries: &bg_entries,
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some(entry_point),
        bind_group_layouts: &[&bgl],
        push_constant_ranges: &[],
    });
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some(entry_point),
        layout: Some(&pl),
        module: shader,
        entry_point: Some(entry_point),
        compilation_options: Default::default(),
        cache: None,
    });
    (pipeline, bg)
}

fn zero_buffer(queue: &wgpu::Queue, buf: &wgpu::Buffer, total_bytes: u64) {
    const ZEROS: [u8; 16384] = [0u8; 16384];
    let mut offset = 0u64;
    while offset < total_bytes {
        let len = (total_bytes - offset).min(ZEROS.len() as u64) as usize;
        queue.write_buffer(buf, offset, &ZEROS[..len]);
        offset += len as u64;
    }
}

fn build_book_mesh_verts() -> Vec<BookVertex> {
    vec![
        BookVertex { uv: [-0.5, -0.5] },
        BookVertex { uv: [0.5, -0.5] },
        BookVertex { uv: [0.5, 0.5] },
        BookVertex { uv: [-0.5, -0.5] },
        BookVertex { uv: [0.5, 0.5] },
        BookVertex { uv: [-0.5, 0.5] },
    ]
}
