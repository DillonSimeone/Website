// Curved, Procedural-Rune, 3D-Fluttering Parchment Pages Direct Storage-Buffer Renderer
// Bindings (@group(0)):
//   0: RenderUniforms (uniform)
//   1: pages (storage, read)

struct RenderUniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>, // x = time, y = wind_dir_x, z = wind_dir_z, w = wind_speed
};

struct GpuPage {
    pos_scale: vec4<f32>, // x, y, z, scale (0 = dead)
    vel_life: vec4<f32>,  // vx, vy, vz, life
    rot_meta: vec4<f32>,  // rx, ry, rz, species_variant
};

@group(0) @binding(0) var<uniform> u: RenderUniforms;
@group(0) @binding(1) var<storage, read> pages: array<GpuPage>;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(4) pile: vec2<f32>,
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
    return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453);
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
    if (h0 > 0.25) {
        d = min(d, sd_seg(p, vec2<f32>(0.0, -0.34), vec2<f32>(0.0, 0.34)));
    } else {
        d = min(d, sd_seg(p, vec2<f32>(-0.26, -0.30), vec2<f32>(0.26, 0.30)));
    }
    if (h1 < 0.35) {
        d = min(d, sd_seg(p, vec2<f32>(0.0, 0.30), vec2<f32>(0.28, 0.06)));
    } else if (h1 < 0.70) {
        d = min(d, sd_seg(p, vec2<f32>(-0.26, 0.14), vec2<f32>(0.26, 0.14)));
    } else {
        d = min(d, abs(length(p - vec2<f32>(0.0, 0.12)) - 0.17));
    }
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
    @builtin(vertex_index) vi: u32,
    @builtin(instance_index) inst_idx: u32,
) -> VsOut {
    var out: VsOut;
    let page = pages[inst_idx];
    if (page.pos_scale.w <= 0.0 || page.vel_life.w <= 0.0) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        return out;
    }

    // Generate 4x2 curved parchment quad mesh (8 quads = 16 tris = 48 vertices)
    let quad_idx = vi / 6u;
    let tv = vi % 6u;
    let ix = quad_idx % 4u;
    let iz = quad_idx / 4u;
    var du = 0u;
    var dv = 0u;
    if (tv == 1u || tv == 2u || tv == 4u) {
        du = 1u;
    }
    if (tv == 2u || tv == 4u || tv == 5u) {
        dv = 1u;
    }
    let uv = vec2<f32>(f32(ix + du) * 0.25, f32(iz + dv) * 0.5);

    let w = 0.44;
    let h = 0.56;
    let lx = (uv.x - 0.5) * w;
    let lz = (uv.y - 0.5) * h;
    let u2 = uv.x * 2.0 - 1.0;
    let v2 = uv.y * 2.0 - 1.0;
    let base_ly = (1.0 - u2 * u2) * 0.068 + (v2 * v2) * 0.022;
    let dydx = (-4.0 * u2 / w) * 0.068;
    let dydz = (4.0 * v2 / h) * 0.022;
    let base_n = normalize(vec3<f32>(-dydx, 1.0, -dydz));

    let p = uv - vec2<f32>(0.5, 0.5);
    let page_seed = f32(inst_idx) * 0.6180339;
    let sp = page.rot_meta.w % 10.0;
    let a1 = u.time_pad.x * 5.2 + page_seed * 6.28318;

    var morph_y = base_ly;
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

    let speed_air = length(page.vel_life.xyz);
    let flutter_amp = clamp(0.025 + speed_air * 0.018 + u.time_pad.w * 0.012, 0.02, 0.11);
    let flutter = sin(a1 + lx * 7.5 + lz * 4.0) * flutter_amp;
    let fade_scale = clamp(page.vel_life.w / 0.8, 0.0, 1.0);
    let thickness=log2(max(1.0,page.pos_scale.w));
    let sc = (1.0+min(thickness*0.075,0.65))*fade_scale;

    var local_p = vec3<f32>(lx, morph_y + flutter * (abs(lx) * 2.0 + 0.15), lz) * sc;
    if(thickness>0.5){
        // Six quads form a closed pile. Remaining triangles are degenerate.
        let sx=(f32(du)-0.5)*0.44*sc;
        let sz=(f32(dv)-0.5)*0.56*sc;
        let h=thickness*0.108;
        let y=f32(dv)*h;
        switch quad_idx {
            case 0u: { local_p=vec3<f32>(sx,h,sz); }
            case 1u: { local_p=vec3<f32>(sx,0.0,-sz); }
            case 2u: { local_p=vec3<f32>(sx,y,0.28*sc); }
            case 3u: { local_p=vec3<f32>(-sx,y,-0.28*sc); }
            case 4u: { local_p=vec3<f32>(0.22*sc,y,-sx*1.2727); }
            case 5u: { local_p=vec3<f32>(-0.22*sc,y,sx*1.2727); }
            default: { local_p=vec3<f32>(0.0); }
        }
    }
    let rx = rot_x(local_p, page.rot_meta.x);
    let rz = rot_z(rx, page.rot_meta.z);
    let world_p = rot_y(rz, page.rot_meta.y) + page.pos_scale.xyz;
    let n_rot = rot_y(rot_z(rot_x(base_n, page.rot_meta.x), page.rot_meta.z), page.rot_meta.y);

    out.clip_pos = u.view_proj * vec4<f32>(world_p, 1.0);
    out.normal = n_rot;
    out.uv = uv;
    out.page_seed = page_seed;
    out.pile = vec2<f32>(thickness,local_p.y);
    out.species = sp+select(0.0,1000.0,page.rot_meta.w>=999.0);
    return out;
}

