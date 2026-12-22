// HD-2D 8-Angle x 24-Frame Baked Texture2DArray Billboard Renderer for 131,072+ Monster Books.
// Overlays 16x16 Symbol Atlas (book_id-seeded start + drift) onto parchment pages,
// and draws side-embedded bookmarks protruding strictly from the outer edges.

const BOOK_FLAG_FLYING: u32 = 1u << 1u;
const BOOK_FLAG_AIRBORNE: u32 = 1u << 2u;
const BOOK_FLAG_FALLING: u32 = 1u << 3u;
const BOOK_FLAG_BOSS: u32 = 1u << 4u;

struct BookRenderUniforms {
    view_proj: mat4x4<f32>,
    cam_pos: vec4<f32>,
    time_pad: vec4<f32>,
};

struct GpuBook {
    pos_yaw: vec4<f32>,      // x, y, z, yaw
    vel_phase: vec4<f32>,    // vx, vy, vz, phase
    scale_mass: vec4<f32>,   // sx, sy, sz, mass
    rot_status: vec4<f32>,   // pitch, roll, burn_timer, glue_timer
    wet_flash_hp: vec4<f32>, // wet_timer, hit_flash, max_hp, base_speed
    color_flags: vec4<u32>,  // color_hex, flags, (heart_dmg << 16) | reward, (hit_side << 24) | (stuck << 20) | (eaten << 8) | species_id
};

@group(0) @binding(0) var<uniform> u: BookRenderUniforms;
@group(0) @binding(1) var<storage, read> books: array<GpuBook>;
@group(0) @binding(2) var<storage, read> alive_indices: array<u32>;
@group(0) @binding(3) var atlas_tex: texture_2d_array<f32>;
@group(0) @binding(4) var atlas_samp: sampler;
@group(0) @binding(5) var symbols_tex: texture_2d<f32>;
@group(0) @binding(6) var books_uv_tex: texture_2d<f32>;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) atlas_uv: vec2<f32>,
    @location(1) local_uv: vec2<f32>,
    @location(2) tint: vec3<f32>,
    @location(3) params0: vec4<f32>, // emissive, bloat, is_boss, stuck_count
    @location(4) @interpolate(flat) seed_info: vec4<u32>, // species_id, book_id, hit_side, 0
};

fn hex_to_linear(hex: u32) -> vec3<f32> {
    let r = f32((hex >> 16u) & 0xffu) / 255.0;
    let g = f32((hex >> 8u) & 0xffu) / 255.0;
    let b = f32(hex & 0xffu) / 255.0;
    return pow(max(vec3<f32>(r, g, b), vec3<f32>(0.0001)), vec3<f32>(2.2));
}

