//! Curved, textured, 3D-fluttering parchment pages renderer (death bursts & loose road pages).
//! Generates a procedural 256x256 2x2 parchment atlas (text, diagrams, star charts, runes)
//! and renders arched 3-segment double-sided page quads with full 3D Euler rotation + wind flutter.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

pub const MAX_PAGE_INSTANCES: usize = 640;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct PageVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct PageInstance {
    pub pos_scale: [f32; 4],
    pub rot_euler: [f32; 4],
    pub variant_flutter: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct PageUniforms {
    view_proj: [[f32; 4]; 4],
    time: [f32; 4],
}

const PAGE_SHADER: &str = r#"
struct Uniforms {
    view_proj: mat4x4<f32>,
    time: vec4<f32>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var page_tex: texture_2d<f32>;
@group(0) @binding(2) var page_samp: sampler;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) page_seed: f32,
    @location(3) species: f32,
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

fn hash21(p: vec2<f32>) -> f32 {
    let h = fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453);
    return h;
}

fn sd_seg(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    return length(pa - ba * h);
}

// Synthesizes a unique Elder-Futhark / alchemical stroke glyph in local cell [-0.5, 0.5]^2
fn eval_rune_cell(p: vec2<f32>, seed: f32) -> f32 {
    let h0 = hash21(vec2<f32>(seed, 1.3));
    let h1 = hash21(vec2<f32>(seed, 4.7));
    let h2 = hash21(vec2<f32>(seed, 9.1));
    var d = 1.0;
    // Central stave or diagonal spine
    if (h0 > 0.25) {
        d = min(d, sd_seg(p, vec2<f32>(0.0, -0.34), vec2<f32>(0.0, 0.34)));
    } else {
        d = min(d, sd_seg(p, vec2<f32>(-0.26, -0.30), vec2<f32>(0.26, 0.30)));
    }
    // Upper branch stroke
    if (h1 < 0.35) {
        d = min(d, sd_seg(p, vec2<f32>(0.0, 0.30), vec2<f32>(0.28, 0.06)));
    } else if (h1 < 0.70) {
        d = min(d, sd_seg(p, vec2<f32>(-0.26, 0.14), vec2<f32>(0.26, 0.14)));
    } else {
        d = min(d, abs(length(p - vec2<f32>(0.0, 0.12)) - 0.17));
    }
    // Lower/cross branch stroke
    if (h2 < 0.33) {
        d = min(d, sd_seg(p, vec2<f32>(0.0, -0.02), vec2<f32>(-0.26, -0.28)));
    } else if (h2 < 0.66) {
        d = min(d, sd_seg(p, vec2<f32>(-0.22, -0.18), vec2<f32>(0.24, 0.18)));
    } else {
        d = min(d, sd_seg(p, vec2<f32>(0.0, -0.28), vec2<f32>(0.26, -0.04)));
    }
    return 1.0 - smoothstep(0.045, 0.085, d);
}

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) pos_scale: vec4<f32>,
    @location(4) rot_euler: vec4<f32>,
    @location(5) variant_flutter: vec4<f32>, // x = unique seed, y = arch_scale, z = flutter amp, w = species (0..6)
) -> VsOut {
    let p = uv - vec2<f32>(0.5, 0.5);
    let a1 = u.time.x * 5.2 + rot_euler.w;
    let sp = variant_flutter.w;

    var morph_y = 0.0;
    if (sp < 0.5) {
        // 0: Crimson (Scriptorium) — antique vellum roll
        morph_y = (p.x * p.x * 2.8 - 0.08) * 0.16 + sin(a1 * 1.1 + p.y * 6.0) * p.y * 0.045;
    } else if (sp < 1.5) {
        // 1: Emerald (Canopy) — folded V-leaf channel + diagonal twist
        morph_y = (abs(p.x) * 0.22 - 0.05) + p.x * p.y * sin(a1 * 1.2) * 0.42;
    } else if (sp < 2.5) {
        // 2: Cobalt (Ocean) — limp waterlogged undulation
        morph_y = sin(a1 * 0.9 + p.y * 8.0 + p.x * 4.0) * 0.055 + p.y * p.y * 0.04;
    } else if (sp < 3.5) {
        // 3: Violet (Arcane) — rigid crystalline rune-slab
        morph_y = p.x * 0.015;
    } else if (sp < 4.5) {
        // 4: Amber/Chapbook (Celestial) — silky buoyant arch
        morph_y = (p.x * p.x * 2.2 - 0.06) * 0.18 + sin(a1 * 0.8 + p.y * 4.5) * 0.045;
    } else if (sp < 5.5) {
        // 5: Obsidian (Hell) — scorched edges curled upward
        let r_corner = length(p * vec2<f32>(1.3, 1.0));
        morph_y = pow(max(0.0, r_corner - 0.16) * 2.2, 2.0) * 0.20 + sin(a1 * 2.4 + p.x * 10.0) * 0.015;
    } else {
        // 6: Great Book Summit Page — gentle graceful book-page arch
        morph_y = sin(uv.x * 3.14159) * 0.055;
    }

    let flutter = sin(a1 + pos.x * 7.5 + pos.z * 4.0) * variant_flutter.z;
    var local_p = pos;
    local_p.y = morph_y * max(variant_flutter.y, 0.35) + flutter * (abs(pos.x) * 2.0 + 0.15);
    local_p = local_p * pos_scale.w;

    let rx = rot_x(local_p, rot_euler.x);
    let rz = rot_z(rx, rot_euler.z);
    let world_p = rot_y(rz, rot_euler.y) + pos_scale.xyz;
    let n_rot = rot_y(rot_z(rot_x(normal, rot_euler.x), rot_euler.z), rot_euler.y);

    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(world_p, 1.0);
    out.normal = n_rot;
    out.uv = uv;
    out.page_seed = variant_flutter.x;
    out.species = sp;
    return out;
}

