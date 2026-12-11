#![allow(dead_code)]

mod gpu;
mod render;
mod sim;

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
    build_static_decor, gather_dynamic_instances, hex_rgba, BoxInstance, PendingTilePreview,
    RisingChunkAnim, SceneBuckets, VfxSystem,
};
use render::grass::GrassRenderer;
use render::postfx::PostFx;
use render::sky_clouds::SkyAndClouds;
use render::terrain_mesh::{build_world_terrain_mesh, TerrainVertex};
use render::towers_2d::Towers2DRenderer;
use render::trees::TreeRenderer;
use sim::book_specs::{make_gpu_book, BookTypeId};
use sim::rng::Mulberry32;
use sim::stories::{generate_story_fragment, is_story_compatible, StoryFragment};
use sim::towers::{
    tower_spec, TargetMode, TowerManager, TowerTypeId, PAGES_PER_BOUND_STORY, TOWER_ORDER,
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
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct CubeVertex {
    pos: [f32; 3],
    normal: [f32; 3],
}

const CUBE_VERTS: &[CubeVertex] = &[
    CubeVertex { pos: [-0.5, -0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], normal: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], normal: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], normal: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], normal: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], normal: [-1.0, 0.0, 0.0] },
];

fn build_oct_cylinder_verts() -> Vec<CubeVertex> {
    let mut v = Vec::new();
    let sides = 24usize;
    for i in 0..sides {
        let a0 = (i as f32 / sides as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / sides as f32) * std::f32::consts::TAU;
        let (x0, z0) = (a0.cos() * 0.5, a0.sin() * 0.5);
        let (x1, z1) = (a1.cos() * 0.5, a1.sin() * 0.5);
        let n0 = [a0.cos(), 0.0, a0.sin()];
        let n1 = [a1.cos(), 0.0, a1.sin()];
        v.push(CubeVertex { pos: [x0, -0.5, z0], normal: n0 });
        v.push(CubeVertex { pos: [x1, -0.5, z1], normal: n1 });
        v.push(CubeVertex { pos: [x1, 0.5, z1], normal: n1 });
        v.push(CubeVertex { pos: [x0, -0.5, z0], normal: n0 });
        v.push(CubeVertex { pos: [x1, 0.5, z1], normal: n1 });
        v.push(CubeVertex { pos: [x0, 0.5, z0], normal: n0 });
        v.push(CubeVertex { pos: [0.0, 0.5, 0.0], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [x1, 0.5, z1], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [x0, 0.5, z0], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [0.0, -0.5, 0.0], normal: [0.0, -1.0, 0.0] });
        v.push(CubeVertex { pos: [x0, -0.5, z0], normal: [0.0, -1.0, 0.0] });
        v.push(CubeVertex { pos: [x1, -0.5, z1], normal: [0.0, -1.0, 0.0] });
    }
    v
}

fn build_cone_verts() -> Vec<CubeVertex> {
    let mut v = Vec::new();
    let sides = 24usize;
    let r_top = 0.22_f32;
    let r_bot = 0.52_f32;
    for i in 0..sides {
        let a0 = (i as f32 / sides as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / sides as f32) * std::f32::consts::TAU;
        let (c0, s0) = (a0.cos(), a0.sin());
        let (c1, s1) = (a1.cos(), a1.sin());
        let n0 = normalize3([c0, 0.30, s0]);
        let n1 = normalize3([c1, 0.30, s1]);
        v.push(CubeVertex { pos: [c0 * r_bot, -0.5, s0 * r_bot], normal: n0 });
        v.push(CubeVertex { pos: [c1 * r_bot, -0.5, s1 * r_bot], normal: n1 });
        v.push(CubeVertex { pos: [c1 * r_top, 0.5, s1 * r_top], normal: n1 });
        v.push(CubeVertex { pos: [c0 * r_bot, -0.5, s0 * r_bot], normal: n0 });
        v.push(CubeVertex { pos: [c1 * r_top, 0.5, s1 * r_top], normal: n1 });
        v.push(CubeVertex { pos: [c0 * r_top, 0.5, s0 * r_top], normal: n0 });
        v.push(CubeVertex { pos: [0.0, 0.5, 0.0], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [c1 * r_top, 0.5, s1 * r_top], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [c0 * r_top, 0.5, s0 * r_top], normal: [0.0, 1.0, 0.0] });
        v.push(CubeVertex { pos: [0.0, -0.5, 0.0], normal: [0.0, -1.0, 0.0] });
        v.push(CubeVertex { pos: [c0 * r_bot, -0.5, s0 * r_bot], normal: [0.0, -1.0, 0.0] });
        v.push(CubeVertex { pos: [c1 * r_bot, -0.5, s1 * r_bot], normal: [0.0, -1.0, 0.0] });
    }
    v
}

fn build_low_sphere_verts() -> Vec<CubeVertex> {
    let mut v = Vec::new();
    let rings = 12usize;
    let segs = 20usize;
    for r in 0..rings {
        let t0 = (r as f32 / rings as f32) * std::f32::consts::PI;
        let t1 = ((r + 1) as f32 / rings as f32) * std::f32::consts::PI;
        for s in 0..segs {
            let p0 = (s as f32 / segs as f32) * std::f32::consts::TAU;
            let p1 = ((s + 1) as f32 / segs as f32) * std::f32::consts::TAU;
            let pt = |t: f32, p: f32| -> CubeVertex {
                let n = [t.sin() * p.cos(), t.cos(), t.sin() * p.sin()];
                CubeVertex { pos: [n[0] * 0.5, n[1] * 0.5, n[2] * 0.5], normal: n }
            };
            let a = pt(t0, p0);
            let b = pt(t0, p1);
            let c = pt(t1, p1);
            let d = pt(t1, p0);
            v.push(a);
            v.push(b);
            v.push(c);
            v.push(a);
            v.push(c);
            v.push(d);
        }
    }
    v
}

fn build_ring_verts() -> Vec<CubeVertex> {
    let mut v = Vec::new();
    let major = 32usize;
    let minor = 10usize;
    let r_maj = 0.96_f32;
    let r_min = 0.09_f32;
    let pt = |u: f32, w: f32| -> CubeVertex {
        let cu = u.cos();
        let su = u.sin();
        let cw = w.cos();
        let sw = w.sin();
        let rr = r_maj + r_min * cw;
        CubeVertex {
            pos: [rr * cu, r_min * sw, rr * su],
            normal: [cw * cu, sw, cw * su],
        }
    };
    for i in 0..major {
        let u0 = (i as f32 / major as f32) * std::f32::consts::TAU;
        let u1 = ((i + 1) as f32 / major as f32) * std::f32::consts::TAU;
        for j in 0..minor {
            let w0 = (j as f32 / minor as f32) * std::f32::consts::TAU;
            let w1 = ((j + 1) as f32 / minor as f32) * std::f32::consts::TAU;
            let a = pt(u0, w0);
            let b = pt(u1, w0);
            let c = pt(u1, w1);
            let d = pt(u0, w1);
            v.push(a);
            v.push(b);
            v.push(c);
            v.push(a);
            v.push(c);
            v.push(d);
        }
    }
    v
}

