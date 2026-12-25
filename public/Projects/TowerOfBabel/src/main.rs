#![allow(dead_code)]

use babel_gpu::{gpu, render, sim};

use std::collections::HashSet;
use std::sync::Arc;
use std::time::Instant;

use bytemuck::{Pod, Zeroable};
use egui_wgpu::ScreenDescriptor;
use gpu::combat::GpuCombat;
use gpu::swarm::GpuBookSwarm;
use gpu::types::{GpuBook, GpuTower, SimParams, GRID_DIM, GRID_ORIGIN, HASH_DIM, MAX_GPU_BOOKS, MAX_GPU_PAGES, MAX_GPU_PROJECTILES};
use gpu::world_grid::GpuWorldGrid;
use render::diorama::{
    build_cone_verts, build_faceted_rock_verts, build_low_sphere_verts, build_oct_cylinder_verts,
    build_ring_verts, build_map_decor, gather_dynamic_instances, hex_rgba, BoxInstance,
    CubeVertex, PendingTilePreview, RisingChunkAnim, SceneBuckets, VfxSystem, CUBE_VERTS,
    DIORAMA_SHADER,
};
use render::grass::GrassRenderer;
use render::postfx::PostFx;
use render::shadows::ShadowMap;
use render::sky_clouds::SkyAndClouds;
use render::terrain_mesh::{build_world_terrain_mesh, TerrainVertex, TERRAIN_SHADER};
use render::towers_2d::Towers2DRenderer;
use render::trees::TreeRenderer;
use sim::book_specs::{make_gpu_book, BookTypeId};
use sim::rng::Mulberry32;
use sim::stories::{chassis,ALL_ARCHETYPES,roll_verse,StoryArchId,fitting,SOCKET_EFFECT,ink,ink_used,refrain,VERSE_PARTS,INK_LIMIT,generate_story_fragment, StoryFragment};
use sim::towers::{
    opening, opening_spec, first_verse, FOUNDATION_COST, TargetMode, TowerManager, TowerTypeId, PAGES_PER_BOUND_STORY, TOWER_ORDER,
};
use sim::waves::WaveDirector;
use sim::world::{
    biome_spec, chunk_template, BiomeId, CellType, DraftChoice, FrontierSlot, World, CHUNK_CELLS,
    CHUNK_SIZE,
};
use wgpu::util::DeviceExt;
use winit::application::ApplicationHandler;
use winit::event::{ElementState, KeyEvent, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Window, WindowId};

const MAX_BOX_INSTANCES: usize = 12288;
const MAX_TERRAIN_VERTS: usize = 65536;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct SceneUniforms {
    view_proj: [[f32; 4]; 4],
    time_pad: [f32; 4],
    cam_pos: [f32; 4],
    rise_chunks: [[f32; 4]; 4], // [center_x, center_z, timer, duration]
    stains: [[f32;4];256],
    counts:[u32;4],
}

fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn normalize3(v: [f32; 3]) -> [f32; 3] {
    let l = dot3(v, v).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
}
fn mul4(a: [[f32; 4]; 4], b: [[f32; 4]; 4]) -> [[f32; 4]; 4] {
    let mut out = [[0.0; 4]; 4];
    for c in 0..4 {
        for r in 0..4 {
            out[c][r] = a[0][r] * b[c][0] + a[1][r] * b[c][1] + a[2][r] * b[c][2] + a[3][r] * b[c][3];
        }
    }
    out
}
fn inv4(m: [[f32; 4]; 4]) -> [[f32; 4]; 4] {
    let a = [
        m[0][0], m[0][1], m[0][2], m[0][3], m[1][0], m[1][1], m[1][2], m[1][3],
        m[2][0], m[2][1], m[2][2], m[2][3], m[3][0], m[3][1], m[3][2], m[3][3],
    ];
    let mut inv = [0.0_f32; 16];
    inv[0] = a[5]*a[10]*a[15] - a[5]*a[11]*a[14] - a[9]*a[6]*a[15] + a[9]*a[7]*a[14] + a[13]*a[6]*a[11] - a[13]*a[7]*a[10];
    inv[4] = -a[4]*a[10]*a[15] + a[4]*a[11]*a[14] + a[8]*a[6]*a[15] - a[8]*a[7]*a[14] - a[12]*a[6]*a[11] + a[12]*a[7]*a[10];
    inv[8] = a[4]*a[9]*a[15] - a[4]*a[11]*a[13] - a[8]*a[5]*a[15] + a[8]*a[7]*a[13] + a[12]*a[5]*a[11] - a[12]*a[7]*a[9];
    inv[12] = -a[4]*a[9]*a[14] + a[4]*a[10]*a[13] + a[8]*a[5]*a[14] - a[8]*a[6]*a[13] - a[12]*a[5]*a[10] + a[12]*a[6]*a[9];
    inv[1] = -a[1]*a[10]*a[15] + a[1]*a[11]*a[14] + a[9]*a[2]*a[15] - a[9]*a[3]*a[14] - a[13]*a[2]*a[11] + a[13]*a[3]*a[10];
    inv[5] = a[0]*a[10]*a[15] - a[0]*a[11]*a[14] - a[8]*a[2]*a[15] + a[8]*a[3]*a[14] + a[12]*a[2]*a[11] - a[12]*a[3]*a[10];
    inv[9] = -a[0]*a[9]*a[15] + a[0]*a[11]*a[13] + a[8]*a[1]*a[15] - a[8]*a[3]*a[13] - a[12]*a[1]*a[11] + a[12]*a[3]*a[9];
    inv[13] = a[0]*a[9]*a[14] - a[0]*a[10]*a[13] - a[8]*a[1]*a[14] + a[8]*a[2]*a[13] + a[12]*a[1]*a[10] - a[12]*a[2]*a[9];
    inv[2] = a[1]*a[6]*a[15] - a[1]*a[7]*a[14] - a[5]*a[2]*a[15] + a[5]*a[3]*a[14] + a[13]*a[2]*a[7] - a[13]*a[3]*a[6];
    inv[6] = -a[0]*a[6]*a[15] + a[0]*a[7]*a[14] + a[4]*a[2]*a[15] - a[4]*a[3]*a[14] - a[12]*a[2]*a[7] + a[12]*a[3]*a[6];
    inv[10] = a[0]*a[5]*a[15] - a[0]*a[7]*a[13] - a[4]*a[1]*a[15] + a[4]*a[3]*a[13] + a[12]*a[1]*a[7] - a[12]*a[3]*a[5];
    inv[14] = -a[0]*a[5]*a[14] + a[0]*a[6]*a[13] + a[4]*a[1]*a[14] - a[4]*a[2]*a[13] - a[12]*a[1]*a[6] + a[12]*a[2]*a[5];
    inv[3] = -a[1]*a[6]*a[11] + a[1]*a[7]*a[10] + a[5]*a[2]*a[11] - a[5]*a[3]*a[10] - a[9]*a[2]*a[7] + a[9]*a[3]*a[6];
    inv[7] = a[0]*a[6]*a[11] - a[0]*a[7]*a[10] - a[4]*a[2]*a[11] + a[4]*a[3]*a[10] + a[8]*a[2]*a[7] - a[8]*a[3]*a[6];
    inv[11] = -a[0]*a[5]*a[11] + a[0]*a[7]*a[9] + a[4]*a[1]*a[11] - a[4]*a[3]*a[9] - a[8]*a[1]*a[7] + a[8]*a[3]*a[5];
    inv[15] = a[0]*a[5]*a[10] - a[0]*a[6]*a[9] - a[4]*a[1]*a[10] + a[4]*a[2]*a[9] + a[8]*a[1]*a[6] - a[8]*a[2]*a[5];
    let det = a[0]*inv[0] + a[1]*inv[4] + a[2]*inv[8] + a[3]*inv[12];
    let inv_det = if det.abs() > 1e-8 { 1.0 / det } else { 1.0 };
    let mut out = [[0.0; 4]; 4];
    for c in 0..4 {
        for r in 0..4 {
            out[c][r] = inv[c * 4 + r] * inv_det;
        }
    }
    out
}

