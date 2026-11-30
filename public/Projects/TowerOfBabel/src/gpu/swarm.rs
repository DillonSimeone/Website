//! Pure GPU-compute Monster Book swarm simulation & 1-instance-per-book indirect renderer.
//! Uses a 4-pass compute pipeline (`clear_hash -> build_hash -> step_books -> compact_and_kill`)
//! with <= 7 storage buffers per shader stage for WebGPU default limits compliance.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::gpu::types::{
    DrawIndirectArgs, GpuBook, HASH_BIN_CAP, HASH_CELLS_TOTAL, HP_FIXED_SCALE, MAX_GPU_BOOKS,
};
use crate::gpu::world_grid::GpuWorldGrid;

const WORKGROUP_SIZE: u32 = 256;
const BOOK_VERTEX_COUNT: u32 = 108;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct BookVertex {
    pos: [f32; 3],
    normal: [f32; 3],
    part_id: f32, // -1.0 = left cover, 0.0 = page block, +1.0 = right cover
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

    spawn_cursor: u32,
    hp_scratch: Vec<i32>,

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
    render_bg: wgpu::BindGroup,
    vertex_buf: wgpu::Buffer,
}

impl GpuBookSwarm {
    pub fn new(
        device: &wgpu::Device,
        color_format: wgpu::TextureFormat,
        world_grid: &GpuWorldGrid,
        telemetry_buf: &wgpu::Buffer,
    ) -> Self {
        let books_size = MAX_GPU_BOOKS as u64 * std::mem::size_of::<GpuBook>() as u64;
        let book_hp_size = MAX_GPU_BOOKS as u64 * std::mem::size_of::<i32>() as u64;
        let hash_counts_size = HASH_CELLS_TOTAL as u64 * std::mem::size_of::<u32>() as u64;
        let hash_bins_size =
            (HASH_CELLS_TOTAL * HASH_BIN_CAP as usize) as u64 * std::mem::size_of::<u32>() as u64;
        let alive_indices_size = MAX_GPU_BOOKS as u64 * std::mem::size_of::<u32>() as u64;

        let books_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("swarm_books_buf"),
            size: books_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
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
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/books_sim.wgsl").into()),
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
                (4, storage_ty(false), &hash_bins_buf),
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
                (10, storage_ty(false), &world_grid.page_cursor_buf),
                (11, storage_ty(false), telemetry_buf),
            ],
        );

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
                        0 => Float32x3,
                        1 => Float32x3,
                        2 => Float32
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

        Self {
            books_buf,
            book_hp_buf,
            hash_counts_buf,
            hash_bins_buf,
            alive_indices_buf,
            draw_indirect_buf,
            spawn_cursor: 0,
            hp_scratch: Vec::with_capacity(256),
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
            render_bg,
            vertex_buf,
        }
    }

    pub fn reset(&mut self, queue: &wgpu::Queue) {
        self.spawn_cursor = 0;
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
        if batch.is_empty() {
            return;
        }
        let max_books = MAX_GPU_BOOKS as usize;
        let clamped = if batch.len() > max_books {
            &batch[batch.len() - max_books..]
        } else {
            batch
        };
        let book_stride = std::mem::size_of::<GpuBook>() as u64;
        let hp_stride = std::mem::size_of::<i32>() as u64;

        let mut offset_idx = 0usize;
        while offset_idx < clamped.len() {
            let cursor = self.spawn_cursor as usize;
            let room = max_books - cursor;
            let chunk_len = room.min(clamped.len() - offset_idx);
            let slice = &clamped[offset_idx..offset_idx + chunk_len];

            self.hp_scratch.clear();
            for b in slice {
                self.hp_scratch
                    .push((b.wet_flash_hp[2] * HP_FIXED_SCALE).round() as i32);
            }

            queue.write_buffer(
                &self.books_buf,
                cursor as u64 * book_stride,
                bytemuck::cast_slice(slice),
            );
            queue.write_buffer(
                &self.book_hp_buf,
                cursor as u64 * hp_stride,
                bytemuck::cast_slice(&self.hp_scratch),
            );

            self.spawn_cursor = ((cursor + chunk_len) % max_books) as u32;
            offset_idx += chunk_len;
        }
    }

    pub fn dispatch_hash(&self, cp: &mut wgpu::ComputePass<'_>) {
        let hash_groups = (HASH_CELLS_TOTAL as u32).div_ceil(WORKGROUP_SIZE);
        let book_groups = MAX_GPU_BOOKS.div_ceil(WORKGROUP_SIZE);

        cp.set_pipeline(&self.clear_hash_pipeline);
        cp.set_bind_group(0, &self.clear_hash_bg, &[]);
        cp.dispatch_workgroups(hash_groups, 1, 1);

        cp.set_pipeline(&self.build_hash_pipeline);
        cp.set_bind_group(0, &self.build_hash_bg, &[]);
        cp.dispatch_workgroups(book_groups, 1, 1);
    }

    pub fn dispatch_step(&self, cp: &mut wgpu::ComputePass<'_>) {
        let book_groups = MAX_GPU_BOOKS.div_ceil(WORKGROUP_SIZE);

        cp.set_pipeline(&self.step_books_pipeline);
        cp.set_bind_group(0, &self.step_books_bg, &[]);
        cp.dispatch_workgroups(book_groups, 1, 1);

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
    const CUBE: &[([f32; 3], [f32; 3])] = &[
        ([-0.5, -0.5, 0.5], [0.0, 0.0, 1.0]),
        ([0.5, -0.5, 0.5], [0.0, 0.0, 1.0]),
        ([0.5, 0.5, 0.5], [0.0, 0.0, 1.0]),
        ([-0.5, -0.5, 0.5], [0.0, 0.0, 1.0]),
        ([0.5, 0.5, 0.5], [0.0, 0.0, 1.0]),
        ([-0.5, 0.5, 0.5], [0.0, 0.0, 1.0]),
        ([0.5, -0.5, -0.5], [0.0, 0.0, -1.0]),
        ([-0.5, -0.5, -0.5], [0.0, 0.0, -1.0]),
        ([-0.5, 0.5, -0.5], [0.0, 0.0, -1.0]),
        ([0.5, -0.5, -0.5], [0.0, 0.0, -1.0]),
        ([-0.5, 0.5, -0.5], [0.0, 0.0, -1.0]),
        ([0.5, 0.5, -0.5], [0.0, 0.0, -1.0]),
        ([-0.5, 0.5, 0.5], [0.0, 1.0, 0.0]),
        ([0.5, 0.5, 0.5], [0.0, 1.0, 0.0]),
        ([0.5, 0.5, -0.5], [0.0, 1.0, 0.0]),
        ([-0.5, 0.5, 0.5], [0.0, 1.0, 0.0]),
        ([0.5, 0.5, -0.5], [0.0, 1.0, 0.0]),
        ([-0.5, 0.5, -0.5], [0.0, 1.0, 0.0]),
        ([-0.5, -0.5, -0.5], [0.0, -1.0, 0.0]),
        ([0.5, -0.5, -0.5], [0.0, -1.0, 0.0]),
        ([0.5, -0.5, 0.5], [0.0, -1.0, 0.0]),
        ([-0.5, -0.5, -0.5], [0.0, -1.0, 0.0]),
        ([0.5, -0.5, 0.5], [0.0, -1.0, 0.0]),
        ([-0.5, -0.5, 0.5], [0.0, -1.0, 0.0]),
        ([0.5, -0.5, 0.5], [1.0, 0.0, 0.0]),
        ([0.5, -0.5, -0.5], [1.0, 0.0, 0.0]),
        ([0.5, 0.5, -0.5], [1.0, 0.0, 0.0]),
        ([0.5, -0.5, 0.5], [1.0, 0.0, 0.0]),
        ([0.5, 0.5, -0.5], [1.0, 0.0, 0.0]),
        ([0.5, 0.5, 0.5], [1.0, 0.0, 0.0]),
        ([-0.5, -0.5, -0.5], [-1.0, 0.0, 0.0]),
        ([-0.5, -0.5, 0.5], [-1.0, 0.0, 0.0]),
        ([-0.5, 0.5, 0.5], [-1.0, 0.0, 0.0]),
        ([-0.5, -0.5, -0.5], [-1.0, 0.0, 0.0]),
        ([-0.5, 0.5, 0.5], [-1.0, 0.0, 0.0]),
        ([-0.5, 0.5, -0.5], [-1.0, 0.0, 0.0]),
    ];
    let mut out = Vec::with_capacity(CUBE.len() * 3);
    for part_id in [-1.0_f32, 0.0_f32, 1.0_f32] {
        for &(pos, normal) in CUBE {
            out.push(BookVertex {
                pos,
                normal,
                part_id,
            });
        }
    }
    out
}
