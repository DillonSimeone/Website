//! Standalone Live Dev Room Workbench (`devRoom.bat` -> `cargo run --release --bin dev_room`).
//! Full live stage with target dummy books, page piles, Press red-string needle harvesting,
//! flying bookmarks / ink droplets / glue paintbrushes / Great Book couriers, and WGSL/atlas hot-reload.

use std::path::Path;
use babel_gpu::gpu::types::PressNeedleState;
use babel_gpu::render::diorama::{
    build_oct_cylinder_verts, build_ring_verts, build_static_decor, hex_rgba,
    push_great_book_spire, push_styled_inst, BoxInstance, CubeVertex, SceneBuckets, CUBE_VERTS,
    DIORAMA_SHADER,
};
use babel_gpu::render::shadows::ShadowMap;
use babel_gpu::render::terrain_mesh::{build_world_terrain_mesh, TerrainVertex, TERRAIN_SHADER};
use babel_gpu::sim::rng::Mulberry32;
use babel_gpu::sim::world::{BiomeId, World, CHUNK_TEMPLATES};
use std::sync::Arc;
use std::time::{Instant, SystemTime};

use bytemuck::{Pod, Zeroable};
use egui_wgpu::ScreenDescriptor;
use wgpu::util::DeviceExt;
use winit::application::ApplicationHandler;
use winit::event::{ElementState, KeyEvent, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Window, WindowId};

