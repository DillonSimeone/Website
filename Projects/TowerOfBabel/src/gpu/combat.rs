//! Phase 4: GPU-Compute Combat Simulation & Instanced Projectile Rendering.
//!
//! Owns tower/projectile/telemetry buffers, `step_towers` and `step_projectiles`
//! compute pipelines (each <= 7 storage buffers, within wgpu default limit of 8),
//! double-buffered non-blocking `Maintain::Poll` telemetry readback, and the
//! single-draw instanced projectile render pipeline.

use std::sync::atomic::{AtomicBool, Ordering};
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
    map_ready: [Arc<AtomicBool>; 2],
    mapping_active: [bool; 2],
    pending_map: [bool; 2],
    frame_idx: usize,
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
            ],
        });

        // --- Compute Pipeline 3: step_pages_economy (1 uniform + 7 storage buffers) ---
        let pages_econ_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("pages_economy_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/pages_economy.wgsl").into()),
        });
        let pages_economy_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("pages_economy_bgl"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, false), // pages
                storage_entry(2, wgpu::ShaderStages::COMPUTE, false), // books
                storage_entry(3, wgpu::ShaderStages::COMPUTE, false), // book_hp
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
                buf_entry(3, &swarm.book_hp_buf),
                buf_entry(4, &swarm.hash_counts_buf),
                buf_entry(5, &swarm.hash_bins_buf),
                buf_entry(6, &towers_buf),
                buf_entry(7, &telemetry_buf),
                buf_entry(8, &needles_buf),
            ],
        });

        let step_needles_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("press_needles_sim_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/press_needles_sim.wgsl").into()),
        });
        let step_needles_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("step_needles_bgl"),
            entries: &[
                uniform_entry(0, wgpu::ShaderStages::COMPUTE),
                storage_entry(1, wgpu::ShaderStages::COMPUTE, false), // pages
                storage_entry(2, wgpu::ShaderStages::COMPUTE, true),  // towers
                storage_entry(3, wgpu::ShaderStages::COMPUTE, false), // needles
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
                Arc::new(AtomicBool::new(false)),
                Arc::new(AtomicBool::new(false)),
            ],
            mapping_active: [false, false],
            pending_map: [false, false],
            frame_idx: 0,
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
        self.last_telemetry = GpuTelemetry::default();
    }

    pub fn upload_towers(&self, queue: &wgpu::Queue, towers: &[GpuTower]) {
        let count = towers.len().min(MAX_GPU_TOWERS as usize);
        if count > 0 {
            queue.write_buffer(&self.towers_buf, 0, bytemuck::cast_slice(&towers[..count]));
        }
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
            self.frame_idx = self.frame_idx.wrapping_add(1);
        }
    }

    /// Non-blocking double-buffered telemetry readback using `Maintain::Poll` only.
    /// Returns latest snapshot gauges plus deltas accumulated since the previous poll.
    pub fn poll_telemetry(&mut self, device: &wgpu::Device) -> GpuTelemetry {
        device.poll(wgpu::Maintain::Poll);

        let mut kicked_new_map = false;
        for slot in 0..2 {
            if self.mapping_active[slot] && self.map_ready[slot].load(Ordering::Acquire) {
                {
                    let slice = self.staging_bufs[slot].slice(..);
                    let data = slice.get_mapped_range();
                    let sample: &GpuTelemetry = bytemuck::from_bytes(&data);
                    self.last_telemetry.alive_books = sample.alive_books;
                    self.last_telemetry.pages_active = sample.pages_active;
                    self.last_telemetry.projectiles_active = sample.projectiles_active;
                    self.last_telemetry.waterfalls_active = sample.waterfalls_active;
                    self.last_telemetry.kills_delta =
                        self.last_telemetry.kills_delta.saturating_add(sample.kills_delta);
                    self.last_telemetry.gold_delta =
                        self.last_telemetry.gold_delta.saturating_add(sample.gold_delta);
                    self.last_telemetry.heart_damage_delta = self
                        .last_telemetry
                        .heart_damage_delta
                        .saturating_add(sample.heart_damage_delta);
                    self.last_telemetry.ring_outs_delta = self
                        .last_telemetry
                        .ring_outs_delta
                        .saturating_add(sample.ring_outs_delta);
                    self.last_telemetry.pages_harvested_delta = self
                        .last_telemetry
                        .pages_harvested_delta
                        .saturating_add(sample.pages_harvested_delta);
                }
                self.staging_bufs[slot].unmap();
                self.mapping_active[slot] = false;
                self.map_ready[slot].store(false, Ordering::Release);
            }

            if self.pending_map[slot] && !self.mapping_active[slot] {
                self.map_ready[slot].store(false, Ordering::Release);
                let flag = Arc::clone(&self.map_ready[slot]);
                self.staging_bufs[slot]
                    .slice(..)
                    .map_async(wgpu::MapMode::Read, move |res| {
                        if res.is_ok() {
                            flag.store(true, Ordering::Release);
                        }
                    });
                self.pending_map[slot] = false;
                self.mapping_active[slot] = true;
                kicked_new_map = true;
            }
        }

        if kicked_new_map {
            device.poll(wgpu::Maintain::Poll);
        }

        let out = self.last_telemetry;
        self.last_telemetry.kills_delta = 0;
        self.last_telemetry.gold_delta = 0;
        self.last_telemetry.heart_damage_delta = 0;
        self.last_telemetry.ring_outs_delta = 0;
        self.last_telemetry.pages_harvested_delta = 0;
        out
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