@fragment
fn fs_main(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    let n = select(-normalize(in.normal), normalize(in.normal), front);
    let sun = normalize(vec3<f32>(0.55, 0.80, 0.35));
    let ndl = max(dot(n, sun), 0.0);
    let uv = in.uv;
    let seed = in.page_seed;
    let sp = in.species;
    let t = u.time.x;

    // Warm procedural parchment base + aged vignette + double-ruled sepia border
    let d_edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    let grain = (hash21(floor(uv * 48.0) + vec2<f32>(seed, seed * 0.7)) - 0.5) * 0.06;
    var base = vec3<f32>(0.88, 0.78, 0.58) * (0.86 + smoothstep(0.0, 0.14, d_edge) * 0.16 + grain);
    let border = step(0.05, d_edge) * step(d_edge, 0.075);
    base = mix(base, vec3<f32>(0.36, 0.22, 0.11), border * 0.85);

    // Pure WGSL Procedural SDF Glyph Grid + Central Alchemical Circle / Sigil!
    let inside = step(0.11, uv.x) * step(uv.x, 0.89) * step(0.11, uv.y) * step(uv.y, 0.89);
    let has_circle = hash21(vec2<f32>(seed, 21.3)) > 0.42;
    let center = uv - vec2<f32>(0.5, 0.48);
    let r_c = length(center);
    var glyph = 0.0;
    var circle_mask = 0.0;

    if (has_circle) {
        let ang = atan2(center.y, center.x);
        let rot_ang = ang + select(0.0, t * 1.1, sp > 2.5);
        let ring1 = 1.0 - smoothstep(0.014, 0.028, abs(r_c - 0.24));
        let ring2 = 1.0 - smoothstep(0.010, 0.022, abs(r_c - 0.16));
        let spokes = (1.0 - smoothstep(0.012, 0.025, abs(sin(rot_ang * 3.0)) * r_c)) * step(r_c, 0.24);
        circle_mask = clamp(ring1 + ring2 * 0.8 + spokes * 0.65, 0.0, 1.0);
        // Bottom rune caption row
        if (uv.y > 0.72) {
            let gx = floor(uv.x * 5.0);
            let cell_p = vec2<f32>(fract(uv.x * 5.0) - 0.5, (uv.y - 0.81) * 5.5);
            glyph = max(glyph, eval_rune_cell(cell_p, seed * 17.0 + gx) * inside);
        }
        glyph = max(glyph, circle_mask * inside);
    } else {
        // 3x4 Procedural Elder-Rune Grid (every page seed generates unique symbols!)
        let grid_uv = (uv - vec2<f32>(0.12, 0.12)) / 0.76;
        let col_i = floor(grid_uv.x * 3.0);
        let row_i = floor(grid_uv.y * 4.0);
        let cell_p = vec2<f32>(fract(grid_uv.x * 3.0) - 0.5, fract(grid_uv.y * 4.0) - 0.5);
        glyph = eval_rune_cell(cell_p, seed * 31.0 + col_i * 7.0 + row_i * 13.0) * inside;
    }

    // Combo Animations & Species Finishes
    var ink_col = vec3<f32>(0.16, 0.09, 0.05);
    var emission = vec3<f32>(0.0);

    if (sp < 0.5) {
        // Crimson (Scriptorium): crimson drop-seal + shimmering gold marginalia
        let pulse = 0.5 + 0.5 * sin(t * 4.0 + seed);
        ink_col = mix(vec3<f32>(0.22, 0.08, 0.05), vec3<f32>(0.68, 0.12, 0.08), circle_mask);
        emission += vec3<f32>(0.75, 0.45, 0.12) * circle_mask * pulse * 0.25;
    } else if (sp < 1.5) {
        // Emerald (Canopy): botanical leaf parchment + breathing emerald glyph glow
        let vein = step(0.54, fract(uv.x * 6.0 + sin(uv.y * 12.0) * 0.3));
        base = mix(base, mix(vec3<f32>(0.18, 0.38, 0.12), vec3<f32>(0.54, 0.56, 0.30), vein * 0.55), 0.58);
        let breathe = 0.5 + 0.5 * sin(t * 3.2 + uv.y * 5.0 + seed);
        ink_col = vec3<f32>(0.06, 0.22, 0.08);
        emission += vec3<f32>(0.20, 0.82, 0.35) * glyph * breathe * 0.45;
    } else if (sp < 2.5) {
        // Cobalt (Ocean): wet waterlogged vellum + rippling blue ink wave
        let wave = 0.5 + 0.5 * sin(t * 5.5 - uv.y * 10.0 + uv.x * 6.0);
        base = mix(base, vec3<f32>(0.22, 0.38, 0.46), 0.55);
        ink_col = vec3<f32>(0.06, 0.18, 0.34);
        emission += vec3<f32>(0.24, 0.68, 0.92) * (glyph * wave * 0.55 + pow(ndl, 6.0) * 0.25);
    } else if (sp < 3.5) {
        // Violet (Arcane): dark slate + pulsing levitation amethyst runes
        let pulse = 0.5 + 0.5 * sin(t * 6.0 + r_c * 14.0 + seed);
        base = mix(base * 0.22, vec3<f32>(0.12, 0.08, 0.18), 0.78);
        ink_col = vec3<f32>(0.55, 0.22, 0.90);
        emission += vec3<f32>(0.68, 0.25, 0.98) * glyph * (0.65 + pulse * 0.65);
    } else if (sp < 4.5) {
        // Amber/Chapbook (Celestial): radiant golden parchment + sweeping solar shimmer wave
        let sweep = 0.5 + 0.5 * sin(t * 4.5 - uv.x * 8.0 - uv.y * 6.0 + seed);
        base = mix(base, vec3<f32>(0.96, 0.84, 0.46), 0.36);
        ink_col = vec3<f32>(0.42, 0.24, 0.04);
        emission += vec3<f32>(0.98, 0.76, 0.20) * glyph * sweep * 0.72;
    } else if (sp < 5.5) {
        // Obsidian (Hell): charred parchment + orbiting ember sparks + smoldering fire border
        let fire = 1.0 - smoothstep(0.0, 0.18, d_edge);
        let flk = sin(t * 14.0 + uv.x * 12.0 + uv.y * 10.0) * 0.5 + 0.5;
        let orb = 0.5 + 0.5 * sin(atan2(center.y, center.x) * 4.0 - t * 8.0);
        base = mix(base * 0.14, vec3<f32>(0.05, 0.03, 0.02), 0.84);
        ink_col = vec3<f32>(0.95, 0.34, 0.06);
        emission += mix(vec3<f32>(0.95, 0.16, 0.02), vec3<f32>(1.0, 0.72, 0.08), flk) * fire * 1.40;
        emission += vec3<f32>(1.0, 0.48, 0.10) * glyph * (0.65 + orb * 0.65);
    } else {
        // Great Book Summit Pages: bright illuminated vellum + golden animated celestial runes!
        let sweep = 0.5 + 0.5 * sin(t * 2.8 - uv.y * 7.0 + seed);
        base = mix(base, vec3<f32>(0.96, 0.90, 0.74), 0.55);
        ink_col = mix(vec3<f32>(0.26, 0.14, 0.06), vec3<f32>(0.76, 0.16, 0.12), circle_mask);
        emission += vec3<f32>(0.96, 0.76, 0.24) * glyph * (0.35 + sweep * 0.55);
    }

    base = mix(base, ink_col, glyph * 0.92);
    let lit = base * (0.48 + ndl * 0.56) + emission;
    return vec4<f32>(lit, 1.0);
}
"#;

