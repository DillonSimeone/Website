//! Phase 4: GPU-Compute Combat Simulation & Instanced Projectile Rendering.
//!
//! Owns tower/projectile/telemetry buffers, `step_towers` and `step_projectiles`
//! compute pipelines (each <= 8 storage buffers, within wgpu default limit of 8),
//! double-buffered non-blocking `Maintain::Poll` telemetry readback, and the
//! single-draw instanced projectile render pipeline.

use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};

use crate::gpu::swarm::GpuBookSwarm;
use crate::gpu::types::{
    GpuProjectile, GpuTelemetry, GpuTower, PressNeedleState, MAX_GPU_PROJECTILES, MAX_GPU_TOWERS,
};
use crate::gpu::world_grid::GpuWorldGrid;

const PROJ_OCT_VERTICES: u32 = 24;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct ProjRenderUniforms {
    view_proj: [[f32; 4]; 4],
    time_pad: [f32; 4],
}

fn uniform_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn storage_entry(
    binding: u32,
    visibility: wgpu::ShaderStages,
    read_only: bool,
) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn buf_entry(binding: u32, buffer: &wgpu::Buffer) -> wgpu::BindGroupEntry<'_> {
    wgpu::BindGroupEntry {
        binding,
        resource: buffer.as_entire_binding(),
    }
}

fn split_combat_wgsl(src: &str) -> (String, String) {
    const TOWERS_MARK: &str = "// === STAGE: STEP_TOWERS ===";
    const PROJ_MARK: &str = "// === STAGE: STEP_PROJECTILES ===";

    let (common, rest) = src
        .split_once(TOWERS_MARK)
        .expect("combat_sim.wgsl missing STEP_TOWERS marker");
    let (towers_sec, proj_sec) = rest
        .split_once(PROJ_MARK)
        .expect("combat_sim.wgsl missing STEP_PROJECTILES marker");

    (
        format!("{common}\n{towers_sec}"),
        format!("{common}\n{proj_sec}"),
    )
}

pub struct GpuCombat {
    pub towers_buf: wgpu::Buffer,
    pub projectiles_buf: wgpu::Buffer,
    pub proj_cursor_buf: wgpu::Buffer,
    pub telemetry_buf: wgpu::Buffer,
    pub needles_buf: wgpu::Buffer,

    staging_bufs: [wgpu::Buffer; 2],
    map_ready: [Arc<AtomicU8>; 2],
    mapping_active: [bool; 2],
    pending_map: [bool; 2],
    frame_idx: usize,
    serial: [usize; 2],
    received: usize,
    uploaded: Vec<GpuTower>,
    last_telemetry: GpuTelemetry,

    towers_pipeline: wgpu::ComputePipeline,
    towers_bg: wgpu::BindGroup,
    projectiles_pipeline: wgpu::ComputePipeline,
    projectiles_bg: wgpu::BindGroup,
    pages_economy_pipeline: wgpu::ComputePipeline,
    pages_economy_bg: wgpu::BindGroup,
    step_needles_pipeline: wgpu::ComputePipeline,
    step_needles_bg: wgpu::BindGroup,

    render_pipeline: wgpu::RenderPipeline,
    render_uniform_buf: wgpu::Buffer,
    render_bg: wgpu::BindGroup,
    needles_pipeline: wgpu::RenderPipeline,
    needles_bg: wgpu::BindGroup,
}

