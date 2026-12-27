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

struct Particle {
    pos_life: vec4<f32>,
    vel_temp: vec4<f32>,
};

@group(0) @binding(0)
var<uniform> u: Uniforms;

@group(0) @binding(1)
var<storage, read_write> particles_rw: array<Particle>;

fn pcg(v_in: u32) -> u32 {
    var state = v_in * 747796405u + 2891336453u;
    var word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

fn rand01(seed_val: u32) -> f32 {
    return f32(pcg(seed_val)) / 4294967295.0;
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

fn spawn_particle(idx: u32, seed_offset: u32, initial_seed: bool) -> Particle {
    let base = idx * 4u + seed_offset * 1973u;
    let u0 = rand01(base + 1u);
    let u1 = rand01(base + 2u);
    let u2 = rand01(base + 3u);
    let u3 = rand01(base + 4u);

    let angle = u0 * 6.2831853;
    // Initial frame distributes across whole capture zone; respawns enter smoothly from outer halo.
    let radius = select(mix(2.25, 4.45, pow(u1, 0.65)), mix(0.65, 4.25, pow(u1, 0.72)), initial_seed);
    let height_spread = (u2 - 0.5) * mix(0.16, 0.68, u3);

    let pos = vec3<f32>(cos(angle) * radius, height_spread, sin(angle) * radius);
    let speed = sqrt(1.40 / max(radius, 0.35));
    let tangent = vec3<f32>(-sin(angle), 0.0, cos(angle));
    let inward = normalize(-pos) * 0.16;
    let vel = tangent * speed + inward;

    var p: Particle;
    // Start life near zero on respawn so particles fade in gradually from deep space.
    let init_life = select(0.005, 0.15 + 0.85 * u3, initial_seed);
    p.pos_life = vec4<f32>(pos, init_life);
    p.vel_temp = vec4<f32>(vel, u2);
    return p;
}

@compute @workgroup_size(64)
fn cs_update(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    if idx >= u.particle_count {
        return;
    }

    var p = particles_rw[idx];
    let r = length(p.pos_life.xyz);

    // Zero-initialized storage buffer on frame 0 has pos_life.w == 0.0.
    if p.pos_life.w <= 0.0 && r < 0.001 {
        particles_rw[idx] = spawn_particle(idx, u.seed + 17u, true);
        return;
    }

    // Let particles plunge deep inside the core (r = 0.12) before silently respawning outside.
    if r < 0.12 || r > 5.6 {
        particles_rw[idx] = spawn_particle(idx, u.seed + u32(u.time * 60.0) + idx, false);
        return;
    }

    let dt = clamp(u.dt, 0.001, 0.04) * u.particle_speed;
    let pos = p.pos_life.xyz;
    var vel = p.vel_temp.xyz;

    let inv_r = 1.0 / max(r, 0.16);
    let gravity_accel = -normalize(pos) * (1.50 * inv_r * inv_r);
    let swirl_dir = normalize(vec3<f32>(-pos.z, 0.0, pos.x) + vec3<f32>(0.0001, 0.0, 0.0));
    let frame_drag = swirl_dir * (0.28 * u.swirl_rate * inv_r * inv_r);
    let cursor_pull = vec3<f32>(u.cursor_ndc.x, -u.cursor_ndc.y * 0.5, 0.0) * (u.cursor_strength * 0.16 * inv_r);
    let vertical_restore = vec3<f32>(0.0, -pos.y * 0.42 * inv_r, 0.0);

    vel += (gravity_accel + frame_drag + cursor_pull + vertical_restore) * dt;
    // Steady angular momentum loss draws spiraling matter smoothly into the core.
    vel *= 1.0 - 0.24 * dt * inv_r;

    let new_pos = pos + vel * dt;
    let new_r = length(new_pos);

    let temp = clamp(1.0 - smoothstep(0.32, 2.9, new_r), 0.05, 1.0);
    // Gentle ~2.5s fade-in upon entering the capture zone.
    let fade_in = clamp(p.pos_life.w + dt * 0.40, 0.005, 1.0);

    p.pos_life = vec4<f32>(new_pos, fade_in);
    p.vel_temp = vec4<f32>(vel, temp);
    particles_rw[idx] = p;
}

@group(0) @binding(1)
var<storage, read> particles_ro: array<Particle>;

struct ParticleVsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) local_uv: vec2<f32>,
    @location(1) color: vec4<f32>,
};

fn project_world(world_pos: vec3<f32>, cam_pos: vec3<f32>, right: vec3<f32>, up: vec3<f32>, forward: vec3<f32>, scale_x: f32, scale_y: f32) -> vec3<f32> {
    let rel = world_pos - cam_pos;
    let z = dot(rel, forward);
    let x = dot(rel, right) * 1.48 / max(z * scale_x, 0.05);
    let y = dot(rel, up) * 1.48 / max(z * scale_y, 0.05);
    return vec3<f32>(x, y, z);
}

