//! GPU World Grid, 2D Shallow-Water Simulation, Waterfalls, & Loose Parchment Pages.
//! Owns canonical world-grid, water ping/pong, and page pool and shared ledger GPU resources.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::gpu::types::{
    GpuPage, SimParams, WaterCellGpu, WorldCellGpu, GRID_CELLS_TOTAL, GRID_DIM, GRID_ORIGIN,
    HASH_DIM, MAX_GPU_BOOKS, MAX_GPU_PAGES, MAX_GPU_PROJECTILES,
};
use crate::sim::world::{CellType, World, SUB_PER_CELL};

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable, Debug)]
pub struct RenderUniforms {
    pub view_proj: [[f32; 4]; 4],
    pub time_pad: [f32; 4], // [time, wind_dir_x, wind_dir_z, wind_speed]
}

const LEDGER_BYTES: usize = 6 * 1024 * 1024;

fn cell_type_to_u32(ct: CellType) -> u32 {
    match ct {
        CellType::Empty => 0,
        CellType::Grass => 1,
        CellType::Path => 2,
        CellType::Water => 3,
        CellType::Heart => 4,
        CellType::Lava => 5,
    }
}

pub struct GpuWorldGrid {
    pub sim_params_buf: wgpu::Buffer,
    pub world_cells_buf: wgpu::Buffer,
    pub water_ping_buf: wgpu::Buffer,
    pub water_pong_buf: wgpu::Buffer,
    pub pages_buf: wgpu::Buffer,
    pub ledger_buf: wgpu::Buffer,
    pub render_uniform_buf: wgpu::Buffer,

    water_step_pipeline: wgpu::ComputePipeline,
    water_copy_pipeline: wgpu::ComputePipeline,
    water_step_bg: wgpu::BindGroup,
    water_copy_bg: wgpu::BindGroup,

    pages_sim_pipeline: wgpu::ComputePipeline,
    pages_sim_bg: wgpu::BindGroup,

    water_render_pipeline: wgpu::RenderPipeline,
    waterfall_render_pipeline: wgpu::RenderPipeline,
    water_render_bg: wgpu::BindGroup,

    compact: wgpu::ComputePipeline,
    compact_bg: wgpu::BindGroup,
    draws: wgpu::Buffer,
    ids: wgpu::Buffer,
    pages_render_pipeline: wgpu::RenderPipeline,
    pages_render_bg: wgpu::BindGroup,
}

