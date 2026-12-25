// Pure 3D-Baked 8-Angle x 24-Frame Texture2DArray Renderer for Towers & Modular Great Book.
// Zero 2D layer surgery: all kinetics are baked in 3D, with silhouette-matched ground shadows.

struct TowerRenderUniforms {
    view_proj: mat4x4<f32>,
    cam_pos: vec4<f32>,
    time_pad: vec4<f32>,
};

struct Tower2DInstance {
    pos_scale: vec4<f32>, // wx, wy, wz, scale
    anim: vec4<f32>,      // rise_anim, tier_or_slots, phase_offset, ammo_ratio
    info: vec4<u32>,      // kind (0..6=towers, 7=GreatBookTier, 8=GreatBookCrown), gpu_tower_idx, color_hex, flags (bit0=selected)
};

struct GpuTower {
    pos_range: vec4<f32>, // wx, wy, wz, range
    stats: vec4<f32>,     // damage, fire_rate, knockback, cooldown
    ammo_aim: vec4<f32>,  // ammo, max_ammo, aim_yaw, aoe_radius
    flags: vec4<u32>,     // tower_type, target_mode, story_flags, extra_shots
};

@group(0) @binding(0) var<uniform> u: TowerRenderUniforms;
@group(0) @binding(1) var<storage, read> instances: array<Tower2DInstance>;
@group(0) @binding(2) var<storage, read> gpu_towers: array<GpuTower>;
@group(0) @binding(3) var atlas_tex: texture_2d_array<f32>;
@group(0) @binding(4) var atlas_samp: sampler;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) atlas_uv: vec2<f32>,
    @location(1) local_uv: vec2<f32>,
    @location(2) anim: vec4<f32>, // heat, recoil, ammo_ratio, phase_offset
    @location(3) @interpolate(flat) kind: u32,
    @location(5) @interpolate(flat) orbit: vec4<f32>,
    @location(4) @interpolate(flat) flags: u32,
};