const MAX_DEV_BOOKS: usize = 8;
const MAX_DEV_PROJS: usize = 64;
const MAX_DEV_PAGES: usize = 64;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct QuadVert {
    uv: [f32; 2],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct RenderUniforms {
    view_proj: [[f32; 4]; 4],
    cam_pos: [f32; 4],
    time_pad: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct TerrainUniforms {
    view_proj: [[f32; 4]; 4],
    time_pad: [f32; 4],
    cam_pos: [f32; 4],
    rise_chunks: [[f32; 4]; 4],
    stains: [[f32;4];256],
    counts:[u32;4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct ProjUniforms {
    view_proj: [[f32; 4]; 4],
    time_pad: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct Tower2DInstance {
    pos_scale: [f32; 4],
    anim: [f32; 4],
    info: [u32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct GpuTower {
    pos_range: [f32; 4],
    stats: [f32; 4],
    ammo_aim: [f32; 4],
    flags: [u32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct GpuBook {
    pos_yaw: [f32; 4],
    vel_phase: [f32; 4],
    scale_mass: [f32; 4],
    rot_status: [f32; 4],
    wet_flash_hp: [f32; 4],
    color_flags: [u32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct GpuProjectile {
    pos_life: [f32; 4],
    vel_dmg: [f32; 4],
    proj_meta: [u32; 4], // kind (0=dead,1=dart,2=water,3=glue), trg, sflags, state
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct GpuPage {
    pos_scale: [f32; 4],
    vel_life: [f32; 4],
    rot_meta: [f32; 4],
}

#[derive(Copy, Clone, PartialEq, Eq)]
enum Subject {
    GreatBook,
    Bookmark,
    Bookshelf,
    Press,
    Inkwell,
    Lamp,
    Glue,
    Relay,
    MonsterBook,
}

impl Subject {
    const ALL: &'static [Subject] = &[
        Subject::GreatBook,
        Subject::Bookmark,
        Subject::Bookshelf,
        Subject::Press,
        Subject::Inkwell,
        Subject::Lamp,
        Subject::Glue,
        Subject::Relay,
        Subject::MonsterBook,
    ];
    fn label(self) -> &'static str {
        match self {
            Subject::GreatBook => "Great Book Tower",
            Subject::Bookmark => "Bookmark Tower",
            Subject::Bookshelf => "Bookshelf Tower",
            Subject::Press => "Bookbinder Press",
            Subject::Inkwell => "Inkwell Siphon",
            Subject::Lamp => "Reading Lamp",
            Subject::Glue => "Glue Vat",
            Subject::Relay => "Story Relay",
            Subject::MonsterBook => "Monster Book",
        }
    }
    fn tower_kind(self) -> u32 {
        match self {
            Subject::Bookmark => 0,
            Subject::Bookshelf => 1,
            Subject::Press => 2,
            Subject::Inkwell => 3,
            Subject::Lamp => 4,
            Subject::Glue => 5,
            Subject::Relay => 6,
            Subject::GreatBook => 7,
            Subject::MonsterBook => 0,
        }
    }
}

fn build_vp(target: [f32; 3], yaw: f32, pitch: f32, dist: f32, aspect: f32) -> ([[f32; 4]; 4], [f32; 4]) {
    let ex = target[0] + yaw.sin() * pitch.cos() * dist;
    let ey = target[1] + pitch.sin() * dist;
    let ez = target[2] + yaw.cos() * pitch.cos() * dist;
    let norm = |a: [f32; 3]| -> [f32; 3] {
        let l = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt().max(1e-6);
        [a[0] / l, a[1] / l, a[2] / l]
    };
    let cross = |a: [f32; 3], b: [f32; 3]| -> [f32; 3] {
        [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    };
    let dot = |a: [f32; 3], b: [f32; 3]| -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] };
    let f = norm([target[0] - ex, target[1] - ey, target[2] - ez]);
    let s = norm(cross(f, [0.0, 1.0, 0.0]));
    let u = cross(s, f);
    let eye = [ex, ey, ez];
    let view = [
        [s[0], u[0], -f[0], 0.0],
        [s[1], u[1], -f[1], 0.0],
        [s[2], u[2], -f[2], 0.0],
        [-dot(s, eye), -dot(u, eye), dot(f, eye), 1.0],
    ];
    let fov = 42.0_f32.to_radians();
    let t = (fov * 0.5).tan();
    let (near, far) = (0.2_f32, 200.0_f32);
    let proj = [
        [1.0 / (aspect * t), 0.0, 0.0, 0.0],
        [0.0, 1.0 / t, 0.0, 0.0],
        [0.0, 0.0, far / (near - far), -1.0],
        [0.0, 0.0, (far * near) / (near - far), 0.0],
    ];
    let mut vp = [[0.0; 4]; 4];
    for c in 0..4 {
        for r in 0..4 {
            vp[c][r] = (0..4).map(|k| proj[k][r] * view[c][k]).sum();
        }
    }
    (vp, [ex, ey, ez, 1.0])
}

fn load_tex_2d(device: &wgpu::Device, queue: &wgpu::Queue, path: &str) -> Result<(wgpu::Texture, wgpu::TextureView), String> {
    let bytes = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    let img = image::load_from_memory(&bytes).map_err(|e| format!("{path}: {e}"))?.to_rgba8();
    let (w, h) = img.dimensions();
    let tex = device.create_texture_with_data(
        queue,
        &wgpu::TextureDescriptor {
            label: Some(path),
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        },
        wgpu::util::TextureDataOrder::LayerMajor,
        &img,
    );
    let view = tex.create_view(&Default::default());
    Ok((tex, view))
}

fn load_array_tex(device: &wgpu::Device, queue: &wgpu::Queue, path: &str, layers: u32) -> Result<(wgpu::Texture, wgpu::TextureView), String> {
    let bytes = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    let img = image::load_from_memory(&bytes).map_err(|e| format!("{path}: {e}"))?.to_rgba8();
    let (w, h) = img.dimensions();
    let lh = h / layers.max(1);
    let tex = device.create_texture_with_data(
        queue,
        &wgpu::TextureDescriptor {
            label: Some(path),
            size: wgpu::Extent3d { width: w, height: lh, depth_or_array_layers: layers },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        },
        wgpu::util::TextureDataOrder::LayerMajor,
        &img,
    );
    let view = tex.create_view(&wgpu::TextureViewDescriptor {
        dimension: Some(wgpu::TextureViewDimension::D2Array),
        ..Default::default()
    });
    Ok((tex, view))
}

fn make_depth(device: &wgpu::Device, w: u32, h: u32) -> wgpu::TextureView {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dev_depth"),
        size: wgpu::Extent3d { width: w.max(1), height: h.max(1), depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth24Plus,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    tex.create_view(&Default::default())
}

fn build_quad_pipe(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    bgl: &wgpu::BindGroupLayout,
    wgsl: &str,
    label: &str,
    has_vbuf: bool,
) -> Result<wgpu::RenderPipeline, String> {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source: wgpu::ShaderSource::Wgsl(wgsl.into()),
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some(label),
        bind_group_layouts: &[bgl],
        push_constant_ranges: &[],
    });
    let vbuf_layout = [wgpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<QuadVert>() as u64,
        step_mode: wgpu::VertexStepMode::Vertex,
        attributes: &wgpu::vertex_attr_array![0 => Float32x2],
    }];
    Ok(device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(label),
        layout: Some(&pl),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            buffers: if has_vbuf { &vbuf_layout } else { &[] },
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
        primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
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
    }))
}

struct DevGpu {
    surface: wgpu::Surface<'static>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    config: wgpu::SurfaceConfiguration,
    depth_view: wgpu::TextureView,
    egui_renderer: egui_wgpu::Renderer,

    vbuf: wgpu::Buffer,
    ubuf: wgpu::Buffer,
    proj_ubuf: wgpu::Buffer,
    t_inst_buf: wgpu::Buffer,
    t_gpu_buf: wgpu::Buffer,
    b_buf: wgpu::Buffer,
    b_alive_buf: wgpu::Buffer,
    proj_buf: wgpu::Buffer,
    pages_buf: wgpu::Buffer,
    needles_state_buf: wgpu::Buffer,

    t_bgl: wgpu::BindGroupLayout,
    b_bgl: wgpu::BindGroupLayout,
    proj_bgl: wgpu::BindGroupLayout,
    pages_bgl: wgpu::BindGroupLayout,
    needles_bgl: wgpu::BindGroupLayout,

    t_bg: wgpu::BindGroup,
    b_bg: wgpu::BindGroup,
    proj_bg: wgpu::BindGroup,
    pages_bg: wgpu::BindGroup,
    needles_bg: wgpu::BindGroup,

    t_pipe: wgpu::RenderPipeline,
    b_pipe: wgpu::RenderPipeline,
    proj_pipe: wgpu::RenderPipeline,
    pages_pipe: wgpu::RenderPipeline,
    needles_pipe: wgpu::RenderPipeline,

    _t_tex: wgpu::Texture,
    _b_tex: wgpu::Texture,
    _sym_tex: wgpu::Texture,
    _uv_tex: wgpu::Texture,
    sampler: wgpu::Sampler,

    shadow_map: ShadowMap,
    terrain_ubuf: wgpu::Buffer,
    terrain_bg: wgpu::BindGroup,
    terrain_pipe: wgpu::RenderPipeline,
    terrain_vbuf: wgpu::Buffer,
    terrain_vert_count: u32,

    diorama_pipe: wgpu::RenderPipeline,
    cube_vbuf: wgpu::Buffer,
    cyl_vbuf: wgpu::Buffer,
    cyl_vert_count: u32,
    ring_vbuf: wgpu::Buffer,
    ring_vert_count: u32,
    diorama_inst_buf: wgpu::Buffer,
}

struct DevDummy {
    x: f32,
    y: f32,
    z: f32,
    vx: f32,
    vz: f32,
    species: u32,
    stuck: u32,
    eaten: u32,
    hit_flash: f32,
    glue_timer: f32,
    wet_timer: f32,
}

struct DevProj {
    kind: u32,
    x: f32,
    y: f32,
    z: f32,
    vx: f32,
    vy: f32,
    vz: f32,
    life: f32,
    trg_idx: usize,
    returning: bool,
}

struct DevPage {
    x: f32,
    y: f32,
    z: f32,
    vx: f32,
    vy: f32,
    vz: f32,
    reeling: bool,
    alive: bool,
}

struct DevApp {
    window: Option<Arc<Window>>,
    gpu: Option<DevGpu>,
    egui_ctx: egui::Context,
    egui_state: Option<egui_winit::State>,

    subject: Subject,
    yaw: f32,
    pitch: f32,
    dist: f32,
    auto_orbit: bool,
    dragging: bool,
    last_cursor: Option<(f64, f64)>,

    sim_time: f32,
    last_frame: Instant,
    great_tier: u32,
    rise_anim: f32,
    cooldown: f32,
    heat_override: bool,
    selected: bool,
    show_dummies: bool,

    dummies: Vec<DevDummy>,
    projs: Vec<DevProj>,
    pages: Vec<DevPage>,
    press_needle: Option<[f32; 4]>, // x, y, z, returning (0 or 1)
    press_stack: u32,
    press_sew_timer: f32,
    gb_rumble: f32,
    courier_prog: f32,
    courier_active: bool,
    blackhole_ring: f32,

    status_msg: String,
    last_watch: SystemTime,

    world: World,
    terrain_seed: u32,
    terrain_biome: BiomeId,
    terrain_dirty: bool,
    buckets: SceneBuckets,
}

impl DevApp {
    fn new() -> Self {
        let mut dummies = Vec::new();
        for i in 0..3 {
            let a = (i as f32 / 3.0) * std::f32::consts::TAU;
            dummies.push(DevDummy {
                x: 3.4 + a.cos() * 1.4,
                y: 0.45,
                z: a.sin() * 1.4,
                vx: 0.0,
                vz: 0.0,
                species: i as u32 % 6,
                stuck: 0,
                eaten: 0,
                hit_flash: 0.0,
                glue_timer: 0.0,
                wet_timer: 0.0,
            });
        }
        let terrain_seed = 42_u32;
        let terrain_biome = BiomeId::Plains;
        let world = Self::make_world(terrain_seed, terrain_biome);
        Self {
            window: None,
            gpu: None,
            egui_ctx: egui::Context::default(),
            egui_state: None,
            subject: Subject::Bookmark,
            yaw: 0.65,
            pitch: 0.52,
            dist: 18.0,
            auto_orbit: false,
            dragging: false,
            last_cursor: None,
            sim_time: 0.0,
            last_frame: Instant::now(),
            great_tier: 3,
            rise_anim: 0.0,
            cooldown: 0.0,
            heat_override: false,
            selected: false,
            show_dummies: true,
            dummies,
            projs: Vec::new(),
            pages: Vec::new(),
            press_needle: None,
            press_stack: 0,
            press_sew_timer: 0.0,
            gb_rumble: 0.0,
            courier_prog: 0.0,
            courier_active: false,
            blackhole_ring: 0.0,
            status_msg: "Ready (F5 = Hot Reload shaders & atlases)".into(),
            last_watch: SystemTime::UNIX_EPOCH,
            world,
            terrain_seed,
            terrain_biome,
            terrain_dirty: false,
            buckets: SceneBuckets::with_capacity(4096),
        }
    }

    fn make_world(seed: u32, biome: BiomeId) -> World {
        let mut rng = Mulberry32::new(seed);
        let mut world = World::new(seed, &mut rng);
        for cz in -1_i32..=1 {
            for cx in -1_i32..=1 {
                if (cx, cz) == (0, 0) {
                    continue;
                }
                let tmpl = &CHUNK_TEMPLATES[rng.range_usize(CHUNK_TEMPLATES.len())];
                let rot = rng.range_usize(4) as u8;
                let elev = (1 + rng.range_usize(3)) as u8;
                world.place_template_chunk(cx, cz, tmpl, rot, biome, elev, &mut rng);
            }
        }
        for ch in world.chunks.values_mut() {
            ch.biome = biome;
        }
        world
    }

    fn spawn_page_pile(&mut self) {
        for i in 0..20 {
            let a = (i as f32 / 20.0) * std::f32::consts::TAU + self.sim_time;
            let r = 2.6 + (i % 4) as f32 * 0.7;
            self.pages.push(DevPage {
                x: a.cos() * r,
                y: 0.15 + (i % 3) as f32 * 0.1,
                z: a.sin() * r,
                vx: a.cos() * 0.6,
                vy: 1.5,
                vz: a.sin() * 0.6,
                reeling: false,
                alive: true,
            });
        }
        if self.pages.len() > MAX_DEV_PAGES {
            let excess = self.pages.len() - MAX_DEV_PAGES;
            self.pages.drain(0..excess);
        }
        self.status_msg = format!("Spawned page pile ({} pages)", self.pages.len());
    }

    fn fire_action(&mut self) {
        self.cooldown = 1.0;
        match self.subject {
            Subject::Bookmark => {
                for (i, d) in self.dummies.iter().enumerate() {
                    self.projs.push(DevProj {
                        kind: 1,
                        x: 0.0,
                        y: 2.2,
                        z: 0.0,
                        vx: (d.x - 0.0) * 3.5,
                        vy: 0.0,
                        vz: (d.z - 0.0) * 3.5,
                        life: 1.8,
                        trg_idx: i,
                        returning: false,
                    });
                }
                self.status_msg = "Fired flying Bookmark volley".into();
            }
            Subject::Bookshelf => {
                self.blackhole_ring = 1.0;
                for d in &mut self.dummies {
                    let len = (d.x * d.x + d.z * d.z).sqrt().max(0.1);
                    d.vx += (d.x / len) * 9.0;
                    d.vz += (d.z / len) * 9.0;
                    d.hit_flash = 1.0;
                }
                self.status_msg = "Bookshelf pushed blackhole gravity wave".into();
            }
            Subject::Press => {
                if !self.show_dummies {
                    self.status_msg = "Press only harvests when books are on the field!".into();
                    return;
                }
                if !self.pages.is_empty() && self.press_needle.is_none() {
                    self.press_needle = Some([0.0, 1.6, 0.0, 0.0]);
                    self.press_stack = 0;
                    self.status_msg = "Press sent 1 needle thread to sew page stack".into();
                }
            }
            Subject::Inkwell => {
                for (i, d) in self.dummies.iter().enumerate() {
                    self.projs.push(DevProj {
                        kind: 2,
                        x: 0.0,
                        y: 1.7,
                        z: 0.0,
                        vx: d.x * 1.4,
                        vy: 4.5,
                        vz: d.z * 1.4,
                        life: 1.5,
                        trg_idx: i,
                        returning: false,
                    });
                }
                self.status_msg = "Inkwell quill flicked ink droplets".into();
            }
            Subject::Glue => {
                for i in 0..self.dummies.len() {
                    let already = self.projs.iter().any(|p| p.kind == 3 && !p.returning && p.trg_idx == i);
                    let active_brushes = self.projs.iter().filter(|p| p.kind == 3).count();
                    if !already && active_brushes < 3 {
                        self.projs.push(DevProj {
                            kind: 3, x: 0.0, y: 1.5, z: 0.0,
                            vx: 0.0, vy: 0.0, vz: 0.0,
                            life: 3.0, trg_idx: i, returning: false,
                        });
                    }
                }
                self.status_msg = "Dispatched Glue Paintbrushes (1 per book)".into();
            }
            Subject::GreatBook => {
                self.courier_active = true;
                self.courier_prog = 0.0;
                self.status_msg = "Dispatched Courier Book from Great Book shelf".into();
            }
            _ => {}
        }
    }

    fn hot_reload(&mut self) {
        let Some(gpu) = &mut self.gpu else { return };
        if let Ok((tex, view)) = load_array_tex(&gpu.device, &gpu.queue, "assets/atlas_towers.png", 9) {
            gpu.t_bg = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None, layout: &gpu.t_bgl,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: gpu.ubuf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 1, resource: gpu.t_inst_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: gpu.t_gpu_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&view) },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&gpu.sampler) },
                ],
            });
            gpu._t_tex = tex;
        }
        if let (Ok((btex, bview)), Ok((stex, sview)), Ok((uvtex, uvview))) = (
            load_array_tex(&gpu.device, &gpu.queue, "assets/atlas_books.png", 6),
            load_tex_2d(&gpu.device, &gpu.queue, "assets/atlas_symbols.png"),
            load_tex_2d(&gpu.device, &gpu.queue, "assets/atlas_books_uv.png"),
        ) {
            gpu.b_bg = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None, layout: &gpu.b_bgl,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: gpu.ubuf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 1, resource: gpu.b_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: gpu.b_alive_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&bview) },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&gpu.sampler) },
                    wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&sview) },
                    wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&uvview) },
                ],
            });
            gpu._b_tex = btex;
            gpu._sym_tex = stex;
            gpu._uv_tex = uvtex;
        }
        let mut errs = String::new();
        if let Ok(s) = std::fs::read_to_string("shaders/towers_render.wgsl") {
            match build_quad_pipe(&gpu.device, gpu.config.format, &gpu.t_bgl, &s, "dev_t", true) {
                Ok(p) => gpu.t_pipe = p,
                Err(e) => errs.push_str(&e),
            }
        }
        if let Ok(s) = std::fs::read_to_string("shaders/books_render.wgsl") {
            match build_quad_pipe(&gpu.device, gpu.config.format, &gpu.b_bgl, &s, "dev_b", true) {
                Ok(p) => gpu.b_pipe = p,
                Err(e) => errs.push_str(&e),
            }
        }
        if let Ok(s) = std::fs::read_to_string("shaders/proj_render.wgsl") {
            if let Ok(p) = build_quad_pipe(&gpu.device, gpu.config.format, &gpu.proj_bgl, &s, "dev_p", false) {
                gpu.proj_pipe = p;
            }
        }
        if let Ok(s) = std::fs::read_to_string("shaders/pages_render.wgsl") {
            if let Ok(p) = build_quad_pipe(&gpu.device, gpu.config.format, &gpu.pages_bgl, &s, "dev_pg", false) {
                gpu.pages_pipe = p;
            }
        }
        if let Ok(s) = std::fs::read_to_string("shaders/press_needles.wgsl") {
            if let Ok(p) = build_quad_pipe(&gpu.device, gpu.config.format, &gpu.needles_bgl, &s, "dev_n", false) {
                gpu.needles_pipe = p;
            }
        }
        self.status_msg = if errs.is_empty() {
            format!("Hot reloaded shaders & atlases ({:.1}s)", self.sim_time)
        } else {
            errs
        };
    }

    fn check_auto_reload(&mut self) {
        let paths = [
            "shaders/towers_render.wgsl",
            "shaders/books_render.wgsl",
            "shaders/proj_render.wgsl",
            "shaders/pages_render.wgsl",
            "shaders/press_needles.wgsl",
            "assets/atlas_towers.png",
            "assets/atlas_books.png",
            "assets/atlas_symbols.png",
        ];
        let mut newest = self.last_watch;
        for p in paths {
            if let Ok(meta) = std::fs::metadata(p) {
                if let Ok(m) = meta.modified() {
                    if m > newest {
                        newest = m;
                    }
                }
            }
        }
        if newest > self.last_watch {
            if self.last_watch != SystemTime::UNIX_EPOCH {
                self.hot_reload();
            }
            self.last_watch = newest;
        }
    }
}

