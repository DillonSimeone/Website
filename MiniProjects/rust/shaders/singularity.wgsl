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
    out.uv = vec2<f32>(x, y);
    return out;
}

fn ign(pixel: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(pixel, vec2<f32>(0.06711056, 0.00583715))));
}

fn hash21(p: vec2<f32>) -> f32 {
    var p3 = fract(vec3<f32>(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

fn hash31(p: vec3<f32>) -> f32 {
    var p3 = fract(p * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

fn noise3(x: vec3<f32>) -> f32 {
    let i = floor(x);
    let f = fract(x);
    let u_f = f * f * (3.0 - 2.0 * f);

    return mix(
        mix(
            mix(hash31(i + vec3<f32>(0.0, 0.0, 0.0)), hash31(i + vec3<f32>(1.0, 0.0, 0.0)), u_f.x),
            mix(hash31(i + vec3<f32>(0.0, 1.0, 0.0)), hash31(i + vec3<f32>(1.0, 1.0, 0.0)), u_f.x),
            u_f.y
        ),
        mix(
            mix(hash31(i + vec3<f32>(0.0, 0.0, 1.0)), hash31(i + vec3<f32>(1.0, 0.0, 1.0)), u_f.x),
            mix(hash31(i + vec3<f32>(0.0, 1.0, 1.0)), hash31(i + vec3<f32>(1.0, 1.0, 1.0)), u_f.x),
            u_f.y
        ),
        u_f.z
    );
}

fn fbm3(p_in: vec3<f32>) -> f32 {
    var p = p_in;
    var val = 0.0;
    var amp = 0.5;
    for (var i = 0; i < 4; i++) {
        val += amp * noise3(p);
        p = p * 2.03 + vec3<f32>(13.1, 7.7, 5.3);
        amp *= 0.5;
    }
    return val;
}

fn rot_x(a: f32) -> mat3x3<f32> {
    let c = cos(a);
    let s = sin(a);
    return mat3x3<f32>(
        vec3<f32>(1.0, 0.0, 0.0),
        vec3<f32>(0.0, c, -s),
        vec3<f32>(0.0, s, c)
    );
}

fn rot_z(a: f32) -> mat3x3<f32> {
    let c = cos(a);
    let s = sin(a);
    return mat3x3<f32>(
        vec3<f32>(c, -s, 0.0),
        vec3<f32>(s, c, 0.0),
        vec3<f32>(0.0, 0.0, 1.0)
    );
}

fn sample_starfield(dir: vec3<f32>, t: f32) -> vec3<f32> {
    let n1 = fbm3(dir * 2.6 + vec3<f32>(0.0, t * 0.003, 0.0));
    let n2 = fbm3(dir * 5.2 - vec3<f32>(t * 0.002, 1.5, 2.2));
    let nebula_band = exp(-abs(dir.y + 0.14 * sin(dir.x * 2.0)) * 2.6);
    var col = vec3<f32>(0.005, 0.007, 0.014);
    col += u.bg_tint.rgb * pow(n1, 2.2) * nebula_band * 0.95;
    col += u.outer_color.rgb * 0.06 * pow(n2, 2.8) * nebula_band;

    let theta = atan2(dir.z, dir.x);
    let phi = asin(clamp(dir.y, -0.9999, 0.9999));
    let sph = vec2<f32>(theta, phi);

    for (var layer = 0; layer < 2; layer++) {
        let scale = 36.0 + f32(layer) * 34.0;
        let cell = floor(sph * scale);
        let local = fract(sph * scale) - 0.5;
        let rnd = hash21(cell + vec2<f32>(f32(layer) * 71.3, 19.7));
        if rnd > 0.968 {
            let offset = vec2<f32>(
                hash21(cell + vec2<f32>(11.1, 3.7)) - 0.5,
                hash21(cell + vec2<f32>(5.9, 27.3)) - 0.5
            ) * 0.55;
            let d2 = dot(local - offset, local - offset);
            let twinkle = 0.80 + 0.20 * sin(t * (0.9 + rnd * 2.2) + rnd * 62.8);
            let brightness = exp(-d2 * 42.0) * twinkle * (0.35 + 0.95 * (rnd - 0.968) / 0.032);
            let tint = mix(
                u.accent_color.rgb * 0.65,
                u.inner_color.rgb * 0.68,
                hash21(cell + vec2<f32>(91.0, 41.0))
            );
            col += tint * brightness;
        }
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let min_dim = max(min(u.resolution.x, u.resolution.y), 1.0);
    let screen_uv = (in.uv * 0.5 * u.resolution) / min_dim;

    let cursor = u.cursor_ndc * u.cursor_strength;
    let cam_dist = 4.65;
    let cam_pos_raw = vec3<f32>(
        cursor.x * 0.55 + sin(u.time * 0.06) * 0.14,
        0.58 + cursor.y * 0.42 + cos(u.time * 0.05) * 0.06,
        cam_dist
    );
    let forward = normalize(-cam_pos_raw);
    let right = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), forward));
    let up = cross(forward, right);

    var rd = normalize(forward * 1.48 + right * screen_uv.x + up * screen_uv.y);

    // Sub-step interleaved gradient jitter eliminates concentric step-banding rings.
    let jitter = ign(in.pos.xy);
    var p = cam_pos_raw + rd * (jitter * 0.04);

    let disk_rot = rot_z(u.disk_tilt_z + cursor.x * 0.08) * rot_x(u.disk_tilt_x - cursor.y * 0.08);
    let disk_rot_inv = transpose(disk_rot);

    let r_horizon = 0.36;
    let r_photon = 0.48;
    var accum_color = vec3<f32>(0.0);
    var transmittance = 1.0;
    var captured = false;
    var min_r = 100.0;

    let steps = 88;
    for (var i = 0; i < steps; i++) {
        let r = length(p);
        min_r = min(min_r, r);

        if r < r_horizon {
            captured = true;
            break;
        }
        if r > 9.5 && i > 14 {
            break;
        }

        let dp_curr = disk_rot * p;
        // Refine step size near the photon sphere and near the accretion plane.
        let disk_proximity = smoothstep(0.0, 0.35, abs(dp_curr.y));
        let radial_step = clamp((r - r_horizon) * 0.13 + 0.016, 0.016, 0.22);
        let step_len = mix(min(radial_step, 0.042), radial_step, disk_proximity);

        let grav = u.lensing_strength / (r * r * r + 0.018);
        rd = normalize(rd - p * grav * step_len);
        p += rd * step_len;

        let dp = disk_rot * p;
        let radial = length(dp.xz);
        let disk_thickness = 0.042 + 0.032 * smoothstep(0.5, 2.5, radial);

        if radial > 0.43 && radial < 2.85 && abs(dp.y) < disk_thickness * 3.4 {
            let vertical_falloff = exp(-(dp.y * dp.y) / (disk_thickness * disk_thickness));
            // Gentle inner and outer radial envelopes prevent abrupt flare edges.
            let radial_in = smoothstep(0.43, 0.88, radial);
            let radial_out = 1.0 - smoothstep(1.20, 2.85, radial);
            let radial_profile = radial_in * radial_out;

            if vertical_falloff * radial_profile > 0.0015 {
                let angle = atan2(dp.z, dp.x);
                let omega = u.swirl_rate / pow(max(radial, 0.4), 1.30);
                let swirl_angle = angle + u.time * omega + 2.8 * log(max(radial, 0.35));

                let sample_pt = vec3<f32>(
                    cos(swirl_angle) * radial * 1.85,
                    dp.y * 4.5,
                    sin(swirl_angle) * radial * 1.85
                );
                let plasma = fbm3(sample_pt + vec3<f32>(0.0, 0.0, u.time * 0.14));
                let bands = 0.72 + 0.28 * sin(radial * 11.0 - u.time * 1.4 + plasma * 4.0);
                let density = vertical_falloff * radial_profile * (0.35 + u.disk_turbulence * plasma * 0.78) * bands * u.disk_density;

                let tangent_local = normalize(vec3<f32>(-dp.z, 0.0, dp.x));
                let tangent_world = disk_rot_inv * tangent_local;
                let doppler = dot(tangent_world, -rd);
                let beam = pow(clamp(1.0 + doppler * 0.42, 0.55, 1.45), 1.8);

                let inner_hot = 1.0 - smoothstep(0.48, 1.55, radial);
                let base_col = mix(u.outer_color.rgb, u.inner_color.rgb, inner_hot);
                let beamed_col = mix(
                    base_col,
                    u.accent_color.rgb,
                    clamp(doppler * 0.35 + inner_hot * 0.25, 0.0, 0.75)
                );

                // Softly attenuate tangent path accumulation to avoid blown-out side spikes.
                let emission = beamed_col * density * beam * step_len * 2.55;
                accum_color += transmittance * emission;
                transmittance *= exp(-density * step_len * 1.85);
                if transmittance < 0.015 {
                    break;
                }
            }
        }

        // Smooth, wide polar energy wisps that fade in and out organically.
        if u.jet_intensity > 0.01 && abs(dp.y) > 0.40 && abs(dp.y) < 3.6 {
            let jet_wisp = fbm3(dp * 1.8 - vec3<f32>(0.0, sign(dp.y) * u.time * 0.85, 0.0));
            let jet_width = 0.055 + abs(dp.y) * 0.095;
            let jet_core = exp(-(radial * radial) / jet_width);
            let jet_fade = smoothstep(0.40, 1.25, abs(dp.y)) * exp(-abs(dp.y) * 0.78);
            let jet_emission = u.accent_color.rgb * jet_core * jet_fade * (0.45 + 0.75 * jet_wisp) * u.jet_intensity * step_len * 1.65;
            accum_color += transmittance * jet_emission;
        }
    }

    // Soft photon ring & corona halo ONLY for rays that graze outside the event horizon.
    if !captured {
        let ring_dist = max(min_r - r_photon, 0.0);
        let sharp_ring = exp(-ring_dist * (u.ring_sharpness * 0.45)) * 0.55;
        let soft_halo = exp(-ring_dist * 4.5) * 0.16;
        accum_color += transmittance * mix(u.inner_color.rgb, u.accent_color.rgb, 0.35) * (sharp_ring + soft_halo);

        let bg = sample_starfield(rd, u.time);
        accum_color += transmittance * bg;
    } else {
        // Gentle horizon rim blend so foreground disk transitions cleanly into the pure black core.
        let rim = exp(-max(min_r - r_horizon, 0.0) * 18.0) * 0.04;
        accum_color += transmittance * u.inner_color.rgb * rim;
    }

    return vec4<f32>(accum_color, 1.0);
}
