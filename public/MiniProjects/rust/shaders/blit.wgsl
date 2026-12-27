struct Uniforms {
    resolution: vec2<f32>,
    time: f32,
    dt: f32,
    cursor_ndc: vec2<f32>,
    cursor_strength: f32,
    render_scale: f32,
    particle_count: u32,
    seed: u32,
    disk_tilt_x: f32,
    disk_tilt_z: f32,
    inner_color: vec4<f32>,
    outer_color: vec4<f32>,
    accent_color: vec4<f32>,
    bg_tint: vec4<f32>,
    lensing_strength: f32,
    disk_turbulence: f32,
    ring_sharpness: f32,
    jet_intensity: f32,
    particle_speed: f32,
    swirl_rate: f32,
    particle_size: f32,
    disk_density: f32,
};

@group(0) @binding(0)
var<uniform> u: Uniforms;

@group(0) @binding(1)
var hdr_tex: texture_2d<f32>;

@group(0) @binding(2)
var hdr_sampler: sampler;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    let x = f32(i32(vid & 1u) * 4 - 1);
    let y = f32(i32(vid & 2u) * 2 - 1);
    var out: VsOut;
    out.pos = vec4<f32>(x, y, 0.0, 1.0);
    out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
    return out;
}

fn aces_filmic(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn ign_dither(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let tex_size = vec2<f32>(textureDimensions(hdr_tex));
    let texel = 1.0 / max(tex_size, vec2<f32>(1.0));

    let center = textureSample(hdr_tex, hdr_sampler, in.uv).rgb;

    let b0 = textureSample(hdr_tex, hdr_sampler, in.uv + vec2<f32>(texel.x * 2.8, texel.y * 2.8)).rgb;
    let b1 = textureSample(hdr_tex, hdr_sampler, in.uv + vec2<f32>(-texel.x * 2.8, texel.y * 2.8)).rgb;
    let b2 = textureSample(hdr_tex, hdr_sampler, in.uv + vec2<f32>(texel.x * 2.8, -texel.y * 2.8)).rgb;
    let b3 = textureSample(hdr_tex, hdr_sampler, in.uv + vec2<f32>(-texel.x * 2.8, -texel.y * 2.8)).rgb;
    let avg_halo = (b0 + b1 + b2 + b3) * 0.25;
    let bloom = max(avg_halo - vec3<f32>(0.75), vec3<f32>(0.0)) * 0.28;

    var hdr = center + bloom;

    let centered = in.uv - 0.5;
    let vig = 1.0 - dot(centered, centered) * 0.35;
    hdr *= vig;

    var ldr = aces_filmic(hdr * 1.15);
    ldr = pow(ldr, vec3<f32>(1.0 / 2.2));
    ldr += (ign_dither(in.pos.xy) - 0.5) / 255.0;

    return vec4<f32>(clamp(ldr, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