fn build_faceted_rock_verts() -> Vec<CubeVertex> {
    let phi = (1.0 + 5.0_f32.sqrt()) * 0.5;
    let raw: [[f32; 3]; 12] = [
        [-1.0, phi, 0.0], [1.0, phi, 0.0], [-1.0, -phi, 0.0], [1.0, -phi, 0.0],
        [0.0, -1.0, phi], [0.0, 1.0, phi], [0.0, -1.0, -phi], [0.0, 1.0, -phi],
        [phi, 0.0, -1.0], [phi, 0.0, 1.0], [-phi, 0.0, -1.0], [-phi, 0.0, 1.0],
    ];
    let mut verts = [[0.0_f32; 3]; 12];
    for (i, p) in raw.iter().enumerate() {
        let n = normalize3(*p);
        let jitter = 0.78 + ((i as f32 * 2.37).sin() * 0.5 + 0.5) * 0.34;
        let y_flat = if n[1] < -0.2 { 0.72 } else { 1.0 };
        verts[i] = [n[0] * 0.5 * jitter, n[1] * 0.5 * jitter * y_flat, n[2] * 0.5 * jitter];
    }
    let faces: [[usize; 3]; 20] = [
        [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
        [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
        [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
        [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ];
    let mut out = Vec::with_capacity(60);
    for [ia, ib, ic] in faces {
        let (a, b, c) = (verts[ia], verts[ib], verts[ic]);
        let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let n = normalize3(cross3(ab, ac));
        out.push(CubeVertex { pos: a, normal: n });
        out.push(CubeVertex { pos: b, normal: n });
        out.push(CubeVertex { pos: c, normal: n });
    }
    out
}

const TERRAIN_SHADER: &str = r#"
struct Uniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>,
    cam_pos: vec4<f32>,
    rise_chunks: array<vec4<f32>, 4>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) world_pos: vec3<f32>,
    @location(3) rise_alpha: f32,
};

@vertex
fn vs_main(@location(0) pos: vec3<f32>, @location(1) normal: vec3<f32>, @location(2) color: vec3<f32>) -> VsOut {
    var wp = pos;
    var r_alpha = 1.0;
    for (var i = 0u; i < 4u; i = i + 1u) {
        let rc = u.rise_chunks[i];
        if (rc.w > 0.01) {
            let dx = abs(pos.x - rc.x);
            let dz = abs(pos.z - rc.y);
            if (dx <= 6.1 && dz <= 6.1) {
                let cell = floor(pos.xz * 0.5);
                let h = fract(sin(dot(cell, vec2<f32>(12.9898, 78.233))) * 43758.5453);
                let delay = h * 0.36;
                let lt = clamp((rc.z - delay) / max(rc.w - delay, 0.2), 0.0, 1.0);
                let inv = 1.0 - lt;
                let ease = 1.0 - inv * inv * inv;
                wp.y -= (1.0 - ease) * 5.8;
                r_alpha = clamp(lt * 1.6, 0.0, 1.0);
            }
        }
    }
    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.color = color;
    out.normal = normal;
    out.world_pos = pos;
    out.rise_alpha = r_alpha;
    return out;
}

fn hash21(p: vec2<f32>) -> f32 {
    let q = fract(p * vec2<f32>(123.34, 456.21));
    let r = q + dot(q, q + 45.32);
    return fract(r.x * r.y);
}

fn vnoise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let sun = normalize(vec3<f32>(0.55, 0.80, 0.35));
    let rim = normalize(vec3<f32>(-0.55, 0.45, -0.50));
    let n = normalize(in.normal);
    let ndl = max(dot(n, sun), 0.0);
    let ndr = max(dot(n, rim), 0.0);
    let wp = in.world_pos;

    var base = in.color;
    let is_top = smoothstep(0.55, 0.80, n.y);
    let is_grass = smoothstep(0.02, 0.14, in.color.g - in.color.r) * is_top;

    if (is_grass > 0.05) {
        let macro_n = vnoise(wp.xz * 0.24);
        let mid_n = vnoise(wp.xz * 1.15);
        let fine_n = vnoise(wp.xz * 4.6 + vec2<f32>(mid_n * 0.8, -mid_n * 0.6));
        let wdir = normalize(u.time_pad.yz + vec2<f32>(0.001, 0.0));
        let wspd = u.time_pad.w;
        let proj = dot(wp.xz, wdir);
        let wave = sin(proj * 0.32 - u.time_pad.x * (1.7 + wspd * 0.95) + macro_n * 2.2) * 0.5 + 0.5;
        let lush_warm = base * vec3<f32>(1.12, 1.06, 0.86);
        let lush_cool = base * vec3<f32>(0.84, 0.98, 0.88);
        var meadow = mix(lush_cool, lush_warm, macro_n * 0.72 + mid_n * 0.28);
        meadow = meadow * (0.88 + fine_n * 0.22);
        meadow = meadow * (0.94 + wave * 0.13);
        base = mix(base, meadow, is_grass);
    } else if (is_top > 0.5) {
        let grain = vnoise(wp.xz * 3.4) * 0.6 + vnoise(wp.xz * 8.5) * 0.4;
        base = base * (0.91 + grain * 0.16);
    } else {
        let strata = sin(wp.y * 4.2 + vnoise(wp.xz * 0.55) * 2.4) * 0.5 + 0.5;
        base = base * (0.84 + strata * 0.24);
    }

    let lit = base * (0.44 + ndl * 0.72) + vec3<f32>(0.10, 0.14, 0.20) * ndr;
    if (in.rise_alpha < 0.02) {
        discard;
    }
    return vec4<f32>(lit, in.rise_alpha);
}
"#;

const BOX_SHADER: &str = r#"
struct Uniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>,
    cam_pos: vec4<f32>,
    rise_chunks: array<vec4<f32>, 4>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec4<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) emissive: f32,
    @location(3) local_pos: vec3<f32>,
    @location(4) style_id: f32,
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
    @location(2) inst_pos: vec4<f32>,
    @location(3) inst_scale_yaw: vec4<f32>,
    @location(4) inst_rot_xz: vec4<f32>,
    @location(5) inst_col: vec4<f32>,
) -> VsOut {
    let scaled = pos * inst_scale_yaw.xyz;
    let pitched = rot_x(scaled, inst_rot_xz.x);
    let rolled = rot_z(pitched, inst_rot_xz.y);
    let rotated = rot_y(rolled, inst_scale_yaw.w);
    let n_rot = rot_y(rot_z(rot_x(normal, inst_rot_xz.x), inst_rot_xz.y), inst_scale_yaw.w);
    let wp = rotated + inst_pos.xyz;

    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.color = inst_col;
    out.normal = n_rot;
    out.emissive = inst_rot_xz.z;
    out.local_pos = pos;
    out.style_id = inst_rot_xz.w;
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
    let fres = pow(1.0 - max(dot(n, v), 0.0), 3.2);
    let hemi = 0.34 + 0.22 * (n.y * 0.5 + 0.5);

    var base = in.color.rgb;
    var extra_em = in.emissive;
    var spec_pow = 18.0;
    var spec_str = 0.08;
    var metalness = 0.0;

    if (in.style_id > 0.5 && in.style_id < 1.5) {
        let lp = in.local_pos;
        let grain = sin(lp.x * 58.0 + lp.y * 44.0) * cos(lp.z * 52.0 - lp.y * 36.0) * 0.07;
        base = base * (0.93 + grain);
        spec_pow = 26.0;
        spec_str = 0.22;
        if (lp.z > 0.46 || lp.z < -0.46) {
            let rib = step(0.84, fract((lp.y + 0.5) * 5.0));
            let title_box = step(abs(lp.y - 0.14), 0.13) * step(abs(lp.x), 0.32);
            let stamp = step(0.75, sin(lp.y * 26.0) * cos(lp.x * 22.0)) * title_box;
            let foil = max(rib, stamp);
            if (foil > 0.5) {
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
    } else if (in.style_id > 1.5 && in.style_id < 2.5) {
        let pages = step(0.55, fract((in.local_pos.x + 0.5) * 18.0));
        base = base * (0.86 + pages * 0.14);
        spec_str = 0.04;
    } else if (in.style_id > 2.5 && in.style_id < 3.5) {
        let lp = in.local_pos;
        if (lp.y > 0.45) {
            let p = lp.xz * 2.0;
            let r = length(p);
            let ang = atan2(p.y, p.x);
            let ring1 = 1.0 - smoothstep(0.015, 0.032, abs(r - 0.86));
            let ring2 = 1.0 - smoothstep(0.015, 0.030, abs(r - 0.74));
            let glyph_band = step(0.75, r) * step(r, 0.85) * step(0.45, sin(ang * 24.0) * cos(r * 45.0));
            let rune = clamp(ring1 + ring2 * 0.8 + glyph_band, 0.0, 1.0);
            if (rune > 0.2) {
                let pulse = 0.65 + 0.35 * sin(u.time_pad.x * 2.6 + ang * 4.0);
                base = mix(base, vec3<f32>(0.96, 0.74, 0.24), rune * 0.85);
                extra_em += rune * (0.45 * pulse + in.emissive * 1.4);
            }
        }
    } else if (in.style_id > 3.5 && in.style_id < 4.5) {
        let p = in.local_pos.xy * 2.0;
        let r = length(p);
        let ang = atan2(p.y, p.x);
        let swirl = sin(ang * 4.0 + r * 10.0 - u.time_pad.x * 5.2) * 0.5 + 0.5;
        let spiral2 = cos(ang * 3.0 - r * 7.5 - u.time_pad.x * 3.4) * 0.5 + 0.5;
        let core = exp(-r * 2.2);
        base = mix(vec3<f32>(0.24, 0.08, 0.42), vec3<f32>(0.88, 0.48, 1.0), swirl * 0.65 + spiral2 * 0.35);
        base = mix(base, vec3<f32>(1.0, 0.88, 0.55), core * 0.85);
        extra_em += 0.55 + swirl * 0.45 + core * 0.65;
    } else if (in.style_id > 4.5 && in.style_id < 5.5) {
        let brush = sin(in.local_pos.y * 62.0 + in.local_pos.x * 14.0) * 0.05;
        base = base * (0.95 + brush);
        spec_pow = 42.0;
        spec_str = 0.78;
        metalness = 0.82;
    } else if (in.style_id > 5.5) {
        let shimmer = 0.5 + 0.5 * sin(u.time_pad.x * 3.6 + in.local_pos.y * 12.0);
        base = mix(base, vec3<f32>(0.72, 0.94, 1.0), fres * 0.65 + shimmer * 0.12);
        spec_pow = 64.0;
        spec_str = 0.95;
        extra_em += fres * 0.35;
    }

    let spec = pow(ndh, spec_pow) * spec_str;
    let spec_col = mix(vec3<f32>(1.0, 0.96, 0.88), base * 1.4, metalness);
    let env_rim = mix(vec3<f32>(0.55, 0.68, 0.85), base * 1.35, metalness) * fres * (0.18 + metalness * 0.35);
    let lit = base * (hemi + ndl * 0.62 + extra_em) + spec_col * spec + env_rim;
    return vec4<f32>(lit, in.color.a);
}
"#;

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

        let uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("scene_ubuf"),
            contents: bytemuck::bytes_of(&SceneUniforms {
                view_proj: [[0.0; 4]; 4],
                time_pad: [0.0; 4],
                cam_pos: [0.0, 20.0, 20.0, 1.0],
                rise_chunks: [[0.0; 4]; 4],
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
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buf.as_entire_binding(),
            }],
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[&bgl],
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
            source: wgpu::ShaderSource::Wgsl(BOX_SHADER.into()),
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

        let mut decor = SceneBuckets::with_capacity(1024);
        build_static_decor(world, &mut decor, MAX_BOX_INSTANCES / 2);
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

        self.grass.rebuild(&self.queue, world, skip_chunks);
        self.trees.rebuild(&self.queue, world, skip_chunks);
        self.world_grid.upload_world(&self.queue, world);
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
    vfx: VfxSystem,
    dyn_instances: SceneBuckets,
    target: [f32; 3],
    yaw: f32,
    pitch: f32,
    dist: f32,
    speed: f32,
    paused: bool,
    selected_build: Option<TowerTypeId>,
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
    current_fps: u32,
    terrain_dirty: bool,
}

fn starter_stories(next_uid: &mut u32, rng: &mut Mulberry32) -> Vec<StoryFragment> {
    vec![
        generate_story_fragment(next_uid, rng, None),
        generate_story_fragment(next_uid, rng, None),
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
            vfx: VfxSystem::new(seed),
            dyn_instances: SceneBuckets::with_capacity(MAX_BOX_INSTANCES),
            target: [2.0, 1.0, -2.0],
            yaw: std::f32::consts::FRAC_PI_4,
            pitch: 0.65,
            dist: 34.0,
            speed: 1.0,
            paused: false,
            selected_build: None,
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
            current_fps: 60,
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
        self.victory_reached = false;
        self.alive_books = 0;
        self.active_pages_gpu = 0;
        self.active_proj_gpu = 0;
        self.active_waterfalls_gpu = 0;
        self.gpu_reset_needed = true;

        self.vfx = VfxSystem::new(new_seed);
        self.target = [2.0, 1.0, -2.0];
        self.yaw = std::f32::consts::FRAC_PI_4;
        self.pitch = 0.65;
        self.dist = 34.0;
        self.paused = false;
        self.selected_build = None;
        self.selected_tower_idx = None;
        self.active_story_slot = None;
        self.last_hovered_story_uid = None;
        self.viewing_story_bag = false;
        self.preview_range = None;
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

            if let Some(tid) = self.selected_build {
                let cost = TowerManager::effective_build_cost(&self.world, tid, gx, gz);
                if self.gold >= cost && self.world.can_build_at_cell(gx, gz) {
                    if self.towers.place_tower(&mut self.world, tid, gx, gz, Some(cost)).is_some() {
                        self.gold -= cost;
                        self.ob_done[0] = true;
                        let wy_t = self.world.get_height_at(wx, wz);
                        self.vfx.spawn_ring(wx, wy_t + 0.16, wz, 2.2, hex_rgba(0xd4a353, 0.85), 0.42);
                        self.vfx.emit_sparks(wx, wy_t + 0.35, wz, 10);
                        self.vfx.add_shake(0.10);
                        self.selected_tower_idx = Some(self.towers.towers.len() - 1);
                        self.active_story_slot = None;
                        self.viewing_story_bag = false;
                        self.terrain_dirty = true;
                    }
                }
            } else if near_great_book {
                self.inspecting_great_book = true;
                self.selected_tower_idx = None;
                self.active_story_slot = None;
                self.viewing_story_bag = false;
            } else if let Some(idx) = self.towers.towers.iter().position(|t| t.gx == gx && t.gz == gz) {
                self.selected_tower_idx = Some(idx);
                self.active_story_slot = None;
                self.viewing_story_bag = false;
                self.inspecting_great_book = false;
            } else {
                self.selected_tower_idx = None;
                self.active_story_slot = None;
                self.viewing_story_bag = false;
                self.inspecting_great_book = false;
            }
        }
    }

    fn apply_gpu_telemetry(&mut self, tel: gpu::types::GpuTelemetry) {
        self.alive_books = tel.alive_books;
        self.active_pages_gpu = tel.pages_active;
        self.active_proj_gpu = tel.projectiles_active;
        self.active_waterfalls_gpu = tel.waterfalls_active;

        if tel.gold_delta > 0 {
            self.gold += tel.gold_delta;
        }
        if tel.kills_delta > 0 {
            self.waves.total_killed += tel.kills_delta;
        }
        if tel.pages_harvested_delta > 0 {
            self.pages = (self.pages + tel.pages_harvested_delta).min(self.world.great_book.max_pages);
            // Bookbinder Presses bind harvested loose battlefield pages into new Stories!
            let mut press_count = 0u32;
            for t in &self.towers.towers {
                if !t.sold && t.type_id == TowerTypeId::Press {
                    press_count += 1;
                }
            }
            if press_count > 0 {
                let per_press = (tel.pages_harvested_delta / press_count).max(1);
                for t in &mut self.towers.towers {
                    if t.sold || t.type_id != TowerTypeId::Press {
                        continue;
                    }
                    t.bind_progress += per_press;
                    if t.bind_progress >= PAGES_PER_BOUND_STORY {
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
                            self.vfx.spawn_popup(t.wx, t.wy + 2.4, t.wz, "+1 Tome (+10 Pages / +30 Bm)".into(), [242, 207, 131]);
                        }
                        self.vfx.spawn_ring(t.wx, t.wy + 0.5, t.wz, 3.8, hex_rgba(0xffd269, 0.85), 0.65);
                    }
                }
            }
        }
        if tel.heart_damage_delta > 0 && !self.game_over {
            self.pages = self.pages.saturating_sub(tel.heart_damage_delta);
            self.vfx.add_shake((tel.heart_damage_delta as f32 * 0.12).min(0.55));
            self.vfx.spawn_popup(
                self.world.heart_x,
                self.world.great_book.summit_y + 0.6,
                self.world.heart_z,
                format!("-{} Pages", tel.heart_damage_delta),
                [255, 108, 100],
            );
            if self.pages == 0 {
                self.game_over = true;
            }
        }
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
                                self.selected_build = None;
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
                                    self.active_story_slot = Some(0);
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

                        // GPU Swarm live telemetry readout
                        stat_pill().show(ui, |ui| {
                            ui.label(
                                egui::RichText::new(format!(
                                    "GPU: {} Books · {} Pg · {}Wf",
                                    self.alive_books, self.active_pages_gpu, self.active_waterfalls_gpu
                                ))
                                .color(emerald)
                                .strong()
                                .size(11.5),
                            );
                        });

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
                        ui.label(ob_step(self.ob_done[0], "1. Build a Tower [1-7] on a ridge"));
                        ui.label(ob_step(self.ob_done[1], "2. Press Space to start Wave 1"));
                        ui.label(ob_step(self.ob_done[2], "3. Click a Tower -> inscribe a Story"));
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
            let role_tint = |tid: TowerTypeId| -> (u8, u8, u8) {
                match tid {
                    TowerTypeId::Catalog => (232, 184, 86),
                    TowerTypeId::Bookshelf => (217, 130, 69),
                    TowerTypeId::Press => (224, 90, 109),
                    TowerTypeId::Inkwell => (82, 178, 240),
                    TowerTypeId::Lamp => (245, 211, 91),
                    TowerTypeId::Glue => (184, 207, 76),
                    TowerTypeId::Relay => (182, 126, 242),
                }
            };
            egui::Area::new(egui::Id::new("tower_dock"))
                .anchor(egui::Align2::CENTER_BOTTOM, egui::vec2(0.0, -10.0))
                .default_width(820.0)
                .show(&ctx, |ui| {
                    oak_panel().show(ui, |ui| {
                        ui.vertical_centered(|ui| {
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing.x = 6.0;
                                for (idx, &tid) in TOWER_ORDER.iter().enumerate() {
                                    let spec = tower_spec(tid);
                                    let locked = self.world.great_book.tier < spec.unlock_tier;
                                    let selected = self.selected_build == Some(tid);
                                    let affordable = !locked && self.gold >= spec.cost;
                                    let (tr, tg, tb) = role_tint(tid);

                                    let bg = if selected {
                                        egui::Color32::from_rgba_unmultiplied(74, 49, 22, 248)
                                    } else if !affordable {
                                        egui::Color32::from_rgba_unmultiplied(12, 9, 7, 195)
                                    } else {
                                        egui::Color32::from_rgba_unmultiplied(18, 13, 9, 242)
                                    };
                                    let border_col = if selected {
                                        egui::Color32::from_rgb(tr, tg, tb)
                                    } else if affordable {
                                        egui::Color32::from_rgba_unmultiplied(tr, tg, tb, 170)
                                    } else {
                                        egui::Color32::from_rgba_unmultiplied(tr, tg, tb, 52)
                                    };
                                    let stroke_w = if selected { 1.8_f32 } else { 1.1_f32 };

                                    let card_resp = egui::Frame::none()
                                        .fill(bg)
                                        .stroke(egui::Stroke::new(stroke_w, border_col))
                                        .rounding(egui::Rounding::same(8.0))
                                        .inner_margin(egui::Margin::symmetric(8.0, 5.0))
                                        .show(ui, |ui| {
                                            ui.vertical(|ui| {
                                                ui.set_min_width(102.0);
                                                ui.set_max_width(102.0);
                                                let cost_col = if affordable {
                                                    brass
                                                } else if locked {
                                                    muted
                                                } else {
                                                    egui::Color32::from_rgb(214, 106, 98)
                                                };
                                                let name_col = if affordable {
                                                    parchment
                                                } else {
                                                    egui::Color32::from_rgb(138, 126, 110)
                                                };
                                                let role_col = if affordable {
                                                    egui::Color32::from_rgba_unmultiplied(tr, tg, tb, 215)
                                                } else {
                                                    egui::Color32::from_rgb(112, 102, 90)
                                                };
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new(format!("[{}]", idx + 1)).color(muted).size(10.5));
                                                    ui.label(egui::RichText::new(format!("{} Bm", spec.cost)).color(cost_col).strong().size(10.5));
                                                });
                                                ui.label(egui::RichText::new(spec.name).color(name_col).strong().size(11.0));
                                                let role = if locked {
                                                    format!("Req Story {}", spec.unlock_tier)
                                                } else {
                                                    spec.role.to_string()
                                                };
                                                ui.label(egui::RichText::new(role).color(role_col).size(9.5));
                                            });
                                        });

                                    if !locked && card_resp.response.interact(egui::Sense::click()).clicked() {
                                        self.selected_build = if selected { None } else { Some(tid) };
                                        self.selected_tower_idx = None;
                                        self.inspecting_great_book = false;
                                    }
                                }
                            });
                            ui.add_space(3.0);
                            ui.label(
                                egui::RichText::new("Right-Drag / WASD Pan  |  Q/E Rotate  |  Scroll Zoom  |  V Look  |  G Great Book  |  1-7 Build")
                                    .color(muted)
                                    .size(10.5),
                            );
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

        // 4. Right-side Great Book / Tower Inspector + Story Picker + Sticky Left Comparison
        if self.inspecting_great_book {
            egui::Area::new(egui::Id::new("great_book_inspector"))
                .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-12.0, 72.0))
                .show(&ctx, |ui| {
                    oak_panel().show(ui, |ui| {
                        ui.set_width(276.0);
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

                let build_story_badges = |st: StoryFragment| -> Vec<(String, egui::Color32)> {
                    let mut badges = Vec::new();
                    let m = st.mods;
                    let red = egui::Color32::from_rgb(255, 122, 114);
                    if (m.dmg_mult - 1.0).abs() > 0.02 {
                        let pct = ((m.dmg_mult - 1.0) * 100.0).round() as i32;
                        badges.push((format!("{:+}% DMG", pct), if pct > 0 { emerald } else { red }));
                    }
                    if (m.rate_mult - 1.0).abs() > 0.02 {
                        let pct = ((m.rate_mult - 1.0) * 100.0).round() as i32;
                        badges.push((format!("{:+}% Rate", pct), if pct > 0 { emerald } else { red }));
                    }
                    if (m.range_mult - 1.0).abs() > 0.02 {
                        let pct = ((m.range_mult - 1.0) * 100.0).round() as i32;
                        badges.push((format!("{:+}% Rng", pct), if pct > 0 { emerald } else { red }));
                    }
                    if (m.kb_mult - 1.0).abs() > 0.02 {
                        let pct = ((m.kb_mult - 1.0) * 100.0).round() as i32;
                        badges.push((format!("{:+}% KB", pct), if pct > 0 { egui::Color32::from_rgb(122, 232, 210) } else { red }));
                    }
                    if m.extra_shots > 0 {
                        badges.push((format!("+{} Shot", m.extra_shots), egui::Color32::from_rgb(120, 198, 255)));
                    }
                    if let Some(fm) = m.force_mag {
                        badges.push((format!("Mag={}", fm), egui::Color32::from_rgb(255, 168, 92)));
                    } else if m.ammo_delta != 0 {
                        badges.push((format!("{:+} Mag", m.ammo_delta), if m.ammo_delta > 0 { brass } else { red }));
                    }
                    if m.apply_glue {
                        badges.push(("Glue Slow".to_string(), egui::Color32::from_rgb(229, 217, 99)));
                    }
                    if m.splash_water {
                        badges.push(("Water".to_string(), egui::Color32::from_rgb(92, 184, 255)));
                    }
                    if m.swell_explode {
                        badges.push(("Ember AoE".to_string(), egui::Color32::from_rgb(255, 134, 68)));
                    } else if m.ignite {
                        badges.push(("Ignite".to_string(), egui::Color32::from_rgb(255, 134, 68)));
                    }
                    if m.grant_anti_air {
                        badges.push(("Anti-Air".to_string(), egui::Color32::from_rgb(206, 148, 255)));
                    }
                    badges
                };

                let render_badge_row = |ui: &mut egui::Ui, badges: &[(String, egui::Color32)]| {
                    ui.horizontal_wrapped(|ui| {
                        ui.spacing_mut().item_spacing = egui::vec2(4.0, 3.0);
                        for (btxt, bcol) in badges {
                            egui::Frame::none()
                                .fill(egui::Color32::from_rgba_unmultiplied(bcol.r(), bcol.g(), bcol.b(), 28))
                                .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(bcol.r(), bcol.g(), bcol.b(), 145)))
                                .rounding(egui::Rounding::same(4.0))
                                .inner_margin(egui::Margin::symmetric(5.0, 1.5))
                                .show(ui, |ui| {
                                    ui.label(egui::RichText::new(btxt).color(*bcol).strong().size(9.5));
                                });
                        }
                    });
                };

                egui::Area::new(egui::Id::new("tower_inspector"))
                    .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-12.0, 72.0))
                    .show(&ctx, |ui| {
                        oak_panel().show(ui, |ui| {
                            ui.set_width(296.0);
                            ui.horizontal(|ui| {
                                ui.vertical(|ui| {
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new(t_name).color(brass).strong().size(15.5));
                                        ui.label(egui::RichText::new(format!("· {}", t_role)).color(muted).size(10.5));
                                    });
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new(biome_name).color(brass).size(10.5));
                                        let h_dmg = (tier as u32) * 15;
                                        let h_rng = (tier as u32) * 12;
                                        let elev_txt = if tier > 0 {
                                            format!("Height +{} (+{}% DMG / +{}% RNG)", tier, h_dmg, h_rng)
                                        } else {
                                            "Ground Level".to_string()
                                        };
                                        ui.label(egui::RichText::new(elev_txt).color(emerald).size(10.0));
                                    });
                                });
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::TOP), |ui| {
                                    if ui.small_button("X").clicked() {
                                        self.selected_tower_idx = None;
                                        self.active_story_slot = None;
                                    }
                                });
                            });
                            ui.add_space(6.0);
                            if is_relay {
                                ui.horizontal(|ui| {
                                    stat_box(ui, "FUNCTION", "Instant Warp".to_string(), parchment);
                                    stat_box(ui, "COVERAGE", "All Nearby".to_string(), parchment);
                                });
                            } else {
                                let dps = if t_type == TowerTypeId::Press {
                                    stats.damage * 1.65
                                } else {
                                    stats.damage * stats.fire_rate * (1 + stats.compiled.extra_shots) as f32
                                };
                                ui.horizontal(|ui| {
                                    stat_box(
                                        ui,
                                        if t_type == TowerTypeId::Press { "BIND BLAST DMG" } else { "DAMAGE / DPS" },
                                        if t_type == TowerTypeId::Press {
                                            format!("{:.0} AoE", dps)
                                        } else {
                                            format!("{:.0}  ({:.0}/s)", stats.damage, dps)
                                        },
                                        parchment,
                                    );
                                    stat_box(ui, "RANGE", format!("{:.1} tiles", stats.range), parchment);
                                });
                                ui.add_space(4.0);
                                ui.horizontal(|ui| {
                                    stat_box(
                                        ui,
                                        "RATE / TARGETING",
                                        format!("{:.2}/s · {}", stats.fire_rate, if stats.anti_air { "Air+Gnd" } else { "Ground" }),
                                        parchment,
                                    );
                                    stat_box(ui, "KNOCKBACK", format!("{:.1}", stats.knockback), parchment);
                                });
                                ui.add_space(5.0);
                                if t_type == TowerTypeId::Press {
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
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new("INSCRIBED STORIES · 3 SLOTS").color(muted).strong().size(10.0));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        ui.label(egui::RichText::new(format!("{} shelved", self.stories.len())).color(brass).size(10.0));
                                    });
                                });
                                ui.add_space(4.0);
                                for (s_idx, slot_opt) in story_slots.iter().enumerate() {
                                    let is_active = self.active_story_slot == Some(s_idx);
                                    let mut do_erase = false;
                                    let slot_id = egui::Id::new(("tower_story_slot", t_idx, s_idx));
                                    let prev_hov = ctx.memory(|m| m.data.get_temp::<bool>(slot_id).unwrap_or(false));
                                    let bg = if is_active {
                                        egui::Color32::from_rgba_unmultiplied(58, 39, 18, 240)
                                    } else if prev_hov {
                                        egui::Color32::from_rgba_unmultiplied(34, 24, 15, 235)
                                    } else {
                                        egui::Color32::from_rgba_unmultiplied(14, 10, 7, 225)
                                    };
                                    let border = if is_active || prev_hov {
                                        brass
                                    } else {
                                        egui::Color32::from_rgba_unmultiplied(212, 163, 83, 105)
                                    };
                                    let resp = ui
                                        .scope_builder(egui::UiBuilder::new().id_salt(slot_id).sense(egui::Sense::click()), |ui| {
                                            egui::Frame::none()
                                                .fill(bg)
                                                .stroke(egui::Stroke::new(if is_active { 1.5_f32 } else { 1.0_f32 }, border))
                                                .rounding(egui::Rounding::same(7.0))
                                                .inner_margin(egui::Margin::symmetric(8.0, 6.0))
                                                .show(ui, |ui| {
                                                    ui.set_min_width(276.0);
                                                    ui.set_max_width(276.0);
                                                    if let Some(st) = slot_opt {
                                                        ui.horizontal(|ui| {
                                                            let c = egui::Color32::from_rgb(
                                                                ((st.color_hex >> 16) & 0xff) as u8,
                                                                ((st.color_hex >> 8) & 0xff) as u8,
                                                                (st.color_hex & 0xff) as u8,
                                                            );
                                                            ui.label(egui::RichText::new(st.title).color(c).strong().size(11.5));
                                                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                                if ui.small_button("Remove").clicked() {
                                                                    do_erase = true;
                                                                }
                                                            });
                                                        });
                                                        let badges = build_story_badges(*st);
                                                        render_badge_row(ui, &badges);
                                                    } else {
                                                        ui.horizontal(|ui| {
                                                            ui.label(
                                                                egui::RichText::new(format!("+ Slot {}: Inscribe a Story", s_idx + 1))
                                                                    .color(if is_active { brass } else { parchment })
                                                                    .strong()
                                                                    .size(11.0),
                                                            );
                                                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                                ui.label(egui::RichText::new(if is_active { "Picking..." } else { "Click" }).color(muted).size(10.0));
                                                            });
                                                        });
                                                    }
                                                });
                                        })
                                        .response
                                        .on_hover_cursor(egui::CursorIcon::PointingHand);
                                    ctx.memory_mut(|m| m.data.insert_temp(slot_id, resp.hovered()));
                                    if do_erase {
                                        if self.stories.len() < self.world.great_book.story_capacity() {
                                            if let Some(rem) = self.towers.erase_story(&self.world, t_idx, s_idx) {
                                                self.stories.push(rem);
                                            }
                                        }
                                    } else if resp.clicked() {
                                        self.active_story_slot = if is_active { None } else { Some(s_idx) };
                                    }
                                    ui.add_space(4.0);
                                }
                            }
                            ui.add_space(4.0);
                            let sell_btn = egui::Button::new(
                                egui::RichText::new(format!("Sell Tower · +{} Bm", sell_val)).color(egui::Color32::from_rgb(255, 156, 150)).strong(),
                            )
                            .fill(egui::Color32::from_rgba_unmultiplied(224, 82, 76, 55))
                            .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_rgba_unmultiplied(224, 82, 76, 140)))
                            .min_size(egui::vec2(280.0, 26.0));
                            if ui.add(sell_btn).clicked() {
                                self.gold += self.towers.sell_tower(&mut self.world, t_idx);
                                self.selected_tower_idx = None;
                                self.active_story_slot = None;
                                self.terrain_dirty = true;
                            }
                        });
                    });

                // Full-Card Clickable Story Picker + Sticky Left Comparison Panel
                if let Some(slot_idx) = self.active_story_slot {
                    let mut pick_uid: Option<u32> = None;
                    let mut first_compat_uid: Option<u32> = None;

                    egui::Area::new(egui::Id::new("story_picker"))
                        .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-326.0, 72.0))
                        .show(&ctx, |ui| {
                            oak_panel().show(ui, |ui| {
                                ui.set_width(296.0);
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new(format!("Inscribe Slot {} · {}", slot_idx + 1, t_name)).color(brass).strong().size(14.5));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        if ui.small_button("X").clicked() {
                                            self.active_story_slot = None;
                                            self.last_hovered_story_uid = None;
                                        }
                                    });
                                });
                                ui.label(egui::RichText::new("Click any compatible card to inscribe · Hover to compare").color(muted).size(11.0));
                                ui.add_space(5.0);
                                egui::ScrollArea::vertical().max_height(430.0).show(ui, |ui| {
                                    if self.stories.is_empty() {
                                        ui.label(egui::RichText::new("Bind 70 pages at a Bookbinder Press to forge new Stories!").color(muted).size(12.0));
                                    } else {
                                        let mut order: Vec<usize> = (0..self.stories.len()).collect();
                                        order.sort_by_key(|&i| if is_story_compatible(self.stories[i].arch_id, t_type) { 0u8 } else { 1u8 });
                                        for i in order {
                                            let st = self.stories[i];
                                            let compat = is_story_compatible(st.arch_id, t_type);
                                            if compat && first_compat_uid.is_none() {
                                                first_compat_uid = Some(st.uid);
                                            }
                                            let can_buy = compat && self.gold >= st.cost;
                                            let c = egui::Color32::from_rgb(
                                                ((st.color_hex >> 16) & 0xff) as u8,
                                                ((st.color_hex >> 8) & 0xff) as u8,
                                                (st.color_hex & 0xff) as u8,
                                            );
                                            let card_id = egui::Id::new(("story_pick_card", st.uid));
                                            let prev_hov = ctx.memory(|m| m.data.get_temp::<bool>(card_id).unwrap_or(false));
                                            let is_selected_preview = self.last_hovered_story_uid == Some(st.uid);
                                            let bg = if !compat {
                                                egui::Color32::from_rgba_unmultiplied(14, 10, 8, 125)
                                            } else if prev_hov && can_buy {
                                                egui::Color32::from_rgba_unmultiplied(54, 37, 19, 245)
                                            } else if is_selected_preview {
                                                egui::Color32::from_rgba_unmultiplied(40, 27, 15, 240)
                                            } else {
                                                egui::Color32::from_rgba_unmultiplied(18, 12, 8, 238)
                                            };
                                            let border = if !compat {
                                                egui::Color32::from_rgba_unmultiplied(110, 84, 68, 55)
                                            } else if prev_hov || is_selected_preview {
                                                c
                                            } else {
                                                egui::Color32::from_rgba_unmultiplied(212, 163, 83, 120)
                                            };
                                            let badges = build_story_badges(st);
                                            let resp = ui
                                                .scope_builder(egui::UiBuilder::new().id_salt(card_id).sense(egui::Sense::click()), |ui| {
                                                    egui::Frame::none()
                                                        .fill(bg)
                                                        .stroke(egui::Stroke::new(if (prev_hov || is_selected_preview) && compat { 1.6_f32 } else { 1.0_f32 }, border))
                                                        .rounding(egui::Rounding::same(8.0))
                                                        .inner_margin(egui::Margin::symmetric(8.0, 6.0))
                                                        .show(ui, |ui| {
                                                            ui.set_min_width(272.0);
                                                            ui.set_max_width(272.0);
                                                            ui.horizontal(|ui| {
                                                                ui.label(egui::RichText::new(st.title).color(if compat { c } else { muted }).strong().size(12.5));
                                                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                                    let cost_col = if self.gold >= st.cost { brass } else { egui::Color32::from_rgb(255, 136, 128) };
                                                                    ui.label(egui::RichText::new(format!("{} Bm", st.cost)).color(cost_col).strong().size(12.0));
                                                                });
                                                            });
                                                            ui.add_space(2.0);
                                                            render_badge_row(ui, &badges);
                                                            if !compat {
                                                                ui.add_space(2.0);
                                                                ui.label(egui::RichText::new(format!("Incompatible ({})", st.compat_label)).color(egui::Color32::from_rgb(235, 132, 126)).size(10.5));
                                                            }
                                                        });
                                                })
                                                .response;
                                            let resp = if can_buy { resp.on_hover_cursor(egui::CursorIcon::PointingHand) } else { resp };
                                            ctx.memory_mut(|m| m.data.insert_temp(card_id, resp.hovered()));
                                            if compat && resp.hovered() {
                                                self.last_hovered_story_uid = Some(st.uid);
                                            }
                                            if can_buy && resp.clicked() {
                                                pick_uid = Some(st.uid);
                                            }
                                            ui.add_space(4.0);
                                        }
                                    }
                                });
                            });
                        });

                    let active_preview_story = self
                        .last_hovered_story_uid
                        .and_then(|uid| self.stories.iter().copied().find(|s| s.uid == uid && is_story_compatible(s.arch_id, t_type)))
                        .or_else(|| first_compat_uid.and_then(|uid| self.stories.iter().copied().find(|s| s.uid == uid)));
                    if let Some(st) = active_preview_story {
                        self.last_hovered_story_uid = Some(st.uid);
                        if let Some(after) = self.towers.preview_tower_stats(t_idx, slot_idx, Some(st)) {
                            self.preview_range = Some(after.range);
                            let c = egui::Color32::from_rgb(
                                ((st.color_hex >> 16) & 0xff) as u8,
                                ((st.color_hex >> 8) & 0xff) as u8,
                                (st.color_hex & 0xff) as u8,
                            );
                            egui::Area::new(egui::Id::new("story_stat_compare"))
                                .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-640.0, 72.0))
                                .show(&ctx, |ui| {
                                    oak_panel().show(ui, |ui| {
                                        ui.set_width(240.0);
                                        ui.label(egui::RichText::new("STAT COMPARISON").color(muted).strong().size(10.5));
                                        ui.label(egui::RichText::new(st.title).color(c).strong().size(14.0));
                                        ui.label(egui::RichText::new(st.snippet).color(muted).italics().size(11.0));
                                        ui.add_space(6.0);
                                        let diff_row = |ui: &mut egui::Ui, lbl: &str, b: f32, a: f32, suffix: &str| {
                                            ui.horizontal(|ui| {
                                                ui.label(egui::RichText::new(lbl).color(muted).size(12.0));
                                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                    let col = if (a - b).abs() < 0.01 {
                                                        parchment
                                                    } else if a > b {
                                                        emerald
                                                    } else {
                                                        egui::Color32::from_rgb(255, 110, 102)
                                                    };
                                                    ui.label(egui::RichText::new(format!("{:.1}{} -> {:.1}{}", b, suffix, a, suffix)).color(col).strong().size(12.0));
                                                });
                                            });
                                        };
                                        diff_row(ui, "Damage", stats.damage, after.damage, "");
                                        diff_row(ui, "Range", stats.range, after.range, "");
                                        diff_row(ui, "Fire Rate", stats.fire_rate, after.fire_rate, "/s");
                                        diff_row(ui, "Knockback", stats.knockback, after.knockback, "");
                                        diff_row(ui, "Magazine", stats.max_ammo as f32, after.max_ammo as f32, "");
                                        ui.add_space(5.0);
                                        let badges = build_story_badges(st);
                                        render_badge_row(ui, &badges);
                                    });
                                });
                        }
                    }

                    if let Some(uid) = pick_uid {
                        if let Some(pos) = self.stories.iter().position(|s| s.uid == uid) {
                            let st = self.stories.remove(pos);
                            self.gold -= st.cost;
                            self.ob_done[2] = true;
                            let replaced = self.towers.inscribe_story(&self.world, t_idx, slot_idx, st);
                            if let Some(old_st) = replaced {
                                self.stories.push(old_st);
                            }
                            let t = &self.towers.towers[t_idx];
                            self.vfx.spawn_ring(t.wx, t.wy + 0.5, t.wz, 2.8, hex_rgba(st.color_hex, 0.90), 0.55);
                            self.vfx.emit_sparks(t.wx, t.wy + 1.4, t.wz, 14);
                            self.vfx.spawn_popup(t.wx, t.wy + 2.6, t.wz, format!("Inscribed {}!", st.title), [242, 207, 131]);
                            self.active_story_slot = None;
                        }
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
                        ui.set_width(264.0);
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
                        egui::ScrollArea::vertical().max_height(400.0).show(ui, |ui| {
                            for st in &self.stories {
                                ui.label(egui::RichText::new(format!("{} ({} Bm) — {}", st.title, st.cost, st.compat_label)).color(parchment).size(11.0));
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
                .filter(|t| !t.sold && !t.spec.is_relay)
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
                        if self.selected_build.is_some() || self.pending_tile.is_some() {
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
                            KeyCode::Digit1 => self.selected_build = Some(TOWER_ORDER[0]),
                            KeyCode::Digit2 => self.selected_build = Some(TOWER_ORDER[1]),
                            KeyCode::Digit3 => self.selected_build = Some(TOWER_ORDER[2]),
                            KeyCode::Digit4 => self.selected_build = Some(TOWER_ORDER[3]),
                            KeyCode::Digit5 => self.selected_build = Some(TOWER_ORDER[4]),
                            KeyCode::Digit6 => self.selected_build = Some(TOWER_ORDER[5]),
                            KeyCode::Digit7 => {
                                if self.world.great_book.tier >= 2 {
                                    self.selected_build = Some(TOWER_ORDER[6]);
                                } else {
                                    self.inspecting_great_book = true;
                                }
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
                                self.selected_build = None;
                                self.selected_tower_idx = None;
                                self.active_story_slot = None;
                            }
                            KeyCode::KeyV => {
                                if let Some(gpu) = &mut self.gpu {
                                    gpu.postfx.cycle_preset(&gpu.device, &gpu.queue, gpu.config.width, gpu.config.height);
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
                                self.selected_build = None;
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
                let real_dt = (now - self.last_frame).as_secs_f32().min(0.05);
                self.last_frame = now;
                self.update_camera(real_dt);
                self.frame_idx = self.frame_idx.wrapping_add(1);

                // Poll non-blocking async telemetry from prior GPU frames
                let tel_opt = if let Some(gpu) = &mut self.gpu {
                    Some(gpu.combat.poll_telemetry(&gpu.device))
                } else {
                    None
                };
                if let Some(tel) = tel_opt {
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
                    let scaled = (real_dt * self.speed).min(0.10);
                    active_sim_dt = scaled;
                    self.sim_time += scaled;
                    if self.world.great_book.rise_anim > 0.0 {
                        self.world.great_book.rise_anim =
                            (self.world.great_book.rise_anim - scaled / 0.85).max(0.0);
                    }
                    if self.world.great_book.shelf_pulse_timer > 0.0 {
                        self.world.great_book.shelf_pulse_timer =
                            (self.world.great_book.shelf_pulse_timer - scaled).max(0.0);
                    }
                    self.towers.step_animations(scaled);

                    if let Some(cleared_w) = self.waves.update(
                        scaled,
                        &self.world,
                        self.alive_books,
                        &mut self.rng,
                        &mut self.spawn_scratch,
                    ) {
                        self.gold += 30 + cleared_w * 10;
                        if cleared_w == 10 && !self.endless_continued {
                            self.victory_reached = true;
                        }
                    }
                    if !self.spawn_scratch.is_empty() {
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
                self.vfx.update(real_dt);
                self.vfx.update_couriers(active_sim_dt, &mut self.world.great_book);
                if active_sim_dt > 0.0
                    && self.alive_books > 0
                    && !self.towers.towers.is_empty()
                    && self.frame_idx % 90 == 0
                {
                    // Trigger Bookshelf blackhole gravity distortion ripples during combat
                    for tw in &self.towers.towers {
                        if !tw.sold && tw.type_id == TowerTypeId::Bookshelf {
                            self.vfx.screen_ripples.push(render::diorama::ScreenRipple {
                                x: tw.wx,
                                y: tw.wy + 1.0,
                                z: tw.wz,
                                life: 0.75,
                                max_life: 0.75,
                                strength: 0.85,
                            });
                            if self.vfx.screen_ripples.len() > 4 {
                                self.vfx.screen_ripples.remove(0);
                            }
                            self.vfx.spawn_ring(tw.wx, tw.wy + 0.6, tw.wz, tw.stats.range, hex_rgba(0x9a6bff, 0.85), 0.55);
                            break;
                        }
                    }
                }
                if active_sim_dt > 0.0
                    && self.alive_books > 0
                    && self.vfx.couriers.len() < self.world.great_book.max_couriers
                    && !self.towers.towers.is_empty()
                    && self.frame_idx % 45 == 0
                {
                    let t_len = self.towers.towers.len();
                    let ti = self.rng.range_usize(t_len);
                    let tw = &self.towers.towers[ti];
                    if !tw.sold {
                        if let Some((slot_idx, sb)) = self.world.great_book.borrow_shelf_book(&mut self.rng) {
                            self.vfx.spawn_courier(
                                slot_idx,
                                [sb.world_x, sb.world_y, sb.world_z],
                                [tw.wx, tw.wy + 1.4, tw.wz],
                                0.55 * self.world.great_book.courier_speed_mult,
                                sb.default_color,
                            );
                        }
                    }
                }

                self.fps_timer += real_dt;
                self.frames += 1;
                if self.fps_timer >= 0.5 {
                    self.current_fps = (self.frames as f32 / self.fps_timer).round() as u32;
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
                    if let Some(gpu) = &self.gpu {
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

                    let hover_build = self.selected_build.and_then(|tid| {
                        ray_to_world_cell(inv_vp, nx, ny, &self.world)
                            .map(|(gx, gz)| (gx, gz, tid, self.world.can_build_at_cell(gx, gz)))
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
                    gpu.postfx.update_ripples(&gpu.queue, &ripple_arr);
                    if run_compute {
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
                                active_combat: if active_sim_dt > 0.0 { 1 } else { 0 },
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
                            gpu.combat.copy_telemetry_to_staging(&mut enc);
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
                                rp.set_vertex_buffer(0, gpu.terrain_vbuf.slice(..));
                                rp.draw(0..gpu.terrain_vert_count, 0..1);
                            }

                            gpu.grass.draw(&mut rp);
                            gpu.trees.draw(&mut rp);

                            rp.set_pipeline(&gpu.box_pipeline);
                            rp.set_bind_group(0, &gpu.bind_group, &[]);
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
    let screenshot_path = args
        .windows(2)
        .find(|w| w[0] == "--screenshot")
        .map(|w| w[1].clone());
    let event_loop = EventLoop::new().expect("event loop");
    event_loop.set_control_flow(ControlFlow::Poll);
    let mut app = App::new(screenshot_path);
    event_loop.run_app(&mut app).expect("run app");
}