@vertex
fn vs_main(
    @builtin(vertex_index) vid: u32,
    @builtin(instance_index) iid: u32,
) -> ParticleVsOut {
    var out: ParticleVsOut;
    if iid >= u.particle_count {
        out.clip_pos = vec4<f32>(2.0, 2.0, 0.0, 1.0);
        out.local_uv = vec2<f32>(0.0);
        out.color = vec4<f32>(0.0);
        return out;
    }

    let p = particles_ro[iid];
    let r_3d = length(p.pos_life.xyz);
    let cursor = u.cursor_ndc * u.cursor_strength;
    let disk_rot_inv = transpose(rot_z(u.disk_tilt_z + cursor.x * 0.08) * rot_x(u.disk_tilt_x - cursor.y * 0.08));

    let world_pos = disk_rot_inv * p.pos_life.xyz;
    let world_vel = disk_rot_inv * p.vel_temp.xyz;

    let cam_pos = vec3<f32>(
        cursor.x * 0.55 + sin(u.time * 0.06) * 0.14,
        0.58 + cursor.y * 0.42 + cos(u.time * 0.05) * 0.06,
        4.65
    );
    let forward = normalize(-cam_pos);
    let right = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), forward));
    let up = cross(forward, right);

    let min_dim = max(min(u.resolution.x, u.resolution.y), 1.0);
    let scale_x = u.resolution.x / min_dim;
    let scale_y = u.resolution.y / min_dim;

    var ndc = project_world(world_pos, cam_pos, right, up, forward, scale_x, scale_y);
    let cam_dist_origin = length(cam_pos);

    let screen_vec = vec2<f32>(ndc.x * scale_x, ndc.y * scale_y);
    let screen_r = length(screen_vec);

    // Smoothly fade particles passing behind the event horizon shadow (no abrupt circular pop).
    var horizon_occlusion = 1.0;
    if ndc.z > cam_dist_origin {
        horizon_occlusion = smoothstep(0.11, 0.24, screen_r);
        let bend = 0.026 / max(screen_r * screen_r, 0.030);
        let pushed = screen_vec + normalize(screen_vec + vec2<f32>(0.0001)) * bend;
        ndc.x = pushed.x / scale_x;
        ndc.y = pushed.y / scale_y;
    }

    // Smooth fade as matter plunges into the core (r = 0.38 -> 0.14) and gentle outer halo fade.
    let core_swallow_fade = smoothstep(0.14, 0.38, r_3d);
    let outer_fade = 1.0 - smoothstep(3.6, 5.1, r_3d);

    let ndc_next = project_world(world_pos + world_vel * 0.028, cam_pos, right, up, forward, scale_x, scale_y);
    let dir_screen = vec2<f32>((ndc_next.x - ndc.x) * scale_x, (ndc_next.y - ndc.y) * scale_y);
    let dir_len = length(dir_screen);
    let fwd_2d = select(vec2<f32>(1.0, 0.0), dir_screen / dir_len, dir_len > 0.0001);
    let side_2d = vec2<f32>(-fwd_2d.y, fwd_2d.x);

    var corner = vec2<f32>(0.0);
    switch vid % 6u {
        case 0u: { corner = vec2<f32>(-1.0, -1.0); }
        case 1u: { corner = vec2<f32>(1.0, -1.0); }
        case 2u: { corner = vec2<f32>(1.0, 1.0); }
        case 3u: { corner = vec2<f32>(-1.0, -1.0); }
        case 4u: { corner = vec2<f32>(1.0, 1.0); }
        default: { corner = vec2<f32>(-1.0, 1.0); }
    }

    let temp = p.vel_temp.w;
    let px_scale = 1.0 / min_dim;
    let thickness = (1.35 + temp * 1.65) * u.particle_size * px_scale;
    // Soft tidal stretch capped cleanly so fast particles never turn into harsh spikes.
    let stretch = clamp(dir_len * 0.45, thickness * 1.05, 0.018 * u.particle_size);

    let offset_aspect = fwd_2d * (corner.x * stretch) + side_2d * (corner.y * thickness);
    let final_xy = ndc.xy + vec2<f32>(offset_aspect.x / scale_x, offset_aspect.y / scale_y);

    // Subtle gravitational redshift as matter crosses close to the core.
    var rgb = mix(u.accent_color.rgb * 0.65, u.outer_color.rgb, smoothstep(0.05, 0.65, temp));
    rgb = mix(rgb, u.inner_color.rgb, smoothstep(0.65, 1.0, temp));
    rgb = mix(u.outer_color.rgb * 0.55, rgb, smoothstep(0.18, 0.44, r_3d));

    let life_alpha = smoothstep(0.0, 0.55, p.pos_life.w);
    let alpha = life_alpha * horizon_occlusion * core_swallow_fade * outer_fade * (0.20 + 0.42 * temp);

    out.clip_pos = vec4<f32>(final_xy, 0.0, 1.0);
    out.local_uv = corner;
    out.color = vec4<f32>(rgb, alpha);
    return out;
}

@fragment
fn fs_main(in: ParticleVsOut) -> @location(0) vec4<f32> {
    let d2 = dot(in.local_uv, in.local_uv);
    let edge_fade = smoothstep(1.0, 0.10, d2);
    let glow = exp(-d2 * 2.6) * edge_fade;
    if glow < 0.005 || in.color.a < 0.003 {
        discard;
    }
    return vec4<f32>(in.color.rgb * glow * in.color.a, 1.0);
}