impl GpuCombat {
    /// Creates the shared GPU telemetry buffer so callers can pass it to `GpuBookSwarm::new`
    /// and move ownership into `GpuCombat::new`.
    pub fn create_telemetry_buf(device: &wgpu::Device) -> wgpu::Buffer {
        device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_telemetry"),
            size: std::mem::size_of::<GpuTelemetry>() as u64,
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::COPY_SRC
                | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        })
    }

    pub fn new(
        device: &wgpu::Device,
        color_format: wgpu::TextureFormat,
        world_grid: &GpuWorldGrid,
        swarm: &GpuBookSwarm,
        telemetry_buf: wgpu::Buffer,
    ) -> Self {
        let towers_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_towers"),
            size: (MAX_GPU_TOWERS as usize * std::mem::size_of::<GpuTower>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let needles_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_press_needles"),
            size: (MAX_GPU_TOWERS as usize * std::mem::size_of::<PressNeedleState>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let projectiles_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_projectiles"),
            size: (MAX_GPU_PROJECTILES as usize * std::mem::size_of::<GpuProjectile>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let proj_cursor_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_proj_cursor"),
            size: std::mem::size_of::<u32>() as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let tel_size = std::mem::size_of::<GpuTelemetry>() as u64;
        let staging_bufs = [
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("gpu_telemetry_staging_0"),
                size: tel_size,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }),
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("gpu_telemetry_staging_1"),
                size: tel_size,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }),
        ];

        let (towers_wgsl, proj_wgsl) = split_combat_wgsl(include_str!("../../shaders/combat_sim.wgsl"));

        // --- Compute Pipeline 1: step_towers (1 uniform + 7 storage buffers) ---
        let towers_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("combat_step_towers_wgsl"),
            source: wgpu::ShaderSource::Wgsl(towers_wgsl.into()),
        });

        let towers_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("combat_towers_bgl"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, false), // towers
                storage_entry(2, wgpu::ShaderStages::COMPUTE, false), // projectiles
                storage_entry(3, wgpu::ShaderStages::COMPUTE, false), // proj_cursor
                storage_entry(4, wgpu::ShaderStages::COMPUTE, true),  // books
                storage_entry(5, wgpu::ShaderStages::COMPUTE, false), // book_hp
                storage_entry(6, wgpu::ShaderStages::COMPUTE, true),  // hash_counts
                storage_entry(7, wgpu::ShaderStages::COMPUTE, true),  // hash_bins
            ],
        });

        let towers_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("combat_towers_pl"),
            bind_group_layouts: &[&towers_bgl],
            push_constant_ranges: &[],
        });

        let towers_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("combat_step_towers"),
            layout: Some(&towers_pl),
            module: &towers_shader,
            entry_point: Some("step_towers"),
            compilation_options: Default::default(),
            cache: None,
        });

        let towers_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("combat_towers_bg"),
            layout: &towers_bgl,
            entries: &[
                buf_entry(0, &world_grid.sim_params_buf),
                buf_entry(1, &towers_buf),
                buf_entry(2, &projectiles_buf),
                buf_entry(3, &proj_cursor_buf),
                buf_entry(4, &swarm.books_buf),
                buf_entry(5, &swarm.book_hp_buf),
                buf_entry(6, &swarm.hash_counts_buf),
                buf_entry(7, &swarm.hash_bins_buf),
            ],
        });

        // --- Compute Pipeline 2: step_projectiles (1 uniform + 7 storage buffers) ---
        let proj_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("combat_step_projectiles_wgsl"),
            source: wgpu::ShaderSource::Wgsl(proj_wgsl.into()),
        });

        let projectiles_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("combat_projectiles_bgl"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, false), // projectiles
                storage_entry(2, wgpu::ShaderStages::COMPUTE, false), // books
                storage_entry(3, wgpu::ShaderStages::COMPUTE, false), // book_hp
                storage_entry(4, wgpu::ShaderStages::COMPUTE, true),  // world_cells
                storage_entry(5, wgpu::ShaderStages::COMPUTE, false), // water_cells
                storage_entry(6, wgpu::ShaderStages::COMPUTE, true),  // hash_counts
                storage_entry(7, wgpu::ShaderStages::COMPUTE, true),  // hash_bins
                storage_entry(8, wgpu::ShaderStages::COMPUTE, false),
            ],
        });

        let projectiles_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("combat_projectiles_pl"),
            bind_group_layouts: &[&projectiles_bgl],
            push_constant_ranges: &[],
        });

        let projectiles_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("combat_step_projectiles"),
                layout: Some(&projectiles_pl),
                module: &proj_shader,
                entry_point: Some("step_projectiles"),
                compilation_options: Default::default(),
                cache: None,
            });

        let projectiles_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("combat_projectiles_bg"),
            layout: &projectiles_bgl,
            entries: &[
                buf_entry(0, &world_grid.sim_params_buf),
                buf_entry(1, &projectiles_buf),
                buf_entry(2, &swarm.books_buf),
                buf_entry(3, &swarm.book_hp_buf),
                buf_entry(4, &world_grid.world_cells_buf),
                buf_entry(5, &world_grid.water_ping_buf),
                buf_entry(6, &swarm.hash_counts_buf),
                buf_entry(7, &swarm.hash_bins_buf),
                buf_entry(8, &telemetry_buf),
            ],
        });

        // --- Compute Pipeline 3: step_pages_economy (1 uniform + 7 storage buffers) ---
        let pages_econ_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("pages_economy_wgsl"),
            source: wgpu::ShaderSource::Wgsl(concat!(include_str!("../../shaders/ledger.wgsl"),include_str!("../../shaders/pages_economy.wgsl")).into()),
        });
        let pages_economy_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("pages_economy_bgl"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, false), // pages
                storage_entry(2, wgpu::ShaderStages::COMPUTE, false), // books
                storage_entry(3, wgpu::ShaderStages::COMPUTE, false), // ledger
                storage_entry(4, wgpu::ShaderStages::COMPUTE, true),  // hash_counts
                storage_entry(5, wgpu::ShaderStages::COMPUTE, true),  // hash_bins
                storage_entry(6, wgpu::ShaderStages::COMPUTE, true),  // towers
                storage_entry(7, wgpu::ShaderStages::COMPUTE, false), // telemetry
                storage_entry(8, wgpu::ShaderStages::COMPUTE, true),  // needles
            ],
        });
        let pages_economy_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("pages_economy_pl"),
            bind_group_layouts: &[&pages_economy_bgl],
            push_constant_ranges: &[],
        });
        let pages_economy_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("step_pages_economy"),
                layout: Some(&pages_economy_pl),
                module: &pages_econ_shader,
                entry_point: Some("step_pages_economy"),
                compilation_options: Default::default(),
                cache: None,
            });
        let pages_economy_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("pages_economy_bg"),
            layout: &pages_economy_bgl,
            entries: &[
                buf_entry(0, &world_grid.sim_params_buf),
                buf_entry(1, &world_grid.pages_buf),
                buf_entry(2, &swarm.books_buf),
                buf_entry(3, &world_grid.ledger_buf),
                buf_entry(4, &swarm.hash_counts_buf),
                buf_entry(5, &swarm.hash_bins_buf),
                buf_entry(6, &towers_buf),
                buf_entry(7, &telemetry_buf),
                buf_entry(8, &needles_buf),
            ],
        });

        let step_needles_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("press_needles_sim_wgsl"),
            source: wgpu::ShaderSource::Wgsl(concat!(include_str!("../../shaders/ledger.wgsl"),include_str!("../../shaders/press_needles_sim.wgsl")).into()),
        });
        let step_needles_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("step_needles_bgl"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, false), // pages
                storage_entry(2, wgpu::ShaderStages::COMPUTE, false), // towers
                storage_entry(3, wgpu::ShaderStages::COMPUTE, false), // needles
                storage_entry(4, wgpu::ShaderStages::COMPUTE, false),
                storage_entry(5, wgpu::ShaderStages::COMPUTE, true),
                storage_entry(6, wgpu::ShaderStages::COMPUTE, false),
                storage_entry(7, wgpu::ShaderStages::COMPUTE, true),
                storage_entry(8, wgpu::ShaderStages::COMPUTE, true),
            ],
        });
        let step_needles_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("step_needles_pl"),
            bind_group_layouts: &[&step_needles_bgl],
            push_constant_ranges: &[],
        });
        let step_needles_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("step_press_needles"),
                layout: Some(&step_needles_pl),
                module: &step_needles_shader,
                entry_point: Some("step_press_needles"),
                compilation_options: Default::default(),
                cache: None,
            });
        let step_needles_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("step_needles_bg"),
            layout: &step_needles_bgl,
            entries: &[
                buf_entry(0, &world_grid.sim_params_buf),
                buf_entry(1, &world_grid.pages_buf),
                buf_entry(2, &towers_buf),
                buf_entry(3, &needles_buf),
                buf_entry(4, &world_grid.ledger_buf),
                buf_entry(5, &swarm.books_buf),
                buf_entry(6, &swarm.book_hp_buf),
                buf_entry(7, &swarm.hash_counts_buf),
                buf_entry(8, &swarm.hash_bins_buf),
            ],
        });

        // --- Render Pipeline: instanced projectiles directly from projectiles_buf ---
        let render_uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("proj_render_uniforms"),
            size: std::mem::size_of::<ProjRenderUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let render_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("proj_render_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/proj_render.wgsl").into()),
        });

        let render_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("proj_render_bgl"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::VERTEX),
                storage_entry(1, wgpu::ShaderStages::VERTEX, true),
            ],
        });

        let render_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("proj_render_pl"),
            bind_group_layouts: &[&render_bgl],
            push_constant_ranges: &[],
        });

        let render_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("proj_render_pipeline"),
            layout: Some(&render_pl),
            vertex: wgpu::VertexState {
                module: &render_shader,
                entry_point: Some("vs_main"),
                buffers: &[],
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

        let render_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("proj_render_bg"),
            layout: &render_bgl,
            entries: &[
                buf_entry(0, &render_uniform_buf),
                buf_entry(1, &projectiles_buf),
            ],
        });

        // --- Render Pipeline 2: Bookbinder Press Red-String Needles ---
        let needles_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("press_needles_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/press_needles.wgsl").into()),
        });
        let needles_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("press_needles_bgl"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::VERTEX),
                storage_entry(1, wgpu::ShaderStages::VERTEX, true), // towers
                storage_entry(2, wgpu::ShaderStages::VERTEX, true), // needles
            ],
        });
        let needles_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("press_needles_pl"),
            bind_group_layouts: &[&needles_bgl],
            push_constant_ranges: &[],
        });
        let needles_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("press_needles_pipeline"),
            layout: Some(&needles_pl),
            vertex: wgpu::VertexState {
                module: &needles_shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &needles_shader,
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
        let needles_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("press_needles_bg"),
            layout: &needles_bgl,
            entries: &[
                buf_entry(0, &render_uniform_buf),
                buf_entry(1, &towers_buf),
                buf_entry(2, &needles_buf),
            ],
        });

        Self {
            towers_buf,
            projectiles_buf,
            proj_cursor_buf,
            telemetry_buf,
            needles_buf,
            staging_bufs,
            map_ready: [
                Arc::new(AtomicU8::new(0)),
                Arc::new(AtomicU8::new(0)),
            ],
            mapping_active: [false, false],
            pending_map: [false, false],
            frame_idx: 0,
            serial: [0;2], received: 0, uploaded: Vec::new(),
            last_telemetry: GpuTelemetry::default(),
            towers_pipeline,
            towers_bg,
            projectiles_pipeline,
            projectiles_bg,
            pages_economy_pipeline,
            pages_economy_bg,
            step_needles_pipeline,
            step_needles_bg,
            render_pipeline,
            render_uniform_buf,
            render_bg,
            needles_pipeline,
            needles_bg,
        }
    }

    pub fn reset(&mut self, queue: &wgpu::Queue) {
        let zero_towers = vec![0u8; MAX_GPU_TOWERS as usize * std::mem::size_of::<GpuTower>()];
        let zero_projs =
            vec![0u8; MAX_GPU_PROJECTILES as usize * std::mem::size_of::<GpuProjectile>()];
        let zero_needles = vec![0u8; MAX_GPU_TOWERS as usize * std::mem::size_of::<PressNeedleState>()];
        queue.write_buffer(&self.towers_buf, 0, &zero_towers);
        queue.write_buffer(&self.needles_buf, 0, &zero_needles);
        queue.write_buffer(&self.projectiles_buf, 0, &zero_projs);
        queue.write_buffer(&self.proj_cursor_buf, 0, &[0u8; 4]);
        queue.write_buffer(
            &self.telemetry_buf,
            0,
            bytemuck::bytes_of(&GpuTelemetry::default()),
        );
        self.pending_map = [false, false];
        self.received = self.frame_idx;
        self.uploaded.clear();
        self.last_telemetry = GpuTelemetry::default();
    }

    pub fn upload_towers(&mut self, queue: &wgpu::Queue, towers: &[GpuTower]) {
        for (slot, tower) in towers.iter().enumerate() {
            let offset = (slot * std::mem::size_of::<GpuTower>()) as u64;
            let bytes = bytemuck::bytes_of(tower);
            if self
                .uploaded
                .get(slot)
                .is_some_and(|old| old.flags[3] >> 8 == tower.flags[3] >> 8)
            {
                // Preserve live cooldown, ammunition and aim. Clamp ammo on the GPU.
                queue.write_buffer(&self.towers_buf, offset, &bytes[..28]);
                queue.write_buffer(&self.towers_buf, offset + 36, &bytes[36..40]);
                queue.write_buffer(&self.towers_buf, offset + 44, &bytes[44..]);
            } else {
                queue.write_buffer(&self.towers_buf, offset, bytes);
                queue.write_buffer(
                    &self.telemetry_buf,
                    std::mem::offset_of!(GpuTelemetry, harvest) as u64 + slot as u64 * 8,
                    bytemuck::cast_slice(&[tower.flags[3] >> 8, 0u32]),
                );
                queue.write_buffer(
                    &self.needles_buf,
                    (slot * std::mem::size_of::<PressNeedleState>()) as u64,
                    bytemuck::bytes_of(&PressNeedleState::default()),
                );
            }
        }
        self.uploaded = towers.to_vec();
    }

    pub fn dispatch_compute(&self, cp: &mut wgpu::ComputePass<'_>, tower_count: u32) {
        let clamped_towers = tower_count.min(MAX_GPU_TOWERS);
        if clamped_towers > 0 {
            cp.set_pipeline(&self.towers_pipeline);
            cp.set_bind_group(0, &self.towers_bg, &[]);
            cp.dispatch_workgroups(clamped_towers.div_ceil(64), 1, 1);
        }

        cp.set_pipeline(&self.projectiles_pipeline);
        cp.set_bind_group(0, &self.projectiles_bg, &[]);
        cp.dispatch_workgroups(MAX_GPU_PROJECTILES.div_ceil(64), 1, 1);

        if clamped_towers > 0 {
            cp.set_pipeline(&self.step_needles_pipeline);
            cp.set_bind_group(0, &self.step_needles_bg, &[]);
            cp.dispatch_workgroups(clamped_towers.div_ceil(64), 1, 1);
        }

        cp.set_pipeline(&self.pages_economy_pipeline);
        cp.set_bind_group(0, &self.pages_economy_bg, &[]);
        cp.dispatch_workgroups(crate::gpu::types::MAX_GPU_PAGES.div_ceil(64), 1, 1);
    }

    pub fn copy_telemetry_to_staging(&mut self, encoder: &mut wgpu::CommandEncoder) {
        let slot = self.frame_idx & 1;
        if !self.mapping_active[slot] && !self.pending_map[slot] {
            encoder.copy_buffer_to_buffer(
                &self.telemetry_buf,
                0,
                &self.staging_bufs[slot],
                0,
                std::mem::size_of::<GpuTelemetry>() as u64,
            );
            self.pending_map[slot] = true;
            self.frame_idx += 1;
            self.serial[slot] = self.frame_idx;
        }
    }

    /// Non-blocking double-buffered telemetry readback using `Maintain::Poll` only.
    /// Returns latest snapshot gauges plus deltas accumulated since the previous poll.
    pub fn poll_telemetry(&mut self, device: &wgpu::Device) -> GpuTelemetry {
        device.poll(wgpu::Maintain::Poll);

        let previous = self.last_telemetry;
        let mut kicked_new_map = false;
        for slot in 0..2 {
            let state=self.map_ready[slot].load(Ordering::Acquire);
            if state==2 {
                // A later cumulative snapshot recovers any missed gameplay events.
                self.mapping_active[slot]=false;
                self.map_ready[slot].store(0,Ordering::Release);
            }
            if self.mapping_active[slot] && state==1 {
                {
                    let slice = self.staging_bufs[slot].slice(..);
                    let data = slice.get_mapped_range();
                    let sample: &GpuTelemetry = bytemuck::from_bytes(&data);
                    if self.serial[slot] > self.received {
                        self.last_telemetry = *sample;
                        self.received = self.serial[slot];
                    }
                }
                self.staging_bufs[slot].unmap();
                self.mapping_active[slot] = false;
                self.map_ready[slot].store(0, Ordering::Release);
            }

            if self.pending_map[slot] && !self.mapping_active[slot] {
                self.map_ready[slot].store(0, Ordering::Release);
                let flag = Arc::clone(&self.map_ready[slot]);
                self.staging_bufs[slot]
                    .slice(..)
                    .map_async(wgpu::MapMode::Read, move |res| {
                        flag.store(if res.is_ok() {1} else {2}, Ordering::Release);
                    });
                self.pending_map[slot] = false;
                self.mapping_active[slot] = true;
                kicked_new_map = true;
            }
        }

        if kicked_new_map {
            device.poll(wgpu::Maintain::Poll);
        }

        self.last_telemetry.since(previous)
    }

    pub fn update_render_uniforms(
        &self,
        queue: &wgpu::Queue,
        view_proj: [[f32; 4]; 4],
        time: f32,
        tower_count: u32,
    ) {
        let u = ProjRenderUniforms {
            view_proj,
            time_pad: [time, tower_count as f32, 0.0, 0.0],
        };
        queue.write_buffer(&self.render_uniform_buf, 0, bytemuck::bytes_of(&u));
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        rp.set_pipeline(&self.render_pipeline);
        rp.set_bind_group(0, &self.render_bg, &[]);
        rp.draw(0..PROJ_OCT_VERTICES, 0..MAX_GPU_PROJECTILES);

        rp.set_pipeline(&self.needles_pipeline);
        rp.set_bind_group(0, &self.needles_bg, &[]);
        rp.draw(0..126, 0..MAX_GPU_TOWERS);
    }
}