fn build_view_proj(target: [f32; 3], yaw: f32, pitch: f32, dist: f32, aspect: f32) -> [[f32; 4]; 4] {
    let h_dist = pitch.cos() * dist;
    let v_dist = pitch.sin() * dist;
    let eye = [
        target[0] + yaw.sin() * h_dist,
        target[1] + v_dist,
        target[2] + yaw.cos() * h_dist,
    ];
    let f = normalize3([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
    let r = normalize3(cross3(f, [0.0, 1.0, 0.0]));
    let u = cross3(r, f);
    let view = [
        [r[0], u[0], -f[0], 0.0],
        [r[1], u[1], -f[1], 0.0],
        [r[2], u[2], -f[2], 0.0],
        [-dot3(r, eye), -dot3(u, eye), dot3(f, eye), 1.0],
    ];
    let fov = 34.0_f32.to_radians();
    let tan_half = (fov * 0.5).tan();
    let near = 0.5_f32;
    let far = 420.0_f32;
    let proj = [
        [1.0 / (aspect * tan_half), 0.0, 0.0, 0.0],
        [0.0, 1.0 / tan_half, 0.0, 0.0],
        [0.0, 0.0, far / (near - far), -1.0],
        [0.0, 0.0, (near * far) / (near - far), 0.0],
    ];
    mul4(proj, view)
}

fn ray_to_world_cell(inv_vp: [[f32; 4]; 4], nx: f32, ny: f32, world: &World) -> Option<(i32, i32)> {
    let mul_pt = |z: f32| -> [f32; 3] {
        let x = inv_vp[0][0] * nx + inv_vp[1][0] * ny + inv_vp[2][0] * z + inv_vp[3][0];
        let y = inv_vp[0][1] * nx + inv_vp[1][1] * ny + inv_vp[2][1] * z + inv_vp[3][1];
        let pz = inv_vp[0][2] * nx + inv_vp[1][2] * ny + inv_vp[2][2] * z + inv_vp[3][2];
        let w = inv_vp[0][3] * nx + inv_vp[1][3] * ny + inv_vp[2][3] * z + inv_vp[3][3];
        [x / w, y / w, pz / w]
    };
    let p0 = mul_pt(0.0);
    let p1 = mul_pt(1.0);
    let dir = normalize3([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
    if dir[1] >= -0.01 {
        return None;
    }
    let mut t = 2.0_f32;
    while t < 160.0 {
        let wx = p0[0] + dir[0] * t;
        let wy = p0[1] + dir[1] * t;
        let wz = p0[2] + dir[2] * t;
        if world.is_point_on_island(wx, wz) && wy <= world.get_height_at(wx, wz) + 0.15 {
            return Some(World::world_to_cell(wx, wz));
        }
        t += 0.45;
    }
    None
}

fn ray_to_frontier_slot(
    inv_vp: [[f32; 4]; 4],
    nx: f32,
    ny: f32,
    slots: &[FrontierSlot],
) -> Option<FrontierSlot> {
    let mul_pt = |z: f32| -> [f32; 3] {
        let x = inv_vp[0][0] * nx + inv_vp[1][0] * ny + inv_vp[2][0] * z + inv_vp[3][0];
        let y = inv_vp[0][1] * nx + inv_vp[1][1] * ny + inv_vp[2][1] * z + inv_vp[3][1];
        let pz = inv_vp[0][2] * nx + inv_vp[1][2] * ny + inv_vp[2][2] * z + inv_vp[3][2];
        let w = inv_vp[0][3] * nx + inv_vp[1][3] * ny + inv_vp[2][3] * z + inv_vp[3][3];
        [x / w, y / w, pz / w]
    };
    let p0 = mul_pt(0.0);
    let p1 = mul_pt(1.0);
    let dir = normalize3([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
    if dir[1].abs() < 1e-4 {
        return None;
    }
    let t = (0.28 - p0[1]) / dir[1];
    if t < 0.0 {
        return None;
    }
    let hx = p0[0] + dir[0] * t;
    let hz = p0[2] + dir[2] * t;
    let half = CHUNK_SIZE * 0.5;
    slots
        .iter()
        .copied()
        .find(|s| (hx - s.wx).abs() <= half && (hz - s.wz).abs() <= half)
}

fn project_to_screen(vp: [[f32; 4]; 4], wx: f32, wy: f32, wz: f32, w: f32, h: f32) -> Option<[f32; 2]> {
    let cx = vp[0][0] * wx + vp[1][0] * wy + vp[2][0] * wz + vp[3][0];
    let cy = vp[0][1] * wx + vp[1][1] * wy + vp[2][1] * wz + vp[3][1];
    let cz = vp[0][2] * wx + vp[1][2] * wy + vp[2][2] * wz + vp[3][2];
    let cw = vp[0][3] * wx + vp[1][3] * wy + vp[2][3] * wz + vp[3][3];
    if cw <= 0.01 || cz / cw > 1.0 {
        return None;
    }
    let sx = ((cx / cw) * 0.5 + 0.5) * w;
    let sy = (-(cy / cw) * 0.5 + 0.5) * h;
    Some([sx, sy])
}

struct GpuState {
    surface: wgpu::Surface<'static>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    config: wgpu::SurfaceConfiguration,
    postfx: PostFx,
    sky_clouds: SkyAndClouds,
    grass: GrassRenderer,
    trees: TreeRenderer,
    world_grid: GpuWorldGrid,
    swarm: GpuBookSwarm,
    combat: GpuCombat,
    towers_2d: Towers2DRenderer,
    shadow_map: ShadowMap,
    terrain_pipeline: wgpu::RenderPipeline,
    terrain_vbuf: wgpu::Buffer,
    terrain_vert_count: u32,
    box_pipeline: wgpu::RenderPipeline,
    cube_vbuf: wgpu::Buffer,
    cyl_vbuf: wgpu::Buffer,
    cyl_vert_count: u32,
    cone_vbuf: wgpu::Buffer,
    cone_vert_count: u32,
    sphere_vbuf: wgpu::Buffer,
    sphere_vert_count: u32,
    rock_vbuf: wgpu::Buffer,
    rock_vert_count: u32,
    ring_vbuf: wgpu::Buffer,
    ring_vert_count: u32,
    static_decor_box_buf: wgpu::Buffer,
    static_decor_box_count: u32,
    static_decor_cyl_buf: wgpu::Buffer,
    static_decor_cyl_count: u32,
    static_decor_sph_buf: wgpu::Buffer,
    static_decor_sph_count: u32,
    static_decor_rock_buf: wgpu::Buffer,
    static_decor_rock_count: u32,
    dyn_box_buf: wgpu::Buffer,
    dyn_cyl_buf: wgpu::Buffer,
    dyn_cone_buf: wgpu::Buffer,
    dyn_sph_buf: wgpu::Buffer,
    dyn_ring_buf: wgpu::Buffer,
    ink_buf:wgpu::Buffer,
    uniform_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    egui_renderer: egui_wgpu::Renderer,
}

impl GpuState {
    fn new(window: Arc<Window>, world: &World) -> Self {
        let size = window.inner_size();
        let instance = wgpu::Instance::default();
        let surface = instance.create_surface(window).expect("surface");
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
        }))
        .expect("adapter");
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default(), None))
            .expect("device");

        let caps = surface.get_capabilities(&adapter);
        let format = caps
            .formats
            .iter()
            .copied()
            .find(|f| f.is_srgb())
            .unwrap_or(caps.formats[0]);
        println!("babel_gpu Surface: {:?}, Adapter: {:?}", format, adapter.get_info().name);
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | (caps.usages & wgpu::TextureUsages::COPY_SRC),
            format,
            width: size.width.max(1),
            height: size.height.max(1),
            present_mode: wgpu::PresentMode::AutoNoVsync,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);

        let postfx = PostFx::new(&device, format, config.width, config.height);
        let sky_clouds = SkyAndClouds::new(&device, postfx.offscreen_format);
        let grass = GrassRenderer::new(&device, postfx.offscreen_format);
        let trees = TreeRenderer::new(&device, postfx.offscreen_format);

        // Pure GPU-compute subsystems
        let world_grid = GpuWorldGrid::new(&device, &queue, postfx.offscreen_format, world);
        let telemetry_buf = GpuCombat::create_telemetry_buf(&device);
        let swarm = GpuBookSwarm::new(&device, &queue, postfx.offscreen_format, &world_grid, &telemetry_buf);
        let combat = GpuCombat::new(&device, postfx.offscreen_format, &world_grid, &swarm, telemetry_buf);
        let towers_2d = Towers2DRenderer::new(&device, &queue, postfx.offscreen_format, &combat.towers_buf);
        let shadow_map = ShadowMap::new(&device, towers_2d.bind_group_layout(), swarm.render_bgl());

        let uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("scene_ubuf"),
            contents: bytemuck::bytes_of(&SceneUniforms {
                view_proj: [[0.0; 4]; 4],
                time_pad: [0.0; 4],
                cam_pos: [0.0, 20.0, 20.0, 1.0],
                stains:[[0.0;4];256],
                counts:[0;4],
                rise_chunks: [[0.0; 4]; 4],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let ink_buf=babel_gpu::render::terrain_mesh::ink_buffer(&device);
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
            },babel_gpu::render::terrain_mesh::INK_LAYOUT,babel_gpu::render::terrain_mesh::SLAM_LAYOUT],
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buf.as_entire_binding(),
            },wgpu::BindGroupEntry{binding:1,resource:ink_buf.as_entire_binding()},
            wgpu::BindGroupEntry{binding:2,resource:combat.towers_buf.as_entire_binding()}],
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[&bgl, &shadow_map.recv_bgl],
            push_constant_ranges: &[],
        });

        let t_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("terrain_shader"),
            source: wgpu::ShaderSource::Wgsl(TERRAIN_SHADER.into()),
        });
        let terrain_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("terrain_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &t_shader,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<TerrainVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x3],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &t_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: postfx.offscreen_format,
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

        let b_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("box_shader"),
            source: wgpu::ShaderSource::Wgsl(DIORAMA_SHADER.into()),
        });
        let box_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("box_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &b_shader,
                entry_point: Some("vs_main"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<CubeVertex>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<BoxInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![
                            2 => Float32x4, 3 => Float32x4, 4 => Float32x4, 5 => Float32x4
                        ],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &b_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: postfx.offscreen_format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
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

        let terrain_vbuf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("terrain_vbuf"),
            size: (MAX_TERRAIN_VERTS * std::mem::size_of::<TerrainVertex>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let cube_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("cube_vbuf"),
            contents: bytemuck::cast_slice(CUBE_VERTS),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let cyl_verts = build_oct_cylinder_verts();
        let cyl_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("cyl_vbuf"),
            contents: bytemuck::cast_slice(&cyl_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let cone_verts = build_cone_verts();
        let cone_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("cone_vbuf"),
            contents: bytemuck::cast_slice(&cone_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let sphere_verts = build_low_sphere_verts();
        let sphere_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sphere_vbuf"),
            contents: bytemuck::cast_slice(&sphere_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let rock_verts = build_faceted_rock_verts();
        let rock_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("rock_vbuf"),
            contents: bytemuck::cast_slice(&rock_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let ring_verts = build_ring_verts();
        let ring_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("ring_vbuf"),
            contents: bytemuck::cast_slice(&ring_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });

        let make_inst_buf = |label: &str, cap: usize| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: (cap * std::mem::size_of::<BoxInstance>()) as u64,
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let static_decor_box_buf = make_inst_buf("static_decor_box", MAX_BOX_INSTANCES / 2);
        let static_decor_cyl_buf = make_inst_buf("static_decor_cyl", MAX_BOX_INSTANCES / 2);
        let static_decor_sph_buf = make_inst_buf("static_decor_sph", MAX_BOX_INSTANCES / 2);
        let static_decor_rock_buf = make_inst_buf("static_decor_rock", MAX_BOX_INSTANCES / 2);
        let dyn_box_buf = make_inst_buf("dyn_boxes", MAX_BOX_INSTANCES);
        let dyn_cyl_buf = make_inst_buf("dyn_cyls", MAX_BOX_INSTANCES / 4);
        let dyn_cone_buf = make_inst_buf("dyn_cones", MAX_BOX_INSTANCES / 8);
        let dyn_sph_buf = make_inst_buf("dyn_sphs", MAX_BOX_INSTANCES / 4);
        let dyn_ring_buf = make_inst_buf("dyn_rings", 128);

        let egui_renderer = egui_wgpu::Renderer::new(&device, format, None, 1, false);

        let mut gs = Self {
            surface,
            device,
            queue,
            config,
            postfx,
            sky_clouds,
            grass,
            trees,
            world_grid,
            swarm,
            combat,
            towers_2d,
            shadow_map,
            terrain_pipeline,
            terrain_vbuf,
            terrain_vert_count: 0,
            box_pipeline,
            cube_vbuf,
            cyl_vbuf,
            cyl_vert_count: cyl_verts.len() as u32,
            cone_vbuf,
            cone_vert_count: cone_verts.len() as u32,
            sphere_vbuf,
            sphere_vert_count: sphere_verts.len() as u32,
            rock_vbuf,
            rock_vert_count: rock_verts.len() as u32,
            ring_vbuf,
            ring_vert_count: ring_verts.len() as u32,
            static_decor_box_buf,
            static_decor_box_count: 0,
            static_decor_cyl_buf,
            static_decor_cyl_count: 0,
            static_decor_sph_buf,
            static_decor_sph_count: 0,
            static_decor_rock_buf,
            static_decor_rock_count: 0,
            dyn_box_buf,
            dyn_cyl_buf,
            dyn_cone_buf,
            dyn_sph_buf,
            dyn_ring_buf,
            ink_buf,
            uniform_buf,
            bind_group,
            egui_renderer,
        };
        gs.rebuild_world_meshes(world, &[]);
        gs
    }

    fn rebuild_world_meshes(&mut self, world: &World, skip_chunks: &[(i32, i32)]) {
        let mut t_verts = Vec::with_capacity(16384);
        build_world_terrain_mesh(world, &[], &mut t_verts);
        let count = t_verts.len().min(MAX_TERRAIN_VERTS);
        self.terrain_vert_count = count as u32;
        if count > 0 {
            self.queue
                .write_buffer(&self.terrain_vbuf, 0, bytemuck::cast_slice(&t_verts[..count]));
        }

        self.grass.rebuild(&self.queue, world, skip_chunks);
        self.world_grid.upload_world(&self.queue, world);
        self.rebuild_decor(world, skip_chunks);
    }

    fn rebuild_decor(&mut self, world: &World, skip_chunks: &[(i32,i32)]) {
        let mut decor = SceneBuckets::with_capacity(1024);
        let baked = self.postfx.preset == render::postfx::VisualPreset::Manuscript;
        self.towers_2d.scenery.clear();
        build_map_decor(world, &mut decor, MAX_BOX_INSTANCES / 2,
            baked.then_some(&mut self.towers_2d.scenery), skip_chunks);
        self.static_decor_box_count = decor.boxes.len() as u32;
        if !decor.boxes.is_empty() {
            self.queue.write_buffer(&self.static_decor_box_buf, 0, bytemuck::cast_slice(&decor.boxes));
        }
        self.static_decor_cyl_count = decor.cyls.len() as u32;
        if !decor.cyls.is_empty() {
            self.queue.write_buffer(&self.static_decor_cyl_buf, 0, bytemuck::cast_slice(&decor.cyls));
        }
        self.static_decor_sph_count = decor.spheres.len() as u32;
        if !decor.spheres.is_empty() {
            self.queue.write_buffer(&self.static_decor_sph_buf, 0, bytemuck::cast_slice(&decor.spheres));
        }
        self.static_decor_rock_count = decor.rocks.len() as u32;
        if !decor.rocks.is_empty() {
            self.queue.write_buffer(&self.static_decor_rock_buf, 0, bytemuck::cast_slice(&decor.rocks));
        }

        if !baked {
            self.trees.rebuild(&self.queue, world, skip_chunks);
        }
    }

    fn resize(&mut self, w: u32, h: u32) {
        if w > 0 && h > 0 {
            self.config.width = w;
            self.config.height = h;
            self.surface.configure(&self.device, &self.config);
            self.postfx.resize(&self.device, &self.queue, w, h);
        }
    }
}

struct App {
    window: Option<Arc<Window>>,
    gpu: Option<GpuState>,
    egui_ctx: egui::Context,
    egui_state: Option<egui_winit::State>,

    // Thin CPU control plane
    world: World,
    towers: TowerManager,
    waves: WaveDirector,
    rng: Mulberry32,
    stories: Vec<StoryFragment>,
    next_story_uid: u32,
    pages: u32,
    gold: u32,
    tomes_bound: u32,
    game_over: bool,
    victory_reached: bool,

    // Telemetry mirrored asynchronously from GPU
    alive_books: u32,
    active_pages_gpu: u32,
    active_proj_gpu: u32,
    active_waterfalls_gpu: u32,

    // Reusable per-frame scratch buffers (zero per-frame heap churn)
    spawn_scratch: Vec<GpuBook>,
    tower_upload_scratch: Vec<GpuTower>,
    spawned_this_frame: bool,
    gpu_reset_needed: bool,

    // Rendering & UI state
    ink_field:sim::ink::Ink,
    vfx: VfxSystem,
    dyn_instances: SceneBuckets,
    target: [f32; 3],
    yaw: f32,
    pitch: f32,
    dist: f32,
    speed: f32,
    paused: bool,
    selected_build: bool,
    selected_tower_idx: Option<usize>,
    active_story_slot: Option<usize>,
    last_hovered_story_uid: Option<u32>,
    viewing_story_bag: bool,
    preview_range: Option<f32>,
    inspecting_great_book: bool,
    show_onboarding: bool,
    onboarding_auto_collapsed: bool,
    ob_done: [bool; 3],
    endless_continued: bool,
    draft_choices: Option<[DraftChoice; 3]>,
    gap_choice: Option<DraftChoice>,
    hovered_draft_idx: Option<usize>,
    pending_tile: Option<DraftChoice>,
    frontier_slots: Vec<FrontierSlot>,
    hovered_slot: Option<FrontierSlot>,
    tile_rot_offset: u8,
    cam_frame_target: Option<([f32; 3], f32)>,
    rising_chunks: Vec<RisingChunkAnim>,
    screenshot_path: Option<String>,
    screenshot_warmup: u8,
    benchmark: bool,
    showcase_effects: bool,
    bench_frames: Vec<f32>,
    ring_outs: u32,
    snared:u32,
    held_keys: HashSet<KeyCode>,
    pointer_px: [f32; 2],
    dragging: bool,
    left_down: bool,
    left_moved: bool,
    down_mouse: [f32; 2],
    last_mouse: [f32; 2],
    last_frame: Instant,
    sim_time: f32,
    frame_idx: u32,
    fps_timer: f32,
    frames: u32,
    frame_times: Vec<f32>,
    frame_window:f32,
    low_fps: u32,
    current_fps: u32,
    density: [u32; 3],
    terrain_dirty: bool,
}

fn starter_stories(next_uid: &mut u32, rng: &mut Mulberry32) -> Vec<StoryFragment> {
    vec![
        roll_verse(next_uid,rng,StoryArchId::DelugePsalm),
        roll_verse(next_uid,rng,StoryArchId::StickyAppendix),
    ]
}

impl App {
    fn new(screenshot_path: Option<String>) -> Self {
        let seed = 1337;
        let mut rng = Mulberry32::new(seed ^ 0x9e37_79b9);
        let world = World::new(seed, &mut rng);
        let mut next_story_uid = 1;
        let stories = starter_stories(&mut next_story_uid, &mut rng);
        let pages = world.great_book.max_pages;

        Self {
            window: None,
            gpu: None,
            egui_ctx: egui::Context::default(),
            egui_state: None,
            world,
            towers: TowerManager::new(),
            waves: WaveDirector::new(),
            rng,
            stories,
            next_story_uid,
            pages,
            gold: 210,
            tomes_bound: 0,
            game_over: false,
            victory_reached: false,
            alive_books: 0,
            active_pages_gpu: 0,
            active_proj_gpu: 0,
            active_waterfalls_gpu: 0,
            spawn_scratch: Vec::with_capacity(512),
            tower_upload_scratch: Vec::with_capacity(64),
            spawned_this_frame: false,
            gpu_reset_needed: false,
            ink_field:Default::default(),
            vfx: VfxSystem::new(seed),
            dyn_instances: SceneBuckets::with_capacity(MAX_BOX_INSTANCES),
            target: [2.0, 1.0, -2.0],
            yaw: std::f32::consts::FRAC_PI_4,
            pitch: 0.65,
            dist: 34.0,
            speed: 1.0,
            paused: false,
            selected_build: false,
            selected_tower_idx: None,
            active_story_slot: None,
            last_hovered_story_uid: None,
            viewing_story_bag: false,
            preview_range: None,
            inspecting_great_book: false,
            show_onboarding: true,
            onboarding_auto_collapsed: false,
            ob_done: [false, false, false],
            endless_continued: false,
            draft_choices: None,
            gap_choice: None,
            hovered_draft_idx: None,
            pending_tile: None,
            frontier_slots: Vec::new(),
            hovered_slot: None,
            tile_rot_offset: 0,
            cam_frame_target: None,
            rising_chunks: Vec::new(),
            screenshot_warmup: if screenshot_path.is_some() { 3 } else { 0 },
            screenshot_path,
            benchmark:false, showcase_effects:false, bench_frames:Vec::new(), ring_outs:0, snared:0,
            held_keys: HashSet::new(),
            pointer_px: [0.0, 0.0],
            dragging: false,
            left_down: false,
            left_moved: false,
            down_mouse: [0.0, 0.0],
            last_mouse: [0.0, 0.0],
            last_frame: Instant::now(),
            sim_time: 0.0,
            frame_idx: 0,
            fps_timer: 0.0,
            frames: 0,
            frame_times:Vec::with_capacity(1024),
            frame_window:0.0,
            low_fps:60,
            current_fps: 60,
            density: [0;3],
            terrain_dirty: false,
        }
    }

    fn restart_game(&mut self) {
        let new_seed = self.world.seed.wrapping_add(137);
        self.rng = Mulberry32::new(new_seed ^ 0x9e37_79b9);
        self.world = World::new(new_seed, &mut self.rng);
        self.towers = TowerManager::new();
        self.waves = WaveDirector::new();
        self.next_story_uid = 1;
        self.stories = starter_stories(&mut self.next_story_uid, &mut self.rng);
        self.pages = self.world.great_book.max_pages;
        self.gold = 210;
        self.tomes_bound = 0;
        self.game_over = false;
        self.ring_outs=0;
        self.snared=0;
        self.victory_reached = false;
        self.alive_books = 0;
        self.active_pages_gpu = 0;
        self.active_proj_gpu = 0;
        self.active_waterfalls_gpu = 0;
        self.density=[0;3];
        self.gpu_reset_needed = true;

        self.ink_field=Default::default();
        self.vfx = VfxSystem::new(new_seed);
        self.target = [2.0, 1.0, -2.0];
        self.yaw = std::f32::consts::FRAC_PI_4;
        self.pitch = 0.65;
        self.dist = 34.0;
        self.paused = false;
        self.selected_build = false;
        self.selected_tower_idx = None;
        self.active_story_slot = None;
        self.last_hovered_story_uid = None;
        self.viewing_story_bag = false;
        self.preview_range = None;
        if let Some(gpu)=&mut self.gpu {gpu.towers_2d.draft=None;}
        self.inspecting_great_book = false;
        self.show_onboarding = true;
        self.onboarding_auto_collapsed = false;
        self.ob_done = [false, false, false];
        self.endless_continued = false;
        self.draft_choices = None;
        self.gap_choice = None;
        self.hovered_draft_idx = None;
        self.pending_tile = None;
        self.frontier_slots.clear();
        self.hovered_slot = None;
        self.cam_frame_target = None;
        self.rising_chunks.clear();
        self.terrain_dirty = true;
    }

    fn spawn_stress_batch(&mut self, count: usize) {
        if self.world.portals.is_empty() {
            return;
        }
        let Some(gpu) = &mut self.gpu else { return };
        self.spawn_scratch.clear();
        let types = [
            BookTypeId::Crimson,
            BookTypeId::Cobalt,
            BookTypeId::Emerald,
            BookTypeId::Violet,
            BookTypeId::Amber,
        ];
        let hp_mult = 1.0 + (self.waves.wave.max(1) - 1) as f32 * 0.16;
        for i in 0..count {
            let portal = self.world.portals[i % self.world.portals.len()];
            let bt = types[i % types.len()];
            self.spawn_scratch
                .push(make_gpu_book(bt, portal, hp_mult, &self.world, &mut self.rng));
        }
        gpu.swarm.spawn_batch(&gpu.queue, &self.spawn_scratch);
        self.spawn_scratch.clear();
        self.spawned_this_frame = true;
        self.waves.spawn_grace = self.waves.spawn_grace.max(0.45);
        self.alive_books = (self.alive_books + count as u32).min(MAX_GPU_BOOKS);
    }

    fn trigger_start_wave(&mut self) {
        if !self.waves.can_send_early() {
            return;
        }
        if self.waves.active && self.waves.spawn_queue.is_empty() {
            self.gold += 35;
        }
        self.paused = false;
        self.ob_done[1] = true;
        self.waves.start_next_wave(&mut self.rng);
    }

    fn start_chunk_rise(&mut self, slot: FrontierSlot, _ch: DraftChoice) {
        self.rising_chunks.push(RisingChunkAnim {
            cx: slot.cx,
            cz: slot.cz,
            timer: 0.0,
            duration: 0.90,
        });
    }

    fn compute_frontier_camera(
        heart_x: f32,
        heart_z: f32,
        slots: &[FrontierSlot],
        cur_dist: f32,
    ) -> Option<([f32; 3], f32)> {
        if slots.is_empty() {
            return None;
        }
        let mut sum_x = 0.0_f32;
        let mut sum_z = 0.0_f32;
        let (mut min_x, mut max_x) = (heart_x, heart_x);
        let (mut min_z, mut max_z) = (heart_z, heart_z);
        for s in slots {
            sum_x += s.wx;
            sum_z += s.wz;
            min_x = min_x.min(s.wx - CHUNK_SIZE * 0.5);
            max_x = max_x.max(s.wx + CHUNK_SIZE * 0.5);
            min_z = min_z.min(s.wz - CHUNK_SIZE * 0.5);
            max_z = max_z.max(s.wz + CHUNK_SIZE * 0.5);
        }
        let n = slots.len() as f32;
        let cx = (heart_x * 0.45) + (sum_x / n) * 0.55;
        let cz = (heart_z * 0.45) + (sum_z / n) * 0.55;
        let span = (max_x - min_x).max(max_z - min_z);
        let desired_dist = cur_dist.max(40.0).max(span * 0.92).clamp(38.0, 62.0);
        Some(([cx, 1.0, cz], desired_dist))
    }

    fn frame_frontier_camera(&mut self) {
        self.cam_frame_target = Self::compute_frontier_camera(
            self.world.heart_x,
            self.world.heart_z,
            &self.frontier_slots,
            self.dist,
        );
    }

    fn auto_select_valid_rot(&mut self, slot: FrontierSlot) {
        let Some(ch) = self.pending_tile else { return };
        let tpl = chunk_template(ch.template_idx);
        let valids = self.world.get_valid_rotations(&slot, tpl);
        if !valids.is_empty() {
            let base_rot = ((slot.entry_dir as i32 - 2 + 4) & 3) as u8;
            let cur_rot = (base_rot + self.tile_rot_offset) & 3;
            if !valids.contains(&cur_rot) {
                self.tile_rot_offset = ((valids[0] as i32 - base_rot as i32 + 4) & 3) as u8;
            }
        }
    }

    fn rotate_pending_tile(&mut self) {
        let Some(ch) = self.pending_tile else { return };
        let tpl = chunk_template(ch.template_idx);
        if let Some(slot) = self.hovered_slot {
            let valids = self.world.get_valid_rotations(&slot, tpl);
            if !valids.is_empty() {
                let base_rot = ((slot.entry_dir as i32 - 2 + 4) & 3) as u8;
                let cur_rot = (base_rot + self.tile_rot_offset) & 3;
                let cur_idx = valids.iter().position(|&r| r == cur_rot).unwrap_or(0);
                let next_rot = valids[(cur_idx + 1) % valids.len()];
                self.tile_rot_offset = ((next_rot as i32 - base_rot as i32 + 4) & 3) as u8;
                return;
            }
        }
        self.tile_rot_offset = (self.tile_rot_offset + 1) & 3;
    }

    fn update_camera(&mut self, dt: f32) {
        let pan_speed = (18.0 + self.dist * 0.45) * dt;
        let forward = [-self.yaw.sin(), -self.yaw.cos()];
        let right = [self.yaw.cos(), -self.yaw.sin()];

        let mut manual_pan = false;
        if self.held_keys.contains(&KeyCode::KeyW) || self.held_keys.contains(&KeyCode::ArrowUp) {
            self.target[0] += forward[0] * pan_speed;
            self.target[2] += forward[1] * pan_speed;
            manual_pan = true;
        }
        if self.held_keys.contains(&KeyCode::KeyS) || self.held_keys.contains(&KeyCode::ArrowDown) {
            self.target[0] -= forward[0] * pan_speed;
            self.target[2] -= forward[1] * pan_speed;
            manual_pan = true;
        }
        if self.held_keys.contains(&KeyCode::KeyA) || self.held_keys.contains(&KeyCode::ArrowLeft) {
            self.target[0] -= right[0] * pan_speed;
            self.target[2] -= right[1] * pan_speed;
            manual_pan = true;
        }
        if self.held_keys.contains(&KeyCode::KeyD) || self.held_keys.contains(&KeyCode::ArrowRight) {
            self.target[0] += right[0] * pan_speed;
            self.target[2] += right[1] * pan_speed;
            manual_pan = true;
        }
        if manual_pan {
            self.cam_frame_target = None;
        }
        if self.held_keys.contains(&KeyCode::KeyQ) {
            self.yaw -= 1.45 * dt;
        }
        if self.held_keys.contains(&KeyCode::KeyE) {
            self.yaw += 1.45 * dt;
        }

        if let Some((ft, fd)) = self.cam_frame_target {
            let alpha = 1.0 - (-dt * 4.5).exp();
            self.target[0] += (ft[0] - self.target[0]) * alpha;
            self.target[2] += (ft[2] - self.target[2]) * alpha;
            self.dist += (fd - self.dist) * alpha;
            if (self.target[0] - ft[0]).hypot(self.target[2] - ft[2]) < 0.15
                && (self.dist - fd).abs() < 0.15
            {
                self.cam_frame_target = None;
            }
        }

        let (mut min_x, mut max_x, mut min_z, mut max_z) = (-24.0_f32, 24.0_f32, -24.0_f32, 24.0_f32);
        for ch in self.world.chunks.values() {
            let x = ch.cx as f32 * CHUNK_SIZE;
            let z = ch.cz as f32 * CHUNK_SIZE;
            min_x = min_x.min(x - 10.0);
            max_x = max_x.max(x + 10.0);
            min_z = min_z.min(z - 10.0);
            max_z = max_z.max(z + 10.0);
        }
        self.target[0] = self.target[0].clamp(min_x, max_x);
        self.target[2] = self.target[2].clamp(min_z, max_z);
    }

    fn handle_canvas_left_click(&mut self) {
        let Some(gpu) = &self.gpu else { return };
        let nx = (self.pointer_px[0] / gpu.config.width.max(1) as f32) * 2.0 - 1.0;
        let ny = -(self.pointer_px[1] / gpu.config.height.max(1) as f32) * 2.0 + 1.0;
        let aspect = gpu.config.width as f32 / gpu.config.height.max(1) as f32;
        let vp = build_view_proj(self.target, self.yaw, self.pitch, self.dist, aspect);
        let inv_vp = inv4(vp);

        if let Some(ch) = self.pending_tile {
            if let Some(slot) = ray_to_frontier_slot(inv_vp, nx, ny, &self.frontier_slots) {
                let tpl = chunk_template(ch.template_idx);
                let base_rot = ((slot.entry_dir as i32 - 2 + 4) & 3) as u8;
                let rot = (base_rot + self.tile_rot_offset) & 3;
                if self.world.validate_tile_placement(&slot, tpl, rot).is_ok() {
                    let mut rng = self.rng;
                    self.world.place_template_chunk(
                        slot.cx,
                        slot.cz,
                        tpl,
                        rot,
                        ch.biome,
                        ch.tier_boost,
                        &mut rng,
                    );
                    self.rng = rng;
                    self.start_chunk_rise(slot, ch);
                    self.vfx.add_shake(0.20);
                    self.draft_choices = None;
                    self.gap_choice = None;
                    self.pending_tile = None;
                    self.frontier_slots.clear();
                    self.hovered_slot = None;
                    self.cam_frame_target = None;
                    self.waves.resume_after_tile_snap();
                    self.terrain_dirty = true;
                }
            }
            return;
        }

        if let Some((gx, gz)) = ray_to_world_cell(inv_vp, nx, ny, &self.world) {
            let (wx, wz) = World::cell_to_world(gx, gz);
            let near_great_book = (wx - self.world.heart_x).hypot(wz - self.world.heart_z) < 3.6
                || matches!(self.world.get_cell(gx, gz), Some(c) if c.cell_type == CellType::Heart);

            if self.selected_build {
                let cost = FOUNDATION_COST;
                if self.gold >= cost && self.world.can_build_at_cell(gx, gz) {
                    if self.towers.foundation(&mut self.world,gx,gz).is_some() {
                        self.gold -= cost;
                        self.ob_done[0] = true;
                        let wy_t = self.world.get_height_at(wx, wz);
                        self.vfx.spawn_ring(wx, wy_t + 0.16, wz, 2.2, hex_rgba(0xd4a353, 0.85), 0.42);
                        self.vfx.emit_sparks(wx, wy_t + 0.35, wz, 10);
                        self.vfx.add_shake(0.10);
                        self.selected_tower_idx = Some(self.towers.towers.len() - 1);
                        self.selected_build=false;
                        self.inspecting_great_book=false;
                        self.active_story_slot = Some(0);
                        self.viewing_story_bag = false;
                        self.terrain_dirty = true;
                    }
                }
            } else if let Some(idx) = self.towers.towers.iter().position(|t| t.gx == gx && t.gz == gz) {
                self.selected_tower_idx = Some(idx);
                self.active_story_slot=self.towers.towers[idx].blank().then_some(0);
                self.viewing_story_bag = false;
                self.inspecting_great_book = false;
            } else if near_great_book {
                self.inspecting_great_book = true;
                self.selected_tower_idx = None;
                self.active_story_slot = None;
                self.viewing_story_bag = false;
            } else {
                self.selected_tower_idx = None;
                self.active_story_slot = None;
                self.viewing_story_bag = false;
                self.inspecting_great_book = false;
            }
        }
    }

    fn apply_gpu_telemetry(&mut self, tel: gpu::types::GpuTelemetry) {
        self.density = [tel.peak_bin, tel.crowded, tel.pending];
        if let Some(gpu) = &mut self.gpu {
            gpu.swarm.acknowledge(&gpu.queue, tel.consumed);
        }
        for (i, [cell, count]) in tel.regions.into_iter().enumerate() {
            if count == 0 {
                continue;
            }
            let x = (cell & 65535) as f32 / 256.0 - 128.0;
            let z = (cell >> 16) as f32 / 256.0 - 128.0;
            let y = self.world.get_height_at(x, z) + 0.5;
            self.ink_field.spill(&self.world,x,z,count);
            self.vfx.record_deaths(i, [x, y, z], count, self.sim_time);
        }
        self.alive_books = tel.alive_books;
        self.snared=tel.snared;
        self.active_pages_gpu = tel.pages_active;
        self.active_proj_gpu = tel.projectiles_active;
        self.active_waterfalls_gpu = tel.waterfalls_active;

        if tel.gold_delta > 0 {
            self.gold = self.gold.saturating_add(tel.gold_delta);
        }
        if tel.kills_delta > 0 {
            self.waves.total_killed += tel.kills_delta;
        }
        if tel.pages_harvested_delta > 0 {
            self.pages =
                (self.pages.saturating_add(tel.pages_harvested_delta)).min(self.world.great_book.max_pages);
            // Credit only the Press that returned the stack.
            for t in &mut self.towers.towers {
                let [owner, count] = tel.harvest[t.gpu_slot];
                if t.sold || t.type_id != TowerTypeId::Press || owner != t.id {
                    continue;
                }
                if count > 0 {
                    self.vfx
                        .spawn_popup(t.wx, t.wy + 2.2, t.wz, format!("Bound +{count}"), [255, 201, 96]);
                }
                t.bind_progress += count;
                while t.bind_progress >= PAGES_PER_BOUND_STORY {
                    t.bind_progress -= PAGES_PER_BOUND_STORY;
                    self.tomes_bound += 1;
                    self.pages = (self.pages + 10).min(self.world.great_book.max_pages);
                    if self.stories.len() < self.world.great_book.story_capacity() {
                        let st = generate_story_fragment(&mut self.next_story_uid, &mut self.rng, None);
                        self.vfx.spawn_popup(
                            t.wx,
                            t.wy + 2.4,
                            t.wz,
                            format!("+1 Tome ({}) +10 Pages", st.title),
                            [242, 207, 131],
                        );
                        self.stories.push(st);
                    } else {
                        self.gold += 30;
                        self.vfx.spawn_popup(
                            t.wx,
                            t.wy + 2.4,
                            t.wz,
                            "+1 Tome (+10 Pages / +30 Bm)".into(),
                            [242, 207, 131],
                        );
                    }
                    self.vfx.emit_sparks(t.wx,t.wy+1.7,t.wz,10);
                }
            }
        }
        if tel.heart_damage_delta > 0 && !self.game_over {
            self.pages = self.pages.saturating_sub(tel.heart_damage_delta);
            self.world.great_book.rumble_timer = 0.85;
            self.vfx.add_shake((tel.heart_damage_delta as f32 * 0.12).min(0.55));
            if let Some(gpu) = &self.gpu {
                gpu.world_grid
                    .request_heart_burst(&gpu.queue, tel.heart_damage_delta.saturating_mul(8).min(32));
            }
            self.vfx.spawn_popup(
                self.world.heart_x,
                self.world.great_book.summit_y + 0.6,
                self.world.heart_z,
                format!("-{} Pages", tel.heart_damage_delta),
                [255, 108, 100],
            );
            if self.pages == 0 && !self.benchmark {
                self.game_over = true;
            }
        }
        self.ring_outs+=tel.ring_outs_delta;
        if tel.ring_outs_delta > 0 {
            self.vfx.add_shake((tel.ring_outs_delta as f32 * 0.08).min(0.45));
        }
        if tel.kills_delta >= 6 {
            self.vfx.add_shake((tel.kills_delta as f32 * 0.012).min(0.22));
        }
    }

    fn draw_egui(&mut self, vp: [[f32; 4]; 4], win_w: f32, win_h: f32) {
        let ctx = self.egui_ctx.clone();
        let screen_w = ctx.screen_rect().width();

        for pop in &self.vfx.popups {
            if let Some([sx, sy]) = project_to_screen(vp, pop.x, pop.y, pop.z, win_w, win_h) {
                let alpha = ((pop.life * 2.0).clamp(0.0, 1.0) * 255.0) as u8;
                egui::Area::new(egui::Id::new(("pop", sx.to_bits(), sy.to_bits())))
                    .fixed_pos(egui::pos2(sx - 24.0, sy - 10.0))
                    .interactable(false)
                    .show(&ctx, |ui| {
                        ui.label(
                            egui::RichText::new(&pop.text)
                                .color(egui::Color32::from_rgba_unmultiplied(pop.color[0], pop.color[1], pop.color[2], alpha))
                                .strong()
                                .size(13.0),
                        );
                    });
            }
        }

        let oak_panel = || {
            egui::Frame::none()
                .fill(egui::Color32::from_rgba_unmultiplied(20, 14, 10, 238))
                .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(212, 163, 83, 135)))
                .rounding(egui::Rounding::same(10.0))
                .inner_margin(egui::Margin::symmetric(12.0, 7.0))
        };
        let stat_pill = || {
            egui::Frame::none()
                .fill(egui::Color32::from_rgba_unmultiplied(14, 9, 6, 225))
                .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(212, 163, 83, 85)))
                .rounding(egui::Rounding::same(8.0))
                .inner_margin(egui::Margin::symmetric(9.0, 4.0))
        };
        let brass = egui::Color32::from_rgb(242, 207, 131);
        let parchment = egui::Color32::from_rgb(244, 234, 213);
        let muted = egui::Color32::from_rgb(181, 163, 135);
        let emerald = egui::Color32::from_rgb(90, 196, 137);

        let mut stress_spawn_requested = 0usize;
        let mut wave_start_clicked = false;
        let mut preset_cycle_clicked = false;

        // 1. Floating Single-Row Top Bar
        egui::Area::new(egui::Id::new("top_bar"))
            .fixed_pos(egui::pos2(12.0, 10.0))
            .show(&ctx, |ui| {
                ui.set_width((screen_w - 24.0).max(600.0));
                oak_panel().show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.label(egui::RichText::new("TOWER OF BABEL · GPU").color(brass).strong().size(13.5));
                            ui.label(egui::RichText::new(format!("VALLEY #{}", self.world.seed)).color(muted).size(10.0));
                        });
                        ui.add_space(10.0);

                        let paint_dot = |ui: &mut egui::Ui, col: egui::Color32, r: f32| {
                            let (rect, _) = ui.allocate_exact_size(egui::vec2(r * 2.4, r * 2.4), egui::Sense::hover());
                            ui.painter().circle_filled(rect.center(), r, col);
                        };
                        stat_pill().show(ui, |ui| {
                            let hp_ratio = self.pages as f32 / self.world.great_book.max_pages.max(1) as f32;
                            let hp_col = if hp_ratio <= 0.35 {
                                egui::Color32::from_rgb(255, 112, 102)
                            } else if hp_ratio >= 0.75 {
                                emerald
                            } else {
                                parchment
                            };
                            let resp = ui
                                .scope_builder(egui::UiBuilder::new().id_salt("hp_pill_btn").sense(egui::Sense::click()), |ui| {
                                    ui.horizontal(|ui| {
                                        ui.spacing_mut().item_spacing.x = 5.0;
                                        paint_dot(ui, egui::Color32::from_rgb(235, 96, 92), 4.2);
                                        ui.label(
                                            egui::RichText::new(format!("Pages {}/{}", self.pages, self.world.great_book.max_pages))
                                                .color(hp_col)
                                                .strong(),
                                        );
                                        ui.label(
                                            egui::RichText::new(format!("[S{}]", self.world.great_book.tier))
                                                .color(brass)
                                                .strong()
                                                .size(12.0),
                                        );
                                    });
                                })
                                .response
                                .on_hover_cursor(egui::CursorIcon::PointingHand)
                                .on_hover_text("The Great Book HP & Story Tier (Click to inspect / upgrade)");
                            if resp.clicked() {
                                self.inspecting_great_book = !self.inspecting_great_book;
                                self.selected_build = false;
                                self.selected_tower_idx = None;
                            }
                        });
                        stat_pill().show(ui, |ui| {
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing.x = 5.0;
                                paint_dot(ui, egui::Color32::from_rgb(255, 209, 92), 4.2);
                                ui.label(egui::RichText::new(format!("Bookmarks {}", self.gold)).color(brass).strong());
                            });
                        });
                        stat_pill().show(ui, |ui| {
                            let resp = ui
                                .scope_builder(egui::UiBuilder::new().id_salt("story_pill_btn").sense(egui::Sense::click()), |ui| {
                                    ui.horizontal(|ui| {
                                        ui.spacing_mut().item_spacing.x = 5.0;
                                        paint_dot(ui, egui::Color32::from_rgb(198, 146, 255), 4.2);
                                        ui.label(
                                            egui::RichText::new(format!(
                                                "Stories {}/{}",
                                                self.stories.len(),
                                                self.world.great_book.story_capacity()
                                            ))
                                            .color(parchment)
                                            .strong(),
                                        );
                                    });
                                })
                                .response
                                .on_hover_cursor(egui::CursorIcon::PointingHand)
                                .on_hover_text("Shelved Story Fragments (Click to view or inscribe)");
                            if resp.clicked() {
                                if self.selected_tower_idx.is_some() {
                                    if let Some(t)=self.selected_tower_idx.and_then(|i|self.towers.towers.get(i)) {
                                        self.active_story_slot=Some(t.story_slots.iter().flatten().count().min(4));
                                    }
                                } else {
                                    self.inspecting_great_book = false;
                                    self.viewing_story_bag = !self.viewing_story_bag;
                                }
                            }
                        });

                        let wave_pill = stat_pill().show(ui, |ui| {
                            let intel = self.waves.get_next_wave_intel();
                            let status = if self.waves.active {
                                format!("{} books", self.waves.get_remaining_count(self.alive_books))
                            } else if self.waves.waiting_for_tile {
                                "place tile".to_string()
                            } else {
                                "ready".to_string()
                            };
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing.x = 5.0;
                                ui.label(
                                    egui::RichText::new(format!("WAVE {} · {}", self.waves.wave.max(1), status))
                                        .color(parchment)
                                        .strong(),
                                );
                                if screen_w<1510.0 { return; }
                                ui.label(egui::RichText::new(format!("Next W{}:", intel.wave)).color(muted).size(11.5));
                                if intel.swarm_est > 0 {
                                    paint_dot(ui, egui::Color32::from_rgb(236, 112, 102), 3.6);
                                    ui.label(egui::RichText::new(format!("{}", intel.swarm_est)).color(egui::Color32::from_rgb(236, 112, 102)).strong().size(11.5));
                                }
                                if intel.armored_est > 0 {
                                    paint_dot(ui, egui::Color32::from_rgb(112, 174, 255), 3.6);
                                    ui.label(egui::RichText::new(format!("{}", intel.armored_est)).color(egui::Color32::from_rgb(112, 174, 255)).strong().size(11.5));
                                }
                                if intel.flying_est > 0 {
                                    paint_dot(ui, egui::Color32::from_rgb(202, 140, 255), 3.6);
                                    ui.label(egui::RichText::new(format!("{}", intel.flying_est)).color(egui::Color32::from_rgb(202, 140, 255)).strong().size(11.5));
                                }
                                if intel.bosses > 0 {
                                    paint_dot(ui, egui::Color32::from_rgb(255, 162, 74), 4.0);
                                    ui.label(egui::RichText::new(format!("B{}", intel.bosses)).color(egui::Color32::from_rgb(255, 162, 74)).strong().size(11.5));
                                }
                            });
                        });
                        {
                            let intel = self.waves.get_next_wave_intel();
                            let mut parts = Vec::new();
                            if intel.swarm_est > 0 { parts.push(format!("~{} Swarm", intel.swarm_est)); }
                            if intel.armored_est > 0 { parts.push(format!("~{} Armored", intel.armored_est)); }
                            if intel.flying_est > 0 { parts.push(format!("~{} Flying", intel.flying_est)); }
                            if intel.bosses > 0 { parts.push(format!("{} Boss", intel.bosses)); }
                            wave_pill.response.on_hover_text(format!(
                                "Next Wave {} ({} total): {}",
                                intel.wave,
                                intel.total,
                                parts.join(" · ")
                            ));
                        }

                        let gpu_details = format!(
                            "{} live books · {} loose sheets · {} shots · {} waterfalls\nPeak books per cell {} · {} cells over 64 · {} waiting to spawn\n1% low {} FPS",
                            self.alive_books,self.active_pages_gpu,self.active_proj_gpu,self.active_waterfalls_gpu,
                            self.density[0],self.density[1],self.density[2],self.low_fps);
                        if screen_w >= 1570.0 {
                            stat_pill().show(ui, |ui| {
                                ui.label(egui::RichText::new(format!("{} books · {} sheets",self.alive_books,self.active_pages_gpu))
                                    .color(emerald).strong().size(11.5)).on_hover_text(&gpu_details);
                            });
                        }
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if let Some(gpu) = &self.gpu {
                                if ui
                                    .add(
                                        egui::Button::new(
                                            egui::RichText::new(format!("{} | {} FPS", gpu.postfx.preset.name(), self.current_fps))
                                                .color(parchment)
                                                .size(12.0),
                                        )
                                        .fill(egui::Color32::from_rgba_unmultiplied(45, 33, 24, 210))
                                        .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(212, 163, 83, 85))),
                                    )
                                    .on_hover_text(gpu_details)
                                    .clicked()
                                {
                                    preset_cycle_clicked = true;
                                }
                            }

                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("+500").color(emerald).strong().size(11.5))
                                        .fill(egui::Color32::from_rgba_unmultiplied(24, 42, 30, 220))
                                        .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(90, 196, 137, 130))),
                                )
                                .on_hover_text("Stress-test GPU Swarm compute (+500 monster books)")
                                .clicked()
                            {
                                stress_spawn_requested = 500;
                            }

                            let can_early = self.waves.can_send_early();
                            let w_lbl = if self.waves.wave == 0 {
                                "START WAVE 1".to_string()
                            } else if can_early {
                                format!("SEND WAVE {}", self.waves.wave + 1)
                            } else {
                                format!("WAVE {} LIVE", self.waves.wave)
                            };
                            let wave_btn = egui::Button::new(
                                egui::RichText::new(w_lbl).color(egui::Color32::from_rgb(28, 18, 8)).strong(),
                            )
                            .fill(egui::Color32::from_rgb(218, 170, 86))
                            .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgb(247, 217, 150)))
                            .rounding(egui::Rounding::same(7.0));
                            if ui.add_enabled(can_early, wave_btn).clicked() {
                                wave_start_clicked = true;
                            }

                            stat_pill().show(ui, |ui| {
                                ui.label(egui::RichText::new(format!("{:.1}x", self.speed)).color(brass).strong());
                                ui.add(egui::Slider::new(&mut self.speed, 1.0..=5.0).show_value(false));
                                if ui.button(if self.paused { ">" } else { "||" }).clicked() {
                                    self.paused = !self.paused;
                                }
                            });
                        });
                    });
                });
            });

        if preset_cycle_clicked {
            if let Some(gpu) = &mut self.gpu {
                gpu.postfx.cycle_preset(&gpu.device, &gpu.queue, gpu.config.width, gpu.config.height);
                let skip: Vec<_> = self.rising_chunks.iter().map(|r| (r.cx,r.cz)).collect();
                gpu.rebuild_decor(&self.world, &skip);
            }
        }
        if wave_start_clicked {
            self.trigger_start_wave();
        }
        if stress_spawn_requested > 0 {
            self.spawn_stress_batch(stress_spawn_requested);
        }

        // 2. Floating Archivist Guide Card (Top-Left)
        if !self.onboarding_auto_collapsed && (self.waves.wave >= 3 || self.ob_done.iter().all(|&d| d)) {
            self.show_onboarding = false;
            self.onboarding_auto_collapsed = true;
        }
        if self.show_onboarding {
            egui::Area::new(egui::Id::new("onboarding_card"))
                .fixed_pos(egui::pos2(12.0, 72.0))
                .show(&ctx, |ui| {
                    ui.set_width(248.0);
                    oak_panel().show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("ARCHIVIST GUIDE").color(muted).strong().size(11.0));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.small_button("X").clicked() {
                                    self.show_onboarding = false;
                                }
                            });
                        });
                        let ob_step = |done: bool, txt: &str| {
                            let prefix = if done { "[x] " } else { "[ ] " };
                            let col = if done { emerald } else { parchment };
                            egui::RichText::new(format!("{}{}", prefix, txt)).color(col).size(12.0)
                        };
                        ui.label(ob_step(self.ob_done[0], "1. Place a foundation [B] on a ridge"));
                        ui.label(ob_step(self.ob_done[2], "2. Write an opening verse"));
                        ui.label(ob_step(self.ob_done[1], "3. Press Space to start Wave 1"));
                    });
                });
        } else {
            egui::Area::new(egui::Id::new("onboarding_toggle"))
                .fixed_pos(egui::pos2(12.0, 72.0))
                .show(&ctx, |ui| {
                    let btn = egui::Button::new(egui::RichText::new("?").color(brass).strong().size(14.0))
                        .fill(egui::Color32::from_rgba_unmultiplied(20, 14, 10, 230))
                        .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(212, 163, 83, 135)))
                        .rounding(egui::Rounding::same(8.0))
                        .min_size(egui::vec2(28.0, 28.0));
                    if ui.add(btn).on_hover_text("Open Archivist Guide").clicked() {
                        self.show_onboarding = true;
                    }
                });
        }

        // 3. Bottom-Center Tower Build Dock
        {
            egui::Area::new(egui::Id::new("tower_dock"))
                .anchor(egui::Align2::CENTER_BOTTOM,egui::vec2(0.,-10.))
                .show(&ctx,|ui|{
                    oak_panel().show(ui,|ui|{
                        ui.horizontal(|ui|{
                            if ui.selectable_label(self.selected_build,egui::RichText::new("[B]  Lay foundation   ·   20 Bm").strong().color(brass)).clicked(){
                                self.selected_build=!self.selected_build;
                                self.selected_tower_idx=None;
                                self.inspecting_great_book=false;
                                self.viewing_story_bag=false;
                            }
                            ui.separator();
                            ui.small(if self.gold<FOUNDATION_COST {"Need 20 bookmarks"}else if self.selected_build {"Choose a ridge   /   Esc cancels"}else{"WASD pan   ·   Q/E rotate   ·   V look   ·   G book"});
                        });
                    });
                });
        }

        // 3b. Lower-Right Persistent Maze Chunk Selector
        self.hovered_draft_idx = None;
        if let Some(choices) = self.draft_choices {
            let mut picked_choice: Option<DraftChoice> = None;
            egui::Area::new(egui::Id::new("chunk_draft_dock"))
                .anchor(egui::Align2::RIGHT_BOTTOM, egui::vec2(-12.0, -10.0))
                .show(&ctx, |ui| {
                    oak_panel().show(ui, |ui| {
                        ui.vertical(|ui| {
                            ui.set_width(252.0);
                            ui.label(egui::RichText::new("WAVE CLEARED · Choose Chunk").color(brass).strong().size(12.5));
                            ui.label(egui::RichText::new("Click any card to switch before snapping").color(muted).size(10.0));
                            ui.add_space(4.0);
                            let mut all_cards: Vec<(usize, DraftChoice)> =
                                choices.iter().copied().enumerate().collect();
                            if let Some(gc) = self.gap_choice {
                                all_cards.push((3, gc));
                            }
                            for (c_idx, ch) in all_cards {
                                let tpl = chunk_template(ch.template_idx);
                                let b = biome_spec(ch.biome);
                                let is_active = self.pending_tile.is_some_and(|p| {
                                    p.template_idx == ch.template_idx
                                        && p.biome == ch.biome
                                        && p.tier_boost == ch.tier_boost
                                        && p.is_gap_filler == ch.is_gap_filler
                                });
                                let card_bg = if is_active {
                                    egui::Color32::from_rgba_unmultiplied(64, 43, 20, 248)
                                } else if ch.is_gap_filler {
                                    egui::Color32::from_rgba_unmultiplied(28, 20, 42, 245)
                                } else {
                                    egui::Color32::from_rgba_unmultiplied(18, 12, 8, 240)
                                };
                                let card_border = if is_active {
                                    brass
                                } else if ch.is_gap_filler {
                                    egui::Color32::from_rgb(198, 146, 255)
                                } else {
                                    egui::Color32::from_rgba_unmultiplied(212, 163, 83, 130)
                                };
                                let card = egui::Frame::none()
                                    .fill(card_bg)
                                    .stroke(egui::Stroke::new(if is_active || ch.is_gap_filler { 1.6_f32 } else { 1.0_f32 }, card_border))
                                    .rounding(egui::Rounding::same(8.0))
                                    .inner_margin(egui::Margin::symmetric(8.0, 6.0))
                                    .show(ui, |ui| {
                                        ui.set_min_width(232.0);
                                        ui.horizontal(|ui| {
                                            let (rect, _) = ui.allocate_exact_size(egui::vec2(58.0, 58.0), egui::Sense::hover());
                                            let p = ui.painter_at(rect);
                                            let cell = 58.0 / CHUNK_CELLS as f32;
                                            for lz in 0..CHUNK_CELLS {
                                                for lx in 0..CHUNK_CELLS {
                                                    let r = egui::Rect::from_min_size(
                                                        egui::pos2(rect.min.x + lx as f32 * cell, rect.min.y + lz as f32 * cell),
                                                        egui::vec2(cell - 1.0, cell - 1.0),
                                                    );
                                                    let is_road = tpl.path.contains(&(lx, lz));
                                                    let is_water = tpl.water.contains(&(lx, lz));
                                                    let tier = (tpl.tiers[lz as usize][lx as usize] + ch.tier_boost).min(4);
                                                    let col = if is_road {
                                                        egui::Color32::from_rgb(163, 143, 112)
                                                    } else if is_water {
                                                        if ch.biome == BiomeId::Lava {
                                                            egui::Color32::from_rgb(255, 87, 34)
                                                        } else {
                                                            egui::Color32::from_rgb(61, 152, 214)
                                                        }
                                                    } else if tier >= 3 {
                                                        egui::Color32::from_rgb(156, 194, 86)
                                                    } else if tier >= 2 {
                                                        egui::Color32::from_rgb(118, 164, 58)
                                                    } else {
                                                        egui::Color32::from_rgb(72, 128, 46)
                                                    };
                                                    p.rect_filled(r, 1.0, col);
                                                }
                                            }
                                            ui.vertical(|ui| {
                                                if ch.is_gap_filler {
                                                    ui.label(
                                                        egui::RichText::new("INTERIOR GAP SANCTUARY")
                                                            .color(egui::Color32::from_rgb(212, 168, 255))
                                                            .strong()
                                                            .size(8.5),
                                                    );
                                                }
                                                ui.label(egui::RichText::new(tpl.name).color(brass).strong().size(12.0));
                                                let perk = match tpl.id {
                                                    "citadel_overlook" => "High Citadel (+3/+4 Height)",
                                                    "scriptorium_nexus" => "Nexus (+15% Rate & Range)",
                                                    "eternal_ink_basin" => "Eternal Spring Basin",
                                                    _ => b.tag,
                                                };
                                                ui.label(egui::RichText::new(b.name).color(parchment).size(10.5));
                                                ui.label(egui::RichText::new(perk).color(emerald).size(9.5));
                                            });
                                        });
                                    });
                                let resp = card.response.interact(egui::Sense::click());
                                if resp.hovered() {
                                    self.hovered_draft_idx = Some(c_idx);
                                }
                                if resp.clicked() {
                                    picked_choice = Some(ch);
                                }
                                ui.add_space(4.0);
                            }
                        });
                    });
                });
            if let Some(ch) = picked_choice {
                let tpl = chunk_template(ch.template_idx);
                self.pending_tile = Some(ch);
                self.tile_rot_offset = 0;
                let all_slots = if ch.is_gap_filler {
                    self.world.get_gap_slots()
                } else {
                    self.world.get_frontier_slots()
                };
                let valid_slots: Vec<FrontierSlot> = all_slots
                    .iter()
                    .copied()
                    .filter(|s| !self.world.get_valid_rotations(s, tpl).is_empty())
                    .collect();
                self.frontier_slots = if valid_slots.is_empty() { all_slots } else { valid_slots };
                self.hovered_slot = self.frontier_slots.first().copied();
                if let Some(first) = self.hovered_slot {
                    let valids = self.world.get_valid_rotations(&first, tpl);
                    if !valids.is_empty() {
                        let base_rot = ((first.entry_dir as i32 - 2 + 4) & 3) as u8;
                        self.tile_rot_offset = ((valids[0] as i32 - base_rot as i32 + 4) & 3) as u8;
                    }
                }
                self.frame_frontier_camera();
            }
        }

        let stat_box = |ui: &mut egui::Ui, label: &str, val: String, accent: egui::Color32| {
            egui::Frame::none()
                .fill(egui::Color32::from_rgba_unmultiplied(12, 8, 5, 220))
                .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(212, 163, 83, 60)))
                .rounding(egui::Rounding::same(6.0))
                .inner_margin(egui::Margin::symmetric(8.0, 5.0))
                .show(ui, |ui| {
                    ui.vertical(|ui| {
                        ui.set_min_width(114.0);
                        ui.label(egui::RichText::new(label).color(muted).size(9.5));
                        ui.label(egui::RichText::new(val).color(accent).strong().size(13.0));
                    });
                });
        };

        self.preview_range = None;
        if let Some(gpu)=&mut self.gpu {gpu.towers_2d.draft=None;}

        let panel_width=(screen_w-56.0).clamp(280.0,340.0);
        let panel_height=(ctx.screen_rect().height()-222.0).clamp(185.0,570.0);
        // 4. Right-side Great Book / Tower Inspector + Story Picker + Sticky Left Comparison
        if self.inspecting_great_book {
            egui::Area::new(egui::Id::new("great_book_inspector"))
                .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-12.0, 72.0))
                .show(&ctx, |ui| {
                    oak_panel().show(ui, |ui| {
                        ui.set_width(panel_width);
                        ui.set_min_height(panel_height);
                        let (tier, max_pages, cspd, max_c, cost) = {
                            let gb = &self.world.great_book;
                            (gb.tier, gb.max_pages, gb.courier_speed_mult, gb.max_couriers, gb.upgrade_cost)
                        };
                        ui.horizontal(|ui| {
                            ui.vertical(|ui| {
                                ui.label(egui::RichText::new("The Great Book").color(brass).strong().size(16.0));
                                ui.label(egui::RichText::new(format!("Story {} · Infinite Ascent", tier)).color(muted).size(11.0));
                            });
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::TOP), |ui| {
                                if ui.small_button("X").clicked() {
                                    self.inspecting_great_book = false;
                                }
                            });
                        });
                        ui.add_space(4.0);
                        ui.label(
                            egui::RichText::new(
                                "The living heart of Babel. Books reload your towers from its shelves. Stack endless stories skyward!",
                            )
                            .color(egui::Color32::from_rgb(217, 203, 179))
                            .size(11.5),
                        );
                        ui.add_space(6.0);
                        ui.horizontal(|ui| {
                            stat_box(ui, "PAGES", format!("{} / {}", self.pages, max_pages), parchment);
                            stat_box(ui, "STORY SLOTS", format!("{} / {}", self.stories.len(), self.world.great_book.story_capacity()), brass);
                        });
                        ui.add_space(4.0);
                        ui.horizontal(|ui| {
                            stat_box(ui, "COURIER SPEED", format!("{}%", (cspd * 100.0).round() as u32), parchment);
                            stat_box(ui, "MAX COURIERS", format!("{} Books", max_c), parchment);
                        });
                        ui.add_space(8.0);
                        let up_btn = egui::Button::new(
                            egui::RichText::new(format!("Stack Story {} · {} Bm", tier + 1, cost))
                                .color(egui::Color32::from_rgb(28, 18, 8))
                                .strong(),
                        )
                        .fill(egui::Color32::from_rgb(218, 170, 86))
                        .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgb(247, 217, 150)))
                        .min_size(egui::vec2(260.0, 30.0));
                        if ui.add_enabled(self.gold >= cost, up_btn).clicked() {
                            self.gold -= cost;
                            let gy = self.world.get_height_at(self.world.heart_x, self.world.heart_z);
                            let (new_tier, pages_added, _) =
                                self.world.great_book.upgrade(self.world.heart_x, self.world.heart_z, gy);
                            self.pages = (self.pages + pages_added).min(self.world.great_book.max_pages);
                            self.vfx.add_shake(0.42);
                            self.vfx.spawn_ring(self.world.heart_x, gy + 0.65, self.world.heart_z, 5.2, hex_rgba(0xffd269, 0.92), 0.85);
                            self.vfx.emit_sparks(self.world.heart_x, gy + 1.4, self.world.heart_z, 22);
                            self.vfx.spawn_popup(
                                self.world.heart_x,
                                self.world.great_book.summit_y + 1.0,
                                self.world.heart_z,
                                format!("STORY {}! +10 PAGES", new_tier),
                                [255, 226, 133],
                            );
                        }
                    });
                });
        } else if let Some(t_idx) = self.selected_tower_idx {
            if t_idx < self.towers.towers.len() {
                let (t_name, t_role, t_type, is_relay, biome_name, tier, stats, story_slots, sell_val, t_mode, bind_prog) = {
                    let t = &self.towers.towers[t_idx];
                    (t.spec.name, t.spec.role, t.type_id, t.spec.is_relay, t.biome.name, t.tier, t.stats, t.story_slots, t.sell_value, t.target_mode, t.bind_progress)
                };

                let written=self.towers.towers[t_idx].written;
                let blank=self.towers.towers[t_idx].blank();
                let verse_count=story_slots.iter().flatten().count();
                let mut pick:Option<StoryFragment>=None;
                let mut edit_index=self.active_story_slot.unwrap_or(verse_count).min(4);
                let tower_id=self.towers.towers[t_idx].id;
                egui::Area::new(egui::Id::new("tower_inspector"))
                    .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-12.0, 72.0))
                    .show(&ctx, |ui| {
                        oak_panel().show(ui, |ui| {
                            ui.set_width(panel_width);
                            ui.set_min_height(panel_height);
                            ui.horizontal(|ui|{
                                ui.label(egui::RichText::new(t_name).color(brass).strong().size(17.0));
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center),|ui|{
                                    if ui.small_button("×").clicked(){
                                        self.selected_tower_idx=None;
                                        self.active_story_slot=None;
                                    }
                                });
                            });
                            ui.label(egui::RichText::new(format!("{t_role}  ·  {biome_name}  ·  Height {tier}")).color(muted).size(11.5));
                            if !is_relay || written {
                                ui.horizontal(|ui|{
                                    if ui.selectable_label(self.active_story_slot.is_none(),"Defense").clicked(){
                                        self.active_story_slot=None;
                                    }
                                    if ui.selectable_label(self.active_story_slot.is_some(),"Write story").clicked(){
                                        edit_index=if is_relay{0}else{verse_count.min(4)};
                                        self.active_story_slot=Some(edit_index);
                                    }
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui|{
                                        ui.colored_label(brass,format!("{} / {INK_LIMIT} ink",ink_used(&story_slots)));
                                    });
                                });
                            }
                            ui.separator();
                            let composing=self.active_story_slot.is_some() && (!is_relay || written);
                            if is_relay {edit_index=0;}
                            egui::ScrollArea::vertical().id_salt((tower_id,composing)).max_height(panel_height-82.0)
                                .auto_shrink([false,false]).show(ui,|ui|{
                            ui.set_width((panel_width-14.0).min(ui.available_width()));
                            if let Some(name)=chassis(&story_slots){
                                ui.label(egui::RichText::new(name).color(emerald).strong());
                            }
                            let tower=&self.towers.towers[t_idx];
                            let echo=tower.echo_bonus(&self.towers.towers,&story_slots);
                            let linked=echo.is_some();
                            if let Some(mult)=echo {
                                ui.colored_label(emerald,if mult>1.25 {"Ink echo   +45% damage   +20% push"}else{"Echo   +25% damage   +20% push"});
                            }
                            let live_damage=tower.to_gpu_tower().stats[0]*echo.unwrap_or(1.);
                            if tower.can_pump(){
                                let pct=(tower.ink_bonus()*100.) as u32;
                                let status=if tower.charge_ticks>0 {format!("Charged · {:.1}s",tower.charge_ticks as f32*0.2)} else {"Waiting for ink".into()};
                                ui.label(egui::RichText::new(format!("{status}   /   +{pct}% damage")).color(egui::Color32::from_rgb(201,150,255)))
                                    .on_hover_text(format!("Consumes one unit of wet ink within {} m every 3 seconds during combat. The stain remains.",tower.pump_radius()));
                            }
                            if !composing {
                            if blank{
                                if ui.button("Write an opening verse").clicked(){self.active_story_slot=Some(0);}
                            }else if is_relay {
                                ui.horizontal(|ui| {
                                    stat_box(ui, "FUNCTION", "Courier warp".to_string(), parchment);
                                    stat_box(ui, "COVERAGE", "+35% reload".to_string(), parchment);
                                });
                            } else {
                                let dps = if t_type == TowerTypeId::Press {
                                    live_damage
                                } else {
                                    live_damage * stats.fire_rate * (1 + stats.compiled.extra_shots) as f32
                                };
                                ui.horizontal(|ui| {
                                    stat_box(
                                        ui,
                                        if t_type == TowerTypeId::Press { "BIND BLAST DMG" } else { "DAMAGE / DPS" },
                                        if t_type == TowerTypeId::Press {
                                            format!("{:.0} at 16 sheets", dps)
                                        } else {
                                            format!("{:.0}  ({:.0}/s)", live_damage, dps)
                                        },
                                        parchment,
                                    );
                                    stat_box(ui, "RANGE", format!("{:.1} tiles", stats.range), parchment);
                                });
                                ui.add_space(4.0);
                                ui.horizontal(|ui| {
                                    stat_box(
                                        ui,
                                        if t_type==TowerTypeId::Press {"STITCH TIME"} else {"RATE / TARGETING"},
                                        if t_type==TowerTypeId::Press {format!("{:.2}s",0.138/stats.fire_rate)}
                                        else { format!("{:.2}/s · {}", stats.fire_rate, if stats.anti_air { "Air+Gnd" } else { "Ground" }) },
                                        parchment,
                                    );
                                    stat_box(ui, "KNOCKBACK", format!("{:.1}", stats.knockback*if linked{1.2}else{1.}), parchment);
                                });
                                ui.add_space(5.0);
                                if t_type == TowerTypeId::Press {
                                    ui.label(egui::RichText::new(format!("Red thread  ·  {} snared across all Presses",self.snared))
                                        .color(if self.snared>0 {egui::Color32::from_rgb(255,96,88)}else{muted}).strong().size(12.0))
                                        .on_hover_text("A red cross marks a bound book. Its target speed drops by 72% until 0.42 seconds after it leaves the thread.");
                                    let hold=self.towers.towers[t_idx].hold_harvest;
                                    if ui.selectable_label(hold,if hold {"Feeding monsters · Resume binding"} else {"Harvesting · Leave pages as bait"})
                                        .on_hover_text("Finish the current stack, then leave pages for monsters. Each bite makes them stronger and returns two extra sheets on a kill. Ring-outs return nothing.").clicked() {
                                        self.towers.towers[t_idx].hold_harvest=!hold;
                                        self.towers.dirty=true;
                                    }
                                    let frac = (bind_prog as f32 / PAGES_PER_BOUND_STORY as f32).clamp(0.0, 1.0);
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new("TOME BINDING").color(muted).strong().size(10.0));
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            ui.label(egui::RichText::new(format!("{} / {} Pages", bind_prog, PAGES_PER_BOUND_STORY)).color(brass).strong().size(10.5));
                                        });
                                    });
                                    ui.add(egui::ProgressBar::new(frac).fill(egui::Color32::from_rgb(218, 170, 86)).desired_height(8.0));
                                }
                                ui.add_space(6.0);
                                if t_type != TowerTypeId::Press {
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new("TARGET").color(muted).strong().size(10.0));
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            ui.spacing_mut().item_spacing.x = 3.0;
                                            for (mode, lbl) in [
                                                (TargetMode::Clumped, "Clump"),
                                                (TargetMode::Closest, "Close"),
                                                (TargetMode::Strongest, "Strong"),
                                                (TargetMode::First, "First"),
                                            ] {
                                                let active = t_mode == mode;
                                                let btn = egui::Button::new(
                                                    egui::RichText::new(lbl)
                                                        .color(if active { egui::Color32::from_rgb(24, 16, 8) } else { parchment })
                                                        .strong()
                                                        .size(10.0),
                                                )
                                                .fill(if active { brass } else { egui::Color32::from_rgba_unmultiplied(36, 26, 18, 220) })
                                                .rounding(egui::Rounding::same(5.0))
                                                .min_size(egui::vec2(48.0, 20.0));
                                                if ui.add(btn).clicked() {
                                                    self.towers.towers[t_idx].target_mode = mode;
                                                    self.towers.dirty = true;
                                                }
                                            }
                                        });
                                    });
                                    ui.add_space(6.0);
                                }
                                ui.separator();
                                if verse_count==0 {
                                    ui.label(egui::RichText::new("No verses yet. Open Write story to begin.").color(muted).size(12.0));
                                }
                                for (i,st) in story_slots.iter().flatten().enumerate(){
                                    if ui.selectable_label(false,format!("{}   ·   {}",VERSE_PARTS[i],fitting(i,st.arch_id))).clicked(){
                                        self.active_story_slot=Some(i);
                                    }
                                    if i>0 {
                                        if let Some(combo)=refrain(story_slots[i-1].unwrap().arch_id,st.arch_id) {
                                            ui.colored_label(emerald,combo);
                                        }
                                    }
                                }
                            }
                            ui.add_space(8.0);
                            let excess=story_slots.iter().flatten().filter(|st|st.uid!=0).count().saturating_sub(
                                self.world.great_book.story_capacity().saturating_sub(self.stories.len()));
                            let sell_btn = egui::Button::new(
                                egui::RichText::new(format!("Dismantle · +{} Bm · recover verses", sell_val)).color(egui::Color32::from_rgb(255, 156, 150)).strong(),
                            )
                            .fill(egui::Color32::from_rgba_unmultiplied(224, 82, 76, 55))
                            .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(224, 82, 76, 140)))
                            .min_size(egui::vec2(280.0, 26.0));
                            let sale=ui.add(sell_btn);
                            let sale=if excess>0 {sale.on_hover_text(format!("Shelf full. {excess} excess verses will be recycled for 20% of their cost."))} else {sale};
                            if sale.clicked() {
                                for st in story_slots.into_iter().flatten().filter(|st|st.uid!=0) {
                                    if self.stories.len()<self.world.great_book.story_capacity() { self.stories.push(st); }
                                    else { self.gold+=st.cost/5; }
                                }
                                self.gold += self.towers.sell_tower(&mut self.world, t_idx);
                                self.selected_tower_idx = None;
                                self.active_story_slot = None;
                                self.terrain_dirty = true;
                            }
                            } else {
                                for (i,v) in story_slots.iter().flatten().enumerate(){
                                    ui.horizontal(|ui|{
                                        if ui.selectable_label(i==edit_index,format!("{}   ·   {}",VERSE_PARTS[i],opening(v.arch_id).1)).on_hover_text(v.snippet).clicked(){
                                            edit_index=i;
                                            self.active_story_slot=Some(i);
                                        }
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center),|ui|{
                                            if v.uid!=0 {
                                                if ui.add_enabled(self.stories.len()<self.world.great_book.story_capacity(),egui::Button::new("×").small()).on_hover_text("Return to shelf").on_disabled_hover_text("Shelf full").clicked(){
                                                    if let Some(old)=self.towers.erase_story(&self.world,t_idx,i){
                                                        self.stories.push(old);
                                                        self.active_story_slot=Some(verse_count-1);
                                                    }
                                                }
                                                if i>usize::from(written) && ui.small_button("Up").clicked(){
                                                    self.towers.move_verse(&self.world,t_idx,i);
                                                    self.active_story_slot=Some(i-1);
                                                }
                                            }
                                            ui.small(format!("{} ink",ink(v.arch_id)));
                                        });
                                    });
                                    if i>0 {
                                        if let Some(combo)=refrain(story_slots[i-1].unwrap().arch_id,v.arch_id){ui.small(combo);}
                                    }
                                }
                                if !is_relay && verse_count>0 && verse_count<5 && edit_index<verse_count && ui.small_button("+ Next verse").clicked(){
                                    edit_index=verse_count;
                                    self.active_story_slot=Some(edit_index);
                                }
                                ui.separator();
                                let base=written && edit_index==0;
                                if base {
                                    ui.colored_label(brass,"Opening verse   /   Choose an attack");
                                    ui.small("Reusable. Hover to preview. Click to write.");
                                }else{
                                    ui.colored_label(brass,format!("{}    {}",VERSE_PARTS[edit_index],SOCKET_EFFECT[edit_index]));
                                    ui.small("Match the mechanism to a base within 7 m for Echo.");
                                }
                                let mut choices=Vec::new();
                                if base {
                                    use StoryArchId::*;
                                    for id in [LeadBookmark,SwellingEmber,MonolithVerse,AbyssalMargin,DelugePsalm,FeverishScribe,StickyAppendix,TwinFootnote]{
                                        choices.push((first_verse(id,self.towers.towers[t_idx].biome),1));
                                    }
                                }else{
                                    for id in ALL_ARCHETYPES {
                                        let mut copies:Vec<_>=self.stories.iter().filter(|v|v.arch_id==id).copied().collect();
                                        copies.sort_by_key(|v|v.cost);
                                        if copies.is_empty(){continue;}
                                        let key=egui::Id::new(("copy",tower_id,id as usize));
                                        let n=ctx.data(|d|d.get_temp::<usize>(key).unwrap_or(0))%copies.len();
                                        choices.push((copies[n],copies.len()));
                                    }
                                    choices.sort_by_key(|(v,_)|(!self.towers.towers[t_idx].accepts(edit_index,*v,self.world.great_book.tier),v.cost));
                                }
                                if choices.is_empty(){ui.small("Bind loose pages with an Abyss press for more verses.");}
                                for row in choices.chunks(2){
                                    ui.columns(2,|cols|{
                                        for (col,&(v,copies)) in cols.iter_mut().zip(row){
                                            let id=v.arch_id;
                                            let tower=&self.towers.towers[t_idx];
                                            let mut draft=story_slots;
                                            draft[edit_index]=Some(v);
                                            let valid=tower.accepts(edit_index,v,self.world.great_book.tier);
                                            let affordable=self.gold>=v.cost;
                                            let label=opening(id).1;
                                            let reason=if base && self.world.great_book.tier<opening_spec(id).unlock_tier {"Great Book tier 2"}
                                                else if story_slots[edit_index].is_some_and(|s|s.arch_id==id) && base {"Installed"}
                                                else if ink_used(&draft)>INK_LIMIT {"Over budget"}
                                                else if !valid {"Cannot combine"}
                                                else if !affordable {"Need bookmarks"}
                                                else if base {opening(id).2}
                                                else {v.compat_label};
                                            let (r,g,b)=((v.color_hex>>16)as u8,(v.color_hex>>8)as u8,v.color_hex as u8);
                                            let tint=if valid && affordable {egui::Color32::from_rgb(r,g,b)}else{muted};
                                            let card=egui::Frame::none().fill(egui::Color32::from_black_alpha(155)).rounding(5.).inner_margin(6.).show(col,|ui|{
                                                ui.set_width(ui.available_width());
                                                ui.label(egui::RichText::new(format!("{label}   {} Bm   {} ink",v.cost,ink(id))).color(tint).strong().size(12.));
                                                ui.label(egui::RichText::new(if !base && valid && affordable {sim::stories::effect(v)}else{reason.to_owned()}).size(11.5).color(parchment));
                                            }).response.interact(egui::Sense::click());
                                            let mut tip=format!("{}   ·   {}\n{}",v.title,fitting(edit_index,id),v.snippet);
                                            if !valid {tip+=&format!("\n{reason}");}
                                            if valid{
                                                if let Some(after)=self.towers.preview_tower_stats(&self.world,t_idx,edit_index,Some(v)){
                                                    tip+=&format!("\n{} ammo · {} shots",after.max_ammo,1+after.compiled.extra_shots);
                                                    tip+=&format!("\nDamage {:.1}   Rate {:.2}   Range {:.1}   Push {:.1}",after.damage,after.fire_rate,after.range,after.knockback);
                                                    if card.hovered(){
                                                        self.preview_range=Some(after.range);
                                                        if let Some(gpu)=&mut self.gpu{gpu.towers_2d.draft=Some((t_idx,draft));}
                                                    }
                                                }
                                                if let Some(name)=chassis(&draft){tip+=&format!("\n{name}");}
                                                if let Some(mult)=tower.echo_bonus(&self.towers.towers,&draft){tip+=&format!("\nEcho   +{:.0}% damage   +20% push",(mult-1.)*100.); }
                                                for pair in draft.windows(2){
                                                    if let [Some(a),Some(b)]=pair{
                                                        if let Some(link)=refrain(a.arch_id,b.arch_id){tip+=&format!("\n{link}");}
                                                    }
                                                }
                                            }
                                            if card.hovered(){col.painter().rect_stroke(card.rect,5.,egui::Stroke::new(1.0_f32,tint));}
                                            if card.on_hover_text(tip).clicked() && valid && affordable {pick=Some(v);}
                                            if valid && copies>1 && col.small_button(format!("Cycle {copies} copies")).clicked(){
                                                let key=egui::Id::new(("copy",tower_id,id as usize));
                                                ctx.data_mut(|d|{let n=d.get_temp::<usize>(key).unwrap_or(0);d.insert_temp(key,(n+1)%copies);});
                                            }
                                        }
                                    });
                                }
                                ui.collapsing("Recipes and links",|ui|{
                                    ui.small("Echo adds 25% damage and 20% push once. A charged partner raises the damage bonus to 45%.");
                                    ui.small("Deluge / Sticky / Ember   ·   Black furnace");
                                    ui.small("Spire / Fever / Abyss   ·   Watchtower");
                                    ui.small("Lead / Twin / Sticky   ·   Barbed volley");
                                    ui.small("Replace the opening to change weapons. This resets ammunition and binding progress.");
                                });
                            }
                            });
                        });
                    });
                if let Some(st)=pick{
                    if self.towers.towers[t_idx].accepts(edit_index,st,self.world.great_book.tier) && self.gold>=st.cost {
                        if st.uid!=0 {
                            let Some(pos)=self.stories.iter().position(|v|v.uid==st.uid) else{return};
                            self.stories.remove(pos);
                        }
                        self.gold-=st.cost;
                        self.ob_done[2]=true;
                        if let Some(old)=self.towers.inscribe_story(&self.world,t_idx,edit_index,st){
                            if old.uid!=0{self.stories.push(old);}
                        }
                        let t=&self.towers.towers[t_idx];
                        self.vfx.emit_sparks(t.wx,t.wy+1.4,t.wz,12);
                        self.vfx.spawn_popup(t.wx,t.wy+2.6,t.wz,fitting(edit_index,st.arch_id),[242,207,131]);
                        self.active_story_slot=if t.spec.is_relay {None}else{Some(t.story_slots.iter().position(Option::is_none).unwrap_or(edit_index))};
                    }
                }
            } else {
                self.selected_tower_idx = None;
                self.active_story_slot = None;
            }
        } else if self.viewing_story_bag {
            egui::Area::new(egui::Id::new("story_bag_view"))
                .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-12.0, 72.0))
                .show(&ctx, |ui| {
                    oak_panel().show(ui, |ui| {
                        ui.set_width(panel_width);
                        ui.set_min_height(panel_height);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(format!("Great Book Shelf Stories ({}/{})", self.stories.len(), self.world.great_book.story_capacity())).color(brass).strong().size(13.0));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.small_button("X").clicked() {
                                    self.viewing_story_bag = false;
                                }
                            });
                        });
                        ui.label(egui::RichText::new("Click any tower to inscribe a shelved Story").color(muted).size(10.5));
                        ui.add_space(4.0);
                        egui::ScrollArea::vertical().max_height(panel_height-72.0).show(ui, |ui| {
                            for id in ALL_ARCHETYPES{
                                let mut group:Vec<_>=self.stories.iter().filter(|s|s.arch_id==id).collect();
                                if group.is_empty(){continue;}
                                group.sort_by_key(|st|st.cost);
                                ui.collapsing(format!("{}  ×{}    from {} Bm",group[0].title,group.len(),group[0].cost),|ui|{
                                    ui.small(group[0].snippet);
                                    for st in group{ui.small(format!("{} Bm    {}",st.cost,sim::stories::effect(*st)));}
                                });
                            }
                        });
                    });
                });
        }

        // 5. Frontier Placement Banner
        if let Some(ch) = self.pending_tile {
            let tpl = chunk_template(ch.template_idx);
            let mut do_rotate = false;
            let mut do_snap = false;
            egui::Area::new(egui::Id::new("tile_place_banner"))
                .anchor(egui::Align2::CENTER_TOP, egui::vec2(0.0, 72.0))
                .show(&ctx, |ui| {
                    oak_panel().show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(format!("Placing: {} — Hover a glowing frontier slot, click to snap, R to rotate", tpl.name)).color(brass).strong());
                            if ui.button("Rotate (R)").clicked() {
                                do_rotate = true;
                            }
                            if ui.button("Auto-Snap").clicked() {
                                do_snap = true;
                            }
                        });
                    });
                });
            if do_rotate {
                self.rotate_pending_tile();
            }
            if do_snap {
                let slots = std::mem::take(&mut self.frontier_slots);
                let mut snapped = false;
                for slot in &slots {
                    let valids = self.world.get_valid_rotations(slot, tpl);
                    if let Some(&rot) = valids.first() {
                        let mut rng = self.rng;
                        self.world.place_template_chunk(slot.cx, slot.cz, tpl, rot, ch.biome, ch.tier_boost, &mut rng);
                        self.rng = rng;
                        self.start_chunk_rise(*slot, ch);
                        self.vfx.add_shake(0.20);
                        self.draft_choices = None;
                        self.gap_choice = None;
                        self.pending_tile = None;
                        self.hovered_slot = None;
                        self.cam_frame_target = None;
                        self.waves.resume_after_tile_snap();
                        self.terrain_dirty = true;
                        snapped = true;
                        break;
                    }
                }
                if !snapped {
                    self.frontier_slots = slots;
                }
            }
        }

        // 6. Game Over / Victory Modal
        let show_victory = self.victory_reached && !self.endless_continued && !self.game_over;
        if self.game_over || show_victory {
            let mut do_restart = false;
            let mut do_endless = false;
            let top_combo = self
                .towers
                .towers
                .iter()
                .filter(|t| !t.sold && !t.blank() && !t.spec.is_relay)
                .max_by_key(|t| t.spent)
                .map(|t| {
                    let stories: Vec<&str> = t.story_slots.iter().filter_map(|s| s.as_ref().map(|st| st.title)).collect();
                    if stories.is_empty() {
                        t.spec.name.to_string()
                    } else {
                        format!("{} [{}]", t.spec.name, stories.join(" + "))
                    }
                })
                .unwrap_or_else(|| "None built".to_string());

            egui::Area::new(egui::Id::new("end_modal"))
                .anchor(egui::Align2::CENTER_CENTER, egui::vec2(0.0, 0.0))
                .show(&ctx, |ui| {
                    oak_panel().show(ui, |ui| {
                        ui.set_width(412.0);
                        ui.vertical_centered(|ui| {
                            let kicker = if show_victory { "BABEL MILESTONE ACHIEVED" } else { "THE GREAT BOOK HAS FALLEN" };
                            let title = if show_victory {
                                format!("Wave {} Conquered!", self.waves.wave)
                            } else {
                                format!("Unbound on Wave {}", self.waves.wave.max(1))
                            };
                            let desc = if show_victory {
                                format!("The Great Book rises {} stories above the clouds!", self.world.great_book.tier)
                            } else {
                                "The rogue volumes have torn the last page from The Great Book.".to_string()
                            };
                            ui.label(egui::RichText::new(kicker).color(brass).strong().size(10.5));
                            ui.label(egui::RichText::new(title).color(brass).strong().size(20.0));
                            ui.label(egui::RichText::new(desc).color(parchment).size(12.0));
                            ui.add_space(10.0);
                            ui.horizontal(|ui| {
                                stat_box(ui, "WAVES SURVIVED", format!("{}", self.waves.wave), parchment);
                                stat_box(ui, "TOMES BOUND", format!("{}", self.tomes_bound), emerald);
                                stat_box(ui, "BOOKS SHELVED", format!("{}", self.waves.total_killed), parchment);
                            });
                            ui.add_space(6.0);
                            egui::Frame::none()
                                .fill(egui::Color32::from_rgba_unmultiplied(12, 8, 5, 225))
                                .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(212, 163, 83, 80)))
                                .rounding(egui::Rounding::same(6.0))
                                .inner_margin(egui::Margin::symmetric(10.0, 6.0))
                                .show(ui, |ui| {
                                    ui.set_min_width(372.0);
                                    ui.label(egui::RichText::new("SIGNATURE TOWER / STORY").color(muted).size(9.5));
                                    ui.label(egui::RichText::new(&top_combo).color(brass).strong().size(12.0));
                                });
                            ui.add_space(12.0);
                            ui.horizontal(|ui| {
                                if show_victory && ui.button("Continue Endless Mode").clicked() {
                                    do_endless = true;
                                }
                                let restart_btn = egui::Button::new(
                                    egui::RichText::new("New Procedural Valley").color(egui::Color32::from_rgb(28, 18, 8)).strong(),
                                )
                                .fill(egui::Color32::from_rgb(218, 170, 86))
                                .min_size(egui::vec2(190.0, 30.0));
                                if ui.add(restart_btn).clicked() {
                                    do_restart = true;
                                }
                            });
                            ui.add_space(5.0);
                            ui.label(egui::RichText::new("Press [Space] or [R] for Quick Restart").color(muted).size(11.0));
                        });
                    });
                });
            if do_endless {
                self.endless_continued = true;
                self.draft_choices = Some(self.world.generate_tile_draft(self.waves.wave, &mut self.rng));
                self.gap_choice = self.world.generate_gap_choice(&mut self.rng);
                self.frontier_slots = self.world.get_frontier_slots();
                self.frame_frontier_camera();
            }
            if do_restart {
                self.restart_game();
            }
        }
    }
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_none() {
            let win = Arc::new(
                event_loop
                    .create_window(
                        Window::default_attributes()
                            .with_title("Tower of Babel — Pure GPU Compute Engine (wgpu)")
                            .with_inner_size(winit::dpi::LogicalSize::new(1440.0, 860.0)),
                    )
                    .expect("window"),
            );
            let mut style = (*self.egui_ctx.style()).clone();
            style.visuals = egui::Visuals::dark();
            style.visuals.window_fill = egui::Color32::from_rgba_unmultiplied(28, 20, 14, 240);
            style.visuals.panel_fill = egui::Color32::from_rgba_unmultiplied(24, 17, 13, 235);
            style.visuals.widgets.inactive.bg_fill = egui::Color32::from_rgb(48, 34, 24);
            style.visuals.widgets.inactive.fg_stroke = egui::Stroke::new(1.0_f32, egui::Color32::from_rgb(244, 234, 213));
            style.visuals.widgets.hovered.bg_fill = egui::Color32::from_rgb(78, 54, 32);
            style.visuals.widgets.hovered.bg_stroke = egui::Stroke::new(1.0_f32, egui::Color32::from_rgb(242, 207, 131));
            style.visuals.selection.bg_fill = egui::Color32::from_rgb(138, 96, 38);
            style.animation_time = 0.0;
            style.text_styles.insert(egui::TextStyle::Body, egui::FontId::proportional(15.0));
            style.text_styles.insert(egui::TextStyle::Button, egui::FontId::proportional(14.5));
            style.text_styles.insert(egui::TextStyle::Small, egui::FontId::proportional(12.5));
            self.egui_ctx.set_style(style);

            let egui_state = egui_winit::State::new(
                self.egui_ctx.clone(),
                egui::ViewportId::ROOT,
                &win,
                Some(win.scale_factor() as f32),
                None,
                None,
            );
            self.gpu = Some(GpuState::new(Arc::clone(&win), &self.world));
            self.egui_state = Some(egui_state);
            self.window = Some(win);
            if self.benchmark { self.spawn_stress_batch(5000); }
            if self.showcase_effects {
                let gpu = self.gpu.as_mut().unwrap();
                let press = &self.towers.towers[2];
                let mut books = Vec::new();
                for (dx,dz,n) in [(2.5, 1.5, 1), (-2.2, 2.8, 9), (1.5, -3.0, 4)] {
                    let (x,z) = (press.wx + dx, press.wz + dz);
                    for _ in 0..n {
                        let mut book = make_gpu_book(BookTypeId::Crimson, self.world.portals[0], 1.0, &self.world, &mut self.rng);
                        book.pos_yaw = [x, self.world.get_height_at(x,z) + 0.3, z, 0.0];
                        book.wet_flash_hp[2] = 0.0;
                        books.push(book);
                    }
                }
                gpu.swarm.spawn_batch(&gpu.queue, &books);
                self.spawned_this_frame = true;
            }
            self.last_frame = Instant::now();
        }
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        if let (Some(win), Some(es)) = (&self.window, &mut self.egui_state) {
            let resp = es.on_window_event(win, &event);
            if resp.consumed {
                return;
            }
        }

        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(sz) => {
                if let Some(gpu) = &mut self.gpu {
                    gpu.resize(sz.width, sz.height);
                }
            }
            WindowEvent::Focused(false) => {
                self.held_keys.clear();
                self.dragging = false;
                self.left_down = false;
                self.left_moved = false;
            }
            WindowEvent::CursorMoved { position, .. } => {
                let px = position.x as f32;
                let py = position.y as f32;
                if self.left_down && !self.dragging && (px - self.down_mouse[0]).hypot(py - self.down_mouse[1]) > 5.0 {
                    self.dragging = true;
                    self.left_moved = true;
                }
                if self.dragging {
                    self.cam_frame_target = None;
                    let dx = px - self.last_mouse[0];
                    let dy = py - self.last_mouse[1];
                    let scale = self.dist * 0.0018;
                    let right = [self.yaw.cos(), -self.yaw.sin()];
                    let forward = [-self.yaw.sin(), -self.yaw.cos()];
                    self.target[0] += -dx * scale * right[0] + dy * scale * forward[0];
                    self.target[2] += -dx * scale * right[1] + dy * scale * forward[1];
                }
                self.pointer_px = [px, py];
                self.last_mouse = self.pointer_px;
            }
            WindowEvent::MouseInput { state, button, .. } => {
                if button == MouseButton::Right || button == MouseButton::Middle {
                    self.dragging = state == ElementState::Pressed;
                } else if button == MouseButton::Left {
                    if state == ElementState::Pressed {
                        if self.selected_build || self.pending_tile.is_some() {
                            self.handle_canvas_left_click();
                        } else {
                            self.left_down = true;
                            self.left_moved = false;
                            self.down_mouse = self.pointer_px;
                            self.last_mouse = self.pointer_px;
                        }
                    } else {
                        if self.left_down && !self.left_moved {
                            self.handle_canvas_left_click();
                        }
                        self.left_down = false;
                        self.left_moved = false;
                        self.dragging = false;
                    }
                }
            }
            WindowEvent::MouseWheel {
                delta: MouseScrollDelta::LineDelta(_, y),
                ..
            } => {
                self.cam_frame_target = None;
                self.dist = (self.dist - y * 2.5).clamp(14.0, 78.0);
            }
            WindowEvent::KeyboardInput {
                event: KeyEvent { physical_key: PhysicalKey::Code(code), state, repeat, .. },
                ..
            } => {
                if state == ElementState::Pressed {
                    self.held_keys.insert(code);
                    if !repeat {
                        match code {
                            KeyCode::Digit1 | KeyCode::KeyB => {
                                self.selected_build=!self.selected_build;
                                self.selected_tower_idx=None;
                                self.inspecting_great_book=false;
                                self.viewing_story_bag=false;
                            }
                            KeyCode::KeyR => {
                                let end_modal_open = self.game_over || (self.victory_reached && !self.endless_continued);
                                if end_modal_open {
                                    self.restart_game();
                                } else {
                                    self.rotate_pending_tile();
                                }
                            }
                            KeyCode::KeyG => {
                                self.inspecting_great_book = !self.inspecting_great_book;
                                self.selected_build = false;
                                self.selected_tower_idx = None;
                                self.active_story_slot = None;
                            }
                            KeyCode::KeyV => {
                                if let Some(gpu) = &mut self.gpu {
                                    gpu.postfx.cycle_preset(&gpu.device, &gpu.queue, gpu.config.width, gpu.config.height);
                                    let skip: Vec<_> = self.rising_chunks.iter().map(|r| (r.cx,r.cz)).collect();
                                    gpu.rebuild_decor(&self.world, &skip);
                                }
                            }
                            KeyCode::KeyT => {
                                self.spawn_stress_batch(500);
                            }
                            KeyCode::Space => {
                                let end_modal_open = self.game_over || (self.victory_reached && !self.endless_continued);
                                if end_modal_open {
                                    self.restart_game();
                                } else {
                                    self.trigger_start_wave();
                                }
                            }
                            KeyCode::Escape => {
                                self.selected_build = false;
                                self.selected_tower_idx = None;
                                self.active_story_slot = None;
                                self.viewing_story_bag = false;
                                self.inspecting_great_book = false;
                            }
                            _ => {}
                        }
                    }
                } else {
                    self.held_keys.remove(&code);
                }
            }
            WindowEvent::RedrawRequested => {
                let now = Instant::now();
                let elapsed = (now - self.last_frame).as_secs_f32();
                let real_dt = elapsed.min(0.05);
                self.last_frame = now;
                if self.benchmark && self.frame_idx >= 30 {
                    self.bench_frames.push(elapsed);
                    let n=self.bench_frames.len();
                    if n%90==0 {
                        let mut samples=self.bench_frames[n-90..].to_vec();
                        samples.sort_unstable_by(f32::total_cmp);
                        println!("Frame {} mean {:.2}ms median {:.2}ms p95 {:.2}ms alive {} rings {} sim {:.2} health {}",
                            self.frame_idx,samples.iter().sum::<f32>()*1000.0/90.0,samples[45]*1000.0,
                            samples[85]*1000.0,self.alive_books,self.ring_outs,self.sim_time,self.pages);
                        if n==540 { event_loop.exit(); return; }
                    }
                }
                self.update_camera(real_dt);
                self.frame_idx = self.frame_idx.wrapping_add(1);

                // Poll non-blocking async telemetry from prior GPU frames
                let tel_opt = if let Some(gpu) = &mut self.gpu {
                    Some(gpu.combat.poll_telemetry(&gpu.device))
                } else {
                    None
                };
                if let Some(tel) = tel_opt.filter(|_| !self.gpu_reset_needed) {
                    self.apply_gpu_telemetry(tel);
                }

                // Reset GPU buffers if restarted
                if self.gpu_reset_needed {
                    if let Some(gpu) = &mut self.gpu {
                        gpu.world_grid.reset_simulation(&gpu.queue, &self.world);
                        gpu.swarm.reset(&gpu.queue);
                        gpu.combat.reset(&gpu.queue);
                    }
                    self.gpu_reset_needed = false;
                    self.spawned_this_frame = true;
                }

                let mut active_sim_dt = 0.0_f32;
                if !self.paused && !self.game_over {
                    let scaled = if self.benchmark || self.showcase_effects {1.0/90.0} else {(real_dt * self.speed).min(0.10)};
                    active_sim_dt = scaled;
                    self.sim_time += scaled;
                    if self.world.great_book.rise_anim > 0.0 {
                        self.world.great_book.rise_anim =
                            (self.world.great_book.rise_anim - scaled / 0.85).max(0.0);
                    }
                    if self.world.great_book.rumble_timer > 0.0 {
                        self.world.great_book.rumble_timer =
                            (self.world.great_book.rumble_timer - scaled).max(0.0);
                    }
                    if self.world.great_book.shelf_pulse_timer > 0.0 {
                        self.world.great_book.shelf_pulse_timer =
                            (self.world.great_book.shelf_pulse_timer - scaled).max(0.0);
                    }
                    self.towers.step_animations(scaled);

                    if let Some(cleared_w) = self.waves.update(
                        scaled,
                        &self.world,
                        self.alive_books.saturating_add(self.density[2]),
                        &mut self.rng,
                        &mut self.spawn_scratch,
                    ) {
                        self.gold += 30 + cleared_w * 10;
                        if cleared_w == 10 && !self.endless_continued {
                            self.victory_reached = true;
                        }
                    }
                    if !self.spawn_scratch.is_empty() {
                        for b in self.spawn_scratch.iter().take(4) {
                            self.vfx.spawn_falling_orb(
                                [b.pos_yaw[0], b.pos_yaw[1] + 1.2, b.pos_yaw[2]],
                                hex_rgba(0xdca8ff, 1.0),
                            );
                        }
                        if let Some(gpu) = &mut self.gpu {
                            gpu.swarm.spawn_batch(&gpu.queue, &self.spawn_scratch);
                            self.waves.spawn_grace = self.waves.spawn_grace.max(0.45);
                            self.spawned_this_frame = true;
                        }
                        self.spawn_scratch.clear();
                    }
                    if self.waves.waiting_for_tile && self.draft_choices.is_none() && self.pending_tile.is_none() {
                        self.draft_choices = Some(self.world.generate_tile_draft(self.waves.wave, &mut self.rng));
                        self.gap_choice = self.world.generate_gap_choice(&mut self.rng);
                        self.frontier_slots = self.world.get_frontier_slots();
                        self.frame_frontier_camera();
                    }
                }

                if !self.rising_chunks.is_empty() {
                    let mut ri = self.rising_chunks.len();
                    while ri > 0 {
                        ri -= 1;
                        self.rising_chunks[ri].timer += real_dt;
                        if self.rising_chunks[ri].timer >= self.rising_chunks[ri].duration {
                            let done = self.rising_chunks.swap_remove(ri);
                            let cx_w = done.cx as f32 * CHUNK_SIZE;
                            let cz_w = done.cz as f32 * CHUNK_SIZE;
                            self.vfx.spawn_ring(cx_w, 0.45, cz_w, CHUNK_SIZE * 0.48, hex_rgba(0xf2cf83, 0.78), 0.55);
                            self.terrain_dirty = true;
                        }
                    }
                }
                self.ink_field.step(active_sim_dt,&self.world,&mut self.towers,self.alive_books>0);
                if self.ink_field.dirty {
                    if let Some(gpu)=&self.gpu {
                        gpu.queue.write_buffer(&gpu.ink_buf,0,bytemuck::cast_slice(&self.ink_field.pixels));
                        self.ink_field.dirty=false;
                    }
                }
                self.vfx.falls.clone_from(&self.ink_field.falls);
                self.vfx.update(real_dt);
                self.vfx.update_couriers(active_sim_dt, &mut self.world.great_book);
                let courier_cap = (self.towers.towers.len() / 2).clamp(1, self.world.great_book.max_couriers);
                if active_sim_dt > 0.0
                    && self.alive_books > 0
                    && self.vfx.couriers.len() < courier_cap
                    && !self.towers.towers.is_empty()
                    && self.frame_idx % 240 == 0
                {
                    let t_len = self.towers.towers.len();
                    let ti = self.rng.range_usize(t_len);
                    let tw = &self.towers.towers[ti];
                    if !tw.sold && !tw.blank() {
                        if let Some((slot_idx, sb)) = self.world.great_book.borrow_shelf_book(&mut self.rng) {
                            self.vfx.spawn_courier(
                                slot_idx,
                                [sb.world_x, sb.world_y, sb.world_z],
                                [tw.wx, tw.wy + 1.4, tw.wz],
                                self.world.great_book.courier_speed_mult * if self.towers.towers.iter().any(|r|
                                    r.spec.is_relay && (r.wx-tw.wx).hypot(r.wz-tw.wz)<=r.stats.range) { 1.45 } else { 0.55 },
                                sb.default_color,
                            );
                        }
                    }
                }

                self.frame_window+=elapsed;
                self.frame_times.push(elapsed);
                if self.frame_times.len()>=1024 || self.frame_window>=3.0 {
                    self.frame_times.sort_unstable_by(|a,b|b.total_cmp(a));
                    let n=self.frame_times.len().div_ceil(100);
                    self.low_fps=(n as f32/self.frame_times[..n].iter().sum::<f32>()).round() as u32;
                    self.frame_times.clear();
                    self.frame_window=0.0;
                }
                self.fps_timer += elapsed;
                self.frames += 1;
                if self.fps_timer >= 0.5 {
                    self.current_fps = (self.frames as f32 / self.fps_timer).round().max(1.0) as u32;
                    self.fps_timer = 0.0;
                    self.frames = 0;
                }

                if self.terrain_dirty {
                    let skip: Vec<(i32, i32)> = self.rising_chunks.iter().map(|r| (r.cx, r.cz)).collect();
                    if let Some(gpu) = &mut self.gpu {
                        gpu.rebuild_world_meshes(&self.world, &skip);
                    }
                    self.terrain_dirty = false;
                }

                if self.towers.dirty {
                    self.towers.collect_gpu_towers(&mut self.tower_upload_scratch);
                    if let Some(gpu) = &mut self.gpu {
                        gpu.combat.upload_towers(&gpu.queue, &self.tower_upload_scratch);
                    }
                    self.towers.dirty = false;
                }

                let (vp_now, win_w, win_h) = if let Some(gpu) = &self.gpu {
                    let aspect = gpu.config.width as f32 / gpu.config.height.max(1) as f32;
                    (
                        build_view_proj(self.target, self.yaw, self.pitch, self.dist, aspect),
                        gpu.config.width as f32,
                        gpu.config.height as f32,
                    )
                } else {
                    ([[0.0; 4]; 4], 1440.0, 860.0)
                };

                let raw_input = if let (Some(win), Some(es)) = (&self.window, &mut self.egui_state) {
                    es.take_egui_input(win)
                } else {
                    Default::default()
                };
                self.egui_ctx.begin_pass(raw_input);
                self.draw_egui(vp_now, win_w, win_h);
                let full_output = self.egui_ctx.end_pass();
                if let (Some(win), Some(es)) = (&self.window, &mut self.egui_state) {
                    es.handle_platform_output(win, full_output.platform_output);
                }

                if self.pending_tile.is_some() {
                    let nx = (self.pointer_px[0] / win_w.max(1.0)) * 2.0 - 1.0;
                    let ny = -(self.pointer_px[1] / win_h.max(1.0)) * 2.0 + 1.0;
                    if let Some(s) = ray_to_frontier_slot(inv4(vp_now), nx, ny, &self.frontier_slots) {
                        let changed = self.hovered_slot.map_or(true, |h| h.cx != s.cx || h.cz != s.cz);
                        if changed {
                            self.hovered_slot = Some(s);
                            self.auto_select_valid_rot(s);
                        }
                    }
                }

                let run_compute = active_sim_dt > 0.0 || self.spawned_this_frame;
                self.spawned_this_frame = false;

                if let (Some(gpu), Some(win)) = (&mut self.gpu, &self.window) {
                    let aspect = gpu.config.width as f32 / gpu.config.height.max(1) as f32;
                    let nx = (self.pointer_px[0] / gpu.config.width.max(1) as f32) * 2.0 - 1.0;
                    let ny = -(self.pointer_px[1] / gpu.config.height.max(1) as f32) * 2.0 + 1.0;

                    let (sx, sy) = self.vfx.next_shake_offset();
                    let shaken_target = [self.target[0] + sx, self.target[1] + sy, self.target[2]];
                    let vp = build_view_proj(shaken_target, self.yaw, self.pitch, self.dist, aspect);
                    let inv_vp = inv4(vp);

                    let hover_build = self.selected_build.then_some(TowerTypeId::Catalog).and_then(|tid| {
                        ray_to_world_cell(inv_vp, nx, ny, &self.world)
                            .map(|(gx, gz)| (gx, gz, tid, self.gold>=FOUNDATION_COST && self.world.can_build_at_cell(gx, gz)))
                    });

                    let h_dist = self.pitch.cos() * self.dist;
                    let eye_pos = [
                        shaken_target[0] + self.yaw.sin() * h_dist,
                        shaken_target[1] + self.pitch.sin() * self.dist,
                        shaken_target[2] + self.yaw.cos() * h_dist,
                        1.0,
                    ];
                    let mut rise_u = [[0.0_f32; 4]; 4];
                    for (ri, rc) in self.rising_chunks.iter().take(4).enumerate() {
                        rise_u[ri] = [
                            rc.cx as f32 * CHUNK_SIZE,
                            rc.cz as f32 * CHUNK_SIZE,
                            rc.timer,
                            rc.duration,
                        ];
                    }
                    gpu.queue.write_buffer(
                        &gpu.uniform_buf,
                        0,
                        bytemuck::bytes_of(&SceneUniforms {
                            view_proj: vp,
                            time_pad: [
                                self.sim_time,
                                self.world.wind_dir[0],
                                self.world.wind_dir[1],
                                self.world.wind_speed,
                            ],
                            cam_pos: eye_pos,
                            rise_chunks: rise_u,
                            stains:self.vfx.stains,
                            counts:[self.tower_upload_scratch.len() as u32,0,0,0],
                        }),
                    );
                    gpu.sky_clouds.update(&gpu.queue, vp, inv_vp, self.sim_time);
                    gpu.grass.update_uniforms(&gpu.queue, vp, self.world.wind_dir, self.world.wind_speed, self.sim_time);
                    gpu.trees.update_uniforms(&gpu.queue, vp, self.world.wind_dir, self.world.wind_speed, self.sim_time);
                    gpu.world_grid.update_render_uniforms(&gpu.queue, vp, self.sim_time, self.world.wind_dir, self.world.wind_speed);
                    gpu.swarm.update_render_uniforms(&gpu.queue, vp, eye_pos, self.sim_time);
                    let tower_count = self.tower_upload_scratch.len() as u32;
                    gpu.combat.update_render_uniforms(&gpu.queue, vp, self.sim_time, tower_count);
                    let mut ripple_arr: Vec<[f32; 4]> = Vec::with_capacity(4);
                    for sr in &self.vfx.screen_ripples {
                        if ripple_arr.len() >= 4 {
                            break;
                        }
                        if let Some([sx, sy]) = project_to_screen(vp, sr.x, sr.y, sr.z, win_w, win_h) {
                            let prog = 1.0 - (sr.life / sr.max_life).clamp(0.0, 1.0);
                            ripple_arr.push([
                                (sx / win_w.max(1.0)).clamp(0.0, 1.0),
                                (sy / win_h.max(1.0)).clamp(0.0, 1.0),
                                0.04 + prog * 0.24,
                                sr.strength * (1.0 - prog),
                            ]);
                        }
                    }
                    let mut portals = [[0.0; 4]; 8];
                    let mut depths=[[0.0;4];2];
                    for (i,relay) in self.towers.towers.iter().filter(|t| t.spec.is_relay).take(4).enumerate() {
                        let a = render::diorama::relay_mouth(&self.world,relay,self.sim_time);
                        for (j,[x,y,z]) in [a,[relay.wx,relay.wy+1.87,relay.wz]].into_iter().enumerate() {
                            if let (Some([sx,sy]),Some([_,top])) = (
                                project_to_screen(vp,x,y,z,win_w,win_h),
                                project_to_screen(vp,x,y+0.86,z,win_w,win_h)) {
                                let clip=|k:usize| vp[0][k]*x+vp[1][k]*y+vp[2][k]*z+vp[3][k];
                                let id=2*i+j;
                                depths[id/4][id%4]=clip(2)/clip(3)-0.04/clip(3).powi(2);
                                portals[i*2+j]=[sx/win_w,sy/win_h,(sy-top).abs()/win_h,self.sim_time];
                            }
                        }
                    }
                    gpu.postfx.update_ripples(&gpu.queue, &ripple_arr,portals,depths);
                    if run_compute {
                        gpu.queue.write_buffer(&gpu.world_grid.ledger_buf, 4, bytemuck::bytes_of(&gpu.swarm.spawn_cursor));
                        gpu.world_grid.update_sim_params(
                            &gpu.queue,
                            &SimParams {
                                dt: active_sim_dt,
                                time: self.sim_time,
                                wind_dir_x: self.world.wind_dir[0],
                                wind_dir_z: self.world.wind_dir[1],
                                wind_speed: self.world.wind_speed,
                                heart_x: self.world.heart_x,
                                heart_z: self.world.heart_z,
                                grid_dim: GRID_DIM,
                                grid_origin: GRID_ORIGIN,
                                hash_dim: HASH_DIM,
                                max_books: MAX_GPU_BOOKS,
                                tower_count,
                                max_projectiles: MAX_GPU_PROJECTILES,
                                max_pages: MAX_GPU_PAGES,
                                frame_seed: self.frame_idx,
                                active_combat: if active_sim_dt > 0.0 && (self.waves.active || self.alive_books > 0) { 1 } else { 0 },
                            },
                        );
                    }

                    let filtered_draft_slots: Vec<FrontierSlot> = if self.pending_tile.is_none() {
                        if self.hovered_draft_idx == Some(3) && self.gap_choice.is_some() {
                            self.world.get_gap_slots()
                        } else if let (Some(choices), Some(hidx)) = (self.draft_choices, self.hovered_draft_idx) {
                            let tpl = chunk_template(choices[hidx].template_idx);
                            self.frontier_slots
                                .iter()
                                .copied()
                                .filter(|s| !self.world.get_valid_rotations(s, tpl).is_empty())
                                .collect()
                        } else {
                            Vec::new()
                        }
                    } else {
                        Vec::new()
                    };
                    let pending_preview = if let Some(choice) = self.pending_tile {
                        Some(PendingTilePreview {
                            choice: Some(choice),
                            rot_offset: self.tile_rot_offset,
                            slots: &self.frontier_slots,
                            hovered_slot: self.hovered_slot,
                        })
                    } else if self.draft_choices.is_some() && !self.frontier_slots.is_empty() {
                        let slots_ref = if !filtered_draft_slots.is_empty() {
                            &filtered_draft_slots[..]
                        } else {
                            &self.frontier_slots[..]
                        };
                        Some(PendingTilePreview {
                            choice: None,
                            rot_offset: 0,
                            slots: slots_ref,
                            hovered_slot: None,
                        })
                    } else {
                        None
                    };

                    gather_dynamic_instances(
                        &self.world,
                        &self.towers.towers,
                        &self.stories,
                        self.pages as f32 / self.world.great_book.max_pages.max(1) as f32,
                        &self.vfx,
                        self.sim_time,
                        hover_build,
                        self.selected_tower_idx,
                        self.preview_range,
                        pending_preview,
                        &mut self.dyn_instances,
                        MAX_BOX_INSTANCES,
                    );
                    let box_count = self.dyn_instances.boxes.len().min(MAX_BOX_INSTANCES) as u32;
                    let cyl_count = self.dyn_instances.cyls.len().min(MAX_BOX_INSTANCES / 4) as u32;
                    let cone_count = self.dyn_instances.cones.len().min(MAX_BOX_INSTANCES / 8) as u32;
                    let sph_count = self.dyn_instances.spheres.len().min(MAX_BOX_INSTANCES / 4) as u32;
                    let ring_count = self.dyn_instances.rings.len().min(128) as u32;
                    if box_count > 0 {
                        gpu.queue.write_buffer(&gpu.dyn_box_buf, 0, bytemuck::cast_slice(&self.dyn_instances.boxes[..box_count as usize]));
                    }
                    if cyl_count > 0 {
                        gpu.queue.write_buffer(&gpu.dyn_cyl_buf, 0, bytemuck::cast_slice(&self.dyn_instances.cyls[..cyl_count as usize]));
                    }
                    if cone_count > 0 {
                        gpu.queue.write_buffer(&gpu.dyn_cone_buf, 0, bytemuck::cast_slice(&self.dyn_instances.cones[..cone_count as usize]));
                    }
                    if sph_count > 0 {
                        gpu.queue.write_buffer(&gpu.dyn_sph_buf, 0, bytemuck::cast_slice(&self.dyn_instances.spheres[..sph_count as usize]));
                    }
                    if ring_count > 0 {
                        gpu.queue.write_buffer(&gpu.dyn_ring_buf, 0, bytemuck::cast_slice(&self.dyn_instances.rings[..ring_count as usize]));
                    }

                    gpu.towers_2d.update(
                        &gpu.queue,
                        &self.world,
                        &self.towers.towers,
                        self.selected_tower_idx,
                        vp,
                        eye_pos,
                        self.sim_time,
                    );
                    gpu.shadow_map.update(&gpu.queue, shaken_target, 52.0);
                    let paint_jobs = self.egui_ctx.tessellate(full_output.shapes, full_output.pixels_per_point);
                    let screen_desc = ScreenDescriptor {
                        size_in_pixels: [gpu.config.width, gpu.config.height],
                        pixels_per_point: full_output.pixels_per_point,
                    };
                    for (id, delta) in &full_output.textures_delta.set {
                        gpu.egui_renderer.update_texture(&gpu.device, &gpu.queue, *id, delta);
                    }

                    if let Ok(frame) = gpu.surface.get_current_texture() {
                        let view = frame.texture.create_view(&Default::default());
                        let mut enc = gpu.device.create_command_encoder(&Default::default());
                        gpu.egui_renderer.update_buffers(&gpu.device, &gpu.queue, &mut enc, &paint_jobs, &screen_desc);

                        // Pass 0: GPU-Compute Simulation Pass
                        if run_compute {
                            {
                                let mut cp = enc.begin_compute_pass(&wgpu::ComputePassDescriptor {
                                    label: Some("gpu_sim_pass"),
                                    timestamp_writes: None,
                                });
                                gpu.world_grid.dispatch_compute(&mut cp);
                                gpu.swarm.dispatch_hash(&mut cp);
                                gpu.combat.dispatch_compute(&mut cp, tower_count);
                                gpu.swarm.dispatch_step(&mut cp);
                            }
                            gpu.world_grid.compact_for_draw(&mut enc);
                            gpu.combat.copy_telemetry_to_staging(&mut enc);
                        }

                        // Pass 0.5: Directional Sun Shadow Map Pass
                        {
                            let mut srp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                                label: Some("shadow_pass"),
                                color_attachments: &[],
                                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                                    view: &gpu.shadow_map.depth_view,
                                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                                    stencil_ops: None,
                                }),
                                ..Default::default()
                            });
                            if gpu.terrain_vert_count > 0 {
                                srp.set_pipeline(&gpu.shadow_map.terrain_pipeline);
                                srp.set_bind_group(0, &gpu.shadow_map.pass_bg, &[]);
                                srp.set_vertex_buffer(0, gpu.terrain_vbuf.slice(..));
                                srp.draw(0..gpu.terrain_vert_count, 0..1);
                            }
                            srp.set_pipeline(&gpu.shadow_map.diorama_pipeline);
                            srp.set_bind_group(0, &gpu.shadow_map.pass_bg, &[]);
                            if gpu.static_decor_box_count > 0 {
                                srp.set_vertex_buffer(0, gpu.cube_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.static_decor_box_buf.slice(..));
                                srp.draw(0..CUBE_VERTS.len() as u32, 0..gpu.static_decor_box_count);
                            }
                            if gpu.static_decor_cyl_count > 0 {
                                srp.set_vertex_buffer(0, gpu.cyl_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.static_decor_cyl_buf.slice(..));
                                srp.draw(0..gpu.cyl_vert_count, 0..gpu.static_decor_cyl_count);
                            }
                            if gpu.static_decor_sph_count > 0 {
                                srp.set_vertex_buffer(0, gpu.sphere_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.static_decor_sph_buf.slice(..));
                                srp.draw(0..gpu.sphere_vert_count, 0..gpu.static_decor_sph_count);
                            }
                            if gpu.static_decor_rock_count > 0 {
                                srp.set_vertex_buffer(0, gpu.rock_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.static_decor_rock_buf.slice(..));
                                srp.draw(0..gpu.rock_vert_count, 0..gpu.static_decor_rock_count);
                            }
                            if box_count > 0 {
                                srp.set_vertex_buffer(0, gpu.cube_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.dyn_box_buf.slice(..));
                                srp.draw(0..CUBE_VERTS.len() as u32, 0..box_count);
                            }
                            if cyl_count > 0 {
                                srp.set_vertex_buffer(0, gpu.cyl_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.dyn_cyl_buf.slice(..));
                                srp.draw(0..gpu.cyl_vert_count, 0..cyl_count);
                            }
                            if cone_count > 0 {
                                srp.set_vertex_buffer(0, gpu.cone_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.dyn_cone_buf.slice(..));
                                srp.draw(0..gpu.cone_vert_count, 0..cone_count);
                            }
                            if sph_count > 0 {
                                srp.set_vertex_buffer(0, gpu.sphere_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.dyn_sph_buf.slice(..));
                                srp.draw(0..gpu.sphere_vert_count, 0..sph_count);
                            }
                            if ring_count > 0 {
                                srp.set_vertex_buffer(0, gpu.ring_vbuf.slice(..));
                                srp.set_vertex_buffer(1, gpu.dyn_ring_buf.slice(..));
                                srp.draw(0..gpu.ring_vert_count, 0..ring_count);
                            }
                            if gpu.towers_2d.count() > 0 {
                                srp.set_pipeline(&gpu.shadow_map.towers_pipeline);
                                srp.set_bind_group(0, &gpu.shadow_map.pass_bg, &[]);
                                srp.set_bind_group(1, gpu.towers_2d.bind_group(), &[]);
                                srp.set_vertex_buffer(0, gpu.towers_2d.vertex_buf().slice(..));
                                srp.draw(0..6, 0..gpu.towers_2d.count());
                            }
                            srp.set_pipeline(&gpu.shadow_map.books_pipeline);
                            srp.set_bind_group(0, &gpu.shadow_map.pass_bg, &[]);
                            srp.set_bind_group(1, gpu.swarm.render_bg(), &[]);
                            srp.set_vertex_buffer(0, gpu.swarm.vertex_buf().slice(..));
                            srp.draw_indirect(gpu.swarm.draw_indirect_buf(), 0);
                        }

                        // Pass 1: 3D Scene -> Offscreen Post-FX Target
                        {
                            let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                                label: Some("scene_pass"),
                                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                                    view: &gpu.postfx.color_view,
                                    resolve_target: None,
                                    ops: wgpu::Operations {
                                        load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.16, g: 0.24, b: 0.36, a: 1.0 }),
                                        store: wgpu::StoreOp::Store,
                                    },
                                })],
                                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                                    view: &gpu.postfx.depth_view,
                                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                                    stencil_ops: None,
                                }),
                                ..Default::default()
                            });
                            gpu.sky_clouds.draw(&mut rp);

                            if gpu.terrain_vert_count > 0 {
                                rp.set_pipeline(&gpu.terrain_pipeline);
                                rp.set_bind_group(0, &gpu.bind_group, &[]);
                                rp.set_bind_group(1, &gpu.shadow_map.recv_bg, &[]);
                                rp.set_vertex_buffer(0, gpu.terrain_vbuf.slice(..));
                                rp.draw(0..gpu.terrain_vert_count, 0..1);
                            }

                            if gpu.postfx.preset != render::postfx::VisualPreset::Manuscript {
                                gpu.trees.draw(&mut rp);
                            }

                            rp.set_pipeline(&gpu.box_pipeline);
                            rp.set_bind_group(0, &gpu.bind_group, &[]);
                            rp.set_bind_group(1, &gpu.shadow_map.recv_bg, &[]);
                            if gpu.static_decor_box_count > 0 {
                                rp.set_vertex_buffer(0, gpu.cube_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.static_decor_box_buf.slice(..));
                                rp.draw(0..CUBE_VERTS.len() as u32, 0..gpu.static_decor_box_count);
                            }
                            if gpu.static_decor_cyl_count > 0 {
                                rp.set_vertex_buffer(0, gpu.cyl_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.static_decor_cyl_buf.slice(..));
                                rp.draw(0..gpu.cyl_vert_count, 0..gpu.static_decor_cyl_count);
                            }
                            if gpu.static_decor_sph_count > 0 {
                                rp.set_vertex_buffer(0, gpu.sphere_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.static_decor_sph_buf.slice(..));
                                rp.draw(0..gpu.sphere_vert_count, 0..gpu.static_decor_sph_count);
                            }
                            if gpu.static_decor_rock_count > 0 {
                                rp.set_vertex_buffer(0, gpu.rock_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.static_decor_rock_buf.slice(..));
                                rp.draw(0..gpu.rock_vert_count, 0..gpu.static_decor_rock_count);
                            }
                            if box_count > 0 {
                                rp.set_vertex_buffer(0, gpu.cube_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.dyn_box_buf.slice(..));
                                rp.draw(0..CUBE_VERTS.len() as u32, 0..box_count);
                            }
                            if cyl_count > 0 {
                                rp.set_vertex_buffer(0, gpu.cyl_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.dyn_cyl_buf.slice(..));
                                rp.draw(0..gpu.cyl_vert_count, 0..cyl_count);
                            }
                            if cone_count > 0 {
                                rp.set_vertex_buffer(0, gpu.cone_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.dyn_cone_buf.slice(..));
                                rp.draw(0..gpu.cone_vert_count, 0..cone_count);
                            }
                            if sph_count > 0 {
                                rp.set_vertex_buffer(0, gpu.sphere_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.dyn_sph_buf.slice(..));
                                rp.draw(0..gpu.sphere_vert_count, 0..sph_count);
                            }
                            if ring_count > 0 {
                                rp.set_vertex_buffer(0, gpu.ring_vbuf.slice(..));
                                rp.set_vertex_buffer(1, gpu.dyn_ring_buf.slice(..));
                                rp.draw(0..gpu.ring_vert_count, 0..ring_count);
                            }

                            // Pure GPU-driven swarm, projectiles, shallow water, waterfalls & pages
                            gpu.swarm.draw(&mut rp);
                            gpu.towers_2d.draw(&mut rp);
                            gpu.combat.draw(&mut rp);
                            gpu.world_grid.draw(&mut rp);
                        }

                        // Pass 2: Post-FX Quad + egui HUD -> Swapchain
                        {
                            let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                                label: Some("post_ui_pass"),
                                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                                    view: &view,
                                    resolve_target: None,
                                    ops: wgpu::Operations { load: wgpu::LoadOp::Load, store: wgpu::StoreOp::Store },
                                })],
                                depth_stencil_attachment: None,
                                ..Default::default()
                            });
                            gpu.postfx.draw(&mut rp);
                            let mut rp_static = rp.forget_lifetime();
                            gpu.egui_renderer.render(&mut rp_static, &paint_jobs, &screen_desc);
                        }

                        gpu.queue.submit(std::iter::once(enc.finish()));

                        if self.screenshot_path.is_some() {
                            if self.screenshot_warmup > 0 {
                                self.screenshot_warmup -= 1;
                                frame.present();
                            } else if let Some(path) = self.screenshot_path.take() {
                                save_frame_screenshot(&gpu.device, &gpu.queue, &gpu.config, &frame.texture, &path);
                                frame.present();
                                event_loop.exit();
                            }
                        } else {
                            frame.present();
                        }
                        for id in &full_output.textures_delta.free {
                            gpu.egui_renderer.free_texture(id);
                        }
                    }
                    win.request_redraw();
                }
            }
            _ => {}
        }
    }
}