fn build_curved_page_mesh() -> Vec<PageVertex> {
    let mut verts = Vec::new();
    let segs_x = 4usize;
    let segs_z = 2usize;
    let w = 0.44_f32;
    let h = 0.56_f32;

    let pt = |u: f32, v: f32| -> PageVertex {
        let lx = (u - 0.5) * w;
        let lz = (v - 0.5) * h;
        let u2 = u * 2.0 - 1.0;
        let v2 = v * 2.0 - 1.0;
        // Graceful parchment arch across width + subtle curl at top/bottom corners
        let ly = (1.0 - u2 * u2) * 0.068 + (v2 * v2) * 0.022;
        let dydx = (-4.0 * u2 / w) * 0.068;
        let dydz = (4.0 * v2 / h) * 0.022;
        let len = (dydx * dydx + 1.0 + dydz * dydz).sqrt();
        PageVertex {
            pos: [lx, ly, lz],
            normal: [-dydx / len, 1.0 / len, -dydz / len],
            uv: [u, v],
        }
    };

    for ix in 0..segs_x {
        let u0 = ix as f32 / segs_x as f32;
        let u1 = (ix + 1) as f32 / segs_x as f32;
        for iz in 0..segs_z {
            let v0 = iz as f32 / segs_z as f32;
            let v1 = (iz + 1) as f32 / segs_z as f32;
            let a = pt(u0, v0);
            let b = pt(u1, v0);
            let c = pt(u1, v1);
            let d = pt(u0, v1);
            verts.push(a);
            verts.push(b);
            verts.push(c);
            verts.push(a);
            verts.push(c);
            verts.push(d);
        }
    }
    verts
}