#[cfg(test)]
mod shader_tests {
    #[test]
    fn production_shaders_validate() {
        let ledger = include_str!("../../shaders/ledger.wgsl");
        let mut errors = Vec::new();
        for source in [
            crate::render::postfx::POST_SHADER,
            crate::render::diorama::DIORAMA_SHADER,
            crate::render::terrain_mesh::TERRAIN_SHADER,
        ] {
            let module =
                naga::front::wgsl::parse_str(source).unwrap_or_else(|e| panic!("{}", e.emit_to_string(source)));
            naga::valid::Validator::new(naga::valid::ValidationFlags::all(), naga::valid::Capabilities::all())
                .validate(&module)
                .unwrap_or_else(|e| panic!("{}", e.emit_to_string(source)));
        }
        for entry in std::fs::read_dir("shaders").unwrap().flatten() {
            let path = entry.path();
            if path.extension().and_then(|v| v.to_str()) != Some("wgsl") {
                continue;
            }
            let source = std::fs::read_to_string(&path).unwrap();
            let sources = match path.file_stem().unwrap().to_str().unwrap() {
                "combat_sim" => {
                    let (a, b) = super::split_combat_wgsl(&source);
                    vec![a, b]
                }
                "books_sim" | "press_needles_sim" | "pages_economy" => vec![format!("{ledger}{source}")],
                _ => vec![source],
            };
            for src in sources {
                let parsed = naga::front::wgsl::parse_str(&src).map_err(|e| e.emit_to_string(&src));
                let result = parsed.and_then(|module| {
                    naga::valid::Validator::new(
                        naga::valid::ValidationFlags::all(),
                        naga::valid::Capabilities::all(),
                    )
                    .validate(&module)
                    .map_err(|e| e.emit_to_string(&src))
                });
                if let Err(e) = result {
                    errors.push(format!("{path:?} {e}"));
                }
            }
        }
        assert!(errors.is_empty(), "{}", errors.join("\n"));
    }
}

