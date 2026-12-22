// Per-Press Sequential Needle & Stack State Machine (1 thread per tower).
// Each Bookbinder Press (flags.x == 2u) owns 1 needle + 1 red string:
//   State 0: Idle (only departs when active_combat != 0 and loose pages are in range)
//   State 1: Flying smoothly to target loose page
//   State 2: Sewing page's spine (0.30s) before adding to trailing stack
//   State 3: Reeling entire stack back to Press (when stack == 16, no pages in range, or wave ends)

struct SimParams {
    dt: f32,
    time: f32,
    wind_dir_x: f32,
    wind_dir_z: f32,
    wind_speed: f32,
    heart_x: f32,
    heart_z: f32,
    grid_dim: u32,
    grid_origin: i32,
    hash_dim: u32,
    max_books: u32,
    tower_count: u32,
    max_projectiles: u32,
    max_pages: u32,
    frame_seed: u32,
    active_combat: u32,
};

struct GpuPage {
    pos_scale: vec4<f32>,
    vel_life: vec4<f32>,
    rot_meta: vec4<f32>,
};

struct GpuTower {
    pos_range: vec4<f32>,
    stats: vec4<f32>,
    ammo_aim: vec4<f32>,
    flags: vec4<u32>,
};

struct PressNeedleState {
    bends: array<vec4<f32>,12>,
    route: vec4<u32>,
    pos_state: vec4<f32>,   // x, y, z, state (0=idle, 1=flying, 2=sewing, 3=reeling)
    dir_timer: vec4<f32>,   // dx, dy, dz, sew_timer
    target_info: vec4<u32>, // target_page_idx, stack_count, press_tower_idx, active
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> pages: array<GpuPage>;
@group(0) @binding(2) var<storage, read_write> towers: array<GpuTower>;
@group(0) @binding(3) var<storage, read_write> needles: array<PressNeedleState>;

struct GpuBook {
    pos_yaw: vec4<f32>,      // x, y, z, yaw
    vel_phase: vec4<f32>,    // vx, vy, vz, phase
    scale_mass: vec4<f32>,   // sx, sy, sz, mass
    rot_status: vec4<f32>,   // pitch, roll, burn_timer, glue_timer
    wet_flash_hp: vec4<f32>, // wet_timer, hit_flash, max_hp, base_speed
    color_flags: vec4<u32>,  // color_hex, flags, (heart_dmg << 16) | reward, (eaten_pages << 8) | species_id
};
@group(0) @binding(4) var<storage,read_write> ledger: Ledger;
@group(0) @binding(5) var<storage,read> books: array<GpuBook>;
@group(0) @binding(6) var<storage,read_write> hp: array<atomic<i32>>;
@group(0) @binding(7) var<storage,read> counts: array<u32>;
@group(0) @binding(8) var<storage,read> bins: array<u32>;

fn closest(a: vec2<f32>, b: vec2<f32>, p: vec2<f32>) -> vec2<f32> {
    let d=b-a;
    return a+d*clamp(dot(p-a,d)/max(dot(d,d),0.0001),0.0,1.0);
}

// Preserve the side of the last contact until a direct path clears the footprint.
fn wrap(ti:u32, home:vec3<f32>, tip:vec3<f32>) {
    var count=needles[ti].route.x;
    var start=home;
    if (count>0u) {
        let last=needles[ti].bends[count-1u];
        var first=count-1u;
        if(first>0u && needles[ti].bends[first-1u].w==last.w){ first--; }
        if(first>0u){ start=needles[ti].bends[first-1u].xyz; }
        let obstacle=u32(last.w);
        let pos=towers[obstacle].pos_range.xz;
        if (obstacle>=params.tower_count || towers[obstacle].flags.x==255u ||
            distance(pos,closest(start.xz,tip.xz,pos))>1.33) {
            count=first;
            needles[ti].route.x=count;
        } else { start=last.xyz; }
    }
    if (count>=12u) {return;}
    let delta=tip.xz-start.xz;
    let dir=delta/max(length(delta),0.001);
    let normal=vec2<f32>(-dir.y,dir.x);
    var best=length(delta);
    var pick=vec4<f32>(0.0);
    var exit_corner=vec4<f32>(0.0);
    for(var i=0u;i<params.tower_count;i++) {
        if (i==ti || towers[i].flags.x==255u) {continue;}
        let pos=towers[i].pos_range.xz;
        let along=dot(pos-start.xz,dir);
        let side=dot(pos-start.xz,normal);
        if (along<0.25 || along>=best || abs(side)>=1.15 || distance(tip.xz,pos)<1.15) {continue;}
        // Two shoulders route the span outside the circular plinth. Keep the
        // first contact if the tip is still passing the obstacle.
        let corner=pos+normal*select(1.34,-1.34,side>0.0);
        let entry=corner-dir*min(0.72,along*0.55);
        let exit=corner+dir*min(0.72,(length(delta)-along)*0.55);
        let y=mix(start.y,tip.y,along/length(delta));
        pick=vec4<f32>(entry.x,y,entry.y,f32(i));
        exit_corner=vec4<f32>(exit.x,y,exit.y,f32(i));
        best=along;
    }
    if (best<length(delta)) {
        needles[ti].bends[count]=pick;
        needles[ti].route.x=count+1u;
        if(count<11u) {
            needles[ti].bends[count+1u]=exit_corner;
            needles[ti].route.x=count+2u;
        }
    }
}

// Only a completed, nonempty stack supplies damage. Threads and needles apply control.
fn contact(a:vec2<f32>, b:vec2<f32>, radius:f32, force:f32, damage:f32, mods:u32) {
    let lo=max(vec2<i32>(0),vec2<i32>(floor((min(a,b)-radius+128.0)*0.5)));
    let hi=min(vec2<i32>(127),vec2<i32>(floor((max(a,b)+radius+128.0)*0.5)));
    for(var z=lo.y;z<=hi.y;z++){
        for(var x=lo.x;x<=hi.x;x++){
            let c=u32(z*128+x);
            for(var k=0u;k<counts[c];k++){
                let id=bins[counts[c+16384u]+k];
                if ((books[id].color_flags.y & 2u)!=0u && (mods & 1u)==0u) {continue;}
                let p=books[id].pos_yaw.xz;
                let d=p-closest(a,b,p);
                if (dot(d,d)>radius*radius) {continue;}
                if (damage>0.0) {atomicOr(&ledger.meals[id].status,mods); atomicSub(&hp[id],i32(damage*100.0));}
                var hit=1u;
                if (force>0.0) {
                    let angle=fract(atan2(d.x,d.y+0.00001)/6.283185+1.0);
                    hit=(u32(force*100.0)<<16u)|u32(angle*65535.0);
                }
                atomicMax(&ledger.meals[id].impact,hit);
            }
        }
    }
}

fn find_nearest_page(origin: vec3<f32>, max_r: f32) -> i32 {
    var best_i: i32 = -1;
    var best_d2 = max_r * max_r;
    let lo=max(vec2<i32>(0),vec2<i32>(floor(origin.xz-max_r+128.0)));
    let hi=min(vec2<i32>(255),vec2<i32>(floor(origin.xz+max_r+128.0)));
    for(var z=lo.y;z<=hi.y;z++){
        for(var x=lo.x;x<=hi.x;x++){
            var node=atomicLoad(&ledger.page_heads[u32(z*256+x)]);
            while(node!=0u){
                let i=node-1u;
                node=ledger.page_next[i];
                let d=pages[i].pos_scale.xz-origin.xz;
                if(dot(d,d)<best_d2 && atomicLoad(&ledger.owners[i])==0u){
                    best_d2=dot(d,d);
                    best_i=i32(i);
                }
            }
        }
    }
    return best_i;
}

@compute @workgroup_size(64, 1, 1)
fn step_press_needles(@builtin(global_invocation_id) gid: vec3<u32>) {
    let ti = gid.x;
    if (ti >= min(params.tower_count, 512u)) {
        return;
    }
    let tw = towers[ti];
    if (tw.flags.x != 2u) {
        needles[ti].pos_state.w = 0.0;
        return;
    }

    if (params.dt<=0.0) {return;}
    let dt = min(params.dt,0.05);
    towers[ti].stats.w=max(0.0,tw.stats.w-dt);
    let press_pos = vec3<f32>(tw.pos_range.x, tw.pos_range.y + 1.55, tw.pos_range.z);
    var n = needles[ti];
    let state = u32(round(n.pos_state.w));

    if (state != 0u) {
        if (state!=3u) { wrap(ti,press_pos,n.pos_state.xyz); n=needles[ti]; }
        var a=press_pos.xz;
        for(var j=0u;j<=n.route.x;j++){
            var b=n.pos_state.xz;
            if(j<n.route.x){ b=n.bends[j].xz; }
            contact(a,b,0.27,0.0,0.0,0u);
            a=b;
        }
    }
    if (state == 0u) {
        if (tw.stats.w>0.0) {return;}
        n.route=vec4<u32>(0u);
        // Idle: only depart when books are on the field
        if (params.active_combat == 0u || (tw.flags.z & 64u)!=0u) {
            return;
        }
        let next_i = find_nearest_page(press_pos, tw.pos_range.w);
        if (next_i >= 0) {
            let pp = pages[u32(next_i)].pos_scale.xyz;
            let to_p = pp - press_pos;
            let d = max(length(to_p), 0.001);
            n.pos_state = vec4<f32>(press_pos, 1.0);
            n.dir_timer = vec4<f32>(to_p / d, 0.0);
            n.target_info = vec4<u32>(u32(next_i), 0u, ti, 1u);
            needles[ti] = n;
        }
        return;
    }

    if (state == 1u) {
        // Flying smoothly toward target loose page
        if (params.active_combat == 0u || (tw.flags.z & 64u)!=0u) {
            n.pos_state.w = 3.0;
            needles[ti] = n;
            return;
        }
        let t_idx = n.target_info.x;
        var valid = t_idx < params.max_pages;
        if (valid) {
            let tp = pages[t_idx];
            if (atomicLoad(&ledger.owners[t_idx]) != 0u || tp.pos_scale.w <= 0.0 || tp.rot_meta.w >= 900.0 || tp.vel_life.w>11.6 || distance(tp.pos_scale.xz,press_pos.xz)>tw.pos_range.w) {
                valid = false;
            }
        }
        if (!valid) {
            let alt = find_nearest_page(press_pos, tw.pos_range.w);
            if (alt >= 0) {
                n.target_info.x = u32(alt);
            } else {
                n.pos_state.w = 3.0;
            }
            needles[ti] = n;
            return;
        }

        let target_pos = pages[t_idx].pos_scale.xyz + vec3<f32>(0.0, 0.16, 0.0);
        let to_t = target_pos - n.pos_state.xyz;
        let dist = length(to_t);
        if (dist < 0.35) {
            // Claim page into stack & begin 0.30s sewing
            let claim=((tw.flags.w>>8u)<<10u)|(ti+1u);
            if (!atomicCompareExchangeWeak(&ledger.owners[t_idx],0u,claim).exchanged) {return;}
            n.route.y += u32(pages[t_idx].pos_scale.w);
            contact(target_pos.xz,target_pos.xz,1.35,6.5,0.0,0u);
            n.pos_state = vec4<f32>(target_pos, 2.0);
            n.dir_timer.w = 0.30*0.46/max(0.1,tw.stats.y);
            needles[ti] = n;
            return;
        }
        let dir = to_t / max(dist, 0.001);
        let step_dist = min(dist, 14.0 * dt);
        n.pos_state = vec4<f32>(n.pos_state.xyz + dir * step_dist, 1.0);
        n.dir_timer = vec4<f32>(dir, n.dir_timer.w);
        needles[ti] = n;
        return;
    }

    if (state == 2u) {
        // Sewing page spine for 0.30s
        n.dir_timer.w -= dt;
        if (n.dir_timer.w <= 0.0) {
            let next_count = n.target_info.y + 1u;
            n.target_info.y = next_count;
            if (params.active_combat == 0u || (tw.flags.z & 64u)!=0u || n.route.y >= 16u) {
                n.pos_state.w = 3.0;
            } else {
                let next_i = find_nearest_page(press_pos, tw.pos_range.w);
                if (next_i >= 0) {
                    n.target_info.x = u32(next_i);
                    n.pos_state.w = 1.0;
                } else {
                    n.pos_state.w = 3.0;
                }
            }
        }
        needles[ti] = n;
        return;
    }

    // State 3: Reeling entire stack back to Press
    var goal=press_pos;
    if(n.route.x>0u){goal=n.bends[n.route.x-1u].xyz;}
    let to_home=goal-n.pos_state.xyz;
    let dist = length(to_home);
    if (dist < 0.24) {
        if(n.route.x>0u) {
            n.route.x--;
            needles[ti]=n;
            return;
        }
        if(n.route.y>0u){
            let power=sqrt(f32(n.route.y)/16.0);
            contact(press_pos.xz,press_pos.xz,tw.pos_range.w,tw.stats.z*min(power,2.0),tw.stats.x*power,tw.flags.z);
            towers[ti].stats.w=0.46;
        }
        n.pos_state = vec4<f32>(press_pos, 0.0);
        n.target_info.y = 0u;
        needles[ti] = n;
        return;
    }
    let dir = to_home / max(dist, 0.001);
    let step_dist = min(dist, 12.5 * dt);
    n.pos_state = vec4<f32>(n.pos_state.xyz + dir * step_dist, 3.0);
    n.dir_timer = vec4<f32>(dir, 0.0);
    needles[ti] = n;
}