@fragment
fn fs_main(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    let n = select(-normalize(in.normal), normalize(in.normal), front);
    let sun = normalize(vec3<f32>(0.55, 0.80, 0.35));
    let ndl = max(dot(n, sun), 0.0);
    let uv = in.uv;
    let seed = in.page_seed;
    let sp = in.species%10.0;
    let t = u.time_pad.x;

    // Warm procedural parchment base + aged vignette + double-ruled sepia border
    let d_edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    let grain = (hash21(floor(uv * 48.0) + vec2<f32>(seed, seed * 0.7)) - 0.5) * 0.06;
    var base = vec3<f32>(0.88, 0.78, 0.58) * (0.86 + smoothstep(0.0, 0.14, d_edge) * 0.16 + grain);
    let border = step(0.05, d_edge) * step(d_edge, 0.075);
    base = mix(base, vec3<f32>(0.36, 0.22, 0.11), border * 0.85);

    // Pure WGSL Procedural SDF Glyph Grid + Central Alchemical Circle / Sigil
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
        if (uv.y > 0.72) {
            let gx = floor(uv.x * 5.0);
            let cell_p = vec2<f32>(fract(uv.x * 5.0) - 0.5, (uv.y - 0.81) * 5.5);
            glyph = max(glyph, eval_rune_cell(cell_p, seed * 17.0 + gx) * inside);
        }
        glyph = max(glyph, circle_mask * inside);
    } else {
        let grid_uv = (uv - vec2<f32>(0.12, 0.12)) / 0.76;
        let col_i = floor(grid_uv.x * 3.0);
        let row_i = floor(grid_uv.y * 4.0);
        let cell_p = vec2<f32>(fract(grid_uv.x * 3.0) - 0.5, fract(grid_uv.y * 4.0) - 0.5);
        glyph = eval_rune_cell(cell_p, seed * 31.0 + col_i * 7.0 + row_i * 13.0) * inside;
    }

    var ink_col = vec3<f32>(0.16, 0.09, 0.05);
    var emission = vec3<f32>(0.0);

    if (sp < 0.5) {
        let pulse = 0.5 + 0.5 * sin(t * 4.0 + seed);
        ink_col = mix(vec3<f32>(0.22, 0.08, 0.05), vec3<f32>(0.68, 0.12, 0.08), circle_mask);
        emission += vec3<f32>(0.75, 0.45, 0.12) * circle_mask * pulse * 0.25;
    } else if (sp < 1.5) {
        let vein = step(0.54, fract(uv.x * 6.0 + sin(uv.y * 12.0) * 0.3));
        base = mix(base, mix(vec3<f32>(0.18, 0.38, 0.12), vec3<f32>(0.54, 0.56, 0.30), vein * 0.55), 0.58);
        let breathe = 0.5 + 0.5 * sin(t * 3.2 + uv.y * 5.0 + seed);
        ink_col = vec3<f32>(0.06, 0.22, 0.08);
        emission += vec3<f32>(0.20, 0.82, 0.35) * glyph * breathe * 0.45;
    } else if (sp < 2.5) {
        let wave = 0.5 + 0.5 * sin(t * 5.5 - uv.y * 10.0 + uv.x * 6.0);
        base = mix(base, vec3<f32>(0.22, 0.38, 0.46), 0.55);
        ink_col = vec3<f32>(0.06, 0.18, 0.34);
        emission += vec3<f32>(0.24, 0.68, 0.92) * (glyph * wave * 0.55 + pow(ndl, 6.0) * 0.25);
    } else if (sp < 3.5) {
        let pulse = 0.5 + 0.5 * sin(t * 6.0 + r_c * 14.0 + seed);
        base = mix(base * 0.22, vec3<f32>(0.12, 0.08, 0.18), 0.78);
        ink_col = vec3<f32>(0.55, 0.22, 0.90);
        emission += vec3<f32>(0.68, 0.25, 0.98) * glyph * (0.65 + pulse * 0.65);
    } else if (sp < 4.5) {
        let sweep = 0.5 + 0.5 * sin(t * 4.5 - uv.x * 8.0 - uv.y * 6.0 + seed);
        base = mix(base, vec3<f32>(0.96, 0.84, 0.46), 0.36);
        ink_col = vec3<f32>(0.42, 0.24, 0.04);
        emission += vec3<f32>(0.98, 0.76, 0.20) * glyph * sweep * 0.72;
    } else if (sp < 5.5) {
        let fire = 1.0 - smoothstep(0.0, 0.18, d_edge);
        let flk = sin(t * 14.0 + uv.x * 12.0 + uv.y * 10.0) * 0.5 + 0.5;
        let orb = 0.5 + 0.5 * sin(atan2(center.y, center.x) * 4.0 - t * 8.0);
        base = mix(base * 0.14, vec3<f32>(0.05, 0.03, 0.02), 0.84);
        ink_col = vec3<f32>(0.95, 0.34, 0.06);
        emission += mix(vec3<f32>(0.95, 0.16, 0.02), vec3<f32>(1.0, 0.72, 0.08), flk) * fire * 1.40;
        emission += vec3<f32>(1.0, 0.48, 0.10) * glyph * (0.65 + orb * 0.65);
    } else {
        let sweep = 0.5 + 0.5 * sin(t * 2.8 - uv.y * 7.0 + seed);
        base = mix(base, vec3<f32>(0.96, 0.90, 0.74), 0.55);
        ink_col = mix(vec3<f32>(0.26, 0.14, 0.06), vec3<f32>(0.76, 0.16, 0.12), circle_mask);
        emission += vec3<f32>(0.96, 0.76, 0.24) * glyph * (0.35 + sweep * 0.55);
    }

    base = mix(base, ink_col, glyph * 0.92);
    let linear_base = pow(max(base, vec3<f32>(0.0)), vec3<f32>(2.2));
    var lit = linear_base * (0.48 + ndl * 0.56) + emission * 0.75;
    // Crimson thread & needle glint when reeled in by a Bookbinder Press
    if (in.species >= 999.0) {
        let stitch = step(0.5, fract((uv.x + uv.y) * 10.0 - t * 6.0));
        let edge_thread = 1.0 - smoothstep(0.0, 0.14, d_edge);
        lit = mix(lit, vec3<f32>(1.0, 0.15, 0.15) * 1.4, edge_thread * (0.55 + 0.45 * stitch));
    }
    if(in.pile.x>0.5 && in.pile.y<in.pile.x*0.105){
        lit=mix(vec3<f32>(0.21,0.085,0.034),vec3<f32>(0.82,0.63,0.38),step(0.32,fract(in.pile.y*23.0)));
    }
    return vec4<f32>(lit, 1.0);
}