impl GpuWorldGrid {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        color_format: wgpu::TextureFormat,
        world: &World,
    ) -> Self {
        let initial_params = SimParams {
            dt: 1.0 / 60.0,
            time: 0.0,
            wind_dir_x: world.wind_dir[0],
            wind_dir_z: world.wind_dir[1],
            wind_speed: world.wind_speed,
            heart_x: world.heart_x,
            heart_z: world.heart_z,
            grid_dim: GRID_DIM,
            grid_origin: GRID_ORIGIN,
            hash_dim: HASH_DIM,
            max_books: MAX_GPU_BOOKS,
            tower_count: 0,
            max_projectiles: MAX_GPU_PROJECTILES,
            max_pages: MAX_GPU_PAGES,
            frame_seed: world.seed,
            active_combat: 0,
        };

        let sim_params_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("gpu_sim_params_buf"),
            contents: bytemuck::bytes_of(&initial_params),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let world_cells_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_world_cells_buf"),
            size: (GRID_CELLS_TOTAL * std::mem::size_of::<WorldCellGpu>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let water_buf_size = (GRID_CELLS_TOTAL * std::mem::size_of::<WaterCellGpu>()) as u64;
        let water_ping_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_water_ping_buf"),
            size: water_buf_size,
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::COPY_DST
                | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let water_pong_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_water_pong_buf"),
            size: water_buf_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let pages_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_pages_buf"),
            size: (MAX_GPU_PAGES as usize * std::mem::size_of::<GpuPage>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let ledger_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("gpu_ledger_buf"),
            contents: &vec![0u8; LEDGER_BYTES],
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });

        let render_uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("gpu_world_render_uniform_buf"),
            contents: bytemuck::bytes_of(&RenderUniforms {
                view_proj: [[0.0; 4]; 4],
                time_pad: [0.0, world.wind_dir[0], world.wind_dir[1], world.wind_speed],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        // --- Water Compute Pipelines (step_water + copy_back) ---
        let water_sim_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("water_sim_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let water_step_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("water_step_bg"),
            layout: &water_sim_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: sim_params_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: world_cells_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: water_ping_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: water_pong_buf.as_entire_binding(),
                },
            ],
        });

        let water_copy_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("water_copy_bg"),
            layout: &water_sim_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: sim_params_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: world_cells_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: water_pong_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: water_ping_buf.as_entire_binding(),
                },
            ],
        });

        let water_sim_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("water_sim_pl"),
            bind_group_layouts: &[&water_sim_bgl],
            push_constant_ranges: &[],
        });

        let water_sim_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("water_sim_shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/water_sim.wgsl").into()),
        });

        let water_step_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("water_step_pipeline"),
                layout: Some(&water_sim_pl),
                module: &water_sim_shader,
                entry_point: Some("step_water"),
                compilation_options: Default::default(),
                cache: None,
            });

        let water_copy_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("water_copy_pipeline"),
                layout: Some(&water_sim_pl),
                module: &water_sim_shader,
                entry_point: Some("copy_back"),
                compilation_options: Default::default(),
                cache: None,
            });

        // --- Pages Compute Pipeline (step_pages) ---
        let pages_sim_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("pages_sim_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let pages_sim_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("pages_sim_bg"),
            layout: &pages_sim_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: sim_params_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: world_cells_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: pages_buf.as_entire_binding(),
                },
            ],
        });

        let pages_sim_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("pages_sim_pl"),
            bind_group_layouts: &[&pages_sim_bgl],
            push_constant_ranges: &[],
        });

        let pages_sim_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("pages_sim_shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/pages_sim.wgsl").into()),
        });

        let pages_sim_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("pages_sim_pipeline"),
            layout: Some(&pages_sim_pl),
            module: &pages_sim_shader,
            entry_point: Some("step_pages"),
            compilation_options: Default::default(),
            cache: None,
        });

        // --- Water & Waterfall Render Pipelines ---
        let water_render_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("water_render_bgl"),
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
            ],
        });

        let water_render_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("water_render_bg"),
            layout: &water_render_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: render_uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: world_cells_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: water_ping_buf.as_entire_binding(),
                },
            ],
        });

        let water_render_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("water_render_pl"),
            bind_group_layouts: &[&water_render_bgl],
            push_constant_ranges: &[],
        });

        let water_render_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("water_render_shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/water_render.wgsl").into()),
        });

        let water_render_pipeline =
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("water_render_pipeline"),
                layout: Some(&water_render_pl),
                vertex: wgpu::VertexState {
                    module: &water_render_shader,
                    entry_point: Some("vs_water"),
                    buffers: &[wgpu::VertexBufferLayout {
                        array_stride:4,step_mode:wgpu::VertexStepMode::Instance,
                        attributes:&wgpu::vertex_attr_array![0=>Uint32],
                    }],
                    compilation_options: Default::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &water_render_shader,
                    entry_point: Some("fs_water"),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: color_format,
                        blend: Some(wgpu::BlendState::ALPHA_BLENDING),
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
                    depth_write_enabled: false,
                    depth_compare: wgpu::CompareFunction::Less,
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                multisample: Default::default(),
                multiview: None,
                cache: None,
            });

        let waterfall_render_pipeline =
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("waterfall_render_pipeline"),
                layout: Some(&water_render_pl),
                vertex: wgpu::VertexState {
                    module: &water_render_shader,
                    entry_point: Some("vs_waterfall"),
                    buffers: &[wgpu::VertexBufferLayout {
                        array_stride:4,step_mode:wgpu::VertexStepMode::Instance,
                        attributes:&wgpu::vertex_attr_array![0=>Uint32],
                    }],
                    compilation_options: Default::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &water_render_shader,
                    entry_point: Some("fs_waterfall"),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: color_format,
                        blend: Some(wgpu::BlendState::ALPHA_BLENDING),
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
                    depth_write_enabled: false,
                    depth_compare: wgpu::CompareFunction::Less,
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                multisample: Default::default(),
                multiview: None,
                cache: None,
            });

        // --- Curved Parchment Pages Render Pipeline ---
        let pages_render_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("pages_render_bgl"),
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
            ],
        });

        let pages_render_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("pages_render_bg"),
            layout: &pages_render_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: render_uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: pages_buf.as_entire_binding(),
                },
            ],
        });

        let pages_render_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("pages_render_pl"),
            bind_group_layouts: &[&pages_render_bgl],
            push_constant_ranges: &[],
        });

        let pages_render_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("pages_render_shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../shaders/pages_render.wgsl").replace("@builtin(instance_index)", "@location(0)").into()),
        });

        let pages_render_pipeline =
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("pages_render_pipeline"),
                layout: Some(&pages_render_pl),
                vertex: wgpu::VertexState {
                    module: &pages_render_shader,
                    entry_point: Some("vs_main"),
                    buffers: &[wgpu::VertexBufferLayout {
                        array_stride:4,step_mode:wgpu::VertexStepMode::Instance,
                        attributes:&wgpu::vertex_attr_array![0=>Uint32],
                    }],
                    compilation_options: Default::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &pages_render_shader,
                    entry_point: Some("fs_main"),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: color_format,
                        blend: Some(wgpu::BlendState::ALPHA_BLENDING),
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

        let draws=device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label:Some("page and water draws"),
            contents:bytemuck::cast_slice(&[48u32,0,0,0, 36,0,0,0, 144,0,0,0]),
            usage:wgpu::BufferUsages::STORAGE|wgpu::BufferUsages::INDIRECT|wgpu::BufferUsages::COPY_DST,
        });
        let ids=device.create_buffer(&wgpu::BufferDescriptor {
            label:Some("active grid indices"),size:3*GRID_CELLS_TOTAL as u64*4,
            usage:wgpu::BufferUsages::STORAGE|wgpu::BufferUsages::VERTEX,
            mapped_at_creation:false,
        });
        let module=device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label:Some("visible grid"),source:wgpu::ShaderSource::Wgsl(include_str!("../../shaders/visible_grid.wgsl").into())
        });
        let compact=device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label:Some("compact grid"),layout:None,module:&module,entry_point:Some("compact_grid"),
            compilation_options:Default::default(),cache:None,
        });
        let compact_bg=device.create_bind_group(&wgpu::BindGroupDescriptor {
            label:Some("compact grid"),layout:&compact.get_bind_group_layout(0),
            entries:&[
                wgpu::BindGroupEntry{binding:0,resource:pages_buf.as_entire_binding()},
                wgpu::BindGroupEntry{binding:1,resource:water_ping_buf.as_entire_binding()},
                wgpu::BindGroupEntry{binding:2,resource:draws.as_entire_binding()},
                wgpu::BindGroupEntry{binding:3,resource:ids.as_entire_binding()},
            ],
        });
        let grid = Self {
            draws,ids,compact,compact_bg,
            sim_params_buf,
            world_cells_buf,
            water_ping_buf,
            water_pong_buf,
            pages_buf,
            ledger_buf,
            render_uniform_buf,
            water_step_pipeline,
            water_copy_pipeline,
            water_step_bg,
            water_copy_bg,
            pages_sim_pipeline,
            pages_sim_bg,
            water_render_pipeline,
            waterfall_render_pipeline,
            water_render_bg,
            pages_render_pipeline,
            pages_render_bg,
        };
        grid.reset_simulation(queue, world);
        grid
    }

    /// Flattens `world.verts`/`world.cells`/`world.flow`/`world.springs` into the 256x256
    /// `WorldCellGpu` grid and initializes shallow water depth on Water & Spring cells.
    pub fn upload_world(&self, queue: &wgpu::Queue, world: &World) {
        let dim = GRID_DIM as usize;
        let mut cells = Vec::with_capacity(GRID_CELLS_TOTAL);
        cells.resize(GRID_CELLS_TOTAL, WorldCellGpu::zeroed());

        let mut water_init = Vec::with_capacity(GRID_CELLS_TOTAL);
        water_init.resize(GRID_CELLS_TOTAL, WaterCellGpu::zeroed());

        for iz in 0..dim {
            let hz = GRID_ORIGIN + iz as i32;
            for ix in 0..dim {
                let hx = GRID_ORIGIN + ix as i32;
                let idx = iz * dim + ix;

                let Some(v) = world.get_vert(hx, hz) else {
                    continue;
                };

                // Resolve owning 2x2 cell (falling back to -1 offsets on +X/+Z exposed chunk rims)
                let gx0 = hx.div_euclid(SUB_PER_CELL);
                let gz0 = hz.div_euclid(SUB_PER_CELL);
                let gx_n = (hx - 1).div_euclid(SUB_PER_CELL);
                let gz_n = (hz - 1).div_euclid(SUB_PER_CELL);
                let candidates = [(gx0, gz0), (gx_n, gz0), (gx0, gz_n), (gx_n, gz_n)];

                let mut resolved_coord = (gx0, gz0);
                let mut resolved_type = 1u32;
                for &(cx, cz) in &candidates {
                    if let Some(c) = world.get_cell(cx, cz) {
                        if c.cell_type != CellType::Empty {
                            resolved_coord = (cx, cz);
                            resolved_type = cell_type_to_u32(c.cell_type);
                            break;
                        }
                    }
                }

                let flow = world
                    .flow
                    .get(&resolved_coord)
                    .copied()
                    .unwrap_or_else(|| world.sample_flow(hx as f32 + 0.5, hz as f32 + 0.5));

                cells[idx] = WorldCellGpu {
                    height: v.base + v.deform,
                    flow_dx: flow.dx,
                    flow_dz: flow.dz,
                    flow_dist: flow.dist,
                    cell_type: resolved_type,
                    spring_rate: 0.0,
                    deform: v.deform,
                    pad: 0.0,
                };

                if resolved_type == 3 {
                    water_init[idx].depth = 0.48;
                }
            }
        }

        for sp in &world.springs {
            let ix = sp.hx - GRID_ORIGIN;
            let iz = sp.hz - GRID_ORIGIN;
            if ix >= 0 && ix < GRID_DIM as i32 && iz >= 0 && iz < GRID_DIM as i32 {
                let idx = iz as usize * dim + ix as usize;
                if cells[idx].cell_type != 0 {
                    cells[idx].spring_rate += sp.rate;
                    if water_init[idx].depth < 0.45 {
                        water_init[idx].depth = 0.45;
                    }
                }
            }
        }

        queue.write_buffer(&self.world_cells_buf, 0, bytemuck::cast_slice(&cells));
        queue.write_buffer(&self.water_ping_buf, 0, bytemuck::cast_slice(&water_init));
    }

    pub fn reset_simulation(&self, queue: &wgpu::Queue, world: &World) {
        self.upload_world(queue, world);

        let mut zero_water = Vec::with_capacity(GRID_CELLS_TOTAL);
        zero_water.resize(GRID_CELLS_TOTAL, WaterCellGpu::zeroed());
        queue.write_buffer(&self.water_pong_buf, 0, bytemuck::cast_slice(&zero_water));

        let mut zero_pages = Vec::with_capacity(MAX_GPU_PAGES as usize);
        zero_pages.resize(MAX_GPU_PAGES as usize, GpuPage::zeroed());
        queue.write_buffer(&self.pages_buf, 0, bytemuck::cast_slice(&zero_pages));

        queue.write_buffer(&self.ledger_buf, 0, &vec![0u8; LEDGER_BYTES]);
    }

    pub fn request_heart_burst(&self, queue: &wgpu::Queue, count: u32) {
        queue.write_buffer(&self.ledger_buf, 0, bytemuck::bytes_of(&count));
    }

    pub fn update_sim_params(&self, queue: &wgpu::Queue, params: &SimParams) {
        queue.write_buffer(&self.sim_params_buf, 0, bytemuck::bytes_of(params));
    }

    pub fn update_render_uniforms(
        &self,
        queue: &wgpu::Queue,
        view_proj: [[f32; 4]; 4],
        time: f32,
        wind_dir: [f32; 2],
        wind_speed: f32,
    ) {
        let u = RenderUniforms {
            view_proj,
            time_pad: [time, wind_dir[0], wind_dir[1], wind_speed],
        };
        queue.write_buffer(&self.render_uniform_buf, 0, bytemuck::bytes_of(&u));
    }

    pub fn dispatch_compute(&self, cp: &mut wgpu::ComputePass<'_>) {
        let grid_wg = GRID_DIM / 8;
        cp.set_pipeline(&self.water_step_pipeline);
        cp.set_bind_group(0, &self.water_step_bg, &[]);
        cp.dispatch_workgroups(grid_wg, grid_wg, 1);

        cp.set_pipeline(&self.water_copy_pipeline);
        cp.set_bind_group(0, &self.water_copy_bg, &[]);
        cp.dispatch_workgroups(grid_wg, grid_wg, 1);

        cp.set_pipeline(&self.pages_sim_pipeline);
        cp.set_bind_group(0, &self.pages_sim_bg, &[]);
        cp.dispatch_workgroups(MAX_GPU_PAGES / 64, 1, 1);
    }

    pub fn compact_for_draw(&self,encoder:&mut wgpu::CommandEncoder) {
        for i in 0..3 { encoder.clear_buffer(&self.draws,16*i+4,Some(4)); }
        let mut cp=encoder.begin_compute_pass(&Default::default());
        cp.set_pipeline(&self.compact);
        cp.set_bind_group(0,&self.compact_bg,&[]);
        cp.dispatch_workgroups(GRID_CELLS_TOTAL as u32/256,1,1);
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        rp.set_pipeline(&self.pages_render_pipeline);
        rp.set_bind_group(0, &self.pages_render_bg, &[]);
        rp.set_vertex_buffer(0,self.ids.slice(..));
        rp.draw_indirect(&self.draws,0);

        rp.set_pipeline(&self.water_render_pipeline);
        rp.set_bind_group(0, &self.water_render_bg, &[]);
        rp.set_vertex_buffer(0,self.ids.slice(GRID_CELLS_TOTAL as u64*4..));
        rp.draw_indirect(&self.draws,16);

        rp.set_pipeline(&self.waterfall_render_pipeline);
        rp.set_bind_group(0, &self.water_render_bg, &[]);
        rp.set_vertex_buffer(0,self.ids.slice(2*GRID_CELLS_TOTAL as u64*4..));
        rp.draw_indirect(&self.draws,32);
    }
}