/// Generates a 256x256 RGBA8 2x2 atlas of 4 illustrated parchment pages.
fn generate_parchment_atlas() -> Vec<u8> {
    let size = 256usize;
    let mut img = vec![0u8; size * size * 4];

    let hash = |x: i32, y: i32| -> f32 {
        let mut n = (x.wrapping_mul(374_761_393)).wrapping_add(y.wrapping_mul(668_265_263));
        n = (n ^ (n >> 13)).wrapping_mul(1_274_126_177);
        ((n ^ (n >> 16)) as u32 & 0xff) as f32 / 255.0
    };

    let set_px = |buf: &mut [u8], x: usize, y: usize, r: u8, g: u8, b: u8| {
        if x < size && y < size {
            let idx = (y * size + x) * 4;
            buf[idx] = r;
            buf[idx + 1] = g;
            buf[idx + 2] = b;
            buf[idx + 3] = 255;
        }
    };

    // Base warm parchment with vignette & paper grain in each 128x128 quadrant
    for qy in 0..2 {
        for qx in 0..2 {
            let ox = qx * 128;
            let oy = qy * 128;
            for ly in 0..128 {
                for lx in 0..128 {
                    let edge = (lx.min(127 - lx).min(ly.min(127 - ly)) as f32 / 14.0).clamp(0.0, 1.0);
                    let grain = (hash((ox + lx) as i32, (oy + ly) as i32) - 0.5) * 14.0;
                    let r = (232.0 + edge * 18.0 + grain).clamp(0.0, 255.0) as u8;
                    let g = (214.0 + edge * 22.0 + grain).clamp(0.0, 255.0) as u8;
                    let b = (176.0 + edge * 26.0 + grain).clamp(0.0, 255.0) as u8;
                    set_px(&mut img, ox + lx, oy + ly, r, g, b);

                    // Thin sepia border frame
                    if ((lx == 7 || lx == 120) && (7..=120).contains(&ly))
                        || ((ly == 7 || ly == 120) && (7..=120).contains(&lx))
                    {
                        set_px(&mut img, ox + lx, oy + ly, 128, 92, 58);
                    }
                }
            }
        }
    }

    let draw_text_line = |buf: &mut [u8], ox: usize, oy: usize, x0: usize, x1: usize, y: usize, seed: i32| {
        let mut x = x0;
        while x < x1 {
            let word_len = 5 + ((hash(x as i32 + seed, y as i32) * 14.0) as usize);
            let end = (x + word_len).min(x1);
            for px in x..end {
                let jitter = if hash(px as i32, y as i32 + seed) > 0.72 { 1 } else { 0 };
                set_px(buf, ox + px, oy + y, 56, 38, 24);
                set_px(buf, ox + px, oy + y + 1, 72, 50, 32);
                if jitter == 1 {
                    set_px(buf, ox + px, oy + y.saturating_sub(1), 88, 62, 40);
                }
            }
            x = end + 3;
        }
    };

    // Quadrant (0, 0): Illuminated Chronicle (crimson drop-cap + paragraphs)
    for y in 16..42 {
        for x in 16..42 {
            let border = x == 16 || x == 41 || y == 16 || y == 41;
            let inner = x >= 22 && x <= 35 && (y == 22 || y == 35 || x == 22 || (x == 35 && y > 28));
            if border {
                set_px(&mut img, x, y, 212, 163, 72);
            } else if inner {
                set_px(&mut img, x, y, 245, 224, 152);
            } else {
                set_px(&mut img, x, y, 168, 40, 36);
            }
        }
    }
    for row in 0..4 {
        draw_text_line(&mut img, 0, 0, 48, 112, 19 + row * 7, row as i32 * 13);
    }
    for row in 0..9 {
        draw_text_line(&mut img, 0, 0, 16, 112, 50 + row * 7, 100 + row as i32 * 17);
    }

    // Quadrant (1, 0): Architectural Tower of Babel Diagram + Captions
    let ox = 128usize;
    let oy = 0usize;
    let tiers = [(28, 98, 72, 86), (36, 90, 56, 72), (44, 82, 40, 56), (52, 74, 24, 40)];
    for &(x0, x1, y0, y1) in &tiers {
        for y in y0..=y1 {
            for x in x0..=x1 {
                if x == x0 || x == x1 || y == y0 || y == y1 {
                    set_px(&mut img, ox + x, oy + y, 74, 46, 26);
                } else if (x + y) % 5 == 0 {
                    set_px(&mut img, ox + x, oy + y, 194, 156, 104);
                }
            }
        }
    }
    // Golden halo above diagram tower
    for a in 0..48 {
        let ang = (a as f32 / 48.0) * std::f32::consts::TAU;
        let hx = (63.0 + ang.cos() * 14.0) as usize;
        let hy = (18.0 + ang.sin() * 4.5) as usize;
        set_px(&mut img, ox + hx, oy + hy, 206, 146, 36);
    }
    for row in 0..3 {
        draw_text_line(&mut img, ox, oy, 18, 110, 95 + row * 7, 210 + row as i32);
    }

    // Quadrant (0, 1): Celestial Star Chart & Astrolabe
    let ox = 0usize;
    let oy = 128usize;
    for r in [16.0_f32, 30.0, 42.0] {
        for s in 0..180 {
            let ang = (s as f32 / 180.0) * std::f32::consts::TAU;
            let px = (64.0 + ang.cos() * r) as usize;
            let py = (54.0 + ang.sin() * r) as usize;
            set_px(&mut img, ox + px, oy + py, 52, 72, 128);
        }
    }
    let stars = [(42, 34), (78, 28), (92, 58), (64, 54), (36, 68), (74, 78)];
    for &(sx, sy) in &stars {
        for dy in -2i32..=2 {
            for dx in -2i32..=2 {
                if dx.abs() + dy.abs() <= 2 {
                    set_px(&mut img, (ox as i32 + sx + dx) as usize, (oy as i32 + sy + dy) as usize, 186, 122, 24);
                }
            }
        }
    }
    for row in 0..2 {
        draw_text_line(&mut img, ox, oy, 16, 112, 102 + row * 7, 340 + row as i32);
    }

    // Quadrant (1, 1): Two-Column Arcane Folio with Red Divider & Marginal Sigils
    let ox = 128usize;
    let oy = 128usize;
    for y in 16..112 {
        set_px(&mut img, ox + 64, oy + y, 162, 48, 38);
    }
    for row in 0..13 {
        draw_text_line(&mut img, ox, oy, 15, 59, 18 + row * 7, 420 + row as i32);
        draw_text_line(&mut img, ox, oy, 69, 113, 18 + row * 7, 520 + row as i32);
    }
    // Colored marginal ink seal in lower-right
    for dy in -8i32..=8 {
        for dx in -8i32..=8 {
            if dx * dx + dy * dy <= 64 {
                set_px(&mut img, (ox as i32 + 96 + dx) as usize, (oy as i32 + 96 + dy) as usize, 48, 124, 118);
            }
        }
    }

    img
}

