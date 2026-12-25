//! Offline 3D-to-2D Sprite Atlas Baker (`cargo run --bin bake_sprites`).
//! Renders 3D tower models, The Great Book library spire, and 3D monster books
//! into supersampled offscreen wgpu textures and saves anti-aliased RGBA PNG atlases:
//!   - assets/atlas_towers.png (2048x2048: 8 rows x 8 frames @ 256x256)
//!   - assets/atlas_books.png  (1024x768:  6 rows x 8 frames @ 128x128)

use std::f32::consts::{FRAC_PI_8, TAU};
use std::path::Path;

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct BakeVertex {
    pos: [f32; 3],
    normal: [f32; 3],
    color: [f32; 3],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct BakeInstance {
    pos_pad: [f32; 4],   // wx, wy, wz, mat_id
    scale_pad: [f32; 4], // sx, sy, sz, emissive
    rot_pad: [f32; 4],   // yaw, pitch, roll, part_id
    color: [f32; 4],     // r, g, b, a
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct BakeUniforms {
    view_proj: [[f32; 4]; 4],
    cam_pos: [f32; 4],
    light_pos_mode: [f32; 4], // xyz = point light pos, w = strength (>0 for orb, <0 for Page-UV mode)
}

const BAKE_WGSL: &str = r#"
struct Uniforms {
    view_proj: mat4x4<f32>,
    cam_pos: vec4<f32>,
    light_pos_mode: vec4<f32>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) color: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) emissive: f32,
    @location(3) world_pos: vec3<f32>,
    @location(4) local_uv: vec2<f32>,
};

fn rot_x(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a); let s = sin(a);
    return vec3<f32>(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}
fn rot_y(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a); let s = sin(a);
    return vec3<f32>(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}
fn rot_z(v: vec3<f32>, a: f32) -> vec3<f32> {
    let c = cos(a); let s = sin(a);
    return vec3<f32>(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
}

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) _vcol: vec3<f32>,
    @location(3) pos_pad: vec4<f32>,
    @location(4) scale_pad: vec4<f32>,
    @location(5) rot_pad: vec4<f32>,
    @location(6) inst_col: vec4<f32>,
) -> VsOut {
    let s = pos * scale_pad.xyz;
    let p = rot_y(rot_z(rot_x(s, rot_pad.y), rot_pad.z), rot_pad.x) + pos_pad.xyz;
    let n = rot_y(rot_z(rot_x(normal, rot_pad.y), rot_pad.z), rot_pad.x);
    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(p, 1.0);
    out.color = inst_col.rgb;
    out.normal = normalize(n);
    out.emissive = scale_pad.w;
    out.world_pos = p;
    out.local_uv = pos.xz + vec2<f32>(0.5, 0.5);
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    if (u.light_pos_mode.w < -0.5) {
        // Page-UV mode: cream pages (emissive > 0.09) output (u, v, 1.0, 1.0); covers/spine output (0,0,0,1)
        if (in.emissive > 0.09) {
            return vec4<f32>(clamp(in.local_uv.x, 0.0, 1.0), clamp(in.local_uv.y, 0.0, 1.0), 1.0, 1.0);
        }
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }
    let sun = normalize(vec3<f32>(0.55, 0.82, 0.38));
    let n = normalize(in.normal);
    let v = normalize(u.cam_pos.xyz - in.world_pos);
    let h = normalize(sun + v);
    let ndl = max(dot(n, sun), 0.0);
    let ndh = max(dot(n, h), 0.0);
    let rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.22;
    let hemi = 0.42 + 0.24 * (n.y * 0.5 + 0.5);
    let spec = pow(ndh, 28.0) * 0.25;
    var pt_light = vec3<f32>(0.0);
    if (u.light_pos_mode.w > 0.01) {
        let lp = u.light_pos_mode.xyz - in.world_pos;
        let ld = length(lp);
        let lndl = max(dot(n, lp / max(ld, 0.001)), 0.0);
        pt_light = vec3<f32>(1.0, 0.86, 0.40) * (u.light_pos_mode.w * (0.35 + 0.65 * lndl) / (1.0 + ld * ld * 1.6));
    }
    let lit = in.color * (hemi + ndl * 0.68 + in.emissive + pt_light) + vec3<f32>(1.0, 0.96, 0.88) * (spec + rim);
    return vec4<f32>(lit, 1.0);
}
"#;

fn hex_rgba(hex: u32) -> [f32; 4] {
    let r = ((hex >> 16) & 0xff) as f32 / 255.0;
    let g = ((hex >> 8) & 0xff) as f32 / 255.0;
    let b = (hex & 0xff) as f32 / 255.0;
    [r.powf(2.2), g.powf(2.2), b.powf(2.2), 1.0]
}

fn push(
    dst: &mut Vec<BakeInstance>,
    pos: [f32; 3],
    scale: [f32; 3],
    yaw: f32,
    pitch: f32,
    roll: f32,
    emissive: f32,
    color: [f32; 4],
) {
    dst.push(BakeInstance {
        pos_pad: [pos[0], pos[1], pos[2], 0.0],
        scale_pad: [scale[0], scale[1], scale[2], emissive],
        rot_pad: [yaw, pitch, roll, 0.0],
        color,
    });
}