fn save_frame_screenshot(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    config: &wgpu::SurfaceConfiguration,
    src_tex: &wgpu::Texture,
    path: &str,
) {
    let w = config.width;
    let h = config.height;
    let bytes_per_row = ((w * 4 + 255) / 256) * 256;
    let buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("screenshot_readback"),
        size: (bytes_per_row * h) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut enc = device.create_command_encoder(&Default::default());
    enc.copy_texture_to_buffer(
        wgpu::ImageCopyTexture {
            texture: src_tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::ImageCopyBuffer {
            buffer: &buf,
            layout: wgpu::ImageDataLayout {
                offset: 0,
                bytes_per_row: Some(bytes_per_row),
                rows_per_image: Some(h),
            },
        },
        wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
    );
    queue.submit(std::iter::once(enc.finish()));
    let slice = buf.slice(..);
    slice.map_async(wgpu::MapMode::Read, |_| {});
    device.poll(wgpu::Maintain::Wait);
    let data = slice.get_mapped_range();
    let is_bgra = matches!(
        config.format,
        wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb
    );
    let mut rgba = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        let src_row = &data[(y * bytes_per_row) as usize..(y * bytes_per_row + w * 4) as usize];
        let dst_row = &mut rgba[(y * w * 4) as usize..((y + 1) * w * 4) as usize];
        if is_bgra {
            for x in 0..w as usize {
                dst_row[x * 4] = src_row[x * 4 + 2];
                dst_row[x * 4 + 1] = src_row[x * 4 + 1];
                dst_row[x * 4 + 2] = src_row[x * 4];
                dst_row[x * 4 + 3] = 255;
            }
        } else {
            dst_row.copy_from_slice(src_row);
        }
    }
    drop(data);
    buf.unmap();
    image::save_buffer(path, &rgba, w, h, image::ColorType::Rgba8).expect("save screenshot");
    println!("Saved screenshot to {}", path);
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let screenshot_path = args.windows(2).find(|w| w[0] == "--screenshot").map(|w| w[1].clone());
    let event_loop = EventLoop::new().expect("event loop");
    event_loop.set_control_flow(ControlFlow::Poll);
    let mut app = App::new(screenshot_path);
    // Reproducible populated scene for checking shaders and the inspector without playing a wave.
    app.benchmark=args.iter().any(|a|a=="--bench-swarm");
    if app.benchmark || args.iter().any(|arg| arg == "--showcase") {
        app.showcase_effects = !app.benchmark && args.iter().any(|a|a=="--effects");
        app.show_onboarding = false;
        app.world.great_book.tier = 2;
        app.pages = app.world.great_book.max_pages / 2;
        app.dist = 42.0;
        app.gold = 500;
        let mut sites: Vec<_> = app
            .world
            .cells
            .keys()
            .copied()
            .filter(|&(x, z)| app.world.can_build_at_cell(x, z))
            .collect();
        for (i, kind) in TOWER_ORDER.into_iter().enumerate() {
            let a = i as f32 * 2.39996;
            let tx = app.world.heart_x + 8.0 * a.cos();
            let tz = app.world.heart_z + 8.0 * a.sin();
            sites.sort_by_key(|&(x, z)| {
                let (wx, wz) = World::cell_to_world(x, z);
                (((wx - tx).hypot(wz - tz) * 100.0) as i32, x, z)
            });
            if let Some(&(x, z)) = sites.first() {
                if args.iter().any(|a|a=="--blank" || a=="--manuscript"){
                    use StoryArchId::*;
                    app.towers.foundation(&mut app.world,x,z);
                    if i!=0 || args.iter().any(|a|a=="--manuscript"){
                        let id=[LeadBookmark,MonolithVerse,AbyssalMargin,DelugePsalm,FeverishScribe,StickyAppendix,TwinFootnote][i];
                        let v=first_verse(id,app.towers.towers[i].biome);
                        app.towers.inscribe_story(&app.world,i,0,v);
                    }
                }else{
                    app.towers.place_tower(&mut app.world, kind, x, z, None);
                }
                sites.retain(|&(a, b)| (a - x).abs() + (b - z).abs() > 1);
            }
        }
        if app.benchmark && args.iter().any(|a| a == "--siege") {
            // Repeatable late-wave workload with many simultaneous thread traces.
            app.waves.wave = 8;
            app.world.great_book.tier = 8;
            app.world.great_book.max_pages = 80;
            app.pages = 80;
            app.dist = 63.0;
            sites.sort_by_key(|&(x,z)| {
                let (wx,wz) = World::cell_to_world(x,z);
                (((wx-app.world.heart_x).hypot(wz-app.world.heart_z)*100.0) as i32,x,z)
            });
            for (i, &(x,z)) in sites.iter().take(24).enumerate() {
                let kind = match i % 6 {
                    0 => TowerTypeId::Relay,
                    1 => TowerTypeId::Catalog,
                    _ => TowerTypeId::Press,
                };
                app.towers.place_tower(&mut app.world,kind,x,z,None);
            }
            println!("Siege benchmark with {} towers", app.towers.towers.len());
        }
        app.towers.step_animations(1.0);
        app.selected_tower_idx = Some(2);
        if args.iter().any(|a|a=="--blank" || a=="--manuscript"){
            app.selected_tower_idx=Some(0);
            app.active_story_slot=Some(0);
            if args.iter().any(|a|a=="--manuscript"){
                app.active_story_slot=Some(2);
                let id=app.towers.towers[1..].iter().filter(|t|t.story_slots[0].is_some())
                    .min_by_key(|t|((t.wx-app.towers.towers[0].wx).hypot(t.wz-app.towers.towers[0].wz)*10.)as i32)
                    .unwrap().story_slots[0].unwrap().arch_id;
                let v=roll_verse(&mut app.next_story_uid,&mut app.rng,id);
                app.towers.inscribe_story(&app.world,0,1,v);
                for id in ALL_ARCHETYPES{app.stories.push(roll_verse(&mut app.next_story_uid,&mut app.rng,id));}
            }
        }
        if args.iter().any(|a|a=="--compose") {
            app.selected_tower_idx=Some(0);
            app.active_story_slot=Some(0);
            for _ in 0..10 {app.stories.push(generate_story_fragment(&mut app.next_story_uid,&mut app.rng,None));}
        }
        if args.iter().any(|a|a=="--forge"){
            use StoryArchId::*;
            for (idx,parts) in [(0,[DelugePsalm,StickyAppendix,SwellingEmber]),(1,[MonolithVerse,FeverishScribe,AbyssalMargin]),(3,[DelugePsalm,StickyAppendix,SwellingEmber])]{
                for (socket,id) in parts.into_iter().enumerate(){
                    let v=roll_verse(&mut app.next_story_uid,&mut app.rng,id);
                    app.towers.inscribe_story(&app.world,idx,socket,v);
                }
                let t=&app.towers.towers[idx];
                app.ink_field.spill(&app.world,t.wx,t.wz,120);
            }
            for x in -30..30 {
                let z=app.world.heart_z+6.;
                let wx=x as f32+0.5;
                if app.world.is_point_on_island(wx,z) && !app.world.is_point_on_island(wx+1.,z){
                    app.ink_field.spill(&app.world,wx,z,600);
                    break;
                }
            }
            for _ in 0..12 {app.ink_field.step(0.2,&app.world,&mut app.towers,true);}
            app.selected_tower_idx=Some(0);
            app.active_story_slot=Some(3);
            app.stories.clear();
            for id in [AbyssalMargin,FeverishScribe,LeadBookmark]{
                app.stories.push(roll_verse(&mut app.next_story_uid,&mut app.rng,id));
            }
        }
        app.trigger_start_wave();
        app.screenshot_warmup = 42;
    }
    event_loop.run_app(&mut app).expect("run app");
}