#[test]
#[ignore = "requires a wgpu adapter and game atlases"]
fn gpu_roundtrip() {
    use crate::{
        gpu::types::*,
        sim::{rng::Mulberry32, world::World},
    };
    let instance = wgpu::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default(), None)).unwrap();
    let world = World::new(1337, &mut Mulberry32::new(1));
    let format = wgpu::TextureFormat::Rgba8UnormSrgb;
    let grid = GpuWorldGrid::new(&device, &queue, format, &world);
    let telemetry = GpuCombat::create_telemetry_buf(&device);
    let mut swarm = GpuBookSwarm::new(&device, &queue, format, &grid, &telemetry);
    let mut combat = GpuCombat::new(&device, format, &grid, &swarm, telemetry);
    let mut book: GpuBook = bytemuck::Zeroable::zeroed();
    book.pos_yaw = [world.heart_x + 6.0, 1.0, world.heart_z, 0.0];
    book.color_flags = [0, 1, 3, 0];
    book.scale_mass = [0.5; 4];
    swarm.spawn_batch(&queue, &[book; 80]);
    queue.write_buffer(&grid.ledger_buf, 4, bytemuck::bytes_of(&swarm.spawn_cursor));
    let mut params: SimParams = bytemuck::Zeroable::zeroed();
    params.max_books = MAX_GPU_BOOKS;
    params.max_pages = MAX_GPU_PAGES;
    params.max_projectiles = MAX_GPU_PROJECTILES;
    params.grid_dim = GRID_DIM;
    params.grid_origin = GRID_ORIGIN;
    params.hash_dim = HASH_DIM;
    params.dt = 0.016;
    params.heart_x = world.heart_x;
    params.heart_z = world.heart_z;
    let mut credited = 0;
    let mut slammed = false;
    let x = world.heart_x + 6.0;
    let z = world.heart_z;
    let y = world.get_height_at(x, z) + 0.15;
    let mut page = GpuPage {
        pos_scale: [x, y, z, 1.0],
        vel_life: [0.0, 0.0, 0.0, 1.0],
        rot_meta: [0.0; 4],
    };
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("test book motion"),
        size: swarm.books_buf.size(),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    for step in 0..76 {
        if step==55 {
            // A full second on a deep pile must include travel after a single bite.
            grid.reset_simulation(&queue,&world);
            combat.reset(&queue);
            swarm.reset(&queue);
            params.active_combat=1;
            params.tower_count=0;
            params.dt=0.05;
            book.color_flags=[0,BOOK_FLAG_ALIVE,3,0];
            book.pos_yaw=[x,y,z,0.0];
            book.vel_phase=[0.;4];
            book.wet_flash_hp=[0.,0.,100.,1.];
            swarm.spawn_batch(&queue,&[book]);
            queue.write_buffer(&grid.ledger_buf,4,bytemuck::bytes_of(&swarm.spawn_cursor));
            page.pos_scale=[x,y,z,40.];
            queue.write_buffer(&grid.pages_buf,0,bytemuck::bytes_of(&page));
        }
        if step == 54 {
            grid.reset_simulation(&queue, &world);
            swarm.reset(&queue);
            book.pos_yaw = [80.0, y, 80.0, 0.0];
            let mut shoved = book;
            shoved.color_flags[1] |= 1 << 20;
            shoved.pos_yaw[0] += 3.0;
            swarm.spawn_batch(&queue, &[book, shoved]);
            queue.write_buffer(&grid.ledger_buf, 4, bytemuck::bytes_of(&swarm.spawn_cursor));
        }
        if step == 40 {
            // Cross the middle of an extended thread, away from its needle.
            grid.reset_simulation(&queue, &world);
            combat.reset(&queue);
            swarm.reset(&queue);
            params.active_combat = 1;
            params.tower_count = 1;
            book.color_flags = [0, BOOK_FLAG_ALIVE, 3, 0];
            book.pos_yaw = [x, y, z, 0.0];
            book.wet_flash_hp = [0.0, 0.0, 100.0, 2.0];
            book.vel_phase[0] = -4.0;
            swarm.spawn_batch(&queue, &[book]);
            queue.write_buffer(&grid.ledger_buf, 4, bytemuck::bytes_of(&swarm.spawn_cursor));
            combat.upload_towers(&queue, &[GpuTower {
                pos_range: [x - 1.5, y, z, 5.2],
                stats: [34.0, 0.46, 8.0, 0.0],
                ammo_aim: [5.0, 5.0, 0.0, 0.0],
                flags: [2, 0, 0, 256],
            }]);
            let mut needle = PressNeedleState::default();
            needle.pos_state = [x + 1.5, y, z, 2.0];
            needle.dir_timer = [1.0, 0.0, 0.0, 0.5];
            queue.write_buffer(&combat.needles_buf, 0, bytemuck::bytes_of(&needle));
        }
        if step == 41 {
            params.tower_count = 0;
        }
        if step == 3 || step == 7 {
            grid.reset_simulation(&queue, &world);
            combat.reset(&queue);
            swarm.reset(&queue);
            params.dt = 0.05;
            params.active_combat = 1;
            if step == 3 {
                // One eaten sheet returns two in addition to the two original sheets.
                book.pos_yaw[1] = y;
                book.wet_flash_hp[2] = 100.0;
                swarm.spawn_batch(&queue, &[book]);
                queue.write_buffer(&grid.ledger_buf, 4, bytemuck::bytes_of(&swarm.spawn_cursor));
            } else {
                // A weak book in blast range must survive until the stack returns.
                book.wet_flash_hp[2] = 1.0;
                book.pos_yaw[2] = z + 3.0;
                book.color_flags[1] = BOOK_FLAG_ALIVE | BOOK_FLAG_FLYING;
                swarm.spawn_batch(&queue, &[book]);
                queue.write_buffer(&grid.ledger_buf, 4, bytemuck::bytes_of(&swarm.spawn_cursor));
                // Two competing Presses must bind a pile exactly once.
                params.tower_count = 2;
                page.pos_scale[3] = 18.0;
                let mut presses = [GpuTower {
                    pos_range: [x - 1.5, y, z, 5.2],
                    stats: [34.0, 0.46, 8.0, 0.0],
                    ammo_aim: [5.0, 5.0, 0.0, 0.0],
                    flags: [2, 0, 0, 256],
                }; 2];
                for press in &mut presses {
                    press.flags[2] = STORY_FLAG_ANTI_AIR;
                }
                presses[1].flags[3] = 512;
                presses[1].pos_range[0] = x + 1.5;
                combat.upload_towers(&queue, &presses);
            }
            queue.write_buffer(&grid.pages_buf, 0, bytemuck::bytes_of(&page));
        }
        if step == 4 {
            queue.write_buffer(
                &swarm.book_hp_buf,
                0,
                bytemuck::cast_slice(&vec![0i32; MAX_GPU_BOOKS as usize]),
            );
        }
        params.time = step as f32;
        grid.update_sim_params(&queue, &params);
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let mut cp = encoder.begin_compute_pass(&Default::default());
            grid.dispatch_compute(&mut cp);
            swarm.dispatch_hash(&mut cp);
            combat.dispatch_compute(&mut cp, params.tower_count);
            swarm.dispatch_step(&mut cp);
        }
        if step == 40 || step == 54 || step==75 {
            encoder.copy_buffer_to_buffer(&swarm.books_buf, 0, &readback, 0, readback.size());
        }
        combat.copy_telemetry_to_staging(&mut encoder);
        queue.submit(Some(encoder.finish()));
        combat.poll_telemetry(&device);
        device.poll(wgpu::Maintain::Wait);
        let tel = combat.poll_telemetry(&device);
        if step == 0 {
            assert_eq!(tel.peak_bin, 80);
        }
        if step == 1 {
            assert_eq!(tel.gold_delta, 240);
        }
        if step == 2 {
            assert_eq!(tel.pages_active, 160);
        }
        if step == 6 {
            assert_eq!(tel.pages_active, 4);
        }
        if step == 40 || step == 54 || step==75 {
            let slice = readback.slice(..);
            slice.map_async(wgpu::MapMode::Read, |result| result.unwrap());
            device.poll(wgpu::Maintain::Wait);
            {
                let data = slice.get_mapped_range();
                let live = bytemuck::cast_slice::<_, GpuBook>(&data).iter()
                    .filter(|b| b.color_flags[1] & BOOK_FLAG_ALIVE != 0);
                if step==75 {
                    let b=live.into_iter().next().unwrap();
                    assert_eq!((b.color_flags[3]>>8)&4095,1);
                    assert!((b.pos_yaw[0]-x).hypot(b.pos_yaw[2]-z)>0.1);
                }else if step == 40 {
                    assert_eq!(tel.snared, 1);
                    let v = live.into_iter().next().unwrap().vel_phase;
                    assert!(v[0].hypot(v[2]) < 2.0, "thread failed to brake {v:?}");
                } else {
                    let flags: Vec<_> = live.map(|b| b.color_flags[1]).collect();
                    assert_eq!(flags.len(), 2);
                    assert_eq!(flags.iter().filter(|&&v| v & BOOK_FLAG_FALLING != 0).count(), 1);
                    assert!(flags.iter().any(|&v| v & BOOK_FLAG_FALLING != 0 && v & (1 << 20) != 0));
                }
            }
            readback.unmap();
        }
        if step == 52 { assert_eq!(tel.snared, 0); }
        if (7..40).contains(&step) {
            let n = tel.harvest[0][1] + tel.harvest[1][1];
            assert_eq!(n, tel.pages_harvested_delta);
            if tel.kills_delta != 0 {
                assert_eq!(credited, 18, "Press must wait for a completed stack");
                slammed = true;
                params.active_combat = 0;
            }
            credited += n;
        }
    }
    assert_eq!(credited, 18);
    assert!(slammed);
}