fn build_cube_verts() -> Vec<BakeVertex> {
    const F: &[([f32; 3], [f32; 3])] = &[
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
    F.iter()
        .map(|&(pos, normal)| BakeVertex {
            pos,
            normal,
            color: [1.0; 3],
        })
        .collect()
}

fn build_cyl_verts() -> Vec<BakeVertex> {
    let mut v = Vec::new();
    let segs = 12u32;
    for i in 0..segs {
        let a0 = (i as f32 / segs as f32) * TAU;
        let a1 = ((i + 1) as f32 / segs as f32) * TAU;
        let (x0, z0) = (a0.cos() * 0.5, a0.sin() * 0.5);
        let (x1, z1) = (a1.cos() * 0.5, a1.sin() * 0.5);
        let nx = ((a0 + a1) * 0.5).cos();
        let nz = ((a0 + a1) * 0.5).sin();
        let sn = [nx, 0.0, nz];
        v.push(BakeVertex { pos: [x0, -0.5, z0], normal: sn, color: [1.0; 3] });
        v.push(BakeVertex { pos: [x1, -0.5, z1], normal: sn, color: [1.0; 3] });
        v.push(BakeVertex { pos: [x1, 0.5, z1], normal: sn, color: [1.0; 3] });
        v.push(BakeVertex { pos: [x0, -0.5, z0], normal: sn, color: [1.0; 3] });
        v.push(BakeVertex { pos: [x1, 0.5, z1], normal: sn, color: [1.0; 3] });
        v.push(BakeVertex { pos: [x0, 0.5, z0], normal: sn, color: [1.0; 3] });
        v.push(BakeVertex { pos: [0.0, 0.5, 0.0], normal: [0.0, 1.0, 0.0], color: [1.0; 3] });
        v.push(BakeVertex { pos: [x1, 0.5, z1], normal: [0.0, 1.0, 0.0], color: [1.0; 3] });
        v.push(BakeVertex { pos: [x0, 0.5, z0], normal: [0.0, 1.0, 0.0], color: [1.0; 3] });
    }
    v
}

fn build_sphere_verts() -> Vec<BakeVertex> {
    let mut v = Vec::new();
    let rings = 8u32;
    let segs = 12u32;
    let pt = |r: u32, s: u32| -> [f32; 3] {
        let phi = (r as f32 / rings as f32) * std::f32::consts::PI;
        let th = (s as f32 / segs as f32) * TAU;
        [phi.sin() * th.cos() * 0.5, phi.cos() * 0.5, phi.sin() * th.sin() * 0.5]
    };
    let nrm = |p: [f32; 3]| -> [f32; 3] {
        let l = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt().max(1e-5);
        [p[0] / l, p[1] / l, p[2] / l]
    };
    for r in 0..rings {
        for s in 0..segs {
            let (p00, p10, p01, p11) = (pt(r, s), pt(r + 1, s), pt(r, s + 1), pt(r + 1, s + 1));
            for p in [p00, p10, p11, p00, p11, p01] {
                v.push(BakeVertex { pos: p, normal: nrm(p), color: [1.0; 3] });
            }
        }
    }
    v
}

fn build_ring_verts() -> Vec<BakeVertex> {
    let mut v = Vec::new();
    let segs = 20u32;
    let (r_in, r_out) = (0.38_f32, 0.52_f32);
    for i in 0..segs {
        let a0 = (i as f32 / segs as f32) * TAU;
        let a1 = ((i + 1) as f32 / segs as f32) * TAU;
        let (c0, s0, c1, s1) = (a0.cos(), a0.sin(), a1.cos(), a1.sin());
        for p in [
            [c0 * r_in, 0.0, s0 * r_in],
            [c0 * r_out, 0.0, s0 * r_out],
            [c1 * r_out, 0.0, s1 * r_out],
            [c0 * r_in, 0.0, s0 * r_in],
            [c1 * r_out, 0.0, s1 * r_out],
            [c1 * r_in, 0.0, s1 * r_in],
        ] {
            v.push(BakeVertex { pos: p, normal: [0.0, 1.0, 0.0], color: [1.0; 3] });
        }
    }
    v
}

fn build_ortho_vp(target: [f32; 3], yaw: f32, pitch: f32, half_extent: f32) -> ([[f32; 4]; 4], [f32; 4]) {
    let dist = 25.0_f32;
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
    let inv = 1.0 / half_extent;
    let z_scale = 1.0 / 60.0;
    let view = [
        [s[0], u[0], -f[0], 0.0],
        [s[1], u[1], -f[1], 0.0],
        [s[2], u[2], -f[2], 0.0],
        [-dot(s, eye), -dot(u, eye), dot(f, eye), 1.0],
    ];
    let proj = [
        [inv, 0.0, 0.0, 0.0],
        [0.0, inv, 0.0, 0.0],
        [0.0, 0.0, -z_scale, 0.0],
        [0.0, 0.0, 0.5, 1.0],
    ];
    let mut out = [[0.0; 4]; 4];
    for c in 0..4 {
        for r in 0..4 {
            out[c][r] = (0..4).map(|k| proj[k][r] * view[c][k]).sum();
        }
    }
    (out, [ex, ey, ez, 1.0])
}

#[derive(Default)]
struct Scene {
    boxes: Vec<BakeInstance>,
    cyls: Vec<BakeInstance>,
    spheres: Vec<BakeInstance>,
    rings: Vec<BakeInstance>,
}

fn populate_tower(kind: usize, frame: usize, total_frames: usize, s: &mut Scene) {
    let phase = (frame as f32 / total_frames as f32) * TAU;
    let dark_oak = hex_rgba(0x4a2c18);
    let oak = hex_rgba(0x7a4a2a);
    let iron = hex_rgba(0x4a4d56);
    let copper = hex_rgba(0xb86b3a);
    let bronze = hex_rgba(0x5c4224);
    let leather = hex_rgba(0x5e2b1d);
    let brass = hex_rgba(0xedb95e);
    let cream = hex_rgba(0xfbf2dc);
    let crimson = hex_rgba(0xa82828);
    let glow = hex_rgba(0xffe48c);

    match kind {
        0 => {
            // Catalog / Bookmark Launcher: 24 frames of 3D bookmarks orbiting the 3D glowing orb!
            push(&mut s.boxes, [0.0, 0.58, 0.0], [1.14, 1.16, 1.14], 0.0, 0.0, 0.0, 0.0, leather);
            push(&mut s.boxes, [0.0, 1.16, 0.0], [1.26, 0.12, 1.26], 0.0, 0.0, 0.0, 0.12, brass);
            push(&mut s.cyls, [0.0, 1.46, 0.0], [0.82, 0.44, 0.82], 0.0, 0.0, 0.0, 0.12, brass);
            push(&mut s.spheres, [0.0, 1.88, 0.0], [0.46, 0.46, 0.46], 0.0, 0.0, 0.0, 0.85, glow);
            // Counter-rotating brass armillary around the launcher core.
            for side in [-1.0, 1.0] {
                push(&mut s.rings, [0.0, 1.96, 0.0], [1.39; 3], phase * side, side * 0.96, 0.0, 0.18, brass);
                for z in [-0.55, 0.55] {
                    push(&mut s.boxes, [side * 0.55, 0.59, z], [0.13, 1.14, 0.13], 0.0, 0.0, 0.0, 0.05, copper);
                }
            }
            push(&mut s.boxes, [0.0, 0.31, 0.0], [1.2, 0.13, 1.2], 0.0, 0.0, 0.0, 0.08, brass);
            for ai in 0..6 {
                let ang = phase + (ai as f32 / 6.0) * TAU;
                let ox = ang.cos() * 0.94;
                let oz = ang.sin() * 0.94;
                let bob = (phase * 2.0 + ai as f32 * 1.05).sin() * 0.08;
                let bm_yaw = (-ang.sin()).atan2(ang.cos());
                push(&mut s.boxes, [ox, 1.92 + bob, oz], [0.16, 0.045, 0.48], bm_yaw, 0.12, 0.18, 0.25, brass);
            }
        }
        1 => {
            // Bookshelf Tower: 24 frames of the actual 3D shelf books sliding outward on gravity push!
            push(&mut s.boxes, [0.0, 1.05, 0.0], [1.46, 1.82, 1.46], 0.0, 0.0, 0.0, 0.0, dark_oak);
            push(&mut s.boxes, [0.0, 1.98, 0.0], [1.62, 0.14, 1.62], 0.0, 0.0, 0.0, 0.06, iron);
            push(&mut s.boxes, [0.0, 0.14, 0.0], [1.58, 0.14, 1.58], 0.0, 0.0, 0.0, 0.08, brass);
            let push_pulse = (frame as f32 / (total_frames - 1) as f32 * std::f32::consts::PI).sin().powf(1.5) * 0.45;
            for row in 0..3 {
                let ry = 0.44 + row as f32 * 0.54;
                push(&mut s.boxes, [0.0, ry - 0.22, 0.0], [1.50, 0.06, 1.50], 0.0, 0.0, 0.0, 0.0, dark_oak);
                for face in 0..4 {
                    let fyaw = (face as f32) * std::f32::consts::FRAC_PI_2;
                    let (cf, sf) = (fyaw.cos(), fyaw.sin());
                    for b in 0..6 {
                        let lx = -0.50 + b as f32 * 0.20;
                        let lz = 0.58 + push_pulse * (0.7 + ((row + b) % 3) as f32 * 0.2);
                        let wx = lx * cf + lz * sf;
                        let wz = -lx * sf + lz * cf;
                        let bh = 0.34 + ((row * 5 + b * 3) % 4) as f32 * 0.03;
                        let col = hex_rgba([0xc43838, 0x3b7dd8, 0x4ca64c, 0xd8a838, 0x9b4dca, 0xd8742c, 0x2c6e73][(row * 3 + b) % 7]);
                        push(&mut s.boxes, [wx, ry - 0.18 + bh * 0.5, wz], [0.15, bh, 0.32], fyaw, 0.0, 0.0, 0.06, col);
                        let rx = lx * cf + (lz + 0.15) * sf;
                        let rz = -lx * sf + (lz + 0.15) * cf;
                        push(&mut s.boxes, [rx, ry - 0.18 + bh * 0.72, rz], [0.155, 0.035, 0.04], fyaw, 0.0, 0.0, 0.22, brass);
                    }
                }
            }
        }
        2 => {
            // Bookbinder Press: 24 frames of slamming platen + spinning wheel + red spools
            push(&mut s.boxes, [-0.62, 1.15, 0.0], [0.26, 2.00, 0.30], 0.0, 0.0, 0.0, 0.0, iron);
            push(&mut s.boxes, [0.62, 1.15, 0.0], [0.26, 2.00, 0.30], 0.0, 0.0, 0.0, 0.0, iron);
            push(&mut s.boxes, [0.0, 2.12, 0.0], [1.58, 0.30, 0.48], 0.0, 0.0, 0.0, 0.0, iron);
            for side in [-1.0, 1.0] {
                for h in [1.13, 1.57] {
                    push(&mut s.cyls, [side * 0.84, h, 0.28], [0.46, 0.08, 0.46], 0.0, 0.0, 0.0, 0.1, brass);
                }
                push(&mut s.spheres, [side * phase.cos() * 0.82, 2.62, -side * phase.sin() * 0.82], [0.26; 3], 0.0, 0.0, 0.0, 0.15, crimson);
            }
            let slam = ((phase.sin() * 0.5 + 0.5).powf(3.0)) * 0.48;
            push(&mut s.boxes, [0.0, 1.43 - slam, 0.0], [1.26, 0.09, 1.26], 0.0, 0.0, 0.0, 0.12, brass);
            push(&mut s.boxes, [0.0, 1.56 - slam, 0.0], [1.18, 0.28, 1.18], 0.0, 0.0, 0.0, 0.05, iron);
            push(&mut s.boxes, [0.0, 1.02, 0.0], [1.12, 0.14, 1.12], 0.0, 0.0, 0.0, 0.0, leather);
            push(&mut s.cyls, [0.0, 2.05, 0.0], [0.20, 1.25, 0.20], 0.0, 0.0, 0.0, 0.1, brass);
            push(&mut s.boxes, [0.0, 2.62, 0.0], [1.66, 0.14, 0.14], phase, 0.0, 0.0, 0.15, brass);
            push(&mut s.cyls, [-0.84, 1.35, 0.28], [0.28, 0.36, 0.28], 0.0, 0.0, 0.0, 0.35, hex_rgba(0xd92626));
            push(&mut s.cyls, [0.84, 1.35, 0.28], [0.28, 0.36, 0.28], 0.0, 0.0, 0.0, 0.35, hex_rgba(0xd92626));
            push(&mut s.cyls, [0.0, 2.38, 0.0], [0.28, 0.22, 0.28], 0.0, 0.0, 0.0, 0.55, hex_rgba(0xe82828));
        }
        3 => {
            // Inkwell Siphon: 24 frames of 3D Quill Pen (rotated 180: nib pointing outward, feather trailing) dipping & flicking!
            push(&mut s.cyls, [0.0, 0.45, 0.0], [1.34, 0.30, 1.34], 0.0, 0.0, 0.0, 0.0, copper);
            push(&mut s.cyls, [0.0, 1.02, 0.0], [1.14, 0.88, 1.14], 0.0, 0.0, 0.0, 0.28, hex_rgba(0x46b8e8));
            push(&mut s.cyls, [0.0, 1.54, 0.0], [1.28, 0.26, 1.28], 0.0, 0.0, 0.0, 0.1, copper);
            push(&mut s.cyls, [0.0, 1.72, 0.0], [0.92, 0.16, 0.92], 0.0, 0.0, 0.0, 0.2, brass);
            let flick = (frame as f32 / (total_frames - 1) as f32 * TAU).sin() * 0.45;
            let q_pitch = 0.65 + flick;
            for i in 0..6 {
                let a = i as f32 * TAU / 6.0;
                push(&mut s.cyls, [0.58 * a.cos(), 1.02, 0.58 * a.sin()], [0.08, 0.94, 0.08], 0.0, 0.0, 0.0, 0.1, bronze);
            }
            for i in 0..5 {
                let d = i as f32 * 0.12;
                let w = [0.3, 0.46, 0.42, 0.32, 0.16][i];
                push(&mut s.boxes, [0.0, 2.12 + flick * 0.2 + d * q_pitch.cos(), 0.2 + d * q_pitch.sin()],
                    [w, 0.14, 0.12], 0.0, q_pitch, 0.16, 0.12, if i == 4 { brass } else { cream });
            }
            push(&mut s.cyls, [0.0, 2.05 + flick * 0.2, 0.15], [0.08, 1.15, 0.08], 0.0, q_pitch, 0.0, 0.25, brass);
            push(&mut s.boxes, [0.0, 1.85 + flick * 0.15, -0.05], [0.04, 0.65, 0.24], 0.0, q_pitch, 0.0, 0.15, cream);
        }
        4 => {
            // Reading Lamp: 24 frames of 3D flame growing from low ember (frame 0) to huge searing flame (frame 23), occluded by 3D mirror!
            push(&mut s.cyls, [0.0, 0.34, 0.0], [0.96, 0.28, 0.96], 0.0, 0.0, 0.0, 0.0, iron);
            push(&mut s.cyls, [0.0, 0.98, -0.14], [0.24, 1.16, 0.24], 0.0, -0.12, 0.0, 0.05, bronze);
            push(&mut s.spheres, [0.0, 1.56, -0.22], [0.34, 0.34, 0.34], 0.0, 0.0, 0.0, 0.1, brass);
            push(&mut s.boxes, [0.0, 1.48, 0.0], [0.16, 0.12, 0.48], 0.0, 0.0, 0.0, 0.1, brass);
            for m_ang in -2..=2 {
                let a = m_ang as f32 * 0.38;
                let mx = a.sin() * 0.48;
                let mz = -0.32 + (1.0 - a.cos()) * 0.35;
                push(&mut s.boxes, [mx, 1.88, mz], [0.24, 0.72, 0.10], -a, 0.0, 0.0, 0.25, brass);
            }
            push(&mut s.cyls, [0.0, 1.54, 0.18], [0.32, 0.24, 0.32], 0.0, 0.0, 0.0, 0.15, copper);
            // 3D Flame centered on cup (0.0, 1.68, 0.18), occluded by the 3D mirror from behind!
            let heat_f = frame as f32 / (total_frames - 1) as f32;
            let f_sc = 0.24 + heat_f * 0.55;
            let flk_x = (phase * 4.0).sin() * 0.03 * f_sc;
            push(&mut s.spheres, [flk_x, 1.66 + f_sc * 0.42, 0.18], [f_sc * 0.72, f_sc * 1.45, f_sc * 0.72], 0.0, 0.0, 0.0, 0.95 + heat_f * 0.8, hex_rgba(0xff7718));
            push(&mut s.spheres, [flk_x * 0.5, 1.66 + f_sc * 0.25, 0.18], [f_sc * 0.42, f_sc * 0.85, f_sc * 0.42], 0.0, 0.0, 0.0, 1.35 + heat_f, glow);
        }
        5 => {
            // Glue Vat: 24 frames of 3 resting 3D paintbrushes floating & bobbing in the golden glue
            push(&mut s.cyls, [0.0, 0.86, 0.0], [1.32, 1.05, 1.32], 0.0, 0.0, 0.0, 0.0, oak);
            push(&mut s.rings, [0.0, 0.58, 0.0], [0.70, 0.70, 0.70], 0.0, 0.0, 0.0, 0.0, iron);
            push(&mut s.rings, [0.0, 1.18, 0.0], [0.70, 0.70, 0.70], 0.0, 0.0, 0.0, 0.0, iron);
            push(&mut s.cyls, [0.0, 1.38, 0.0], [1.08, 0.12, 1.08], 0.0, 0.0, 0.0, 0.40, hex_rgba(0xe8c954));
            for bi in 0..3 {
                let a = (bi as f32 / 3.0) * TAU + 0.4;
                let bob = (phase + bi as f32 * 2.1).sin() * 0.05;
                let bx = a.cos() * 0.26;
                let bz = a.sin() * 0.26;
                push(&mut s.cyls, [bx, 1.62 + bob, bz], [0.09, 0.52, 0.09], 0.0, 0.22 * a.sin(), -0.22 * a.cos(), 0.05, oak);
                push(&mut s.cyls, [bx, 1.44 + bob, bz], [0.11, 0.12, 0.11], 0.0, 0.22 * a.sin(), -0.22 * a.cos(), 0.2, iron);
            }
        }
        6 => {
            // Story Relay: 24 frames of 3D astrolabe rings counter-rotating PERFECTLY centered around the 3D orb!
            push(&mut s.cyls, [0.0, 0.32, 0.0], [1.14, 0.28, 1.14], 0.0, 0.0, 0.0, 0.05, iron);
            push(&mut s.cyls, [0.0, 0.70, 0.0], [0.54, 0.56, 0.54], 0.0, 0.0, 0.0, 0.12, hex_rgba(0x281e38));
            push(&mut s.boxes, [0.0, 1.00, 0.0], [0.92, 0.12, 0.92], 0.785, 0.0, 0.0, 0.25, brass);
            let orb_y = 2.02_f32;
            push(&mut s.spheres, [0.0, orb_y, 0.0], [0.44, 0.44, 0.44], 0.0, 0.0, 0.0, 0.95, hex_rgba(0xc882ff));
            push(&mut s.rings, [0.0, orb_y, 0.0], [1.35, 0.10, 1.35], phase, 0.25, 0.0, 0.45, brass);
            push(&mut s.rings, [0.0, orb_y, 0.0], [1.12, 0.10, 1.12], -phase, std::f32::consts::FRAC_PI_2 - 0.25, 0.0, 0.75, hex_rgba(0xc882ff));
        }
        7 => {
            // Great Book Repeatable Middle Library Tier (36 gilded books, 24 frames)
            let story_h = 1.65_f32;
            let radius = 1.75_f32;
            push(&mut s.cyls, [0.0, story_h * 0.5, 0.0], [(radius - 0.20) * 2.0, story_h, (radius - 0.20) * 2.0], 0.39, 0.0, 0.0, 0.0, dark_oak);
            for &ly in &[0.12, 0.84, 1.48] {
                push(&mut s.cyls, [0.0, ly, 0.0], [(radius + 0.24) * 2.0, 0.10, (radius + 0.24) * 2.0], 0.39, 0.0, 0.0, 0.0, oak);
            }
            for corner in 0..8 {
                let ang = (corner as f32 / 8.0) * TAU + FRAC_PI_8;
                push(&mut s.boxes, [ang.cos() * (radius + 0.12), story_h * 0.5, ang.sin() * (radius + 0.12)], [0.16, story_h, 0.22], ang.cos().atan2(ang.sin()), 0.0, 0.0, 0.0, dark_oak);
            }
            for bi in 0..36 {
                let ang = (bi as f32 / 36.0) * TAU;
                let col = hex_rgba([0xd93f38, 0x3b7dd8, 0x4ca64c, 0xedb95e, 0x9b4dca, 0xde8234, 0x2c6e73, 0xa83256][(bi * 3) % 8]);
                let bh = 0.40 + ((bi * 7) % 5) as f32 * 0.035;
                let bt = 0.12 + (bi % 3) as f32 * 0.025;
                let yaw = ang.cos().atan2(ang.sin());
                push(&mut s.boxes, [ang.cos() * (radius + 0.03), 0.22 + bh * 0.5, ang.sin() * (radius + 0.03)], [bt, bh, 0.30], yaw, 0.0, 0.0, 0.05, col);
                push(&mut s.boxes, [ang.cos() * (radius + 0.15), 0.22 + bh * 0.72, ang.sin() * (radius + 0.15)], [bt * 1.06, 0.04, 0.06], yaw, 0.0, 0.0, 0.2, brass);
            }
            push(&mut s.cyls, [0.0, story_h, 0.0], [(radius + 0.20) * 2.0, 0.12, (radius + 0.20) * 2.0], 0.39, 0.0, 0.0, 0.15, brass);
        }
        _ => {
            // 8: Great Book Top Crown (pedestal + flapping Crimson & Gold Great Book + halo)
            let flap = 0.26 + phase.sin() * 0.07;
            let sum_yaw = phase.sin() * 0.18;
            let (cy_s, sy_s) = (sum_yaw.cos(), sum_yaw.sin());
            let spine_y = 0.92;
            push(&mut s.cyls, [0.0, 0.38, 0.0], [1.10, 0.72, 1.10], sum_yaw, 0.0, 0.0, 0.2, brass);
            push(&mut s.boxes, [0.0, spine_y, 0.0], [0.26, 0.18, 1.56], sum_yaw, 0.0, 0.0, 0.1, hex_rgba(0x781818));
            for side in [-1.0_f32, 1.0_f32] {
                let lx = side * (0.09 + 0.56 * flap.cos());
                let ly = spine_y + 0.56 * flap.sin();
                push(&mut s.boxes, [cy_s * lx, ly, -sy_s * lx], [1.16, 0.12, 1.52], sum_yaw, 0.0, side * flap, 0.1, crimson);
                let plx = side * (0.07 + 0.52 * flap.cos());
                let ply = spine_y + 0.10 + 0.52 * flap.sin();
                push(&mut s.boxes, [cy_s * plx, ply, -sy_s * plx], [1.04, 0.14, 1.40], sum_yaw, 0.0, side * flap, 0.18, cream);
            }
            push(&mut s.rings, [0.0, 2.35 + phase.sin() * 0.08, 0.0], [1.15, 0.14, 1.15], phase, 0.0, 0.0, 0.95, glow);
        }
    }
}

fn populate_book(species: usize, frame: usize, total_frames: usize, s: &mut Scene) {
    let phase = (frame as f32 / total_frames as f32) * TAU;
    let color = hex_rgba([0xd93f38, 0x3b8c4e, 0x3866c4, 0x8b46c4, 0xd88c28, 0x262632][species % 6]);
    let cream = hex_rgba(0xfbf2dc);
    let brass = hex_rgba(0xedb95e);
    let flap = 0.28 + phase.sin().abs() * 0.34;
    let hop = phase.sin().abs() * 0.18;
    let cy = 0.45 + hop;
    push(&mut s.boxes, [0.0, cy, 0.0], [0.22, 0.14, 0.72], 0.0, 0.0, 0.0, 0.05, brass);
    for side in [-1.0_f32, 1.0_f32] {
        let lx = side * (0.08 + 0.30 * flap.cos());
        let ly = cy + 0.30 * flap.sin();
        push(&mut s.boxes, [lx, ly, 0.0], [0.58, 0.10, 0.74], 0.0, 0.0, side * flap, 0.05, color);
        let plx = side * (0.06 + 0.27 * flap.cos());
        let ply = cy + 0.08 + 0.27 * flap.sin();
        push(&mut s.boxes, [plx, ply, 0.0], [0.50, 0.12, 0.66], 0.0, 0.0, side * flap, 0.12, cream);
    }
}

fn generate_symbol_atlas() {
    // 16x16 grid of 64x64 glyphs = 1024x1024 RGBA PNG (256 unique arcane/DOTs symbols)
    let cell = 64usize;
    let grid = 16usize;
    let w = cell * grid;
    let mut img = vec![0u8; w * w * 4];

    let mut plot = |gx: usize, gy: usize, px: i32, py: i32, alpha: u8| {
        if px < 0 || py < 0 || px >= cell as i32 || py >= cell as i32 {
            return;
        }
        let x = gx * cell + px as usize;
        let y = gy * cell + py as usize;
        let off = (y * w + x) * 4;
        img[off] = 38;
        img[off + 1] = 24;
        img[off + 2] = 20;
        img[off + 3] = img[off + 3].max(alpha);
    };

    let mut draw_line = |gx: usize, gy: usize, x0: f32, y0: f32, x1: f32, y1: f32| {
        let steps = 28;
        for s in 0..=steps {
            let t = s as f32 / steps as f32;
            let fx = x0 + (x1 - x0) * t;
            let fy = y0 + (y1 - y0) * t;
            plot(gx, gy, fx.round() as i32, fy.round() as i32, 235);
            plot(gx, gy, fx.round() as i32 + 1, fy.round() as i32, 160);
        }
    };

    for sy in 0..grid {
        for sx in 0..grid {
            let mut h = ((sy * 16 + sx) as u32).wrapping_mul(0x9e37_79b9) ^ 0x45d9_f3b;
            let mut next = || -> f32 {
                h ^= h << 13;
                h ^= h >> 17;
                h ^= h << 5;
                (h & 0xffff) as f32 / 65535.0
            };
            // Fine mage-tome page blocks: 1px thin calligraphy text rows + tiny marginalia diagrams
            let page_style = (sy * 16 + sx) % 4;
            if page_style == 0 {
                // Fine miniature arcane diagram + text captions
                let rad = 11.0 + next() * 6.0;
                for i in 0..20 {
                    let a0 = (i as f32 / 20.0) * TAU;
                    let a1 = ((i + 1) as f32 / 20.0) * TAU;
                    draw_line(sx, sy, 32.0 + a0.cos() * rad, 24.0 + a0.sin() * rad, 32.0 + a1.cos() * rad, 24.0 + a1.sin() * rad);
                }
                for row in 0..3 {
                    let ry = 42.0 + row as f32 * 5.0;
                    draw_line(sx, sy, 10.0, ry, 46.0 + next() * 8.0, ry);
                }
            } else {
                // Dense calligraphy text lines with varying word gaps & illuminated drop-cap
                if next() > 0.4 {
                    draw_line(sx, sy, 8.0, 10.0, 18.0, 10.0);
                    draw_line(sx, sy, 18.0, 10.0, 18.0, 20.0);
                    draw_line(sx, sy, 18.0, 20.0, 8.0, 20.0);
                    draw_line(sx, sy, 8.0, 20.0, 8.0, 10.0);
                }
                for row in 0..9 {
                    let ry = 8.0 + row as f32 * 5.5;
                    let start_x = if row < 3 && next() > 0.3 { 22.0 } else { 8.0 };
                    let mut cx = start_x;
                    while cx < 52.0 {
                        let wlen = 4.0 + next() * 10.0;
                        let end_x = (cx + wlen).min(56.0);
                        draw_line(sx, sy, cx, ry, end_x, ry + (next() - 0.5) * 1.2);
                        cx = end_x + 2.5 + next() * 2.5;
                    }
                }
            }
        }
    }
    image::save_buffer("assets/atlas_symbols.png", &img, w as u32, w as u32, image::ColorType::Rgba8)
        .expect("save atlas_symbols.png");
    println!("Baked assets/atlas_symbols.png (1024x1024, 256 glyphs)");
}

struct Baker {
    device: wgpu::Device,
    queue: wgpu::Queue,
    pipeline: wgpu::RenderPipeline,
    ubuf: wgpu::Buffer,
    ibuf: wgpu::Buffer,
    bg: wgpu::BindGroup,
    cube_vb: wgpu::Buffer,
    cube_cnt: u32,
    cyl_vb: wgpu::Buffer,
    cyl_cnt: u32,
    sph_vb: wgpu::Buffer,
    sph_cnt: u32,
    ring_vb: wgpu::Buffer,
    ring_cnt: u32,
}

impl Baker {
    fn new() -> Self {
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: None,
            force_fallback_adapter: false,
        }))
        .expect("headless adapter");
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default(), None))
            .expect("device");

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("bake_shader"),
            source: wgpu::ShaderSource::Wgsl(BAKE_WGSL.into()),
        });
        let ubuf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("bake_ubuf"),
            size: std::mem::size_of::<BakeUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let ibuf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("bake_ibuf"),
            size: 1024 * std::mem::size_of::<BakeInstance>() as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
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
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: ubuf.as_entire_binding(),
            }],
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("bake_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<BakeVertex>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x3],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<BakeInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![3 => Float32x4, 4 => Float32x4, 5 => Float32x4, 6 => Float32x4],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba8UnormSrgb,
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
        });

        let mk = |label: &str, verts: &[BakeVertex]| -> (wgpu::Buffer, u32) {
            let b = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some(label),
                contents: bytemuck::cast_slice(verts),
                usage: wgpu::BufferUsages::VERTEX,
            });
            (b, verts.len() as u32)
        };
        let (cube_vb, cube_cnt) = mk("cube", &build_cube_verts());
        let (cyl_vb, cyl_cnt) = mk("cyl", &build_cyl_verts());
        let (sph_vb, sph_cnt) = mk("sph", &build_sphere_verts());
        let (ring_vb, ring_cnt) = mk("ring", &build_ring_verts());
        Self { device, queue, pipeline, ubuf, ibuf, bg, cube_vb, cube_cnt, cyl_vb, cyl_cnt, sph_vb, sph_cnt, ring_vb, ring_cnt }
    }

    fn render_tile(&self, tile_ss: u32, vp: [[f32; 4]; 4], cam_pos: [f32; 4], light_pos_mode: [f32; 4], scene: &Scene) -> Vec<u8> {
        let color_tex = self.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d { width: tile_ss, height: tile_ss, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let depth_tex = self.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d { width: tile_ss, height: tile_ss, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth24Plus,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        let cv = color_tex.create_view(&Default::default());
        let dv = depth_tex.create_view(&Default::default());

        self.queue.write_buffer(&self.ubuf, 0, bytemuck::bytes_of(&BakeUniforms { view_proj: vp, cam_pos, light_pos_mode }));

        let mut enc = self.device.create_command_encoder(&Default::default());
        let mut all = Vec::new();
        let b0 = 0usize;
        all.extend_from_slice(&scene.boxes);
        let c0 = all.len();
        all.extend_from_slice(&scene.cyls);
        let s0 = all.len();
        all.extend_from_slice(&scene.spheres);
        let r0 = all.len();
        all.extend_from_slice(&scene.rings);
        if !all.is_empty() {
            self.queue.write_buffer(&self.ibuf, 0, bytemuck::cast_slice(&all));
        }

        {
            let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &cv,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &dv,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Discard }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            rp.set_pipeline(&self.pipeline);
            rp.set_bind_group(0, &self.bg, &[]);
            rp.set_vertex_buffer(1, self.ibuf.slice(..));
            let draw_bucket = |rp: &mut wgpu::RenderPass<'_>, vb: &wgpu::Buffer, vcnt: u32, start: usize, len: usize| {
                if len > 0 {
                    rp.set_vertex_buffer(0, vb.slice(..));
                    rp.draw(0..vcnt, start as u32..(start + len) as u32);
                }
            };
            draw_bucket(&mut rp, &self.cube_vb, self.cube_cnt, b0, scene.boxes.len());
            draw_bucket(&mut rp, &self.cyl_vb, self.cyl_cnt, c0, scene.cyls.len());
            draw_bucket(&mut rp, &self.sph_vb, self.sph_cnt, s0, scene.spheres.len());
            draw_bucket(&mut rp, &self.ring_vb, self.ring_cnt, r0, scene.rings.len());
        }

        let bpr = (tile_ss * 4).div_ceil(256) * 256;
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: (bpr * tile_ss) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        enc.copy_texture_to_buffer(
            color_tex.as_image_copy(),
            wgpu::ImageCopyBuffer {
                buffer: &read_buf,
                layout: wgpu::ImageDataLayout { offset: 0, bytes_per_row: Some(bpr), rows_per_image: Some(tile_ss) },
            },
            wgpu::Extent3d { width: tile_ss, height: tile_ss, depth_or_array_layers: 1 },
        );
        self.queue.submit(Some(enc.finish()));
        let slice = read_buf.slice(..);
        slice.map_async(wgpu::MapMode::Read, |_| {});
        self.device.poll(wgpu::Maintain::Wait);
        let mapped = slice.get_mapped_range();
        // 2x box downsample to half resolution
        let out_sz = tile_ss / 2;
        let mut out = vec![0u8; (out_sz * out_sz * 4) as usize];
        for y in 0..out_sz {
            for x in 0..out_sz {
                let mut acc = [0u32; 4];
                for dy in 0..2 {
                    for dx in 0..2 {
                        let off = ((y * 2 + dy) * bpr + (x * 2 + dx) * 4) as usize;
                        for c in 0..4 {
                            acc[c] += mapped[off + c] as u32;
                        }
                    }
                }
                let dst_off = ((y * out_sz + x) * 4) as usize;
                for c in 0..4 {
                    out[dst_off + c] = (acc[c] / 4) as u8;
                }
            }
        }
        drop(mapped);
        read_buf.unmap();
        out
    }
}