@vertex
fn vs_main(
    @builtin(instance_index) inst_idx: u32,
    @location(0) quad_uv: vec2<f32>,
) -> VsOut {
    let inst = instances[inst_idx];
    let kind = min(inst.info.x, 11u);
    let gpu_idx = inst.info.y;

    var orbit=vec4<f32>(0.0);
    var heat = 0.0;
    var recoil = 0.0;
    var ammo_ratio = inst.anim.w;

    if (kind < 7u && gpu_idx < 512u) {
        let gt = gpu_towers[gpu_idx];
        let cooldown = max(gt.stats.w, 0.0);
        let fire_rate = max(gt.stats.y, 0.2);
        let cycle = clamp(cooldown * fire_rate, 0.0, 1.0);
        heat = clamp(cycle * 1.35, 0.0, 1.0);
        recoil = pow(cycle, 2.0);
        orbit=vec4<f32>(gt.ammo_aim.xyz,f32(gt.flags.z));
        if(kind==4u){ heat=clamp(gt.ammo_aim.z,0.0,1.0); }
        if(kind==2u){ recoil=clamp(cooldown/0.46,0.0,1.0); }
        if (gt.ammo_aim.y > 0.0) {
            ammo_ratio = clamp(gt.ammo_aim.x / gt.ammo_aim.y, 0.0, 1.0);
        }
    }

    let rise = inst.anim.x;
    let ease = rise * rise * (3.0 - 2.0 * rise);
    let y_off = -ease * 1.35;
    let scale = inst.pos_scale.w;

    let center = vec3<f32>(
        inst.pos_scale.x,
        inst.pos_scale.y + y_off + scale * 0.40,
        inst.pos_scale.z
    );

    let to_cam_vec = u.cam_pos.xyz - center;
    let to_cam = normalize(to_cam_vec);
    var right = cross(vec3<f32>(0.0, 1.0, 0.0), to_cam);
    if (dot(right, right) < 0.0001) {
        right = vec3<f32>(1.0, 0.0, 0.0);
    } else {
        right = normalize(right);
    }
    let up = cross(to_cam, right);

    let fold=ease*1.54;
    let hinge=up*cos(fold)+cross(right,up)*sin(fold);
    var wp=center+right*(quad_uv.x*scale)+hinge*(quad_uv.y*scale)
        + up*(sin(rise*3.14159)*0.28);

    if (kind == 9u && inst.anim.z < 3.0) {
        wp.x += 0.07 * sin(u.time_pad.x * 1.9 + center.z) * smoothstep(-0.25, 0.4, quad_uv.y);
    }
    let cam_yaw = atan2(to_cam_vec.x, to_cam_vec.z);
    let norm_yaw = fract(cam_yaw / 6.283185 + 2.0);
    let angle_idx = u32(round(norm_yaw * 8.0)) % 8u;

    let t = u.time_pad.x;
    var frame_f = fract(t * 0.55 + inst.anim.z) * 24.0;
    if (kind == 0u) {
        // Bookmark halo: slow idle spin -> fast glowing spin when targets enter
        frame_f = fract(orbit.z + inst.anim.z) * 24.0;
    } else if (kind == 1u || kind == 2u || kind == 3u) {
        // Bookshelf slide-out, Press slam, Inkwell quill flick driven by recoil
        frame_f = recoil * 23.0;
    } else if (kind == 4u) {
        // Reading Lamp flame grows from low ember (frame 0) to roaring flame (frame 23)
        frame_f = heat * 23.0;
    } else if (kind == 6u) {
        // Story Relay fast astrolabe rings
        frame_f = fract(t * 0.90 + inst.anim.z) * 24.0;
    }
    if (kind >= 9u) { frame_f = inst.anim.z; }
    let frame = u32(frame_f) % 24u;

    let u_cell = (f32(frame) + (quad_uv.x + 0.5)) / 24.0;
    let v_cell = (f32(angle_idx) + (0.5 - quad_uv.y)) / 8.0;

    var out: VsOut;
    if(kind>=10u){
        let socket=(inst.info.w>>1u)&7u;
        wp+=to_cam*(0.012*f32(socket));
        if(socket==5u){wp+=up*(0.08*sin(u.time_pad.x*3.0));}
    }
    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.atlas_uv = vec2<f32>(u_cell, v_cell);
    out.local_uv = quad_uv;
    out.anim = vec4<f32>(heat, recoil, ammo_ratio, inst.anim.z);
    out.kind = kind;
    out.orbit=orbit;
    out.flags = inst.info.w;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let texel = textureSample(atlas_tex, atlas_samp, in.atlas_uv, i32(in.kind));
    let selected = (in.flags & 1u) != 0u;

    let mods=u32(in.orbit.w);
    var gold=vec3<f32>(1.0,0.63,0.12);
    if((mods&2u)!=0u){gold=vec3<f32>(1.0,0.14,0.025);}
    if((mods&4u)!=0u){gold=vec3<f32>(0.62,0.92,0.07);}
    if((mods&8u)!=0u){gold=vec3<f32>(0.08,0.75,1.0);}
    if((mods&16u)!=0u){gold=mix(gold,vec3<f32>(1.0,0.08,0.32),0.5);}
    if (in.kind==0u && in.orbit.y>=1.0) {
        // One gilt leaf per round, in a second orbit around the baked mechanism.
        let p=(in.local_uv-vec2<f32>(0.0,0.10))*vec2<f32>(1.0,2.05);
        let r=length(p);
        let theta=fract(atan2(p.y,p.x)/6.283185+1.0-in.orbit.z);
        let slot=theta*in.orbit.y;
        let live=floor(slot)<in.orbit.x;
        let edge=abs(fract(slot)-0.5);
        let ring=0.377-in.anim.y*0.05;
        if (live && edge<0.34 && edge<in.orbit.y*0.012 && abs(r-ring)<0.058 &&
            r>ring-0.058+0.036*edge) {
            return vec4<f32>(select(gold*1.6,vec3<f32>(0.60,0.018,0.026),r<ring-0.018),1.0);
        }
        if(abs(r-ring)<0.009){return vec4<f32>(gold*0.45,1.0);}
    }
    if (texel.a < 0.35) {
        discard;
    }

    var col = texel.rgb;
    if(in.kind>=10u && (in.flags&16u)!=0u){col+=vec3<f32>(0.06,0.012,0.10)*(1.0+sin(u.time_pad.x*6.0));}
    if((mods&30u)!=0u){ col+=gold*max(0.0,col.r-0.3)*0.55; }
    if(in.kind==2u){col+=gold*in.anim.y*0.44;}
    if (selected) {
        let rim = smoothstep(0.90, 0.35, texel.a);
        col = mix(col, vec3<f32>(1.0, 0.90, 0.35), rim * 0.75);
    }
    return vec4<f32>(col, 1.0);
}