pub struct PagesRenderer {
    pipeline: wgpu::RenderPipeline,
    vbuf: wgpu::Buffer,
    vert_count: u32,
    inst_buf: wgpu::Buffer,
    uniform_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    pub count: u32,
}

impl PagesRenderer {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, color_format: wgpu::TextureFormat) -> Self {
        let atlas_rgba = generate_parchment_atlas();
        let tex_size = wgpu::Extent3d {
            width: 256,
            height: 256,
            depth_or_array_layers: 1,
        };
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("page_atlas_tex"),
            size: tex_size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        queue.write_texture(
            wgpu::ImageCopyTexture {
                texture: &texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &atlas_rgba,
            wgpu::ImageDataLayout {
                offset: 0,
                bytes_per_row: Some(256 * 4),
                rows_per_image: Some(256),
            },
            tex_size,
        );
        let tex_view = texture.create_view(&Default::default());
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("page_atlas_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("page_ubuf"),
            contents: bytemuck::bytes_of(&PageUniforms {
                view_proj: [[0.0; 4]; 4],
                time: [0.0; 4],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("page_bgl"),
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
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("page_bg"),
            layout: &bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&tex_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
            ],
        });

        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("page_pl"),
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("page_shader"),
            source: wgpu::ShaderSource::Wgsl(PAGE_SHADER.into()),
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("page_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<PageVertex>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<PageInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![3 => Float32x4, 4 => Float32x4, 5 => Float32x4],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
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

        let verts = build_curved_page_mesh();
        let vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("page_vbuf"),
            contents: bytemuck::cast_slice(&verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let inst_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("page_inst_buf"),
            size: (MAX_PAGE_INSTANCES * std::mem::size_of::<PageInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        Self {
            pipeline,
            vbuf,
            vert_count: verts.len() as u32,
            inst_buf,
            uniform_buf,
            bind_group,
            count: 0,
        }
    }

    pub fn upload(&mut self, queue: &wgpu::Queue, view_proj: [[f32; 4]; 4], time: f32, instances: &[PageInstance]) {
        queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&PageUniforms {
                view_proj,
                time: [time, 0.0, 0.0, 0.0],
            }),
        );
        let n = instances.len().min(MAX_PAGE_INSTANCES);
        self.count = n as u32;
        if n > 0 {
            queue.write_buffer(&self.inst_buf, 0, bytemuck::cast_slice(&instances[..n]));
        }
    }

    pub fn draw<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>) {
        if self.count == 0 {
            return;
        }
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.set_vertex_buffer(0, self.vbuf.slice(..));
        pass.set_vertex_buffer(1, self.inst_buf.slice(..));
        pass.draw(0..self.vert_count, 0..self.count);
    }
}