// Three canopies and three fragments of the old library, eight azimuths each.
fn bake_scenery(baker: &Baker) {
    let mut atlas = image::RgbaImage::new(576, 768);
    for variant in 0..6 {
        let mut s = Scene::default();
        let add = |bucket: &mut Vec<BakeInstance>, pos, size, roll, color| {
            push(bucket, pos, size, 0.0, 0.0, roll, 0.0, hex_rgba(color));
        };
        if variant < 3 {
            let bark = if variant == 0 {0xe4ca9c} else {0x624131};
            add(&mut s.cyls, [0.0,1.12,0.0], [0.17,2.28,0.17], 0.0,bark);
            if variant == 2 {
                for i in 0..5 {
                    let r = 1.87 - 0.32 * i as f32;
                    add(&mut s.spheres, [0.0,1.02 + i as f32 * 0.47,0.0], [r,1.12,r],
                        0.0,[0x1c413f,0x285652,0x337066,0x578959,0x8aa860][i]);
                }
            } else {
                let palette = if variant == 0 {[0x677935,0x9bae37,0xbac445,0xe7ce61]}
                    else {[0x235444,0x357550,0x699847,0xb2bf57]};
                for side in [-1.0,1.0] {
                    add(&mut s.cyls,[side * 0.29,1.53,0.0],[0.1,1.02,0.1],-side * 0.68,bark);
                }
                for i in 0..14 {
                    let a = i as f32 * 2.4;
                    let t = i as f32 / 13.0;
                    let r = (1.0 - t) * 0.78;
                    add(&mut s.spheres,[r*a.cos(),1.81+1.21*t,r*a.sin()],
                        [0.98,0.95,0.86],a,palette[i*4/14]);
                }
            }
        } else {
            let stone = 0xb9af99;
            let moss = 0x708042;
            for side in [-1.0,1.0] {
                let x = side * 0.56;
                let h = if side < 0.0 || variant == 5 {1.62} else {0.42};
                add(&mut s.boxes,[x,0.14,0.0],[0.82,0.28,0.86],0.0,stone);
                add(&mut s.cyls,[x,0.26+h*0.5,0.0],[0.5,h,0.5],0.0,0xd6cfbc);
                add(&mut s.boxes,[x,0.32+h,0.0],[0.68,0.16,0.72],0.0,stone);
                add(&mut s.boxes,[x,0.43+h,0.04],[0.6,0.08,0.66],0.0,moss);
            }
            if variant == 5 {
                add(&mut s.boxes,[0.0,2.18,0.0],[2.1,0.26,0.76],0.0,stone);
            } else if variant == 4 {
                add(&mut s.cyls,[0.3,0.26,0.62],[0.48,1.21,0.48],1.57,stone);
            }
        }
        for angle in 0..8 {
            let (vp,cam) = build_ortho_vp([0.0,1.67,0.0],angle as f32 * TAU / 8.0,0.58,2.1);
            let tile = image::RgbaImage::from_raw(96,96,baker.render_tile(192,vp,cam,[0.0;4],&s)).unwrap();
            image::imageops::replace(&mut atlas,&tile,variant*96,angle*96);
        }
    }
    atlas.save("assets/atlas_scenery.png").expect("save scenery");
}