impl ApplicationHandler for DevApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        let win = Arc::new(
            event_loop
                .create_window(Window::default_attributes().with_title("Tower of Babel - Dev Room (Live Stage)"))
                .expect("window"),
        );
        self.egui_state = Some(egui_winit::State::new(
            self.egui_ctx.clone(),
            egui::ViewportId::ROOT,
            &win,
            None,
            None,
            None,
        ));

        let size = win.inner_size();
        let instance = wgpu::Instance::default();
        let surface = instance.create_surface(win.clone()).expect("surface");
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
        }))
        .expect("adapter");
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default(), None)).expect("device");
        let caps = surface.get_capabilities(&adapter);
        let format = caps.formats.iter().copied().find(|f| f.is_srgb()).unwrap_or(caps.formats[0]);
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: size.width.max(1),
            height: size.height.max(1),
            present_mode: wgpu::PresentMode::AutoVsync,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);

        let verts = [
            QuadVert { uv: [-0.5, -0.5] }, QuadVert { uv: [0.5, -0.5] }, QuadVert { uv: [0.5, 0.5] },
            QuadVert { uv: [-0.5, -0.5] }, QuadVert { uv: [0.5, 0.5] }, QuadVert { uv: [-0.5, 0.5] },
        ];
        let vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: None, contents: bytemuck::cast_slice(&verts), usage: wgpu::BufferUsages::VERTEX,
        });
        let ubuf = device.create_buffer(&wgpu::BufferDescriptor {
            label: None, size: std::mem::size_of::<RenderUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let proj_ubuf = device.create_buffer(&wgpu::BufferDescriptor {
            label: None, size: std::mem::size_of::<ProjUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let t_inst_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: None, size: std::mem::size_of::<Tower2DInstance>() as u64 * 32,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let t_gpu_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: None, size: std::mem::size_of::<GpuTower>() as u64 * 4,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let b_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: None, size: std::mem::size_of::<GpuBook>() as u64 * MAX_DEV_BOOKS as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let b_alive_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: None, contents: bytemuck::cast_slice(&[0u32, 1, 2, 3, 4, 5, 6, 7]), usage: wgpu::BufferUsages::STORAGE,
        });
        let proj_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: None, size: std::mem::size_of::<GpuProjectile>() as u64 * MAX_DEV_PROJS as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let pages_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: None, size: std::mem::size_of::<GpuPage>() as u64 * MAX_DEV_PAGES as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let needles_state_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: None, size: std::mem::size_of::<PressNeedleState>() as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default()
        });

        let u_entry = |b: u32, vis: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry {
            binding: b, visibility: vis,
            ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None,
        };
        let s_entry = |b: u32, vis: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry {
            binding: b, visibility: vis,
            ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Storage { read_only: true }, has_dynamic_offset: false, min_binding_size: None }, count: None,
        };
        let tex_entry = |b: u32, dim: wgpu::TextureViewDimension| wgpu::BindGroupLayoutEntry {
            binding: b, visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: dim, multisampled: false }, count: None,
        };
        let samp_entry = |b: u32| wgpu::BindGroupLayoutEntry {
            binding: b, visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering), count: None,
        };

        let t_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[
                u_entry(0, wgpu::ShaderStages::VERTEX_FRAGMENT),
                s_entry(1, wgpu::ShaderStages::VERTEX),
                s_entry(2, wgpu::ShaderStages::VERTEX),
                tex_entry(3, wgpu::TextureViewDimension::D2Array),
                samp_entry(4),
            ],
        });
        let b_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[
                u_entry(0, wgpu::ShaderStages::VERTEX_FRAGMENT),
                s_entry(1, wgpu::ShaderStages::VERTEX),
                s_entry(2, wgpu::ShaderStages::VERTEX),
                tex_entry(3, wgpu::TextureViewDimension::D2Array),
                samp_entry(4),
                tex_entry(5, wgpu::TextureViewDimension::D2),
                tex_entry(6, wgpu::TextureViewDimension::D2),
            ],
        });
        let proj_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None, entries: &[u_entry(0, wgpu::ShaderStages::VERTEX), s_entry(1, wgpu::ShaderStages::VERTEX)],
        });
        let pages_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None, entries: &[u_entry(0, wgpu::ShaderStages::VERTEX_FRAGMENT), s_entry(1, wgpu::ShaderStages::VERTEX)],
        });
        let needles_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[u_entry(0, wgpu::ShaderStages::VERTEX), s_entry(1, wgpu::ShaderStages::VERTEX), s_entry(2, wgpu::ShaderStages::VERTEX)],
        });

        let (_t_tex, t_view) = load_array_tex(&device, &queue, "assets/atlas_towers.png", 9).expect("atlas_towers.png");
        let (_b_tex, b_view) = load_array_tex(&device, &queue, "assets/atlas_books.png", 6).expect("atlas_books.png");
        let (_sym_tex, sym_view) = load_tex_2d(&device, &queue, "assets/atlas_symbols.png").expect("atlas_symbols.png");
        let (_uv_tex, uv_view) = load_tex_2d(&device, &queue, "assets/atlas_books_uv.png").expect("atlas_books_uv.png");

        let t_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None, layout: &t_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: ubuf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: t_inst_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: t_gpu_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&t_view) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&sampler) },
            ],
        });
        let b_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None, layout: &b_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: ubuf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: b_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: b_alive_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&b_view) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&sym_view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&uv_view) },
            ],
        });
        let proj_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None, layout: &proj_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: proj_ubuf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: proj_buf.as_entire_binding() },
            ],
        });
        let pages_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None, layout: &pages_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: proj_ubuf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: pages_buf.as_entire_binding() },
            ],
        });
        let needles_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None, layout: &needles_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: proj_ubuf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: t_gpu_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: needles_state_buf.as_entire_binding() },
            ],
        });

        let t_pipe = build_quad_pipe(&device, format, &t_bgl, &std::fs::read_to_string("shaders/towers_render.wgsl").unwrap(), "dev_t", true).unwrap();
        let b_pipe = build_quad_pipe(&device, format, &b_bgl, &std::fs::read_to_string("shaders/books_render.wgsl").unwrap(), "dev_b", true).unwrap();
        let proj_pipe = build_quad_pipe(&device, format, &proj_bgl, &std::fs::read_to_string("shaders/proj_render.wgsl").unwrap(), "dev_p", false).unwrap();
        let pages_pipe = build_quad_pipe(&device, format, &pages_bgl, &std::fs::read_to_string("shaders/pages_render.wgsl").unwrap(), "dev_pg", false).unwrap();
        let needles_pipe = build_quad_pipe(&device, format, &needles_bgl, &std::fs::read_to_string("shaders/press_needles.wgsl").unwrap(), "dev_n", false).unwrap();

        let depth_view = make_depth(&device, config.width, config.height);
        let egui_renderer = egui_wgpu::Renderer::new(&device, format, None, 1, false);

        let shadow_map = ShadowMap::new(&device, &t_bgl, &b_bgl);
        let terrain_ubuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("dev_terrain_ubuf"),
            contents: bytemuck::bytes_of(&TerrainUniforms {
                view_proj: [[0.0; 4]; 4],
                time_pad: [0.0; 4],
                cam_pos: [0.0; 4],
                stains:[[0.0;4];256],
                counts:[0;4],
                rise_chunks: [[0.0; 4]; 4],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let ink_buf=babel_gpu::render::terrain_mesh::ink_buffer(&device);
        let terrain_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("dev_terrain_bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },babel_gpu::render::terrain_mesh::INK_LAYOUT,babel_gpu::render::terrain_mesh::SLAM_LAYOUT],
        });
        let terrain_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("dev_terrain_bg"),
            layout: &terrain_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: terrain_ubuf.as_entire_binding(),
            },wgpu::BindGroupEntry{binding:1,resource:ink_buf.as_entire_binding()},
            wgpu::BindGroupEntry{binding:2,resource:ink_buf.as_entire_binding()}],
        });
        let terrain_sm = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("dev_terrain_wgsl"),
            source: wgpu::ShaderSource::Wgsl(TERRAIN_SHADER.into()),
        });
        let terrain_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("dev_terrain_pl"),
            bind_group_layouts: &[&terrain_bgl, &shadow_map.recv_bgl],
            push_constant_ranges: &[],
        });
        let terrain_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("dev_terrain_pipe"),
            layout: Some(&terrain_pl),
            vertex: wgpu::VertexState {
                module: &terrain_sm,
                entry_point: Some("vs_main"),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<TerrainVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &[
                        wgpu::VertexAttribute { offset: 0, shader_location: 0, format: wgpu::VertexFormat::Float32x3 },
                        wgpu::VertexAttribute { offset: 12, shader_location: 1, format: wgpu::VertexFormat::Float32x3 },
                        wgpu::VertexAttribute { offset: 24, shader_location: 2, format: wgpu::VertexFormat::Float32x3 },
                    ],
                }],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &terrain_sm,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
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
                depth_compare: wgpu::CompareFunction::LessEqual,
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let mut terrain_verts = Vec::new();
build_world_terrain_mesh(&self.world, &[], &mut terrain_verts);
        let terrain_vert_count = terrain_verts.len() as u32;
        let terrain_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("dev_terrain_vbuf"),
            contents: bytemuck::cast_slice(&terrain_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });

        let diorama_sm = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("dev_diorama_wgsl"),
            source: wgpu::ShaderSource::Wgsl(DIORAMA_SHADER.into()),
        });
        let diorama_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("dev_diorama_pipe"),
            layout: Some(&terrain_pl),
            vertex: wgpu::VertexState {
                module: &diorama_sm,
                entry_point: Some("vs_main"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<CubeVertex>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &[
                            wgpu::VertexAttribute { offset: 0, shader_location: 0, format: wgpu::VertexFormat::Float32x3 },
                            wgpu::VertexAttribute { offset: 12, shader_location: 1, format: wgpu::VertexFormat::Float32x3 },
                        ],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<BoxInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &[
                            wgpu::VertexAttribute { offset: 0, shader_location: 2, format: wgpu::VertexFormat::Float32x4 },
                            wgpu::VertexAttribute { offset: 16, shader_location: 3, format: wgpu::VertexFormat::Float32x4 },
                            wgpu::VertexAttribute { offset: 32, shader_location: 4, format: wgpu::VertexFormat::Float32x4 },
                            wgpu::VertexAttribute { offset: 48, shader_location: 5, format: wgpu::VertexFormat::Float32x4 },
                        ],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &diorama_sm,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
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
                depth_compare: wgpu::CompareFunction::LessEqual,
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let cube_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("dev_cube_vbuf"),
            contents: bytemuck::cast_slice(CUBE_VERTS),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let cyl_verts = build_oct_cylinder_verts();
        let cyl_vert_count = cyl_verts.len() as u32;
        let cyl_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("dev_cyl_vbuf"),
            contents: bytemuck::cast_slice(&cyl_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let ring_verts = build_ring_verts();
        let ring_vert_count = ring_verts.len() as u32;
        let ring_vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("dev_ring_vbuf"),
            contents: bytemuck::cast_slice(&ring_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let diorama_inst_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("dev_diorama_inst_buf"),
            size: (4096 * std::mem::size_of::<BoxInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        self.gpu = Some(DevGpu {
            surface, device, queue, config, depth_view, egui_renderer,
            vbuf, ubuf, proj_ubuf, t_inst_buf, t_gpu_buf, b_buf, b_alive_buf, proj_buf, pages_buf, needles_state_buf,
            t_bgl, b_bgl, proj_bgl, pages_bgl, needles_bgl,
            t_bg, b_bg, proj_bg, pages_bg, needles_bg,
            t_pipe, b_pipe, proj_pipe, pages_pipe, needles_pipe,
            _t_tex, _b_tex, _sym_tex, _uv_tex, sampler,
            shadow_map, terrain_ubuf, terrain_bg, terrain_pipe, terrain_vbuf, terrain_vert_count,
            diorama_pipe, cube_vbuf, cyl_vbuf, cyl_vert_count, ring_vbuf, ring_vert_count, diorama_inst_buf,
        });
        self.window = Some(win);
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        if let Some(st) = &mut self.egui_state {
            if let Some(win) = &self.window {
                let resp = st.on_window_event(win, &event);
                if resp.consumed {
                    return;
                }
            }
        }
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(sz) => {
                if let Some(gpu) = &mut self.gpu {
                    if sz.width > 0 && sz.height > 0 {
                        gpu.config.width = sz.width;
                        gpu.config.height = sz.height;
                        gpu.surface.configure(&gpu.device, &gpu.config);
                        gpu.depth_view = make_depth(&gpu.device, sz.width, sz.height);
                    }
                }
            }
            WindowEvent::KeyboardInput {
                event: KeyEvent { physical_key: PhysicalKey::Code(KeyCode::F5), state: ElementState::Pressed, .. },
                ..
            } => self.hot_reload(),
            WindowEvent::MouseInput { state, button: MouseButton::Right | MouseButton::Left, .. } => {
                self.dragging = state == ElementState::Pressed;
                if !self.dragging {
                    self.last_cursor = None;
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                if self.dragging {
                    if let Some((lx, ly)) = self.last_cursor {
                        self.yaw -= (position.x - lx) as f32 * 0.008;
                        self.pitch = (self.pitch + (position.y - ly) as f32 * 0.008).clamp(0.15, 1.4);
                    }
                    self.last_cursor = Some((position.x, position.y));
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let d = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y * 1.1,
                    MouseScrollDelta::PixelDelta(p) => p.y as f32 * 0.02,
                };
                self.dist = (self.dist - d).clamp(4.0, 32.0);
            }
            WindowEvent::RedrawRequested => {
                let now = Instant::now();
                let dt = (now - self.last_frame).as_secs_f32().min(0.05);
                self.last_frame = now;
                self.sim_time += dt;
                if self.auto_orbit {
                    self.yaw += dt * 0.65;
                }
                self.rise_anim = (self.rise_anim - dt * 1.4).max(0.0);
                self.gb_rumble = (self.gb_rumble - dt * 1.5).max(0.0);
                self.cooldown = if self.heat_override { 1.0 } else { (self.cooldown - dt * 0.7).max(0.0) };
                self.blackhole_ring = (self.blackhole_ring - dt * 1.6).max(0.0);
                self.check_auto_reload();

                // Step Dev Dummies
                for (i, d) in self.dummies.iter_mut().enumerate() {
                    let speed_mult = if d.glue_timer > 0.0 { 0.35 } else { 1.0 };
                    let ang = self.sim_time * 0.7 * speed_mult + i as f32 * 2.094;
                    let tx = 3.4 + ang.cos() * 1.6;
                    let tz = ang.sin() * 1.6;
                    d.x += (tx - d.x) * dt * 2.5 * speed_mult + d.vx * dt;
                    d.z += (tz - d.z) * dt * 2.5 * speed_mult + d.vz * dt;
                    d.vx *= (-5.0 * dt).exp();
                    d.vz *= (-5.0 * dt).exp();
                    d.hit_flash = (d.hit_flash - dt * 4.0).max(0.0);
                    d.glue_timer = (d.glue_timer - dt).max(0.0);
                    d.wet_timer = (d.wet_timer - dt).max(0.0);
                }

                // Step Dev Projectiles (Bookmarks, Ink, Paintbrushes)
                for p in &mut self.projs {
                    if p.life <= 0.0 { continue; }
                    if p.kind == 1 {
                        if let Some(d) = self.dummies.get_mut(p.trg_idx) {
                            let dx = d.x - p.x;
                            let dy = d.y - p.y;
                            let dz = d.z - p.z;
                            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                            if dist < 0.65 {
                                d.stuck = (d.stuck + 1).min(8);
                                d.hit_flash = 1.0;
                                p.life = 0.0;
                            } else {
                                p.x += (dx / dist) * 14.0 * dt;
                                p.y += (dy / dist) * 14.0 * dt;
                                p.z += (dz / dist) * 14.0 * dt;
                                p.life -= dt;
                            }
                        } else { p.life = 0.0; }
                    } else if p.kind == 2 {
                        p.vy -= 12.0 * dt;
                        p.x += p.vx * dt;
                        p.y += p.vy * dt;
                        p.z += p.vz * dt;
                        if p.y <= 0.15 {
                            if let Some(d) = self.dummies.get_mut(p.trg_idx) {
                                d.hit_flash = 0.8;
                                d.wet_timer = 3.5;
                            }
                            p.life = 0.0;
                        }
                    } else if p.kind == 3 {
                        if !p.returning {
                            if let Some(d) = self.dummies.get_mut(p.trg_idx) {
                                let tx = d.x + (self.sim_time * 7.0).sin() * 0.45;
                                let ty = d.y + 0.85;
                                let tz = d.z + (self.sim_time * 7.0).cos() * 0.45;
                                let (dx, dy, dz) = (tx - p.x, ty - p.y, tz - p.z);
                                let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                                let step = dist.min(12.0 * dt);
                                if dist > 0.001 {
                                    p.x += (dx / dist) * step;
                                    p.y += (dy / dist) * step;
                                    p.z += (dz / dist) * step;
                                }
                                if dist < 1.2 {
                                    d.glue_timer = 1.5;
                                    p.life -= dt;
                                    if p.life <= 0.0 { p.returning = true; p.life = 3.0; }
                                }
                            } else { p.returning = true; }
                        } else {
                            let (dx, dy, dz) = (-p.x, 1.5 - p.y, -p.z);
                            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                            if dist < 0.7 { p.life = 0.0; }
                            else {
                                p.x += (dx / dist) * 12.0 * dt;
                                p.y += (dy / dist) * 12.0 * dt;
                                p.z += (dz / dist) * 12.0 * dt;
                            }
                        }
                    }
                }
                self.projs.retain(|p| p.life > 0.0);

                // Step Dev Pages & Single Sequential Press Sewing Thread
                for p in &mut self.pages {
                    if !p.alive { continue; }
                    if p.y > 0.08 && !p.reeling {
                        p.vy -= 6.0 * dt;
                        p.x += p.vx * dt;
                        p.y = (p.y + p.vy * dt).max(0.08);
                        p.z += p.vz * dt;
                    }
                }
                if let Some(mut needle) = self.press_needle {
                    if needle[3] < 0.5 {
                        // Find nearest loose page to sew into the growing stack
                        let mut best_i: Option<usize> = None;
                        let mut best_d = 1e9_f32;
                        if self.press_stack < 16 {
                            for (i, p) in self.pages.iter().enumerate() {
                                if p.alive && !p.reeling {
                                    let d = ((p.x - needle[0]).powi(2) + (p.z - needle[2]).powi(2)).sqrt();
                                    if d < best_d {
                                        best_d = d;
                                        best_i = Some(i);
                                    }
                                }
                            }
                        }
                        if let Some(idx) = best_i {
                            let target = [self.pages[idx].x, self.pages[idx].y + 0.15, self.pages[idx].z];
                            let (dx, dy, dz) = (target[0] - needle[0], target[1] - needle[1], target[2] - needle[2]);
                            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                            if dist > 0.35 {
                                let step = dist.min(9.5 * dt);
                                needle[0] += (dx / dist) * step;
                                needle[1] += (dy / dist) * step;
                                needle[2] += (dz / dist) * step;
                                self.press_sew_timer = 0.0;
                            } else {
                                // Animated 0.30s spine-sewing dwell before moving to next page
                                self.press_sew_timer += dt;
                                needle[1] = target[1] + (self.press_sew_timer * 24.0).sin().abs() * 0.28;
                                if self.press_sew_timer >= 0.30 {
                                    self.pages[idx].reeling = true;
                                    self.press_stack += 1;
                                    self.press_sew_timer = 0.0;
                                    self.status_msg = format!("Needle sewed stack ({}/16 pages)", self.press_stack);
                                }
                            }
                        } else {
                            // No more pages (or stack hit 16) -> reel the entire sewn stack back to the Press!
                            needle[3] = 1.0;
                        }
                    } else {
                        let (dx, dy, dz) = (-needle[0], 1.6 - needle[1], -needle[2]);
                        let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                        let step = dist.min(10.0 * dt);
                        if dist > 0.001 {
                            needle[0] += (dx / dist) * step;
                            needle[1] += (dy / dist) * step;
                            needle[2] += (dz / dist) * step;
                        }
                        if dist < 0.5 {
                            for p in &mut self.pages {
                                if p.reeling { p.alive = false; }
                            }
                            self.press_needle = None;
                            self.status_msg = format!("Press bound stack of {} pages!", self.press_stack);
                        }
                    }
                    if let Some(n) = &mut self.press_needle {
                        *n = needle;
                    }
                    // Carry all sewn pages along with the needle
                    let mut stack_idx = 0usize;
                    if let Some(n) = self.press_needle {
                        for p in &mut self.pages {
                            if p.alive && p.reeling {
                                p.x = n[0];
                                p.y = n[1] + stack_idx as f32 * 0.04;
                                p.z = n[2];
                                stack_idx += 1;
                            }
                        }
                    }
                }
                self.pages.retain(|p| p.alive);

                if self.courier_active {
                    self.courier_prog += dt * 0.75;
                    if self.courier_prog >= 2.0 {
                        self.courier_active = false;
                    }
                }

                let Some(win) = self.window.clone() else { return };
                let raw = match self.egui_state.as_mut() {
                    Some(st) => st.take_egui_input(&win),
                    None => return,
                };
                let mut want_reload = false;
                let mut want_fire = false;
                let mut want_pages = false;
                let full_out = self.egui_ctx.run(raw, |ctx| {
                    egui::Window::new("Dev Room Workbench").default_pos([14.0, 14.0]).show(ctx, |ui| {
                        egui::ComboBox::from_label("Subject")
                            .selected_text(self.subject.label())
                            .show_ui(ui, |ui| {
                                for &s in Subject::ALL {
                                    ui.selectable_value(&mut self.subject, s, s.label());
                                }
                            });
                        ui.checkbox(&mut self.auto_orbit, "Auto-Orbit Camera (verify 8 angles)");
                        ui.checkbox(&mut self.show_dummies, "Show Target Dummy Books");
                        ui.separator();

                        match self.subject {
                            Subject::GreatBook => {
                                if ui.button("Reload Random Tower (Courier)").clicked() {
                                    self.courier_active = true;
                                    self.courier_prog = 0.0;
                                    self.status_msg = "Courier sliding out of shelf".into();
                                }
                                if ui.button("Take Damage (Rumble + Pages)").clicked() {
                                    self.gb_rumble = 0.85;
                                    for pi in 0..10 {
                                        let a = (pi as f32 / 10.0) * std::f32::consts::TAU + self.sim_time;
                                        self.pages.push(DevPage {
                                            x: a.cos() * 1.4, y: 1.5 + self.great_tier as f32 * 1.4, z: a.sin() * 1.4,
                                            vx: a.cos() * 2.5, vy: 2.5, vz: a.sin() * 2.5,
                                            reeling: false, alive: true,
                                        });
                                    }
                                    self.status_msg = "Great Book rumbled & burst harvestable pages!".into();
                                }
                                if ui.button("Rise Up Higher").clicked() { self.great_tier += 1; self.rise_anim = 1.0; }
                            }
                            Subject::Bookmark => {
                                if ui.button("Fire Bookmark Volley").clicked() { want_fire = true; }
                                ui.checkbox(&mut self.heat_override, "Overheat Halo (Targets in Range)");
                            }
                            Subject::Bookshelf => {
                                if ui.button("Push Blackhole Gravity Wave").clicked() { want_fire = true; }
                            }
                            Subject::Press => {
                                if ui.button("Spawn Page Pile").clicked() { want_pages = true; }
                                if ui.button("Trigger Corpse Harvest (Red-String Sew)").clicked() { want_fire = true; }
                            }
                            Subject::Inkwell => {
                                if ui.button("Flick Ink Arc").clicked() { want_fire = true; }
                                ui.checkbox(&mut self.heat_override, "Continuous Flick");
                            }
                            Subject::Lamp => {
                                ui.checkbox(&mut self.heat_override, "Heat Up Flame (Single-Target Focus)");
                            }
                            Subject::Glue => {
                                if ui.button("Dispatch 3 Paintbrushes").clicked() { want_fire = true; }
                            }
                            Subject::MonsterBook => {
                                if ui.button("Stick Bookmark (+1)").clicked() {
                                    if let Some(d) = self.dummies.first_mut() {
                                        d.stuck = (d.stuck + 1).min(8);
                                        d.hit_flash = 1.0;
                                    }
                                }
                                if ui.button("Eat Page (+1 Bloat)").clicked() {
                                    if let Some(d) = self.dummies.first_mut() {
                                        d.eaten += 1;
                                        d.hit_flash = 0.5;
                                    }
                                }
                                if ui.button("Reset Dummies").clicked() {
                                    for d in &mut self.dummies { d.stuck = 0; d.eaten = 0; d.glue_timer = 0.0; }
                                }
                            }
                            Subject::Relay => {
                                if ui.button("Pulse Conduit").clicked() { self.cooldown = 1.0; }
                            }
                        }

                        ui.checkbox(&mut self.selected, "Selected Outline");
                        ui.separator();
                        ui.label("Terrain Generator");
                        ui.horizontal(|ui| {
                            let biomes = [
                                (BiomeId::Plains, "Plains"),
                                (BiomeId::Mountains, "Mountains"),
                                (BiomeId::Ocean, "Ocean"),
                                (BiomeId::Lava, "Lava"),
                                (BiomeId::Ruins, "Ruins"),
                            ];
                            egui::ComboBox::from_label("Biome")
                                .selected_text(biomes.iter().find(|b| b.0 == self.terrain_biome).map(|b| b.1).unwrap_or("Plains"))
                                .show_ui(ui, |ui| {
                                    for &(b, name) in &biomes {
                                        if ui.selectable_value(&mut self.terrain_biome, b, name).clicked() {
                                            self.terrain_dirty = true;
                                        }
                                    }
                                });
                        });
                        ui.horizontal(|ui| {
                            if ui.add(egui::DragValue::new(&mut self.terrain_seed).prefix("Seed: ")).changed() {
                                self.terrain_dirty = true;
                            }
                            if ui.button("Randomize Terrain").clicked() {
                                self.terrain_seed = self.terrain_seed.wrapping_mul(1664525).wrapping_add(1013904223);
                                self.terrain_dirty = true;
                            }
                        });
                        if self.subject == Subject::GreatBook {
                            let mut tier_i = self.great_tier as i32;
                            if ui.add(egui::Slider::new(&mut tier_i, 1..=20).text("Great Book Tiers")).changed() {
                                self.great_tier = tier_i as u32;
                            }
                        }
                        ui.separator();
                        if ui.button("Hot Reload Shaders & Atlases (F5)").clicked() { want_reload = true; }
                        if ui.button("Re-bake Atlases (bake_sprites)").clicked() {
                            if std::process::Command::new("cargo").args(["run", "--release", "--bin", "bake_sprites"]).status().map_or(false, |s| s.success()) {
                                want_reload = true;
                            }
                        }
                        ui.label(&self.status_msg);
                    });
                });
                if let Some(st) = &mut self.egui_state {
                    st.handle_platform_output(&win, full_out.platform_output);
                }
                if want_pages { self.spawn_page_pile(); }
                if want_fire { self.fire_action(); }
                if want_reload { self.hot_reload(); }

                if self.terrain_dirty {
                    self.terrain_dirty = false;
                    self.world = Self::make_world(self.terrain_seed, self.terrain_biome);
                    if let Some(gpu) = &mut self.gpu {
                        let mut terrain_verts = Vec::new();
build_world_terrain_mesh(&self.world, &[], &mut terrain_verts);
                        gpu.terrain_vert_count = terrain_verts.len() as u32;
                        gpu.terrain_vbuf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                            label: Some("dev_terrain_vbuf"),
                            contents: bytemuck::cast_slice(&terrain_verts),
                            usage: wgpu::BufferUsages::VERTEX,
                        });
                    }
                }

                let hx = self.world.heart_x;
                let hz = self.world.heart_z;
                let gy = self.world.get_height_at(hx, hz);

                let Some(gpu) = &self.gpu else { return };
                let aspect = gpu.config.width as f32 / gpu.config.height.max(1) as f32;
                let (vp, cam_pos) = build_vp([hx + 0.6, gy + 1.4, hz], self.yaw, self.pitch, self.dist, aspect);
                gpu.queue.write_buffer(&gpu.ubuf, 0, bytemuck::bytes_of(&RenderUniforms {
                    view_proj: vp, cam_pos, time_pad: [self.sim_time, 0.0, 0.0, 0.0],
                }));
                gpu.queue.write_buffer(&gpu.proj_ubuf, 0, bytemuck::bytes_of(&ProjUniforms {
                    view_proj: vp, time_pad: [self.sim_time, 2.0, 0.0, 0.0],
                }));
                gpu.queue.write_buffer(&gpu.terrain_ubuf, 0, bytemuck::bytes_of(&TerrainUniforms {
                    view_proj: vp,
                    time_pad: [self.sim_time, 1.0, 0.3, 1.0],
                    cam_pos,
                    stains:[[0.0;4];256],
                counts:[0;4],
                rise_chunks: [[0.0; 4]; 4],
                }));
                gpu.shadow_map.update(&gpu.queue, [hx, gy, hz], 28.0);

                // Build 3D Diorama (static decor + 3D Great Book spire when Subject::GreatBook)
                self.buckets.clear();
                build_static_decor(&self.world, &mut self.buckets, 2048);
                if self.subject == Subject::GreatBook {
                    let stone = hex_rgba(0x7c766d, 1.0);
                    let dark_stone = hex_rgba(0x56514b, 1.0);
                    let brass = hex_rgba(0xedb95e, 1.0);
                    let base_anchor = -7.5_f32;
                    for (diam, top_t, scol) in [
                        (8.60_f32, gy - 0.55_f32, dark_stone),
                        (7.70_f32, gy - 0.15_f32, stone),
                        (6.90_f32, gy + 0.25_f32, dark_stone),
                        (6.25_f32, gy + 0.68_f32, stone),
                    ] {
                        let h = (top_t - base_anchor).max(0.4);
                        push_styled_inst(&mut self.buckets.cyls, 4096, [hx, base_anchor + h * 0.5, hz], [diam, h, diam], 0.39, 0.0, 0.0, 0.0, 0.0, scol);
                    }
                    push_styled_inst(&mut self.buckets.cyls, 4096, [hx, gy + 0.90, hz], [5.95, 0.36, 5.95], 0.39, 0.0, 0.0, 0.0, 3.0, stone);
                    push_styled_inst(&mut self.buckets.cyls, 4096, [hx, gy + 1.18, hz], [5.65, 0.20, 5.65], 0.39, 0.0, 0.0, 0.15, 5.0, brass);
                    let rumble = if self.gb_rumble > 0.0 { (self.sim_time * 55.0).sin() * 0.10 * self.gb_rumble } else { 0.0 };
                    push_great_book_spire(&mut self.buckets, 4096, hx + rumble, gy + 1.28, hz - rumble * 0.7, self.great_tier, self.sim_time, 1.0);
                }

                // Upload primary subject tower (2D sprite-baked towers for non-GreatBook subjects)
                let mut tower_insts: Vec<Tower2DInstance> = Vec::new();
                if self.subject != Subject::GreatBook && self.subject != Subject::MonsterBook {
                    tower_insts.push(Tower2DInstance {
                        pos_scale: [hx, gy + 0.35, hz, 3.8],
                        anim: [self.rise_anim, self.great_tier as f32, 0.0, 1.0],
                        info: [self.subject.tower_kind(), 0, 0xc89a38, if self.selected { 1 } else { 0 }],
                    });
                    let gt = GpuTower {
                        pos_range: [hx, gy, hz, 10.0],
                        stats: [10.0, 1.0, 1.0, self.cooldown],
                        ammo_aim: [10.0, 10.0, 0.0, 0.0],
                        flags: [self.subject.tower_kind(), 0, 0, 0],
                    };
                    gpu.queue.write_buffer(&gpu.t_gpu_buf, 0, bytemuck::bytes_of(&gt));
                }
                let tower_count = tower_insts.len() as u32;
                if tower_count > 0 {
                    gpu.queue.write_buffer(&gpu.t_inst_buf, 0, bytemuck::cast_slice(&tower_insts));
                }

                // Upload Books (dummies + optional Great Book Courier)
                let mut book_gpu = [GpuBook::zeroed(); MAX_DEV_BOOKS];
                let mut book_count = 0usize;
                if self.show_dummies || self.subject == Subject::MonsterBook {
                    for d in &self.dummies {
                        if book_count >= MAX_DEV_BOOKS - 1 { break; }
                        let bloat_sc = 1.0 + (d.eaten as f32 * 0.04).min(1.2);
                        let flags = ((d.stuck & 0xf) << 20) | ((d.eaten & 0xfff) << 8) | (d.species & 0xff);
                        let yaw = (-d.z).atan2(d.x);
                        let (bx, bz) = if self.subject == Subject::MonsterBook && book_count == 0 {
                            (hx, hz)
                        } else {
                            (hx + d.x, hz + d.z)
                        };
                        let by = self.world.get_height_at(bx, bz) + d.y.max(0.45);
                        book_gpu[book_count] = GpuBook {
                            pos_yaw: [bx, by, bz, yaw],
                            vel_phase: [d.vx, 0.0, d.vz, self.sim_time * 5.0 + book_count as f32],
                            scale_mass: [0.65 * bloat_sc, 0.85 * bloat_sc, 0.3 * bloat_sc, 1.0],
                            rot_status: [0.0, 0.0, 0.0, d.glue_timer],
                            wet_flash_hp: [d.wet_timer, d.hit_flash, 100.0, 3.0],
                            color_flags: [0xd93f38, 1, 1, flags],
                        };
                        book_count += 1;
                    }
                }
                if self.courier_active && book_count < MAX_DEV_BOOKS {
                    // Slide horizontally out of middle shelf tier (y = 2.0) -> arc to tower -> return & slide in
                    let p = self.courier_prog;
                    let shelf = [1.55_f32, 2.0, 0.35];
                    let slide_out = [2.85_f32, 2.0, 0.55];
                    let tower_pos = [5.4_f32, 1.4, 0.0];
                    let (cx, cy, cz, cyaw) = if p < 0.30 {
                        let t = p / 0.30;
                        (shelf[0] + (slide_out[0] - shelf[0]) * t, shelf[1], shelf[2] + (slide_out[2] - shelf[2]) * t, 1.57)
                    } else if p < 1.0 {
                        let t = (p - 0.30) / 0.70;
                        let arc = (t * std::f32::consts::PI).sin() * 2.8;
                        (slide_out[0] + (tower_pos[0] - slide_out[0]) * t, slide_out[1] + (tower_pos[1] - slide_out[1]) * t + arc, slide_out[2] + (tower_pos[2] - slide_out[2]) * t, 1.57)
                    } else if p < 1.70 {
                        let t = (p - 1.0) / 0.70;
                        let arc = (t * std::f32::consts::PI).sin() * 2.5;
                        (tower_pos[0] + (slide_out[0] - tower_pos[0]) * t, tower_pos[1] + (slide_out[1] - tower_pos[1]) * t + arc, tower_pos[2] + (slide_out[2] - tower_pos[2]) * t, -1.57)
                    } else {
                        let t = ((p - 1.70) / 0.30).min(1.0);
                        (slide_out[0] + (shelf[0] - slide_out[0]) * t, shelf[1], slide_out[2] + (shelf[2] - slide_out[2]) * t, -1.57)
                    };
                    book_gpu[book_count] = GpuBook {
                        pos_yaw: [hx + cx, gy + cy, hz + cz, cyaw],
                        vel_phase: [0.0, 0.0, 0.0, self.sim_time * 12.0],
                        scale_mass: [0.55, 0.72, 0.25, 1.0],
                        rot_status: [0.0, 0.0, 0.0, 0.0],
                        wet_flash_hp: [0.0, 0.0, 100.0, 3.0],
                        color_flags: [0xedb95e, 1, 1, 0],
                    };
                    book_count += 1;
                }
                gpu.queue.write_buffer(&gpu.b_buf, 0, bytemuck::cast_slice(&book_gpu));

                // Upload Projectiles
                let mut proj_gpu = [GpuProjectile::zeroed(); MAX_DEV_PROJS];
                for (i, p) in self.projs.iter().take(MAX_DEV_PROJS).enumerate() {
                    proj_gpu[i] = GpuProjectile {
                        pos_life: [hx + p.x, gy + p.y, hz + p.z, p.life],
                        vel_dmg: [p.vx, p.vy, p.vz, 10.0],
                        proj_meta: [p.kind, p.trg_idx as u32, 0, if p.returning { 1 } else { 0 }],
                    };
                }
                gpu.queue.write_buffer(&gpu.proj_buf, 0, bytemuck::cast_slice(&proj_gpu));

                // Upload Pages & PressNeedleState
                let needle_gpu = if let Some(n) = self.press_needle {
                    let st = if n[3] > 0.5 { 3.0 } else if self.press_sew_timer > 0.0 { 2.0 } else { 1.0 };
                    PressNeedleState {
                        pos_state: [hx + n[0], gy + n[1], hz + n[2], st],
                        dir_timer: [0.0, 0.0, 1.0, self.press_sew_timer],
                        target_info: [0, self.press_stack, 0, 1],
                        ..Default::default()
                    }
                } else {
                    PressNeedleState::default()
                };
                gpu.queue.write_buffer(&gpu.needles_state_buf, 0, bytemuck::bytes_of(&needle_gpu));

                let mut page_gpu = [GpuPage::zeroed(); MAX_DEV_PAGES];
                for (i, p) in self.pages.iter().take(MAX_DEV_PAGES).enumerate() {
                    let px = hx + p.x;
                    let pz = hz + p.z;
                    let py = self.world.get_height_at(px, pz) + p.y;
                    page_gpu[i] = GpuPage {
                        pos_scale: [px, py, pz, 1.0],
                        vel_life: [p.vx, p.vy, p.vz, 10.0],
                        rot_meta: [0.0, i as f32 * 0.7, 0.0, (i % 6) as f32],
                    };
                }
                gpu.queue.write_buffer(&gpu.pages_buf, 0, bytemuck::cast_slice(&page_gpu));

                // Pack diorama instances (boxes, cyls, rings)
                let box_cnt = self.buckets.boxes.len().min(4096) as u32;
                let cyl_cnt = self.buckets.cyls.len().min(4096usize.saturating_sub(box_cnt as usize)) as u32;
                let ring_cnt = self.buckets.rings.len().min(4096usize.saturating_sub((box_cnt + cyl_cnt) as usize)) as u32;
                let mut packed_diorama: Vec<BoxInstance> = Vec::with_capacity((box_cnt + cyl_cnt + ring_cnt) as usize);
                packed_diorama.extend_from_slice(&self.buckets.boxes[..box_cnt as usize]);
                packed_diorama.extend_from_slice(&self.buckets.cyls[..cyl_cnt as usize]);
                packed_diorama.extend_from_slice(&self.buckets.rings[..ring_cnt as usize]);
                if !packed_diorama.is_empty() {
                    gpu.queue.write_buffer(&gpu.diorama_inst_buf, 0, bytemuck::cast_slice(&packed_diorama));
                }

                let frame = match gpu.surface.get_current_texture() {
                    Ok(f) => f,
                    Err(_) => return,
                };
                let view = frame.texture.create_view(&Default::default());
                let mut enc = gpu.device.create_command_encoder(&Default::default());

                // 1. Directional Sun Shadow Pass
                {
                    let mut srp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("dev_shadow_pass"),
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
                    if box_cnt + cyl_cnt + ring_cnt > 0 {
                        srp.set_pipeline(&gpu.shadow_map.diorama_pipeline);
                        srp.set_bind_group(0, &gpu.shadow_map.pass_bg, &[]);
                        srp.set_vertex_buffer(1, gpu.diorama_inst_buf.slice(..));
                        if box_cnt > 0 {
                            srp.set_vertex_buffer(0, gpu.cube_vbuf.slice(..));
                            srp.draw(0..CUBE_VERTS.len() as u32, 0..box_cnt);
                        }
                        if cyl_cnt > 0 {
                            srp.set_vertex_buffer(0, gpu.cyl_vbuf.slice(..));
                            srp.draw(0..gpu.cyl_vert_count, box_cnt..(box_cnt + cyl_cnt));
                        }
                        if ring_cnt > 0 {
                            srp.set_vertex_buffer(0, gpu.ring_vbuf.slice(..));
                            srp.draw(0..gpu.ring_vert_count, (box_cnt + cyl_cnt)..(box_cnt + cyl_cnt + ring_cnt));
                        }
                    }
                    if tower_count > 0 {
                        srp.set_pipeline(&gpu.shadow_map.towers_pipeline);
                        srp.set_bind_group(0, &gpu.shadow_map.pass_bg, &[]);
                        srp.set_bind_group(1, &gpu.t_bg, &[]);
                        srp.set_vertex_buffer(0, gpu.vbuf.slice(..));
                        srp.draw(0..6, 0..tower_count);
                    }
                    if book_count > 0 {
                        srp.set_pipeline(&gpu.shadow_map.books_pipeline);
                        srp.set_bind_group(0, &gpu.shadow_map.pass_bg, &[]);
                        srp.set_bind_group(1, &gpu.b_bg, &[]);
                        srp.set_vertex_buffer(0, gpu.vbuf.slice(..));
                        srp.draw(0..6, 0..book_count as u32);
                    }
                }

                // 2. Main Pass
                {
                    let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: None,
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                            view: &view,
                            resolve_target: None,
                            ops: wgpu::Operations {
                                load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.14, g: 0.18, b: 0.22, a: 1.0 }),
                                store: wgpu::StoreOp::Store,
                            },
                        })],
                        depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                            view: &gpu.depth_view,
                            depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Discard }),
                            stencil_ops: None,
                        }),
                        ..Default::default()
                    });
                    if gpu.terrain_vert_count > 0 {
                        rp.set_pipeline(&gpu.terrain_pipe);
                        rp.set_bind_group(0, &gpu.terrain_bg, &[]);
                        rp.set_bind_group(1, &gpu.shadow_map.recv_bg, &[]);
                        rp.set_vertex_buffer(0, gpu.terrain_vbuf.slice(..));
                        rp.draw(0..gpu.terrain_vert_count, 0..1);
                    }
                    if box_cnt + cyl_cnt + ring_cnt > 0 {
                        rp.set_pipeline(&gpu.diorama_pipe);
                        rp.set_bind_group(0, &gpu.terrain_bg, &[]);
                        rp.set_bind_group(1, &gpu.shadow_map.recv_bg, &[]);
                        rp.set_vertex_buffer(1, gpu.diorama_inst_buf.slice(..));
                        if box_cnt > 0 {
                            rp.set_vertex_buffer(0, gpu.cube_vbuf.slice(..));
                            rp.draw(0..CUBE_VERTS.len() as u32, 0..box_cnt);
                        }
                        if cyl_cnt > 0 {
                            rp.set_vertex_buffer(0, gpu.cyl_vbuf.slice(..));
                            rp.draw(0..gpu.cyl_vert_count, box_cnt..(box_cnt + cyl_cnt));
                        }
                        if ring_cnt > 0 {
                            rp.set_vertex_buffer(0, gpu.ring_vbuf.slice(..));
                            rp.draw(0..gpu.ring_vert_count, (box_cnt + cyl_cnt)..(box_cnt + cyl_cnt + ring_cnt));
                        }
                    }
                    rp.set_vertex_buffer(0, gpu.vbuf.slice(..));
                    if tower_count > 0 {
                        rp.set_pipeline(&gpu.t_pipe);
                        rp.set_bind_group(0, &gpu.t_bg, &[]);
                        rp.draw(0..6, 0..tower_count);
                    }
                    if book_count > 0 {
                        rp.set_pipeline(&gpu.b_pipe);
                        rp.set_bind_group(0, &gpu.b_bg, &[]);
                        rp.draw(0..6, 0..book_count as u32);
                    }
                    rp.set_pipeline(&gpu.proj_pipe);
                    rp.set_bind_group(0, &gpu.proj_bg, &[]);
                    rp.draw(0..24, 0..MAX_DEV_PROJS as u32);

                    rp.set_pipeline(&gpu.pages_pipe);
                    rp.set_bind_group(0, &gpu.pages_bg, &[]);
                    rp.draw(0..48, 0..MAX_DEV_PAGES as u32);

                    rp.set_pipeline(&gpu.needles_pipe);
                    rp.set_bind_group(0, &gpu.needles_bg, &[]);
                    rp.draw(0..126, 0..1);
                }

                let paint_jobs = self.egui_ctx.tessellate(full_out.shapes, full_out.pixels_per_point);
                let sd = ScreenDescriptor {
                    size_in_pixels: [gpu.config.width, gpu.config.height],
                    pixels_per_point: win.scale_factor() as f32,
                };
                let mut enc2 = gpu.device.create_command_encoder(&Default::default());
                let gpu_mut = self.gpu.as_mut().unwrap();
                for (id, delta) in &full_out.textures_delta.set {
                    gpu_mut.egui_renderer.update_texture(&gpu_mut.device, &gpu_mut.queue, *id, delta);
                }
                gpu_mut.egui_renderer.update_buffers(&gpu_mut.device, &gpu_mut.queue, &mut enc2, &paint_jobs, &sd);
                {
                    let rp = enc2.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: None,
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                            view: &view,
                            resolve_target: None,
                            ops: wgpu::Operations { load: wgpu::LoadOp::Load, store: wgpu::StoreOp::Store },
                        })],
                        depth_stencil_attachment: None,
                        ..Default::default()
                    });
                    let mut rp = rp.forget_lifetime();
                    gpu_mut.egui_renderer.render(&mut rp, &paint_jobs, &sd);
                }
                for id in &full_out.textures_delta.free {
                    gpu_mut.egui_renderer.free_texture(id);
                }
                gpu_mut.queue.submit([enc.finish(), enc2.finish()]);
                frame.present();
                win.request_redraw();
            }
            _ => {}
        }
    }
}

fn main() {
    if !Path::new("assets/atlas_towers.png").exists() {
        eprintln!("Run bake_sprites first!");
    }
    let event_loop = EventLoop::new().expect("event_loop");
    event_loop.set_control_flow(ControlFlow::Poll);
    let mut app = DevApp::new();
    event_loop.run_app(&mut app).expect("run");
}