@vertex
fn vs_main(
    @builtin(instance_index) inst_idx: u32,
    @location(0) quad_uv: vec2<f32>,
) -> VsOut {
    let book_id = alive_indices[inst_idx];
    let b = books[book_id];

    let flags = b.color_flags.y;
    let is_flying = (flags & BOOK_FLAG_FLYING) != 0u;
    let is_airborne = (flags & BOOK_FLAG_AIRBORNE) != 0u;
    let is_falling = (flags & BOOK_FLAG_FALLING) != 0u;
    let is_boss = select(0.0, 1.0, (flags & BOOK_FLAG_BOSS) != 0u);

    let time = u.time_pad.x;
    let phase = b.vel_phase.w;
    let hop = select(0.0, abs(sin(phase)) * 0.14, !is_airborne && !is_falling && !is_flying);

    let hit_flash = b.wet_flash_hp.y;
    let squash = clamp(hit_flash * 4.5, 0.0, 0.65);
    let sq_y = max(1.0 - squash * 0.30, 0.58);
    let sq_x = 1.0 + squash * 0.28;

    let size_base = max(b.scale_mass.x, b.scale_mass.y) * 1.9;
    let w = size_base * sq_x;
    let h = size_base * sq_y;

    let center = vec3<f32>(b.pos_yaw.x, b.pos_yaw.y + hop + h * 0.32, b.pos_yaw.z);
    let to_cam_vec = u.cam_pos.xyz - center;
    let to_cam = normalize(to_cam_vec);
    var right = cross(vec3<f32>(0.0, 1.0, 0.0), to_cam);
    if (dot(right, right) < 0.0001) {
        right = vec3<f32>(1.0, 0.0, 0.0);
    } else {
        right = normalize(right);
    }
    let up = cross(to_cam, right);

    let stuck_count = (b.color_flags.w >> 20u) & 0xfu;
    let hit_side = (b.color_flags.w >> 24u) & 0x3u;
    let side_sign = select(1.0, -1.0, (hit_side & 1u) != 0u);
    let tilt = b.rot_status.y * 0.8 + sin(phase * 0.5) * 0.05 + f32(stuck_count) * 0.075 * side_sign;
    let ct = cos(tilt);
    let st = sin(tilt);
    let rot_p = vec2<f32>(quad_uv.x * ct - quad_uv.y * st, quad_uv.x * st + quad_uv.y * ct);
    let wp = center + right * (rot_p.x * w) + up * (rot_p.y * h);

    // 24 frames x 8 angles per species layer
    let species_id = min(b.color_flags.w & 0xffu, 5u);
    let rel_yaw = atan2(to_cam_vec.x, to_cam_vec.z) - b.pos_yaw.w;
    let norm_yaw = fract(rel_yaw / 6.283185 + 4.0);
    let angle_idx = u32(round(norm_yaw * 8.0)) % 8u;
    let frame = u32(fract(phase / 6.283185) * 24.0) % 24u;

    let u_cell = (f32(frame) + (quad_uv.x + 0.5)) / 24.0;
    let v_cell = (f32(angle_idx) + (0.5 - quad_uv.y)) / 8.0;

    var tint = vec3<f32>(1.0, 1.0, 1.0);
    var emissive = 0.0;
    if (hit_flash > 0.0) {
        tint = vec3<f32>(2.4, 2.4, 2.4);
        emissive = 0.5;
    } else if (b.rot_status.z > 0.0) {
        tint = mix(tint, hex_to_linear(0xff7722u) * 1.5, 0.65 + sin(time * 24.0) * 0.2);
        emissive = 0.35;
    } else if (b.rot_status.w > 0.0) {
        tint = mix(tint, hex_to_linear(0xd9e07eu) * 1.2, 0.55);
    } else if (b.wet_flash_hp.x > 0.0) {
        tint = mix(tint, hex_to_linear(0x28b5ffu) * 1.35, 0.65);
    }

    let eaten_pages = (b.color_flags.w >> 8u) & 0xfffu;
    let bloat = clamp(f32(eaten_pages) / 10.0, 0.0, 1.0);

    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.atlas_uv = vec2<f32>(u_cell, v_cell);
    out.local_uv = quad_uv;
    out.tint = tint;
    out.params0 = vec4<f32>(emissive, bloat, is_boss, f32(stuck_count));
    out.seed_info = vec4<u32>(species_id, book_id, hit_side, (flags>>24u) | ((flags & (1u<<19u))>>11u));
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let texel = textureSample(atlas_tex, atlas_samp, in.atlas_uv, i32(in.seed_info.x));
    let bloat = in.params0.y;
    let is_boss = in.params0.z;
    let stuck = u32(in.params0.w);

    if ((in.seed_info.w & 256u)!=0u) {
        let p=in.local_uv;
        let braid=abs(abs(p.y)-0.38*abs(p.x));
        if (length(p)<0.31 && (braid<0.029 || length(p)<0.065)) {
            return vec4<f32>(1.3,0.018,0.026,1.0);
        }
        if(texel.a>=0.35) {return vec4<f32>(texel.rgb*vec3<f32>(1.0,0.35,0.33),1.0);}
    }
    // 1. Exterior region (texel.a < 0.35): Ground shadow + side-embedded bookmarks sticking OUT of the book!
    if (texel.a < 0.35) {
        if (stuck > 0u) {
            let hit_side = in.seed_info.z;
            for (var si = 0u; si < min(stuck, 4u); si = si + 1u) {
                let side = select(
                    select(-1.0, 1.0, (si & 1u) == 0u),
                    select(-1.0, 1.0, (hit_side & 1u) == 0u),
                    si == 0u
                );
                // Anchor inside the book silhouette so the bookmark emerges flush from the edge (zero gap!)
                let anchor = vec2<f32>(side * 0.14, -0.04 + f32(si) * 0.065);
                let ang = 0.42 + f32(si) * 0.14;
                let dir = normalize(vec2<f32>(cos(ang) * side, sin(ang) * 0.65 + 0.35));
                let d_vec = in.local_uv - anchor;
                let proj = dot(d_vec, dir);
                let perp = abs(d_vec.x * dir.y - d_vec.y * dir.x);
                if (proj > 0.0 && proj < 0.30 && perp < 0.022) {
                    if (perp > 0.016 || proj > 0.285) {
                        return vec4<f32>(0.12, 0.08, 0.05, 1.0);
                    }
                    let shade = 0.85 + 0.25 * (1.0 - proj / 0.30);
                    return vec4<f32>(vec3<f32>(1.15, 0.84, 0.20) * shade, 1.0);
                }
            }
        }
        discard;
    }

    var col = texel.rgb * in.tint;

    // 2. Overlay 16x16 Symbol Atlas aligned with 3D Page-UVs (atlas_books_uv.png)
    let p_uv = textureSample(books_uv_tex, atlas_samp, in.atlas_uv);
    if (p_uv.b > 0.5) {
        let bid = f32(in.seed_info.y);
        let h0 = fract(sin(bid * 12.9898 + 1.23) * 43758.5453);
        let h1 = fract(sin(bid * 78.233 + 4.56) * 43758.5453);
        let h2 = fract(sin(bid * 45.164 + 7.89) * 43758.5453);
        let start_cell = vec2<f32>(floor(h0 * 16.0), floor(h1 * 16.0));
        let drift_ang = h2 * 6.283185;
        let drift = vec2<f32>(cos(drift_ang), sin(drift_ang)) * (u.time_pad.x * 0.12);
        let page_uv = fract(p_uv.rg * vec2<f32>(3.0, 2.5) + drift * 0.12);
        let sym_uv = (start_cell + page_uv) / 16.0;
        let sym = textureSample(symbols_tex, atlas_samp, sym_uv);
        col = mix(col, sym.rgb * in.tint, sym.a * 0.85);
    }

    let damage=f32(in.seed_info.w & 255u)/255.0;
    if(p_uv.b>0.5){
        col*=vec3<f32>(0.84,0.72,0.52);
        let torn=fract(p_uv.g*13.0+sin(p_uv.r*4.0+u.time_pad.x*6.0)*damage*0.6);
        let vein=abs(fract(p_uv.r*5.0+0.05*sin(p_uv.g*11.0)+f32(in.seed_info.y)*0.17)-0.5);
        let drip=fract(u.time_pad.x*0.82+f32(in.seed_info.y)*0.42);
        if(torn<damage*0.16 || (vein<damage*0.09 && p_uv.g<drip*damage)) {
            col=mix(col,vec3<f32>(0.035,0.008,0.047),0.86);
        }
    }
    if (bloat > 0.05) {
        let pulse = 0.65 + 0.35 * sin(u.time_pad.x * 8.0);
        let rim = smoothstep(0.85, 0.35, texel.a);
        let aura = mix(vec3<f32>(0.95, 0.65, 0.2), vec3<f32>(0.85, 0.25, 1.0), bloat) * pulse;
        col = col + aura * (0.25 * bloat + rim * 0.85);
    }
    if (is_boss > 0.5) {
        col *= 1.15;
    }
    return vec4<f32>(col + in.params0.x * 0.3, 1.0);
}