// Five sockets by eight verse families. Bake only the visible side of the
// lower fittings so the moving weapon remains visible through the framework.
fn bake_fittings(baker: &Baker) {
    let mut atlas = image::RgbaImage::new(24*96,16*96);
    for slot in 0..5 {
        for (family, color) in [0xff5826,0x55ddff,0xbac5d9,0xffc431,0xaa72ff,0x60d798,0x119aff,0xc5ec38].into_iter().enumerate() {
            let tile_id = slot * 8 + family;
            let enamel=hex_rgba(color);
            let gold=hex_rgba(0xffcf6b);
            let iron=hex_rgba(0x39233a);
            for angle in 0..8 {
                let yaw=angle as f32*TAU/8.0;
                let mut s=Scene::default();
                let n=[5,2,4,7,3,4,6,5][family];
                for k in 0..n {
                    let a=TAU*(k as f32+0.5)/n as f32;
                    let (x,z)=a.sin_cos();
                    let front=(a-yaw).cos();
                    let h=[0.56,0.72,0.35,0.44,0.68,0.63,0.45,0.32][family];
                    let lean=[0.42,0.27,0.0,-0.45,-0.28,0.0,0.58,0.14][family];
                    let (radius,y,w,b)=match slot {
                        0 => (0.91,0.24,0.38,h*0.78),
                        1 => (0.88,1.07,0.26,h+0.24),
                        2 => (0.64,2.59,0.23,h),
                        3 => (1.25,1.64,0.17,h+0.23),
                        _ => (0.36,3.15,0.14,h*0.47),
                    };
                    if slot<2 && front < -0.18 {continue;}
                    let p=[radius*x,y,radius*z];
                    push(&mut s.boxes,p,[w+0.08,b,0.27],a,lean,0.0,0.0,iron);
                    let mut tip=[x*(radius+lean*b*0.46),y+b*0.43,z*(radius+lean*b*0.46)];
                    push(&mut s.boxes,p,[w,b*0.74,0.31],a,lean,0.0,0.24,enamel);
                    push(&mut s.boxes,tip,[w+0.10,0.09,0.33],a,lean,0.0,0.18,gold);
                    tip[1]+=0.12;
                    match family {
                        2 | 5 => push(&mut s.boxes,tip,[w,0.21,w],a,0.0,0.0,0.1,enamel),
                        6 | 7 => push(&mut s.spheres,tip,[w;3],a,0.0,0.0,0.34,enamel),
                        _ => push(&mut s.boxes,tip,[w*0.7,w*0.7,0.16],a,0.0,0.785,0.42,enamel),
                    }
                }
                if slot==2 || slot==4 {
                    push(&mut s.rings,[0.0,if slot==2 {2.36}else{3.08},0.0],
                        [if slot==2 {1.42}else{0.91};3],0.0,0.0,0.0,0.25,gold);
                }
                let (vp,cam)=build_ortho_vp([0.0,1.35,0.0],yaw,0.58,1.95);
                let tile=image::RgbaImage::from_raw(96,96,baker.render_tile(192,vp,cam,[0.0;4],&s)).unwrap();
                image::imageops::replace(&mut atlas,&tile,(tile_id%24*96) as i64,(tile_id/24*8+angle) as i64*96);
            }
        }
    }
    atlas.save("assets/atlas_fittings.png").expect("save fittings");
}

fn main() {
    std::fs::create_dir_all(Path::new("assets")).expect("create assets dir");
    let baker = Baker::new();
    if std::env::args().any(|arg| arg == "--fittings-only") {
        bake_fittings(&baker);
        return;
    }
    if std::env::args().any(|arg| arg == "--scenery-only") {
        bake_scenery(&baker);
        return;
    }
    if !std::env::args().any(|arg| arg == "--towers-only") {
        bake_scenery(&baker);
        bake_fittings(&baker);
    }

    // 1. Bake Towers & Modular Great Book Texture2DArray Atlas (9 layers: 2304 x 6912)
    // Each 2304x768 layer = 24 cols (frames 0..23) x 8 rows (azimuth angles 0..7) @ 96x96
    let tile_t = 96u32;
    let t_frames = 24usize;
    let layer_tw = tile_t * t_frames as u32;
    let layer_th = tile_t * 8;
    let mut towers_img = vec![0u8; (layer_tw * layer_th * 9 * 4) as usize];
    for kind in 0..9 {
        let (target, extent) = if kind == 7 {
            ([0.0, 0.85, 0.0], 2.25)
        } else if kind == 8 {
            ([0.0, 1.25, 0.0], 2.25)
        } else {
            ([0.0, 1.35, 0.0], 1.95)
        };
        let layer_off = kind as usize * (layer_tw * layer_th * 4) as usize;
        for angle_idx in 0..8 {
            let yaw = (angle_idx as f32 / 8.0) * TAU;
            let (vp, cam) = build_ortho_vp(target, yaw, 0.58, extent);
            for frame in 0..t_frames {
                let mut scene = Scene::default();
                populate_tower(kind, frame, t_frames, &mut scene);
                let lpm = if kind == 0 {
                    let heat_f = frame as f32 / (t_frames - 1) as f32;
                    [0.0, 1.88, 0.0, 0.4 + heat_f * 2.2]
                } else {
                    [0.0, 0.0, 0.0, 0.0]
                };
                let tile = baker.render_tile(tile_t * 2, vp, cam, lpm, &scene);
                for y in 0..tile_t {
                    let src_row = (y * tile_t * 4) as usize;
                    let dst_row = layer_off + (((angle_idx as u32 * tile_t + y) * layer_tw + frame as u32 * tile_t) * 4) as usize;
                    towers_img[dst_row..dst_row + (tile_t * 4) as usize]
                        .copy_from_slice(&tile[src_row..src_row + (tile_t * 4) as usize]);
                }
            }
        }
    }
    if std::env::args().any(|arg| arg == "--towers-only") {
        image::save_buffer("target/atlas_towers.png", &towers_img, layer_tw, layer_th * 9, image::ColorType::Rgba8)
            .expect("save tower preview");
        return;
    }
    image::save_buffer("assets/atlas_towers.png", &towers_img, layer_tw, layer_th * 9, image::ColorType::Rgba8)
        .expect("save atlas_towers.png");
    println!("Baked assets/atlas_towers.png (2304x6912, 9 layers x 8 angles x 24 frames)");

    // 2. Bake Monster Books Texture2DArray Atlas + 3D Page-UV Atlas (6 layers: 3072 x 6144)
    let tile_b = 128u32;
    let book_frames = 24usize;
    let layer_bw = tile_b * book_frames as u32;
    let layer_bh = tile_b * 8;
    let mut books_img = vec![0u8; (layer_bw * layer_bh * 6 * 4) as usize];
    let mut books_uv_img = vec![0u8; (layer_bw * layer_bh * 4) as usize];
    for sp in 0..6 {
        let layer_off = sp as usize * (layer_bw * layer_bh * 4) as usize;
        for angle_idx in 0..8 {
            let yaw = (angle_idx as f32 / 8.0) * TAU;
            let (vp_b, cam_b) = build_ortho_vp([0.0, 0.55, 0.0], yaw, 0.62, 0.95);
            for frame in 0..book_frames {
                let mut scene = Scene::default();
                populate_book(sp, frame, book_frames, &mut scene);
                let tile = baker.render_tile(tile_b * 2, vp_b, cam_b, [0.0; 4], &scene);
                let uv_tile = if sp == 0 {
                    baker.render_tile(tile_b * 2, vp_b, cam_b, [0.0, 0.0, 0.0, -1.0], &scene)
                } else {
                    Vec::new()
                };
                for y in 0..tile_b {
                    let src_row = (y * tile_b * 4) as usize;
                    let dst_row = layer_off + (((angle_idx as u32 * tile_b + y) * layer_bw + frame as u32 * tile_b) * 4) as usize;
                    books_img[dst_row..dst_row + (tile_b * 4) as usize]
                        .copy_from_slice(&tile[src_row..src_row + (tile_b * 4) as usize]);
                    if sp == 0 {
                        books_uv_img[dst_row..dst_row + (tile_b * 4) as usize]
                            .copy_from_slice(&uv_tile[src_row..src_row + (tile_b * 4) as usize]);
                    }
                }
            }
        }
    }
    image::save_buffer("assets/atlas_books.png", &books_img, layer_bw, layer_bh * 6, image::ColorType::Rgba8)
        .expect("save atlas_books.png");
    image::save_buffer("assets/atlas_books_uv.png", &books_uv_img, layer_bw, layer_bh, image::ColorType::Rgba8)
        .expect("save atlas_books_uv.png");
    println!("Baked assets/atlas_books.png & atlas_books_uv.png");

    // 3. Bake 16x16 Symbol Atlas
    generate_symbol_atlas();
}
